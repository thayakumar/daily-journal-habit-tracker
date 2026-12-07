import { applyLedgerAction, type LedgerAction } from "./actions.ts";
import { entryDependencies } from "./entry-plans.ts";
import { type FinanceLedger, type TransactionDraft } from "./model.ts";

/** Validate the complete mixed batch before committing anything to Workspace. */
export function bulkTransactionActions(ledger:FinanceLedger,choices:FinanceLedger,drafts:TransactionDraft[],start:string,end:string,today:string):{actions:LedgerAction[];ledger:FinanceLedger}{
 let result=ledger;const actions:LedgerAction[]=[];
 for(const draft of [...drafts].sort((a,b)=>a.date.localeCompare(b.date))){
  try{
   if(draft.date<start||draft.date>end)throw Error("Choose a date within the selected salary cycle.");
   if(["debt_drawdown","asset_sale"].includes(draft.kind))throw Error("Choose a currently supported transaction type.");
   const batch=[...entryDependencies(result,choices,draft),{type:"create_transaction" as const,draft:{...draft,status:"posted" as const}}];
   for(const action of batch){result=applyLedgerAction(result,action,today);actions.push(action);}
  }catch(e){throw Error(`${draft.description || "Transaction"}: ${e instanceof Error?e.message:"Check this transaction."}`);}
 }
 return {actions,ledger:result};
}

export function sameImportedTransaction(a:TransactionDraft,b:TransactionDraft):boolean{
 const normalize=(s:string)=>s.trim().replace(/\s+/g," ").toLowerCase();
 return a.id!==b.id&&a.kind===b.kind&&a.date===b.date&&a.accountId===b.accountId&&a.toAccountId===b.toAccountId&&a.amountMinor===b.amountMinor&&normalize(a.description)===normalize(b.description)&&a.principalMinor===b.principalMinor&&(a.feeMinor??0)===(b.feeMinor??0)&&a.relatedId===b.relatedId;
}
