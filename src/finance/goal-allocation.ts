import { latestSnapshot, type FinancePortfolio } from "./portfolio-model.ts";

/** Account-wide available funds, independent of any selected salary cycle. */
export function availableGoalFunds(p: FinancePortfolio, accountId: string, allocationId?: string): number {
  const balance = Math.round((latestSnapshot(p, accountId)?.value ?? 0) * 100);
  const assigned = p.allocations.filter(a => a.accountId === accountId && a.id !== allocationId)
    .reduce((sum, a) => sum + Math.round(a.amount * 100), 0);
  return Math.max(0, balance - assigned) / 100;
}
