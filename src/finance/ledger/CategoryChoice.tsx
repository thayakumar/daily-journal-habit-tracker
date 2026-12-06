import { categoryAppearance } from "./category-style";
import type { LedgerCategory } from "./model";
type Props={category:Pick<LedgerCategory,"name"|"emoji"|"color">;selected:boolean;onChange:()=>void;multiple?:boolean};
export function CategoryChoice({category,selected,onChange,multiple}:Props){
 const {emoji,color}=categoryAppearance(category);
 const className="relative flex min-h-14 min-w-0 cursor-pointer items-center gap-2 rounded-xl border px-3 py-3 text-left text-base text-[#24201D] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#24201D] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2";
 const style={backgroundColor:`${color}${selected?"26":"10"}`,borderColor:selected?color:`${color}55`,boxShadow:selected?`inset 0 0 0 1px ${color}`:undefined};
 const content=<><span aria-hidden="true" className="shrink-0 text-xl">{emoji}</span><span className="min-w-0 flex-1 whitespace-normal [overflow-wrap:anywhere]">{category.name}</span>{selected&&<span aria-hidden="true" className="shrink-0 font-bold" style={{color}}>✓</span>}</>;
 return multiple?<label className={className} style={style}><input type="checkbox" aria-label={category.name} className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0" checked={selected} onChange={onChange}/>{content}</label>:<button type="button" aria-label={category.name} aria-pressed={selected} className={className} style={style} onClick={onChange}>{content}</button>;
}
