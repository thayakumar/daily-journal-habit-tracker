import {financeOptions,postFinanceTransactions,applyFinanceLedgerAction} from "./finance.ts";
import {copyPreviousBudgets} from "../../../src/finance/copy-budget.ts";
import { writePurgedWorkspace } from "../transaction-purge.ts";
import { resetFinance } from "../finance-reset.ts";
import { financeResetError } from "../../../src/finance/reset.ts";
import { financeRevision } from "../../../src/finance/legacy-history.ts";
import { synchronizePortfolioPlan } from "../../../src/finance/sync-portfolio-plan.ts";
import { syncRecurringBills } from "../../../src/finance/subscription-bills.ts";
import { emptyLedger } from "../../../src/finance/ledger/model.ts";
import {
  type LedgerAction,
} from "../../../src/finance/ledger/actions.ts";
import { withLedger } from "../../../src/finance/ledger/workspace.ts";
import {
  ledgerSummary,
  ledgerCategoryTotals,
} from "../../../src/finance/ledger/calculations.ts";
import { z } from "zod";
import {
  createWorkspace,
  isWorkspace,
  isJournal,
  blankRow,
  type Workspace,
} from "../../../src/workspace/model.ts";
import {
  cycleDates,
  cycleError,
  summarizeCycle,
  emptyPlanning,
  validDate,
} from "../../../src/finance/planning.ts";
import {
  emptyPortfolio,
  portfolioTotals,
  syncPortfolioBalances,
} from "../../../src/finance/portfolio-model.ts";
import { emptySkincare } from "../../../src/skincare/model.ts";
import { computeFitnessOverview } from "../../../src/workspace/fitness-stats.ts";
import { readStateRows, sha256Hex, type JournalRecord } from "../state.ts";
import type { TursoClient } from "../turso.ts";
import {
  collections,
  collectionNames,
  type Collection,
  type Action,
  type Change,
} from "./catalog.ts";

