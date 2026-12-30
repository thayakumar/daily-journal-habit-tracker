import { isVaultEntries } from "../../src/vault/crypto.ts";
import { jsonResponse, type WorkerEnv } from "./http.ts";
import { TursoClient } from "./turso.ts";

const ROW = "shared-logins";

/** Plain-text login list shared by every device, open without a key by owner decision. */
export async function handleLoginsRequest(
  request: Request,
  env: WorkerEnv,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const origin = request.headers.get("Origin");
  const fail = (error: string, status: number, code = "") =>
    jsonResponse({ success: false, error, code }, origin, status);
  if (request.method !== "POST") return fail("Method not allowed", 405);
  let input: Record<string, unknown> | null;
  try {
    input = (await request.json()) as Record<string, unknown> | null;
  } catch {
    return fail("Invalid request", 400);
  }
  if (!input || typeof input !== "object") return fail("Invalid request", 400);

  const db = new TursoClient(
    env.TURSO_DATABASE_URL,
    env.TURSO_AUTH_TOKEN,
    fetchImpl,
  );
  await db.execute(
    "CREATE TABLE IF NOT EXISTS kv_state (key TEXT PRIMARY KEY,value TEXT NOT NULL,revision TEXT NOT NULL,updated_at INTEGER NOT NULL)",
  );
  if (input.action === "read") {
    const row = (
      await db.execute("SELECT value,revision FROM kv_state WHERE key=?", [ROW])
    ).rows[0];
    return jsonResponse(
      {
        success: true,
        entries: row ? JSON.parse(String(row.value)) : [],
        revision: row ? String(row.revision) : "",
      },
      origin,
    );
  }
  if (
    input.action !== "save" ||
    typeof input.expectedRevision !== "string" ||
    !isVaultEntries(input.entries)
  )
    return fail("Invalid login list.", 400);
  const value = JSON.stringify(input.entries);
  if (value.length > 2_000_000) return fail("The login list is too large.", 413);
  const revision = crypto.randomUUID();
  // The revision check stops one device silently overwriting another.
  const saved = input.expectedRevision
    ? await db.execute(
        "UPDATE kv_state SET value=?,revision=?,updated_at=? WHERE key=? AND revision=?",
        [value, revision, Date.now(), ROW, input.expectedRevision],
      )
    : await db.execute(
        "INSERT INTO kv_state(key,value,revision,updated_at) SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM kv_state WHERE key=?)",
        [ROW, value, revision, Date.now(), ROW],
      );
  if (saved.affectedRowCount !== 1)
    return fail("Another device changed the list.", 409, "CONFLICT");
  return jsonResponse({ success: true, revision }, origin);
}
