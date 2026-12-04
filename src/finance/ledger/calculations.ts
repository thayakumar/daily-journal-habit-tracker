import {
  isLiability,
  type FinanceLedger,
  type LedgerAccount,
} from "./model.ts";
export function accountBalance(
  ledger: FinanceLedger,
  account: LedgerAccount,
  date = "9999-12-31",
): number {
  if (date < account.openingDate) return 0;
  return (
    account.openingMinor +
    ledger.transactions
      .filter(
        (t) =>
          t.status === "posted" && t.balanceMode === "apply" && t.date <= date,
      )
      .flatMap((t) => t.postings)
      .filter((p) => p.accountId === account.id)
      .reduce((n, p) => n + p.deltaMinor, 0)
  );
}
export function ledgerSummary(
  ledger: FinanceLedger,
  start: string,
  end: string,
) {
  const rows = ledger.transactions.filter(
    (t) => t.status === "posted" && t.date >= start && t.date <= end,
  );
  const incomeMinor = rows
    .filter((t) => t.kind === "income")
    .reduce((s, t) => s + t.amountMinor, 0);
  const spendingMinor = rows
    .filter((t) => t.kind !== "income")
    .flatMap((t) => t.allocations)
    .reduce((s, a) => s + a.amountMinor, 0);
  const assetsMinor =
    ledger.accounts
      .filter((a) => !isLiability(a))
      .reduce((s, a) => s + accountBalance(ledger, a, end), 0) +
    ledger.accounts
      .filter((a) => a.kind === "credit")
      .reduce((s, a) => s + Math.max(0, -accountBalance(ledger, a, end)), 0);
  const debtMinor = ledger.accounts
    .filter(isLiability)
    .reduce((s, a) => s + Math.max(0, accountBalance(ledger, a, end)), 0);
  return {
    incomeMinor,
    spendingMinor,
    surplusMinor: incomeMinor - spendingMinor,
    assetsMinor,
    debtMinor,
    netWorthMinor: assetsMinor - debtMinor,
  };
}
export function budgetResult(ledger: FinanceLedger, id: string) {
  const budget = ledger.budgets.find((b) => b.id === id);
  if (!budget) throw Error("Budget not found.");
  const spentMinor = ledger.transactions
    .filter(
      (t) =>
        t.status === "posted" && t.date >= budget.start && t.date <= budget.end,
    )
    .flatMap((t) => t.allocations)
    .filter((a) => a.budgetId === id)
    .reduce((s, a) => s + a.amountMinor, 0);
  return { spentMinor, remainingMinor: budget.limitMinor - spentMinor };
}
export function occurrenceResult(ledger: FinanceLedger, id: string) {
  const occurrence = ledger.occurrences.find((o) => o.id === id);
  if (!occurrence) throw Error("Planned occurrence not found.");
  const paidMinor = ledger.transactions
    .filter((t) => t.status === "posted" && t.occurrenceId === id)
    .reduce((s, t) => s + t.amountMinor, 0);
  return {
    paidMinor,
    outstandingMinor:
      occurrence.state === "scheduled"
        ? Math.max(0, occurrence.expectedMinor - paidMinor)
        : 0,
  };
}
export function checkpointResult(ledger: FinanceLedger, id: string) {
  const checkpoint = ledger.checkpoints.find((c) => c.id === id);
  if (!checkpoint) throw Error("Statement checkpoint not found.");
  const account = ledger.accounts.find((a) => a.id === checkpoint.accountId);
  if (!account) throw Error("Account not found.");
  const expectedMinor = accountBalance(ledger, account, checkpoint.date);
  return {
    expectedMinor,
    differenceMinor: checkpoint.observedMinor - expectedMinor,
  };
}

export function ledgerCategoryTotals(
  ledger: FinanceLedger,
  start: string,
  end: string,
) {
  const totals = new Map<string, number>();
  for (const t of ledger.transactions.filter(
    (t) =>
      t.status === "posted" &&
      t.kind !== "income" &&
      t.date >= start &&
      t.date <= end,
  ))
    for (const a of t.allocations)
      totals.set(a.categoryId, (totals.get(a.categoryId) ?? 0) + a.amountMinor);
  return [...totals]
    .map(([id, minor]) => ({
      name:
        ledger.categories.find((c) => c.id === id)?.name ?? "Unknown category",
      amount: minor / 100,
    }))
    .sort((a, b) => b.amount - a.amount);
}
