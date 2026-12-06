import { writePurgedWorkspace } from "./transaction-purge.ts";
import { purgeDeletedTransactions } from "../../src/finance/ledger/permanent-delete.ts";
import { withLedger } from "../../src/finance/ledger/workspace.ts";
import { financeResetError, replaceFinance } from "../../src/finance/reset.ts";
import { isJournal, isWorkspace } from "../../src/workspace/model.ts";
import { isFinanceLedger } from "../../src/finance/ledger/model.ts";
import type { TursoClient } from "./turso.ts";
import {
  corsHeaders,
  featuresPayload,
  jsonResponse,
  safeJsonParse,
  type ExecutionCtx,
  type WorkerEnv,
} from "./http.ts";
import { flushPendingMedia } from "./media.ts";

export interface JournalRecord {
  entries: unknown[];
  habits: unknown[];
  showTasksColumn: boolean;
}

const DEFAULT_JOURNAL: JournalRecord = {
  entries: [],
  habits: [],
  showTasksColumn: true,
};

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function readStateRows(db: TursoClient) {
  const res = await db.execute(
    `SELECT key, value, revision, updated_at FROM kv_state WHERE key IN ('workspace', 'journal')`,
  );
  const byKey = new Map<
    string,
    { value: string; revision: string; updatedAt: number }
  >();
  for (const row of res.rows) {
    byKey.set(String(row.key), {
      value: String(row.value ?? ""),
      revision: String(row.revision ?? ""),
      updatedAt: Number(row.updated_at ?? 0),
    });
  }
  return byKey;
}

export async function saveJournalState(
  db: TursoClient,
  next: JournalRecord,
): Promise<string> {
  const serialized = JSON.stringify(next);
  const revision = await sha256Hex(serialized);
  const now = Date.now();
  await db.execute(
    `INSERT INTO kv_state (key, value, revision, updated_at)
     VALUES ('journal', ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value = excluded.value,
       revision = excluded.revision,
       updated_at = excluded.updated_at`,
    [serialized, revision, now],
  );
  return revision;
}

export async function handlePoll(
  db: TursoClient,
  origin: string | null,
): Promise<Response> {
  const res = await db.execute(
    `SELECT key, revision, updated_at FROM kv_state WHERE key IN ('workspace', 'journal')`,
  );
  let workspaceRevision = "";
  let journalRevision = "";
  for (const row of res.rows) {
    if (row.key === "workspace") workspaceRevision = String(row.revision || "");
    if (row.key === "journal") journalRevision = String(row.revision || "");
  }
  return jsonResponse(
    {
      success: true,
      workspaceRevision,
      journalRevision,
    },
    origin,
  );
}

export async function handleGetAll(
  db: TursoClient,
  env: WorkerEnv,
  ctx: ExecutionCtx,
  origin: string | null,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const byKey = await readStateRows(db);
  const wsRow = byKey.get("workspace");
  const jRow = byKey.get("journal");
  const journal = jRow
    ? safeJsonParse<JournalRecord>(jRow.value, DEFAULT_JOURNAL)
    : DEFAULT_JOURNAL;
  const workspace = wsRow
    ? safeJsonParse<Record<string, unknown> | null>(wsRow.value, null)
    : undefined;

  // Opportunistically flush any media older than 30s that failed a prior Drive upload.
  if (env.GOOGLE_SCRIPT_URL) {
    ctx.waitUntil(
      flushPendingMedia(db, env, fetchImpl, 3, 30_000).catch(() => {}),
    );
  }

  return jsonResponse(
    {
      entries: Array.isArray(journal.entries) ? journal.entries : [],
      habits: Array.isArray(journal.habits) ? journal.habits : [],
      settings: {
        showTasksColumn: String(journal.showTasksColumn !== false),
      },
      storageSchemaVersion: 2,
      features: featuresPayload(env),
      workspace: workspace ?? undefined,
      workspaceRevision: wsRow?.revision || "",
      journalRevision: jRow?.revision || "",
    },
    origin,
  );
}

