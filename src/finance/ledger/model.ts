import { validCategoryAppearance } from "./category-style.ts";
/** Cash amounts are signed integer sen; liability balances use positive money owed. */
export type LedgerAccountKind =
  | "bank"
  | "cash"
  | "wallet"
  | "credit"
  | "loan"
  | "investment"
  | "gold"
  | "receivable"
  | "other";
export type TransactionKind =
  | "income"
  | "expense"
  | "transfer"
  | "refund"
  | "shared_expense"
  | "settlement"
  | "debt_drawdown"
  | "debt_repayment"
  | "asset_purchase"
  | "asset_sale"
  | "fee"
  | "adjustment";
export interface LedgerAccount {
  id: string;
  name: string;
  kind: LedgerAccountKind;
  /** Bank/investment account creation date; separate from the balance anchor. */
  openedOn?: string;
  openingDate: string;
  openingMinor: number;
  openingCutoff: "start" | "end";
  closedOn?: string;
  portfolioAccountId?: string;
  loanId?: string;
}
export interface LedgerCategory {
  emoji?: string;
  color?: string;
  id: string;
  name: string;
  kind: "income" | "expense";
  archived?: boolean;
}
export interface LedgerBudget {
  id: string;
  name: string;
  start: string;
  end: string;
  limitMinor: number;
  accountIds: string[];
  categoryIds: string[];
  kind: "daily" | "oneoff";
  cycleId?: string;
  archived?: boolean;
}
export interface LedgerPosting {
  accountId: string;
  deltaMinor: number;
}
export interface LedgerAllocation {
  categoryId: string;
  amountMinor: number;
  budgetId?: string;
  accountId?: string;
}
export interface LedgerPayment {
  accountId: string;
  amountMinor: number;
}
export interface TransactionDraft {
  id: string;
  requestId: string;
  kind: TransactionKind;
  date: string;
  description: string;
  amountMinor: number;
  accountId: string;
  toAccountId?: string;
  categoryId?: string;
  budgetId?: string;
  allocations?: LedgerAllocation[];
  payments?: LedgerPayment[];
  principalMinor?: number;
  feeMinor?: number;
  assetValueMinor?: number;
  occurrenceId?: string;
  relatedId?: string;
  status?: "posted" | "draft";
  balanceMode?: "apply" | "already_in_opening";
  reason?: string;
  receiptUrl?: string;
  receiptName?: string;
  legacyId?: string;
}
export interface LedgerTransaction {
  id: string;
  requestId: string;
  kind: TransactionKind;
  date: string;
  description: string;
  amountMinor: number;
  status: "posted" | "draft" | "reversed";
  balanceMode: "apply" | "already_in_opening";
  postings: LedgerPosting[];
  allocations: LedgerAllocation[];
  occurrenceId?: string;
  relatedId?: string;
  receiptUrl: string;
  receiptName: string;
  legacyId?: string;
  reason: string;
  createdAt: string;
  updatedAt: string;
  draft: TransactionDraft;
}
export interface LedgerOccurrence {
  id: string;
  name: string;
  kind: "expense" | "income" | "debt_repayment";
  dueDate: string;
  expectedMinor: number;
  accountId?: string;
  toAccountId?: string;
  categoryId?: string;
  cycleId?: string;
  state: "scheduled" | "skipped" | "cancelled";
  sourceId?: string;
  note?: string;
}
export interface LedgerCheckpoint {
  id: string;
  accountId: string;
  date: string;
  observedMinor: number;
  note: string;
  createdAt: string;
}
export interface LedgerHistory {
  id: string;
  entity:
    | "transaction"
    | "account"
    | "budget"
    | "category"
    | "occurrence"
    | "checkpoint";
  entityId: string;
  action: string;
  at: string;
  before: unknown;
  after: unknown;
}
export interface LedgerRequest {
  id: string;
  fingerprint: string;
  transactionId: string;
}
export interface FinanceLedger {
  deletedTransactionIds?: string[];
  version: 1;
  accounts: LedgerAccount[];
  categories: LedgerCategory[];
  budgets: LedgerBudget[];
  transactions: LedgerTransaction[];
  occurrences: LedgerOccurrence[];
  checkpoints: LedgerCheckpoint[];
  history: LedgerHistory[];
  requests: LedgerRequest[];
}
const incomeNames = [
  "Salary",
  "Hibah / Bank interest",
  "Other income",
  "Gifts",
];
const expenseNames = [
  "Groceries",
  "Food",
  "Rent",
  "Utilities",
  "Subscriptions",
  "Insurance",
  "Transport",
  "Family support",
  "Healthcare",
  "Large purchase",
  "Interest / fees",
  "Other expense",
];
export function emptyLedger(): FinanceLedger {
  return {
    version: 1,
    accounts: [],
    transactions: [],
    budgets: [],
    occurrences: [],
    checkpoints: [],
    history: [],
    requests: [],
    categories: [
      ...incomeNames.map((name, i) => ({
        id: `income:${i}`,
        name,
        kind: "income" as const,
      })),
      ...expenseNames.map((name, i) => ({
        id: `expense:${i}`,
        name,
        kind: "expense" as const,
      })),
    ],
  };
}
export function isLiability(account: LedgerAccount) {
  return account.kind === "credit" || account.kind === "loan";
}
export function ledgerDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value + "T12:00:00Z").toISOString().slice(0, 10) === value
  );
}
export function parseMoneyMinor(raw: string | number): number {
  const text = String(raw).trim();
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(text))
    throw Error("Enter MYR with no more than two decimal places.");
  const negative = text.startsWith("-");
  const unsigned = negative ? text.slice(1) : text;
  const [whole, fraction = ""] = unsigned.split(".");
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(result)) throw Error("Amount is too large.");
  return negative ? -result : result;
}
export const moneyMinor = (value: number) =>
  new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR" }).format(
    value / 100,
  );

