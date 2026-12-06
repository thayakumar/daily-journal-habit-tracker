import { categoryAppearance } from "./category-style";
import type { LedgerCategory } from "./model";
type Props={category:Pick<LedgerCategory,"name"|"emoji"|"color">;selected:boolean;onChange:()=>void;multiple?:boolean};
export function CategoryChoice({category,selected,onChange,multiple}:Props){
 const {emoji,color}=categoryAppearance(category);
 const className="relative flex min-h-14 min-w-0 cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-3.5 text-left text-base font-bold text-[#24201D] transition duration-150 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#24201D] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2";
 const style={backgroundColor:`${color}${selected?"35":"18"}`,borderColor:selected?color:`${color}55`,boxShadow:selected?`inset 0 0 0 1px ${color},0 3px 10px ${color}20`:"0 2px 5px #332B2505"};
 const content=<><span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/80 text-2xl">{emoji}</span><span className="min-w-0 flex-1 whitespace-normal [overflow-wrap:anywhere]">{category.name}</span>{selected&&<span aria-hidden="true" className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-white text-xs font-bold" style={{color}}>✓</span>}</>;
 return multiple?<label className={className} style={style}><input type="checkbox" aria-label={category.name} className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0" checked={selected} onChange={onChange}/>{content}</label>:<button type="button" aria-label={category.name} aria-pressed={selected} className={className} style={style} onClick={onChange}>{content}</button>;
}