export async function handlePreviewBudgetImport(
  env: WorkerEnv,
  origin: string | null,
  fetchImpl: typeof fetch,
): Promise<Response> {
  if (!env.GOOGLE_SCRIPT_URL) {
    return jsonResponse(
      {
        success: false,
        error:
          "Configure GOOGLE_SCRIPT_URL on the Worker to preview legacy Google Sheets budgets.",
      },
      origin,
      400,
    );
  }
  const sep = env.GOOGLE_SCRIPT_URL.includes("?") ? "&" : "?";
  const upstream = await fetchImpl(
    `${env.GOOGLE_SCRIPT_URL}${sep}action=previewBudgetImport&_ts=${Date.now()}`,
    { cache: "no-store" },
  );
  const body = await upstream.text();
  return new Response(body, {
    status: upstream.status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders(origin),
    },
  });
}

export async function handleSaveWorkspace(
  payload: Record<string, unknown>,
  db: TursoClient,
  origin: string | null,
): Promise<Response> {
  const data = payload.data as Record<string, unknown>;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return jsonResponse(
      { success: false, error: "Invalid workspace payload" },
      origin,
      400,
    );
  }
  const baseRevision = String(payload.baseRevision || "");
  const existing = (await readStateRows(db)).get("workspace");
  const currentRev = existing?.revision ?? "";
  const previous = existing
    ? safeJsonParse<Record<string, unknown>>(existing.value, {})
    : {};
  // Older clients must not erase finance collections they do not know about.
  const candidate = { ...data };
  if (
    previous.financeReset &&
    (payload.financeResetId !== (previous.financeReset as {id:string}).id ||
      ['id','at','startsOn'].some(key=>(candidate.financeReset as Record<string,unknown>|undefined)?.[key] !== (previous.financeReset as Record<string,unknown>)[key]))
  )
    return jsonResponse(
      {
        success: false,
        code: "CONFLICT",
        workspaceRevision: currentRev,
        error:
          "Finance was reset. Reload the current finance data before saving.",
      },
      origin,
    );
  for (const key of [
    "financeLegacyHistory",
    "financeLedger",
    "financeIgnoredImports",
    "financeExpenses",
    "financePlanning",
    "financePortfolio",
  ]) {
    if (!Object.hasOwn(candidate, key) && Object.hasOwn(previous, key))
      candidate[key] = previous[key];
  }
  if (
    candidate.financeLedger !== undefined &&
    !isFinanceLedger(candidate.financeLedger)
  )
    return jsonResponse(
      {
        success: false,
        error:
          "Invalid finance ledger. Original financial data has not been changed.",
      },
      origin,
      400,
    );
  const oldDeleted=isFinanceLedger(previous.financeLedger)?previous.financeLedger.deletedTransactionIds??[]:[];
  if(isFinanceLedger(candidate.financeLedger)){
    if(candidate.financeLedger.transactions.some(t=>oldDeleted.includes(t.id)))return jsonResponse({success:false,code:"CONFLICT",workspaceRevision:currentRev,error:"A transaction was permanently deleted. Reload the current data before saving."},origin);
    const ids=[...new Set([...oldDeleted,...(candidate.financeLedger.deletedTransactionIds??[])])];
    if(ids.length){
      try{Object.assign(candidate,withLedger(candidate as unknown as import("../../src/workspace/model.ts").Workspace,purgeDeletedTransactions(candidate.financeLedger,ids)));}
      catch(e){return jsonResponse({success:false,error:e instanceof Error?e.message:"Cannot recalculate deleted transaction."},origin,400);}
    }
  }
  if (Array.isArray(candidate.financeExpenses))
    for (const row of candidate.financeExpenses) {
      const old = Array.isArray(previous.financeExpenses)
        ? previous.financeExpenses.find(
            (e: Record<string, unknown>) => e.id === row.id,
          )
        : undefined;
      if (
        Math.abs(row.amount * 100 - Math.round(row.amount * 100)) > 0.000001 &&
        (!old || old.amount !== row.amount)
      )
        return jsonResponse(
          {
            success: false,
            error:
              "New cash amounts support no more than two decimal places. Historical values were preserved.",
          },
          origin,
          400,
        );
    }
  if (!isWorkspace(candidate))
    return jsonResponse(
      {
        success: false,
        error:
          "Invalid workspace or finance dependencies. Stored data has not changed.",
      },
      origin,
      400,
    );
  if (candidate.financeLedger) {
    const ledger =
      candidate.financeLedger as import("../../src/finance/ledger/model.ts").FinanceLedger;
    const p = candidate.financePortfolio as
      | import("../../src/finance/portfolio-model.ts").FinancePortfolio
      | undefined;
    if (
      ledger.accounts.some(
        (a) =>
          (a.portfolioAccountId &&
            !p?.accounts.some((x) => x.id === a.portfolioAccountId)) ||
          (a.loanId && !p?.loans.some((x) => x.id === a.loanId)),
      )
    )
      return jsonResponse(
        {
          success: false,
          error:
            "A linked Portfolio account is missing. Stored finance data has not changed.",
        },
        origin,
        400,
      );
  }
  const resetError = financeResetError(
    candidate as unknown as import("../../src/workspace/model.ts").Workspace,
  );
  if (resetError)
    return jsonResponse({ success: false, error: resetError }, origin, 400);
  const serialized = JSON.stringify(candidate);
  const nextRevision = await sha256Hex(serialized);
  const now = Date.now();

  if (!currentRev) {
    await db.execute(
      `INSERT INTO kv_state (key, value, revision, updated_at)
       VALUES ('workspace', ?, ?, ?)`,
      [serialized, nextRevision, now],
    );
    return jsonResponse(
      { success: true, workspaceRevision: nextRevision },
      origin,
    );
  }

  if (baseRevision !== currentRev) {
    return jsonResponse(
      {
        success: false,
        code: "CONFLICT",
        error:
          "Another device updated your workspace. Merging the latest changes…",
        workspaceRevision: currentRev,
      },
      origin,
    );
  }

  // Atomic CAS update so simultaneous writes from two devices never silently clobber.
  const hasNewDeletion=isFinanceLedger(candidate.financeLedger)&&candidate.financeLedger.deletedTransactionIds?.some(id=>!oldDeleted.includes(id));
  const updateRes = hasNewDeletion ? await writePurgedWorkspace(db,previous as unknown as import("../../src/workspace/model.ts").Workspace,candidate as unknown as import("../../src/workspace/model.ts").Workspace,currentRev,serialized,nextRevision,now) : await db.execute(
    `UPDATE kv_state
     SET value = ?, revision = ?, updated_at = ?
     WHERE key = 'workspace' AND revision = ?`,
    [serialized, nextRevision, now, currentRev],
  );
  if (updateRes.affectedRowCount === 0) {
    return jsonResponse(
      {
        success: false,
        code: "CONFLICT",
        error: "Concurrent save detected. Retrying merge…",
      },
      origin,
    );
  }

  return jsonResponse(
    { success: true, workspaceRevision: nextRevision },
    origin,
  );
}

