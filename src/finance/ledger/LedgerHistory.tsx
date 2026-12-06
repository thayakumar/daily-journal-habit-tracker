import { useState } from "react";
import { Search, RefreshCw, FileText, Pencil, RotateCcw, Receipt, Trash2 } from "lucide-react";
import type { FinanceLedger, TransactionDraft } from "./model";
import { moneyMinor } from "./model";
import { TRANSACTION_NAMES } from "./LedgerTransactionDialog";
import { categoryAppearance } from "./category-style";

export function LedgerHistory({ ledger, start, end, onEdit, onReverse, onReceipt, onSync, onDelete }: {
  ledger: FinanceLedger; start: string; end: string;
  onEdit: (draft: TransactionDraft) => void;
  onReverse: (id: string, restore: boolean) => void;
  onReceipt: (url: string) => void;
  onSync?: () => void;
  onDelete:(id:string)=>void;
}) {
  const [search,setSearch]=useState("");
  const [category,setCategory]=useState("");
  const [type,setType]=useState("");
  const [outside,setOutside]=useState(false);
  const rows=ledger.transactions.filter(t=>(outside || (t.date>=start&&t.date<=end))&&(!type||t.kind===type)&&(!category||t.allocations.some(a=>a.categoryId===category))&&`${t.description} ${t.allocations.map(a=>ledger.categories.find(c=>c.id===a.categoryId)?.name??"").join(" ")}`.toLowerCase().includes(search.toLowerCase())).sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt));
  return <section id="expense-history-root" className="clay-card min-w-0 space-y-4 rounded-2xl p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE8DC] pb-4">
      <div><h2 className="font-display text-xl font-bold text-[#24201D]">Expense History Log</h2><p className="mt-1 text-base text-[#6E6358]">Expenses and income · updates as soon as you save</p></div>
      {onSync&&<button type="button" onClick={onSync} className="flex min-h-11 items-center gap-2 rounded-xl border border-indigo-700 bg-indigo-700 px-4 py-2.5 text-base font-bold text-white shadow-md transition hover:bg-indigo-800"><RefreshCw className="h-4 w-4" />Sync transactions</button>}
    </div>
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(140px,0.6fr)]">
      <div className="relative min-w-0"><Search className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-[#6E6358]" /><input aria-label="Search ledger transactions" placeholder="Search by item or category…" value={search} onChange={e=>setSearch(e.target.value)} className="min-h-12 w-full min-w-0 rounded-xl border border-[#E7DDD0] bg-[#FAF7F2] py-2 pl-10 pr-3 text-base outline-none focus:border-[#D95D39]" /></div>
      <select aria-label="History category" value={category} onChange={e=>setCategory(e.target.value)} className="min-h-12 min-w-0 rounded-xl border border-[#E7DDD0] bg-[#FAF7F2] px-3 text-base"><option value="">All categories</option>{ledger.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <select aria-label="History transaction type" value={type} onChange={e=>setType(e.target.value)} className="min-h-11 min-w-0 rounded-xl border border-[#E7DDD0] bg-white px-3 text-base"><option value="">All transaction types</option>{Object.entries(TRANSACTION_NAMES).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>
      {ledger.transactions.some(t=>t.date<start||t.date>end)&&<label className="flex min-h-11 items-center gap-2 text-base"><input className="h-5 w-5 accent-[#D95D39]" type="checkbox" checked={outside} onChange={e=>setOutside(e.target.checked)} />Include other cycles</label>}
    </div>
    {!rows.length?<div className="rounded-xl border border-dashed border-[#EAE2D6] bg-[#FAF7F2] py-12 text-center text-[#6E6358]"><Receipt className="mx-auto mb-3 h-8 w-8" /><p className="text-base font-semibold">No transactions recorded</p><p className="mt-1 text-base">Record an entry using the form, or change your filters.</p></div>:<div data-horizontal-scroll className="max-w-full overflow-x-auto rounded-xl border border-[#EAE2D6]">
      <table className="w-full divide-y divide-[#EFE8DC] text-left text-base"><thead className="hidden bg-[#F0E6D9] text-base font-bold text-[#44382D] md:table-header-group"><tr>{["Date","Category","Item","Amount","Receipt / actions"].map(t=><th scope="col" className="px-4 py-3" key={t}>{t}</th>)}</tr></thead>
      <tbody className="divide-y divide-[#EFE8DC] bg-white">{rows.map(t=>{const names=t.allocations.map(a=>ledger.categories.find(c=>c.id===a.categoryId)?.name??"Other").join(", ")||TRANSACTION_NAMES[t.kind];const primary=ledger.categories.find(c=>c.id===t.allocations[0]?.categoryId);const {color,emoji}=categoryAppearance(primary??{name:names});return <tr key={t.id} style={{backgroundColor:`${color}09`}} className={`transition-colors hover:bg-[#FAF7F2]/70 ${t.status==="reversed"?"opacity-60":""}`}>
        <td className="hidden whitespace-nowrap px-4 py-4 font-semibold text-[#6E6358] md:table-cell">{t.date}</td>
        <td className="hidden px-4 py-4 md:table-cell"><span className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-base font-bold" style={{color,backgroundColor:`${color}18`,borderColor:`${color}40`}}><span aria-hidden="true" className="text-xl">{emoji}</span>{names}</span></td>
        <td className="px-3 py-4 md:px-4"><div className="flex items-start gap-2 md:block"><span aria-hidden="true" className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-2xl md:hidden" style={{backgroundColor:`${color}20`}}>{emoji}</span><div className="min-w-0"><p className="break-words text-lg font-bold text-[#24201D]">{t.description}</p><p className="mt-1 text-base font-semibold text-[#6E6358] md:hidden">{t.date}</p><p className="mt-1 text-base font-bold md:hidden" style={{color}}>{names}</p><p className="mt-1 text-base text-[#6E6358]">{TRANSACTION_NAMES[t.kind]}{t.status!=="posted"?` · ${t.status}`:""}</p><p className="mt-1 break-words text-base font-semibold text-[#6E6358] md:hidden">{[...new Set(t.postings.map(p=>ledger.accounts.find(a=>a.id===p.accountId)?.name??"Account"))].join(" → ")}</p><p className="mt-1 hidden break-words text-base text-[#6E6358] md:block">{t.postings.map(p=>`${ledger.accounts.find(a=>a.id===p.accountId)?.name??"Account"}: ${moneyMinor(p.deltaMinor)}`).join(" · ")}</p></div></div></td>
        <td className={`whitespace-nowrap px-3 py-4 text-lg font-bold tabular-nums ${t.kind==="income"?"text-[#356651]":"text-[#24201D]"}`}>{t.kind==="income"?"+":""}{moneyMinor(t.amountMinor)}</td>
        <td className="px-3 py-4"><div className="flex flex-wrap justify-end gap-2">{t.receiptUrl&&<button type="button" aria-label="Receipt" onClick={()=>onReceipt(t.receiptUrl!)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#F2C9BC] bg-[#FBECE7] px-3 text-base font-semibold text-[#A83E20]"><FileText className="h-5 w-5" /><span className="hidden lg:inline">View</span></button>}{t.status!=="reversed"&&<button type="button" aria-label="Edit" onClick={()=>onEdit(t.draft)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-blue-300 bg-blue-100 px-3 text-base font-bold text-blue-900 hover:bg-blue-200"><Pencil className="h-4 w-4" /><span className="hidden lg:inline">Edit</span></button>}<button type="button" aria-label={t.status==="reversed"?"Undo reversal":"Reverse"} onClick={()=>onReverse(t.id,t.status==="reversed")} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-rose-300 bg-rose-100 px-3 text-base font-bold text-rose-900 hover:bg-rose-200"><RotateCcw className="h-4 w-4" /><span className="hidden lg:inline">{t.status==="reversed"?"Restore":"Reverse"}</span></button><button type="button" aria-label="Permanently delete transaction" title="Permanently delete transaction" onClick={()=>onDelete(t.id)} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-rose-700 bg-rose-700 px-3 text-white hover:bg-rose-800"><Trash2 className="h-5 w-5"/></button></div></td>
      </tr>;})}</tbody></table>
    </div>}
  </section>;
}