export class ActionError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}
export function malaysiaDate() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
export interface Snapshot {
  workspace: Workspace;
  journal: JournalRecord;
  workspaceRevision: string;
  journalRevision: string;
}
export async function snapshot(db: TursoClient): Promise<Snapshot> {
  const states = await readStateRows(db);
  const workspace = states.has("workspace")
    ? JSON.parse(states.get("workspace")!.value)
    : createWorkspace();
  if (!states.has("workspace")) workspace.fitness.start = malaysiaDate();
  const journal = states.has("journal")
    ? JSON.parse(states.get("journal")!.value)
    : { entries: [], habits: [], showTasksColumn: true };
  if (
    !isWorkspace(workspace) ||
    !isJournal({
      rows: journal.entries,
      habits: journal.habits,
      showTasksColumn: journal.showTasksColumn,
    })
  ) {
    throw new ActionError(
      "INVALID_STORED_DATA",
      "Stored data is not valid. Export/repair it in the website before changing it through MCP.",
    );
  }
  return {
    workspace,
    journal,
    workspaceRevision: states.get("workspace")?.revision || "",
    journalRevision: states.get("journal")?.revision || "",
  };
}
function parent(root: unknown, path: string[]): Record<string, unknown> {
  let value = root as Record<string, unknown>;
  for (const segment of path.slice(0, -1))
    value = value[segment] as Record<string, unknown>;
  return value;
}
function hydrate(w: Workspace) {
  w.financePortfolio ??= emptyPortfolio();
  w.financePlanning ??= emptyPlanning();
  w.skincare ??= emptySkincare();
}
export function rowsOf(
  s: Snapshot,
  def: Collection,
): Record<string, unknown>[] {
  const root = def.journal ? s.journal : s.workspace;
  let value: unknown = root;
  for (const k of def.path)
    value = (value as Record<string, unknown> | undefined)?.[k];
  if (def.map)
    return Object.entries(value ?? {}).map(([id, row]) => ({
      ...(row as object),
      id,
    }));
  return (value ?? []) as Record<string, unknown>[];
}
export const readSchema = z.strictObject({
  view: z
    .enum(["summary", "collection", "settings", "finance_ledger", "finance_options"])
    .default("summary"),
  collection: z.enum(collectionNames).optional(),
  cycleId: z.string().optional(),
  id: z.string().optional(),
  query: z.string().max(200).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  offset: z.number().int().nonnegative().default(0),
  limit: z.number().int().min(1).max(100).default(30),
});
export type ReadInput = z.infer<typeof readSchema>;
export function readView(s: Snapshot, input: ReadInput) {
  const revisions = {
    workspaceRevision: s.workspaceRevision,
    journalRevision: s.journalRevision,
  };
  if(input.view==="finance_options"){
    try{return {...revisions,...financeOptions(s.workspace,malaysiaDate(),input.cycleId)};}
    catch(e){throw new ActionError("INVALID_INPUT",e instanceof Error?e.message:"Invalid finance view.");}
  }
  if (input.view === "finance_ledger") {
    const ledger = s.workspace.financeLedger ?? emptyLedger();
    return {
      ...revisions,
      ledger,
      summary: ledgerSummary(
        ledger,
        input.from ?? "0000-01-01",
        input.to ?? malaysiaDate(),
      ),
    };
  }
  if (input.view === "settings")
    return {
      ...revisions,
      settings: {
        name: s.workspace.name,
        defaultStartDay: s.workspace.financePlanning?.defaultStartDay ?? 27,
        fitness: s.workspace.fitness,
      },
      date: malaysiaDate(),
      timezone: "Asia/Kuala_Lumpur",
    };
  if (input.view === "collection") {
    const def = collections[input.collection ?? ""];
    if (!def)
      throw new ActionError(
        "UNKNOWN_COLLECTION",
        "Choose a collection from myspace_catalog.",
      );
    const query = input.query?.toLocaleLowerCase();
    const all = rowsOf(s, def).filter((row) => {
      const day = String(row.date ?? row.dateStr ?? (def.map ? row.id : ""));
      return (
        (!input.id || row.id === input.id) &&
        (!query || JSON.stringify(row).toLocaleLowerCase().includes(query)) &&
        (!input.from || (!!day && day >= input.from)) &&
        (!input.to || (!!day && day <= input.to))
      );
    });
    return {
      ...revisions,
      collection: input.collection,
      store: def.journal ? "journal" : "workspace",
      total: all.length,
      offset: input.offset,
      records: all.slice(input.offset, input.offset + input.limit),
      mutationRoute: def.ledger ? "finance_ledger / finance_transactions" : "batch",
      legacyReadOnly: !!s.workspace.financeLedger&&["expenses","transfers"].includes(input.collection??""),
    };
  }
  const today = malaysiaDate();
  const planning = s.workspace.financePlanning ?? emptyPlanning();
  const cycle = planning.cycles.find((c) => c.start <= today && c.end >= today);
  return {
    ...revisions,
    name: s.workspace.name,
    date: today,
    timezone: "Asia/Kuala_Lumpur",
    counts: Object.fromEntries(
      Object.entries(collections).map(([k, def]) => [k, rowsOf(s, def).length]),
    ),
    portfolio: portfolioTotals(
      s.workspace.financePortfolio ?? emptyPortfolio(),
    ),
    currentCycle: cycle
      ? {
          ...cycle,
          summary: (() => {
            const legacy = summarizeCycle(
              planning,
              s.workspace.financeExpenses ?? [],
              cycle,
            );
            const ledger = s.workspace.financeLedger;
            if (!ledger) return legacy;
            const actual = ledgerSummary(ledger, cycle.start, cycle.end);
            return {
              ...legacy,
              income: actual.incomeMinor / 100,
              spent: actual.spendingMinor / 100,
              surplus: actual.surplusMinor / 100,
              categories: ledgerCategoryTotals(ledger, cycle.start, cycle.end),
              source: "transaction_ledger",
              legacyForecast: legacy,
              note: "Income/spending/surplus/categories use the ledger. Budget rows and legacy transaction list are historical planning data. Read finance_ledger for account postings and actual budget allocations.",
            };
          })(),
        }
      : null,
    financeLedgerSummary: s.workspace.financeLedger
      ? ledgerSummary(
          s.workspace.financeLedger,
          cycle?.start ?? "0000-01-01",
          cycle?.end ?? today,
        )
      : undefined,
    fitness: computeFitnessOverview(s.workspace, today, "30d"),
  };
}
function applyChange(s: Snapshot, change: Change) {
  const def = collections[change.collection];
  if(def.ledger)throw new ActionError("INVALID_INPUT","Ledger collections are computed/managed records. Use finance_ledger or finance_transactions, not generic batch.");
  if(s.workspace.financeLedger&&["expenses","transfers"].includes(change.collection))throw new ActionError("INVALID_INPUT","Legacy money stores are read-only while the ledger is active. Use finance_transactions for actual money movements.");
  const root = def.journal ? s.journal : s.workspace;
  const holder = parent(root, def.path);
  const key = def.path.at(-1)!;
  const rows = rowsOf(s, def);
  const index = rows.findIndex((r) => r.id === change.id);
  if (change.operation === "create" && index >= 0)
    throw new ActionError(
      "ALREADY_EXISTS",
      `${change.collection}/${change.id} already exists. Read it before updating.`,
    );
  if (change.operation !== "create" && index < 0)
    throw new ActionError(
      "NOT_FOUND",
      `${change.collection}/${change.id} does not exist.`,
    );
  if (change.values && "id" in change.values && change.values.id !== change.id)
    throw new ActionError(
      "INVALID_INPUT",
      "The record ID is immutable. To move a date-keyed meal, delete and create in one batch.",
    );
  if (change.operation === "delete") {
    if (change.values)
      throw new ActionError("INVALID_INPUT", "Delete does not accept values.");
    rows.splice(index, 1);
  } else {
    if (!change.values)
      throw new ActionError("INVALID_INPUT", "Create/update requires values.");
    const row = def.schema.parse({
      ...(index >= 0 ? rows[index] : {}),
      ...change.values,
      id: change.id,
    }) as Record<string, unknown>;
    if (change.operation === "create") rows.push(row);
    else rows[index] = row;
  }
  holder[key] = def.map
    ? Object.fromEntries(rows.map(({ id, ...values }) => [String(id), values]))
    : rows;
}
function validate(s: Snapshot, journal: boolean) {
  if (journal) {
    if (
      !isJournal({
        rows: s.journal.entries,
        habits: s.journal.habits,
        showTasksColumn: s.journal.showTasksColumn,
      })
    )
      throw new ActionError(
        "INVALID_INPUT",
        "Journal does not satisfy the website data rules.",
      );
    const habitIds = new Set(
      s.journal.habits.map((h: unknown) => (h as { id: string }).id),
    );
    if (
      new Set(
        s.journal.entries.map(
          (r: unknown) => (r as { dateStr: string }).dateStr,
        ),
      ).size !== s.journal.entries.length
    )
      throw new ActionError(
        "DEPENDENCY",
        "Only one habit journal row is allowed per date.",
      );
    for (const entry of s.journal.entries as {
      habits: Record<string, boolean>;
    }[]) {
      if (Object.keys(entry.habits).some((id) => !habitIds.has(id)))
        throw new ActionError(
          "DEPENDENCY",
          "Habit is referenced by a day. Remove its checkmark fields in the same batch, or keep the habit.",
        );
    }
    return;
  }
  const w = s.workspace;
  const routineIds = new Set(w.recurring.map((r) => r.id));
  if ((w.recurringChecks ?? []).some((c) => !routineIds.has(c.habitId)))
    throw new ActionError(
      "DEPENDENCY",
      "Routine is referenced by completion history. Remove dependent checks in the same batch.",
    );
  for (const [key, def] of Object.entries(collections)) {
    if (def.journal) continue;
    const rows = rowsOf(s, def);
    if (new Set(rows.map((r) => r.id)).size !== rows.length)
      throw new ActionError("DEPENDENCY", `Duplicate IDs in ${key}.`);
  }
  if (!isWorkspace(w))
    throw new ActionError(
      "DEPENDENCY",
      "Changes violate website rules or leave referenced records missing (accounts, cycles, vehicles, products, habits). Remove/update dependent records in the same batch. No change was saved.",
    );
}
function reconcileRoutineHistory(
  original: Workspace,
  next: Workspace,
  ids: Set<string>,
) {
  for (const habitId of ids) {
    const routine = next.recurring.find((r) => r.id === habitId);
    if (!routine) continue;
    const old = original.recurring.find((r) => r.id === habitId);
    const oldChecks = (original.recurringChecks ?? []).filter(
      (c) => c.habitId === habitId,
    );
    let seed =
      oldChecks.map((c) => c.previousLastDone).sort()[0] ??
      old?.lastDone ??
      routine.lastDone;
    const oldLatest = oldChecks
      .map((c) => c.date)
      .sort()
      .at(-1);
    if (old && (!oldLatest || old.lastDone > oldLatest)) seed = old.lastDone;
    const checks = (next.recurringChecks ?? [])
      .filter((c) => c.habitId === habitId)
      .sort((a, b) => a.date.localeCompare(b.date));
    if (new Set(checks.map((c) => c.date)).size !== checks.length)
      throw new ActionError(
        "DEPENDENCY",
        "A routine can have only one completion per day.",
      );
    let last = seed;
    for (const check of checks) {
      if (check.date > malaysiaDate())
        throw new ActionError(
          "INVALID_INPUT",
          "Cannot complete a routine in the future.",
        );
      check.previousLastDone = last;
      last = check.date > last ? check.date : last;
    }
    routine.lastDone = last;
  }
}
function routineCheck(
  s: Snapshot,
  a: Extract<Action, { operation: "routine_check" }>,
) {
  if (a.date > malaysiaDate())
    throw new ActionError(
      "INVALID_INPUT",
      "Cannot complete a routine in the future.",
    );
  const original = structuredClone(s.workspace);
  const routine = s.workspace.recurring.find((r) => r.id === a.habitId);
  if (!routine) throw new ActionError("NOT_FOUND", "Routine not found.");
  const checks = (s.workspace.recurringChecks ??= []);
  const existing = checks.find(
    (c) => c.habitId === a.habitId && c.date === a.date,
  );
  if (!a.done && !existing && routine.lastDone === a.date)
    throw new ActionError(
      "DEPENDENCY",
      "This is a legacy completion without history. Edit the routine's lastDone date explicitly.",
    );
  if (a.done && !existing)
    checks.push({
      id: crypto.randomUUID(),
      habitId: a.habitId,
      date: a.date,
      previousLastDone: routine.lastDone,
    });
  if (!a.done && existing)
    s.workspace.recurringChecks = checks.filter((c) => c.id !== existing.id);
  reconcileRoutineHistory(original, s.workspace, new Set([a.habitId]));
}
export async function act(db: TursoClient, a: Action) {
  if (a.operation === "reset_finance") {
    if (a.startsOn > malaysiaDate())
      throw new ActionError(
        "INVALID_INPUT",
        "Finance cannot start in the future.",
      );
    return resetFinance(db, a.expectedRevision, a.startsOn);
  }
  const s = await snapshot(db);
  hydrate(s.workspace);
  let journal = a.operation === "habit_check";
  if (a.operation === "batch") {
    const stores = new Set(
      a.changes.map((c) => collections[c.collection].journal === true),
    );
    if (stores.size !== 1)
      throw new ActionError(
        "INVALID_INPUT",
        "A batch must use only workspace collections or only journal collections. Read and write each store separately.",
      );
    journal = stores.has(true);
  }
  const beforeWrite=structuredClone(s.workspace);
  const current = journal ? s.journalRevision : s.workspaceRevision;
  if (a.expectedRevision !== current)
    throw new ActionError(
      "CONFLICT",
      "Data changed since the last read. Read fresh records and review the intended change before retrying.",
    );
  if (a.operation === "batch") {
    const original = structuredClone(s.workspace);
    const affected = new Set<string>();
    for (const change of a.changes) {
      const ledger = s.workspace.financeLedger;
      if (ledger) {
        const linkedAccount = ledger.accounts.find(
          (a) => a.portfolioAccountId === change.id,
        );
        const linkedLoan = ledger.accounts.find((a) => a.loanId === change.id);
        const valuation = s.workspace.financePortfolio?.snapshots.find(
          (v) => v.id === change.id,
        );
        const debtValuation = s.workspace.financePortfolio?.debtSnapshots.find(
          (v) => v.id === change.id,
        );
        const accountId = change.values?.accountId ?? valuation?.accountId;
        const loanId = change.values?.loanId ?? debtValuation?.loanId;
        if (
          (change.id.startsWith("ledger:") &&
            ["valuations", "debt_valuations"].includes(change.collection)) ||
          (change.collection === "valuations" &&
            ledger.accounts.some((a) => a.portfolioAccountId === accountId)) ||
          (change.collection === "debt_valuations" &&
            ledger.accounts.some((a) => a.loanId === loanId)) ||
          (change.collection === "accounts" &&
            linkedAccount &&
            (change.operation === "delete" ||
              ["name", "kind", "trackingFrom", "closedOn"].some((k) =>
                Object.hasOwn(change.values ?? {}, k),
              ))) ||
          (change.collection === "loans" &&
            linkedLoan &&
            (change.operation === "delete" ||
              ["name", "balance", "asOf"].some((k) =>
                Object.hasOwn(change.values ?? {}, k),
              ))) ||
          (change.collection === "expenses" &&
            ledger.transactions.some((t) => t.legacyId === change.id))
        )
          throw new ActionError(
            "DEPENDENCY",
            "This financial record is maintained by the transaction ledger. Use finance_ledger to edit, reverse, close or adjust it.",
          );
      }
      if (change.collection === "routine_checks") {
        const before = s.workspace.recurringChecks?.find(
          (c) => c.id === change.id,
        );
        if (before) affected.add(before.habitId);
        if (typeof change.values?.habitId === "string")
          affected.add(change.values.habitId);
      }
      applyChange(s, change);
      if (change.collection === "routine_checks") {
        const after = s.workspace.recurringChecks?.find(
          (c) => c.id === change.id,
        );
        if (after) affected.add(after.habitId);
      }
    }
    reconcileRoutineHistory(original, s.workspace, affected);
    for(const change of a.changes){
      if(change.collection==="budget_rows"&&change.id.startsWith("portfolio:")){
        const p=s.workspace.financePlanning!;p.commitmentOverrides=[...new Set([...(p.commitmentOverrides??[]),change.id])];
      }
    }
    s.workspace.financePlanning = synchronizePortfolioPlan(
      s.workspace.financePlanning ?? emptyPlanning(),
      original.financePortfolio ?? emptyPortfolio(),
      s.workspace.financePortfolio ?? emptyPortfolio(),
      malaysiaDate(),
      s.workspace.financeLedger,
    );
    if(a.changes.some(change=>change.collection==="cycles"))s.workspace.financePlanning=syncRecurringBills(s.workspace.financePlanning,s.workspace.financePortfolio??emptyPortfolio(),malaysiaDate(),undefined,s.workspace.financeLedger);
    const history = (s.workspace.financeLegacyHistory ??= []);
    if (
      JSON.stringify(original.financePortfolio) !==
      JSON.stringify(s.workspace.financePortfolio)
    )
      history.push(
        financeRevision(
          "portfolio",
          "portfolio",
          original.financePortfolio,
          s.workspace.financePortfolio,
        ),
      );
    if (
      JSON.stringify(original.financePlanning) !==
      JSON.stringify(s.workspace.financePlanning)
    )
      history.push(
        financeRevision(
          "planning",
          "planning",
          original.financePlanning,
          s.workspace.financePlanning,
        ),
      );
    for (const change of a.changes.filter((c) => c.collection === "expenses")) {
      const before = original.financeExpenses?.find((e) => e.id === change.id),
        after = s.workspace.financeExpenses?.find((e) => e.id === change.id);
      if (JSON.stringify(before) !== JSON.stringify(after))
        history.push(financeRevision("expense", change.id, before, after));
    }
  } else if (a.operation === "finance_ledger" || a.operation === "finance_transactions" || a.operation === "copy_previous_budgets") {
    try {
      if(a.operation==="finance_ledger")s.workspace=applyFinanceLedgerAction(s.workspace,a.action as LedgerAction,malaysiaDate());
      else if(a.operation==="finance_transactions")s.workspace=postFinanceTransactions(s.workspace,malaysiaDate(),a.cycleId,a.drafts,a.people,a.allowDuplicates);
      else {
        const before=s.workspace.financePlanning!;
        if(!before.cycles.some(c=>c.id===a.cycleId))throw Error("Salary cycle not found.");
        s.workspace.financePlanning=copyPreviousBudgets(before,a.cycleId,()=>crypto.randomUUID());
        if(JSON.stringify(before)!==JSON.stringify(s.workspace.financePlanning))s.workspace.financeLegacyHistory=[...(s.workspace.financeLegacyHistory??[]),financeRevision("planning",a.cycleId,before,s.workspace.financePlanning)];
      }
    } catch (e) {throw new ActionError("INVALID_INPUT",e instanceof Error?e.message:"Invalid finance action.");}
  } else if (a.operation === "habit_check") {
    if (a.date > malaysiaDate())
      throw new ActionError(
        "INVALID_INPUT",
        "Cannot check a habit in the future.",
      );
    if (!(s.journal.habits as { id: string }[]).some((h) => h.id === a.habitId))
      throw new ActionError("NOT_FOUND", "Habit not found.");
    let row = (s.journal.entries as ReturnType<typeof blankRow>[]).find(
      (r) => r.dateStr === a.date,
    );
    if (!row) {
      row = blankRow(a.date);
      s.journal.entries.push(row);
    }
    row.habits[a.habitId] = a.done;
  } else if (a.operation === "routine_check") routineCheck(s, a);
  else if (a.operation === "create_cycle") {
    if (!validDate(`${a.month}-01`))
      throw new ActionError("INVALID_INPUT", "Invalid month.");
    const planning = s.workspace.financePlanning!;
    const cycle = {
      id: a.id,
      month: a.month,
      ...cycleDates(a.month, a.startDay ?? planning.defaultStartDay),
    };
    const error = cycleError(cycle, planning.cycles);
    if (error || planning.cycles.some((c) => c.id === a.id))
      throw new ActionError(
        "INVALID_INPUT",
        error || "Cycle ID already exists.",
      );
    planning.cycles.push(cycle);
    s.workspace.financePlanning=syncRecurringBills(planning,s.workspace.financePortfolio??emptyPortfolio(),malaysiaDate(),cycle.id,s.workspace.financeLedger);
  } else if (
    a.operation === "sync_commitments" ||
    a.operation === "sync_balances"
  ) {
    if(a.operation==="sync_balances"&&s.workspace.financeLedger)throw new ActionError("INVALID_INPUT","Monthly balance projections are legacy-only. Read finance_options for current balances; use finance_ledger for balance corrections.");
    const p = s.workspace.financePlanning!;
    const cycle = p.cycles.find((c) => c.id === a.cycleId);
    if (!cycle) throw new ActionError("NOT_FOUND", "Salary cycle not found.");
    s.workspace.financePlanning =
      a.operation === "sync_commitments"
        ? syncRecurringBills(
            p,
            s.workspace.financePortfolio!,
            malaysiaDate(),
            cycle.id,
            s.workspace.financeLedger,
          )
        : syncPortfolioBalances(p, s.workspace.financePortfolio!, cycle.id);
  } else if (a.operation === "settings") {
    if (a.name !== undefined) s.workspace.name = a.name;
    if (a.defaultStartDay !== undefined)
      s.workspace.financePlanning!.defaultStartDay = a.defaultStartDay;
    if (a.fitness !== undefined) s.workspace.fitness = a.fitness;
  }
  if (!journal) {
    const error = financeResetError(s.workspace);
    if (error) throw new ActionError("INVALID_INPUT", error);
  }
  validate(s, journal);
  if (!journal)
    s.workspace.updatedAt = Math.max(Date.now(), s.workspace.updatedAt + 1);
  const data = journal ? s.journal : s.workspace;
  const serialized = JSON.stringify(data);
  const revision = await sha256Hex(serialized);
  const key = journal ? "journal" : "workspace";
  const purging=!journal&&s.workspace.financeLedger?.deletedTransactionIds?.some(id=>!beforeWrite.financeLedger?.deletedTransactionIds?.includes(id));
  const result = purging && current ? await writePurgedWorkspace(db,beforeWrite,s.workspace,current,serialized,revision,Date.now()) : current
    ? await db.execute(
        "UPDATE kv_state SET value = ?, revision = ?, updated_at = ? WHERE key = ? AND revision = ?",
        [serialized, revision, Date.now(), key, current],
      )
    : await db.execute(
        "INSERT INTO kv_state (key, value, revision, updated_at) SELECT ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM kv_state WHERE key = ?)",
        [key, serialized, revision, Date.now(), key],
      );
  if (result.affectedRowCount !== 1)
    throw new ActionError(
      "CONFLICT",
      "Another device saved while this action was running. Read current data before retrying.",
    );
  return {
    success: true,
    store: key,
    revision,
    operation: a.operation,
    changed:
      a.operation === "batch"
        ? a.changes.map((c) => ({
            collection: c.collection,
            operation: c.operation,
            id: c.id,
          }))
        : undefined,
    note: "Website picks up this revision through its normal sync. If a response is lost, read the affected records before retrying; never assume a timed-out write failed.",
  };
}