export async function handleSaveJournal(
  payload: Record<string, unknown>,
  db: TursoClient,
  origin: string | null,
): Promise<Response> {
  const entries = Array.isArray(payload.entries) ? payload.entries : [];
  const habits = Array.isArray(payload.habits) ? payload.habits : [];
  const showTasksColumn = payload.showTasksColumn !== false;
  const journalRevision = await saveJournalState(db, {
    entries,
    habits,
    showTasksColumn,
  });
  return jsonResponse({ success: true, journalRevision }, origin);
}

export async function handleLegacyJournalWrite(
  action: "saveEntries" | "saveHabits" | "saveSetting",
  payload: Record<string, unknown>,
  db: TursoClient,
  origin: string | null,
): Promise<Response> {
  const byKey = await readStateRows(db);
  const current = byKey.get("journal")
    ? safeJsonParse<JournalRecord>(byKey.get("journal")!.value, DEFAULT_JOURNAL)
    : { ...DEFAULT_JOURNAL };
  if (action === "saveEntries" && Array.isArray(payload.data)) {
    current.entries = payload.data;
  } else if (action === "saveHabits" && Array.isArray(payload.data)) {
    current.habits = payload.data;
  } else if (action === "saveSetting" && payload.key === "showTasksColumn") {
    current.showTasksColumn = String(payload.value) === "true";
  }
  const journalRevision = await saveJournalState(db, current);
  return jsonResponse({ success: true, journalRevision }, origin);
}

