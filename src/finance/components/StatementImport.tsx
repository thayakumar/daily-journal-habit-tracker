import { NumberInput } from "../../workspace/NumberInput";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Dialog } from "../../workspace/Dialog";
import {
  Field,
  inputClass,
  primaryClass,
  secondaryClass,
} from "../../workspace/ui";
import { localDate, uid, type FinanceExpense } from "../../workspace/model";
import {
  parseStatementForCycle,
  duplicateExpense,
  type ImportRow,
  type StatementExpense,
} from "../statement-import";
import type { FinanceCycle } from "../planning";
import { Category } from "../types";
import { Check, Trash2, Upload, FileText, ArrowLeft } from "lucide-react";
export function StatementImport({
  cycle,
  existing,
  onSave,
  categoryOptions = Object.values(Category),
  commitments = [],
  settings,
  triggerLabel = "Import screenshot / pasted text",
  renderReview,
}: {
  cycle: FinanceCycle;
  existing: FinanceExpense[];
  onSave: (rows: StatementExpense[]) => void;
  categoryOptions?: string[];
  commitments?: { id: string; name: string }[];
  settings?: ReactNode;
  triggerLabel?: string;
  renderReview?: (rows: ImportRow[], complete: (count: number) => void, back: () => void) => ReactNode;
}) {
  function reviewRows(value: string) {
    const fallback = categoryOptions.find(c => /^(unknown|other expense)$/i.test(c)) ?? categoryOptions[0] ?? "";
    return parseStatementForCycle(value, cycle).map(r => ({ ...r, category: categoryOptions.includes(r.category) ? r.category : fallback }));
  }
  const [open, setOpen] = useState(false),
    [text, setText] = useState(""),
    [rows, setRows] = useState<ImportRow[]>([]),
    [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [allowDuplicates,setAllowDuplicates]=useState(false);
  const [source,setSource]=useState<"image"|"text">("image");
  const generation = useRef(0);
  const alive = useRef(true),
    worker = useRef<{ terminate: () => Promise<unknown> } | null>(null);
  const existingKeys = useMemo(
    () =>
      new Set(
        existing.map(
          (e) =>
            `${e.date}|${Math.round(e.amount * 100)}|${e.item.trim().toLowerCase()}`,
        ),
      ),
    [existing],
  );
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      void worker.current?.terminate();
    };
  }, []);
  async function scan(file: File) {
    if (!file.type.startsWith("image/") || file.size > 12 * 1024 * 1024) {
      setError("Choose a PNG, JPEG or WebP image up to 12 MB.");
      return;
    }
    const request = ++generation.current;
    setBusy(true);
    setError("");
    setStatus("Preparing screenshot…");
    setRows([]);
    let activeWorker: { terminate: () => Promise<unknown> } | null = null;
    try {
      const { createWorker } = await import("tesseract.js");
      const w = await createWorker("eng", 1, {
        logger: (m) => {
          if (alive.current && generation.current === request)
            setStatus(m.status === "recognizing text" ? `Reading screenshot ${Math.round((m.progress ?? 0) * 100)}%` : "Preparing screenshot…");
        },
      });
      activeWorker = w;
      worker.current = w;
      if (!alive.current || generation.current !== request) {
        return;
      }
      const result = await w.recognize(file);
      if (alive.current && generation.current === request) {
        setText(result.data.text);
        setRows(reviewRows(result.data.text));
        setStatus("");
      }
    } catch (e) {
      if (alive.current && generation.current === request)
        setError(
          e instanceof Error
            ? e.message
            : "OCR failed. Try pasting the transaction text instead.",
        );
    } finally {
      if (activeWorker) {
        try {
          await activeWorker.terminate();
        } catch {
          /* Ignore worker teardown errors. */
        }
        if (worker.current === activeWorker) worker.current = null;
      }
      if (alive.current && generation.current === request) setBusy(false);
    }
  }
  function edit(id: string, key: keyof ImportRow, value: string | boolean) {
    setRows((r) => r.map((x) => (x.id === id ? { ...x, [key]: value } : x)));
    setError("");
  }
  function save() {
    const chosen = rows.filter((r) => r.selected),
      today = localDate(),
      batch: StatementExpense[] = [];
    if (!chosen.length) {
      setError("Select the transactions to import.");
      return;
    }
    for (const r of chosen) {
      if (!categoryOptions.includes(r.category)) { setError("A category changed or was archived. Choose a current category for every selected row."); return; }
      if (r.category.toLowerCase() === "commitments" && !commitments.some(c => c.id === r.commitmentId)) { setError("Choose the monthly commitment for each Commitments row."); return; }
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(r.date) ||
        !Number.isFinite(Date.parse(r.date)) ||
        new Date(r.date + "T12:00Z").toISOString().slice(0, 10) !== r.date ||
        r.date < cycle.start ||
        r.date > cycle.end ||
        r.date > today ||
        !r.item.trim() ||
        !Number.isFinite(Number(r.amount)) ||
        Number(r.amount) <= 0
      ) {
        setError(
          "Check the date, description and amount on each selected row.",
        );
        return;
      }
      if(/incoming/i.test(r.warning)){setError('This row may be income, a transfer or a refund. Unselect it and record it with the correct transaction type.');return;}
      if (!allowDuplicates && duplicateExpense(r, [...existing, ...batch])) {
        setError(
          `Possible duplicate: ${r.item} on ${r.date}. Mark “These are separate purchases” if both are correct.`,
        );
        return;
      }
      batch.push({
        id: uid(),
        date: r.date,
        item: r.item.trim(),
        amount: Math.round(Number(r.amount) * 100) / 100,
        category: r.category,
        commitmentId: r.category.toLowerCase() === "commitments" ? r.commitmentId : undefined,
        receiptName: "Bulk screenshot import · reviewed",
        receiptUrl: "",
        createdAt: new Date().toISOString(),
      });
    }
    try{onSave(batch);}catch(e){setError(e instanceof Error?e.message:'Could not import these transactions.');return;}
    setOpen(false);
    setRows([]);
    setText("");
    setStatus(`Imported ${batch.length} expenses.`);
  }
  const keys=rows.map(r=>`${r.date}|${Math.round(Number(r.amount||0)*100)}|${r.item.trim().toLowerCase()}`);
  const hasDuplicates=keys.some((key,i)=>existingKeys.has(key)||keys.indexOf(key)!==i);
  const selected=rows.filter(r=>r.selected).length;
  const dateLabel=(date:string)=>new Date(date+"T12:00:00").toLocaleDateString("en-MY",{day:"numeric",month:"short",year:"numeric"});
  return <>
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className={triggerLabel === "Bulk Upload" ? "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-teal-700 bg-teal-700 px-5 py-3 text-base font-bold text-white shadow-md transition hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2" : secondaryClass} onClick={()=>{setOpen(true);setError("");}}><Upload className="h-5 w-5" />{triggerLabel}</button>
      {status&&!open&&<p role="status" className="text-base text-[#356651]">{status}</p>}
    </div>
    {open&&<Dialog wide title="Import transactions" onClose={()=>{generation.current++;void worker.current?.terminate();worker.current=null;setBusy(false);setOpen(false);}}>
      <div className="space-y-5 [&_label]:text-base [&_input]:text-base [&_select]:text-base [&_textarea]:text-base [&_button]:text-base">
        <p className="text-base text-[#6E6358]">{dateLabel(cycle.start)} – {dateLabel(cycle.end)}</p>
        {!rows.length&&settings}
        {!rows.length ? <>
          <div role="tablist" aria-label="Import source" className="flex gap-2 border-b border-[#E7DDD0]">
            {(["image","text"] as const).map(value=><button type="button" role="tab" aria-selected={source===value} key={value} onClick={()=>setSource(value)} className={`inline-flex min-h-12 items-center gap-2 border-b-2 px-4 py-2 text-base font-semibold ${source===value?"border-[#D95D39] text-[#A83E20]":"border-transparent text-[#6E6358]"}`}>{value==="image"?<Upload className="h-5 w-5" />:<FileText className="h-5 w-5" />}{value==="image"?"Screenshot":"Paste text"}</button>)}
          </div>
          {source==="image" ? <label className="flex min-h-40 cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-[#D9C9B7] bg-[#FAF7F2] p-6 text-center text-base font-semibold text-[#5C5248]">
            <Upload className="h-8 w-8 text-[#D95D39]" />{busy?"Reading screenshot…":"Choose a screenshot"}
            <input aria-label="Transaction screenshot" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} className="sr-only" onChange={e=>{const file=e.target.files?.[0];if(file)void scan(file);e.target.value="";}} />
          </label> : <>
            <Field label="Transaction text"><textarea aria-label="Transaction text" className={inputClass} rows={7} placeholder="Paste your bank transactions here…" disabled={busy} value={text} onChange={e=>setText(e.target.value)} /></Field>
            <button type="button" className={primaryClass} disabled={busy||!text.trim()} onClick={()=>{const parsed=reviewRows(text);setRows(parsed);setError(parsed.length?"":"No transactions found. Check the pasted text.");}}>Review transactions</button>
          </>}
          {busy&&status&&<p role="status" className="text-base text-[#6E6358]">{status}</p>}
        </> : renderReview ? renderReview(rows, count=>{setOpen(false);setRows([]);setText("");setStatus(`Imported ${count} transactions.`);}, ()=>{setRows([]);setStatus("");}) : <>
          <div className="flex items-center justify-between gap-3"><p className="text-lg font-semibold">{rows.length} transactions</p><button type="button" className="inline-flex min-h-11 items-center gap-2 text-base font-semibold text-[#6E6358]" onClick={()=>{setRows([]);setStatus("");}}><ArrowLeft className="h-4 w-4" />Change source</button></div>
          <div className="space-y-4">{rows.map((r,i)=>{
            const warning=r.warning.split(" · ").filter(part=>part!=="Check date, description and debit amount").join(" · ");
            const duplicate=existingKeys.has(keys[i])||keys.indexOf(keys[i])!==i;
            return <section key={r.id} className={`rounded-2xl border p-4 ${r.selected?"border-[#E1A58F] bg-[#FFF9F5]":"border-[#E7DDD0] bg-white"}`}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Date"><input aria-label={`Date · row ${i+1}`} className={inputClass} type="date" value={r.date} onChange={e=>edit(r.id,"date",e.target.value)} /></Field>
                <Field label="Amount (RM)"><NumberInput aria-label={`Amount · row ${i+1}`} className={inputClass} inputMode="decimal" type="number" min="0.01" step="0.01" value={r.amount} onChange={e=>edit(r.id,"amount",e.target.value)} /></Field>
                <div className="sm:col-span-2"><Field label="Description"><input aria-label={`Description · row ${i+1}`} className={inputClass} value={r.item} onChange={e=>edit(r.id,"item",e.target.value)} /></Field></div>
                <div className="sm:col-span-2"><Field label="Category"><select aria-label={`Category · row ${i+1}`} className={inputClass} value={r.category} onChange={e=>edit(r.id,"category",e.target.value)}><option value="">Choose category</option>{categoryOptions.map(c=><option key={c}>{c}</option>)}</select></Field></div>
                {r.category.toLowerCase()==="commitments"&&<div className="sm:col-span-2"><Field label="Commitment"><select aria-label={`Commitment · row ${i+1}`} className={inputClass} value={r.commitmentId??""} onChange={e=>edit(r.id,"commitmentId",e.target.value)}><option value="">Choose commitment</option>{commitments.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></Field></div>}
              </div>
              {(warning||duplicate)&&<p className="mt-3 text-base text-amber-800">{[warning,duplicate?"Possible duplicate":""].filter(Boolean).join(" · ")}</p>}
              <div className="mt-4 flex items-center justify-end gap-3">
                <button type="button" role="checkbox" aria-label={`Import row ${i+1}`} aria-checked={r.selected} onClick={()=>edit(r.id,"selected",!r.selected)} className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D95D39] ${r.selected?"border-[#D95D39] bg-[#D95D39] text-white shadow-sm":"border-[#C7B8A5] bg-white text-[#8C8073] hover:border-[#D95D39]"}`}><Check className="h-7 w-7" strokeWidth={3} /></button>
                <button type="button" aria-label={`Delete import row ${i+1}`} onClick={()=>{setRows(current=>current.filter(row=>row.id!==r.id));setError("");}} className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 border-red-200 bg-red-50 text-red-700 hover:border-red-400 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-red-600"><Trash2 className="h-6 w-6" /></button>
              </div>
            </section>;
          })}</div>
          {hasDuplicates&&<label className="flex items-center gap-3 text-base"><input className="h-6 w-6 shrink-0 accent-[#D95D39]" type="checkbox" checked={allowDuplicates} onChange={e=>setAllowDuplicates(e.target.checked)} />These are separate purchases</label>}
        </>}
        {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-base text-red-800">{error}</p>}
        {!!rows.length&&!renderReview&&<div className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-[#E7DDD0] bg-white py-4"><span className="text-base text-[#6E6358]">{selected} selected</span><button type="button" className={primaryClass} disabled={busy||!selected} onClick={save}>Import {selected} transactions</button></div>}
      </div>
    </Dialog>}
  </>;
}
