import { useState, type ReactNode } from "react";
import { Info } from "lucide-react";
import { Dialog } from "../../workspace/Dialog";
export function InfoButton({label,children,inverse=false}:{label:string;children:ReactNode;inverse?:boolean}) {
  const [open,setOpen]=useState(false);
  return <><button type="button" aria-label={`About ${label}`} onClick={()=>setOpen(true)} className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors ${inverse?"text-white/90 hover:bg-white/15":"text-[#6E6358] hover:bg-[#F3EDE3]"}`}><Info className="h-5 w-5" /></button>{open&&<Dialog title={label} onClose={()=>setOpen(false)}><div className="space-y-4 text-base leading-relaxed text-[#473F38]">{children}</div></Dialog>}</>;
}
