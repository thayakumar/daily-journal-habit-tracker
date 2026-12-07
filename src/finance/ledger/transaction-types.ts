import type {TransactionKind} from "./model.ts";
export const TRANSACTION_NAMES: Record<TransactionKind, string> = {
  income: "Income",
  expense: "Expense",
  transfer: "Own-account transfer",
  refund: "Refund",
  shared_expense: "Shared bill / money owed",
  settlement: "Receive repayment",
  debt_drawdown: "Borrowing / loan received",
  debt_repayment: "Loan / card repayment",
  asset_purchase: "Asset purchase",
  asset_sale: "Asset sale",
  fee: "Fee / interest",
  adjustment: "Reviewed balance adjustment",
};

export const CURRENT_TRANSACTION_KINDS = Object.keys(TRANSACTION_NAMES).filter(k=>!["debt_drawdown","asset_sale"].includes(k)) as TransactionKind[];
