import type { FinanceLedger } from "./ledger/model.ts";
import {
  syncPortfolioBalances,
  type FinancePortfolio,
} from "./portfolio-model.ts";
import type { FinancePlanning } from "./planning.ts";
import { syncRecurringBills } from "./subscription-bills.ts";
/** Keep balance projections in sync; fixed commitments are owner-entered bills. */
export function synchronizePortfolioPlan(
  planning: FinancePlanning,
  before: FinancePortfolio,
  after: FinancePortfolio,
  today: string,
  ledger?: FinanceLedger,
): FinancePlanning {
  let result = planning;
  const changed = (key: keyof FinancePortfolio) =>
    JSON.stringify(before[key]) !== JSON.stringify(after[key]);
  if (changed("accounts") || changed("snapshots"))
    result = result.cycles.reduce(
      (p, c) => syncPortfolioBalances(p, after, c.id),
      result,
    );
  if(changed("subscriptions")||changed("loans")||changed("debtSnapshots"))result=syncRecurringBills(result,after,today,undefined,ledger);
  return result;
}
