import test from "node:test";
import assert from "node:assert/strict";
import { createWorkspace, isWorkspace } from "../src/workspace/model.ts";
import { freshFinance, financeResetError, financeStartsOn } from "../src/finance/reset.ts";
import { mergeWorkspaces } from "../src/workspace/merge.ts";
import { withLedger } from "../src/finance/ledger/workspace.ts";
import { mcpFixture } from "./mcp-fixture.mjs";
import { TursoClient } from "../worker/src/turso.ts";
import { resetFinance } from "../worker/src/finance-reset.ts";
const marker = {
  id: "december-reset",
  at: "2026-12-04T10:00:00Z",
  startsOn: "2026-12-01",
};
function oldState() {
  const w = createWorkspace();
  w.name = "Keep my workspace";
  w.vocabulary = [
    {
      id: "word",
      word: "keep",
      definition: "retain",
      example: "Keep this",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    },
  ];
  w.financeExpenses = [
    {
      id: "old-expense",
      date: "2026-11-01",
      item: "Past",
      amount: 100,
      category: "Food",
      receiptName: "",
      receiptUrl: "",
      createdAt: "2026-11-01T00:00:00Z",
    },
  ];
  w.financePlanning.cycles = [
    { id: "old", month: "2026-11", start: "2026-10-27", end: "2026-11-26" },
  ];
  return w;
}
test("editing the initial salary cycle moves the entry cutoff without changing the reset identity", () => {
  const w = freshFinance(oldState(), marker);
  w.financePlanning.cycles[0].start = "2026-11-26";
  w.financeLedger.transactions = [{ date: "2026-11-26" }];
  assert.equal(financeStartsOn(w), "2026-11-26");
  assert.equal(financeResetError(w), null);
  assert.deepEqual(w.financeReset, marker);
  w.financeLedger.transactions[0].date = "2026-11-25";
  assert.match(financeResetError(w), /2026-11-26/);
  w.financeLedger.transactions = [];
  w.financePlanning.cycles = [];
  assert.equal(financeStartsOn(w), "2026-12-01");
});
test("Worker accepts account balance anchors independently of salary-cycle and reset dates", async () => {
  for (const [date, allowed] of [["2026-11-26", true], ["2026-10-29", true]]) {
    const f = mcpFixture(), w = freshFinance(createWorkspace(), marker);
    f.seed(w);
    w.financePlanning.cycles[0].start = "2026-11-26";
    w.financeLedger.accounts.push({ id: "bank", name: "Bank", kind: "bank", openingDate: date, openingMinor: 100000, openingCutoff: "start" });
    const result = await (await f.request(new Request("https://api.test/", {
      method: "POST",
      body: JSON.stringify({ action: "saveWorkspace", data: withLedger(w,w.financeLedger), baseRevision: "workspace-1", financeResetId: marker.id }),
    }))).json();
    assert.equal(result.success, allowed, JSON.stringify(result));
    if (!allowed) assert.match(result.error, /2026-11-26/);
  }
});
test("December clean start removes every finance collection and preserves other pages and cycle preference", () => {
  const old = oldState(),
    fresh = freshFinance(old, marker);
  assert.ok(isWorkspace(fresh));
  assert.deepEqual(fresh.vocabulary, old.vocabulary);
  assert.equal(fresh.name, old.name);
  assert.equal(fresh.financePlanning.defaultStartDay, 27);
  assert.deepEqual(
    fresh.financePlanning.cycles.map((c) => [c.month, c.start, c.end]),
    [["2026-12", "2026-12-01", "2026-12-26"]],
  );
  assert.equal(fresh.financeExpenses.length, 0);
  assert.equal(fresh.financePortfolio.accounts.length, 0);
  assert.equal(fresh.financeLedger.transactions.length, 0);
  assert.equal(fresh.financeLedger.history.length, 0);
  assert.equal(fresh.financePlanning.rows.length, 0);
  assert.equal(
    financeResetError({ ...fresh, financeExpenses: old.financeExpenses }) !==
      null,
    true,
  );
});
test("stale offline finance never merges back after reset, while unrelated edits survive", () => {
  const base = oldState(),
    local = structuredClone(base),
    remote = freshFinance(base, marker);
  local.financeExpenses.push({
    ...local.financeExpenses[0],
    id: "offline-expense",
  });
  local.name = "Offline name edit";
  const result = mergeWorkspaces(base, local, remote);
  assert.equal(result.financeExpenses.length, 0);
  assert.equal(result.financePlanning.cycles.length, 1);
  assert.equal(result.financeReset.id, marker.id);
  assert.equal(result.name, "Offline name edit");
  const inverted = mergeWorkspaces(base, remote, local);
  assert.equal(inverted.financeExpenses.length, 0);
  assert.equal(inverted.financeReset.id, marker.id);
});
test("atomic reset deletes receipt mappings, scrubs finance in backups and preserves journal, vault and skincare", async () => {
  const f = mcpFixture(),
    old = oldState();
  f.seed(old);
  f.db.exec(
    "CREATE TABLE media_staging(id TEXT PRIMARY KEY,kind TEXT,status TEXT DEFAULT 'pending',created_at TEXT DEFAULT '')",
  );
  f.db.exec(
    "INSERT INTO media_staging(id,kind) VALUES('receipt','receipt'),('photo','skincare')",
  );
  f.db
    .prepare("INSERT INTO kv_state VALUES(?,?,?,?)")
    .run("login-vault", "synthetic ciphertext", "vault-revision", 1);
  f.db
    .prepare("INSERT INTO kv_state VALUES(?,?,?,?)")
    .run(
      "pre-import:example",
      JSON.stringify({ workspace: old, journal: { keep: "journal backup" } }),
      "backup-revision",
      1,
    );
  const db = new TursoClient(f.env.TURSO_DATABASE_URL, "", f.fetchSql);
  const beforeJournal = f.db
    .prepare("SELECT * FROM kv_state WHERE key='journal'")
    .get();
  const result = await resetFinance(db, "workspace-1", "2026-12-01");
  assert.equal(result.success, true);
  const stored = JSON.parse(
    f.db.prepare("SELECT value FROM kv_state WHERE key='workspace'").get()
      .value,
  );
  assert.deepEqual(stored.vocabulary, old.vocabulary);
  assert.equal(stored.financeExpenses.length, 0);
  assert.equal(stored.financePortfolio.accounts.length, 0);
  assert.deepEqual(
    f.db.prepare("SELECT * FROM kv_state WHERE key='journal'").get(),
    beforeJournal,
  );
  assert.equal(
    f.db.prepare("SELECT value FROM kv_state WHERE key='login-vault'").get()
      .value,
    "synthetic ciphertext",
  );
  assert.deepEqual(
    f.db
      .prepare("SELECT id FROM media_staging")
      .all()
      .map((r) => r.id),
    ["photo"],
  );
  const backup = JSON.parse(
    f.db
      .prepare("SELECT value FROM kv_state WHERE key='pre-import:example'")
      .get().value,
  );
  assert.equal(backup.workspace.financeExpenses.length, 0);
  assert.deepEqual(backup.journal, { keep: "journal backup" });
  const stale = await f.request(
    new Request("https://api.test/", {
      method: "POST",
      body: JSON.stringify({
        action: "saveWorkspace",
        data: old,
        baseRevision: result.revision,
      }),
    }),
  );
  assert.equal((await stale.json()).code, "CONFLICT");
  assert.equal(
    JSON.parse(
      f.db.prepare("SELECT value FROM kv_state WHERE key='workspace'").get()
        .value,
    ).financeExpenses.length,
    0,
  );
});
test("failed reset rolls back the finance wipe and receipt deletion", async () => {
  const f = mcpFixture();
  f.seed(oldState());
  f.db.exec(
    "CREATE TABLE media_staging(id TEXT PRIMARY KEY,kind TEXT,status TEXT DEFAULT 'pending',created_at TEXT DEFAULT '')",
  );
  f.db.exec("INSERT INTO media_staging(id,kind) VALUES('receipt','receipt')");
  f.db.exec(
    "CREATE TRIGGER reject_reset BEFORE DELETE ON media_staging BEGIN SELECT RAISE(ABORT,'synthetic delete failure'); END",
  );
  const db = new TursoClient(f.env.TURSO_DATABASE_URL, "", f.fetchSql);
  await assert.rejects(() => resetFinance(db, "workspace-1", "2026-12-01"));
  assert.equal(
    JSON.parse(
      f.db.prepare("SELECT value FROM kv_state WHERE key='workspace'").get()
        .value,
    ).financeExpenses.length,
    1,
  );
  assert.equal(
    f.db.prepare("SELECT COUNT(*) AS count FROM media_staging").get().count,
    1,
  );
});

