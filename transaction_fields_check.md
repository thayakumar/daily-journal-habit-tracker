# Transaction form field check

Reviewed 7 December 2026. Scope: all transaction-type choices, conditional inputs, account-option sources, setup paths and resulting money effects. All execution used synthetic accounts and amounts in isolated local fixtures. Production data was read only to diagnose the reported missing options and schedule.

## Implemented fixes

- Hide Borrowing / loan received and Asset sale for new transactions. Their models, history filters and existing-record editing remain supported.
- Offer Portfolio loans and valued investment/gold/other asset accounts in the appropriate transaction fields. Connect a selected missing ledger account atomically with its first transaction, retaining the existing Portfolio identity and recorded baseline.
- Add **Add person** beside the receivable selector, for both shared bills and repayments, including inside an edit popup. Saving a person does not close the edit popup or reset the main form.
- For an existing debt repayment, person setup asks for the amount already owed and its balance date. A new shared-bill person may start at zero. Repayment receipts do not become salary/income.
- Filter main payment/receiving accounts and transfer destinations by types the posting logic actually supports. Loan, receivable and asset targets no longer appear as ordinary cash accounts.
- Reset principal, fee and asset-value drafts when the transaction type changes. No previous type's hidden numbers are carried into a new type.
- Show the recorded amount owed/debt for the selected person/loan at the transaction date, excluding the existing transaction when editing it.
- Permit principal-only loan repayment and fee-free asset transactions without requiring an expense category. Positive fees still require a category. The Fees / bill category label distinguishes these fields from ordinary purchases.
- Exclude fully refunded purchases from new refund choices, while preserving the original-purchase choice when editing a refund.
- Generated loan commitments require Loan / card repayment and must match the selected loan. An expense or another loan cannot mark the instalment paid. Expense-only bulk import does not offer loan bills as expense commitments.
- Add clear setup guidance when person, loan, asset or refundable-purchase choices are empty.

## Field-by-field result

Common to all types: description, amount, date and the relevant main account; receipt optional. New form saves are Posted. Existing history is preserved unless the owner explicitly uses permanent deletion.

| Type | Extra fields and source | Checked effect / example | Evidence |
| --- | --- | --- | --- |
| Income | Receiving bank/cash/wallet; active income categories | RM100 increases cash and actual income by RM100. No person, loan or monthly-budget selector. | UI run, component/service tests |
| Expense | Paying bank/cash/wallet/card; expense category; optional monthly budget | A RM12 card purchase increases card debt and spending by RM12 without reducing bank cash. | UI run, service tests |
| Own-account transfer | Receiving owned bank/cash/wallet or recorded asset account; excludes loans/cards/people | RM50 moves from bank to wallet; income/spending unchanged. Separate fees use Fee / interest. | UI run, service tests |
| Refund | Receiving cash account; posted expense/fee purchase with a remaining refundable amount | Two RM5 refunds against a RM10 expense restore RM10 cash and reduce spending by RM10. Fully refunded purchase disappears from new choices. | UI run, service tests |
| Shared bill / money owed | Person/receivable; amount others owe; own-share category/budget | RM30 paid with RM10 owed creates RM10 receivable and RM20 personal spending. New person setup can start at zero. | UI run, service tests |
| Receive repayment | Receiving cash account; person/receivable; inline setup requires the pre-existing amount owed | A RM20 repayment increases cash and reduces the receivable by RM20, without increasing income. Amount cannot exceed recorded debt. | UI run, service tests |
| Loan / card repayment | All Portfolio loans and saved cards; principal; optional interest/fees; fee/bill category; matching commitment when Commitments is selected | RM100 payment with RM90 principal/RM10 fees reduces bank by RM100, debt by RM90 and counts RM10 spending. Principal-only payments and early repayments are supported. | UI run, service tests |
| Asset purchase | Portfolio investment/gold/other asset with a dated value; optional value moved and fee; fee/bill category/budget | RM100 purchase plus RM5 fee reduces cash by RM105, increases the holding by RM100 and counts RM5 spending. Blank value moved defaults to the pre-fee amount. | UI run, service tests |
| Fee / interest | Paying bank/cash/wallet/card; expense category; optional monthly budget | RM2 paid reduces cash and increases spending by RM2. Interest received uses Income instead. | UI run, service tests |
| Reviewed balance adjustment | An account, signed difference and required review reason | +RM7 increases the recorded balance by RM7; it is not income. A positive adjustment to a liability increases debt. This field takes the difference, not the desired final balance. | UI run, service tests |
| Borrowing / loan received (historical only) | Receiving cash account; loan/card | Removed from new-entry choices. Existing synthetic historical record remains viewable and editable. | UI run, existing service tests |
| Asset sale (historical only) | Receiving cash account; asset, optional value/fee | Removed from new-entry choices. Existing synthetic historical record remains viewable and editable. | UI run, existing service tests |

