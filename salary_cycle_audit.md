# Salary-cycle dependency review

Reviewed: 6 December 2026. Scope: finance screens, form defaults, domain validation, reports, ledger projections, imports, reset rules and MCP actions. Evidence below is source inference unless specifically marked as executed. No production records were changed during this review.

## Required ownership rule

**Only Transactions and Monthly Budget belong to salary cycles.** Accounts, investments, loans, subscriptions, goals and goal allocations are ongoing records. Changing a cycle must not reset their amounts, limit their creation dates or change which master records exist. Subscriptions may generate bills into Monthly Budget; this does not make the subscription itself cycle-owned.

The account/loan creation restrictions were repaired in the preceding change. This review implements the requested allocation default and reports the remaining dependencies; it does not silently migrate or remove historical records.

## Goal allocation default implemented

Opening a new allocation or changing its account fills Amount from that account’s latest dated balance across all cycles, less existing allocations. Saved allocations retain their amounts when opened for editing. Changing accounts while editing excludes the allocation being edited from reservations. A missing balance or fully allocated account defaults to RM0, visibly displayed. The amount remains editable and saving still checks availability.

Example: KAF holds RM10,341.57 with no reservations → default RM10,341.57. If RM100.01 is already reserved, default RM10,241.56. An allocation earmarks funds; it does not move bank money or create an expense.

Sources: `src/finance/goal-allocation.ts::availableGoalFunds`, `src/finance/Portfolio.tsx::open/changeDraft/save`, `src/finance/portfolio/PortfolioEditorDialog.tsx`.

## Remaining links outside Transactions and Monthly Budget

| Location | Current dependency and effect | Recommended treatment |
| --- | --- | --- |
| Portfolio shell | `Finance.tsx` passes the selected cycle into Portfolio and displays an “Optional monthly comparison” salary-cycle selector there. | Move cycle comparison controls/results into Monthly Budget. Portfolio should use latest values and independent date ranges. |
| Portfolio overview reconciliation | `Portfolio.tsx::summary/recon` and `PortfolioOverviewTab` compare that cycle’s income/spending/surplus against cycle opening/closing balances. Changing cycles changes this report, although headline assets/net worth use the account-wide `portfolioTotals(p)`. | Keep the comparison under Monthly Budget; retain global net worth in Portfolio. Do not describe the comparison as a Portfolio-wide balance. |
| Account and loan balance forms | `portfolio/fields.ts` offers Current/Opening/Closing phases. `Portfolio.tsx::changeDraft` assigns the selected cycle and snaps dates to its boundaries for Opening/Closing. `portfolio-model.ts::portfolioCycleError` rejects mismatched cycle/phase dates. Current records with an empty cycle ID are already independent. | Use dated observations for Portfolio. Derive cycle opening/closing views for Monthly Budget without making users assign balances to cycles. Preserve existing phase records as historical observations. |
| Shared Portfolio save validation | `Portfolio.tsx::commit` validates the entire Portfolio with `portfolioCycleError`. An invalid old cycle-bound snapshot can therefore block saving an unrelated account, subscription, goal or allocation. | Validate changed independent records and their references separately. Restrict cycle checks to monthly reporting projections; repair orphaned historical references explicitly. |
| Account balance history tools | `Portfolio.tsx::carry/importBalances` and `PortfolioAccountsTab` require a selected cycle for copying previous closing balances to opening or importing Monthly Budget balance rows. Accounts themselves remain global. | Retire carry-forward as manual data entry when the latest dated balance suffices. Put any retained monthly reconciliation/import tool in Monthly Budget and preserve source records. |
| Investment/gold performance | `Portfolio.tsx::perfRows` calls `portfolio-model.ts::investmentPerformance(p, cycle)`. It requires cycle opening and closing snapshots, and filters deposits/withdrawals by that cycle. No independent date-range performance view exists here. | Report investment returns across chosen dates or since purchase. Monthly Budget may show an optional cycle slice. Do not remove contribution/withdrawal adjustments from return calculations. |
| Portfolio simulator | `PortfolioSimulatorTab` uses the selected cycle’s budget summary and `syncPortfolioCommitments` to estimate affordability. Its available-cash context therefore changes with the cycle. Forecasting here does not write those loan forecasts into actual bills. | Make the simulation use current balances and an explicit planning horizon. If borrowing room uses a monthly budget, show that as an optional, clearly named budget input. |
| Subscription editor | Subscription records have no cycle ID, but `portfolio/fields.ts` still offers “Link an existing monthly commitment” from the currently selected cycle. | Remove the cycle-specific master-record selector; retain stable subscription IDs and automatic bill generation. Preserve existing `planName` aliases for deduplication until migrated. |
| Reconciliation checkpoints/reset boundary | `reset.ts::financeResetError` still rejects checkpoints earlier than `financeStartsOn`, which follows the edited first salary cycle. Accounts, loan baselines and Portfolio balance observations no longer have that restriction. | Decide checkpoints by their account/balance dates, independently of salary cycles. Keep reset-generation protection and the deliberate transaction-history start. |
| Ledger period projections | `ledger/project-periods.ts::projectLedgerPeriods` generates opening/closing snapshots for each cycle, stored in Portfolio snapshot collections with `ledger:period:` IDs. They support monthly reports but are not separate actual transactions. | Keep these as derived monthly reporting data. Portfolio latest-balance calculations must continue using actual dated observations; never add period snapshots together as assets. Preserve historical links until report readers are migrated. |
| Portfolio → Monthly Budget balance sync | `sync-portfolio-plan.ts::synchronizePortfolioPlan` calls `portfolio-model.ts::syncPortfolioBalances` over saved cycles when accounts or snapshots change, creating/updating monthly balance rows. | A one-way reporting projection into Monthly Budget is acceptable. Keep account identity, current value and creation independent of the selected cycle; do not make the projection an alternative source of truth. |
| Legacy import and MCP compatibility | `legacy-import.ts` imports old monthly cycles/rows and then projects balances into those cycles. `worker/src/mcp/data.ts` retains cycle-based `sync_balances`/`sync_commitments` operations; catalogs retain historical snapshot/flow cycle IDs. | Preserve historical IDs during migration. Keep these explicitly monthly reporting/budget operations; remove obsolete carry/sync UI paths only after identifying their consumers. New account/loan/goal commands must not require a cycle. |

