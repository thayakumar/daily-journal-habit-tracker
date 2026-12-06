import type { FinancePlanning } from "../planning.ts";
import { parseMoneyMinor, type FinanceLedger, type TransactionDraft } from "./model.ts";
import type { LedgerAction } from "./actions.ts";

/** Offer monthly plan choices without writing a second copy just by opening a page. */
export function entryLedger(ledger: FinanceLedger, plan?: FinancePlanning): FinanceLedger {
  const result = structuredClone(ledger);
  if (!result.categories.some(c => c.kind === "expense" && !c.archived && c.name.toLowerCase() === "commitments")) {
    let id = "expense:commitments";
    while (result.categories.some(c => c.id === id)) id += ":new";
    result.categories.push({ id, name: "Commitments", kind: "expense" });
  }
  for (const row of plan?.rows ?? []) {
    const cycle = plan?.cycles.find(c => c.id === row.cycleId);
    if (!cycle) continue;
    const id = `plan:${row.id}`;
    if (row.kind === "budget" && !result.budgets.some(b => b.id === id))
      result.budgets.push({ id, name: row.name, start: cycle.start, end: cycle.end, limitMinor: parseMoneyMinor(row.amount), accountIds: [], categoryIds: [], kind: "daily", cycleId: cycle.id });
    if (row.kind === "commitment" && !result.occurrences.some(o => o.id === id))
      result.occurrences.push({ id, name: row.name, kind: "expense", dueDate: cycle.start, expectedMinor: parseMoneyMinor(row.amount), state: "scheduled", cycleId: cycle.id, sourceId: row.id, note: "Exact bill amount from Fixed commitments. Payment is recorded once in Transactions." });
    const occurrence = result.occurrences.find(o => o.id === id && o.sourceId === row.id);
    if (row.kind === "commitment" && occurrence) {
      occurrence.name = row.name;
      occurrence.expectedMinor = parseMoneyMinor(row.amount);
    }
    const budget = result.budgets.find(b => b.id === id && b.cycleId === cycle.id);
    if (row.kind === "budget" && budget) {
      budget.name = row.name;
      budget.limitMinor = parseMoneyMinor(row.amount);
    }
  }
  return result;
}

/** Persist only referenced plan choices, in the same atomic update as the payment. */
export function entryDependencies(saved: FinanceLedger, choices: FinanceLedger, draft: TransactionDraft): LedgerAction[] {
  const actions: LedgerAction[] = [];
  const categoryIds = new Set([draft.categoryId, ...(draft.allocations ?? []).map(a => a.categoryId)]);
  const budgetIds = new Set([draft.budgetId, ...(draft.allocations ?? []).map(a => a.budgetId)]);
  for (const category of choices.categories)
    if (categoryIds.has(category.id) && !saved.categories.some(c => c.id === category.id)) actions.push({ type: "save_category", category });
  for (const budget of choices.budgets)
    if (budgetIds.has(budget.id) && JSON.stringify(saved.budgets.find(b => b.id === budget.id)) !== JSON.stringify(budget)) actions.push({ type: "save_budget", budget });
  const occurrence = choices.occurrences.find(o => o.id === draft.occurrenceId);
  if (occurrence && JSON.stringify(saved.occurrences.find(o => o.id === occurrence.id)) !== JSON.stringify(occurrence)) actions.push({ type: "save_occurrence", occurrence });
  return actions;
}
