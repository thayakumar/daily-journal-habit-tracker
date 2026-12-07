import {useState} from "react";
import {Dialog} from "../../workspace/Dialog";
import {Field,inputClass,primaryClass,secondaryClass} from "../../workspace/ui";
import {localDate,uid} from "../../workspace/model";
import {MoneyField,Notice} from "./LedgerPrimitives";
import {parseMoneyMinor,type LedgerAccount} from "./model";
export function ReceivableDialog({date,requireBalance,existing,onSave,onClose}:{date:string;requireBalance:boolean;existing:LedgerAccount[];onSave:(account:LedgerAccount)=>void;onClose:()=>void}){
 const [name,setName]=useState(""),[amount,setAmount]=useState(""),[asOf,setAsOf]=useState(date||localDate()),[error,setError]=useState("");
 return <Dialog title="Add person" onClose={onClose}><form className="space-y-4" onSubmit={e=>{e.preventDefault();setError("");try{
 const label=name.trim();if(!label)throw Error("Enter the person's name.");
 const duplicate=existing.find(a=>a.kind==="receivable"&&a.name.trim().toLowerCase()===label.toLowerCase());
 if(duplicate)throw Error(duplicate.closedOn?"This person is closed. Reopen them in Finance Settings → Accounts.":"This person already exists. Select them from the list.");
 const balance=parseMoneyMinor(amount||"0");if(requireBalance&&balance<=0)throw Error("Enter the amount currently owed before recording a repayment.");
 onSave({id:uid(),name:label,kind:"receivable",openingDate:asOf,openingMinor:balance,openingCutoff:"start"});onClose();
 }catch(e){setError(e instanceof Error?e.message:"Could not add person.");}}}>
 <Field label="Person's name"><input aria-label="Person's name" data-autofocus required maxLength={200} className={inputClass} value={name} onChange={e=>setName(e.target.value)}/></Field>
 <MoneyField label="Amount currently owed (RM)" required={requireBalance} value={amount} onChange={setAmount} hint={requireBalance?"Enter the total they owe you before this repayment.":"Leave blank for a new shared bill."}/>
 <Field label="Balance as of"><input aria-label="Balance as of" type="date" required max={localDate()} className={inputClass} value={asOf} onChange={e=>setAsOf(e.target.value)}/></Field>
 {error&&<Notice error>{error}</Notice>}
 <div className="flex flex-wrap gap-2"><button className={primaryClass}>Save person</button><button type="button" className={secondaryClass} onClick={onClose}>Cancel</button></div>
 </form></Dialog>;
}