## Links that are appropriate

- `Finance.tsx`, `MonthlyBudget.tsx`, `planning.ts` and `components/BudgetDialogs.tsx`: cycle selection, cycle dates, income plans, bills and budget allocations.
- `ledger/LedgerWorkspace.tsx`, `LedgerTransactionDialog.tsx`, `LedgerHistory.tsx`, `LedgerStatementImport.tsx` and `components/StatementImport.tsx`: entry/history/import date ranges and matching actual payments to that cycle’s bills/budgets. Actual postings remain dated records; viewing another cycle does not move money.
- `ledger/entry-plans.ts`: projects Monthly Budget bills and allocations into transaction choices and persists referenced dependencies with the payment.
- `subscription-bills.ts::syncSubscriptionBills`: generates applicable bills in monthly budgets from independent subscription renewal dates. The subscription itself remains one ongoing record; generated bill IDs include the destination cycle.
- `worker/src/mcp/data.ts`: current-cycle transaction summaries and create-cycle commands. Global account/loan/goal data should be read independently of those transaction summaries.

## Confirmed independent records/calculations

- Accounts, loans, goals and goal allocations do not have a salary-cycle ID in their master-record models.
- `portfolioTotals(p)` reads latest account/debt values, not a selected cycle’s totals.
- `goalProgress(p, goal, today)` uses account-wide latest balances and allocations. Its planned monthly contribution is a calendar-based projection input, not a salary-cycle membership field.
- Subscriptions have renewal dates/frequency, and persist across cycles.
- New Portfolio movement entries are saved with an empty cycle ID; legacy movement cycle IDs and the “Already included in this cycle…” field still exist. Keep actual money movements dated and independent; any budget classification belongs in Transactions/Monthly Budget.
- Loan and subscription tab components still accept some cycle-related props for compatibility, but their removed manual commitment-sync controls do not run. Passing an unused prop alone does not restrict record creation.
- Worker scheduled maintenance handles media storage, not recurring finance postings. There is no automatic salary-cycle loan repayment that changes bank balances.

## Verification and limits

Allocation unit checks cover current versus older balances, integer-cent arithmetic, other reservations, editing exclusions, missing balances and overallocated accounts. The Portfolio browser scenario checks the account-selection default and retains the excessive-allocation save check. Build, Worker types, repository tests and deployment checks are recorded with the accompanying change.

The remaining-link table is a source review, not a claim that all those dependencies have been removed. No existing phase records, allocations, cycles or transactions were migrated/deleted. A follow-up decoupling change should preserve historical amounts and verify that changing the selected cycle leaves accounts, current net worth, loans and goal progress unchanged.
