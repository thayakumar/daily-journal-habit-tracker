import { useMemo, useState } from "react";
import {
  Search,
  RefreshCw,
  FileText,
  Pencil,
  RotateCcw,
  Receipt,
  Trash2,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { FinanceLedger, TransactionDraft } from "./model";
import { moneyMinor } from "./model";
import { TRANSACTION_NAMES } from "./LedgerTransactionDialog";
import { categoryAppearance } from "./category-style";
import {
  countActiveHistoryFilters,
  DEFAULT_LEDGER_HISTORY_FILTER,
  filterLedgerTransactions,
  type LedgerHistoryFilter,
} from "./history-filter";

export function LedgerHistory({
  ledger,
  start,
  end,
  onEdit,
  onReverse,
  onReceipt,
  onSync,
  onDelete,
}: {
  ledger: FinanceLedger;
  start: string;
  end: string;
  onEdit: (draft: TransactionDraft) => void;
  onReverse: (id: string, restore: boolean) => void;
  onReceipt: (url: string) => void;
  onSync?: () => void;
  onDelete: (id: string) => void;
}) {
  const [filter, setFilter] = useState<LedgerHistoryFilter>(
    DEFAULT_LEDGER_HISTORY_FILTER,
  );
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  const patchFilter = (patch: Partial<LedgerHistoryFilter>) =>
    setFilter((prev) => ({ ...prev, ...patch }));

  const hasOtherCycleTxns = useMemo(
    () => ledger.transactions.some((t) => t.date < start || t.date > end),
    [ledger.transactions, start, end],
  );

  const rows = useMemo(
    () => filterLedgerTransactions(ledger, start, end, filter),
    [ledger, start, end, filter],
  );

  const activeFilterCount = countActiveHistoryFilters(filter);
  const hasAnyFilter = activeFilterCount > 0 || filter.search.trim().length > 0;
  const advancedFilterCount =
    (filter.dateFrom ? 1 : 0) +
    (filter.dateTo ? 1 : 0) +
    (filter.minAmount.trim() ? 1 : 0) +
    (filter.maxAmount.trim() ? 1 : 0) +
    (filter.status ? 1 : 0) +
    (filter.receipt ? 1 : 0);

  const accountById = useMemo(
    () => new Map(ledger.accounts.map((a) => [a.id, a])),
    [ledger.accounts],
  );
  const categoryById = useMemo(
    () => new Map(ledger.categories.map((c) => [c.id, c])),
    [ledger.categories],
  );

  const sortedAccounts = useMemo(
    () => [...ledger.accounts].sort((a, b) => a.name.localeCompare(b.name)),
    [ledger.accounts],
  );

  return (
    <section
      id="expense-history-root"
      className="clay-card min-w-0 space-y-4 rounded-2xl p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE8DC] pb-4">
        <div>
          <h2 className="font-display text-xl font-bold text-[#24201D]">
            Expense History Log
          </h2>
          <p className="mt-1 text-base text-[#6E6358]">
            Expenses and income · updates as soon as you save
          </p>
        </div>
        {onSync && (
          <button
            type="button"
            onClick={onSync}
            className="flex min-h-11 items-center gap-2 rounded-xl border border-indigo-700 bg-indigo-700 px-4 py-2.5 text-base font-bold text-white shadow-sm transition-colors hover:bg-indigo-800"
          >
            <RefreshCw className="h-4 w-4" />
            Sync transactions
          </button>
        )}
      </div>

      {/* Universal Search + Primary Filters */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-[#6E6358]" />
            <input
              type="search"
              aria-label="Search ledger transactions"
              placeholder="Search description, amount, account, category, date, type…"
              value={filter.search}
              onChange={(e) => patchFilter({ search: e.target.value })}
              className="min-h-12 w-full min-w-0 rounded-xl border border-[#E7DDD0] bg-[#FAF7F2] py-2 pl-10 pr-9 text-base outline-none focus:border-[#C84E2B] focus:bg-white"
            />
            {filter.search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => patchFilter({ search: "" })}
                className="absolute right-2.5 top-3 flex h-6 w-6 items-center justify-center rounded-md text-[#6E6358] hover:bg-[#EFE8DC] hover:text-[#24201D]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <button
            type="button"
            aria-expanded={showMoreFilters}
            onClick={() => setShowMoreFilters((v) => !v)}
            className={`inline-flex min-h-12 shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-base font-semibold transition-colors ${
              showMoreFilters || advancedFilterCount > 0
                ? "border-[#C84E2B] bg-[#FBECE7] text-[#9A381D]"
                : "border-[#E7DDD0] bg-white text-[#3B342E] hover:bg-[#FAF7F2]"
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span>
              More filters
              {advancedFilterCount > 0 ? ` (${advancedFilterCount})` : ""}
            </span>
          </button>
          {hasAnyFilter && (
            <button
              type="button"
              onClick={() => setFilter(DEFAULT_LEDGER_HISTORY_FILTER)}
              className="inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-xl border border-[#DFD5C6] bg-white px-3.5 py-2 text-base font-medium text-[#5C5248] hover:bg-[#FAF7F2] hover:text-[#24201D]"
            >
              <X className="h-4 w-4" />
              Clear
            </button>
          )}
        </div>

        {/* Always-Visible Primary Field Filters */}
        <div className="grid gap-3 sm:grid-cols-3">
          <select
            aria-label="History account"
            value={filter.accountId}
            onChange={(e) => patchFilter({ accountId: e.target.value })}
            className="min-h-12 min-w-0 rounded-xl border border-[#E7DDD0] bg-[#FAF7F2] px-3 text-base"
          >
            <option value="">All accounts</option>
            {sortedAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.kind})
              </option>
            ))}
          </select>

          <select
            aria-label="History category"
            value={filter.categoryId}
            onChange={(e) => patchFilter({ categoryId: e.target.value })}
            className="min-h-12 min-w-0 rounded-xl border border-[#E7DDD0] bg-[#FAF7F2] px-3 text-base"
          >
            <option value="">All categories</option>
            {ledger.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="History transaction type"
            value={filter.kind}
            onChange={(e) => patchFilter({ kind: e.target.value })}
            className="min-h-12 min-w-0 rounded-xl border border-[#E7DDD0] bg-[#FAF7F2] px-3 text-base"
          >
            <option value="">All transaction types</option>
            {Object.entries(TRANSACTION_NAMES).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>

        {/* Expandable Date, Amount, Status & Receipt Filters */}
        {showMoreFilters && (
          <div className="grid gap-3 rounded-xl border border-[#EFE8DC] bg-[#FAF7F2]/80 p-3.5 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block space-y-1 text-base">
              <span className="text-sm font-medium text-[#5C5248]">
                From date
              </span>
              <input
                type="date"
                aria-label="Filter from date"
                value={filter.dateFrom}
                onChange={(e) => patchFilter({ dateFrom: e.target.value })}
                className="min-h-11 w-full rounded-xl border border-[#DFD5C6] bg-white px-3 text-base"
              />
            </label>
            <label className="block space-y-1 text-base">
              <span className="text-sm font-medium text-[#5C5248]">
                To date
              </span>
              <input
                type="date"
                aria-label="Filter to date"
                value={filter.dateTo}
                onChange={(e) => patchFilter({ dateTo: e.target.value })}
                className="min-h-11 w-full rounded-xl border border-[#DFD5C6] bg-white px-3 text-base"
              />
            </label>
            <label className="block space-y-1 text-base">
              <span className="text-sm font-medium text-[#5C5248]">
                Min amount (RM)
              </span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                aria-label="Minimum amount"
                placeholder="0.00"
                value={filter.minAmount}
                onChange={(e) => patchFilter({ minAmount: e.target.value })}
                className="min-h-11 w-full rounded-xl border border-[#DFD5C6] bg-white px-3 text-base"
              />
            </label>
            <label className="block space-y-1 text-base">
              <span className="text-sm font-medium text-[#5C5248]">
                Max amount (RM)
              </span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                aria-label="Maximum amount"
                placeholder="Any"
                value={filter.maxAmount}
                onChange={(e) => patchFilter({ maxAmount: e.target.value })}
                className="min-h-11 w-full rounded-xl border border-[#DFD5C6] bg-white px-3 text-base"
              />
            </label>
            <label className="block space-y-1 text-base">
              <span className="text-sm font-medium text-[#5C5248]">Status</span>
              <select
                aria-label="Filter by status"
                value={filter.status}
                onChange={(e) =>
                  patchFilter({
                    status: e.target.value as LedgerHistoryFilter["status"],
                  })
                }
                className="min-h-11 w-full rounded-xl border border-[#DFD5C6] bg-white px-3 text-base"
              >
                <option value="">All statuses</option>
                <option value="posted">Posted</option>
                <option value="reversed">Reversed</option>
              </select>
            </label>
            <label className="block space-y-1 text-base">
              <span className="text-sm font-medium text-[#5C5248]">
                Receipt
              </span>
              <select
                aria-label="Filter by receipt"
                value={filter.receipt}
                onChange={(e) =>
                  patchFilter({
                    receipt: e.target.value as LedgerHistoryFilter["receipt"],
                  })
                }
                className="min-h-11 w-full rounded-xl border border-[#DFD5C6] bg-white px-3 text-base"
              >
                <option value="">All transactions</option>
                <option value="with">With receipt</option>
                <option value="without">Without receipt</option>
              </select>
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-base text-[#5C5248]">
          {hasOtherCycleTxns ? (
            <label className="flex min-h-11 items-center gap-2 text-base">
              <input
                className="h-5 w-5 accent-[#C84E2B]"
                type="checkbox"
                checked={
                  filter.includeOtherCycles ||
                  Boolean(filter.dateFrom || filter.dateTo)
                }
                disabled={Boolean(filter.dateFrom || filter.dateTo)}
                onChange={(e) =>
                  patchFilter({ includeOtherCycles: e.target.checked })
                }
              />
              Include other cycles
            </label>
          ) : (
            <span />
          )}
          <span className="text-sm font-medium tabular-nums text-[#6E6358]">
            Showing {rows.length}{" "}
            {rows.length === 1 ? "transaction" : "transactions"}
            {filter.includeOtherCycles || filter.dateFrom || filter.dateTo
              ? " · all dates"
              : " · current cycle"}
          </span>
        </div>
      </div>

      {!rows.length ? (
        <div className="rounded-xl border border-dashed border-[#EAE2D6] bg-[#FAF7F2] py-12 text-center text-[#6E6358]">
          <Receipt className="mx-auto mb-3 h-8 w-8" />
          <p className="text-base font-semibold">No transactions recorded</p>
          <p className="mt-1 text-base">
            Record an entry using the form, or change your filters.
          </p>
          {hasAnyFilter && (
            <button
              type="button"
              onClick={() => setFilter(DEFAULT_LEDGER_HISTORY_FILTER)}
              className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#DFD5C6] bg-white px-4 py-2 text-base font-semibold text-[#3B342E] hover:bg-[#F3EDE3]"
            >
              Reset filters
            </button>
          )}
        </div>
      ) : (
        <div
          data-horizontal-scroll
          className="max-w-full overflow-x-auto rounded-xl border border-[#EAE2D6]"
        >
          <table className="w-full divide-y divide-[#EFE8DC] text-left text-base">
            <thead className="hidden bg-[#F0E6D9] text-base font-bold text-[#44382D] md:table-header-group">
              <tr>
                {["Date", "Category", "Item", "Amount", "Receipt / actions"].map(
                  (t) => (
                    <th scope="col" className="px-4 py-3" key={t}>
                      {t}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFE8DC] bg-white">
              {rows.map((t) => {
                const names =
                  t.allocations
                    .map((a) => categoryById.get(a.categoryId)?.name ?? "Other")
                    .join(", ") || TRANSACTION_NAMES[t.kind];
                const primary = categoryById.get(
                  t.allocations[0]?.categoryId ?? "",
                );
                const { color, emoji } = categoryAppearance(
                  primary ?? { name: names },
                );
                return (
                  <tr
                    key={t.id}
                    style={{ backgroundColor: `${color}09` }}
                    className={`transition-colors hover:bg-[#FAF7F2]/70 ${t.status === "reversed" ? "opacity-60" : ""}`}
                  >
                    <td className="hidden whitespace-nowrap px-4 py-4 font-semibold tabular-nums text-[#6E6358] md:table-cell">
                      {t.date}
                    </td>
                    <td className="hidden px-4 py-4 md:table-cell">
                      <span
                        className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-base font-bold"
                        style={{
                          color,
                          backgroundColor: `${color}18`,
                          borderColor: `${color}40`,
                        }}
                      >
                        <span aria-hidden="true" className="text-xl">
                          {emoji}
                        </span>
                        {names}
                      </span>
                    </td>
                    <td className="px-3 py-4 md:px-4">
                      <div className="flex items-start gap-2 md:block">
                        <span
                          aria-hidden="true"
                          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-2xl md:hidden"
                          style={{ backgroundColor: `${color}20` }}
                        >
                          {emoji}
                        </span>
                        <div className="min-w-0">
                          <p className="break-words text-lg font-bold text-[#24201D]">
                            {t.description}
                          </p>
                          <p className="mt-1 text-base font-semibold tabular-nums text-[#6E6358] md:hidden">
                            {t.date}
                          </p>
                          <p
                            className="mt-1 text-base font-bold md:hidden"
                            style={{ color }}
                          >
                            {names}
                          </p>
                          <p className="mt-1 text-base text-[#6E6358]">
                            {TRANSACTION_NAMES[t.kind]}
                            {t.status !== "posted" ? ` · ${t.status}` : ""}
                          </p>
                          <p className="mt-1 break-words text-base font-semibold text-[#6E6358] md:hidden">
                            {[
                              ...new Set(
                                t.postings.map(
                                  (p) =>
                                    accountById.get(p.accountId)?.name ??
                                    "Account",
                                ),
                              ),
                            ].join(" → ")}
                          </p>
                          <p className="mt-1 hidden break-words text-base text-[#6E6358] md:block">
                            {t.postings
                              .map(
                                (p) =>
                                  `${accountById.get(p.accountId)?.name ?? "Account"}: ${moneyMinor(p.deltaMinor)}`,
                              )
                              .join(" · ")}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td
                      className={`whitespace-nowrap px-3 py-4 text-lg font-bold tabular-nums ${t.kind === "income" ? "text-[#356651]" : "text-[#24201D]"}`}
                    >
                      {t.kind === "income" ? "+" : ""}
                      {moneyMinor(t.amountMinor)}
                    </td>
                    <td className="px-3 py-4">
                      <div className="flex flex-wrap justify-end gap-2">
                        {t.receiptUrl && (
                          <button
                            type="button"
                            aria-label="Receipt"
                            onClick={() => onReceipt(t.receiptUrl!)}
                            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#F2C9BC] bg-[#FBECE7] px-3 text-base font-semibold text-[#A83E20]"
                          >
                            <FileText className="h-5 w-5" />
                            <span className="hidden lg:inline">View</span>
                          </button>
                        )}
                        {t.status !== "reversed" && (
                          <button
                            type="button"
                            aria-label="Edit"
                            onClick={() => onEdit(t.draft)}
                            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-blue-300 bg-blue-100 px-3 text-base font-bold text-blue-900 hover:bg-blue-200"
                          >
                            <Pencil className="h-4 w-4" />
                            <span className="hidden lg:inline">Edit</span>
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={
                            t.status === "reversed"
                              ? "Undo reversal"
                              : "Reverse"
                          }
                          onClick={() => onReverse(t.id, t.status === "reversed")}
                          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-rose-300 bg-rose-100 px-3 text-base font-bold text-rose-900 hover:bg-rose-200"
                        >
                          <RotateCcw className="h-4 w-4" />
                          <span className="hidden lg:inline">
                            {t.status === "reversed" ? "Restore" : "Reverse"}
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label="Permanently delete transaction"
                          title="Permanently delete transaction"
                          onClick={() => onDelete(t.id)}
                          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-rose-700 bg-rose-700 px-3 text-white hover:bg-rose-800"
                        >
                          <Trash2 className="h-5 w-5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
