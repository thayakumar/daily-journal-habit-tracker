import { LedgerStatementImport } from "./LedgerStatementImport";
import { LegacyFinanceHistory } from "./LegacyFinanceHistory";
import { Dialog } from "../../workspace/Dialog";
import { receiptPreviewUrl } from "../receipts";
import { withLedger } from "./workspace";
import { latestSnapshot, loanCurrentBalance } from "../portfolio-model";
import { uid } from "../../workspace/model";
import { useState } from "react";
import { type Workspace, localDate } from "../../workspace/model";
import {
  type Update,
  primaryClass,
  secondaryClass,
  inputClass,
} from "../../workspace/ui";
import {
  emptyLedger,
  type TransactionDraft,
  moneyMinor,
  parseMoneyMinor,
} from "./model";
import { applyLedgerAction, type LedgerAction } from "./actions";
import {
  accountBalance,
  ledgerSummary,
  budgetResult,
  occurrenceResult,
  checkpointResult,
} from "./calculations";
import {
  LedgerTransactionDialog,
  TRANSACTION_NAMES,
} from "./LedgerTransactionDialog";
import { LedgerSetupDialog, type SetupEntity } from "./LedgerSetupDialog";
import { Metric, Notice } from "./LedgerPrimitives";
export function LedgerWorkspace({
  data,
  update,
  receiptReady,
  start,
  end,
}: {
  data: Workspace;
  update: Update;
  receiptReady: boolean;
  start?: string;
  end?: string;
}) {
  const ledger = data.financeLedger ?? emptyLedger();
  const [section, setSection] = useState("transactions");
  const [edit, setEdit] = useState<TransactionDraft | null>();
  const [setup, setSetup] = useState<{
    entity: SetupEntity;
    id?: string;
  } | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const from = start ?? localDate().slice(0, 7) + "-01",
    to = end ?? localDate();
  const summary = ledgerSummary(ledger, from, to);
  function act(action: LedgerAction) {
    const next = applyLedgerAction(ledger, action);
    update((s) => {
      if (
        JSON.stringify(s.financeLedger ?? emptyLedger()) !==
        JSON.stringify(ledger)
      )
        throw Error(
          "Finance changed while editing. Reopen this form before saving.",
        );
      return withLedger(s, next);
    });
    setEdit(undefined);
    setSetup(null);
    setError("");
  }
  function saveBatch(actions: LedgerAction[]) {
    const next = actions.reduce((l, a) => applyLedgerAction(l, a), ledger);
    update((s) => {
      if (
        JSON.stringify(s.financeLedger ?? emptyLedger()) !==
        JSON.stringify(ledger)
      )
        throw Error(
          "Finance changed during import. Review the current data before retrying.",
        );
      return withLedger(s, next);
    });
  }
  function run(action: LedgerAction) {
    try {
      act(action);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    }
  }
  function reviewPlans() {
    try {
      let next = ledger;
      const cycle = data.financePlanning?.cycles.find(
        (c) => c.start === from && c.end === to,
      );
      if (!cycle)
        throw Error("Save this salary cycle in Monthly Budget first.");
      for (const row of data.financePlanning?.rows.filter(
        (r) => r.cycleId === cycle.id,
      ) ?? []) {
        const id = `plan:${row.id}`;
        if (row.kind === "budget" && !next.budgets.some((b) => b.id === id))
          next = applyLedgerAction(next, {
            type: "save_budget",
            budget: {
              id,
              name: row.name,
              start: from,
              end: to,
              limitMinor: parseMoneyMinor(row.amount),
              accountIds: [],
              categoryIds: [],
              kind: "daily",
              cycleId: cycle.id,
            },
          });
        if (
          ["income", "commitment"].includes(row.kind) &&
          row.amount > 0 &&
          !next.occurrences.some((o) => o.id === id)
        )
          next = applyLedgerAction(next, {
            type: "save_occurrence",
            occurrence: {
              id,
              name: row.name,
              kind: row.kind === "income" ? "income" : "expense",
              dueDate: from,
              expectedMinor: parseMoneyMinor(row.amount),
              cycleId: cycle.id,
              state: "scheduled",
              sourceId: row.id,
              note: "Reviewed monthly plan; due date defaults to cycle start. Edit the exact due date before matching payment.",
            },
          });
      }
      const projected = withLedger(data, next);
      update((s) => ({
        ...s,
        financeLedger: projected.financeLedger,
        financePortfolio: projected.financePortfolio,
      }));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not review plans.");
    }
  }
  const transactions = ledger.transactions
    .filter(
      (t) =>
        t.date >= from &&
        t.date <= to &&
        `${t.description} ${t.kind} ${t.allocations.map((a) => ledger.categories.find((c) => c.id === a.categoryId)?.name ?? "").join(" ")}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
    );
  const outside = ledger.transactions.filter(
    (t) => t.date < from || t.date > to,
  ).length;
  function remove(entity: SetupEntity, id: string) {
    if (
      window.confirm(
        "Delete this unused item? Used financial records are protected; archive or reverse them instead.",
      )
    )
      run({ type: `delete_${entity}`, id } as LedgerAction);
  }
  return (
    <div
      className="space-y-4"
      role="tabpanel"
      id="finance-transactions"
      aria-labelledby="tab-transactions"
    >
      <div className="rounded-2xl border border-[#E7DDD0] bg-white p-4 space-y-3">
        <h2 className="text-xl font-bold">Money transactions</h2>
        <p className="text-sm text-[#6E6358]">
          Actual income, spending and movements · {from} to {to}. Balance cards
          are as of {to}. Plans never reduce balances until paid.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric
            title="Actual income"
            value={summary.incomeMinor}
            help="Posted external income, including salary and hibah. Transfers and repayments are excluded."
          />
          <Metric
            title="Personal spending"
            value={summary.spendingMinor}
            help="Purchases and fees less refunds. Includes all paying accounts and unbudgeted purchases; excludes loan principal."
          />
          <Metric
            title="Income less spending"
            value={summary.surplusMinor}
            help="This period's income minus personal spending. This is not your bank balance."
          />
          <Metric
            title="Ledger net worth"
            value={
              ledger.accounts.some((a) => a.openingDate > to)
                ? null
                : summary.netWorthMinor
            }
            help={
              ledger.accounts.some((a) => a.openingDate > to)
                ? "Some accounts have no reviewed opening balance for this date. Historical net worth cannot be inferred."
                : `Reviewed ledger assets ${moneyMinor(summary.assetsMinor)} minus debt ${moneyMinor(summary.debtMinor)}. Legacy Portfolio snapshots are separate until reviewed.`
            }
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            "transactions",
            "accounts",
            "budgets",
            "plans",
            "reconcile",
            "categories",
            "history",
          ].map((s) => (
            <button
              key={s}
              type="button"
              className={section === s ? primaryClass : secondaryClass}
              onClick={() => setSection(s)}
            >
              {s[0].toUpperCase() + s.slice(1)}
            </button>
          ))}
        </div>
      </div>
      {(data.financeExpenses?.length ?? 0) > 0 && (
        <Notice>
          Existing expenses remain in Expense Tracker and are not deducted again
          from new opening balances. The new ledger totals include only reviewed
          ledger entries. Historical recording requires an explicit review note.
        </Notice>
      )}
      {error && <Notice error>{error}</Notice>}
      {section === "transactions" && (
        <div className="rounded-2xl border border-[#E7DDD0] bg-white p-4 space-y-3">
          <div className="flex flex-wrap gap-2">
            <button
              className={primaryClass}
              disabled={!ledger.accounts.length}
              onClick={() => setEdit(null)}
            >
              Record transaction
            </button>
            <button
              className={secondaryClass}
              onClick={() => setSetup({ entity: "account" })}
            >
              Add account
            </button>
          </div>
          {!ledger.accounts.length && (
            <Notice>
              Start with your bank, cash, wallet and debt opening balances. Add
              a separate receivable account to track money someone owes you.
            </Notice>
          )}
          <LedgerStatementImport
            ledger={ledger}
            start={from}
            end={to}
            onSave={saveBatch}
          />
          <input
            className={inputClass}
            aria-label="Search ledger transactions"
            placeholder="Search transactions…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {outside > 0 && (
            <details className="rounded-xl border border-[#E7DDD0] p-3">
              <summary className="cursor-pointer text-sm">
                Review {outside} entries outside this cycle
              </summary>
              {ledger.transactions
                .filter((t) => t.date < from || t.date > to)
                .map((t) => (
                  <div
                    className="mt-2 flex flex-wrap gap-2 items-center text-sm"
                    key={t.id}
                  >
                    <span className="mr-auto">
                      {t.date} · {t.description} · {moneyMinor(t.amountMinor)} ·{" "}
                      {t.status}
                    </span>
                    {t.status !== "reversed" && (
                      <button
                        className={secondaryClass}
                        onClick={() => setEdit(t.draft)}
                      >
                        Review / edit date
                      </button>
                    )}
                  </div>
                ))}
            </details>
          )}
          {transactions.length === 0 && (
            <p className="text-sm">No transactions in this period.</p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  {[
                    "Date",
                    "Description",
                    "Type",
                    "Amount",
                    "Status",
                    "Actions",
                  ].map((v) => (
                    <th className="p-2" key={v}>
                      {v}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {transactions.map((t) => (
                  <tr className="border-t border-[#E7DDD0]" key={t.id}>
                    <td className="p-2 whitespace-nowrap">{t.date}</td>
                    <td className="p-2">
                      {t.description}
                      <p className="text-xs text-[#6E6358]">
                        {t.postings
                          .map(
                            (p) =>
                              `${ledger.accounts.find((a) => a.id === p.accountId)?.name}: ${moneyMinor(p.deltaMinor)}`,
                          )
                          .join(" · ")}
                      </p>
                    </td>
                    <td className="p-2">
                      {TRANSACTION_NAMES[t.kind]}
                      <p className="text-xs text-[#6E6358]">
                        {t.allocations
                          .map(
                            (a) =>
                              `${ledger.categories.find((c) => c.id === a.categoryId)?.name ?? "Category"} ${moneyMinor(a.amountMinor)}`,
                          )
                          .join(" · ")}
                      </p>
                    </td>
                    <td className="p-2 whitespace-nowrap">
                      {moneyMinor(t.amountMinor)}
                    </td>
                    <td className="p-2">{t.status}</td>
                    <td className="p-2">
                      <div className="flex gap-2">
                        {t.receiptUrl && (
                          <button
                            className={secondaryClass}
                            onClick={() =>
                              setReceipt(receiptPreviewUrl(t.receiptUrl))
                            }
                          >
                            Receipt
                          </button>
                        )}
                        {t.status !== "reversed" && (
                          <button
                            className={secondaryClass}
                            onClick={() => setEdit(t.draft)}
                          >
                            Edit
                          </button>
                        )}
                        <button
                          className={secondaryClass}
                          onClick={() =>
                            run({
                              type:
                                t.status === "reversed"
                                  ? "restore_transaction"
                                  : "reverse_transaction",
                              id: t.id,
                            })
                          }
                        >
                          {t.status === "reversed"
                            ? "Undo reversal"
                            : "Reverse"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {section === "accounts" && (
        <div className="space-y-3">
          <button
            className={primaryClass}
            onClick={() => setSetup({ entity: "account" })}
          >
            Add account
          </button>
          <Notice>
            Assets and liabilities are separate. Credit-card purchases increase
            debt; paying principal does not count as spending again. Close a
            settled account to retain its history.
          </Notice>
          {(data.financePortfolio?.accounts ?? [])
            .filter(
              (a) =>
                !a.id.startsWith("ledger:credit:") &&
                !ledger.accounts.some((l) => l.portfolioAccountId === a.id),
            )
            .map((a) => {
              const snapshot = latestSnapshot(data.financePortfolio!, a.id);
              return (
                snapshot && (
                  <button
                    key={a.id}
                    className={secondaryClass}
                    onClick={() => {
                      if (
                        window.confirm(
                          `Use ${a.name}: ${moneyMinor(Math.round(snapshot.value * 100))} at end of ${snapshot.date} as its reviewed opening balance? Existing expenses will not be deducted again.`,
                        )
                      )
                        run({
                          type: "save_account",
                          account: {
                            id: uid(),
                            name: a.name,
                            kind: a.kind,
                            openingDate: snapshot.date,
                            openingMinor: Math.round(snapshot.value * 100),
                            openingCutoff: "end",
                            portfolioAccountId: a.id,
                          },
                        });
                    }}
                  >
                    Review opening: {a.name}
                  </button>
                )
              );
            })}
          {(data.financePortfolio?.loans ?? [])
            .filter((a) => !ledger.accounts.some((l) => l.loanId === a.id))
            .map((a) => {
              const current = loanCurrentBalance(data.financePortfolio!, a);
              return (
                <button
                  key={a.id}
                  className={secondaryClass}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Use ${a.name}: ${moneyMinor(Math.round(current.balance * 100))} owed at end of ${current.date} as its reviewed debt opening?`,
                      )
                    )
                      run({
                        type: "save_account",
                        account: {
                          id: uid(),
                          name: a.name,
                          kind: "loan",
                          openingDate: current.date,
                          openingMinor: Math.round(current.balance * 100),
                          openingCutoff: "end",
                          loanId: a.id,
                        },
                      });
                  }}
                >
                  Review loan opening: {a.name}
                </button>
              );
            })}
          {ledger.accounts.map((a) => (
            <div className="rounded-xl border bg-white p-4" key={a.id}>
              <strong>
                {a.name} ·{" "}
                {a.openingDate > to
                  ? "No reviewed balance for this date"
                  : moneyMinor(accountBalance(ledger, a, to))}
              </strong>
              <p className="text-sm">
                {a.kind} · opening {moneyMinor(a.openingMinor)} on{" "}
                {a.openingDate} ({a.openingCutoff} of day)
                {a.closedOn ? ` · closed ${a.closedOn}` : ""}
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  className={secondaryClass}
                  onClick={() => setSetup({ entity: "account", id: a.id })}
                >
                  Edit / close
                </button>
                <button
                  className={secondaryClass}
                  onClick={() => remove("account", a.id)}
                >
                  Delete unused
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {section === "budgets" && (
        <div className="space-y-3">
          <button
            className={primaryClass}
            onClick={() => setSetup({ entity: "budget" })}
          >
            Add budget
          </button>
          <Notice>
            Set up a daily envelope and a separate one-off purchase envelope.
            Unbudgeted spending remains in total spending.
          </Notice>
          {ledger.budgets.map((b) => {
            const result = budgetResult(ledger, b.id);
            return (
              <div className="rounded-xl border bg-white p-4" key={b.id}>
                <strong>
                  {b.name} {b.archived ? "(archived)" : ""}
                </strong>
                <p>
                  {b.start}–{b.end} · limit {moneyMinor(b.limitMinor)} · spent{" "}
                  {moneyMinor(result.spentMinor)} · remaining{" "}
                  {moneyMinor(result.remainingMinor)}
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    className={secondaryClass}
                    onClick={() => setSetup({ entity: "budget", id: b.id })}
                  >
                    Edit / archive
                  </button>
                  <button
                    className={secondaryClass}
                    onClick={() => remove("budget", b.id)}
                  >
                    Delete unused
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {section === "plans" && (
        <div className="space-y-3">
          <button className={secondaryClass} onClick={reviewPlans}>
            Review this cycle’s Monthly Budget plans
          </button>
          <button
            className={primaryClass}
            onClick={() => setSetup({ entity: "occurrence" })}
          >
            Add planned income / commitment
          </button>
          {ledger.occurrences.map((o) => {
            const result = occurrenceResult(ledger, o.id);
            return (
              <div className="rounded-xl border bg-white p-4" key={o.id}>
                <strong>
                  {o.name} · {o.dueDate}
                </strong>
                <p>
                  {o.kind} · {o.state} · expected {moneyMinor(o.expectedMinor)}{" "}
                  · recorded {moneyMinor(result.paidMinor)} · outstanding{" "}
                  {moneyMinor(result.outstandingMinor)}
                </p>
                <div className="flex flex-wrap gap-2 mt-2">
                  <button
                    className={secondaryClass}
                    onClick={() => setSetup({ entity: "occurrence", id: o.id })}
                  >
                    Edit / skip
                  </button>
                  <button
                    className={secondaryClass}
                    onClick={() => remove("occurrence", o.id)}
                  >
                    Delete unused
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {section === "reconcile" && (
        <div className="space-y-3">
          <button
            className={primaryClass}
            disabled={!ledger.accounts.length}
            onClick={() => setSetup({ entity: "checkpoint" })}
          >
            Record statement balance
          </button>
          <Notice>
            A statement observation never overwrites transactions. Record a
            missing event, correct an error, or add an explicitly explained
            adjustment. The difference stays visible until resolved.
          </Notice>
          {ledger.checkpoints.map((c) => {
            const r = checkpointResult(ledger, c.id);
            return (
              <div className="rounded-xl border bg-white p-4" key={c.id}>
                <strong>
                  {ledger.accounts.find((a) => a.id === c.accountId)?.name} ·{" "}
                  {c.date}
                </strong>
                <p>
                  Statement {moneyMinor(c.observedMinor)} · expected{" "}
                  {moneyMinor(r.expectedMinor)} · unexplained difference{" "}
                  {moneyMinor(r.differenceMinor)}
                </p>
                <p>{c.note}</p>
                <div className="flex gap-2 mt-2">
                  <button
                    className={secondaryClass}
                    onClick={() => setSetup({ entity: "checkpoint", id: c.id })}
                  >
                    Edit
                  </button>
                  <button
                    className={secondaryClass}
                    onClick={() => remove("checkpoint", c.id)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {section === "categories" && (
        <div className="space-y-3">
          <button
            className={primaryClass}
            onClick={() => setSetup({ entity: "category" })}
          >
            Add category
          </button>
          {ledger.categories.map((c) => (
            <div
              className="rounded-xl border bg-white p-3 flex flex-wrap items-center gap-2"
              key={c.id}
            >
              <span className="mr-auto">
                {c.name} · {c.kind} {c.archived ? "(archived)" : ""}
              </span>
              <button
                className={secondaryClass}
                onClick={() => setSetup({ entity: "category", id: c.id })}
              >
                Edit / archive
              </button>
              <button
                className={secondaryClass}
                onClick={() => remove("category", c.id)}
              >
                Delete unused
              </button>
            </div>
          ))}
        </div>
      )}
      {section === "history" && (
        <div className="rounded-xl bg-white border p-4 space-y-3">
          <LegacyFinanceHistory data={data} update={update} />
          <details>
            <summary>
              Review historical expenses without replaying opening balances
            </summary>
            <p className="text-sm">
              Choose the actual paying account and confirm whether it is already
              included in the opening balance. Nothing is imported
              automatically.
            </p>
            {(data.financeExpenses ?? [])
              .filter(
                (e) => !ledger.transactions.some((t) => t.legacyId === e.id),
              )
              .map((e) => (
                <button
                  className={secondaryClass}
                  key={e.id}
                  onClick={() =>
                    setEdit({
                      id: uid(),
                      requestId: uid(),
                      legacyId: e.id,
                      date: e.date,
                      description: e.item,
                      kind: "expense",
                      accountId: "",
                      amountMinor: Math.round(e.amount * 100),
                      categoryId:
                        ledger.categories.find(
                          (c) =>
                            c.kind === "expense" &&
                            c.name.toLowerCase() === e.category.toLowerCase(),
                        )?.id ?? "expense:11",
                      balanceMode: "already_in_opening",
                      receiptUrl: e.receiptUrl,
                      receiptName: e.receiptName,
                      reason: "",
                    })
                  }
                >
                  {e.date} · {e.item} · {moneyMinor(Math.round(e.amount * 100))}
                </button>
              ))}
          </details>
          {(data.financeIgnoredImports ?? []).length > 0 && (
            <details>
              <summary>
                Deleted imports · allow selected records to be imported again
              </summary>
              {data.financeIgnoredImports?.map((id) => (
                <div key={id} className="break-all text-xs">
                  {id}
                  <button
                    className={secondaryClass}
                    onClick={() =>
                      update((s) => ({
                        ...s,
                        financeIgnoredImports: (
                          s.financeIgnoredImports ?? []
                        ).filter((key) => key !== id),
                      }))
                    }
                  >
                    Allow re-import
                  </button>
                </div>
              ))}
            </details>
          )}
          <p>
            Corrections retain before and after values. Reversal removes the
            money effect while preserving the original transaction.
          </p>
          {[...ledger.history].reverse().map((h) => (
            <details className="border-t pt-2" key={h.id}>
              <summary>
                {h.at} · {h.action} · {h.entityId}
              </summary>
              <pre className="overflow-auto text-xs">
                {JSON.stringify({ before: h.before, after: h.after }, null, 2)}
              </pre>
            </details>
          ))}
        </div>
      )}
      {receipt && (
        <Dialog title="Receipt preview" wide onClose={() => setReceipt(null)}>
          <iframe
            title="Transaction receipt"
            src={receipt}
            className="h-[65vh] w-full rounded-xl border"
          />
        </Dialog>
      )}
      {edit !== undefined && (
        <LedgerTransactionDialog
          ledger={ledger}
          initial={edit ?? undefined}
          receiptReady={receiptReady}
          onSave={(draft) =>
            act(
              ledger.transactions.some((t) => t.id === draft.id)
                ? { type: "edit_transaction", id: draft.id, draft }
                : { type: "create_transaction", draft },
            )
          }
          onClose={() => setEdit(undefined)}
        />
      )}
      {setup && (
        <LedgerSetupDialog
          ledger={ledger}
          {...setup}
          onSave={act}
          onClose={() => setSetup(null)}
        />
      )}
    </div>
  );
}
