import type { Workspace } from "../workspace/model.ts";
import { emptyLedger, ledgerDate } from "./ledger/model.ts";
import { emptyPortfolio } from "./portfolio-model.ts";
import { activeMonth, cycleDates } from "./planning.ts";
export interface FinanceReset {
  id: string;
  at: string;
  startsOn: string;
}
export function isFinanceReset(value: unknown): value is FinanceReset {
  if (!value || typeof value !== "object") return false;
  const r = value as FinanceReset;
  return (
    typeof r.id === "string" &&
    !!r.id &&
    typeof r.at === "string" &&
    Number.isFinite(Date.parse(r.at)) &&
    ledgerDate(r.startsOn)
  );
}
export function replaceFinance(
  target: Workspace,
  source: Workspace,
): Workspace {
  const result = { ...target };
  for (const key of Object.keys(result))
    if (key.startsWith("finance"))
      delete (result as unknown as Record<string, unknown>)[key];
  for (const [key, value] of Object.entries(source))
    if (key.startsWith("finance"))
      Object.assign(result, { [key]: structuredClone(value) });
  return result;
}
export function freshFinance(
  workspace: Workspace,
  reset: FinanceReset,
): Workspace {
  const configured = workspace.financePlanning?.defaultStartDay;
  const day =
      Number.isInteger(configured) &&
      Number(configured) >= 1 &&
      Number(configured) <= 31
        ? Number(configured)
        : 27,
    month = activeMonth(reset.startsOn, day),
    dates = cycleDates(month, day);
  return replaceFinance(workspace, {
    financeReset: reset,
    financeLedger: emptyLedger(),
    financePortfolio: emptyPortfolio(),
    financeExpenses: [],
    financeIgnoredImports: [],
    financeLegacyHistory: [],
    financePlanning: {
      defaultStartDay: day,
      cycles: [
        {
          id: `finance-start:${reset.id}`,
          month,
          start: dates.start < reset.startsOn ? reset.startsOn : dates.start,
          end: dates.end,
        },
      ],
      rows: [],
    },
  } as unknown as Workspace);
}
// The reset ID protects against stale data. Its original date is only a fallback:
// the owner's edited starting cycle controls when new records may begin.
export function financeStartsOn(workspace: Workspace): string | undefined {
  const reset = workspace.financeReset;
  if (!reset) return undefined;
  const cycle = workspace.financePlanning?.cycles.find(
    (c) => c.id === `finance-start:${reset.id}`,
  );
  return cycle && ledgerDate(cycle.start) ? cycle.start : reset.startsOn;
}
export function financeResetError(workspace: Workspace): string | null {
  const reset = workspace.financeReset;
  if (!reset) return null;
  if ((workspace.financeExpenses?.length ?? 0) > 0)
    return "Expense-only records have been retired. Record expenses in Transactions.";
  const startsOn = financeStartsOn(workspace)!;
  const before = (date: string) => date < startsOn;
  if (
    workspace.financeLedger?.transactions.some((t) => before(t.date)) ||
    workspace.financeLedger?.checkpoints.some((c) => before(c.date)) ||
    workspace.financeLedger?.occurrences.some((o) => before(o.dueDate)) ||
    workspace.financePortfolio?.snapshots.some((s) => before(s.date) && !workspace.financeLedger?.accounts.some(a => a.portfolioAccountId === s.accountId && s.id === `ledger:balance:${a.id}`)) ||
    workspace.financePortfolio?.debtSnapshots.some((s) => before(s.date)) ||
    workspace.financePortfolio?.flows.some((s) => before(s.date)) ||
    workspace.financePortfolio?.loans.some((l) => before(l.asOf)) ||
    workspace.financePlanning?.cycles.some((c) => before(c.end))
  )
    return `Finance starts on ${startsOn}. Earlier records cannot be restored into this clean start.`;
  return null;
}
