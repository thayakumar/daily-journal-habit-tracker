import test from "node:test";
import assert from "node:assert/strict";
import { emptyLedger, isFinanceLedger } from "../src/finance/ledger/model.ts";
import { entryLedger, entryDependencies } from "../src/finance/ledger/entry-plans.ts";
import { applyLedgerAction as apply } from "../src/finance/ledger/actions.ts";
import { accountBalance, budgetResult, occurrenceResult, ledgerSummary } from "../src/finance/ledger/calculations.ts";
import { statementLedgerActions } from "../src/finance/ledger/statement-ledger.ts";
const today = "2026-12-04";
const plan = { defaultStartDay:26, cycles:[{id:"cycle",month:"2026-12",start:"2026-11-26",end:"2026-12-25"}], rows:[
  {id:"rent",cycleId:"cycle",kind:"commitment",name:"Rent",amount:100,categories:[],liquid:false},
  {id:"daily",cycleId:"cycle",kind:"budget",name:"Daily spending",amount:300,categories:["Groceries"],liquid:false},
] };
function fresh() { return apply(emptyLedger(), {type:"save_account",account:{id:"mae",name:"MAE",kind:"bank",openingDate:"2026-11-26",openingMinor:100000,openingCutoff:"start"}},today); }
function save(l,draft) {const choices=entryLedger(l,plan);for(const a of [...entryDependencies(l,choices,draft),{type:"create_transaction",draft}])l=apply(l,a,today);return l;}
test("monthly commitments and budgets are available without review; payments, corrections and reversals reconcile once",()=>{
 let l=fresh();const choices=entryLedger(l,plan);
 assert.equal(l.budgets.length,0);assert.equal(l.occurrences.length,0);
 const commitment=choices.categories.find(c=>c.name==="Commitments");
 const draft={id:"payment",requestId:"payment",kind:"expense",date:today,description:"Rent part",amountMinor:6000,accountId:"mae",categoryId:commitment.id,occurrenceId:"plan:rent"};
 l=save(l,draft);assert.equal(isFinanceLedger(l),true);
 assert.equal(occurrenceResult(l,"plan:rent").outstandingMinor,4000);
 assert.equal(accountBalance(l,l.accounts[0],today),94000);
 l=save(l,{...draft,id:"groceries",requestId:"groceries",amountMinor:3000,categoryId:"expense:0",occurrenceId:undefined,budgetId:"plan:daily"});
 assert.equal(budgetResult(l,"plan:daily").remainingMinor,27000);
 l=apply(l,{type:"edit_transaction",id:"payment",draft:{...draft,requestId:"edit",amountMinor:5000,reason:"Correct amount"}},today);
 assert.equal(occurrenceResult(l,"plan:rent").outstandingMinor,5000);
 assert.equal(accountBalance(l,l.accounts[0],today),92000);
 l=apply(l,{type:"reverse_transaction",id:"payment",reason:"Mistaken payment"},today);
 assert.equal(occurrenceResult(l,"plan:rent").outstandingMinor,10000);
 assert.equal(accountBalance(l,l.accounts[0],today),97000);
});
test("bulk commitments link the monthly bill, skip everyday limits, and reject obsolete or archived categories",()=>{
 let l=fresh();const choices=entryLedger(l,plan);
 const row={id:"bulk",date:today,item:"Rent",amount:20,category:"Commitments",commitmentId:"plan:rent",receiptName:"",receiptUrl:"",createdAt:today+"T00:00:00Z"};
 const actions=statementLedgerActions(choices,[row],"mae","plan:daily");
 const draft=actions[0].draft;assert.equal(draft.budgetId,undefined);
 for(const a of [...entryDependencies(l,choices,draft),...actions])l=apply(l,a,today);
 assert.equal(occurrenceResult(l,"plan:rent").outstandingMinor,8000);
 assert.equal(accountBalance(l,l.accounts[0],today),98000);
 for(const a of actions)l=apply(l,a,today);
 assert.equal(l.transactions.length,1);
 assert.throws(()=>statementLedgerActions(choices,[{...row,category:"Grab/Transport/Fuel/Parking"}],"mae"),/current expense category/);
 const archived=structuredClone(choices);archived.categories.find(c=>c.name==="Commitments").archived=true;
 assert.throws(()=>statementLedgerActions(archived,[row],"mae"),/current expense category/);
 assert.equal(new Set(entryLedger(archived,plan).categories.map(c=>c.id)).size,entryLedger(archived,plan).categories.length);
});
test("updated monthly amounts refresh choices while keeping actual payments and budget history",()=>{
 let l=fresh();let choices=entryLedger(l,plan);
 const draft={id:"payment",requestId:"payment",kind:"expense",date:today,description:"Rent",amountMinor:6000,accountId:"mae",categoryId:choices.categories.find(c=>c.name==="Commitments").id,occurrenceId:"plan:rent"};
 l=save(l,draft);
 const changed=structuredClone(plan);changed.rows[0].name="New rent amount";changed.rows[0].amount=120;
 choices=entryLedger(l,changed);
 assert.equal(occurrenceResult(choices,"plan:rent").outstandingMinor,6000);
 assert.equal(l.occurrences[0].expectedMinor,10000);
 const second={...draft,id:"second",requestId:"second",amountMinor:2000};
 for(const a of [...entryDependencies(l,choices,second),{type:"create_transaction",draft:second}])l=apply(l,a,today);
 assert.equal(occurrenceResult(l,"plan:rent").outstandingMinor,4000);
 assert.equal(l.transactions.find(t=>t.id==="payment").amountMinor,6000);
 assert.ok(l.history.some(h=>h.action==="save_occurrence" || h.entity==="occurrence"));
});
test("a loan invoice can be paid without misclassifying principal as spending",()=>{
 let l=fresh();
 l=apply(l,{type:"save_account",account:{id:"loan",name:"Loan",kind:"loan",openingDate:"2026-11-26",openingMinor:50000,openingCutoff:"start"}},today);
 const invoicePlan={...plan,rows:[{id:"instalment",cycleId:"cycle",kind:"commitment",name:"Loan bill",amount:200,categories:[],liquid:false}]};
 const choices=entryLedger(l,invoicePlan);
 const draft={id:"loan-payment",requestId:"loan-payment",kind:"debt_repayment",date:today,description:"Loan bill",amountMinor:20000,principalMinor:18000,feeMinor:2000,accountId:"mae",toAccountId:"loan",categoryId:choices.categories.find(c=>c.name==="Commitments").id,occurrenceId:"plan:instalment"};
 for(const a of [...entryDependencies(l,choices,draft),{type:"create_transaction",draft}])l=apply(l,a,today);
 assert.equal(accountBalance(l,l.accounts.find(a=>a.id==="mae"),today),80000);
 assert.equal(accountBalance(l,l.accounts.find(a=>a.id==="loan"),today),32000);
 assert.equal(occurrenceResult(l,"plan:instalment").outstandingMinor,0);
 assert.equal(ledgerSummary(l,"2026-11-26",today).spendingMinor,2000);
 l=apply(l,{type:"reverse_transaction",id:draft.id,reason:"Incorrect payment"},today);
 assert.equal(occurrenceResult(l,"plan:instalment").outstandingMinor,20000);
 assert.equal(accountBalance(l,l.accounts.find(a=>a.id==="mae"),today),100000);
});

