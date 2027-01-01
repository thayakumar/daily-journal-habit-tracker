import { accountBalance } from "./calculations.ts";
import { todayMYT } from "./actions.ts";
import {
  moneyMinor,
  type FinanceLedger,
  type LedgerAccount,
  type LedgerTransaction,
} from "./model.ts";
import { TRANSACTION_NAMES } from "./transaction-types.ts";

export interface LedgerHistoryFilter {
  search: string;
  accountId: string;
  categoryId: string;
  kind: string;
  status: "" | "posted" | "reversed" | "draft";
  receipt: "" | "with" | "without";
  dateFrom: string;
  dateTo: string;
  minAmount: string;
  maxAmount: string;
  includeOtherCycles: boolean;
}

export const DEFAULT_LEDGER_HISTORY_FILTER: LedgerHistoryFilter = {
  search: "",
  accountId: "",
  categoryId: "",
  kind: "",
  status: "",
  receipt: "",
  dateFrom: "",
  dateTo: "",
  minAmount: "",
  maxAmount: "",
  includeOtherCycles: false,
};

function amountSearchTokens(minor: number): string {
  const abs = Math.abs(minor);
  const major = abs / 100;
  const fixed = major.toFixed(2);
  const plain = String(major);
  const formatted = moneyMinor(minor);
  const absFormatted = moneyMinor(abs);
  return `${formatted} ${absFormatted} ${fixed} ${plain} ${fixed.replace(/\.00$/, "")}`;
}

function monthSearchTokens(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  const shortMonth = parsed.toLocaleDateString("en-US", { month: "short" });
  const longMonth = parsed.toLocaleDateString("en-US", { month: "long" });
  return `${date} ${date.slice(0, 7)} ${shortMonth} ${longMonth}`;
}

export function transactionTouchesAccount(
  t: LedgerTransaction,
  accountId: string,
): boolean {
  if (!accountId) return true;
  if (t.postings.some((p) => p.accountId === accountId)) return true;
  if (t.draft.accountId === accountId || t.draft.toAccountId === accountId) {
    return true;
  }
  if (t.draft.payments?.some((p) => p.accountId === accountId)) return true;
  return false;
}

export function buildTransactionSearchText(
  ledger: FinanceLedger,
  t: LedgerTransaction,
): string {
  const accountById = new Map(ledger.accounts.map((a) => [a.id, a]));
  const categoryById = new Map(ledger.categories.map((c) => [c.id, c]));

  const accountIds = new Set<string>();
  for (const p of t.postings) accountIds.add(p.accountId);
  if (t.draft.accountId) accountIds.add(t.draft.accountId);
  if (t.draft.toAccountId) accountIds.add(t.draft.toAccountId);
  for (const pay of t.draft.payments ?? []) accountIds.add(pay.accountId);

  const accountText = [...accountIds]
    .map((id) => {
      const acc = accountById.get(id);
      return acc ? `${acc.name} ${acc.kind}` : "";
    })
    .join(" ");

  const categoryText = t.allocations
    .map((a) => categoryById.get(a.categoryId)?.name ?? "")
    .join(" ");

  const postingAmounts = t.postings
    .map((p) => amountSearchTokens(p.deltaMinor))
    .join(" ");

  return [
    t.description,
    monthSearchTokens(t.date),
    amountSearchTokens(t.amountMinor),
    postingAmounts,
    categoryText,
    accountText,
    TRANSACTION_NAMES[t.kind] ?? "",
    t.kind,
    t.status,
    t.draft.reason ?? "",
    t.receiptName ?? "",
    t.receiptUrl ? "receipt attached" : "",
  ]
    .join(" ")
    .toLowerCase();
}

