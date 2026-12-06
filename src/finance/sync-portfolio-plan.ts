import {
  syncPortfolioBalances,
  type FinancePortfolio,
} from "./portfolio-model.ts";
import type { FinancePlanning } from "./planning.ts";
import { syncSubscriptionBills } from "./subscription-bills.ts";
/** Keep balance projections in sync; fixed commitments are owner-entered bills. */
export function synchronizePortfolioPlan(
  planning: FinancePlanning,
  before: FinancePortfolio,
  after: FinancePortfolio,
  today: string,
): FinancePlanning {
  let result = planning;
  const changed = (key: keyof FinancePortfolio) =>
    JSON.stringify(before[key]) !== JSON.stringify(after[key]);
  if (changed("accounts") || changed("snapshots"))
    result = result.cycles.reduce(
      (p, c) => syncPortfolioBalances(p, after, c.id),
      result,
    );
  if(changed("subscriptions"))result=syncSubscriptionBills(result,after,today);
  return result;
}
