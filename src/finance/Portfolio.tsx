import { availableGoalFunds } from "./goal-allocation";
import { withLedger } from "./ledger/workspace";
import { applyLedgerAction } from "./ledger/actions";
import { emptyLedger, parseMoneyMinor, type LedgerAccount } from "./ledger/model";
import { ledgerSummary } from "./ledger/calculations";
import { financeRevision } from "./legacy-history";
import { synchronizePortfolioPlan } from "./sync-portfolio-plan";
import { useMemo, useState, type ReactNode } from "react";
import { Pencil, Plus } from "lucide-react";
import { Delete, primaryClass, type Update } from "../workspace/ui";
import { localDate, uid, type Workspace } from "../workspace/model";
import { emptyPlanning, summarizeCycle, type FinanceCycle } from "./planning";
import {
  cycleReconciliation,
  emptyPortfolio,
  investmentPerformance,
  isFinancePortfolio,
  latestSnapshot,
  portfolioCycleError,
  portfolioTotals,
  roundMoney,
  type FinancePortfolio,
  type Phase,
} from "./portfolio-model";
import {
  defaultPortfolioDraft,
  ENTITY_NAMES,
  NUM_KEYS,
  type PortfolioDraft,
  type PortfolioEntity,
} from "./portfolio/fields";
import { PortfolioOverviewTab } from "./portfolio/PortfolioOverviewTab";
import { PortfolioAccountsTab } from "./portfolio/PortfolioAccountsTab";
import { PortfolioLoansTab } from "./portfolio/PortfolioLoansTab";
import {
  PortfolioGoalsTab,
  PortfolioSubscriptionsTab,
} from "./portfolio/PortfolioSubsGoalsTab";
import { PortfolioSimulatorTab } from "./portfolio/PortfolioSimulatorTab";
import { PortfolioEditorDialog } from "./portfolio/PortfolioEditorDialog";
import { AccountHistoryDialog } from "./ledger/AccountHistoryDialog";
import { findLedgerAccountForPortfolio } from "./ledger/history-filter";
import { Dialog } from "../workspace/Dialog";
import { receiptPreviewUrl } from "./receipts";

