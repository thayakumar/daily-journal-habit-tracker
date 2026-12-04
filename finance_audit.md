# Finance audit and implementation record

**Updated:** 4 December 2026 (Asia/Kuala_Lumpur)
**Source baseline:** `67a2f6f1b8bcf42f8b847ced0c07c72ef0231e8e`
**Status:** Implementation authorized by the owner and prepared on `feat/finance-ledger-and-audit-repairs`. Verification uses synthetic data only. Production records have not been migrated or modified. The deployment and remaining limitations are recorded in section 9.

This document retains all 39 findings from the previous audit and adds three explicit requirements from the owner's follow-up: actual income entry, funding-account versus budget separation, and reconciliation of unexplained balance changes. IDs are stable references, not implementation order. The implementation sequence is in section 8.

## Using the repaired finance model

Use **Finance → Transactions** for new money events. **Legacy expenses** retains older records and their correction/import workflows. Legacy forecasts remain labelled separately; they are not added to the new ledger's actual totals.

1. **Accounts:** enter reviewed opening balances for each bank, wallet, cash holding, investment and debt. Existing Portfolio accounts have a **Review opening** action. Confirm the observation date and whether it includes that day's transactions. The app does not infer old funding accounts or deduct historical expenses again.
2. **Income:** select the receiving account and Salary, Hibah / Bank interest, Other income or a custom category. RM0.01 is one sen. Cash from someone else is income; withdrawing your own bank money into Cash is a transfer.
3. **Plans:** review this cycle's Monthly Budget income/commitment plans, correct their due dates and types, and link actual transactions when paid or received. A plan alone never changes balances. Loan repayment separates principal from interest/fees.
4. **Budgets:** create an explicit daily envelope and, when needed, a separate one-off envelope. Choose the paying bank and budget independently. An unbudgeted purchase still counts in total spending. Category/payment splits must add up.
5. **Reconcile:** record a bank statement observation. A difference of -RM200 remains visible until the missing event is recorded or a correction is explained. A statement observation does not silently overwrite the account balance.
6. **Correct:** edit a transaction, reverse it, or undo its reversal. History keeps previous values. Receipts can be attached, replaced, removed and previewed inside the page. Referenced accounts/categories/plans cannot be deleted out from under their transactions; close/archive/cancel them instead.

The ledger is stored inside the existing Turso `workspace` record. All postings in one event save together under the existing workspace revision check. New accounts receive stable Portfolio links; reviewing an existing account reuses its ID. Original observations that collide with derived figures remain visible as superseded observations. Derived cycle boundaries and investment capital movements keep Portfolio calculations aligned with the ledger.

The numbered findings below describe the audited baseline, rather than the behavior of every updated screen. Section 9 maps them to the implementation and evidence.

## 1. The root problem, including the new examples

The current module combines three separate records:

1. Expense Tracker: positive expenses with date, description, amount, category and receipt.
2. Monthly Budget: cycle-level income, commitment, budget and balance rows.
3. Portfolio: separately recorded account/debt valuations and movement annotations.

They do not form one posted transaction ledger. A correct recorded bank balance can therefore coexist with a missing purchase, missing income receipt, or incorrectly calculated surplus. Adding category names alone will not fix that separation.

### 1.1 Source investigation

