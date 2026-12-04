import { freshFinance, type FinanceReset } from "../../src/finance/reset.ts";
import { isWorkspace, type Workspace } from "../../src/workspace/model.ts";
import { ledgerDate } from "../../src/finance/ledger/model.ts";
import { readStateRows, sha256Hex } from "./state.ts";
import type { TursoClient, SqlStatement } from "./turso.ts";
/** Owner-only MCP operation. No backup containing the deleted finance data is created. */
export async function resetFinance(
  db: TursoClient,
  expectedRevision: string,
  startsOn: string,
) {
  if (!ledgerDate(startsOn)) throw Error("Invalid finance starting date.");
  const states = await readStateRows(db),
    saved = states.get("workspace");
  if (!saved || saved.revision !== expectedRevision)
    throw Error(
      "CONFLICT: Workspace changed. Read the current revision before resetting.",
    );
  const original = JSON.parse(saved.value) as Workspace;
  const reset: FinanceReset = {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    startsOn,
  };
  const next = freshFinance(original, reset);
  next.updatedAt = Math.max(Date.now(), original.updatedAt + 1);
  if (!isWorkspace(next))
    throw Error(
      "Reset would change invalid non-finance records; repair them first.",
    );
  const serialized = JSON.stringify(next),
    revision = await sha256Hex(serialized),
    now = Date.now();
  const statements: SqlStatement[] = [
    {
      sql: "INSERT INTO kv_state(key,value,revision,updated_at) VALUES ('finance-reset-guard',CASE WHEN (SELECT revision FROM kv_state WHERE key='workspace')=? THEN '{}' ELSE NULL END,'guard',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      args: [expectedRevision, now],
    },
    {
      sql: "UPDATE kv_state SET value=?,revision=?,updated_at=? WHERE key='workspace' AND revision=?",
      args: [serialized, revision, now, expectedRevision],
    },
  ];
  const backups = await db.execute(
    "SELECT key,value FROM kv_state WHERE key LIKE 'pre-import:%'",
  );
  for (const row of backups.rows) {
    const backup = JSON.parse(String(row.value));
    if (backup.workspace) {
      backup.workspace = freshFinance(backup.workspace, reset);
      const value = JSON.stringify(backup);
      statements.push({
        sql: "UPDATE kv_state SET value=?,revision=?,updated_at=? WHERE key=?",
        args: [value, await sha256Hex(value), now, String(row.key)],
      });
    }
  }
  statements.push(
    { sql: "DELETE FROM media_staging WHERE kind='receipt'" },
    { sql: "DELETE FROM kv_state WHERE key='finance-reset-guard'" },
  );
  await db.transaction(statements);
  return {
    success: true,
    revision,
    financeReset: reset,
    financeRecordsCleared: true,
    financeBackupsScrubbed: backups.rows.length,
    receiptMappingsCleared: true,
    otherPagesPreserved: true,
  };
}
