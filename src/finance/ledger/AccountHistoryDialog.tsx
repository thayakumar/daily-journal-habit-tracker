import { useMemo, useState } from "react";
import { FileText, Pencil, Receipt, Search, X } from "lucide-react";
import { Dialog } from "../../workspace/Dialog";
import { money } from "../planning";
import type { PortfolioSnapshot } from "../portfolio-model";
import { categoryAppearance } from "./category-style";
import {
  buildAccountHistory,
  buildTransactionSearchText,
} from "./history-filter";
import {
  moneyMinor,
  type FinanceLedger,
  type LedgerAccount,
  type TransactionDraft,
} from "./model";
import { TRANSACTION_NAMES } from "./transaction-types";

export function AccountHistoryDialog({
  accountName,
  accountKind,
  ledger,
  ledgerAccount,
  snapshots = [],
  onClose,
  onEdit,
  onReceipt,
}: {
  accountName: string;
  accountKind?: string;
  ledger: FinanceLedger;
  ledgerAccount?: LedgerAccount;
  snapshots?: PortfolioSnapshot[];
  onClose: () => void;
  onEdit?: (draft: TransactionDraft) => void;
  onReceipt?: (url: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const history = useMemo(
    () => (ledgerAccount ? buildAccountHistory(ledger, ledgerAccount) : null),
    [ledger, ledgerAccount],
  );

  const categoryById = useMemo(
    () => new Map(ledger.categories.map((c) => [c.id, c])),
    [ledger.categories],
  );

  const filteredRows = useMemo(() => {
    if (!history) return [];
    const tokens = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return history.rows.filter(({ transaction: t }) => {
      if (kind && t.kind !== kind) return false;
      if (
        categoryId &&
        !t.allocations.some((a) => a.categoryId === categoryId)
      ) {
        return false;
      }
      if (dateFrom && t.date < dateFrom) return false;
      if (dateTo && t.date > dateTo) return false;
      if (tokens.length > 0) {
        const haystack = buildTransactionSearchText(ledger, t);
        if (!tokens.every((tok) => haystack.includes(tok))) return false;
      }
      return true;
    });
  }, [history, search, kind, categoryId, dateFrom, dateTo, ledger]);

  const sortedSnapshots = useMemo(
    () =>
      [...snapshots].sort(
        (a, b) =>
          b.date.localeCompare(a.date) ||
          b.updatedAt.localeCompare(a.updatedAt),
      ),
    [snapshots],
  );

  const hasFilters = Boolean(
    search.trim() || kind || categoryId || dateFrom || dateTo,
  );

  return (
    <Dialog wide title={`${accountName} · All-time history`} onClose={onClose}>
      <div className="space-y-4 text-base">
        <p className="text-base text-[#6E6358]">
          {accountKind ? (
            <span className="capitalize">{accountKind}</span>
          ) : (
            "Account"
          )}{" "}
          · Showing all historical transactions across every month and salary
          cycle
          {history?.earliestDate && history?.latestDate
            ? ` (${history.earliestDate} → ${history.latestDate})`
            : ""}
          .
        </p>

        {history && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-[#EFE8DC] bg-[#FAF7F2] p-3">
              <p className="text-sm font-medium text-[#6E6358]">
                Current balance
              </p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#24201D]">
                {moneyMinor(history.currentBalanceMinor)}
              </p>
            </div>
            <div className="rounded-xl border border-[#EFE8DC] bg-[#FAF7F2] p-3">
              <p className="text-sm font-medium text-[#6E6358]">
                Opening ({history.openingDate})
              </p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#24201D]">
                {moneyMinor(history.openingMinor)}
              </p>
            </div>
            <div className="rounded-xl border border-[#CFE0D7] bg-[#ECF4F0]/70 p-3">
              <p className="text-sm font-medium text-[#2F5B48]">Total in</p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#2F5B48]">
                +{moneyMinor(history.totalInMinor)}
              </p>
            </div>
            <div className="rounded-xl border border-[#F2C9BC] bg-[#FBECE7]/70 p-3">
              <p className="text-sm font-medium text-[#9A381D]">Total out</p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#9A381D]">
                -{moneyMinor(history.totalOutMinor)}
              </p>
            </div>
          </div>
        )}

        {history && history.rows.length > 0 && (
          <div className="space-y-2.5 rounded-xl border border-[#EFE8DC] bg-[#FAF7F2]/80 p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#6E6358]" />
                <input
                  type="search"
                  aria-label="Search account history"
                  placeholder="Search description, amount, category, counterparty, date…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-[#DFD5C6] bg-white py-1.5 pl-9 pr-8 text-base outline-none focus:border-[#C84E2B]"
                />
                {search && (
                  <button
                    type="button"
                    aria-label="Clear account search"
                    onClick={() => setSearch("")}
                    className="absolute right-2 top-2.5 flex h-6 w-6 items-center justify-center rounded-md text-[#6E6358] hover:bg-[#EFE8DC]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              {hasFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setKind("");
                    setCategoryId("");
                    setDateFrom("");
                    setDateTo("");
                  }}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#DFD5C6] bg-white px-3 text-sm font-semibold text-[#5C5248] hover:bg-[#F3EDE3]"
                >
                  <X className="h-4 w-4" />
                  Clear
                </button>
              )}
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <select
                aria-label="Account history type"
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                className="min-h-11 rounded-xl border border-[#DFD5C6] bg-white px-3 text-base"
              >
                <option value="">All types</option>
                {Object.entries(TRANSACTION_NAMES).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Account history category"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="min-h-11 rounded-xl border border-[#DFD5C6] bg-white px-3 text-base"
              >
                <option value="">All categories</option>
                {ledger.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input
                type="date"
                aria-label="Account history from date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="min-h-11 rounded-xl border border-[#DFD5C6] bg-white px-3 text-base"
              />
              <input
                type="date"
                aria-label="Account history to date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="min-h-11 rounded-xl border border-[#DFD5C6] bg-white px-3 text-base"
              />
            </div>
            <p className="text-sm font-medium tabular-nums text-[#6E6358]">
              Showing {filteredRows.length} of {history.rows.length}{" "}
              {history.rows.length === 1 ? "transaction" : "transactions"}
              {history.reversedCount > 0
                ? ` · ${history.reversedCount} reversed`
                : ""}
            </p>
          </div>
        )}

        {!history || !history.rows.length ? (
          <div className="rounded-xl border border-dashed border-[#EAE2D6] bg-[#FAF7F2] px-4 py-10 text-center text-[#6E6358]">
            <Receipt className="mx-auto mb-2.5 h-8 w-8" />
            <p className="text-base font-semibold text-[#24201D]">
              No ledger transactions for {accountName} yet
            </p>
            <p className="mt-1 text-base">
              Transactions recorded in Finance → Transactions using this account
              will appear here across all months.
            </p>
          </div>
        ) : !filteredRows.length ? (
          <div className="rounded-xl border border-dashed border-[#EAE2D6] bg-[#FAF7F2] px-4 py-8 text-center text-[#6E6358]">
            <p className="text-base font-semibold">
              No transactions match your filters
            </p>
          </div>
        ) : (
          <div
            data-horizontal-scroll
            className="max-w-full overflow-x-auto rounded-xl border border-[#EAE2D6]"
          >
            <table className="w-full divide-y divide-[#EFE8DC] text-left text-base">
              <thead className="hidden bg-[#F0E6D9] text-sm font-bold text-[#44382D] md:table-header-group">
                <tr>
                  <th scope="col" className="px-4 py-3">
                    Date
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Details
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Change
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Balance
                  </th>
                  {(onEdit || onReceipt) && (
                    <th scope="col" className="px-4 py-3 text-right">
                      Actions
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8DC] bg-white">
                {filteredRows.map(
                  ({
                    transaction: t,
                    deltaMinor,
                    runningBalanceMinor,
                    categoryNames,
                    counterpartyNames,
                  }) => {
                    const primary = categoryById.get(
                      t.allocations[0]?.categoryId ?? "",
                    );
                    const { color, emoji } = categoryAppearance(
                      primary ?? { name: categoryNames },
                    );
                    return (
                      <tr
                        key={t.id}
                        className={t.status === "reversed" ? "opacity-60" : ""}
                      >
                        <td className="hidden whitespace-nowrap px-4 py-3 font-semibold tabular-nums text-[#6E6358] md:table-cell">
                          {t.date}
                        </td>
                        <td className="px-3 py-3 md:px-4">
                          <div className="min-w-0">
                            <p className="break-words text-base font-bold text-[#24201D]">
                              {t.description}
                            </p>
                            <p className="mt-0.5 text-sm font-medium tabular-nums text-[#6E6358] md:hidden">
                              {t.date}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-2">
                              <span
                                className="inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-sm font-semibold"
                                style={{
                                  color,
                                  backgroundColor: `${color}15`,
                                  borderColor: `${color}35`,
                                }}
                              >
                                <span aria-hidden="true">{emoji}</span>
                                {categoryNames}
                              </span>
                              <span className="text-sm text-[#6E6358]">
                                {TRANSACTION_NAMES[t.kind]}
                                {counterpartyNames
                                  ? ` · ${counterpartyNames}`
                                  : ""}
                                {t.status !== "posted" ? ` · ${t.status}` : ""}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td
                          className={`whitespace-nowrap px-3 py-3 text-right text-base font-bold tabular-nums md:px-4 ${
                            deltaMinor > 0
                              ? "text-[#2F5B48]"
                              : deltaMinor < 0
                                ? "text-[#9A381D]"
                                : "text-[#24201D]"
                          }`}
                        >
                          {deltaMinor > 0 ? "+" : ""}
                          {moneyMinor(deltaMinor)}
                          {runningBalanceMinor !== null && (
                            <p className="mt-0.5 text-xs font-medium text-[#6E6358] md:hidden">
                              Bal {moneyMinor(runningBalanceMinor)}
                            </p>
                          )}
                        </td>
                        <td className="hidden whitespace-nowrap px-4 py-3 text-right text-base font-semibold tabular-nums text-[#24201D] md:table-cell">
                          {runningBalanceMinor !== null
                            ? moneyMinor(runningBalanceMinor)
                            : "—"}
                        </td>
                        {(onEdit || onReceipt) && (
                          <td className="px-3 py-3 text-right md:px-4">
                            <div className="flex justify-end gap-1.5">
                              {onReceipt && t.receiptUrl && (
                                <button
                                  type="button"
                                  aria-label="Receipt"
                                  onClick={() => onReceipt(t.receiptUrl!)}
                                  className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-[#F2C9BC] bg-[#FBECE7] px-2.5 text-sm font-semibold text-[#A83E20]"
                                >
                                  <FileText className="h-4 w-4" />
                                </button>
                              )}
                              {onEdit && t.status !== "reversed" && (
                                <button
                                  type="button"
                                  aria-label="Edit transaction"
                                  onClick={() => {
                                    onClose();
                                    onEdit(t.draft);
                                  }}
                                  className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-blue-300 bg-blue-100 px-2.5 text-sm font-semibold text-blue-900 hover:bg-blue-200"
                                >
                                  <Pencil className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  },
                )}
              </tbody>
            </table>
          </div>
        )}

        {sortedSnapshots.length > 0 && (
          <details className="rounded-xl border border-[#EFE8DC] bg-[#FAF7F2] p-3.5">
            <summary className="cursor-pointer text-base font-semibold text-[#24201D]">
              Recorded balance snapshots ({sortedSnapshots.length})
            </summary>
            <div className="mt-3 divide-y divide-[#EFE8DC] rounded-xl border border-[#EFE8DC] bg-white">
              {sortedSnapshots.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-base"
                >
                  <span className="tabular-nums text-[#5C5248]">
                    {s.date} · <span className="capitalize">{s.phase}</span>
                  </span>
                  <span className="font-semibold tabular-nums text-[#24201D]">
                    {money(s.value)}
                  </span>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </Dialog>
  );
}
