import type {Workspace} from "../../../src/workspace/model.ts";
import {emptyPlanning,currentFinanceCycle} from "../../../src/finance/planning.ts";
import {emptyPortfolio,portfolioTotals,latestSnapshot} from "../../../src/finance/portfolio-model.ts";
import {syncRecurringBills} from "../../../src/finance/subscription-bills.ts";
import {entryLedger,entryDependencies} from "../../../src/finance/ledger/entry-plans.ts";
import {bulkTransactionActions,sameImportedTransaction} from "../../../src/finance/ledger/bulk-transactions.ts";
import {emptyLedger,type LedgerAccount,type TransactionDraft} from "../../../src/finance/ledger/model.ts";
import {applyLedgerAction,type LedgerAction} from "../../../src/finance/ledger/actions.ts";
import {withLedger} from "../../../src/finance/ledger/workspace.ts";
import {accountBalance} from "../../../src/finance/ledger/calculations.ts";
import {CURRENT_TRANSACTION_KINDS,TRANSACTION_NAMES} from "../../../src/finance/ledger/transaction-types.ts";
import {previousBudgetRows} from "../../../src/finance/copy-budget.ts";

export function financeContext(w:Workspace,today:string,cycleId?:string){
 let plan=w.financePlanning??emptyPlanning();const current=currentFinanceCycle(plan,today);
 const cycle=cycleId?plan.cycles.find(c=>c.id===cycleId)??(current?.id===cycleId?current:undefined):current;
 if(cycleId&&!cycle)throw Error("Salary cycle not found. Read finance_options or create the cycle first.");
 if(cycle&&!plan.cycles.some(c=>c.id===cycle.id))plan={...plan,cycles:[...plan.cycles,cycle]};
 plan=syncRecurringBills(plan,w.financePortfolio??emptyPortfolio(),today,undefined,w.financeLedger);
 return {plan,cycle,choices:entryLedger(w.financeLedger??emptyLedger(),plan,w.financePortfolio)};
}
const fields:Record<string,{required:string[];optional?:string[];effect:string}>={
 income:{required:["income categoryId"],effect:"Increases receiving cash and actual income; hibah/interest and petty cash are income categories."},
 expense:{required:["expense categoryId"],optional:["budgetId","occurrenceId for a matching non-loan commitment"],effect:"Reduces cash or increases card debt; records personal spending."},
 transfer:{required:["toAccountId: owned bank/cash/wallet/valued asset"],effect:"Moves owned money; no income or spending. Record a separate fee if charged."},
 refund:{required:["relatedId: original posted expense/fee with refundable amount remaining"],effect:"Restores cash and reduces original spending; not income. Cannot precede original purchase."},
 shared_expense:{required:["toAccountId: receivable/person","principalMinor: amount others owe","expense categoryId for own share"],optional:["budgetId"],effect:"Full amount leaves cash; only own share is spending; remainder becomes a receivable."},
 settlement:{required:["toAccountId: receivable/person"],effect:"Increases cash and reduces money owed; not income; cannot exceed recorded receivable."},
 debt_repayment:{required:["toAccountId: loan/card","principalMinor","feeMinor (zero if none)"],optional:["categoryId required for positive fees","occurrenceId: matching loan bill","budgetId for fees"],effect:"amountMinor = principalMinor + feeMinor. Full payment leaves bank; principal reduces debt; only fees are spending."},
 asset_purchase:{required:["toAccountId: valued investment/gold/other"],optional:["feeMinor","assetValueMinor (defaults to amountMinor)","categoryId for positive fees","budgetId for fees"],effect:"Pays amountMinor + feeMinor; increases asset by assetValueMinor; only fees count as spending."},
 fee:{required:["expense categoryId"],optional:["budgetId"],effect:"Reduces cash or increases card debt and counts as spending. Interest received is income."},
 adjustment:{required:["reason"],effect:"amountMinor is a signed balance difference, not the desired final balance. A positive liability adjustment increases debt; no income/spending."},
};
export function financeOptions(w:Workspace,today:string,cycleId?:string){
 const {plan,cycle,choices}=financeContext(w,today,cycleId);
 return {date:today,timezone:"Asia/Kuala_Lumpur",amountUnit:"MYR integer sen: RM1.00 = 100. Portfolio/budget collection amounts remain RM decimals.",cycle:cycle??null,cycles:plan.cycles,
  supportedTransactionTypes:CURRENT_TRANSACTION_KINDS.map(kind=>({kind,label:TRANSACTION_NAMES[kind],...fields[kind]})),
  commonRequiredFields:["id: stable unique transaction ID","requestId: stable unique retry ID","kind","date","description","amountMinor","accountId"],
  accounts:choices.accounts, accountBalances:choices.accounts.map(a=>({id:a.id,date:today,balanceMinor:accountBalance(choices,a,today),kind:a.kind})),
  goalAllocationAvailability:(w.financePortfolio?.accounts??[]).map(a=>({accountId:a.id,availableAmount:Math.max(0,(latestSnapshot(w.financePortfolio!,a.id)?.value??0)-(w.financePortfolio?.allocations??[]).filter(v=>v.accountId===a.id).reduce((sum,v)=>sum+v.amount,0))})),
  categories:choices.categories.filter(c=>!c.archived),budgets:choices.budgets.filter(b=>cycle&&b.cycleId===cycle.id&&!b.archived),
  commitments:choices.occurrences.filter(o=>cycle&&o.cycleId===cycle.id&&o.state==="scheduled"),
  refundablePurchases:choices.transactions.filter(t=>t.status==="posted"&&["expense","fee"].includes(t.kind)).map(t=>({id:t.id,date:t.date,description:t.description,remainingMinor:t.amountMinor-choices.transactions.filter(r=>r.kind==="refund"&&r.status==="posted"&&r.relatedId===t.id).reduce((n,r)=>n+r.amountMinor,0)})).filter(t=>t.remainingMinor>0),
  previousBudgetsAvailable:cycle?previousBudgetRows(plan,cycle.id).length:0,
  portfolio:portfolioTotals(w.financePortfolio??emptyPortfolio()),
  notes:["This read does not save generated bills or connect Portfolio accounts. Use returned account IDs; referenced accounts connect atomically on transaction save.","Only transactions and monthly budgets use salary cycles; all loan/account/person/goal masters are independent.","Commitments are exact bills. Generated loan bills require debt_repayment against the matching loan. Manual bills/subscriptions may use expense.","Use finance_transactions for one or many posted records, with optional new people. New borrowing and asset sale are hidden; existing records retain correction support.","Never write legacy expenses/transfers or derived Portfolio ledger snapshots for current money movements."]};
}
export function postFinanceTransactions(w:Workspace,today:string,cycleId:string,drafts:TransactionDraft[],people:LedgerAccount[]=[],allowDuplicates=false):Workspace{
 const {plan,cycle,choices}=financeContext(w,today,cycleId);if(!cycle)throw Error("Select a salary cycle.");
 const available={...choices,accounts:[...choices.accounts]};
 for(const p of people){
  const existing=available.accounts.find(a=>a.id===p.id);
  if(existing){
   if(p.kind!=="receivable"||["kind","name","openingDate","openingMinor","openingCutoff","closedOn"].some(k=>existing[k as keyof LedgerAccount]!==p[k as keyof LedgerAccount]))throw Error("Person ID already exists with different details. Read finance_options before retrying.");
   continue;
  }
  if(p.kind!=="receivable"||available.accounts.some(a=>a.kind==="receivable"&&a.name.trim().toLowerCase()===p.name.trim().toLowerCase()))throw Error("Person already exists or is not a receivable. Read finance_options and reuse their account ID.");
  available.accounts.push(p);
 }
 for(const d of drafts){
  if(d.status==="draft"||d.balanceMode==="already_in_opening")throw Error("New transactions are posted actual movements. Historical corrections require finance_ledger and a reviewed reason.");
  if(!allowDuplicates&&((w.financeLedger?.transactions??[]).some(t=>t.status==="posted"&&t.requestId!==d.requestId&&sameImportedTransaction(d,t.draft))||drafts.some(other=>sameImportedTransaction(d,other))))throw Error("Possible duplicate transaction. Review matching records and set allowDuplicates:true only for genuinely separate events.");
 }
 const {ledger}=bulkTransactionActions(w.financeLedger??emptyLedger(),available,drafts,cycle.start,cycle.end,today);
 return withLedger({...w,financePlanning:plan},ledger);
}
export function applyFinanceLedgerAction(w:Workspace,action:LedgerAction,today:string):Workspace{
 const saved=w.financeLedger??emptyLedger();
 if(action.type==="create_transaction"){
  const ctx=financeContext(w,today);const cycle=ctx.plan.cycles.find(c=>c.start<=action.draft.date&&c.end>=action.draft.date);
  if(!cycle)throw Error("Create/select a salary cycle covering this transaction date first.");
  return postFinanceTransactions(w,today,cycle.id,[action.draft]);
 }
 const choices=entryLedger(saved,w.financePlanning,w.financePortfolio);
 if(action.type==="save_budget"||action.type==="save_occurrence"){
  const supplied=action.type==="save_budget"?action.budget:action.occurrence;
  const expected=action.type==="save_budget"?choices.budgets.find(b=>b.id===supplied.id):choices.occurrences.find(o=>o.id===supplied.id);
  if(!expected||Object.entries(expected).some(([key,value])=>JSON.stringify(supplied[key as keyof typeof supplied])!==JSON.stringify(value)))throw Error("Manage bills and allocations in Monthly Budget. Standalone schedules and spending limits have been removed.");
 }
 let ledger=saved;
 if(action.type==="edit_transaction"){
  const original=saved.transactions.find(t=>t.id===action.id);
  if(!CURRENT_TRANSACTION_KINDS.includes(action.draft.kind)&&original?.kind!==action.draft.kind)throw Error("Borrowing and asset sale are historical-only transaction types.");
  for(const dependency of entryDependencies(ledger,choices,action.draft))ledger=applyLedgerAction(ledger,dependency,today);
 }
 return withLedger(w,applyLedgerAction(ledger,action,today));
}
