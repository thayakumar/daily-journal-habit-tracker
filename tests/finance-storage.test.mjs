import test from "node:test";
import assert from "node:assert/strict";
import { mcpFixture } from "./mcp-fixture.mjs";
import { emptyLedger } from "../src/finance/ledger/model.ts";
import { createWorkspace } from "../src/workspace/model.ts";
import { handleImportFromSheets } from "../worker/src/state.ts";
import { TursoClient } from "../worker/src/turso.ts";
function post(f, payload) {
  return f.request(
    new Request("https://api.test/", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  );
}
test("missing or empty revision cannot overwrite existing workspace; older clients preserve ledger", async () => {
  const f = mcpFixture(),
    w = createWorkspace();
  w.financeLedger = emptyLedger();
  f.seed(w);
  for (const baseRevision of [undefined, "", "stale"])
    assert.equal(
      (
        await (
          await post(f, {
            action: "saveWorkspace",
            data: createWorkspace(),
            baseRevision,
          })
        ).json()
      ).code,
      "CONFLICT",
    );
  const old = createWorkspace();
  delete old.financePortfolio;
  delete old.financePlanning;
  delete old.financeExpenses;
  const saved = await (
    await post(f, {
      action: "saveWorkspace",
      data: old,
      baseRevision: "workspace-1",
    })
  ).json();
  assert.equal(saved.success, true);
  const stored = JSON.parse(
    f.db.prepare("SELECT value FROM kv_state WHERE key='workspace'").get()
      .value,
  );
  assert.deepEqual(stored.financeLedger, w.financeLedger);
  assert.deepEqual(stored.financePortfolio, w.financePortfolio);
  const bad = {
    ...stored,
    financeLedger: { ...emptyLedger(), accounts: [{ id: "corrupt" }] },
  };
  assert.equal(
    (
      await post(f, {
        action: "saveWorkspace",
        data: bad,
        baseRevision: saved.workspaceRevision,
      })
    ).status,
    400,
  );
  assert.deepEqual(
    JSON.parse(
      f.db.prepare("SELECT value FROM kv_state WHERE key='workspace'").get()
        .value,
    ),
    stored,
  );
});
test("Sheets replacement is atomic, checks both revisions and keeps a recoverable pre-import snapshot", async () => {
  const f = mcpFixture(),
    original = createWorkspace();
  original.name = "Before";
  original.financeLedger = emptyLedger();
  f.seed(original);
  const source = createWorkspace();
  source.name = "After";
  const db = new TursoClient(f.env.TURSO_DATABASE_URL, "", f.fetchSql);
  const env = { ...f.env, GOOGLE_SCRIPT_URL: "https://sheet.invalid" };
  const sourceFetch = async () =>
    Response.json({ entries: [], habits: [], workspace: source });
  const stale = await handleImportFromSheets(
    { workspaceRevision: "", journalRevision: "journal-1" },
    db,
    env,
    null,
    sourceFetch,
  );
  assert.equal(stale.status, 409);
  const res = await (
    await handleImportFromSheets(
      { workspaceRevision: "workspace-1", journalRevision: "journal-1" },
      db,
      env,
      null,
      sourceFetch,
    )
  ).json();
  assert.equal(res.success, true);
  assert.deepEqual(
    JSON.parse(
      f.db.prepare("SELECT value FROM kv_state WHERE key=?").get(res.backupId)
        .value,
    ).workspace,
    original,
  );
  const after = JSON.parse(
    f.db.prepare("SELECT value FROM kv_state WHERE key='workspace'").get()
      .value,
  );
  assert.equal(after.name, "After");
  assert.deepEqual(after.financeLedger, original.financeLedger);
  // Abort the second store write after the journal has been written; SQLite must undo both.
  f.seed(original);
  f.db.exec(
    "CREATE TRIGGER reject_import BEFORE UPDATE ON kv_state WHEN NEW.key='workspace' AND NEW.value LIKE '%After%' BEGIN SELECT RAISE(ABORT,'synthetic failure'); END",
  );
  const fail = await handleImportFromSheets(
    { workspaceRevision: "workspace-1", journalRevision: "journal-1" },
    db,
    env,
    null,
    sourceFetch,
  );
  assert.equal(fail.status, 409);
  assert.equal(
    f.db.prepare("SELECT revision FROM kv_state WHERE key='journal'").get()
      .revision,
    "journal-1",
  );
  assert.equal(
    JSON.parse(
      f.db.prepare("SELECT value FROM kv_state WHERE key='workspace'").get()
        .value,
    ).name,
    "Before",
  );
});

test("new ledger accounts appear once in Portfolio and adopted legacy balances are not replayed", async () => {
  const { withLedger } = await import("../src/finance/ledger/workspace.ts");
  const { applyLedgerAction } =
    await import("../src/finance/ledger/actions.ts");
  const { portfolioTotals, isFinancePortfolio } =
    await import("../src/finance/portfolio-model.ts");
  let w = createWorkspace(),
    l = applyLedgerAction(
      emptyLedger(),
      {
        type: "save_account",
        account: {
          id: "mae",
          name: "MAE",
          kind: "bank",
          openingMinor: 100000,
          openingDate: "2026-11-27",
          openingCutoff: "start",
        },
      },
      "2026-12-04",
    );
  w = withLedger(w, l);
  assert.equal(portfolioTotals(w.financePortfolio).assets, 1000);
  l = applyLedgerAction(
    w.financeLedger,
    {
      type: "create_transaction",
      draft: {
        id: "hibah",
        requestId: "hibah",
        kind: "income",
        date: "2026-11-28",
        description: "Hibah",
        amountMinor: 1,
        accountId: "mae",
        categoryId: "income:1",
      },
    },
    "2026-12-04",
  );
  w = withLedger(w, l);
  assert.equal(w.financePortfolio.accounts.length, 1);
  assert.equal(portfolioTotals(w.financePortfolio).assets, 1000.01);
  assert.equal(isFinancePortfolio(w.financePortfolio), true);
});

test("MCP uses the same ledger mutations and stable retry IDs as the UI", async () => {
  const { act, readView, snapshot } = await import("../worker/src/mcp/data.ts");
  const f = mcpFixture();
  const workspace=createWorkspace();
  workspace.financePlanning={defaultStartDay:1,cycles:[{id:"january",month:"2026-01",start:"2026-01-01",end:"2026-01-31"}],rows:[]};
  f.seed(workspace);
  const db = new TursoClient(f.env.TURSO_DATABASE_URL, "", f.fetchSql);
  const account = {
    id: "cash",
    name: "Cash",
    kind: "cash",
    openingDate: "2026-01-01",
    openingMinor: 10000,
    openingCutoff: "start",
  };
  let res = await act(db, {
    operation: "finance_ledger",
    expectedRevision: "workspace-1",
    action: { type: "save_account", account },
  });
  const draft = {
    id: "credit",
    requestId: "credit-once",
    kind: "income",
    date: "2026-01-02",
    description: "Hibah",
    amountMinor: 1,
    accountId: "cash",
    categoryId: "income:1",
  };
  res = await act(db, {
    operation: "finance_ledger",
    expectedRevision: res.revision,
    action: { type: "create_transaction", draft },
  });
  await act(db, {
    operation: "finance_ledger",
    expectedRevision: res.revision,
    action: { type: "create_transaction", draft },
  });
  const data = readView(await snapshot(db), {
    view: "finance_ledger",
    offset: 0,
    limit: 30,
  });
  assert.equal(data.ledger.transactions.length, 1);
  assert.equal(data.summary.incomeMinor, 1);
  assert.equal(data.summary.assetsMinor, 10001);
});

test("receipt retry has one staging ID; media manifest restores readable receipt bytes on an empty backend", async () => {
  const { handleUploadFinanceReceipt, handleGetReceipt } =
    await import("../worker/src/media.ts");
  const { exportFinanceMedia, restoreFinanceMedia } =
    await import("../worker/src/finance-media-backup.ts");
  const fixture = () => {
    const f = mcpFixture();
    f.db.exec(
      "CREATE TABLE media_staging(id TEXT PRIMARY KEY,kind TEXT NOT NULL,name TEXT NOT NULL,mime_type TEXT NOT NULL,date TEXT DEFAULT '',angle TEXT DEFAULT '',base64 TEXT,drive_file_id TEXT,drive_url TEXT,status TEXT DEFAULT 'pending',error TEXT DEFAULT '',created_at TEXT NOT NULL,offloaded_at TEXT DEFAULT '')",
    );
    return {
      ...f,
      client: new TursoClient(f.env.TURSO_DATABASE_URL, "", f.fetchSql),
    };
  };
  const source = fixture(),
    file = {
      fileName: "receipt.pdf",
      fileMimeType: "application/pdf",
      fileBase64: Buffer.from("%PDF-synthetic receipt").toString("base64"),
    };
  const request = () =>
    handleUploadFinanceReceipt(
      file,
      new URL("https://api.test/"),
      source.client,
      source.env,
      { waitUntil() {} },
      null,
      source.fetchSql,
    );
  const first = await (await request()).json(),
    second = await (await request()).json();
  assert.equal(first.receiptUrl, second.receiptUrl);
  assert.equal(
    source.db.prepare("SELECT COUNT(*) AS n FROM media_staging").get().n,
    1,
  );
  const backup = await (await exportFinanceMedia(source.client, null)).json(),
    fresh = fixture();
  assert.equal(
    (await restoreFinanceMedia(backup, fresh.client, null)).status,
    200,
  );
  assert.equal(
    await (
      await handleGetReceipt(new URL(first.receiptUrl), fresh.client)
    ).text(),
    "%PDF-synthetic receipt",
  );
  await restoreFinanceMedia(backup, fresh.client, null);
  assert.equal(
    fresh.db.prepare("SELECT COUNT(*) AS n FROM media_staging").get().n,
    1,
  );
  const invalid = {
    financeMedia: [
      { ...backup.financeMedia[0], driveUrl: "https://evil.invalid/receipt" },
    ],
  };
  assert.equal(
    (await restoreFinanceMedia(invalid, fresh.client, null)).status,
    400,
  );
});
test("Apps Script acknowledges the same receipt upload ID without creating a second Drive file", async () => {
  const { createBackend } = await import("./apps-script-mock.mjs");
  const b = createBackend(createWorkspace());
  const upload = {
    action: "uploadFinanceReceipt",
    uploadId: "synthetic-upload-once",
    fileName: "receipt.pdf",
    fileMimeType: "application/pdf",
    fileBase64: Buffer.from("%PDF-synthetic").toString("base64"),
  };
  const first = b.post(upload),
    retry = b.post(upload);
  assert.equal(first.success, true);
  assert.deepEqual(retry, first);
  assert.equal(b.receipts.length, 1);
});

test("linked investment capital is separated from return and closed-cycle reconciliation uses ledger surplus", async () => {
  const { applyLedgerAction } =
    await import("../src/finance/ledger/actions.ts");
  const { withLedger } = await import("../src/finance/ledger/workspace.ts");
  const { investmentPerformance, cycleReconciliation, isFinancePortfolio } =
    await import("../src/finance/portfolio-model.ts");
  let l = emptyLedger();
  const date = "2026-11-27";
  for (const [id, kind, openingMinor] of [
    ["bank", "bank", 100000],
    ["investment", "investment", 0],
  ])
    l = applyLedgerAction(
      l,
      {
        type: "save_account",
        account: {
          id,
          name: id,
          kind,
          openingDate: date,
          openingMinor,
          openingCutoff: "start",
        },
      },
      "2026-12-04",
    );
  for (const draft of [
    {
      id: "buy",
      kind: "asset_purchase",
      date: "2026-11-28",
      amountMinor: 10000,
      accountId: "bank",
      toAccountId: "investment",
    },
    {
      id: "growth",
      kind: "adjustment",
      date: "2026-11-29",
      amountMinor: 1000,
      accountId: "investment",
      reason: "Reviewed market value",
    },
    {
      id: "sell",
      kind: "asset_sale",
      date: "2026-11-30",
      amountMinor: 5000,
      assetValueMinor: 5000,
      accountId: "bank",
      toAccountId: "investment",
    },
  ])
    l = applyLedgerAction(
      l,
      {
        type: "create_transaction",
        draft: { ...draft, requestId: draft.id, description: draft.id },
      },
      "2026-12-04",
    );
  const w = createWorkspace(),
    cycle = { id: "closed", month: "2026-11", start: date, end: "2026-12-01" };
  w.financePlanning.cycles = [cycle];
  const projected = withLedger(w, l);
  assert.equal(isFinancePortfolio(projected.financePortfolio), true);
  const perf = investmentPerformance(projected.financePortfolio, cycle);
  assert.equal(perf[0].result, 10);
  const recon = cycleReconciliation(projected.financePortfolio, cycle, 0, true);
  assert.equal(recon.complete, true);
  assert.equal(recon.movement, 10);
  assert.equal(recon.unreconciled, 0);
});

test("reviewing an existing Portfolio anchor preserves its original observation and prevents duplicate ownership", async () => {
  const { withLedger } = await import("../src/finance/ledger/workspace.ts");
  const { applyLedgerAction } =
    await import("../src/finance/ledger/actions.ts");
  const { isFinancePortfolio, latestSnapshot } =
    await import("../src/finance/portfolio-model.ts");
  const w = createWorkspace();
  w.financePortfolio.accounts = [
    {
      id: "existing",
      name: "Existing bank",
      kind: "bank",
      liquid: true,
      maskedRef: "",
      vaultUrl: "",
      costBasis: 0,
      planName: "",
      trackingFrom: "2026-01-01",
    },
  ];
  const original = {
    id: "original",
    accountId: "existing",
    cycleId: "",
    phase: "current",
    date: "2026-11-27",
    value: 1000,
    units: 0,
    price: 0,
    updatedAt: "2026-11-27T00:00:00Z",
  };
  w.financePortfolio.snapshots = [original];
  let l = applyLedgerAction(
    emptyLedger(),
    {
      type: "save_account",
      account: {
        id: "bank",
        name: "Existing bank",
        kind: "bank",
        openingDate: "2026-11-27",
        openingMinor: 100000,
        openingCutoff: "end",
        portfolioAccountId: "existing",
      },
    },
    "2026-12-04",
  );
  const result = withLedger(w, l);
  assert.equal(isFinancePortfolio(result.financePortfolio), true);
  assert.equal(result.financePortfolio.accounts.length, 1);
  assert.equal(
    result.financePortfolio.snapshots.find((s) => s.id === "original").value,
    1000,
  );
  assert.ok(
    result.financePortfolio.snapshots.find((s) => s.id === "original")
      .supersededBy,
  );
  assert.equal(latestSnapshot(result.financePortfolio, "existing").value, 1000);
  l = result.financeLedger;
  assert.throws(
    () =>
      applyLedgerAction(
        l,
        {
          type: "save_account",
          account: { ...l.accounts[0], id: "duplicate" },
        },
        "2026-12-04",
      ),
    /already linked/,
  );
});
