import { CategoryAppearancePicker } from "./CategoryAppearancePicker";
import { categoryAppearance } from "./category-style";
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
  type LedgerCategory,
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
  "account" | "category" | "checkpoint";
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
  const existing = entity === "account" ? ledger.accounts.find(r => r.id === id)
    : entity === "category" ? ledger.categories.find(r => r.id === id)
    : ledger.checkpoints.find(r => r.id === id);
  const [rowId] = useState(id ?? uid());
  const [name, setName] = useState(
    existing && "name" in existing ? existing.name : "",
  );
  const [kind, setKind] = useState<string>(
    existing && "kind" in existing
      ? existing.kind
      : entity === "account"
        ? "bank"
        : "expense",
  );
  const [start, setStart] = useState(existing && "openingDate" in existing ? existing.openingDate : existing && "date" in existing ? existing.date : localDate());
  const [amount, setAmount] = useState(existing ? amountInput("openingMinor" in existing ? existing.openingMinor : "observedMinor" in existing ? existing.observedMinor : 0) : "");
  const [accountId, setAccountId] = useState(
    existing && "accountId" in existing ? (existing.accountId ?? "") : "",
  );
  const [cutoff] = useState<string>(
    existing && "openingCutoff" in existing ? existing.openingCutoff : "start",
  );
  const [openedOn, setOpenedOn] = useState(existing && "openedOn" in existing ? existing.openedOn ?? "" : "");
  const [closedOn, setClosedOn] = useState(
    existing && "closedOn" in existing ? (existing.closedOn ?? "") : "",
  );
  const [archived, setArchived] = useState(
    existing && "archived" in existing ? !!existing.archived : false,
  );
  const [emoji,setEmoji]=useState(existing && "emoji" in existing ? existing.emoji??"" : "");
  const [color,setColor]=useState(existing && "color" in existing ? existing.color??"" : "");
  const appearance=categoryAppearance({name,emoji:emoji||undefined,color:color||undefined});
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
            openedOn: openedOn || undefined,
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
            emoji:appearance.emoji,color:appearance.color,
            archived,
          },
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
              : ["expense", "income"]
            ).map((id) => ({ id, name: id==="receivable"?"Person / money owed to you":id.replaceAll("_", " ") }))}
          />
        )}
        {entity === "account" && <Field label="Account opened on (optional)"><input aria-label="Account opened on (optional)" className={inputClass} type="date" max={start} value={openedOn} onChange={e=>setOpenedOn(e.target.value)} /></Field>}
        {entity === "category" && <CategoryAppearancePicker emoji={appearance.emoji} color={appearance.color} onEmoji={setEmoji} onColor={setColor}/>}
        {entity !== "category" && (
          <>
            <Field
              label={
                entity === "account"
                  ? "Balance as of"
                  : "Date"
              }
            >
              <input
                aria-label={entity === "account" ? "Balance as of" : "Date"}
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
                  ? "Starting balance (RM)"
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
        {entity === "checkpoint" && (
          <SelectField
            label="Account"
            value={accountId}
            onChange={setAccountId}
            options={ledger.accounts}
            required={entity === "checkpoint"}
            empty="Choose…"
          />
        )}
        {entity === "checkpoint" && (
          <Field label="Note">
            <textarea
              className={inputClass}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
        )}
        {entity === "category" && (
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