/** Reject malformed finance data rather than replacing it with an empty ledger. */
export function isFinanceLedger(value: unknown): value is FinanceLedger {
  if (!value || typeof value !== "object") return false;
  const l = value as FinanceLedger;
  if(l.deletedTransactionIds!==undefined&&(!Array.isArray(l.deletedTransactionIds)||l.deletedTransactionIds.some(id=>typeof id!=="string"||!id)||new Set(l.deletedTransactionIds).size!==l.deletedTransactionIds.length))return false;

  const arrays = [
    "accounts",
    "categories",
    "budgets",
    "transactions",
    "occurrences",
    "checkpoints",
    "history",
    "requests",
  ] as const;
  if (
    l.version !== 1 ||
    arrays.some(
      (k) =>
        !Array.isArray(l[k]) ||
        new Set(l[k].map((r) => r?.id)).size !== l[k].length ||
        l[k].some((r) => !r || typeof r.id !== "string" || !r.id),
    )
  )
    return false;
  const integer = (n: unknown) => Number.isSafeInteger(n);
  for (const field of ["portfolioAccountId", "loanId"] as const) {
    const links = l.accounts.map((a) => a[field]).filter(Boolean);
    if (new Set(links).size !== links.length) return false;
  }
  const accountIds = new Set(l.accounts.map((a) => a.id)),
    categoryIds = new Set(l.categories.map((c) => c.id)),
    budgetIds = new Set(l.budgets.map((b) => b.id));
  return (
    l.accounts.every(
      (a) =>
        typeof a.name === "string" &&
        ledgerDate(a.openingDate) &&
        (!a.openedOn || (ledgerDate(a.openedOn) && a.openedOn <= a.openingDate)) &&
        integer(a.openingMinor) &&
        ["start", "end"].includes(a.openingCutoff) &&
        [
          "bank",
          "cash",
          "wallet",
          "credit",
          "loan",
          "investment",
          "gold",
          "receivable",
          "other",
        ].includes(a.kind) &&
        (!a.closedOn || ledgerDate(a.closedOn)),
    ) &&
    l.categories.every(
      (c) =>
        typeof c.name === "string" && ["income", "expense"].includes(c.kind) && validCategoryAppearance(c),
    ) &&
    l.budgets.every(
      (b) =>
        typeof b.name === "string" &&
        ledgerDate(b.start) &&
        ledgerDate(b.end) &&
        b.start <= b.end &&
        integer(b.limitMinor) &&
        b.limitMinor >= 0 &&
        Array.isArray(b.accountIds) &&
        b.accountIds.every((id) => accountIds.has(id)) &&
        Array.isArray(b.categoryIds) &&
        b.categoryIds.every((id) => categoryIds.has(id)) &&
        ["daily", "oneoff"].includes(b.kind),
    ) &&
    l.transactions.every(
      (t) =>
        typeof t.description === "string" &&
        typeof t.requestId === "string" &&
        integer(t.amountMinor) &&
        ledgerDate(t.date) &&
        ["posted", "draft", "reversed"].includes(t.status) &&
        ["apply", "already_in_opening"].includes(t.balanceMode) &&
        Array.isArray(t.postings) &&
        t.postings.every(
          (p) => accountIds.has(p.accountId) && integer(p.deltaMinor),
        ) &&
        Array.isArray(t.allocations) &&
        t.allocations.every(
          (a) =>
            categoryIds.has(a.categoryId) &&
            integer(a.amountMinor) &&
            (!a.budgetId || budgetIds.has(a.budgetId)),
        ) &&
        !!t.draft &&
        t.draft.id === t.id &&
        typeof t.createdAt === "string" &&
        typeof t.updatedAt === "string",
    ) &&
    l.occurrences.every(
      (o) =>
        ledgerDate(o.dueDate) &&
        integer(o.expectedMinor) &&
        o.expectedMinor > 0 &&
        ["scheduled", "skipped", "cancelled"].includes(o.state) &&
        ["income", "expense", "debt_repayment"].includes(o.kind),
    ) &&
    l.checkpoints.every(
      (c) =>
        accountIds.has(c.accountId) &&
        ledgerDate(c.date) &&
        integer(c.observedMinor),
    ) &&
    l.requests.every(
      (r) =>
        typeof r.fingerprint === "string" &&
        typeof r.transactionId === "string",
    ) &&
    l.history.every(
      (h) =>
        typeof h.entityId === "string" &&
        typeof h.action === "string" &&
        typeof h.at === "string",
    )
  );
}