function parseAmountFilterMinor(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

export function countActiveHistoryFilters(
  filter: LedgerHistoryFilter,
): number {
  let count = 0;
  if (filter.accountId) count++;
  if (filter.categoryId) count++;
  if (filter.kind) count++;
  if (filter.status) count++;
  if (filter.receipt) count++;
  if (filter.dateFrom) count++;
  if (filter.dateTo) count++;
  if (filter.minAmount.trim()) count++;
  if (filter.maxAmount.trim()) count++;
  if (filter.includeOtherCycles) count++;
  return count;
}

export function filterLedgerTransactions(
  ledger: FinanceLedger,
  start: string,
  end: string,
  filter: LedgerHistoryFilter,
): LedgerTransaction[] {
  const minMinor = parseAmountFilterMinor(filter.minAmount);
  const maxMinor = parseAmountFilterMinor(filter.maxAmount);
  const tokens = filter.search
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const hasExplicitDateFilter = Boolean(filter.dateFrom || filter.dateTo);

  return ledger.transactions
    .filter((t) => {
      if (!filter.includeOtherCycles && !hasExplicitDateFilter) {
        if (t.date < start || t.date > end) return false;
      }
      if (filter.dateFrom && t.date < filter.dateFrom) return false;
      if (filter.dateTo && t.date > filter.dateTo) return false;
      if (filter.accountId && !transactionTouchesAccount(t, filter.accountId)) {
        return false;
      }
      if (filter.kind && t.kind !== filter.kind) return false;
      if (
        filter.categoryId &&
        !t.allocations.some((a) => a.categoryId === filter.categoryId)
      ) {
        return false;
      }
      if (filter.status && t.status !== filter.status) return false;
      if (filter.receipt === "with" && !t.receiptUrl) return false;
      if (filter.receipt === "without" && t.receiptUrl) return false;
      const absAmount = Math.abs(t.amountMinor);
      if (minMinor !== null && absAmount < minMinor) return false;
      if (maxMinor !== null && absAmount > maxMinor) return false;
      if (tokens.length > 0) {
        const haystack = buildTransactionSearchText(ledger, t);
        if (!tokens.every((tok) => haystack.includes(tok))) return false;
      }
      return true;
    })
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
    );
}

export interface AccountHistoryRow {
  transaction: LedgerTransaction;
  deltaMinor: number;
  runningBalanceMinor: number | null;
  categoryNames: string;
  counterpartyNames: string;
}

export interface AccountHistorySummary {
  account: LedgerAccount;
  rows: AccountHistoryRow[];
  openingMinor: number;
  openingDate: string;
  currentBalanceMinor: number;
  totalInMinor: number;
  totalOutMinor: number;
  netChangeMinor: number;
  postedCount: number;
  reversedCount: number;
  earliestDate: string;
  latestDate: string;
}

export function findLedgerAccountForPortfolio(
  ledger: FinanceLedger,
  portfolioAccountId: string,
  fallbackName?: string,
): LedgerAccount | undefined {
  const direct = ledger.accounts.find(
    (a) =>
      a.portfolioAccountId === portfolioAccountId ||
      a.id === portfolioAccountId ||
      a.loanId === portfolioAccountId,
  );
  if (direct) return direct;
  if (fallbackName) {
    const normalized = fallbackName.trim().toLowerCase();
    return ledger.accounts.find(
      (a) => a.name.trim().toLowerCase() === normalized,
    );
  }
  return undefined;
}

export function buildAccountHistory(
  ledger: FinanceLedger,
  account: LedgerAccount,
): AccountHistorySummary {
  const accountById = new Map(ledger.accounts.map((a) => [a.id, a]));
  const categoryById = new Map(ledger.categories.map((c) => [c.id, c]));

  const matching = ledger.transactions
    .filter((t) => transactionTouchesAccount(t, account.id))
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt),
    );

  let running = account.openingMinor;
  let totalInMinor = 0;
  let totalOutMinor = 0;
  let postedCount = 0;
  let reversedCount = 0;

  const chronologicalRows: AccountHistoryRow[] = matching.map((t) => {
    const deltaMinor = t.postings
      .filter((p) => p.accountId === account.id)
      .reduce((sum, p) => sum + p.deltaMinor, 0);

    let runningBalanceMinor: number | null = null;
    if (t.status === "reversed") {
      reversedCount++;
    } else if (t.status === "posted") {
      postedCount++;
      if (deltaMinor > 0) totalInMinor += deltaMinor;
      else if (deltaMinor < 0) totalOutMinor += Math.abs(deltaMinor);
      if (t.balanceMode === "apply") {
        running += deltaMinor;
        runningBalanceMinor = running;
      }
    }

    const categoryNames =
      t.allocations
        .map((a) => categoryById.get(a.categoryId)?.name ?? "Other")
        .join(", ") || TRANSACTION_NAMES[t.kind];

    const counterparties = [
      ...new Set(
        t.postings
          .filter((p) => p.accountId !== account.id)
          .map((p) => accountById.get(p.accountId)?.name ?? "Account"),
      ),
    ];

    return {
      transaction: t,
      deltaMinor,
      runningBalanceMinor,
      categoryNames,
      counterpartyNames: counterparties.join(", "),
    };
  });

  const rows = chronologicalRows.reverse();
  const currentBalanceMinor = accountBalance(ledger, account, todayMYT());

  return {
    account,
    rows,
    openingMinor: account.openingMinor,
    openingDate: account.openingDate,
    currentBalanceMinor,
    totalInMinor,
    totalOutMinor,
    netChangeMinor: totalInMinor - totalOutMinor,
    postedCount,
    reversedCount,
    earliestDate: matching[0]?.date ?? "",
    latestDate: matching[matching.length - 1]?.date ?? "",
  };
}
