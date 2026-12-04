import { type FinanceLedger, parseMoneyMinor } from "./model.ts";
import type { LedgerAction } from "./actions.ts";
import type { FinanceExpense } from "../../workspace/model.ts";
export function statementLedgerActions(
  ledger: FinanceLedger,
  rows: FinanceExpense[],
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
    let category = categories.find(
      (c) =>
        c.kind === "expense" &&
        !c.archived &&
        c.name.toLowerCase() === row.category.toLowerCase(),
    );
    if (!category) {
      category = {
        id: crypto.randomUUID(),
        name: row.category || "Unknown",
        kind: "expense",
      };
      categories.push(category);
      actions.push({ type: "save_category", category });
    }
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
        budgetId: budgetId || undefined,
        balanceMode: alreadyIncluded ? "already_in_opening" : "apply",
        reason,
        receiptName: row.receiptName,
        receiptUrl: row.receiptUrl,
      },
    });
  }
  return actions;
}
