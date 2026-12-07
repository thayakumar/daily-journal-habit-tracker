import { type Workspace, isWorkspace } from "../../workspace/model";
import { type Update, secondaryClass } from "../../workspace/ui";
import {
  financeRevision,
  appendFinanceRevision,
  legacyExpenseImportKey,
  type FinanceLegacyRevision,
} from "../legacy-history";
import { Notice } from "./LedgerPrimitives";
import { useState } from "react";
import { withLedger } from "./workspace";
import { synchronizePortfolioPlan } from "../sync-portfolio-plan";
import { emptyPortfolio } from "../portfolio-model";
import { emptyPlanning } from "../planning";
export function LegacyFinanceHistory({
  data,
  update,
}: {
  data: Workspace;
  update: Update;
}) {
  const [error, setError] = useState("");
  function undo(h: FinanceLegacyRevision) {
    try {
      const current =
        h.section === "expense"
          ? (data.financeExpenses?.find((e) => e.id === h.entityId) ?? null)
          : h.section === "portfolio"
            ? data.financePortfolio
            : data.financePlanning;
      if (JSON.stringify(current) !== JSON.stringify(h.after))
        throw Error(
          "Newer changes exist. Review this record instead of overwriting them with an older version.",
        );
      let next: Workspace = structuredClone(data);
      if (h.section === "expense") {
        next.financeExpenses = (next.financeExpenses ?? []).filter(
          (e) => e.id !== h.entityId,
        );
        if (h.before) {
          const expense = h.before as NonNullable<
            Workspace["financeExpenses"]
          >[number];
          next.financeExpenses.push(expense);
          const key = legacyExpenseImportKey(expense);
          if (key)
            next.financeIgnoredImports = (
              next.financeIgnoredImports ?? []
            ).filter((id) => id !== key);
        }
      } else if (h.section === "portfolio") {
        next.financePortfolio = h.before as Workspace["financePortfolio"];
        next.financePlanning = synchronizePortfolioPlan(
          next.financePlanning ?? emptyPlanning(),
          data.financePortfolio ?? emptyPortfolio(),
          next.financePortfolio ?? emptyPortfolio(),
          new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Kuala_Lumpur",
          }).format(new Date()),
          next.financeLedger,
        );
      } else next.financePlanning = h.before as Workspace["financePlanning"];
      if (next.financeLedger) next = withLedger(next, next.financeLedger);
      next = appendFinanceRevision(
        next,
        financeRevision(h.section, h.entityId, current, h.before),
      );
      if (!isWorkspace(next))
        throw Error(
          "Restoring this version would break linked records. Review the affected dependencies first.",
        );
      update(() => next);
      setError("");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not restore this revision.",
      );
    }
  }
  return (
    <details className="rounded-xl border border-[#E7DDD0] p-3">
      <summary className="cursor-pointer font-semibold">
        Finance correction history
      </summary>
      <p className="my-2 text-base">
        Edits and deletions retain their previous values.
        Restore checks for newer changes before applying an older version.
      </p>
      {error && <Notice error>{error}</Notice>}
      {[...(data.financeLegacyHistory ?? [])].reverse().map((h) => (
        <details key={h.id} className="border-t py-2">
          <summary>
            {h.at} · {h.section} · {h.entityId}
          </summary>
          <pre className="overflow-auto text-base">
            {JSON.stringify({ before: h.before, after: h.after }, null, 2)}
          </pre>
          <button className={secondaryClass} onClick={() => undo(h)}>
            Restore previous version
          </button>
        </details>
      ))}
    </details>
  );
}
