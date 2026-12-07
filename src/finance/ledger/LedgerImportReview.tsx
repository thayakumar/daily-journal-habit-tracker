import {useState} from "react";
import {ArrowLeft,Check,Pencil,Trash2} from "lucide-react";
import {localDate,uid} from "../../workspace/model";
import {inputClass,primaryClass,secondaryClass} from "../../workspace/ui";
import type {ImportRow} from "../statement-import";
import {LedgerTransactionDialog,TRANSACTION_NAMES} from "./LedgerTransactionDialog";
import {bulkTransactionActions,sameImportedTransaction} from "./bulk-transactions";
import {categoryAppearance} from "./category-style";
import {Notice} from "./LedgerPrimitives";
import {moneyMinor,parseMoneyMinor,type FinanceLedger,type LedgerAccount,type TransactionDraft,type TransactionKind} from "./model";
import type {LedgerAction} from "./actions";

type ReviewRow={id:string;draft:TransactionDraft;selected:boolean;reviewed:boolean;warning:string};
export function LedgerImportReview({rows,ledger,choices,defaultAccountId,start,end,commitmentIds,onSave,onComplete,onBack}:{rows:ImportRow[];ledger:FinanceLedger;choices:FinanceLedger;defaultAccountId:string;start:string;end:string;commitmentIds:string[];onSave:(actions:LedgerAction[])=>void;onComplete:(count:number)=>void;onBack:()=>void}){
 const [items,setItems]=useState<ReviewRow[]>(()=>rows.map(r=>{const id=uid();return {id,draft:{id,requestId:`statement:${id}`,kind:"expense",date:r.date,description:r.item,amountMinor:parseMoneyMinor(r.amount||"0"),accountId:defaultAccountId,categoryId:"",status:"posted",balanceMode:"apply",receiptName:"Bulk screenshot import · reviewed",receiptUrl:""},selected:false,reviewed:false,warning:r.warning};}));
 const [people,setPeople]=useState<LedgerAccount[]>([]),[editing,setEditing]=useState<string>(),[error,setError]=useState(""),[allowDuplicates,setAllowDuplicates]=useState(false);
 const available={...choices,accounts:[...choices.accounts,...people.filter(p=>!choices.accounts.some(a=>a.id===p.id))]};
 const selected=items.filter(r=>r.selected),active=items.find(r=>r.id===editing);
 function preview(exclude?:string){
  const drafts=items.filter(r=>r.id!==exclude&&r.selected&&r.reviewed).map(r=>r.draft);
  return bulkTransactionActions(ledger,available,drafts,start,end,localDate()).ledger;
 }
 // Use previous staged transactions for new receivables and original purchases.
 // Invalidated prior rows stay editable; final import still validates the entire batch.
 let editorLedger=available;
 if(active){try{const staged=preview(active.id);editorLedger={...available,...staged,accounts:[...staged.accounts,...available.accounts.filter(a=>!staged.accounts.some(s=>s.id===a.id))],categories:available.categories,budgets:available.budgets,occurrences:available.occurrences};}catch{/* Show the base choices so a broken batch can be corrected. */}}
 function changeType(row:ReviewRow,kind:TransactionKind){
  const d=row.draft;const draft:TransactionDraft={id:d.id,requestId:d.requestId,kind,date:d.date,description:d.description,amountMinor:d.amountMinor,accountId:d.accountId,status:"posted",balanceMode:"apply",receiptName:d.receiptName,receiptUrl:d.receiptUrl};
  setItems(v=>v.map(r=>r.id===row.id?{...r,draft,reviewed:false}:r));setError("");setAllowDuplicates(false);setEditing(row.id);
 }
 const duplicateRows=selected.filter(r=>ledger.transactions.some(t=>t.status==="posted"&&sameImportedTransaction(r.draft,t.draft))||selected.some(other=>sameImportedTransaction(r.draft,other.draft)));
 function importAll(){try{
  if(!selected.length)throw Error("Select at least one transaction.");
  if(selected.some(r=>!r.reviewed))throw Error("Review the fields for every selected row first.");
  if(duplicateRows.length&&!allowDuplicates)throw Error("Possible duplicates found. Confirm they are separate transactions or deselect them.");
  const {actions}=bulkTransactionActions(ledger,available,selected.map(r=>r.draft),start,end,localDate());
  onSave(actions);onComplete(selected.length);
 }catch(e){setError(e instanceof Error?e.message:"Could not import these transactions.");}}
 return <div className="space-y-4">
  <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-lg font-bold">{items.length} transactions to review</p><button type="button" className={secondaryClass} onClick={onBack}><ArrowLeft className="mr-2 inline h-4 w-4"/>Change source</button></div>
  <p className="text-base text-[#6E6358]">Choose each type and review its fields. Nothing is saved until you import.</p>
  {items.map((r,i)=>{const d=r.draft,c=available.categories.find(c=>c.id===d.categoryId),appearance=c?categoryAppearance(c):undefined;return <section aria-label={`Imported transaction ${i+1}`} key={r.id} className={`rounded-2xl border p-4 ${r.selected?"border-teal-500 bg-teal-50/40":"border-[#E7DDD0] bg-white"}`}>
   <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="text-base font-semibold text-[#6E6358]">{d.date||"Choose date"}</p><h3 className="break-words text-lg font-bold">{d.description}</h3></div><p className="text-xl font-bold">{moneyMinor(d.amountMinor)}</p></div>
   <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="block text-base font-bold">Transaction type<select aria-label={`Transaction type · row ${i+1}`} className={`${inputClass} mt-2`} value={d.kind} onChange={e=>changeType(r,e.target.value as TransactionKind)}>{Object.entries(TRANSACTION_NAMES).filter(([k])=>!["debt_drawdown","asset_sale"].includes(k)).map(([k,name])=><option key={k} value={k}>{name}</option>)}</select></label>
   <div className="flex flex-wrap items-center gap-2 sm:pt-7"><span className="text-base font-semibold">{available.accounts.find(a=>a.id===d.accountId)?.name||"Choose account"}</span>{c&&appearance&&<span className="rounded-lg px-3 py-1 text-base font-bold" style={{backgroundColor:`${appearance.color}16`,color:appearance.color}}>{appearance.emoji} {c.name}</span>}</div></div>
   {!r.reviewed&&/incoming/i.test(r.warning)&&<p className="mt-3 text-base font-semibold text-amber-800">Incoming money detected—choose the correct type.</p>}
   {!r.reviewed&&/Date missing|Multiple amounts/.test(r.warning)&&<p className="mt-2 text-base text-amber-800">Check the extracted date and amount.</p>}
   {duplicateRows.some(x=>x.id===r.id)&&<p className="mt-2 text-base font-semibold text-amber-800">Possible duplicate</p>}
   <div className="mt-4 flex flex-wrap items-center justify-end gap-3"><span className={`mr-auto text-base font-bold ${r.reviewed?"text-teal-800":"text-amber-800"}`}>{r.reviewed?"Reviewed":"Needs review"}</span><button type="button" className={`${secondaryClass} border-indigo-200 bg-indigo-50 text-indigo-800`} aria-label={`Review fields · row ${i+1}`} onClick={()=>{setEditing(r.id);setError("");}}><Pencil className="mr-2 inline h-4 w-4"/>Review fields</button>
   <button type="button" role="checkbox" aria-label={`Import row ${i+1}`} aria-checked={r.selected} onClick={()=>{setItems(v=>v.map(x=>x.id===r.id?{...x,selected:!x.selected}:x));setError("");}} className={`flex h-14 w-14 items-center justify-center rounded-full border-2 ${r.selected?"border-teal-700 bg-teal-700 text-white":"border-[#C7B8A5] bg-white text-[#8C8073]"}`}><Check className="h-7 w-7" strokeWidth={3}/></button>
   <button type="button" aria-label={`Delete import row ${i+1}`} onClick={()=>{setItems(v=>v.filter(x=>x.id!==r.id));setError("");}} className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-red-200 bg-red-50 text-red-700"><Trash2 className="h-6 w-6"/></button></div>
  </section>;})}
  {!!duplicateRows.length&&<label className="flex items-center gap-3 text-base font-semibold"><input className="h-6 w-6 accent-teal-700" type="checkbox" checked={allowDuplicates} onChange={e=>setAllowDuplicates(e.target.checked)}/>These are separate transactions</label>}
  {error&&<Notice error>{error}</Notice>}
  <div className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-[#E7DDD0] bg-white py-4"><span className="text-base font-semibold">{selected.length} selected</span><button type="button" className={primaryClass} disabled={!selected.length} onClick={importAll}>Import {selected.length} transactions</button></div>
  {active&&<LedgerTransactionDialog key={`${active.id}:${active.draft.kind}`} inline modal reviewOnly ledger={editorLedger} initial={active.draft} start={start} end={end} commitmentIds={commitmentIds} onAddReceivable={person=>setPeople(v=>[...v,person])} onClose={()=>setEditing(undefined)} onSave={draft=>{
   // Keep the original request ID across review/retry, rather than minting one per dialog.
   const stable={...draft,id:active.id,requestId:active.draft.requestId};
   const others=items.filter(r=>r.id!==active.id&&r.selected&&r.reviewed).map(r=>r.draft);
   bulkTransactionActions(ledger,available,[...others,stable],start,end,localDate());
   setItems(v=>v.map(r=>r.id===active.id?{...r,draft:stable,reviewed:true,selected:true}:r));setEditing(undefined);setError("");setAllowDuplicates(false);
  }}/> }
 </div>;
}