## Loan schedules versus loan availability

Loan availability for repayment is independent of the salary cycle. Monthly bills are date-filtered: a payment due on 10 January is outside a cycle ending 27 December and belongs in the next applicable budget. No due date or payment amount is changed just to make a loan appear in the current budget. Updating a loan schedule refreshes unedited, payment-unlinked generated loan bills in the open and future cycles. Reopening Monthly Budget also repairs stale generated rows. Manually overridden, payment-linked and closed-cycle bills retain their history.

The isolated scenario uses two synthetic loans, a 26 November–27 December cycle and a 28 December–27 January cycle. The December loan appears in the first cycle; the 10 January loan appears in the second. Both remain selectable for repayment, including an early repayment before the scheduled due date.

## Setup paths and limits

- People: Add person in Shared bill / Receive repayment; existing person accounts can also be edited in Finance Settings → Accounts, type Person / money owed to you.
- Loans: Portfolio → Loans. Paid-off loans may remain listed; the posting checks prevent repaying more principal than the recorded debt. Closed transaction accounts require reopening before new use.
- Assets: Portfolio → Accounts, with a recorded starting/current value before connecting to transaction tracking. No unknown asset opening value is silently guessed.
- Budgets: Monthly Budget. Choosing no budget still records actual spending.
- Refunds require a recorded original purchase. Transfers, shared expenses and other transaction types are not offered as original refund purchases by the current model.
- Bulk upload supports the same ten current transaction types. Each row has a type selector and **Review fields**, which opens the shared transaction form with its relevant inputs. The default account is a starting value; each row can use a different account. Income, transfers, repayments and assets use their own posting rules, not generic expense allocations.
- Imported rows and newly added people remain staged until **Import**. The complete selected batch validates before any write. Repayments and refunds can reference other reviewed rows in the same batch; transactions are applied in date order. Stable request IDs prevent retry duplication, while possible matching real transactions require confirmation. Unreviewed rows cannot be imported.
- This checks form inputs and posting effects, not tax accounting, lender-specific settlement calculations or automatic investment cost-basis tracking. Recorded purchase cost remains a separately maintained Portfolio field.

## Execution coverage

`scripts/check-transaction-fields.mjs` runs the ten current types through their real forms and inspects historical-only editing. It creates people in both new-entry and nested edit dialogs, records shared/partial repayments, checks loan/asset selectors, verifies optional zero-fee paths, switches types to check stale-field cleanup, completes partial/full refunds, and compares fixed bank/asset/debt results. Opening balances and the two historical-only records are inserted as isolated fixtures; all new transactions under test are entered through the UI.

`tests/finance-entry-plans.test.mjs` additionally checks atomic Portfolio linking, duplicate prevention and rejected mismatched loan commitments. `tests/subscription-bills.test.mjs` checks due-date boundaries. `scripts/check-bulk-transaction-types.mjs` exercises all ten types in one mixed UI batch, including a staged person and repayment, checking unchanged Workspace before import and exact final bank/wallet/debt/asset values across 320–1440px. `tests/bulk-transactions.test.mjs` compares bulk and single postings, verifies all-or-nothing validation, chronology, retry idempotency and duplicate distinctions. Existing finance tests cover signs, reversals, edits, imports, account dates and deletion recovery. No production transactions, loans, dates, balances or accounts are created or changed by these checks.
