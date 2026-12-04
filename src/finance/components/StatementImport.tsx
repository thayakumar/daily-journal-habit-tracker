import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Dialog } from "../../workspace/Dialog";
import {
  Field,
  inputClass,
  parseNumberInput,
  primaryClass,
  secondaryClass,
} from "../../workspace/ui";
import { localDate, uid, type FinanceExpense } from "../../workspace/model";
import {
  parseStatement,
  duplicateExpense,
  type ImportRow,
  type StatementExpense,
} from "../statement-import";
import type { FinanceCycle } from "../planning";
import { Category } from "../types";
import { Check, Trash2 } from "lucide-react";
export function StatementImport({
  cycle,
  existing,
  onSave,
  categoryOptions = Object.values(Category),
  commitments = [],
  settings,
  triggerLabel = "Import screenshot / pasted text",
}: {
  cycle: FinanceCycle;
  existing: FinanceExpense[];
  onSave: (rows: StatementExpense[]) => void;
  categoryOptions?: string[];
  commitments?: { id: string; name: string }[];
  settings?: ReactNode;
  triggerLabel?: string;
}) {
  function reviewRows(value: string, selectedYear: number) {
    const fallback = categoryOptions.find(c => /^(unknown|other expense)$/i.test(c)) ?? categoryOptions[0] ?? "";
    return parseStatement(value, selectedYear).map(r => ({ ...r, category: categoryOptions.includes(r.category) ? r.category : fallback }));
  }
  const [open, setOpen] = useState(false),
    [text, setText] = useState(""),
    [rows, setRows] = useState<ImportRow[]>([]),
    [year, setYear] = useState(Number(cycle.end.slice(0, 4))),
    [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [allowDuplicates,setAllowDuplicates]=useState(false);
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
    setStatus("Loading OCR engine…");
    setRows([]);
    let activeWorker: { terminate: () => Promise<unknown> } | null = null;
    try {
      const { createWorker } = await import("tesseract.js");
      const w = await createWorker("eng", 1, {
        logger: (m) => {
          if (alive.current && generation.current === request)
            setStatus(`${m.status} ${Math.round((m.progress ?? 0) * 100)}%`);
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
        setRows(reviewRows(result.data.text, year));
        setStatus("Text extracted. Review every row before importing.");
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
      setError("Select the debit transactions you want to import.");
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
          "Every selected row needs a valid date within this cycle (up to today), description and positive amount.",
        );
        return;
      }
      if(/incoming/i.test(r.warning)){setError('This row may be income, a transfer or a refund. Unselect it and record it with the correct transaction type.');return;}
      if (!allowDuplicates && duplicateExpense(r, [...existing, ...batch])) {
        setError(
          `Possible duplicate: ${r.item} on ${r.date}. Review it and enable “Keep genuine repeated purchases” if it is a separate transaction.`,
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
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[#DFD5C6] bg-white px-5 py-3 text-base font-semibold text-[#3B342E] shadow-xs transition-colors hover:bg-[#FAF7F2]"
          onClick={() => {
            setOpen(true);
            setError("");
          }}
        >
          {triggerLabel}
        </button>
        {status && !open && (
          <p role="status" className="w-full text-xs font-medium text-emerald-700">
            {status}
          </p>
        )}
      </div>
      {open && (
        <Dialog
          wide
          title="Review screenshot transactions"
          onClose={() => {
            generation.current++;
            void worker.current?.terminate();
            worker.current = null;
            setBusy(false);
            setOpen(false);
          }}
        >
          <div className="[&_label]:text-base [&_input]:text-base [&_select]:text-base [&_textarea]:text-base [&_.text-xs]:text-base [&_.text-sm]:text-base">
          {settings}
          <p className="mb-4 text-sm text-[#62584E]">
            OCR runs in your browser. The screenshot is not uploaded or stored.
            OCR language files download on first use. Select only outgoing
            expenses; incoming payments and transfers between your own accounts
            should be excluded. Imported rows are labelled “Bulk screenshot
            import”.
          </p>
          <p className="mb-4 rounded-xl bg-[#FBECE7] p-3 text-sm text-[#A83E20]">
            Import into {cycle.start} → {cycle.end}. Switch salary cycle before
            importing a different period. Review any dates without a printed
            year, especially around New Year.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Transaction screenshot">
              <input
                aria-label="Transaction screenshot"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void scan(f);
                  e.target.value = "";
                }}
                className={inputClass}
              />
            </Field>
            <Field label="Year for dates without a year">
              <input
                className={inputClass}
                type="number"
                min={2000}
                max={2100}
                value={year}
                onChange={(e) => setYear(parseNumberInput(e.target.value, year))}
              />
            </Field>
          </div>
          <Field label="Extracted text (or paste transaction text)">
            <textarea
              className={`${inputClass} my-3`}
              rows={6}
              value={text}
              disabled={busy}
              onChange={(e) => setText(e.target.value)}
            />
          </Field>
          <button
            type="button"
            className={secondaryClass}
            disabled={busy || !text.trim()}
            onClick={() => {
              setRows(reviewRows(text, year));
              setError("");
            }}
          >
            Build review rows
          </button>
          {busy && (
            <p role="status" className="my-3 text-sm">
              {status}
            </p>
          )}
          {!busy && text && !rows.length && (
            <p className="my-3 text-sm text-amber-700">
              No amounts recognised. Correct the text above and build the review
              rows again.
            </p>
          )}
          <div className="my-5 space-y-3">
            {rows.map((r, i) => (
              <section
                key={r.id}
                className="rounded-xl border border-[#EAE2D6] p-3"
              >
                <h3 className="mb-3 text-lg font-semibold">Transaction {i + 1}</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={`Date · row ${i + 1}`}>
                    <input
                      className={inputClass}
                      type="date"
                      value={r.date}
                      onChange={(e) => edit(r.id, "date", e.target.value)}
                    />
                  </Field>
                  <Field label={`Amount (RM) · row ${i + 1}`}>
                    <input
                      className={inputClass}
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={r.amount}
                      onChange={(e) => edit(r.id, "amount", e.target.value)}
                    />
                  </Field>
                  <Field label={`Description · row ${i + 1}`}>
                    <input
                      className={inputClass}
                      value={r.item}
                      onChange={(e) => edit(r.id, "item", e.target.value)}
                    />
                  </Field>
                  <Field label={`Category · row ${i + 1}`}>
                    <select
                      aria-label={`Category · row ${i + 1}`}
                      className={inputClass}
                      value={r.category}
                      onChange={(e) => edit(r.id, "category", e.target.value)}
                    >
                      <option value="">Choose a current category</option>
                      {categoryOptions.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </Field>
                  {r.category.toLowerCase() === "commitments" && <Field label={`Commitment · row ${i + 1}`}><select aria-label={`Commitment · row ${i + 1}`} className={inputClass} value={r.commitmentId ?? ""} onChange={e => edit(r.id, "commitmentId", e.target.value)}><option value="">Choose the monthly commitment</option>{commitments.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
                </div>
                <p className="mt-2 text-xs text-amber-700">
                  {r.warning}
                  {existingKeys.has(
                    `${r.date}|${Math.round(Number(r.amount || 0) * 100)}|${r.item.trim().toLowerCase()}`,
                  )
                    ? " · Possible existing duplicate"
                    : ""}
                </p>
                <div className="mt-4 flex items-center justify-end gap-3">
                  <button type="button" role="checkbox" aria-label={`Import row ${i + 1}`} aria-checked={r.selected} onClick={()=>edit(r.id,"selected",!r.selected)} className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D95D39] ${r.selected?"border-[#D95D39] bg-[#D95D39] text-white shadow-sm":"border-[#C7B8A5] bg-white text-[#8C8073] hover:border-[#D95D39] hover:text-[#D95D39]"}`}><Check className="h-7 w-7" strokeWidth={3} /></button>
                  <button type="button" aria-label={`Delete import row ${i + 1}`} onClick={()=>{setRows(current=>current.filter(row=>row.id!==r.id));setError("");}} className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 border-red-200 bg-red-50 text-red-700 hover:border-red-400 hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-red-600"><Trash2 className="h-6 w-6" /></button>
                </div>
              </section>
            ))}
          </div>
          <label className="flex items-center gap-3 text-base"><input className="h-6 w-6 shrink-0 accent-[#D95D39]" type="checkbox" checked={allowDuplicates} onChange={e=>setAllowDuplicates(e.target.checked)}/>Keep genuine repeated purchases (I reviewed possible duplicates)</label>
            {error && (
            <p role="alert" className="mb-3 text-sm text-[#A83E20]">
              {error}
            </p>
          )}
          <button
            type="button"
            className={primaryClass}
            disabled={busy || !rows.some((r) => r.selected)}
            onClick={save}
          >
            Import {rows.filter((r) => r.selected).length} reviewed expenses
          </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
