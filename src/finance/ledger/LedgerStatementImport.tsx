import { useState } from "react";
import { StatementImport } from "../components/StatementImport";
import { type FinanceLedger } from "./model";
import { type LedgerAction } from "./actions";
import { statementLedgerActions } from "./statement-ledger";
import { SelectField } from "./LedgerPrimitives";
import { entryDependencies } from "./entry-plans";
export function LedgerStatementImport({
  ledger,
  start,
  end,
  onSave,
  choices = ledger,
  commitmentIds = [],
}: {
  ledger: FinanceLedger;
  start: string;
  end: string;
  onSave: (actions: LedgerAction[]) => void;
  choices?: FinanceLedger;
  commitmentIds?: string[];
}) {
  const [accountId, setAccountId] = useState(""),
    [budgetId, setBudgetId] = useState("");
  const existing = ledger.transactions
    .filter((t) => t.status === "posted" && t.kind === "expense")
    .map((t) => ({
      id: t.id,
      date: t.date,
      item: t.description,
      amount: t.amountMinor / 100,
      category:
        ledger.categories.find((c) => c.id === t.allocations[0]?.categoryId)
          ?.name ?? "Unknown",
      receiptName: t.receiptName,
      receiptUrl: t.receiptUrl,
      createdAt: t.createdAt,
    }));
  return (
        <StatementImport
          settings={<div className="mb-5 grid gap-3 sm:grid-cols-2">
            <SelectField label="Pay from" value={accountId} onChange={setAccountId} options={choices.accounts.filter(a=>!a.closedOn&&["bank","cash","wallet","credit"].includes(a.kind))} />
            <SelectField label="Budget (optional)" value={budgetId} onChange={setBudgetId} options={choices.budgets.filter(b=>b.id.startsWith("plan:")&&!b.archived&&b.start<=end&&b.end>=start)} required={false} empty="None" />
          </div>}
          triggerLabel="Bulk Upload"
          cycle={{
            id: `statement:${start}`,
            month: end.slice(0, 7),
            start,
            end,
          }}
          existing={existing}
          categoryOptions={choices.categories.filter(c => c.kind === "expense" && !c.archived).map(c => c.name)}
          commitments={choices.occurrences.filter(o => commitmentIds.includes(o.id) && o.kind === "expense" && o.state === "scheduled" && !o.sourceId?.startsWith("portfolio:loan:")).map(o => ({id:o.id,name:o.name}))}
          onSave={(rows) =>
            {
              const transactions = statementLedgerActions(
                choices,
                rows,
                accountId,
                budgetId,
                false,
                "",
              );
              const dependencies = new Map<string, LedgerAction>();
              for (const action of transactions) {
                if (action.type !== "create_transaction") continue;
                for (const dependency of entryDependencies(ledger, choices, action.draft))
                  dependencies.set(JSON.stringify(dependency), dependency);
              }
              onSave([...dependencies.values(), ...transactions]);
            }
          }
        />
  );
}