| Current source | What it implements | Consequence |
| --- | --- | --- |
| [FinanceExpense](src/workspace/model.ts#L161) and [Expense](src/finance/types.ts#L1) | An expense has one category and positive amount; no transaction type, paying/receiving account, income source, commitment occurrence, or budget allocation. | The entry form cannot record a salary/hibah receipt or identify that a purchase came from MAE rather than Shopee Bank. |
| [Category](src/finance/types.ts#L12) and [ExpenseForm](src/finance/components/ExpenseForm.tsx#L28) | Six fixed expense choices: transport, groceries, lifestyle, entertainment, food, unknown. | Rent, subscriptions, insurance and other commitments cannot be identified properly through the current choices. A bill can be forced into Unknown, but it is not linked to its planned payment. |
| [FinancePlanRow](src/finance/planning.ts#L10) | Income and commitments are cycle rows without actual receiving/paying account, receipt date, or paid/received status. | Income is not wholly absent: it can be typed into Monthly Budget. What is missing is an actual dated income event with an account and a traceable link to an expected receipt. |
| [summarizeCycle](src/finance/planning.ts#L100) | Income is the sum of income rows; surplus is income minus commitments minus all expenses. Budget spending matches category strings. | A paid commitment can be deducted twice. Budget spending cannot distinguish the same category paid from MAE or Shopee Bank. |
| [PortfolioFlow](src/finance/portfolio-model.ts#L32) | Transfers, contributions, withdrawals and fees are annotations alongside valuations. | Recording a movement does not itself roll account balances forward. A balance change does not create its missing transaction. |
| [Portfolio commit](src/finance/Portfolio.tsx#L128) | The website refreshes linked balance rows and current/future commitment copies after Portfolio changes. | Some copies update automatically, but that still does not create actual bank income, purchases or payments. MCP generic edits do not apply all these same effects. |

### 1.2 Follow-up requirements and the proposed treatment

| Owner's event | Current gap | Proposed capture and result | Related findings |
| --- | --- | --- | --- |
| Salary at the beginning of the cycle | A monthly income row is not a bank deposit. An expected salary can be confused with a received salary. | Record an Income transaction into the selected account, with date, amount and Salary category. Optionally match the expected salary occurrence. Count the actual receipt once. | FA-10, FA-12, FA-40 |
| RM0.01 hibah/bank interest | Expense Tracker has no actual-income mode. Small credits cannot be associated with the receiving bank. | Record Income → Hibah / Bank interest into the account that received it. Accept exactly one sen; do not require RM1 or silently discard it. The owner confirmed this credit is hibah/interest. | FA-30, FA-40 |
| Additional petty cash | A bank/cash valuation cannot explain where that money came from. | External petty-cash income goes into a Cash account. If it is the owner's own ATM withdrawal, record Bank → Cash transfer instead: no new income. Refunds and returned advances also retain their separate meanings. | FA-12, FA-14, FA-40 |
| Paying a recorded commitment | The available categories do not identify the bill, and the payment has no relationship to the planned occurrence. | Use Pay on the occurrence, or choose it while adding a transaction. Prefill account, category and amount; record one actual payment and update paid/outstanding amounts. Keep the plan without deducting it a second time. | FA-10, FA-16, FA-31 |
| MAE daily spending | Category-only budgets do not express which spending envelope a transaction belongs to. | New daily-spend entries default to MAE and the configured daily budget. Both choices remain visible and editable. Count the expense once in overall spending and once in its allocated budget. | FA-12, FA-41 |
| A large purchase from Shopee Bank | Updating only the balance hides the purchase from spending. Logging it under a shared category can consume the MAE daily budget incorrectly. | Record an Expense paid from Shopee Bank. Allocate it to a separate one-off purchase budget or mark it explicitly unbudgeted. It remains in consolidated spending. | FA-12, FA-41, FA-42 |
| Entering a new bank balance after forgetting a transaction | The new valuation can conceal an unexplained change rather than identify it. | Compare the statement/observed balance with the ledger's expected balance. Keep the difference visible until classified as an expense, income, transfer, fee or explicitly reviewed adjustment. | FA-42 |

**Assumptions:** MAE and Shopee Bank are separate owned accounts. The illustrative large purchase below is a normal expense. If the purchase is gold, an investment, or another asset the owner chooses to track, use an asset-acquisition workflow: cash becomes another asset, with fees handled separately. Do not automatically call every large bank debit a consumption expense.

## 2. Proposed user-facing flows

### 2.1 Evolve Expense Tracker into Transactions

Keep it under Finance beside Monthly Budget and Portfolio. Rename its tab to **Transactions** (the final display name can be chosen before implementation) and provide simple entry modes:

- Income: Salary, Hibah / Bank interest, Other income, gifts or externally received cash.
- Expense: ordinary spending or a payment linked to a commitment occurrence.
- Transfer: movement between owned accounts, including ATM withdrawals and e-wallet top-ups.
- Refund: credit linked to an earlier purchase, not salary or other income.
- Debt/asset actions where relevant: loan drawdown, loan/card repayment, investment purchase/sale and fees.

Every new posted event must have a date, amount, description, appropriate account posting(s), and a meaningful type. Expenses also have category and budget treatment. Receipts remain attached to the same event and can be corrected later. Keep an All accounts view plus clearly labelled account/type/category filters; this does not require restoring the previously rejected all-salary-cycles option.

A bank name is not a category. A category is not a budget. A bank credit is not necessarily income. These choices must be separate in both data and UI.

### 2.2 Record salary and additional income

1. Choose Income, date and receiving account.
2. Select Salary, Hibah / Bank interest, or another appropriate income category.
3. Enter the actual credited amount, including RM0.01 if applicable.
4. Optionally match an expected income occurrence. Show expected, received and difference separately.
5. Post once: increase the account and actual cycle income. An expected salary template must not create a second receipt.

Example: expected salary RM4,000 but bank credit RM3,950. Actual income and the bank increase by RM3,950; expected salary stays RM4,000 with a RM50 shortfall. A later RM0.01 hibah is a new receipt, not an adjustment to salary.

For petty cash, choose whether it is external money or an owned-account transfer. An external RM50 receipt increases Cash and income by RM50. Withdrawing RM50 from MAE decreases MAE and increases Cash, without increasing income or spending.

### 2.3 Pay a commitment once

A recurring template creates dated planned occurrences. It does not create posted spending. Each occurrence has expected amount, due date, default payment account, category, and scheduled/partially-paid/paid/skipped/cancelled state.

Pay opens an entry prefilled from the occurrence. Record the actual amount/date/account, and link that transaction to the occurrence. Derive paid and outstanding amounts from linked posted payments rather than duplicating a paid amount in another editable total.

- Rent/subscription/insurance: the payment is an expense.
- Loan repayment: the full cash payment satisfies the commitment, but principal reduces debt; interest/fees are expenses. For example, RM1,000 cash paid with RM900 principal and RM100 interest decreases the bank by RM1,000, debt by RM900 and net worth by RM100.
- Credit-card bill payment: reduce the bank and card liability. Do not count earlier card purchases as spending again.

Support partial payments, paying from two accounts, overpayments under an explicit policy, refunds/reversals, a skipped occurrence, and edits to future schedules without rewriting paid history. Changing or deleting a payment must update the occurrence consistently. An unrelated Portfolio edit must not undo a skipped occurrence.

### 2.4 Record MAE daily spending and Shopee Bank large purchases

Keep three independent dimensions visible:

| Dimension | Example choices | Meaning |
| --- | --- | --- |
| Funding account | MAE, Shopee Bank, Cash, Wallet, Card | Which balance changes? |
| Financial category | Groceries, Rent, Subscriptions, Electronics, Hibah | What happened financially? |
| Budget allocation | Daily spending, One-off purchase plan, Explicitly unbudgeted | Which planned envelope is consumed? |

Configure the normal daily budget with MAE as its suggested funding account. A one-off Shopee Bank entry must not silently change the default account for the next daily-spend entry. A transaction's actual account is always shown before saving.

Budget treatment is explicit, not inferred solely from the bank. A normal daily purchase paid from Shopee Bank may still belong to the daily budget if the owner chooses that allocation. Conversely, a large one-off purchase paid from MAE may belong to a separate plan. Configurable account/category scopes can suggest or validate allocations; they must not silently remove a real expense from consolidated spending.

For a RM2,000 Shopee Bank purchase:

- Decrease Shopee Bank by RM2,000.
- Increase consolidated expense by RM2,000.
- Leave MAE's balance unchanged.
- Leave MAE daily-budget spending unchanged when the purchase is assigned to a separate one-off plan.
- Show it in Transactions, the Shopee Bank account history, consolidated cycle spending and the one-off/unbudgeted section.
- Do not count the funding as new income just because older savings paid for it.

If no one-off budget exists, display **Unbudgeted expense RM2,000** visibly. Do not implement an “exclude from all spending” switch to make the daily budget appear correct.

### 2.5 Reconcile a bank statement

Opening balance plus posted account movements produces an expected balance at a specific date. The owner records the actual statement balance at that same date. Show expected, observed and difference for each account independently.

A mismatch opens a review list: missing income, expense, transfer, fee, duplicated entry, timing difference, or an explicitly labelled correction. Preserve the original observed balance and the review history. Never invent the missing merchant/category or turn the difference automatically into income/spending.

Do not erase a discrepancy by overwriting the running balance. An accepted adjustment requires its own reason, date and audit record, remains distinguishable from ordinary income/spending, and must not make the app imply that all underlying events were recorded.

## 3. Worked acceptance example for the owner's accounts

All values are synthetic MYR. Use a configurable cycle spanning **27 November–26 December 2026**. Opening positions: MAE RM1,000; Shopee Bank RM4,000; Cash RM0. The daily-spending budget is RM600. The rent occurrence is RM1,000. A separate one-off purchase plan, if used, is RM2,500.

| Posted event | MAE | Shopee Bank | Cash | Cumulative actual income | Cumulative net spending | Daily-budget spending |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Opening balances | 1,000.00 | 4,000.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| Salary +4,000 to MAE | 5,000.00 | 4,000.00 | 0.00 | 4,000.00 | 0.00 | 0.00 |
| Hibah +0.01 to MAE | 5,000.01 | 4,000.00 | 0.00 | 4,000.01 | 0.00 | 0.00 |
| External petty cash +50 | 5,000.01 | 4,000.00 | 50.00 | 4,050.01 | 0.00 | 0.00 |
| Pay rent 1,000 from MAE | 4,000.01 | 4,000.00 | 50.00 | 4,050.01 | 1,000.00 | 0.00 |
| Groceries 300 from MAE daily budget | 3,700.01 | 4,000.00 | 50.00 | 4,050.01 | 1,300.00 | 300.00 |
| One-off purchase 2,000 from Shopee Bank | 3,700.01 | 2,000.00 | 50.00 | 4,050.01 | 3,300.00 | 300.00 |
| Own transfer 500 from MAE to Shopee Bank | 3,200.01 | 2,500.00 | 50.00 | 4,050.01 | 3,300.00 | 300.00 |

Final checks:

- Combined assets: **RM5,750.01**, compared with RM5,000 opening assets.
- Actual income less net spending: **RM750.01**. Here it equals the asset increase because there is no borrowing, debt repayment, valuation change or adjustment.
- MAE daily budget: spent **RM300**, remaining **RM300**.
- One-off plan: spent **RM2,000**, remaining **RM500** if a RM2,500 plan was explicitly created; otherwise report RM2,000 unbudgeted.
- Rent: planned RM1,000, paid RM1,000, outstanding RM0. Do not subtract its planned amount again from actual spending or surplus.
- MAE's own movement: income RM4,000.01, expenses RM1,300, transfer out RM500; closing RM3,200.01.
- Shopee Bank's movement: expense RM2,000, transfer in RM500; closing RM2,500.
- Cash's movement: external income RM50; closing RM50.

### 3.1 What the current implementation does with the same scenario

A fresh isolated component probe entered salary, hibah and petty cash as three existing Monthly Budget income rows, rent as a commitment, rent/groceries as expenses, and the closing account balances as separate Portfolio valuations. This bypassed forms and illustrates the data-model problem; it was not a production write or a test of an implemented income-entry feature.

| Current-model variation | Reported expense | Reported “Actual surplus” | MAE-category budget remaining | Correct interpretation |
| --- | ---: | ---: | ---: | --- |
| Shopee purchase missing from log; only bank balance updated | 1,300.00 | 1,750.01 | 300.00 | True expense is 3,300 and income less spending is 750.01. The balance alone did not disclose the purchase. |
| Add the Shopee purchase as Lifestyle, currently part of the category-only daily budget | 3,300.00 | -249.99 | -1,700.00 | Rent is still deducted twice. The separate Shopee purchase incorrectly consumes the MAE daily category budget. |

In both cases the independently entered Portfolio assets can already show **RM5,750.01**. A plausible net-worth total therefore does not prove the transaction log or monthly surplus is correct.

### 3.2 Corrections and reconciliation checks

1. Correct the Shopee purchase from RM2,000 to RM1,800: Shopee closes at RM2,700; combined assets RM5,950.01; net spending RM3,100; income less spending RM950.01. MAE, Cash and the MAE daily budget remain unchanged. Preserve the old value in history.
2. A real RM200 refund received next cycle is a new dated credit linked to the original purchase. Do not rewrite the earlier purchase as though the refund happened then.
3. After the original scenario, an observed Shopee statement balance RM2,300 differs from expected RM2,500 by **-RM200**. Flag that unexplained outflow. If the owner identifies a missing RM200 expense, post it: consolidated expense becomes RM3,500 and income less spending RM550.01. MAE daily spending stays RM300.
4. Repeat an identical request ID: post once. A genuine second purchase with a new identity must post separately, even if date, merchant and amount match.
5. Undo/reverse a linked commitment payment: restore the correct account effect and reopen the occurrence's outstanding amount without deleting the historical payment trail.

## 4. Financial definitions to use consistently

| Figure | Proposed definition and exclusions |
| --- | --- |
| Actual income | Posted external income receipts in the selected date range. Exclude expected salary, own transfers, loan drawdowns, refunds and repayment of money owed to the owner. |
| Net spending | Posted personal expense allocations minus linked refunds under the chosen refund-date policy. Include all funding accounts by default. Exclude own transfers, debt principal repayments and tracked asset acquisitions. |
| Income less spending | Actual income minus net spending. Do not label it bank movement or money transferred to savings: principal repayments, asset purchases and other cash movements can differ. |
| Cash movement | Signed posted changes to cash/bank/wallet accounts, including transfers and principal payments. Show per-account movement and consolidated movement separately. |
| Available to spend | A clearly dated cash figure after configured unpaid obligations/reserves. Forecast income is not already available cash. Never reserve the same obligation twice. Goal earmarks and payment reservations need an explicit overlap policy. |
| Daily-budget remaining | Planned envelope minus its allocated net spending, under explicit category/account/allocation rules. It is not the total bank balance. |
| Total cycle spending | All posted net spending in the cycle, including one-off and unbudgeted purchases from Shopee Bank or any other owned account. Account-filtered totals must say they are filtered. |
| Outstanding commitments | Expected occurrence amounts minus linked settled payments, respecting skipped/cancelled/partial state. Planned amounts remain visible as forecasts. |
| Account balance | Verified opening anchor plus posted account movements since that anchor, with separately identified adjustments and appropriate asset valuations. Do not replay transactions already reflected in an opening anchor. |
| Net worth | Assets minus liabilities at a stated cutoff. Bank receipts/spending post to accounts; market value changes remain distinct from income and purchases. Missing/as-of data must remain visible. |

All posted MYR cash amounts use integer sen. RM0.01 is one sen, not zero. Reject unsupported fractional-sen cash inputs or apply one explicit rounding policy at the boundary; keep investment unit/price precision separate.

## 5. Proposed shared model and architecture

This is a design target, not an existing schema or a completed migration.

| Entity | Required purpose |
| --- | --- |
| FinanceAccount | Stable ID, asset/liability type, currency, display name, opened/closed dates and opening anchor. Map MAE, Shopee Bank, Cash and cards explicitly. Existing loan contracts remain linked for forecasting. |
| FinanceTransaction | Stable event ID, type, posting date, draft/posted/reversed status, description, amount/currency, version, provenance, idempotency key and optional original/refund/reversal reference. |
| AccountPosting | Transaction ID, account ID and signed balance delta in minor units. Keep liability-normal balance conventions explicit; do not sum raw asset/liability deltas as if they had the same net-worth sign. |
| CategoryAllocation | Income/expense category and allocated amount. Supports splits, shared-bill own share and correct refund classification. |
| BudgetAllocation | Amount allocated to an explicit envelope/plan, or visibly unbudgeted. Funding account remains a separate fact. Allocations cannot double-count the same spending. |
| CommitmentTemplate / Occurrence | Recurrence definition plus dated expected occurrence, default account/category, overrides and lifecycle. Never a second actual expense. |
| PaymentAllocation | Connect posted payments to commitment occurrences or debt balances; derive paid/outstanding status from valid allocations. |
| IncomePlan / ExpectedReceipt | Expected salary or other planned receipt and optional matching to actual transaction(s), including partial/short/late receipts. |
| StatementCheckpoint | Observed account value at an exact date/cutoff, expected ledger value, difference, resolution status and original evidence. |
| TransactionRevision / ImportIdentity | Recoverable corrections, reversal lineage, import matching decisions, deletion/ignore tombstones, and retry results. |
| Receipt reference | Stable transaction attachment identity and durable/pending media metadata for replacement, backup and recovery. |

A shared finance mutation service must validate and apply these effects for the website, MCP, imports and retries. Do not implement separate arithmetic in each form. Account postings, category/budget allocations, commitment links and a mutation's retry result must commit atomically.

The storage choice is an implementation decision: normalized Turso finance tables with real transactional constraints, or a versioned finance aggregate updated with an atomic conditional write. The current HTTP client's `batch()` name must not be mistaken for an all-or-nothing SQL transaction. In either design, optimistic revisions, stable IDs and idempotency apply to all writers.

Important invariants:

- An owned-account transfer changes both accounts and creates no income/spending; a fee is a separate expense effect.
- Salary/hibah/external cash is counted once and increases the receiving account.
- A commitment occurrence and its actual payment cannot both become actual expense.
- A credit-card purchase increases expense and debt; principal repayment reduces bank and debt without repeating expense.
- A shared RM120 bill with own share RM40 creates RM80 receivable, not RM120 personal spending.
- A split's allocations match its total; no allocation silently disappears from consolidated reports.
- Editing/reversing an event reverses the prior effects before applying the replacement, with history retained.
- Same request identity and payload produces one event; a second real event remains distinct.
- Statement checkpoints and market valuations do not silently fabricate income or expense.

## 6. History, migration and compatibility

1. Take a recoverable export of workspace/journal, finance records and receipt/media mappings before migration. No production migration is part of this documentation task.
2. Preserve existing IDs, receipts, creation dates, imported source references, valuations and original amounts in a read-only legacy archive or versioned representation.
3. Map accounts by stable IDs, with a review screen for MAE, Shopee Bank and duplicate names. Do not assume all old expenses came from MAE merely because it is the new-entry default.
4. Choose an explicit opening cutoff for each account. A latest bank snapshot already includes earlier purchases and income; subtracting every imported historical expense again would double-count the past.
5. Keep uncertain historical transactions unassigned/review-needed. Never invent a bank, salary receipt, payment status or missing merchant to make totals reconcile.
6. A historical monthly income/commitment row is not proof that cash was received/paid. Migrate it as a plan or explicitly reviewed legacy actual, with provenance.
7. Keep raw observations at their original dates. Editing cycle boundaries must not rewrite what a statement said on another date.
8. Match existing movement annotations and transaction records before creating new postings. Do not post both representations of the same transfer.
9. Protect new finance collections from old clients. Reject incompatible writes or preserve omitted versioned fields; never accept a valid-looking older workspace that erases the new ledger.
10. Validate per-account and consolidated totals at the chosen cutoff, including loan balances and missing attachments. Retain rollback data and a reviewed migration result.
11. Backdated edits into a reconciled/closed period require an explicit reopen or dated adjustment policy. Preserve prior reports/checkpoints, rather than quietly changing a confirmed statement.

## 7. Prioritized repair backlog

Evidence labels mean **UI run**, **component run**, or **source inference**. Component fixtures bypassed forms where stated; they are not claims of full UI execution. P0 is financial-history protection, P1 is materially correct money recording/reporting, P2 is correction/recovery/friction, and P3 is a policy investigation or optional improvement.

| Priority | ID | Action and issue | Evidence / source | Required fix, history implication and acceptance |
| --- | --- | --- | --- | --- |
| P0 | FA-01 | Fix same-month cycle merge losing history | Component run: merging independently created February cycles dropped an RM1,000 valuation and RM100 flow. [merge.ts:190](src/workspace/merge.ts#L190), [snapshot filtering](src/workspace/merge.ts#L246). | Remap all cycle-bearing references and generated IDs before filtering/deduplication; flag differing boundaries. Both merge directions must retain one cycle and all reviewed financial history. |
| P0 | FA-02 | Fix older-client saves erasing finance | Component run: a correct-revision old payload omitting finance removed an RM35 expense and RM1,000 valuation. [state.ts:170](worker/src/state.ts#L170). | Preserve omitted versioned collections or reject incompatible replacement requests. An old settings change must preserve finance; explicit supported deletion must still work. |
| P0 | FA-03 | Fix missing revision bypass | Component run: old payload without baseRevision overwrote a newer RM35 expense. Current UI normally sends a revision. [state.ts:202](worker/src/state.ts#L202). | Require matching expected revisions; empty revision only for atomic insert-if-absent. Missing/empty/stale writes against populated storage must leave RM35 untouched. |
| P0 | FA-04 | Fix repair zeroing a valid portfolio | Component run: one injected malformed loan APR caused repair to remove a valid RM1,000 bank and all portfolio records. Later persistence is source inference. [model.ts:650](src/workspace/model.ts#L650). | Quarantine invalid rows, preserve original snapshots and valid dependencies, and block destructive autosave. A bad loan must not erase a good bank. Validate writes as well as reads. |
| P0 | FA-05 | Fix non-atomic, unversioned Sheet replacement | Component runs: older import replaced current finance; injected failure committed journal only. UI does disclose replacement. [state.ts:329](worker/src/state.ts#L329), [confirmation](src/workspace/SettingsPanel.tsx#L155). | Preview and back up, capture both revisions, replace atomically. Concurrent RM35 creation must conflict; failure must change neither store; deliberate replacement must be recoverable. |
| P0 | FA-06 | Fix legacy row-number identity collisions | Component run: inserting new Meal RM20 above imported Coffee RM10 left only RM10 after reimport. [legacy-import.ts:286](src/finance/legacy-import.ts#L286). | Use stable import identities/provenance and review moved/changed rows. Source insertion/reorder must retain two purchases totaling RM30; unchanged retry adds none. |
| P0 | FA-07 | Fix concurrent edits reverting a money correction | Component run: merchant edit plus independent RM35→RM30 correction merged to the new merchant but old RM35. [merge.ts:43](src/workspace/merge.ts#L43). | Field-level three-way merge or explicit conflict for incompatible changes, with recoverable revisions. Both compatible edits must survive. |
| P0 | FA-08 | Fix silent occupied-slot replacement | Source inference: editing a balance/debt/allocation into an occupied unique slot removes original and destination, retaining one row. [Portfolio.tsx:181–232](src/finance/Portfolio.tsx#L181). | Preview collisions and require a replace/merge decision, retaining previous versions. Retargeting a Jan2 valuation onto Jan1 cannot silently remove both prior observations. |
| P0 | FA-09 | Fix cycle edits rewriting observation dates | Source inference: cycle start/end changes move linked opening/closing dates without changing amounts. [BudgetDialogs.tsx:133](src/finance/components/BudgetDialogs.tsx#L133). | Preserve raw as-of history; require reviewed replacement/rebasing or mark the new boundary incomplete. Jan31 RM1,000 cannot become an unreviewed Jan30 fact. |
| P1 | FA-10 | Fix planned/actual double counting | UI run: salary row 1,000, bill commitment 100 and its logged payment 100 displayed Actual surplus 800, not 900. Component run also deducted an unpaid bill. [planning.ts:100–159](src/finance/planning.ts#L100). | Separate forecasts and posted events; link occurrences and actual receipts/payments. Paid bill leaves 900; unpaid bill leaves actual 1,000. Expected salary is not income before receipt. |
| P1 | FA-11 | Merge conflicting balance registers | Component runs: manual Bank 1,000 plus Portfolio Bank 1,000 yielded monthly 2,000; two same-named linked accounts could instead lose one monthly row. [portfolio-model.ts:747](src/finance/portfolio-model.ts#L747). | Stable, one-to-one account IDs and reviewed conversion of manual balances. Preserve phases/dates/unlinked rows. One bank stays 1,000 in both views; two remain 2,000 even with equal labels. |
| P1 | FA-12 | Add account/debt-linked posted transactions | UI run: top-up100 left Bank1,000/Wallet0; purchases35+80 showed spending115 but debt0. Card liability was not a movement destination. Manual valuation workaround exists. [Finance.tsx:274](src/finance/Finance.tsx#L274), [flow fields](src/finance/portfolio/fields.ts#L195). | Shared posting ledger and account-aware transaction entry. Scenario A must finish Bank850/Wallet65/Debt30/Spending115/Net worth885; correcting groceries35→30 gives Wallet70/Spending110/Net worth890. Preserve old snapshots as reviewed anchors, not guessed transactions. |
| P1 | FA-40 | Add actual dated income, including hibah and petty cash | New owner-confirmed requirement; source inference plus follow-up component scenario. Monthly income rows exist, but Expense Tracker has no income/account event. [FinanceExpense](src/workspace/model.ts#L161), [plan rows](src/finance/planning.ts#L10). | Transactions → Income with receiving account, category, actual date and optional expected-receipt link. Salary4,000, hibah0.01 and external Cash50 produce actual income4,050.01 and correct account increases, once each. Own cash withdrawal must produce no income. |
| P1 | FA-41 | Separate funding bank from budget treatment | New owner-reported requirement; component run: adding Shopee purchase2,000 as Lifestyle made the MAE category budget remaining -1,700 rather than300. [budget matching](src/finance/planning.ts#L129). | Account postings plus explicit budget allocations/scopes. A Shopee one-off expense remains in total spending3,300 but not in MAE daily spending300. Account choice alone must not silently determine spending inclusion. |
| P1 | FA-42 | Add statement reconciliation that exposes missing events | New owner-reported requirement; component run: recorded assets5,750.01 coexisted with missing purchase and expense total1,300 instead of3,300. [latest valuations](src/finance/portfolio-model.ts#L404), [expense summary](src/finance/planning.ts#L100). | Expected versus observed account checkpoints and a discrepancy-review queue. Expected Shopee2,500 versus observed2,300 must show -200 until classified; a balance edit alone must not mark its cause explained. |
| P1 | FA-13 | Add linked refunds/credits | Source inference: positive-only expense forms; an income-row workaround inflates income, while editing the old purchase loses refund timing. [ExpenseForm.tsx:137](src/finance/components/ExpenseForm.tsx#L137). | Dated partial/full credits linked to the original transaction/category/account. Jan purchase120 + Feb refund20 retains both events and cumulative cost100; no fake salary/income. |
| P1 | FA-14 | Add shared bills and partial receivable settlement | Component run of manual workaround: own expense40 plus Other asset valuations80→30→0 and bank880→930→960 can represent the example, but no linked debtor/settlement lifecycle exists. [flows](src/finance/portfolio-model.ts#L32). | Own-share allocation and receivable settlement, preserving legacy values. January bank930/owed30/own expense40; February bank960/owed0 with no extra income. |
| P1 | FA-15 | Fix website/MCP financial side-effect mismatch | Component run: MCP loan payment100→50 left monthly commitment100; website pipeline yielded50. [UI commit](src/finance/Portfolio.tsx#L141), [MCP mutations](worker/src/mcp/data.ts#L383). | One shared finance mutation service, atomically updating dependencies. Equivalent edits/deletions through UI, imports and MCP must agree, including historical freezes. |
| P1 | FA-16 | Fix generated commitments undoing monthly overrides | Source inference: monthly Edit/Delete is offered, but a later unrelated Portfolio commit regenerates current/future loan/subscription rows. [MonthlyBudget.tsx:422](src/finance/MonthlyBudget.tsx#L422). | Explicit occurrence skip/override or source edit routing. Skipping one100 payment must survive unrelated edits while later occurrences remain100. |
| P1 | FA-17 | Fix final instalment over-budgeting | Component run: balance50/APR0/payment100 forecast payoff50 but commitment100. [portfolio-model.ts:813](src/finance/portfolio-model.ts#L813). | Use the amortization schedule and cap final due. Balance50 yields50; balance150 over two due dates yields100+50, not200. |
| P1 | FA-18 | Fix stale month-end due-date drift | Component run: Jan31 anchor advanced through February to a May28 finish instead ofMay31, omitting a May29–31 cycle payment. [portfolio-model.ts:535](src/finance/portfolio-model.ts#L535). | Retain original recurrence day/month index and share the schedule. Mar31/Apr30/May31 must remain correct, including leap years. |
| P1 | FA-19 | Fix future entries counted as actuals inconsistently | Component run: Feb20 expense100 counted at Feb3; manual date limit permits cycle end while OCR rejects future dates. [ExpenseForm.tsx:300](src/finance/components/ExpenseForm.tsx#L300), [OCR limit](src/finance/components/StatementImport.tsx#L122). | One posted-date/status policy. Future100 must not enter today's actuals before posting; manual/import/MCP paths must agree. |
| P1 | FA-20 | Fix expenses hidden outside cycle dates | Component runs: imported row matched no saved cycle; shortening a cycle hid stored expense50. [Finance.tsx:51](src/finance/Finance.tsx#L51), [import](src/finance/legacy-import.ts#L277). | Unassigned-date repair queue and affected-record preview. Keep original dates and provide a covering period; do not require an all-cycles selector. |
| P1 | FA-21 | Fix all-or-none legacy commitment exclusion | Component run: one paid-loan expense caused both that commitment and unrelated insurance200 to be omitted. [legacy-import.ts:395](src/finance/legacy-import.ts#L395). | Match/select each obligation, not the entire source month. Loan counted once; insurance remains a forecast until paid. |
| P1 | FA-22 | Fix OCR rejecting real identical purchases | Component run: second Coffee10 on same date/merchant was classified as duplicate and could not be kept unchanged. [StatementImport.tsx:132](src/finance/components/StatementImport.tsx#L132). | Strong import identity plus reviewable fuzzy matching; Match existing / Keep both. Retry adds none; two real purchases total20. |
| P2 | FA-23 | Add correction history and undo | UI run and source inference: edit35→30 and delete80 changed spending correctly, but overwritten/deleted records have no in-app revision/reversal recovery. [Finance.tsx:336](src/finance/Finance.tsx#L336). | Retain transaction versions/reversals and recoverable deletion. Current total30, old35 auditable; undo restores35 without restoring the entire planner. |
| P2 | FA-24 | Add account close/archive lifecycle | Component run: a zero-close account still required later boundaries; history blocked deletion. [reconciliation](src/finance/portfolio-model.ts#L655), [deletion protection](src/finance/Portfolio.tsx#L238). | Effective close/archive dates, preserved history and explicit reopening. A Jan31 zero-close must not demand perpetual zero snapshots in February onward. |
| P2 | FA-25 | Fix goal required amount versus completion schedule | Component run: Jan1 remaining200/deadlineFeb1 said100 monthly needed but projected March. Three33.33 payments can also miss100 by a cent. [portfolio-model.ts:620](src/finance/portfolio-model.ts#L620). | Use one contribution calendar and round needed cash appropriately. If first contribution isFeb1, required200; recommended three contributions must cover at least100. |
| P2 | FA-26 | Simplify ambiguous loan balance editing | Source inference: editing Outstanding principal can leave displayed debt unchanged because a dated snapshot overrides the baseline; Record loan balance is an alternate path. [portfolio-model.ts:446](src/finance/portfolio-model.ts#L446). | Distinguish historical baseline/terms from current balance, or route current edits to dated records. Current80→50 must agree across debt/card/net-worth views. |
| P2 | FA-27 | Fix backup receipt portability | Component run: offloaded receipt302 became404 after workspace-only restore to a fresh media table; Drive original could still exist. [media.ts:189](worker/src/media.ts#L189), [export](src/workspace/SettingsPanel.tsx#L208). | Back up stable media mappings/permanent references and pending state/bytes or disclose limits before reliance. Fresh-backend restore must resolve attachments or explicitly flag missing pending ones. |
| P2 | FA-28 | Add receipt correction to existing transactions | Source inference: edit retains old attachment fields without attach/replace/remove controls. [ExpenseHistory.tsx:460](src/finance/components/ExpenseHistory.tsx#L460). | Replace/remove/attach with attachment history. Correct a receipt without recreating the expense or losing ID/provenance. |
| P2 | FA-29 | Fix duplicate Drive objects after interrupted offload | Component run: accepted upload plus lost acknowledgement then retry created two files. No byte loss observed. [media.ts:112](worker/src/media.ts#L112). | Stable upload identity and claimed/idempotent work across foreground/cron. Lost acknowledgement plus concurrent retries must yield one file and one durable link. |
| P2 | FA-30 | Fix inconsistent monetary precision | Component run: two API amounts1.005 produced history2.01 versus monthly2.00. Normal cent-only form inputs usually prevent it. [history sum](src/finance/components/ExpenseHistory.tsx#L88), [planning sum](src/finance/planning.ts#L33). | Integer-sen cash or one explicit boundary policy across all writers; preserve separate unit/price precision. All views agree, and legitimate hibah0.01 remains one sen. |
| P2 | FA-31 | Fix category choices and add meaningful commitment categories | Source inference and new owner report: six entry categories omit actual bill types; imported custom categories are absent from some filters/edit choices. [types.ts:12](src/finance/types.ts#L12), [history filter](src/finance/components/ExpenseHistory.tsx#L188). | Shared extensible income/expense category catalog with stable IDs; use an occurrence link, not a category alone, to mark payment. Rent/Subscriptions/Insurance must be selectable in entry/edit/filter/budgets; renames preserve historical mappings. |
| P2 | FA-32 | Add safe empty-cycle removal | Source inference: New/Edit but no cycle removal; repurposing an empty cycle is an awkward workaround. [MonthlyBudget.tsx:135](src/finance/MonthlyBudget.tsx#L135). | Delete empty cycles; preview dependencies/archive/reassign used ones. Removing accidental March must never orphan transactions or valuations. |
| P2 | FA-33 | Simplify zero versus unknown gold quantity | Source inference: changing10g/value3,000 to0g can retain3,000 because multiplication requires positive quantity and price. Manual correction exists. [Portfolio.tsx:176](src/finance/Portfolio.tsx#L176). | Separate unknown from known0, or require explicit manual-value confirmation. Known zero cannot silently retain unexplained positive calculated holdings. |
| P2 | FA-34 | Simplify inconsistent first-cycle onboarding | UI run: selected Current February preview but Monthly Budget said Create your first salary cycle. [Finance.tsx:51](src/finance/Finance.tsx#L51), [MonthlyBudget.tsx:52](src/finance/MonthlyBudget.tsx#L52). | Clearly provisional preview with one confirmation flow; selecting/confirming creates one cycle and all screens agree. |
| P2 | FA-35 | Simplify obsolete backend labels/docs | Source inference: expense success promises Sheet sync and errors direct to Apps Script while primary storage is Turso. [ExpenseForm.tsx:432](src/finance/components/ExpenseForm.tsx#L432), [FINANCE.md](docs/FINANCE.md). | Actual-backend messages and separate device/pending/confirmed-cloud status. Turso users must not be sent looking for new rows in Sheets. |
| P3 | FA-36 | Investigate same-day phase precedence | Component run: closing1,000 at noon beat current900 updated later the same day. Existing closing-edit workaround exists. [portfolio-model.ts:404](src/finance/portfolio-model.ts#L404). | Decide authoritative-close versus latest-correction policy; label and test consistently. Do not silently overwrite both observations. |
| P3 | FA-37 | Investigate reimport restoring intentional deletions | Component run: imported/deleted expense returned on reviewed reimport. The wizard's explicit review makes restore intent a policy question. [legacy-import.ts:286](src/finance/legacy-import.ts#L286). | Persist ignore/deletion decisions or explicitly separate previously deleted source records. Ordinary retry preserves decisions; deliberate restore adds once. |
| P3 | FA-38 | Investigate restricted legacy month recognition | Source inference: selected2026 month names only; unsupported tabs filtered from preview. Not proof the original workbook contained them. [legacy-import.ts:52](src/finance/legacy-import.ts#L52), [preview](src/finance/components/LegacyImport.tsx#L43). | Label one-off scope/list omitted tabs, or support explicit month mapping. Nov26/Dec26/Jan27 must import correctly or be visibly reported unsupported. |
| P3 | FA-39 | Add optional linked split receipts | Source inference: separate rows can represent category splits but lack parent total/payment validation. [Expense](src/finance/types.ts#L1). | Parent event with category/payment allocations and one receipt; preserve old standalone rows. Receipt100 split60Food/40Groceries and60Wallet/40Card must still total100 exactly once. |

## 8. Implementation sequence and dependency gates

These are proposed batches for a separate implementation request. No phase is marked implemented.

| Phase | Work | Finding coverage | Exit gate |
| --- | --- | --- | --- |
| A — Protect history first | Strict replacement revisions/schema compatibility, safe merges, non-destructive repair/import, collision confirmation, recoverable history/media; decide restore/import policy. | FA-01–09, FA-23, FA-27, FA-29, FA-37–38 | Existing financial data survives conflicts, older clients, malformed rows, retries and interrupted imports. Recoverable backups verified on a fresh test backend. |
| B — Shared actual-money core | Typed account/debt postings, dated actual income/refunds/receivables, posted status, integer sen, one mutation pipeline and revised actual totals. | FA-10, FA-12–15, FA-19, FA-30, FA-40 | Salary/hibah/cash, Scenario A and Scenario B work through UI and MCP with equivalent effects; transactions are atomic/idempotent. |
| C — Payment and budget workflows | Commitment occurrences and payment allocation, shared categories, MAE defaults, explicit one-off/unbudgeted scope, imports and attachment/split correction. | FA-16, FA-21–22, FA-28, FA-31, FA-39, FA-41 | Paying rent counts once; Shopee purchase stays in total spending without automatically consuming MAE daily budget; real duplicate-looking purchases remain distinguishable. |
| D — Account reconciliation and migration | Unified IDs, checkpoints/discrepancy review, safe historical cutoffs, account closure, source-of-truth UI and honest onboarding/storage labels. | FA-11, FA-20, FA-24, FA-26, FA-32–36, FA-42 | Worked account example and -200 discrepancy resolve without silently adjusting away missing events; legacy values and attachments remain recoverable. |
| E — Forecast corrections | Anchored loan schedule, capped final instalment and consistent goal contribution dates/cents. Can proceed independently once its data contracts are clear. | FA-17–18, FA-25 | Forecast and commitment dates/amounts agree for month end, partial final payments, leap years and near deadlines. |

Do not remove the existing Monthly Budget or Portfolio screens outright. Retain their planning, historical valuation, investment and reconciliation tasks; change their source of truth and entry links. Existing transfers remain valid historical annotations until reviewed for conversion. The new actual ledger should replace duplicated actual-entry paths only after migration and acceptance checks pass.

## 9. Verification plan and scope

The previous audit ran isolated UI journeys from empty finance state, actual calculation/storage probes, fake-Drive failure tests and the existing 112-test suite, which passed. Passing that suite did not cover the reported gaps.

The follow-up investigation re-read the current expense/plan/account/flow schemas, category choices, summary arithmetic and commit paths. A new isolated component probe reproduced the owner's income/bank/budget interaction in section 3.1. The proposed section 3 oracle was checked independently in integer sen. It is a specification for the fix, not a claim that the current app implements those effects.

Required additional end-to-end tests before release:

- Empty setup → create accounts → salary → hibah0.01 → cash receipt → pay commitment → MAE groceries → Shopee purchase → transfer → reconcile.
- Repeat the same flow through imports and MCP; compare each account, spending category, budget, occurrence and summary at the same cutoff.
- Correct amount/date/account/category/budget assignment, reverse a payment, refund next cycle, backdate into a reconciled period, close/reopen an account, and resolve a same-record concurrent edit.
- Lost response/retry versus a genuine second identical purchase; partial payment, split funding, skipped bill and future template change.
- Restore historical/receipt backups to fresh storage; verify no replay of transactions already represented by an opening anchor.
- Manual entry, OCR review and account/type/category filters at mobile and desktop widths, including custom bill categories and an unsupported import month.

Actual bank feeds are not part of this proposal. Real screenshot recognition accuracy, external Drive permissions and live migration/offload remain unverified. All investigation writes were to synthetic isolated storage; production data was not changed. MYR is the current supported currency; full foreign-currency accounting and payslip/payroll processing were not invented as requirements.


## 9. Implementation and verification record

### 9.1 Coverage of the original findings

“Component run” below means isolated domain functions, the Worker SQL against an in-memory SQLite database, or the real Apps Script source against the test Drive/Sheets implementation. It does not mean a production Turso/Drive write. Source-only UI changes still require broader end-user acceptance testing.

| Findings | Implementation | Evidence / qualification |
| --- | --- | --- |
| FA-01 | Remap same-month cycle IDs in valuations and flows; stop conflicting boundaries/invalid merged plans instead of silently discarding money. | Component run: `tests/finance-audit-regressions.test.mjs`, RM1,000 valuation and RM100 movement retained. |
| FA-02–03 | Preserve omitted finance collections; require the actual current revision even when the submitted revision is empty. Validate the workspace and ledger/Portfolio links. | Component run: `tests/finance-storage.test.mjs`; stale/empty revisions rejected, old-client omissions preserved. |
| FA-04 | Refuse destructive finance repair. Preserve malformed local records, provide recovery download, show a Finance recovery notice and pause invalid saves. | Component run: malformed loan leaves the RM1,000 bank observation intact. Remote recovery handling is also traced in `useWorkspace.ts`. |
| FA-05 | Replace journal/workspace in one database transaction with both revision guards and a retained pre-import backup. Preserve active ledger finances during legacy full-planner replacement. | Component run: deliberately failing the workspace write rolls back the journal write too. Settings exposes the backup download. |
| FA-06 | Import expense identity uses content rather than mutable source row numbers. | Component run: inserting a new row and moving the original imports the new expense once. Identical-looking source rows remain a migration-review limitation; see 9.4. |
| FA-07 | Merge independent legacy financial fields and reject competing financial changes; ledger conflicts stop sync. | Component run: merchant edit plus RM35→RM30 amount edit preserves both changes. |
| FA-08 | Block editing a valuation/allocation into another occupied slot. New ledger corrections retain before/after history. | Source inference: `Portfolio.save`; ledger correction history has component coverage. |
| FA-09 | Changing cycle dates requires explicit confirmation and detaches affected observations while retaining their original dates. | Source inference: `CycleEditorDialog`; no automatic redating of financial observations. |
| FA-10 | Actual income/spending come from posted ledger events. Plans stay separate; a matched payment is counted once. | UI run + component run: the worked salary/rent example. Legacy estimates remain labelled separately. |
| FA-11 | Stable ledger/Portfolio account IDs and derived balances replace name-based ownership for new accounts. Original observations remain archived; generated balance cleanup cannot delete another generated account by matching name. | Component run: adopting an existing account keeps one account, preserves its observation, and rejects a duplicate link. Old unreviewed manual balance rows are retained rather than silently consolidated. |
| FA-12 | One typed transaction records all affected account/debt postings atomically. | Component run: Scenario A; golden MAE/Shopee/Cash example; investment capital/return reconciliation. |
| FA-13 | Linked partial refunds reduce spending on the refund date. Cumulative sen allocation prevents over-refunding an individual category. Paid-card refunds create a card-credit asset. | Component run: 100 one-sen refunds restore the exact 60/40 category split; card credit is not salary or negative headline debt. |
| FA-14 | Shared bills record the full payment, personal share and receivable. Partial repayments reduce the receivable without creating income. | Component run: Scenario B across January/February. |
| FA-15 | UI and MCP share ledger actions and Portfolio-plan synchronization. Generic MCP edits cannot override ledger-owned balances. | Component run: MCP income/retry produces the same one-sen credit and account result as the UI service. |
| FA-16 | Explicit generated-commitment overrides survive resynchronization; unrelated Portfolio edits do not rewrite commitments. | Component run + source inference: `synchronizePortfolioPlan`, `commitmentOverrides`, monthly edit/delete paths. |
| FA-17–18 | Cap the final commitment at the remaining amortized total. Advance overdue schedules from the original day anchor. | Component run: RM50 remaining with RM100 regular payment plans RM50; stale January 31 advances to May 31. |
| FA-19 | Actual entries cannot be future-dated. Drafts can be future-dated and have no balance effect. Legacy manual entry/edit limits now use today. | Component run + source inference in entry forms. |
| FA-20 | Transactions outside the selected cycle appear in a review queue with an edit action; historical expenses are also available for explicit review in History. | Source inference: `LedgerWorkspace`; no “All cycles” option was introduced. |
| FA-21 | Migration no longer drops all commitments because a single payment category is present. Expected plans are retained; actual ledger payments are matched separately. | Component run: updated migration test checks that expected commitments remain while invalid future transactions are excluded. |
| FA-22 | OCR duplicates remain warnings with an explicit option to retain genuine repeated purchases. | Source inference: `StatementImport`; The Transactions bulk importer requires a paying account/budget and posts the reviewed batch atomically. |
| FA-23 | Ledger revisions, reversals and restores retain history. Legacy expense/Portfolio changes and planning-row corrections also retain recoverable values; restore refuses to overwrite newer changes. | Component run for ledger changes; source inference for legacy restore UI. Past overwritten values cannot be reconstructed. |
| FA-24 | Zero-balance account closure preserves history and removes perpetual future zero-snapshot requirements. | Component run: a January closure is absent from February's missing-balance list. |
| FA-25 | Required savings uses the same monthly anniversary calendar as completion and rounds required contributions upward to sen. | Component run: RM200 needed by February 1 requires RM200, not RM100; three contributions toward RM100 require RM33.34. |
| FA-26 | Label loan opening baseline separately and prevent baseline edits from pretending to change a later dated balance. Ledger loans use dated payments/adjustments. | Source inference: loan editor and Portfolio save guard. |
| FA-27 | Full backups include receipt mappings, Drive destinations and pending receipt bytes. Restore registers them before restoring financial references. | Component run: receipt bytes remain readable on a fresh synthetic backend. Drive originals must still exist for offloaded links. |
| FA-28 | New transaction editing supports adding/replacing/removing receipts and in-page preview. | Source inference for controls; existing receipt preview/Worker tests remain active. |
| FA-29 | Identical receipt upload retries use one deterministic staging ID. Apps Script remembers the upload ID before acknowledging successful Drive storage. | Component run: one staging record and one Drive file on retry. The updated Apps Script must be deployed for the Drive half of this fix. |
| FA-30 | Ledger money is integer sen. New UI/MCP/Worker cash writes reject unsupported precision while existing legacy values remain intact for review. | Component run: hibah RM0.01 and split/refund tests; source inference for every legacy writer boundary. Unit/price precision remains separate. |
| FA-31 | Shared ledger categories cover income, rent, subscriptions, insurance and custom entries. Stable category IDs support rename/archive without rewriting transactions. | Source inference: category CRUD and allocation validation; actual category chart uses ledger allocations. Legacy category choices remain compatibility UI. |
| FA-32 | Empty cycles can be removed; referenced/used cycles are protected. | Source inference: Monthly Budget dependency guard. |
| FA-33 | A known zero gold quantity calculates zero instead of retaining the old value; blank quantity remains distinct. | Source inference: gold editor/calculation guards. |
| FA-34 | Opening Monthly Budget saves the currently previewed cycle through the existing cycle initialization path. | Source inference: Finance navigation. |
| FA-35 | Storage status distinguishes Turso from per-page Sheets. Recovery and receipt upload errors describe the actual connection. | Existing full-pages test verifies the Sheets status; Worker advertises ledger support separately. |
| FA-36 | Same-date figures use the most recently edited observation, with phase as a tie-breaker. Explain this policy in Portfolio. | Component run: later RM900 correction supersedes noon RM1,000 close. |
| FA-37 | Persist ignored imported expenses, retain deletion history, and expose explicit allow-reimport/restore controls. | Component run: ordinary migration does not resurrect an ignored import. Old row IDs are converted to content keys when deleted through the updated UI. |
| FA-38 | Recognize every English month and two-/four-digit years rather than selected 2026 names. | Component run: January, September, December and January 2027. Non-month tabs still require review outside this parser. |
| FA-39 | One parent event holds category and payment splits; totals must match. | Component run: one RM100 receipt splits RM60 wallet/RM40 card and counts RM100 once. |
| FA-40 | Salary, hibah and external cash are dated income into actual receiving accounts. | UI run + component run: RM4,050.01 income in the worked example. |
| FA-41 | Paying account and budget allocation are independent. Unbudgeted purchases remain spending. | UI run + component run: Shopee purchase does not consume the MAE daily envelope. |
| FA-42 | Statement checkpoints compare observations with derived balances without creating income/expense automatically. | Component run: observed Shopee RM2,300 versus expected RM2,500 exposes -RM200. |

### 9.2 Verification

- `tests/finance-ledger.test.mjs`: golden account example, card/transfer scenario, shared bill across month-end, corrections/reversals/retries, refunds, one-sen precision and split receipts.
- `tests/finance-storage.test.mjs`: actual Worker SQL on isolated SQLite, revision guards, atomic import rollback, pre-import backup, MCP parity, receipt backup/restore, receipt retry identity, existing-account adoption, and investment reconciliation.
- `tests/finance-audit-regressions.test.mjs`: cycle merge, independent financial edits, final instalment, anchored dates, goal schedule, import row insertion, malformed finance preservation and account closure.
- `scripts/check-finance-ledger.mjs`: browser creates the accounts and budgets from empty state, records salary/hibah/cash/rent/groceries/large purchase/transfer, edits the purchase and verifies account/KPI values. Also posts two reviewed identical-looking statement expenses to Shopee without charging MAE. Checks widths 320, 390, 768 and 1440. All external requests are blocked.
- Full regression suite, strict frontend/Worker checks, production build and lint are release gates. Record the final results in the PR. Browser screenshots/results are generated under `work/finance-ledger/` and are not production data.

**Final local checks (4 December 2026):** 136/136 tests passed; frontend production build and strict Worker type-check passed; lint completed with warnings and no errors. Both the new ledger/text-import browser journey and the existing expense-edit/receipt journey passed at 320, 390, 768 and 1440 pixels. These results do not constitute production deployment verification.

### 9.3 Deployment and data policy

1. Deploy the Worker and frontend together. The existing main-branch workflow handles them. No historical data is automatically replayed or assigned to guessed accounts.
2. Deploy the updated `google-apps-script/Code.gs` as a new version of the existing web app, keeping its URL. This is needed for receipt upload-ID deduplication in Drive; the ledger itself uses Worker/Turso and does not require new Sheet tables.
3. Review opening anchors before using new account postings. An end-of-day anchor already includes that day's activity; the app deliberately refuses to apply that activity again.
4. Keep a pre-change backup. Existing financial records remain available in the legacy views, superseded observations and correction history. Unsupported older backends keep the ledger on-device and pause unsafe uploads until Worker support is available.

### 9.4 Limits and follow-up acceptance work

- There have been no production account, expense, Sheet, Drive or Turso test writes. Live deployment, Drive acknowledgement-loss behavior on the deployed bridge, and cross-device use still need deployment acceptance checks.
- OCR/text import in Transactions (verified through pasted-text browser input) requires an explicit paying account, optional budget and row review. Possible incoming money is rejected from expense posting rather than guessed as income. Image OCR accuracy and a broad range of actual bank layouts still need user acceptance testing.
- Identical-looking rows in the historical source workbook cannot always be distinguished without a persistent bank/source transaction ID. Content identity fixes row movement, while repeated identical historical entries still need review. OCR's explicit duplicate override is separate.
- Legacy planning totals remain estimates, and old balance rows are retained for history. Only reviewed ledger accounts/events participate in the new actual totals. This avoids quietly rewriting the owner's historical records.
- Detailed browser acceptance of every legacy correction/recovery control is still outstanding. Evidence marked source inference is not presented as an executed UI test.
- Currency is MYR; bank overdrafts require explicit borrowing/debt modeling. Shared-bill refunds involving money already repaid by friends require a reviewed correction rather than automatic allocation of a new liability.

## 10. Owner-requested December clean start

On 4 December 2026 the owner requested deletion of the previous finance data and removal of the Legacy expenses page. This supersedes the earlier retention UI described above. The interface now exposes only Transactions, Monthly Budget and Portfolio; historical expense/import controls are removed.

The owner-only reset clears all finance collections and receipt mappings from the active database, scrubs finance from existing in-app import backups without deleting unrelated journal data, and creates no backup containing the deleted finances. A reset marker prevents older browser caches or old backups from restoring those records. New actual finance records must be dated on or after 1 December 2026. The current salary-cycle preference is retained, with the initial December tracking period beginning on December 1.

`Reset finance data` is a manual-only GitHub workflow using the existing database connection. It requires an explicit deletion confirmation and the current workspace revision. It verifies the non-finance workspace fields and journal revision after the operation. It never runs automatically on push or deployment. The separately connected journal Sheet's Finance/Portfolio data rows can be cleared without removing their headers or unrelated page tables.
