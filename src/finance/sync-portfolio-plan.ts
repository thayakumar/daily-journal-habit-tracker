import {
  syncPortfolioBalances,
  syncPortfolioCommitments,
  type FinancePortfolio,
} from "./portfolio-model.ts";
import type { FinancePlanning } from "./planning.ts";
/** UI and MCP use identical dependent updates; unrelated goal edits do not rewrite plans. */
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
  if (changed("loans") || changed("debtSnapshots") || changed("subscriptions"))
    result = result.cycles.reduce(
      (p, c) => syncPortfolioCommitments(p, after, c, today),
      result,
    );
  return result;
}
