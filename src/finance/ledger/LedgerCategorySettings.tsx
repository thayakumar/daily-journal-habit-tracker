import { useState } from "react";
import { Pencil,Plus,Search,Trash2 } from "lucide-react";
import { categoryAppearance } from "./category-style";
import type { LedgerCategory } from "./model";
export function LedgerCategorySettings({categories,onAdd,onEdit,onDelete}:{categories:LedgerCategory[];onAdd:()=>void;onEdit:(id:string)=>void;onDelete:(id:string)=>void}){
 const [search,setSearch]=useState("");
 const shown=categories.filter(c=>c.name.toLowerCase().includes(search.trim().toLowerCase()));
 function cards(rows:LedgerCategory[]){return <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))] gap-4">{rows.map(c=>{const {color,emoji}=categoryAppearance(c);return <div key={c.id} className="relative flex min-w-0 flex-col overflow-hidden rounded-xl border bg-white shadow-[0_3px_12px_#30251A08]" style={{borderColor:`${color}35`}}>
 <div className="h-1.5" style={{backgroundColor:color}}/>
 <div className="flex flex-1 items-center gap-3 p-4" style={{background:`linear-gradient(120deg,${color}12,transparent)`}}>
 <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border bg-white text-3xl" style={{borderColor:`${color}30`}}>{emoji}</span>
 <div className="min-w-0"><h4 className="whitespace-normal text-lg font-bold leading-snug text-[#24201D] [overflow-wrap:anywhere]">{c.name}</h4><span className="mt-1 inline-block text-base font-semibold" style={{color}}>{c.archived?"Archived":c.kind==="income"?"Income":"Expense"}</span></div>
 </div>
 <div className="flex items-center gap-2 border-t border-[#EEE7DD] p-3"><button type="button" aria-label="Edit / archive" onClick={()=>onEdit(c.id)} className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-base font-bold transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2" style={{backgroundColor:`${color}14`,borderColor:`${color}35`,color}}><Pencil className="h-4 w-4 shrink-0"/>Edit category</button><button type="button" aria-label="Delete unused" title={`Delete ${c.name}`} onClick={()=>onDelete(c.id)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-700 transition hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-offset-2"><Trash2 className="h-5 w-5"/></button></div>
 </div>;})}</div>;}
 return <section className="space-y-6" aria-label="Category settings"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><label className="relative block w-full sm:max-w-sm"><Search aria-hidden="true" className="absolute left-3.5 top-3.5 h-5 w-5 text-[#827468]"/><input aria-label="Search categories" placeholder="Find a category" value={search} onChange={e=>setSearch(e.target.value)} className="h-12 w-full rounded-xl border border-[#DFD5C6] bg-white pl-11 pr-4 text-base outline-none focus:border-[#D95D39] focus:ring-4 focus:ring-[#FBECE7]"/></label><button type="button" onClick={onAdd} className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#D65432] px-5 py-3 text-base font-bold text-white shadow-[0_4px_10px_#D6543225] transition hover:bg-[#BC4023] focus-visible:outline-2 focus-visible:outline-offset-2"><Plus className="h-5 w-5"/>Add category</button></div>
 {(["expense","income"] as const).map(kind=>{const rows=shown.filter(c=>c.kind===kind&&!c.archived);return rows.length?<section key={kind} className="space-y-3"><h3 className="text-xl font-bold text-[#332B25]">{kind==="expense"?"Expense categories":"Income categories"}</h3>{cards(rows)}</section>:null;})}
 {shown.some(c=>c.archived)&&<details className="space-y-3"><summary className="cursor-pointer text-base font-bold text-[#6E6358]">Archived categories</summary>{cards(shown.filter(c=>c.archived))}</details>}
 {!shown.length&&<p className="rounded-xl border border-dashed border-[#DFD5C6] p-6 text-base text-[#6E6358]">No categories found.</p>}
 </section>;
}