export function Portfolio({
  data,
  update,
  cycle,
  storageReady,
  initialSection = "overview",
  cycleDisclosure,
}: {
  data: Workspace;
  update: Update;
  cycle: FinanceCycle | undefined;
  storageReady: boolean;
  initialSection?: string;
  cycleDisclosure?: ReactNode;
}) {
  const p = useMemo(
    () => data.financePortfolio ?? emptyPortfolio(),
    [data.financePortfolio],
  );
  const plan = useMemo(
    () => data.financePlanning ?? emptyPlanning(),
    [data.financePlanning],
  );
  const expenses = useMemo(
    () => data.financeExpenses ?? [],
    [data.financeExpenses],
  );
  const today = localDate();

  const [tab, setTab] = useState(initialSection);
  const [editor, setEditor] = useState<{
    entity: PortfolioEntity;
    draft: PortfolioDraft;
  } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [importPhase, setImportPhase] = useState<Phase>("current");
  const [historyAccount, setHistoryAccount] = useState<{
    id: string;
    name: string;
    kind: string;
  } | null>(null);
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const ledger = useMemo(
    () => data.financeLedger ?? emptyLedger(),
    [data.financeLedger],
  );

  const totals = useMemo(() => portfolioTotals(p), [p]);
  const summary = useMemo(() => {
    if (!cycle) return null;
    const result = summarizeCycle(plan, expenses, cycle);
    if (!data.financeLedger) return result;
    const actual = ledgerSummary(data.financeLedger, cycle.start, cycle.end);
    return {
      ...result,
      income: actual.incomeMinor / 100,
      spent: actual.spendingMinor / 100,
      surplus: actual.surplusMinor / 100,
    };
  }, [plan, expenses, cycle, data.financeLedger]);
  const recon = useMemo(
    () =>
      cycle && summary
        ? cycleReconciliation(p, cycle, summary.surplus, !!data.financeLedger)
        : null,
    [p, cycle, summary, data.financeLedger],
  );
  const sortedSnapshots = useMemo(
    () => [...p.snapshots].sort((a, b) => b.date.localeCompare(a.date)),
    [p.snapshots],
  );
  const perfRows = useMemo(
    () => (cycle ? investmentPerformance(p, cycle) : []),
    [p, cycle],
  );

  function open(
    entity: PortfolioEntity,
    existing?: object,
    seed: PortfolioDraft = {},
  ) {
    setError("");
    const draft: PortfolioDraft = {
      ...defaultPortfolioDraft(entity, p, today),
      ...existing,
      ...seed,
      ...(entity === "accounts" ? {setupBalance: !existing || !data.financeLedger?.accounts.some(a=>a.portfolioAccountId === (existing as {id?:string}|undefined)?.id),initialBalance:"",balanceDate:today} : {}),
    };
    if(entity === "allocations" && !existing) draft.amount=availableGoalFunds(p,String(draft.accountId??""),String(draft.id));
    setEditor({entity,draft});
  }

  function changeDraft(key: string, value: string | boolean) {
    if (!editor) return;
    const d = { ...editor.draft, [key]: value };
    if(editor.entity === "allocations" && key === "accountId") d.amount=availableGoalFunds(p,String(value),String(d.id));
    if (editor.entity === "accounts" && key === "kind")
      d.liquid = ["bank", "cash", "wallet"].includes(String(value));
    if (key === "phase") {
      d.cycleId = value === "current" ? "" : (cycle?.id ?? "");
    }
    if (key === "phase" && cycle) {
      d.date =
        value === "opening"
          ? cycle.start
          : value === "closing"
            ? cycle.end
            : today;
    }
    setEditor({ ...editor, draft: d });
    setError("");
  }

  function commit(next: FinancePortfolio, account?: LedgerAccount) {
    if (!isFinancePortfolio(next))
      throw new Error(
        "Check required fields, unique records, account references, dates and amounts. Only masked bank references and safe password-manager links are accepted.",
      );
    const message = portfolioCycleError(
      next,
      cycle && !plan.cycles.some((c) => c.id === cycle.id)
        ? [...plan.cycles, cycle]
        : plan.cycles,
      today,
    );
    if (message) throw new Error(message);
    const linked = account ? withLedger({...data,financePortfolio:next}, applyLedgerAction(data.financeLedger ?? emptyLedger(), {type:"save_account",account}, today)) : undefined;
    if(linked)next=linked.financePortfolio!;
    const revision = financeRevision("portfolio", "portfolio", p, next);
    update((s) => {
      const basePlan = s.financePlanning ?? emptyPlanning();
      const synced = synchronizePortfolioPlan(
        basePlan,
        s.financePortfolio ?? emptyPortfolio(),
        next,
        today,
        linked?.financeLedger ?? s.financeLedger,
      );
      const result = {
        ...s,
        financePortfolio: next,
        financeLegacyHistory: [...(s.financeLegacyHistory ?? []), revision],
        financePlanning: synced,
      };
      return linked ? {...result,financeLedger:linked.financeLedger} : result;
    });
  }

  function save() {
    if (!editor) return;
    const { entity } = editor;
    const d = { ...editor.draft };
    if (
      (editor.entity === "snapshots" || editor.entity === "debtSnapshots") &&
      String(d.id ?? "").startsWith("ledger:")
    ) {
      setError(
        "This balance is derived from Transactions. Correct its underlying transaction or add a reviewed ledger adjustment.",
      );
      return;
    }
    const originalId = String(d.id ?? "");
    if (originalId.startsWith("ledger:credit:")) {
      setError(
        "This is the credit balance owed by your card provider, calculated from card transactions. Correct the card transaction instead.",
      );
      return;
    }
    if (entity === "loans") {
      const original = p.loans.find((l) => l.id === originalId);
      if (
        original &&
        p.debtSnapshots.some((s) => s.loanId === originalId) &&
        (Number(d.balance) !== original.balance || d.asOf !== original.asOf)
      ) {
        setError(
          "This loan already has dated balance history. Record a loan balance or use Transactions to record repayment; changing the opening baseline would not change its latest recorded debt.",
        );
        return;
      }
    }

    if (
      entity === "snapshots" &&
      data.financeLedger?.accounts.some(
        (a) => a.portfolioAccountId === d.accountId,
      )
    ) {
      setError(
        "This account balance comes from Transactions. Record a statement checkpoint or reviewed adjustment there.",
      );
      return;
    }
    if (
      entity === "debtSnapshots" &&
      data.financeLedger?.accounts.some((a) => a.loanId === d.loanId)
    ) {
      setError(
        "This debt balance comes from Transactions. Record repayments or a reviewed adjustment there.",
      );
      return;
    }
    for (const key of NUM_KEYS) if (key in d) d[key] = Number(d[key]);
    if (
      (entity === "snapshots" || entity === "debtSnapshots") &&
      d.phase === "current"
    )
      d.cycleId = "";
    if (entity === "flows") {
      d.cycleId = "";
      if (d.kind === "contribution") d.fromId = "";
      if (d.kind === "withdrawal" || d.kind === "fee") d.toId = "";
      if (d.kind === "transfer") d.budgetIncluded = false;
    }
    if (entity === "snapshots") {
      const a = p.accounts.find((a) => a.id === d.accountId);
      if (
        a?.kind === "gold" &&
        String(editor.draft.units ?? "").trim() !== "" &&
        Number(d.units) >= 0 &&
        Number(d.price) >= 0
      )
        d.value = roundMoney(Number(d.units) * Number(d.price));
      d.updatedAt = new Date().toISOString();
      const old = p.snapshots.find(
        (s) =>
          s.accountId === d.accountId &&
          s.cycleId === d.cycleId &&
          s.phase === d.phase &&
          (d.phase !== "current" || s.date === d.date),
      );
      if (old && originalId && old.id !== originalId) {
        setError(
          "This destination already has a record. Edit that record directly instead of replacing two records.",
        );
        return;
      }
      if (
        old &&
        !originalId &&
        !confirm(
          "This slot already has a record. Replace its value? Export a backup first to retain the previous value.",
        )
      )
        return;
      if (old) d.id = old.id;
    }
    if (entity === "debtSnapshots") {
      d.updatedAt = new Date().toISOString();
      const old = p.debtSnapshots.find(
        (s) =>
          s.loanId === d.loanId &&
          s.cycleId === d.cycleId &&
          s.phase === d.phase &&
          (d.phase !== "current" || s.date === d.date),
      );
      if (old && originalId && old.id !== originalId) {
        setError(
          "This destination already has a record. Edit that record directly instead of replacing two records.",
        );
        return;
      }
      if (
        old &&
        !originalId &&
        !confirm(
          "This slot already has a record. Replace its value? Export a backup first to retain the previous value.",
        )
      )
        return;
      if (old) d.id = old.id;
    }
    if (entity === "allocations") {
      const old = p.allocations.find(
        (a) => a.goalId === d.goalId && a.accountId === d.accountId,
      );
      if (old && originalId && old.id !== originalId) {
        setError(
          "This destination already has a record. Edit that record directly instead of replacing two records.",
        );
        return;
      }
      if (
        old &&
        !originalId &&
        !confirm(
          "This slot already has a record. Replace its value? Export a backup first to retain the previous value.",
        )
      )
        return;
      if (old) d.id = old.id;
      const available = latestSnapshot(p, String(d.accountId))?.value ?? 0;
      const assigned = p.allocations
        .filter(
          (a) =>
            a.accountId === d.accountId && a.id !== d.id && a.id !== originalId,
        )
        .reduce((sum, a) => sum + a.amount, 0);
      if (Number(d.amount) + assigned > available + 0.001) {
        setError(
          "Allocations exceed this account’s latest value. Record a balance or reduce another allocation.",
        );
        return;
      }
    }
    let account: LedgerAccount | undefined;
    if(entity === "accounts" && d.setupBalance && ["bank","cash","wallet"].includes(String(d.kind))) {
      if(String(d.initialBalance??"").trim()==="") {setError("Enter the current account balance.");return;}
      d.trackingFrom=String(d.balanceDate);
      try {account={id:`portfolio-cash:${d.id}`,portfolioAccountId:String(d.id),name:String(d.name),kind:d.kind as LedgerAccount["kind"],openingMinor:parseMoneyMinor(String(d.initialBalance)),openingDate:String(d.balanceDate),openingCutoff:"start"};}
      catch(e){setError(e instanceof Error ? e.message : "Check the current balance.");return;}
    }
    delete d.setupBalance;delete d.initialBalance;delete d.balanceDate;
    const next = {
      ...p,
      [entity]: [
        ...p[entity].filter((r) => r.id !== d.id && r.id !== originalId),
        d,
      ],
    } as FinancePortfolio;
    try {
      commit(next, account);
      setEditor(null);
      setNotice(`Saved ${ENTITY_NAMES[entity]}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    }
  }

  function remove(entity: PortfolioEntity, id: string) {
    if (
      id.startsWith("ledger:") ||
      data.financeLedger?.accounts.some(
        (a) =>
          (entity === "accounts" && a.portfolioAccountId === id) ||
          (entity === "loans" && a.loanId === id),
      )
    ) {
      setNotice(
        "This record is linked to Transactions. Correct or close the ledger account instead of deleting its financial history.",
      );
      return;
    }
    if (!confirm(`Delete this ${ENTITY_NAMES[entity]}?`)) return;
    const next = {
      ...p,
      [entity]: p[entity].filter((r) => r.id !== id),
    } as FinancePortfolio;
    if (
      entity === "accounts" &&
      (p.snapshots.some((s) => s.accountId === id) ||
        p.flows.some((f) => f.fromId === id || f.toId === id) ||
        p.allocations.some((a) => a.accountId === id) ||
        p.subscriptions.some((s) => s.accountId === id))
    ) {
      setNotice(
        "This account has balances, movements or links. Remove those records first.",
      );
      return;
    }
    if (entity === "loans" && p.debtSnapshots.some((s) => s.loanId === id)) {
      setNotice("Remove this loan’s balance snapshots first.");
      return;
    }
    if (entity === "goals")
      next.allocations = p.allocations.filter((a) => a.goalId !== id);
    try {
      commit(next);
      setNotice("Record removed.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not remove record.");
    }
  }

  function carry() {
    if (!cycle) return;
    const next = { ...p, snapshots: [...p.snapshots] };
    for (const a of p.accounts) {
      if (latestSnapshot(p, a.id, cycle.id, "opening")) continue;
      const prior = p.snapshots
        .filter(
          (s) =>
            s.accountId === a.id &&
            s.phase === "closing" &&
            s.date < cycle.start,
        )
        .sort((a, b) => b.date.localeCompare(a.date))[0];
      if (prior)
        next.snapshots.push({
          ...prior,
          id: uid(),
          cycleId: cycle.id,
          phase: "opening",
          date: cycle.start,
          updatedAt: new Date().toISOString(),
        });
    }
    try {
      commit(next);
      setNotice(
        "Available previous closing balances copied to opening. Existing openings were kept.",
      );
    } catch (e) {
      setNotice(String(e));
    }
  }

  function importBalances() {
    if (!cycle) return;
    const candidates = plan.rows.filter(
      (r) =>
        r.cycleId === cycle.id &&
        r.kind === "balance" &&
        !r.id.startsWith("portfolio:"),
    );
    if (new Set(candidates.map((r) => r.name)).size !== candidates.length) {
      setNotice("Rename duplicate monthly account labels before linking them.");
      return;
    }
    if (
      candidates.some((r) =>
        p.accounts.some((a) => a.name === r.name && a.planName !== r.name),
      )
    ) {
      setNotice(
        "An account with this name already exists. Edit it and link its monthly balance before importing.",
      );
      return;
    }
    const next = {
      ...p,
      accounts: [...p.accounts],
      snapshots: [...p.snapshots],
    };
    const date =
      importPhase === "opening"
        ? cycle.start
        : importPhase === "closing"
          ? cycle.end
          : today < cycle.start
            ? cycle.start
            : today > cycle.end
              ? cycle.end
              : today;
    for (const r of candidates) {
      let a = next.accounts.find((x) => x.planName === r.name);
      if (!a) {
        a = {
          id: uid(),
          name: r.name,
          kind: r.liquid ? "bank" : "other",
          liquid: r.liquid,
          maskedRef: "",
          vaultUrl: "",
          costBasis: 0,
          planName: r.name,
          trackingFrom: cycle.start,
        };
        next.accounts.push(a);
      }
      if (
        !next.snapshots.some(
          (s) =>
            s.accountId === a!.id &&
            s.cycleId === cycle.id &&
            s.phase === importPhase,
        )
      )
        next.snapshots.push({
          id: uid(),
          accountId: a.id,
          cycleId: cycle.id,
          phase: importPhase,
          date,
          value: r.amount,
          units: 0,
          price: 0,
          updatedAt: new Date().toISOString(),
        });
    }
    try {
      commit(next);
      setNotice(
        "Monthly balance rows linked. Future portfolio updates refresh their monthly rows.",
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Import failed.");
    }
  }

  const renderAction = (
    entity: PortfolioEntity,
    row: { id: string; name?: string },
  ) => (
    <div className="flex shrink-0 justify-end">
      <button
        type="button"
        aria-label={`Edit ${row.name ?? ENTITY_NAMES[entity]}`}
        className="flex h-11 w-11 items-center justify-center text-[#8C8073] hover:text-[#C04C2B]"
        onClick={() => open(entity, row)}
      >
        <Pencil className="h-4 w-4" />
      </button>
      <Delete
        label={`Delete ${row.name ?? ENTITY_NAMES[entity]}`}
        onClick={() => remove(entity, row.id)}
      />
    </div>
  );

  const renderAdd = (entity: PortfolioEntity) => (
    <button type="button" className={primaryClass} onClick={() => open(entity)}>
      <Plus className="h-4 w-4" />
      Add {ENTITY_NAMES[entity]}
    </button>
  );

  return (
    <div className="min-w-0 space-y-4 break-words [contain:paint]">
      <div
        data-horizontal-scroll
        className="-mx-3.5 overflow-x-auto px-3.5 pb-1 sm:mx-0 sm:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <div
          role="tablist"
          aria-label="Portfolio sections"
          className="inline-flex min-w-full items-center gap-1.5 sm:min-w-0"
        >
          {[
            "overview",
            "accounts",
            "loans",
            "subscriptions",
            "goals",
            "simulator",
          ].map((id) => (
            <button
              type="button"
              role="tab"
              aria-selected={tab === id}
              key={id}
              onClick={() => {
                setTab(id);
                setNotice("");
              }}
              className={`min-h-9 shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-base font-semibold capitalize transition-colors duration-150 sm:text-base ${
                tab === id
                  ? "bg-[#24201D] text-white shadow-xs"
                  : "border border-[#E7DDD0] bg-white text-[#5C5248] hover:border-[#CFC1AE] hover:text-[#24201D]"
              }`}
            >
              {id}
            </button>
          ))}
        </div>
      </div>
      {!storageReady && (
        <p
          role="status"
          className="rounded-xl border border-amber-200/80 bg-amber-50 px-3.5 py-2 text-base text-amber-900"
        >
          Portfolio changes save on this device. Update the planner connection
          to sync the new tables.
        </p>
      )}
      <p className="text-base text-[#6E6358]">
        For records on the same date, the most recently edited value takes
        precedence. Accounts linked to Transactions use their ledger balance;
        correct those through Transactions.
      </p>
      {notice && (
        <p
          role="status"
          className="rounded-xl border border-[#EAE2D6] bg-white px-3.5 py-2.5 text-base font-medium text-[#5C5248]"
        >
          {notice}
        </p>
      )}
      {tab === "overview" && (
        <PortfolioOverviewTab
          p={p}
          cycle={cycle}
          totals={totals}
          summary={summary}
          recon={recon}
          onInspectAccount={setHistoryAccount}
        />
      )}
      {tab === "accounts" && (
        <PortfolioAccountsTab
          p={p}
          cycle={cycle}
          sortedSnapshots={sortedSnapshots}
          perfRows={perfRows}
          importPhase={importPhase}
          onImportPhaseChange={setImportPhase}
          onCarry={carry}
          onImportBalances={importBalances}
          onOpen={open}
          onInspectAccount={setHistoryAccount}
          renderAction={renderAction}
          renderAdd={renderAdd}
        />
      )}
      {tab === "loans" && (
        <PortfolioLoansTab
          p={p}
          cycle={cycle}
          today={today}
          update={update}
          onNotice={setNotice}
          onOpen={open}
          renderAction={renderAction}
          renderAdd={renderAdd}
        />
      )}
      {tab === "subscriptions" && (
        <PortfolioSubscriptionsTab
          p={p}
          cycle={cycle}
          today={today}
          update={update}
          onNotice={setNotice}
          renderAction={renderAction}
          renderAdd={renderAdd}
        />
      )}
      {tab === "goals" && (
        <PortfolioGoalsTab
          p={p}
          today={today}
          onOpen={open}
          renderAction={renderAction}
          renderAdd={renderAdd}
        />
      )}
      {tab === "simulator" && (
        <PortfolioSimulatorTab
          p={p}
          plan={plan}
          expenses={expenses}
          cycle={cycle}
          today={today}
        />
      )}
      {cycleDisclosure}
      {editor && (
        <PortfolioEditorDialog
          editor={editor}
          p={p}
          plan={plan}
          cycle={cycle}
          error={error}
          onChangeDraft={changeDraft}
          onSave={save}
          onClose={() => setEditor(null)}
        />
      )}
      {historyAccount && (
        <AccountHistoryDialog
          accountName={historyAccount.name}
          accountKind={historyAccount.kind}
          ledger={ledger}
          ledgerAccount={findLedgerAccountForPortfolio(
            ledger,
            historyAccount.id,
            historyAccount.name,
          )}
          snapshots={p.snapshots.filter(
            (s) => s.accountId === historyAccount.id,
          )}
          onReceipt={(url) => setReceiptUrl(receiptPreviewUrl(url))}
          onClose={() => setHistoryAccount(null)}
        />
      )}
      {receiptUrl && (
        <Dialog
          title="Receipt preview"
          wide
          onClose={() => setReceiptUrl(null)}
        >
          <iframe
            title="Transaction receipt"
            src={receiptUrl}
            className="h-[65vh] w-full rounded-xl border"
          />
        </Dialog>
      )}
    </div>
  );
}