test("account opening metadata is independent of the balance date and preserves existing cutoff rules",()=>{
 let l=apply(emptyLedger(),{type:"save_account",account:{id:"bank",name:"Old bank",kind:"bank",openedOn:"2020-10-29",openingDate:today,openingMinor:1034157,openingCutoff:"end"}},today);
 assert.equal(isFinanceLedger(l),true);
 assert.equal(accountBalance(l,l.accounts[0],today),1034157);
 const a=l.accounts[0];
 l=apply(l,{type:"save_account",account:{...a,name:"Renamed bank",openedOn:"2019-10-29"}},today);
 assert.equal(l.accounts[0].openingCutoff,"end");assert.equal(l.accounts[0].openingDate,today);
 assert.equal(accountBalance(l,l.accounts[0],today),1034157);
 assert.throws(()=>apply(l,{type:"save_account",account:{...a,openedOn:"2026-12-05"}},today),/on or before/);
});

test("existing Portfolio banks are available immediately and connect atomically with their first payment",async()=>{
 const {emptyPortfolio}=await import('../src/finance/portfolio-model.ts');
 const {withLedger}=await import('../src/finance/ledger/workspace.ts');
 const p=emptyPortfolio();p.accounts=[{id:'old-mae',name:'MAE daily',kind:'bank',liquid:true,maskedRef:'',vaultUrl:'',costBasis:0,planName:'',trackingFrom:today},{id:'gold',name:'Gold',kind:'gold',liquid:false,maskedRef:'',vaultUrl:'',costBasis:0,planName:'',trackingFrom:today}];
 p.snapshots=[{id:'value',accountId:'old-mae',cycleId:'',phase:'current',date:today,value:10341.57,units:0,price:0,updatedAt:today+'T00:00:00Z'}];
 let l=fresh();const choices=entryLedger(l,plan,p);const bank=choices.accounts.find(a=>a.portfolioAccountId==='old-mae');
 assert.equal(bank.openingMinor,1034157);assert.equal(l.accounts.length,1);assert.equal(choices.accounts.filter(a=>a.portfolioAccountId==='gold').length,0);
 const draft={id:'first-mae',requestId:'first-mae',kind:'expense',date:today,description:'Groceries',amountMinor:1000,accountId:bank.id,categoryId:'expense:0'};
 const dependencies=entryDependencies(l,choices,draft);assert.equal(dependencies.filter(a=>a.type==='save_account').length,1);
 for(const action of [...dependencies,{type:'create_transaction',draft}])l=apply(l,action,today);
 assert.equal(accountBalance(l,l.accounts.find(a=>a.id===bank.id),today),1033157);
 assert.equal(entryDependencies(l,entryLedger(l,plan,p),draft).filter(a=>a.type==='save_account').length,0);
 const w=withLedger({financeLedger:l,financePortfolio:p,financePlanning:plan},l);
 assert.equal(w.financePortfolio.accounts.filter(a=>a.id==='old-mae').length,1);
 l=apply(l,{type:'reverse_transaction',id:draft.id},today);
 assert.equal(accountBalance(l,l.accounts.find(a=>a.id===bank.id),today),1034157);
});