test('reset requires an explicit client acknowledgement and ignores JSON property order',async()=>{
 const f=mcpFixture(),fresh=freshFinance(createWorkspace(),marker);f.seed(fresh);
 const request=body=>f.request(new Request('https://api.test/',{method:'POST',body:JSON.stringify({action:'saveWorkspace',baseRevision:'workspace-1',...body})}));
 const oldClient=await(await request({data:fresh})).json();assert.equal(oldClient.code,'CONFLICT');
 const reordered={...fresh,financeReset:{startsOn:marker.startsOn,id:marker.id,at:marker.at}};
 const supported=await(await request({data:reordered,financeResetId:marker.id})).json();assert.equal(supported.success,true);
});

test("Worker accepts an existing loan and dated balances before the first salary cycle", async () => {
  const f=mcpFixture(),w=freshFinance(createWorkspace(),marker);f.seed(w);
  w.financePortfolio.loans.push({id:"old-loan",name:"Bike loan",principal:10000,balance:6000,apr:5,payment:200,rateType:"reducing",asOf:"2026-10-29",nextDue:"2026-12-15",planName:"",startDate:"2024-10-29"});
  w.financePortfolio.debtSnapshots.push({id:"baseline",loanId:"old-loan",cycleId:"",phase:"current",date:"2026-10-29",balance:6000,updatedAt:marker.at});
  const result=await (await f.request(new Request("https://api.test/",{method:"POST",body:JSON.stringify({action:"saveWorkspace",data:w,baseRevision:"workspace-1",financeResetId:marker.id})}))).json();
  assert.equal(result.success,true,JSON.stringify(result));
  f.db.close();
});
