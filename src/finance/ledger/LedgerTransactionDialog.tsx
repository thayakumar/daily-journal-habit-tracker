import {ReceivableDialog} from "./ReceivableDialog";
import { useState, useRef, useId } from "react";
import { FileUp, Plus, Trash2, Tag } from "lucide-react";
import { EntryCard } from "./EntryCard";
import { CategoryChoice } from "./CategoryChoice";
import { occurrenceResult, accountBalance } from "./calculations";
import { Dialog } from "../../workspace/Dialog";
import {
  Field,
  inputClass,
  primaryClass,
  secondaryClass,
} from "../../workspace/ui";
import { localDate, uid } from "../../workspace/model";
import { uploadFinanceReceipt } from "../../lib/sheets-api";
import {
  parseMoneyMinor,
  moneyMinor,
  type FinanceLedger,
  type LedgerAccount,
  type TransactionDraft,
  type TransactionKind,
} from "./model";
import {
  amountInput,
  MoneyField,
  Notice,
  SelectField,
} from "./LedgerPrimitives";

export const TRANSACTION_NAMES: Record<TransactionKind, string> = {
  income: "Income",
  expense: "Expense",
  transfer: "Own-account transfer",
  refund: "Refund",
  shared_expense: "Shared bill / money owed",
  settlement: "Receive repayment",
  debt_drawdown: "Borrowing / loan received",
  debt_repayment: "Loan / card repayment",
  asset_purchase: "Asset purchase",
  asset_sale: "Asset sale",
  fee: "Fee / interest",
  adjustment: "Reviewed balance adjustment",
};
interface SplitDraft {
  categoryId: string;
  budgetId: string;
  amount: string;
}
interface PaymentDraft {
  accountId: string;
  amount: string;
}
export function LedgerTransactionDialog({
  ledger,
  initial,
  onSave,
  onClose,
  receiptReady = false,
  financeResetId,
  inline = false,
  modal = false,
  commitmentIds = [],
  budgetSuggestions = {},
  start,
  end,
  onAddReceivable,
  reviewOnly = false,
}: {
  ledger: FinanceLedger;
  initial?: TransactionDraft;
  onSave: (draft: TransactionDraft) => void;
  onClose: () => void;
  receiptReady?: boolean;
  financeResetId?:string;
  inline?: boolean;
  modal?: boolean;
  commitmentIds?: string[];
  budgetSuggestions?: Record<string,string>;
  start?: string;
  end?: string;
  onAddReceivable?:(account:LedgerAccount)=>void;
  reviewOnly?: boolean;
}) {
  const categoryLabelId=useId();
  const [addingPerson,setAddingPerson]=useState(false);
  const [draft, setDraft] = useState<TransactionDraft>(() =>
    initial
      ? { ...initial, requestId: uid() }
      : {
          id: uid(),
          requestId: uid(),
          kind: "expense",
          date: inline && start && (localDate() < start || (end && localDate() > end)) ? start : localDate(),
          description: "",
          amountMinor: 0,
          accountId:
            ledger.accounts.find((a) => /mae/i.test(a.name) && !a.closedOn)
              ?.id ??
            ledger.accounts.find((a) => !a.closedOn)?.id ??
            "",
          categoryId: inline ? "" : "expense:0",
          status: "posted",
          balanceMode: "apply",
        },
  );
  const [amount, setAmount] = useState(
    initial ? amountInput(initial.amountMinor) : "",
  );
  const [principal, setPrincipal] = useState(
    amountInput(initial?.principalMinor ?? 0),
  );
  const [fee, setFee] = useState(amountInput(initial?.feeMinor ?? 0));
  const [assetValue, setAssetValue] = useState(
    initial?.assetValueMinor === undefined
      ? ""
      : amountInput(initial.assetValueMinor),
  );
  const [splits, setSplits] = useState<SplitDraft[]>(
    () =>
      initial?.allocations?.map((a) => ({
        categoryId: a.categoryId,
        budgetId: a.budgetId ?? "",
        amount: amountInput(a.amountMinor),
      })) ?? [],
  );
  const [payments, setPayments] = useState<PaymentDraft[]>(
    () =>
      initial?.payments?.map((p) => ({
        accountId: p.accountId,
        amount: amountInput(p.amountMinor),
      })) ?? [],
  );
  const [file, setFile] = useState<File | null>(null);
  const receiptInput = useRef<HTMLInputElement>(null);
  const [dragActive,setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const accounts = ledger.accounts.filter(
    (a) =>
      !a.closedOn || a.id === draft.accountId || a.id === draft.toAccountId,
  );
  const mainAccounts=accounts.filter(a=>draft.kind==="adjustment"||["bank","cash","wallet"].includes(a.kind)||(["expense","fee","shared_expense"].includes(draft.kind)&&a.kind==="credit")||a.id===initial?.accountId);
  const categoryGroupLabel=draft.kind==="income"?"Income category":["debt_repayment","asset_purchase","asset_sale"].includes(draft.kind)?"Fees / bill category":"Expense category";
  const categories = ledger.categories.filter(
    (c) =>
      !c.archived &&
      c.kind === (draft.kind === "income" ? "income" : "expense"),
  );
  const budgets = ledger.budgets.filter(
    (b) => (b.id === initial?.budgetId || initial?.allocations?.some(a => a.budgetId === b.id)) || (b.id.startsWith("plan:") && !b.archived && b.start <= draft.date && b.end >= draft.date),
  );
  const isCommitment = ["expense","fee","debt_repayment","shared_expense","asset_purchase"].includes(draft.kind) && categories.find(c => c.id === draft.categoryId)?.name.toLowerCase() === "commitments";
  const Container = inline && !modal ? EntryCard : Dialog;
  const categoryRelevant = [
    "income",
    "expense",
    "shared_expense",
    "fee",
    "debt_repayment",
    "asset_purchase",
    "asset_sale",
  ].includes(draft.kind);
  const budgetRelevant = [
    "expense",
    "shared_expense",
    "fee",
    "debt_repayment",
    "asset_purchase",
    "asset_sale",
  ].includes(draft.kind);
  const counterpartRelevant = [
    "transfer",
    "shared_expense",
    "settlement",
    "debt_drawdown",
    "debt_repayment",
    "asset_purchase",
    "asset_sale",
  ].includes(draft.kind);
  const counterpartAccounts = accounts.filter(
    (a) =>
      a.id !== draft.accountId &&
      (["debt_drawdown", "debt_repayment"].includes(draft.kind)
        ? ["loan", "credit"].includes(a.kind)
        : ["shared_expense", "settlement"].includes(draft.kind)
          ? a.kind === "receivable"
          : ["asset_purchase", "asset_sale"].includes(draft.kind)
            ? ["investment", "gold", "other"].includes(a.kind)
            : draft.kind==="transfer" ? ["bank","cash","wallet","investment","gold","other"].includes(a.kind) : true),
  );
  const mainLabel = [
    "income",
    "refund",
    "settlement",
    "debt_drawdown",
    "asset_sale",
  ].includes(draft.kind)
    ? "Receiving account"
    : "Pay from account";
  const counterpartLabel = ["debt_drawdown", "debt_repayment"].includes(
    draft.kind,
  )
    ? "Loan / card account"
    : ["shared_expense", "settlement"].includes(draft.kind)
      ? "Receivable / person who owes you"
      : ["asset_purchase", "asset_sale"].includes(draft.kind)
        ? "Asset account"
        : "Transfer to account";
  const billMatchesType=(o:FinanceLedger["occurrences"][number])=>{
    if(!o.sourceId?.startsWith("portfolio:loan:"))return true;
    if(draft.kind!=="debt_repayment")return false;
    const loanId=accounts.find(a=>a.id===draft.toAccountId)?.loanId;
    return !!loanId&&o.sourceId===`portfolio:loan:${loanId}:${o.cycleId}`;
  };
  const refundOptions = ledger.transactions
    .filter(t=>t.status==="posted"&&["expense","fee"].includes(t.kind))
    .map(t=>({t,remaining:t.amountMinor-ledger.transactions.filter(r=>r.kind==="refund"&&r.status==="posted"&&r.relatedId===t.id&&r.id!==initial?.id).reduce((sum,r)=>sum+r.amountMinor,0)}))
    .filter(({t,remaining})=>remaining>0||t.id===initial?.relatedId)
    .map(({t,remaining})=>({id:t.id,name:`${t.date} · ${t.description} · ${moneyMinor(remaining)} refundable`}));
  function changeKind(kind: TransactionKind) {
    setDraft((d) => ({
      ...d,
      kind,
      toAccountId: "",
      categoryId:
        inline ? "" : kind === "income"
          ? "income:0"
          : ["fee", "asset_purchase", "asset_sale", "debt_repayment"].includes(
                kind,
              )
            ? "expense:10"
            : "expense:0",
      budgetId: "",
      relatedId: "",
      occurrenceId: initial?.occurrenceId,
    }));
    setSplits([]);
    setPayments([]);
    setPrincipal("");setFee("");setAssetValue("");
    setError("");
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const needsCategory=categoryRelevant&&(!["debt_repayment","asset_purchase","asset_sale"].includes(draft.kind)||Number(fee||0)>0||isCommitment);
      if (needsCategory && !splits.length && !categories.some(c => c.id === draft.categoryId)) throw Error("Choose a current category.");
      if (inline && ((start && draft.date < start) || (end && draft.date > end))) throw Error("Choose a date within the selected salary cycle, or switch cycles first.");
      if (isCommitment && !draft.occurrenceId) throw Error("Choose the monthly commitment you paid.");
      const value: TransactionDraft = {
        ...draft,
        status: "posted",
        categoryId: categoryRelevant ? draft.categoryId || undefined : undefined,
        toAccountId: counterpartRelevant
          ? draft.toAccountId || undefined
          : undefined,
        amountMinor: parseMoneyMinor(amount),
        description: draft.description.trim(),
        principalMinor: ["shared_expense", "debt_repayment"].includes(
          draft.kind,
        )
          ? parseMoneyMinor(principal)
          : undefined,
        feeMinor: ["debt_repayment", "asset_purchase", "asset_sale"].includes(
          draft.kind,
        )
          ? parseMoneyMinor(fee || "0")
          : undefined,
        assetValueMinor:
          ["asset_purchase", "asset_sale"].includes(draft.kind) &&
          assetValue.trim()
            ? parseMoneyMinor(assetValue)
            : undefined,
        allocations: splits.length
          ? splits.map((s) => ({
              categoryId: s.categoryId,
              budgetId: s.budgetId || undefined,
              amountMinor: parseMoneyMinor(s.amount),
            }))
          : undefined,
        payments: payments.length
          ? payments.map((p) => ({
              accountId: p.accountId,
              amountMinor: parseMoneyMinor(p.amount),
            }))
          : undefined,
        budgetId: isCommitment ? undefined : draft.budgetId || undefined,
        occurrenceId: draft.occurrenceId || undefined,
        relatedId: draft.relatedId || undefined,
      };
      if (file) {
        if (!receiptReady)
          throw Error(
            "Receipt uploads are unavailable while the cloud connection is offline.",
          );
        const uploaded = await uploadFinanceReceipt(file,financeResetId);
        value.receiptName = uploaded.receiptName;
        value.receiptUrl = uploaded.receiptUrl;
      }
      onSave(value);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save transaction.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <><Container
      title={
        reviewOnly ? "Review imported transaction" : initial && ledger.transactions.some((t) => t.id === initial.id)
          ? "Edit transaction"
          : inline ? "New transaction" : "Record transaction"
      }
      onClose={() => {
        if (!busy) onClose();
      }}
      wide
    >
      <form id={inline && !modal ? "expense-entry-form" : undefined} onSubmit={(e) => void submit(e)} className="space-y-4 [&_label]:text-base [&_input]:text-base [&_select]:text-base [&_textarea]:text-base [&_button]:text-base">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">          <SelectField
            label="Transaction type"
            value={draft.kind}
            onChange={(value) => changeKind(value as TransactionKind)}
            options={Object.entries(TRANSACTION_NAMES).filter(([id])=>!["debt_drawdown","asset_sale"].includes(id)||initial?.kind===id).map(([id, name]) => ({
              id,
              name,
            }))}
          />
</div>
          <div className="sm:col-span-2">          <Field label="Description">
            <div className="relative"><Tag className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-[#6E6358]" /><input
              data-autofocus
              aria-label="Transaction description"
              required
              maxLength={500}
              className={`${inputClass} pl-10`}
              value={draft.description}
              onChange={(e) =>
                setDraft({ ...draft, description: e.target.value })
              }
              placeholder={
                draft.kind === "income"
                  ? "Salary, hibah, gift or petty cash…"
                  : "What happened to your money?"
              }
            />
            </div>
          </Field>
</div>
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 sm:col-span-2">          <MoneyField
            label="Transaction amount (RM)"
            value={amount}
            onChange={setAmount}
            allowNegative={draft.kind === "adjustment"}
            hint={
              draft.kind === "income"
                ? "Small credits such as RM0.01 are supported."
                : draft.kind==="adjustment" ? "Enter the difference, not the final balance. +RM50 increases the recorded balance by RM50; −RM50 reduces it."
                : ["asset_purchase", "asset_sale"].includes(draft.kind)
                  ? "Enter the amount before fees: purchases pay amount + fees; sales receive amount − fees."
                  : draft.kind === "debt_repayment"
                    ? "Enter the full payment; principal + interest/fees must equal this amount."
                    : undefined
            }
          />
          <Field label="Transaction date">
            <input
              aria-label="Transaction date"
              className={inputClass}
              type="date"
              required
              max={draft.status === "posted" ? localDate() : undefined}
              value={draft.date}
              onChange={(e) => setDraft({ ...draft, date: e.target.value })}
            />
          </Field>
</div>
          <SelectField
            label={mainLabel}
            value={draft.accountId}
            onChange={(accountId) => setDraft({ ...draft, accountId,toAccountId:accountId===draft.toAccountId?"":draft.toAccountId })}
            options={mainAccounts}
          />
          {counterpartRelevant && <div className="space-y-2">
            <SelectField label={counterpartLabel} value={draft.toAccountId??""} onChange={toAccountId=>setDraft({...draft,toAccountId,occurrenceId:draft.kind==="debt_repayment"?undefined:draft.occurrenceId})} options={counterpartAccounts}/>
            {["shared_expense","settlement"].includes(draft.kind)&&onAddReceivable&&<button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-700 px-4 py-2 text-base font-bold text-white hover:bg-indigo-800" onClick={()=>setAddingPerson(true)}><Plus className="h-4 w-4"/>Add person</button>}
            {draft.toAccountId&&accounts.some(a=>a.id===draft.toAccountId)&&["shared_expense","settlement","debt_repayment"].includes(draft.kind)&&<p className="text-base font-semibold text-[#6E6358]">{draft.kind==="debt_repayment"?"Debt recorded":"Amount owed"}: {moneyMinor(accountBalance({...ledger,transactions:ledger.transactions.filter(t=>t.id!==initial?.id)},accounts.find(a=>a.id===draft.toAccountId)!,draft.date))}</p>}
            {!counterpartAccounts.length&&<p className="text-base text-[#6E6358]">{["shared_expense","settlement"].includes(draft.kind)?"Add a person to track money owed to you.":["debt_repayment","debt_drawdown"].includes(draft.kind)?"Add a loan in Portfolio → Loans, or reopen a closed account in Finance Settings.":draft.kind==="transfer"?"Add another account before recording a transfer.":"Create an asset and record its current value in Portfolio → Accounts."}</p>}
          </div>}
          {categoryRelevant && !splits.length && (
            inline ? <div className="sm:col-span-2"><span id={categoryLabelId} className="mb-3 block text-lg font-bold text-[#332B25]">{categoryGroupLabel}</span><div role="group" aria-labelledby={categoryLabelId} className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-2">{categories.map(c=><CategoryChoice key={c.id} category={c} selected={draft.categoryId===c.id} onChange={()=>setDraft({...draft,categoryId:c.id,occurrenceId:undefined,budgetId:budgetSuggestions[c.id]??""})}/>) }</div></div> :
            <SelectField
              label={
                draft.kind === "income"
                  ? "Income category"
                  : draft.kind === "debt_repayment"
                    ? "Interest / fee category"
                    : "Expense category"
              }
              value={draft.categoryId ?? ""}
              onChange={(categoryId) => setDraft({ ...draft, categoryId })}
              options={categories}
            />
          )}
          {budgetRelevant && !splits.length && !isCommitment && (
            <SelectField
              label="Monthly budget category"
              value={draft.budgetId ?? ""}
              required={false}
              empty="No monthly budget category"
              onChange={(budgetId) => setDraft({ ...draft, budgetId })}
              options={budgets.map((b) => ({
                id: b.id,
                name: `${b.name} · ${b.kind === "daily" ? "Daily" : "One-off"}`,
              }))}
            />
          )}
          {draft.kind === "refund" && (
            <SelectField
              label="Original purchase"
              value={draft.relatedId ?? ""}
              onChange={(relatedId) => setDraft({ ...draft, relatedId })}
              options={refundOptions}
            />
          )}
          {draft.kind==="refund"&&!refundOptions.length&&<p className="text-base text-[#6E6358]">No refundable purchases available. Record the original expense first, or check whether it has already been fully refunded.</p>}
          {draft.kind === "shared_expense" && (
            <MoneyField
              label="Amount others owe you (RM)"
              value={principal}
              onChange={setPrincipal}
              hint="The full bill is paid from your account; only your own share counts as spending."
            />
          )}
          {draft.kind === "debt_repayment" && (
            <>
              <MoneyField
                label="Principal repaid (RM)"
                value={principal}
                onChange={setPrincipal}
              />
              <MoneyField
                label="Interest / fees (RM)"
                required={false}
                value={fee}
                onChange={setFee}
              />
            </>
          )}
          {["asset_purchase", "asset_sale"].includes(draft.kind) && (
            <>
              <MoneyField
                label="Asset value moved (RM)"
                value={assetValue}
                onChange={setAssetValue}
                required={false}
                hint="Leave blank to use the transaction amount before fees."
              />
              <MoneyField
                label="Asset transaction fee (RM)"
                required={false}
                value={fee}
                onChange={setFee}
              />
            </>
          )}
          {(isCommitment || initial?.occurrenceId) && <SelectField
            label={isCommitment ? "Which monthly commitment?" : "Recorded bill link"}
            value={draft.occurrenceId ?? ""}
            onChange={(occurrenceId) => { const o=ledger.occurrences.find(o=>o.id===occurrenceId);setDraft({ ...draft, occurrenceId, ...(isCommitment && o ? {description:o.name,budgetId:""}: {}) });if(isCommitment&&o)setAmount(amountInput(occurrenceResult(ledger,o.id).outstandingMinor));}}
            options={ledger.occurrences
              .filter(
                (o) =>
                  (isCommitment && commitmentIds.includes(o.id) && o.state === "scheduled" && billMatchesType(o)) || o.id === initial?.occurrenceId,
              )
              .map((o) => ({ id: o.id, name: `${o.dueDate} · ${o.name}` }))}
            required={isCommitment}
            empty="Not linked to a plan"
          />}
        </div>
        {draft.kind === "transfer" && (
          <Notice>
            An own-account transfer changes both balances. It is not income or
            spending. Record a transfer fee separately.
          </Notice>
        )}
        {draft.kind === "debt_repayment" && (
          <Notice>
            Paying principal reduces debt; only interest and fees count as
            spending. The full payment can satisfy a planned commitment.
          </Notice>
        )}
        {draft.kind === "refund" && (
          <Notice>
            A refund keeps the original purchase and records a credit on this
            date. It does not increase salary or other income.
          </Notice>
        )}
        {(!inline || splits.length > 0 || payments.length > 0 || initial?.balanceMode === "already_in_opening") && <details className="rounded-xl border border-[#E7DDD0] p-3">
          <summary className="cursor-pointer text-base font-semibold text-[#5C5248]">
            Category / payment splits and historical recording
          </summary>
          {["expense", "income", "shared_expense"].includes(draft.kind) && (
            <div className="mt-3 space-y-3">
              <p className="text-base text-[#6E6358]">
                Category splits must equal the personal expense share or income
                amount. A split budget remains independent of the paying bank.
              </p>
              {splits.map((split, index) => (
                <div
                  key={index}
                  className="grid items-end gap-2 rounded-xl bg-[#FAF7F2] p-3 sm:grid-cols-[1fr_1fr_1fr_auto]"
                >
                  <SelectField
                    label={`Split ${index + 1} category`}
                    value={split.categoryId}
                    onChange={(value) =>
                      setSplits((rows) =>
                        rows.map((r, i) =>
                          i === index ? { ...r, categoryId: value } : r,
                        ),
                      )
                    }
                    options={categories}
                  />
                  {draft.kind !== "income" && (
                    <SelectField
                      label={`Split ${index + 1} budget`}
                      value={split.budgetId}
                      onChange={(value) =>
                        setSplits((rows) =>
                          rows.map((r, i) =>
                            i === index ? { ...r, budgetId: value } : r,
                          ),
                        )
                      }
                      options={budgets}
                      required={false}
                      empty="Unbudgeted"
                    />
                  )}
                  <MoneyField
                    label={`Split ${index + 1} amount (RM)`}
                    value={split.amount}
                    onChange={(value) =>
                      setSplits((rows) =>
                        rows.map((r, i) =>
                          i === index ? { ...r, amount: value } : r,
                        ),
                      )
                    }
                  />
                  <button
                    type="button"
                    className={secondaryClass}
                    aria-label={`Remove category split ${index + 1}`}
                    onClick={() =>
                      setSplits((rows) => rows.filter((_, i) => i !== index))
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                className={secondaryClass}
                onClick={() =>
                  setSplits((rows) => [
                    ...rows,
                    {
                      categoryId: draft.categoryId || categories[0]?.id || "",
                      budgetId: "",
                      amount: "",
                    },
                  ])
                }
              >
                <Plus className="h-4 w-4" />
                Add category split
              </button>
            </div>
          )}
          {["expense", "shared_expense"].includes(draft.kind) && (
            <div className="mt-4 space-y-3">
              <p className="text-base text-[#6E6358]">
                Payment splits must add up to the full amount paid, including
                the part others owe.
              </p>
              {payments.map((payment, index) => (
                <div
                  key={index}
                  className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]"
                >
                  <SelectField
                    label={`Payment ${index + 1} account`}
                    value={payment.accountId}
                    onChange={(value) =>
                      setPayments((rows) =>
                        rows.map((r, i) =>
                          i === index ? { ...r, accountId: value } : r,
                        ),
                      )
                    }
                    options={accounts}
                  />
                  <MoneyField
                    label={`Payment ${index + 1} amount (RM)`}
                    value={payment.amount}
                    onChange={(value) =>
                      setPayments((rows) =>
                        rows.map((r, i) =>
                          i === index ? { ...r, amount: value } : r,
                        ),
                      )
                    }
                  />
                  <button
                    type="button"
                    aria-label={`Remove payment split ${index + 1}`}
                    className={secondaryClass}
                    onClick={() =>
                      setPayments((rows) => rows.filter((_, i) => i !== index))
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                className={secondaryClass}
                onClick={() =>
                  setPayments((rows) => [
                    ...rows,
                    { accountId: draft.accountId, amount: "" },
                  ])
                }
              >
                Add payment split
              </button>
            </div>
          )}
          <label className="mt-4 flex gap-2 text-base text-[#5C5248]">
            <input
              type="checkbox"
              checked={draft.balanceMode === "already_in_opening"}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  balanceMode: e.target.checked
                    ? "already_in_opening"
                    : "apply",
                })
              }
            />
            This historical event is already reflected in the opening balance.
            Include it in reports without posting its balance effect again.
          </label>
        </details>}
        {(!inline || initial || draft.kind === "adjustment") && <Field
          label={
            draft.kind === "adjustment"
              ? "Adjustment reason (required)"
              : "Correction / review note"
          }
        >
          <textarea
            aria-label="Transaction review note"
            className={inputClass}
            rows={2}
            required={draft.kind === "adjustment"}
            maxLength={2000}
            value={draft.reason ?? ""}
            onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
          />
        </Field>}
        {!reviewOnly&&<div className={inline ? "text-base" : "rounded-xl border border-[#E7DDD0] p-3 text-base"}>
          {draft.receiptUrl && (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-all text-[#6E6358]">
                Attached: {draft.receiptName || "Receipt"}
              </span>
              <button
                type="button"
                className={secondaryClass}
                onClick={() => {
                  setDraft({ ...draft, receiptUrl: "", receiptName: "" });
                  setFile(null);
                }}
              >
                Remove receipt link
              </button>
            </div>
          )}
          <div role="button" tabIndex={receiptReady&&!busy?0:-1} aria-label="Choose a receipt file" aria-disabled={!receiptReady||busy} onClick={()=>{if(receiptReady&&!busy)receiptInput.current?.click();}} onKeyDown={e=>{if((e.key==="Enter"||e.key===" ")&&receiptReady&&!busy){e.preventDefault();receiptInput.current?.click();}}} onDragOver={e=>{e.preventDefault();setDragActive(true);}} onDragLeave={()=>setDragActive(false)} onDrop={e=>{e.preventDefault();setDragActive(false);if(receiptReady&&!busy)setFile(e.dataTransfer.files[0]??null);}} className={`flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed px-4 py-3 ${dragActive?"border-[#D95D39] bg-[#FBECE7]":"border-[#DFD5C6] bg-[#FAF7F2]/60"}`}>
          <span className="flex items-center gap-2 font-semibold text-[#5C5248]">
            <FileUp className="h-4 w-4" />
            Attach / replace receipt
          </span><span className="rounded-lg border border-[#E7DDD0] bg-white px-3 py-2 text-base font-semibold">Browse</span></div>
            <input
              ref={receiptInput}
              aria-label="Transaction receipt"
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              disabled={busy || !receiptReady}
              className="hidden"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          {file && (
            <p className="mt-2 break-all text-base text-[#6E6358]">
              Selected: {file.name}. The previous link remains in correction
              history.
            </p>
          )}
        </div>}
        {error && <Notice error>{error}</Notice>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={inline ? "min-h-14 w-full rounded-xl bg-gradient-to-r from-[#D65432] to-[#E96D45] px-4 py-3 text-lg font-bold text-white shadow-[0_5px_14px_#D6543230] transition hover:brightness-95 disabled:opacity-50" : primaryClass} disabled={busy || !mainAccounts.length}>
            {busy ? "Checking transaction…" : reviewOnly ? "Use this transaction" : "Save transaction"}
          </button>
          {(!inline || initial) && <button
            type="button"
            className={secondaryClass}
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>}
        </div>
      </form>
    </Container>
    {addingPerson&&onAddReceivable&&<ReceivableDialog date={draft.date} requireBalance={draft.kind==="settlement"} existing={accounts} onSave={account=>{onAddReceivable(account);setDraft({...draft,toAccountId:account.id});}} onClose={()=>setAddingPerson(false)}/>}
    </>
  );
}