test("Portfolio loans and valued assets are available without duplicate records; loan bills require the matching repayment",async()=>{
 const {emptyPortfolio}=await import('../src/finance/portfolio-model.ts');const {withLedger}=await import('../src/finance/ledger/workspace.ts');
 const p=emptyPortfolio();const terms={principal:1000,balance:500,apr:0,payment:100,rateType:'reducing',asOf:today,nextDue:today,startDate:today,planName:''};p.loans=[{...terms,id:'loan-a',name:'Education loan'},{...terms,id:'loan-b',name:'Shopping loan'}];
 p.accounts=[{id:'gold',name:'Gold',kind:'gold',liquid:false,costBasis:0,maskedRef:'',vaultUrl:'',planName:'',trackingFrom:today}];p.snapshots=[{id:'value',accountId:'gold',cycleId:'',phase:'current',date:today,value:200,units:0,price:0,updatedAt:today+'T00:00:00Z'}];
 const planning={...plan,rows:[...plan.rows,{id:'portfolio:loan:loan-a:cycle',cycleId:'cycle',kind:'commitment',name:'Education loan',amount:100,categories:[],liquid:false}]};
 let l=fresh();const choices=entryLedger(l,planning,p);assert.equal(choices.accounts.filter(a=>a.loanId).length,2);assert.equal(choices.accounts.find(a=>a.portfolioAccountId==='gold').openingMinor,20000);assert.equal(l.accounts.length,1);
 const draft={id:'repay-a',requestId:'repay-a',kind:'debt_repayment',date:today,description:'Loan payment',amountMinor:10000,principalMinor:10000,accountId:'mae',toAccountId:'portfolio-loan:loan-a',occurrenceId:'plan:portfolio:loan:loan-a:cycle'};
 for(const a of [...entryDependencies(l,choices,draft),{type:'create_transaction',draft}])l=apply(l,a,today);
 assert.equal(accountBalance(l,l.accounts.find(a=>a.id==='portfolio-loan:loan-a'),today),40000);assert.equal(occurrenceResult(l,draft.occurrenceId).outstandingMinor,0);
 const w=withLedger({financeLedger:l,financePlanning:planning,financePortfolio:p},l);assert.equal(w.financePortfolio.loans.filter(loan=>loan.id==='loan-a').length,1);
 let wrong=fresh();const bad={...draft,id:'bad',requestId:'bad',toAccountId:'portfolio-loan:loan-b'};for(const a of entryDependencies(wrong,choices,bad))wrong=apply(wrong,a,today);
 assert.throws(()=>apply(wrong,{type:'create_transaction',draft:bad},today),/selected loan/);
 assert.throws(()=>apply(wrong,{type:'create_transaction',draft:{...bad,id:'expense',requestId:'expense',kind:'expense',categoryId:'expense:0',toAccountId:undefined}},today),/Loan \/ card repayment/);
});
