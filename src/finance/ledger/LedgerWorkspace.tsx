import { LedgerCategorySettings } from "./LedgerCategorySettings";
import { LedgerStatementImport } from "./LedgerStatementImport";
import { LedgerHistory } from "./LedgerHistory";
import { AccountHistoryDialog } from "./AccountHistoryDialog";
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
} from "./model";
import { applyLedgerAction, type LedgerAction } from "./actions";
import {
  accountBalance,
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
  const [historyAccountId, setHistoryAccountId] = useState<string | null>(null);
  const [setup, setSetup] = useState<{
    entity: SetupEntity;
    id?: string;
  } | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [entryVersion,setEntryVersion] = useState(0);
  const [savedNotice,setSavedNotice] = useState("");
  const from = start ?? localDate().slice(0, 7) + "-01",
    to = end ?? localDate(),
    balanceDay = to > localDate() ? localDate() : to;
  const choices = entryLedger(ledger, data.financePlanning, data.financePortfolio);
  const cycleId = data.financePlanning?.cycles.find(c => c.start === from && c.end === to)?.id;
  const commitmentIds = (data.financePlanning?.rows ?? []).filter(r => r.kind === "commitment" && r.cycleId === cycleId).map(r => `plan:${r.id}`);
  const budgetSuggestions = Object.fromEntries((data.financePlanning?.rows ?? []).filter(r => r.kind === "budget" && r.cycleId === cycleId).flatMap(r => r.categories.flatMap(name => choices.categories.filter(c => c.kind === "expense" && !c.archived && c.name === name).map(c => [c.id, `plan:${r.id}`]))));
  function saveTransaction(draft: TransactionDraft) {
    const isEdit=ledger.transactions.some(t=>t.id===draft.id);
    saveBatch([
      ...entryDependencies(ledger, choices, draft),
      ledger.transactions.some(t => t.id === draft.id)
        ? { type: "edit_transaction", id: draft.id, draft }
        : { type: "create_transaction", draft },
    ]);
    setEdit(undefined);
    if(!isEdit)setEntryVersion(v=>v+1);
    setSavedNotice(isEdit?"Transaction updated. Your history and balances are updated.":draft.date>localDate()?`Transaction saved. Your balance will change on ${draft.date}.`:"Transaction saved. Your history and balances are updated.");
  }
  function act(action: LedgerAction) {
    const next = applyLedgerAction(ledger, action);
    withLedger(data,next); // Validate balance effects before React schedules the update.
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
    withLedger(data,next);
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
  function permanentlyDelete(id:string){
    const transaction=ledger.transactions.find(t=>t.id===id);if(!transaction)return;
    if(!window.confirm(`Permanently delete "${transaction.description}" (${moneyMinor(transaction.amountMinor)}) and its app correction history? Balances will be recalculated. This cannot be undone. Original receipt files and downloaded backups are not deleted.`))return;
    setSavedNotice("");
    try{act({type:"delete_transaction",id,confirmation:"DELETE_TRANSACTION"});setSavedNotice("Transaction permanently deleted. Balances are updated.");}
    catch(e){setError(e instanceof Error?e.message:"Could not delete transaction.");}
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
        <p className="text-base text-[#6E6358]">Accounts, categories and reconciliation.</p>
        <div className="flex flex-wrap gap-2">{["accounts","categories","reconcile","history"].map(value=><button type="button" key={value} className={`min-h-12 rounded-xl border px-4 py-2.5 text-base font-bold transition ${section===value?"border-[#D65432] bg-[#D65432] text-white shadow-sm":"border-[#DFD5C6] bg-white text-[#65594F] hover:bg-[#F3EDE3]"}`} onClick={()=>setSection(value)}>{value[0].toUpperCase()+value.slice(1)}</button>)}</div>
      </div>}
      {error && <Notice error>{error}</Notice>}
      {mode === "tracker" && <>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-bold">Record a transaction</h2>
          <LedgerStatementImport ledger={ledger} choices={choices} commitmentIds={commitmentIds} start={from} end={to} onSave={saveBatch} />
        </div>
        {savedNotice && <Notice>{savedNotice}</Notice>}
        {!choices.accounts.some(a=>["bank","cash","wallet","credit"].includes(a.kind)) && <Notice>Add your opening bank or cash balance in Finance Settings before recording transactions. <button type="button" className="underline font-semibold" onClick={onManageAccounts}>Set up an account</button></Notice>}
        <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.8fr)]">
          <LedgerTransactionDialog key={`${from}:${to}:${entryVersion}`} inline ledger={choices} start={from} end={to} commitmentIds={commitmentIds} budgetSuggestions={budgetSuggestions} receiptReady={receiptReady} financeResetId={data.financeReset?.id} onAddReceivable={account=>saveBatch([{type:"save_account",account}])} onSave={saveTransaction} onClose={()=>setEdit(undefined)} />
          <LedgerHistory ledger={ledger} start={from} end={to} onSync={onSync} onEdit={draft=>{setEdit(draft);setSavedNotice("");}} onReceipt={url=>setReceipt(receiptPreviewUrl(url))} onReverse={(id,restore)=>run({type:restore?"restore_transaction":"reverse_transaction",id})} onDelete={permanentlyDelete} />
        </div>
        {edit && <LedgerTransactionDialog key={edit.id} inline modal ledger={choices} initial={edit} commitmentIds={commitmentIds} budgetSuggestions={budgetSuggestions} receiptReady={receiptReady} financeResetId={data.financeReset?.id} onAddReceivable={account=>saveBatch([{type:"save_account",account}])} onSave={saveTransaction} onClose={()=>setEdit(undefined)}/>}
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
                <button
                  type="button"
                  onClick={() => setHistoryAccountId(a.id)}
                  className="text-left underline decoration-[#DFD5C6] underline-offset-4 transition-colors hover:text-[#C84E2B] hover:decoration-[#C84E2B]"
                >
                  {a.name}
                </button>{" "}
                ·{" "}
                {a.openingDate > balanceDay
                  ? "No reviewed balance for this date"
                  : moneyMinor(accountBalance(ledger, a, balanceDay))}
              </strong>
              <p className="text-base">
                {a.kind} · opening {moneyMinor(a.openingMinor)} on{" "}
                {a.openingDate} ({a.openingCutoff} of day)
                {a.closedOn ? ` · closed ${a.closedOn}` : ""}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={secondaryClass}
                  onClick={() => setHistoryAccountId(a.id)}
                >
                  View history
                </button>
                <button
                  type="button"
                  className={secondaryClass}
                  onClick={() => setSetup({ entity: "account", id: a.id })}
                >
                  Edit / close
                </button>
                <button
                  type="button"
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
      {section === "categories" && <LedgerCategorySettings categories={ledger.categories} onAdd={()=>setSetup({entity:"category"})} onEdit={id=>setSetup({entity:"category",id})} onDelete={id=>remove("category",id)}/>}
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
      {historyAccountId &&
        (() => {
          const acc = ledger.accounts.find((a) => a.id === historyAccountId);
          if (!acc) return null;
          const snapshots = acc.portfolioAccountId
            ? (data.financePortfolio?.snapshots ?? []).filter(
                (s) => s.accountId === acc.portfolioAccountId,
              )
            : [];
          return (
            <AccountHistoryDialog
              accountName={acc.name}
              accountKind={acc.kind}
              ledger={ledger}
              ledgerAccount={acc}
              snapshots={snapshots}
              onEdit={(draft) => {
                setEdit(draft);
                setSavedNotice("");
              }}
              onReceipt={(url) => setReceipt(receiptPreviewUrl(url))}
              onClose={() => setHistoryAccountId(null)}
            />
          );
        })()}
      {mode === "settings" && edit && (
        <LedgerTransactionDialog
          key={edit.id}
          inline
          modal
          ledger={choices}
          initial={edit}
          commitmentIds={commitmentIds}
          budgetSuggestions={budgetSuggestions}
          receiptReady={receiptReady}
          financeResetId={data.financeReset?.id}
          onAddReceivable={(account) =>
            saveBatch([{ type: "save_account", account }])
          }
          onSave={saveTransaction}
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
