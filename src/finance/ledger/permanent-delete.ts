import type { FinanceLedger } from "./model.ts";
/** Only opaque IDs remain, to prevent stale devices from restoring deleted content. */
export function purgeDeletedTransactions(input:FinanceLedger, extra:string[]=[]):FinanceLedger {
 const ids=[...new Set([...(input.deletedTransactionIds??[]),...extra])].sort();
 if(!ids.length)return input;
 const deleted=new Set(ids);
 return {...input,deletedTransactionIds:ids,transactions:input.transactions.filter(t=>!deleted.has(t.id)),requests:input.requests.filter(r=>!deleted.has(r.transactionId)),history:input.history.filter(h=>!(h.entity==="transaction"&&deleted.has(h.entityId)))};
}
/** Scrub old copies of transaction objects, revisions and generated capital flows. */
export function scrubTransactionCopies(value:unknown,ids:string[]):unknown {
 const deleted=new Set(ids);
 const visit=(v:unknown):unknown=>{
  if(Array.isArray(v))return v.map(visit).filter(x=>x!==undefined);
  if(!v||typeof v!=="object")return v;
  const r=v as Record<string,unknown>;
  const transactionCopy=typeof r.id==="string"&&deleted.has(r.id)&&("amountMinor" in r||"postings" in r||"requestId" in r);
  const flowCopy=typeof r.id==="string"&&ids.some(id=>String(r.id).startsWith(`ledger:flow:${id}:`));
  const revisionCopy=typeof r.entityId==="string"&&deleted.has(r.entityId)&&(r.entity==="transaction"||r.section==="expense");
  if(transactionCopy||flowCopy||revisionCopy||(typeof r.transactionId==="string"&&deleted.has(r.transactionId)&&"fingerprint" in r))return undefined;
  return Object.fromEntries(Object.entries(r).map(([key,item])=>[key,visit(item)]).filter(([,item])=>item!==undefined));
 };
 return visit(value);
}
