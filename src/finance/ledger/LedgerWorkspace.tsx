import { LedgerStatementImport } from "./LedgerStatementImport";
import { LedgerHistory } from "./LedgerHistory";
import { entryLedger, entryDependencies } from "./entry-plans";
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
  budgetResult,
  occurrenceResult,
  checkpointResult,
} from "./calculations";
import {
  LedgerTransactionDialog,
} from "./LedgerTransactionDialog";
import { LedgerSetupDialog, type SetupEntity } from "./LedgerSetupDialog";
import { Notice } from "./LedgerPrimitives";
export function LedgerWorkspace({
  data,
  update,
  receiptReady,
  start,
  end,
  mode = "tracker",
  onSync,
  onManageAccounts,
}: {
  data: Workspace;
  update: Update;
  receiptReady: boolean;
  start?: string;
  end?: string;
  mode?: "tracker" | "settings";
  onSync?: () => void;
  onManageAccounts?: () => void;
}) {
  const ledger = data.financeLedger ?? emptyLedger();
  const [section, setSection] = useState(mode === "settings" ? "accounts" : "transactions");
  const [edit, setEdit] = useState<TransactionDraft | null>();
  const [setup, setSetup] = useState<{
    entity: SetupEntity;
    id?: string;
  } | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [entryVersion,setEntryVersion] = useState(0);
  const [savedNotice,setSavedNotice] = useState("");
  const from = start ?? localDate().slice(0, 7) + "-01",
    to = end ?? localDate();
  const choices = entryLedger(ledger, data.financePlanning);
  const cycleId = data.financePlanning?.cycles.find(c => c.start === from && c.end === to)?.id;
  const commitmentIds = (data.financePlanning?.rows ?? []).filter(r => r.kind === "commitment" && r.cycleId === cycleId).map(r => `plan:${r.id}`);
  const budgetSuggestions = Object.fromEntries((data.financePlanning?.rows ?? []).filter(r => r.kind === "budget" && r.cycleId === cycleId).flatMap(r => r.categories.flatMap(name => choices.categories.filter(c => c.kind === "expense" && !c.archived && c.name === name).map(c => [c.id, `plan:${r.id}`]))));
  function saveTransaction(draft: TransactionDraft) {
    saveBatch([
      ...entryDependencies(ledger, choices, draft),
      ledger.transactions.some(t => t.id === draft.id)
        ? { type: "edit_transaction", id: draft.id, draft }
        : { type: "create_transaction", draft },
    ]);
    setEdit(undefined);
    setEntryVersion(v=>v+1);
    setSavedNotice("Transaction saved. Your history and balances are updated.");
  }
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
      className="space-y-4 [&_.text-base]:text-base [&_.text-base]:text-base"
      role="tabpanel"
      id={mode === "settings" ? "finance-settings" : "finance-transactions"}
      aria-labelledby={mode === "settings" ? "tab-settings" : "tab-transactions"}
    >
      {mode === "settings" && <div className="space-y-4">
        <h2 className="text-2xl font-semibold">Finance Settings</h2>
        <p className="text-base text-[#6E6358]">Manage accounts, categories, spending limits and reconciliation here. Record actual money movements in Transactions.</p>
        <div className="flex flex-wrap gap-2">{["accounts","categories","budgets","plans","reconcile","history"].map(value=><button type="button" key={value} className={section===value?primaryClass:secondaryClass} onClick={()=>setSection(value)}>{value==="budgets"?"Spending limits":value==="plans"?"Scheduled payments":value[0].toUpperCase()+value.slice(1)}</button>)}</div>
      </div>}
      {error && <Notice error>{error}</Notice>}
      {mode === "tracker" && <>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-semibold">Record a transaction</h2>
          <LedgerStatementImport ledger={ledger} choices={choices} commitmentIds={commitmentIds} start={from} end={to} onSave={saveBatch} />
        </div>
        {savedNotice && <Notice>{savedNotice}</Notice>}
        {!ledger.accounts.length && <Notice>Add your opening bank or cash balance in Finance Settings before recording transactions. <button type="button" className="underline font-semibold" onClick={onManageAccounts}>Set up an account</button></Notice>}
        <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.8fr)]">
          <LedgerTransactionDialog key={`${from}:${to}:${edit?.id??"new"}:${entryVersion}`} inline ledger={choices} initial={edit??undefined} start={from} end={to} commitmentIds={commitmentIds} budgetSuggestions={budgetSuggestions} receiptReady={receiptReady} financeResetId={data.financeReset?.id} onSave={saveTransaction} onClose={()=>setEdit(undefined)} />
          <LedgerHistory ledger={ledger} start={from} end={to} onSync={onSync} onEdit={draft=>{setEdit(draft);setSavedNotice("");document.getElementById("expense-form-root")?.scrollIntoView({behavior:"smooth",block:"start"});}} onReceipt={url=>setReceipt(receiptPreviewUrl(url))} onReverse={(id,restore)=>run({type:restore?"restore_transaction":"reverse_transaction",id})} />
        </div>
      </>}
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
              <p className="text-base">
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
            Spending limits are optional envelopes, such as groceries or a one-off purchase.
            Monthly Budget limits are available automatically in the transaction form. This section is for additional limits.
            Assign a payment to one limit to track its remaining amount. Outside-limit spending still counts in total spending; a limit never changes a bank balance.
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
          <Notice>Scheduled payments are expected income or bills, not actual transactions. Monthly Budget commitments appear in the transaction form under Commitments. A recorded payment reduces the outstanding amount; the plan itself never deducts money.</Notice>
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
          <p>
            Corrections retain before and after values. Reversal removes the
            money effect while preserving the original transaction.
          </p>
          {[...ledger.history].reverse().map((h) => (
            <details className="border-t pt-2" key={h.id}>
              <summary>
                {h.at} · {h.action} · {h.entityId}
              </summary>
              <pre className="overflow-auto text-base">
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
