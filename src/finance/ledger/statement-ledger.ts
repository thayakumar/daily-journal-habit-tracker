import { type FinanceLedger, parseMoneyMinor } from "./model.ts";
import type { LedgerAction } from "./actions.ts";
import type { StatementExpense } from "../statement-import.ts";
export function statementLedgerActions(
  ledger: FinanceLedger,
  rows: StatementExpense[],
  accountId: string,
  budgetId?: string,
  alreadyIncluded = false,
  reason = "",
): LedgerAction[] {
  if (!ledger.accounts.some((a) => a.id === accountId))
    throw Error("Choose the actual paying account before importing.");
  const categories = [...ledger.categories],
    actions: LedgerAction[] = [];
  for (const row of rows) {
    const category = categories.find(
      (c) =>
        c.kind === "expense" &&
        !c.archived &&
        c.name.toLowerCase() === row.category.toLowerCase(),
    );
    if (!category) {
      throw Error(`Choose a current expense category for ${row.item}. Categories changed; review the import again.`);
    }
    const commitment = category.name.toLowerCase() === "commitments";
    const occurrence = ledger.occurrences.find(o => o.id === row.commitmentId);
    if (commitment && (!occurrence || occurrence.kind !== "expense" || occurrence.state !== "scheduled")) throw Error(`Choose a scheduled commitment for ${row.item}.`);
    actions.push({
      type: "create_transaction",
      draft: {
        id: row.id,
        requestId: `statement:${row.id}`,
        kind: "expense",
        date: row.date,
        description: row.item,
        amountMinor: parseMoneyMinor(row.amount),
        accountId,
        categoryId: category.id,
        budgetId: commitment ? undefined : budgetId || undefined,
        occurrenceId: commitment ? row.commitmentId : undefined,
        balanceMode: alreadyIncluded ? "already_in_opening" : "apply",
        reason,
        receiptName: row.receiptName,
        receiptUrl: row.receiptUrl,
      },
    });
  }
  return actions;
}
