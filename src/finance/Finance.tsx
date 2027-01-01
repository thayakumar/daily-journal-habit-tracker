import { syncRecurringBills } from "./subscription-bills";
import { emptyPortfolio } from "./portfolio-model";
import { useEffect, useState } from "react";
import { ledgerBalancesDue, withLedger } from "./ledger/workspace";
import { LedgerWorkspace } from "./ledger/LedgerWorkspace";
import { MonthlyBudget } from "./MonthlyBudget";
import { Portfolio } from "./Portfolio";
import {
  currentFinanceCycle,
  emptyPlanning,
  monthName,
  cycleError,
} from "./planning";
import {
  diagnoseWorkspace,
  downloadJson,
  localDate,
  type Workspace,
} from "../workspace/model";
import { RoomSkeleton, inputClass, type Update } from "../workspace/ui";
interface FinanceProps {
  data: Workspace;
  update: Update;
  receiptReady: boolean;
  onSync: () => void;
  planningReady: boolean;
  initialLoading?: boolean;
  portfolioReady?: boolean;
  migrationReady?: boolean;
}
function FinanceRoom({
  data,
  update,
  receiptReady,
  planningReady,
  initialLoading = false,
  portfolioReady = false,
  onSync,
}: FinanceProps) {
  const [view, setView] = useState<"transactions" | "monthly" | "portfolio" | "settings">(
    "transactions",
  );
  const [chosenId, setChosenId] = useState<string | null>(null),
    [portfolioSection, setPortfolioSection] = useState("overview");
  const today = localDate(),
    plan = data.financePlanning ?? emptyPlanning(),
    current = currentFinanceCycle(plan, today);
  const cycles = [
    ...plan.cycles,
    ...(current && !plan.cycles.some((c) => c.id === current.id)
      ? [current]
      : []),
  ].sort((a, b) => b.start.localeCompare(a.start));
  const selectedId =
    chosenId && cycles.some((c) => c.id === chosenId)
      ? chosenId
      : (current?.id ?? "");
  const cycle = cycles.find((c) => c.id === selectedId);
  // Upcoming transactions reach current balances once their day arrives.
  const balancesDue = !initialLoading && ledgerBalancesDue(data, today);
  useEffect(() => {
    if (!balancesDue) return;
    try {
      update((s) =>
        s.financeLedger && ledgerBalancesDue(s, today)
          ? withLedger(s, s.financeLedger, today)
          : s,
      );
    } catch {
      // Saved records stay unchanged; the next explicit save reports the problem.
    }
  }, [balancesDue, today, update]);
  function saveCycle(s: Workspace) {
    if(!cycle)return s;
    const original=s.financePlanning??emptyPlanning();
    let p=original;
    if(!p.cycles.some(c=>c.id===cycle.id)){
      if(cycleError(cycle,p.cycles))return s;
      p={...p,cycles:[...p.cycles,cycle]};
    }
    const next=syncRecurringBills(p,s.financePortfolio??emptyPortfolio(),today,undefined,s.financeLedger);
    return JSON.stringify(next)===JSON.stringify(original)?s:{...s,financePlanning:next};
  }
  if (initialLoading)
    return <RoomSkeleton label="Loading your finance records…" />;
  const selector = (
    <select
      aria-label="Salary cycle"
      className={inputClass}
      value={selectedId}
      onChange={(e) => setChosenId(e.target.value)}
    >
      {!cycle && <option value="">Set up a salary cycle</option>}
      {cycles.map((c) => (
        <option key={c.id} value={c.id}>
          {monthName(c.month)}
          {c.id === current?.id ? " · Current" : ""} · {c.start} → {c.end}
        </option>
      ))}
    </select>
  );
  return (
    <div className="space-y-4 [&_.text-xs]:text-base [&_.text-sm]:text-base [&_label]:text-base [&_input]:text-base [&_select]:text-base [&_textarea]:text-base [&_button]:text-base">
      <div
        role="tablist"
        aria-label="Finance modules"
        className="grid grid-cols-2 border-b border-[#E7DDD0] sm:inline-flex sm:gap-1"
      >
        {(["transactions", "monthly", "portfolio", "settings"] as const).map((tab) => (
          <button
            type="button"
            key={tab}
            id={`tab-${tab}`}
            role="tab"
            aria-selected={view === tab}
            aria-controls={`finance-${tab}`}
            className={`min-h-12 px-2 py-3 text-base font-semibold sm:px-5 ${view === tab ? "border-b-2 border-[#D95D39] text-[#D95D39]" : "text-[#6E6358]"}`}
            onClick={() => {
              if (tab === "monthly") update(saveCycle);
              if (tab === "portfolio") setPortfolioSection("overview");
              setView(tab);
            }}
          >
            {tab === "transactions"
              ? "Transactions"
              : tab === "monthly"
                ? "Monthly Budget"
                : tab === "settings" ? "Finance Settings" : "Portfolio"}
          </button>
        ))}
      </div>
      {view !== "portfolio" && view !== "settings" && selector}
      {view === "transactions" || view === "settings" ? (
        <LedgerWorkspace
          key={view}
          mode={view === "settings" ? "settings" : "tracker"}
          onSync={onSync}
          onManageAccounts={()=>setView("settings")}
          data={data}
          update={update}
          receiptReady={receiptReady}
          start={cycle?.start}
          end={cycle?.end}
        />
      ) : view === "monthly" ? (
        <div id="finance-monthly" role="tabpanel" aria-labelledby="tab-monthly">
          <MonthlyBudget
            data={data}
            update={update}
            selectedId={selectedId}
            onSelect={setChosenId}
            storageReady={planningReady}
            onOpenPortfolio={() => {
              setPortfolioSection("accounts");
              setView("portfolio");
            }}
          />
        </div>
      ) : (
        <div
          id="finance-portfolio"
          role="tabpanel"
          aria-labelledby="tab-portfolio"
        >
          <Portfolio
            data={data}
            update={update}
            cycle={cycle}
            key={portfolioSection}
            initialSection={portfolioSection}
            storageReady={portfolioReady}
            cycleDisclosure={
              <details className="rounded-xl border border-[#E7DDD0] p-3">
                <summary className="cursor-pointer text-base font-semibold">
                  Optional monthly comparison
                </summary>
                <div className="mt-3">{selector}</div>
              </details>
            }
          />
        </div>
      )}
    </div>
  );
}
export default function Finance(props: FinanceProps) {
  const issues = diagnoseWorkspace(props.data).filter((k) =>
    k.startsWith("finance"),
  );
  if (issues.length)
    return (
      <div
        role="alert"
        className="rounded-xl border border-amber-300 bg-amber-50 p-5"
      >
        <p>
          Finance records need review ({issues.join(", ")}). Synchronization is
          paused.
        </p>
        <button
          className={inputClass}
          onClick={() => downloadJson(props.data, "finance-recovery.json")}
        >
          Download data for recovery
        </button>
      </div>
    );
  return <FinanceRoom {...props} />;
}
