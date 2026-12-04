import { DatabaseSync } from "node:sqlite";
import { handleWorkerRequest } from "../worker/src/index.ts";
import { createWorkspace } from "../src/workspace/model.ts";

/** Exact Worker SQL on isolated SQLite; never calls Turso, Drive or the production app. */
export function mcpFixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE kv_state (key TEXT PRIMARY KEY,value TEXT NOT NULL,revision TEXT NOT NULL,updated_at INTEGER NOT NULL)",
  );
  const env = {
    TURSO_DATABASE_URL: "libsql://mcp.invalid",
    TURSO_AUTH_TOKEN: "synthetic-token",
    MCP_API_KEY: "synthetic-connection-key",
  };
  let sqlCalls = 0;
  const fetchSql = async (url, init) => {
    if (!String(url).startsWith("https://mcp.invalid/"))
      throw Error("Unexpected external request");
    sqlCalls++;
    const payload = JSON.parse(init.body);
    const cell = (value) =>
      value === null
        ? { type: "null" }
        : typeof value === "number"
          ? { type: "integer", value: String(value) }
          : { type: "text", value: String(value) };
    const results = payload.requests.map((request) => {
      if (request.type === "close")
        return { type: "ok", response: { type: "close" } };
      if(request.type==="batch"){
        const step_results=[],step_errors=[];
        const ok=c=>!c||c.type==='ok'?(!c||!!step_results[c.step]):c.type==='not'?!ok(c.cond):false;
        for(const step of request.batch.steps){if(!ok(step.condition)){step_results.push(null);step_errors.push(null);continue;}try{const stmt=db.prepare(step.stmt.sql);const args=step.stmt.args.map(a=>a.type==='null'?null:a.type==='integer'||a.type==='float'?Number(a.value):a.value);const cols=stmt.columns().map(c=>({name:c.name}));const rows=cols.length?stmt.all(...args).map(r=>cols.map(c=>cell(r[c.name]))):[];const changes=cols.length?0:stmt.run(...args).changes;step_results.push({cols,rows,affected_row_count:changes});step_errors.push(null);}catch(e){step_results.push(null);step_errors.push({message:e.message});}}
        return {type:'ok',response:{type:'batch',result:{step_results,step_errors}}};
      }
      try {
        const stmt = db.prepare(request.stmt.sql);
        const args = request.stmt.args.map((a) =>
          a.type === "null"
            ? null
            : a.type === "integer" || a.type === "float"
              ? Number(a.value)
              : a.value,
        );
        const cols = stmt.columns().map((c) => ({ name: c.name }));
        const rows = cols.length
          ? stmt.all(...args).map((r) => cols.map((c) => cell(r[c.name])))
          : [];
        const changes = cols.length ? 0 : stmt.run(...args).changes;
        return {
          type: "ok",
          response: {
            type: "execute",
            result: { cols, rows, affected_row_count: changes },
          },
        };
      } catch (e) {
        return { type: "error", error: { message: e.message } };
      }
    });
    return Response.json({ results });
  };
  function seed(
    workspace = createWorkspace(),
    journal = { entries: [], habits: [], showTasksColumn: true },
  ) {
    db.prepare("INSERT OR REPLACE INTO kv_state VALUES (?, ?, ?, ?)").run(
      "workspace",
      JSON.stringify(workspace),
      "workspace-1",
      1,
    );
    db.prepare("INSERT OR REPLACE INTO kv_state VALUES (?, ?, ?, ?)").run(
      "journal",
      JSON.stringify(journal),
      "journal-1",
      1,
    );
  }
  const request = (req, environment = env) =>
    handleWorkerRequest(req, environment, { waitUntil() {} }, fetchSql);
  const fetchMcp = async (url, init) => request(new Request(url, init));
  return {
    db,
    env,
    seed,
    request,
    fetchMcp,
    fetchSql,
    sqlCalls: () => sqlCalls,
  };
}
