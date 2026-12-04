import { useState } from "react";
import { StatementImport } from "../components/StatementImport";
import { Field, inputClass } from "../../workspace/ui";
import { type FinanceLedger } from "./model";
import { type LedgerAction } from "./actions";
import { statementLedgerActions } from "./statement-ledger";
import { SelectField, Notice } from "./LedgerPrimitives";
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
    [budgetId, setBudgetId] = useState(""),
    [historical, setHistorical] = useState(false),
    [reason, setReason] = useState("");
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
    <details className="rounded-xl border border-[#E7DDD0] bg-[#FAF7F2] p-3 space-y-3">
      <summary className="cursor-pointer font-semibold text-sm">
        Bulk statement import
      </summary>
      <Notice>
        Choose the paying account and optional spending limit first, then review each extracted
        expense. Income, own-account transfers and refunds must be recorded with
        their correct transaction type; they are not automatically treated as
        spending.
      </Notice>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Statement paying account"
          value={accountId}
          onChange={setAccountId}
          options={ledger.accounts}
        />
        <SelectField
          label="Statement spending limit (optional)"
          value={budgetId}
          onChange={setBudgetId}
          options={choices.budgets.filter(
            (b) => !b.archived && b.start <= end && b.end >= start,
          )}
          required={false}
          empty="Outside spending limits · included in total spending"
        />
      </div>
      <label className="flex gap-2 text-sm">
        <input
          type="checkbox"
          checked={historical}
          onChange={(e) => setHistorical(e.target.checked)}
        />
        These historical expenses are already included in the reviewed opening
        balance
      </label>
      {historical && (
        <Field label="Historical import review note">
          <input
            className={inputClass}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
          />
        </Field>
      )}
      {accountId ? (
        <StatementImport
          cycle={{
            id: `statement:${start}`,
            month: end.slice(0, 7),
            start,
            end,
          }}
          existing={existing}
          categoryOptions={choices.categories.filter(c => c.kind === "expense" && !c.archived).map(c => c.name)}
          commitments={choices.occurrences.filter(o => commitmentIds.includes(o.id) && o.kind === "expense" && o.state === "scheduled").map(o => ({id:o.id,name:o.name}))}
          onSave={(rows) =>
            {
              const transactions = statementLedgerActions(
                choices,
                rows,
                accountId,
                budgetId,
                historical,
                reason,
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
      ) : (
        <p className="text-xs text-[#6E6358]">
          Select the account before opening screenshot/text extraction.
        </p>
      )}
    </details>
  );
}
