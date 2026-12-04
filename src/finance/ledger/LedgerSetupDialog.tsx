import { useState } from "react";
import { Dialog } from "../../workspace/Dialog";
import {
  Field,
  inputClass,
  primaryClass,
  secondaryClass,
} from "../../workspace/ui";
import { uid, localDate } from "../../workspace/model";
import {
  type FinanceLedger,
  type LedgerAccount,
  type LedgerBudget,
  type LedgerCategory,
  type LedgerOccurrence,
  type LedgerCheckpoint,
  parseMoneyMinor,
} from "./model";
import { type LedgerAction } from "./actions";
import {
  MoneyField,
  SelectField,
  Notice,
  amountInput,
} from "./LedgerPrimitives";
export type SetupEntity =
  "account" | "budget" | "category" | "occurrence" | "checkpoint";
export function LedgerSetupDialog({
  ledger,
  entity,
  id,
  onSave,
  onClose,
}: {
  ledger: FinanceLedger;
  entity: SetupEntity;
  id?: string;
  onSave: (action: LedgerAction) => void;
  onClose: () => void;
}) {
  const existing =
    entity === "account"
      ? ledger.accounts.find((r) => r.id === id)
      : entity === "budget"
        ? ledger.budgets.find((r) => r.id === id)
        : entity === "category"
          ? ledger.categories.find((r) => r.id === id)
          : entity === "occurrence"
            ? ledger.occurrences.find((r) => r.id === id)
            : ledger.checkpoints.find((r) => r.id === id);
  const [rowId] = useState(id ?? uid());
  const [name, setName] = useState(
    existing && "name" in existing ? existing.name : "",
  );
  const [kind, setKind] = useState<string>(
    existing && "kind" in existing
      ? existing.kind
      : entity === "account"
        ? "bank"
        : entity === "budget"
          ? "daily"
          : "expense",
  );
  const [start, setStart] = useState(
    existing && "openingDate" in existing
      ? existing.openingDate
      : existing && "start" in existing
        ? existing.start
        : existing && "dueDate" in existing
          ? existing.dueDate
          : existing && "date" in existing
            ? existing.date
            : localDate(),
  );
  const [end, setEnd] = useState(
    existing && "end" in existing ? existing.end : localDate(),
  );
  const [amount, setAmount] = useState(
    existing
      ? amountInput(
          "openingMinor" in existing
            ? existing.openingMinor
            : "limitMinor" in existing
              ? existing.limitMinor
              : "expectedMinor" in existing
                ? existing.expectedMinor
                : "observedMinor" in existing
                  ? existing.observedMinor
                  : 0,
        )
      : "0.00",
  );
  const [accountId, setAccountId] = useState(
    existing && "accountId" in existing ? (existing.accountId ?? "") : "",
  );
  const [categoryId, setCategoryId] = useState(
    existing && "categoryId" in existing ? (existing.categoryId ?? "") : "",
  );
  const [cutoff, setCutoff] = useState<string>(
    existing && "openingCutoff" in existing ? existing.openingCutoff : "start",
  );
  const [closedOn, setClosedOn] = useState(
    existing && "closedOn" in existing ? (existing.closedOn ?? "") : "",
  );
  const [archived, setArchived] = useState(
    existing && "archived" in existing ? !!existing.archived : false,
  );
  const [state, setState] = useState<string>(
    existing && "state" in existing ? existing.state : "scheduled",
  );
  const [note, setNote] = useState(
    existing && "note" in existing ? (existing.note ?? "") : "",
  );
  const [error, setError] = useState("");
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      if (entity === "account")
        onSave({
          type: "save_account",
          account: {
            ...existing,
            id: rowId,
            name,
            kind: kind as LedgerAccount["kind"],
            openingDate: start,
            openingMinor: parseMoneyMinor(amount),
            openingCutoff: cutoff as "start" | "end",
            closedOn: closedOn || undefined,
          } as LedgerAccount,
        });
      if (entity === "category")
        onSave({
          type: "save_category",
          category: {
            id: rowId,
            name,
            kind: kind as LedgerCategory["kind"],
            archived,
          },
        });
      if (entity === "budget")
        onSave({
          type: "save_budget",
          budget: {
            ...existing,
            id: rowId,
            name,
            kind: kind as LedgerBudget["kind"],
            start,
            end,
            limitMinor: parseMoneyMinor(amount),
            accountIds:
              existing && "accountIds" in existing ? existing.accountIds : [],
            categoryIds:
              existing && "categoryIds" in existing ? existing.categoryIds : [],
            archived,
          } as LedgerBudget,
        });
      if (entity === "occurrence")
        onSave({
          type: "save_occurrence",
          occurrence: {
            ...existing,
            id: rowId,
            name,
            kind: kind as LedgerOccurrence["kind"],
            dueDate: start,
            expectedMinor: parseMoneyMinor(amount),
            accountId: accountId || undefined,
            categoryId: categoryId || undefined,
            state: state as LedgerOccurrence["state"],
            note,
          } as LedgerOccurrence,
        });
      if (entity === "checkpoint")
        onSave({
          type: "save_checkpoint",
          checkpoint: {
            id: rowId,
            accountId,
            date: start,
            observedMinor: parseMoneyMinor(amount),
            note,
            createdAt:
              existing && "createdAt" in existing
                ? existing.createdAt
                : new Date().toISOString(),
          } as LedgerCheckpoint,
        });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    }
  }
  return (
    <Dialog title={`${id ? "Edit" : "Add"} ${entity}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 [&_label]:text-base [&_input]:text-base [&_select]:text-base [&_textarea]:text-base [&_button]:text-base">
        {entity !== "checkpoint" && (
          <Field label="Name">
            <input
              aria-label="Name"
              className={inputClass}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
        )}
        {entity !== "checkpoint" && (
          <SelectField
            label="Type"
            value={kind}
            onChange={setKind}
            options={(entity === "account"
              ? [
                  "bank",
                  "cash",
                  "wallet",
                  "credit",
                  "loan",
                  "investment",
                  "gold",
                  "receivable",
                  "other",
                ]
              : entity === "budget"
                ? ["daily", "oneoff"]
                : entity === "occurrence"
                  ? ["expense", "income", "debt_repayment"]
                  : ["expense", "income"]
            ).map((id) => ({ id, name: id.replaceAll("_", " ") }))}
          />
        )}
        {entity !== "category" && (
          <>
            <Field
              label={
                entity === "account"
                  ? "Opening date"
                  : entity === "occurrence"
                    ? "Due date"
                    : "Date"
              }
            >
              <input
                aria-label="Date"
                className={inputClass}
                type="date"
                required
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </Field>
            <MoneyField
              label={
                entity === "account"
                  ? "Reviewed opening balance (RM)"
                  : entity === "budget"
                    ? "Budget limit (RM)"
                    : entity === "occurrence"
                      ? "Expected amount (RM)"
                      : "Statement balance (RM)"
              }
              value={amount}
              onChange={setAmount}
              allowNegative={entity === "account" || entity === "checkpoint"}
            />
          </>
        )}
        {entity === "account" && (
          <>
            <SelectField
              label="Opening balance cutoff"
              value={cutoff}
              onChange={setCutoff}
              options={[
                { id: "start", name: "Before transactions on opening date" },
                { id: "end", name: "After transactions on opening date" },
              ]}
            />
            <Notice>
              Enter a reviewed balance. Older transactions are not replayed
              automatically. Once this account has transactions, correct its
              balance with a dated adjustment and keep the original anchor.
            </Notice>
            <Field label="Closed on (optional; zero balance required)">
              <input
                className={inputClass}
                type="date"
                value={closedOn}
                onChange={(e) => setClosedOn(e.target.value)}
              />
            </Field>
          </>
        )}
        {entity === "budget" && (
          <>
            <Field label="End date">
              <input
                aria-label="End date"
                className={inputClass}
                type="date"
                required
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </Field>
            <Notice>
              Choose this budget explicitly when recording spending. It does not
              depend on which bank paid.
            </Notice>
          </>
        )}
        {["checkpoint", "occurrence"].includes(entity) && (
          <SelectField
            label="Account"
            value={accountId}
            onChange={setAccountId}
            options={ledger.accounts}
            required={entity === "checkpoint"}
            empty={entity === "occurrence" ? "Choose when paid" : "Choose…"}
          />
        )}
        {entity === "occurrence" && (
          <>
            <SelectField
              label="Category"
              value={categoryId}
              onChange={setCategoryId}
              options={ledger.categories.filter(
                (c) => c.kind === (kind === "income" ? "income" : "expense"),
              )}
              required={false}
            />
            <SelectField
              label="Plan state"
              value={state}
              onChange={setState}
              options={["scheduled", "skipped", "cancelled"].map((id) => ({
                id,
                name: id,
              }))}
            />
            <Notice>
              A plan does not move money. Record an actual transaction and link
              it to this occurrence when paid or received.
            </Notice>
          </>
        )}
        {["checkpoint", "occurrence"].includes(entity) && (
          <Field label="Note">
            <textarea
              className={inputClass}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
        )}
        {["category", "budget"].includes(entity) && (
          <label className="flex gap-2 text-base">
            <input
              type="checkbox"
              checked={archived}
              onChange={(e) => setArchived(e.target.checked)}
            />
            Archived (keep history)
          </label>
        )}
        {error && <Notice error>{error}</Notice>}
        <div className="flex gap-2">
          <button className={primaryClass}>Save {entity}</button>
          <button type="button" className={secondaryClass} onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}
