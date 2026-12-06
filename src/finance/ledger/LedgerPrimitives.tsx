import { NumberInput } from "../../workspace/NumberInput";
import type { ReactNode } from "react";
import { Field, inputClass } from "../../workspace/ui";
import { InfoButton } from "../components/InfoButton";

const formatter = new Intl.NumberFormat("en-MY", {
  style: "currency",
  currency: "MYR",
});
export function minorMoney(value: number): string {
  return formatter.format(value / 100);
}
export function amountInput(value: number): string {
  return (value / 100).toFixed(2);
}
export function MoneyField({
  label,
  value,
  onChange,
  required = true,
  allowNegative = false,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  allowNegative?: boolean;
  hint?: string;
}) {
  return (
    <Field label={label}>
      <NumberInput
        aria-label={label}
        className={inputClass}
        type="number"
        inputMode="decimal"
        min={allowNegative ? undefined : "0"}
        step="0.01"
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {hint && (
        <span className="text-base font-normal text-[#6E6358]">{hint}</span>
      )}
    </Field>
  );
}
export function SelectField({
  label,
  value,
  onChange,
  options,
  required = true,
  empty = "Choose…",
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { id: string; name: string }[];
  required?: boolean;
  empty?: string;
  disabled?: boolean;
}) {
  return (
    <Field label={label}>
      <select
        aria-label={label}
        className={inputClass}
        value={value}
        required={required}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{empty}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
    </Field>
  );
}
export function Notice({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  return (
    <p
      role={error ? "alert" : "status"}
      className={`rounded-xl px-3 py-2 text-base ${error ? "bg-red-50 text-red-800" : "bg-[#EEF5F0] text-[#356651]"}`}
    >
      {children}
    </p>
  );
}
export function Metric({
  title,
  value,
  help,
}: {
  title: string;
  value: number | null;
  help: string;
}) {
  return (
    <div className="min-w-0 rounded-2xl border border-[#E7DDD0] bg-white p-4">
      <div className="flex items-center justify-between gap-2"><p className="text-base font-semibold text-[#6E6358]">{title}</p><InfoButton label={title}>{help}</InfoButton></div>
      <p className={`mt-1 break-words text-3xl font-bold tracking-tight tabular-nums ${value!==null&&value<0?"text-[#B84727]":/income|savings|remaining/i.test(title)?"text-[#356651]":"text-[#24201D]"}`}>
        {value === null ? "Not known" : minorMoney(value)}
      </p>
    </div>
  );
}
