import { useState } from "react";
import { FileUp } from "lucide-react";
import { Field, inputClass, primaryClass } from "../../workspace/ui";
import { localDate, uid } from "../../workspace/model";
import { uploadFinanceReceipt } from "../../lib/sheets-api";
import { parseMoneyMinor, moneyMinor, type FinanceLedger, type TransactionDraft } from "./model";
import { MoneyField, SelectField, Notice } from "./LedgerPrimitives";
import { occurrenceResult } from "./calculations";

export function QuickEntry({ ledger, commitmentIds, budgetSuggestions, start, end, receiptReady, financeResetId, onSave }: {
  ledger: FinanceLedger;
  commitmentIds: string[];
  budgetSuggestions: Record<string, string>;
  start: string;
  end: string;
  receiptReady: boolean;
  financeResetId?: string;
  onSave: (draft: TransactionDraft) => void;
}) {
  const [kind, setKind] = useState<"expense" | "income">("expense");
  const [date, setDate] = useState(() => localDate() >= start && localDate() <= end ? localDate() : start);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState(() => ledger.accounts.find(a => !a.closedOn && /mae/i.test(a.name))?.id ?? ledger.accounts.find(a => !a.closedOn)?.id ?? "");
  const [categoryId, setCategoryId] = useState("");
  const [budgetId, setBudgetId] = useState("");
  const [occurrenceId, setOccurrenceId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const categories = ledger.categories.filter(c => !c.archived && c.kind === kind);
  const commitment = kind === "expense" && categories.find(c => c.id === categoryId)?.name.toLowerCase() === "commitments";
  const commitments = ledger.occurrences.filter(o => o.kind === "expense" && o.state === "scheduled" && commitmentIds.includes(o.id));
  const budgets = ledger.budgets.filter(b => !b.archived && b.start <= date && b.end >= date);
  return <section className="rounded-2xl border border-[#E7DDD0] bg-gradient-to-br from-[#FFF4E9] to-white p-4 sm:p-6">
    <h3 className="text-2xl font-bold text-[#B84E30]">Quick expense / income</h3>
    <p className="mt-1 mb-4 text-sm text-[#6E6358]">Record money in or out here. Your history and balances update as soon as you save.</p>
    <form className="space-y-4" onSubmit={async e => {
      e.preventDefault();
      const form = e.currentTarget;
      if (busy) return;
      setBusy(true); setError(""); setNotice("");
      try {
        if (date < start || date > end) throw Error("Choose a date within the selected salary cycle, or switch cycles first.");
        if (commitment && !commitments.some(o => o.id === occurrenceId)) throw Error("Choose the commitment you paid from Monthly Budget.");
        if (!categories.some(c => c.id === categoryId)) throw Error("Choose a current category.");
        if (budgetId && !budgets.some(b => b.id === budgetId)) throw Error("Choose a spending limit valid for this date, or choose outside spending limits.");
        const draft: TransactionDraft = { id: uid(), requestId: uid(), kind, date, description: description.trim(), amountMinor: parseMoneyMinor(amount), accountId, categoryId, budgetId: kind === "expense" && !commitment ? budgetId || undefined : undefined, occurrenceId: commitment ? occurrenceId : undefined, status: "posted", balanceMode: "apply" };
        if (draft.amountMinor <= 0) throw Error("Enter an amount greater than RM0.00.");
        if (file) {
          if (!receiptReady) throw Error("Receipt uploads are unavailable while the cloud connection is offline.");
          Object.assign(draft, await uploadFinanceReceipt(file, financeResetId));
        }
        onSave(draft);
        setAmount(""); setDescription(""); setOccurrenceId(""); setFile(null);
        const receiptInput = form.querySelector<HTMLInputElement>('input[type="file"]');
        if (receiptInput) receiptInput.value = "";
        setNotice(`${kind === "income" ? "Income" : "Expense"} saved. Your history and balances are updated.`);
      } catch (err) { setError(err instanceof Error ? err.message : "Could not save."); }
      finally { setBusy(false); }
    }}>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <SelectField label="Money in / out" value={kind} options={[{id:"expense",name:"Expense · money out"},{id:"income",name:"Income · money in"}]} onChange={v => { setKind(v as "expense" | "income"); setCategoryId(""); setOccurrenceId(""); setBudgetId(""); setNotice(""); }} />
        <Field label="Date"><input aria-label="Quick transaction date" className={inputClass} type="date" required max={localDate()} value={date} onChange={e=>setDate(e.target.value)} /></Field>
        <MoneyField label="Amount (RM)" value={amount} onChange={setAmount} hint={kind === "income" ? "Salary, gifts, petty cash and RM0.01 hibah / interest are supported." : undefined} />
        <Field label={kind === "income" ? "Income description" : "Expense item"}><input aria-label="Quick description" className={inputClass} required maxLength={500} placeholder={kind === "income" ? "Salary, hibah, gift…" : "What did you pay for?"} value={description} onChange={e=>setDescription(e.target.value)} /></Field>
        <SelectField label={kind === "income" ? "Receive into" : "Pay from"} value={accountId} onChange={setAccountId} options={ledger.accounts.filter(a=>!a.closedOn)} />
        <SelectField label={kind === "income" ? "Income category" : "Expense category"} value={categoryId} options={categories} onChange={v=>{setCategoryId(v);setOccurrenceId("");setBudgetId(budgets.some(b=>b.id===budgetSuggestions[v]) ? budgetSuggestions[v] : "");}} />
        {commitment ? <SelectField label="Which monthly commitment?" value={occurrenceId} options={commitments.map(o=>({id:o.id,name:`${o.name} · outstanding ${moneyMinor(occurrenceResult(ledger,o.id).outstandingMinor)}`}))} onChange={v=>{setOccurrenceId(v);const o=commitments.find(x=>x.id===v);if(o){setDescription(o.name);setAmount((occurrenceResult(ledger,o.id).outstandingMinor/100).toFixed(2));}}} /> : kind === "expense" && <SelectField label="Count against spending limit (optional)" value={budgetId} onChange={setBudgetId} options={budgets} required={false} empty="Outside spending limits · still counted as spending" />}
      </div>
      {kind === "expense" && !commitment && <p className="text-xs text-[#6E6358]">A spending limit tracks how much is left from a Monthly Budget envelope or an extra limit you created. It is separate from the bank you pay with. Leave it blank for purchases outside those limits.</p>}
      {commitment && <Notice>{commitments.length ? "This records an actual payment against the selected commitment. It does not also use your everyday spending limit. Change the suggested amount if you paid only part." : "Add a commitment in Monthly Budget for this salary cycle first."}</Notice>}
      <label className="flex flex-wrap gap-2 items-center text-sm font-semibold"><FileUp className="h-4 w-4" />Attach receipt (optional)<input aria-label="Quick receipt" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={busy || !receiptReady} onChange={e=>setFile(e.target.files?.[0] ?? null)} className="max-w-full text-xs" /></label>
      {error && <Notice error>{error}</Notice>}{notice && <Notice>{notice}</Notice>}
      <button type="submit" className={primaryClass} disabled={busy || !ledger.accounts.length}>{busy ? "Saving…" : kind === "income" ? "Save income" : "Save expense"}</button>
    </form>
  </section>;
}
