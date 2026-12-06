import type { ReactNode } from "react";
export function EntryCard({title,children}:{title:string;children:ReactNode;onClose:()=>void;wide?:boolean}) {
  return <section id="expense-form-root" className="clay-card w-full overflow-hidden rounded-2xl [&_label]:text-base [&_input]:text-base [&_select]:text-base [&_summary]:text-base [&_.text-base]:text-base [&_.text-base]:text-base">
    <div id="form-header" className="border-b border-[#F0D8CC] bg-gradient-to-r from-[#FFF0E8] to-[#FFFAF6] px-4 py-4 sm:px-5"><h2 className="font-display text-xl font-bold text-[#24201D]">{title}</h2></div>
    <div className="p-4 sm:p-5">{children}</div>
  </section>;
}