export async function handleImportFromSheets(
  payload: Record<string, unknown>,
  db: TursoClient,
  env: WorkerEnv,
  origin: string | null,
  fetchImpl: typeof fetch,
): Promise<Response> {
  if (!env.GOOGLE_SCRIPT_URL) {
    return jsonResponse(
      {
        success: false,
        error: "GOOGLE_SCRIPT_URL is not configured on the Cloudflare Worker.",
      },
      origin,
      400,
    );
  }
  const before = await readStateRows(db);
  const wsRevision = before.get("workspace")?.revision ?? "",
    jRevision = before.get("journal")?.revision ?? "";
  if (
    typeof payload.workspaceRevision !== "string" ||
    typeof payload.journalRevision !== "string" ||
    payload.workspaceRevision !== wsRevision ||
    payload.journalRevision !== jRevision
  )
    return jsonResponse(
      {
        success: false,
        code: "CONFLICT",
        error:
          "Import requires current workspace and journal revisions. Reload before importing.",
      },
      origin,
      409,
    );
  const sep = env.GOOGLE_SCRIPT_URL.includes("?") ? "&" : "?";
  const upstream = await fetchImpl(
    `${env.GOOGLE_SCRIPT_URL}${sep}action=getAll&_ts=${Date.now()}`,
    { cache: "no-store" },
  );
  if (!upstream.ok) {
    return jsonResponse(
      {
        success: false,
        error: `Google Sheets returned HTTP ${upstream.status}`,
      },
      origin,
      502,
    );
  }
  const sheet = (await upstream.json()) as {
    entries?: unknown[];
    habits?: unknown[];
    settings?: { showTasksColumn?: string };
    workspace?: Record<string, unknown>;
    error?: string;
  };
  if (!Array.isArray(sheet.entries) || !Array.isArray(sheet.habits)) {
    return jsonResponse(
      {
        success: false,
        error: sheet.error || "Invalid Google Sheets payload",
      },
      origin,
      502,
    );
  }
  const journal: JournalRecord = {
    entries: sheet.entries,
    habits: sheet.habits,
    showTasksColumn: sheet.settings?.showTasksColumn !== "false",
  };
  if (sheet.workspace && !isWorkspace(sheet.workspace))
    return jsonResponse(
      {
        success: false,
        error: "Source planner is invalid. Nothing was imported.",
      },
      origin,
      400,
    );
  const oldWorkspace = before.get("workspace")
    ? safeJsonParse<Record<string, unknown>>(before.get("workspace")!.value, {})
    : {};
  if (sheet.workspace) {
    for (const key of [
      "financeLegacyHistory",
      "financeIgnoredImports",
    ] as const) {
      if (sheet.workspace[key] === undefined && oldWorkspace[key] !== undefined)
        Object.assign(sheet.workspace, { [key]: oldWorkspace[key] });
    }
  }
  if (sheet.workspace && oldWorkspace.financeReset)
    sheet.workspace = replaceFinance(
      sheet.workspace as unknown as import("../../src/workspace/model.ts").Workspace,
      oldWorkspace as unknown as import("../../src/workspace/model.ts").Workspace,
    ) as unknown as Record<string, unknown>;
  // A legacy Sheets export cannot contain the new ledger. Preserve it explicitly.
  if (sheet.workspace && oldWorkspace.financeLedger !== undefined) {
    if (!isFinanceLedger(oldWorkspace.financeLedger))
      return jsonResponse(
        {
          success: false,
          error: "Existing finance data needs recovery before import.",
        },
        origin,
        400,
      );
    sheet.workspace.financeLedger = oldWorkspace.financeLedger;
    if (
      oldWorkspace.financeLedger.accounts.length ||
      oldWorkspace.financeLedger.history.length
    ) {
      for (const key of [
        "financePortfolio",
        "financePlanning",
        "financeExpenses",
      ] as const) {
        if (oldWorkspace[key] !== undefined)
          Object.assign(sheet.workspace, { [key]: oldWorkspace[key] });
      }
    }
  }
  if (sheet.workspace && !isWorkspace(sheet.workspace))
    return jsonResponse(
      {
        success: false,
        error:
          "The source replacement would break existing finance references. Use the reviewed historical budget importer instead.",
      },
      origin,
      400,
    );
  if (
    !isJournal({
      rows: journal.entries,
      habits: journal.habits,
      showTasksColumn: journal.showTasksColumn,
    })
  )
    return jsonResponse(
      {
        success: false,
        error: "Source journal is invalid. Nothing was imported.",
      },
      origin,
      400,
    );
  const journalSerialized = JSON.stringify(journal),
    journalRevision = await sha256Hex(journalSerialized);
  const workspaceSerialized = sheet.workspace
    ? JSON.stringify(sheet.workspace)
    : null;
  const workspaceRevision = workspaceSerialized
    ? await sha256Hex(workspaceSerialized)
    : wsRevision;
  const backupId = `pre-import:${crypto.randomUUID()}`,
    now = Date.now();
  const backup = JSON.stringify({
    workspace: oldWorkspace,
    journal: before.get("journal")
      ? safeJsonParse(before.get("journal")!.value, null)
      : null,
  });
  const guardSql = `INSERT INTO kv_state(key,value,revision,updated_at) VALUES ('import-guard', CASE WHEN COALESCE((SELECT revision FROM kv_state WHERE key='workspace'),'')=? AND COALESCE((SELECT revision FROM kv_state WHERE key='journal'),'')=? THEN '{}' ELSE NULL END,'guard',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`;
  const statements = [
    { sql: guardSql, args: [wsRevision, jRevision, now] },
    {
      sql: "INSERT INTO kv_state(key,value,revision,updated_at) VALUES (?,?,?,?)",
      args: [backupId, backup, await sha256Hex(backup), now],
    },
    {
      sql: `INSERT INTO kv_state (key,value,revision,updated_at) VALUES ('journal',?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,revision=excluded.revision,updated_at=excluded.updated_at`,
      args: [journalSerialized, journalRevision, now],
    },
    ...(workspaceSerialized
      ? [
          {
            sql: `INSERT INTO kv_state (key,value,revision,updated_at) VALUES ('workspace',?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,revision=excluded.revision,updated_at=excluded.updated_at`,
            args: [workspaceSerialized, workspaceRevision, now],
          },
        ]
      : []),
    { sql: "DELETE FROM kv_state WHERE key='import-guard'" },
  ];
  try {
    await db.transaction(statements);
  } catch {
    return jsonResponse(
      {
        success: false,
        code: "CONFLICT",
        error:
          "Import was rolled back. Data may have changed; reload and retry.",
      },
      origin,
      409,
    );
  }

  return jsonResponse(
    {
      success: true,
      backupId,
      imported: {
        habits: journal.habits.length,
        entries: journal.entries.length,
        hasWorkspace: !!sheet.workspace,
      },
      workspaceRevision,
      journalRevision,
    },
    origin,
  );
}

export async function handleImportBackup(
  id: string,
  db: TursoClient,
  origin: string | null,
): Promise<Response> {
  if (!/^pre-import:[0-9a-f-]{36}$/.test(id))
    return jsonResponse(
      { success: false, error: "Invalid backup ID" },
      origin,
      400,
    );
  const result = await db.execute("SELECT value FROM kv_state WHERE key=?", [
    id,
  ]);
  if (!result.rows[0])
    return jsonResponse(
      { success: false, error: "Backup not found" },
      origin,
      404,
    );
  return jsonResponse(
    {
      success: true,
      backup: safeJsonParse(result.rows[0].value as string, null),
    },
    origin,
  );
}
