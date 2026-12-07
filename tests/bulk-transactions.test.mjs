import test from 'node:test';import assert from 'node:assert/strict';
import {emptyLedger} from '../src/finance/ledger/model.ts';
import {applyLedgerAction as apply} from '../src/finance/ledger/actions.ts';
import {bulkTransactionActions,sameImportedTransaction} from '../src/finance/ledger/bulk-transactions.ts';
import {accountBalance,ledgerSummary} from '../src/finance/ledger/calculations.ts';
const day='2026-12-07',start='2026-11-26',end='2026-12-27';
function seed(){let l=emptyLedger();for(const [id,kind,amount] of [['bank','bank',100000],['wallet','wallet',0],['card','credit',0],['loan','loan',50000],['gold','gold',20000],['person','receivable',0]])l=apply(l,{type:'save_account',account:{id,name:id,kind,openingDate:start,openingMinor:amount,openingCutoff:'start'}},day);return l;}
function draft(id,kind,amount,extra={}){return {id,requestId:`bulk:${id}`,kind,date:day,description:id,amountMinor:amount,accountId:'bank',...extra};}
test('mixed bulk uses the same postings as single entry for all ten supported types, without touching the input',()=>{
 const l=seed(),before=structuredClone(l),rows=[draft('salary','income',10000,{categoryId:'income:0'}),draft('wallet topup','transfer',5000,{toAccountId:'wallet'}),draft('groceries','expense',1200,{accountId:'card',categoryId:'expense:0'}),draft('shared lunch','shared_expense',3000,{toAccountId:'person',principalMinor:1000,categoryId:'expense:0'}),draft('received','settlement',1000,{toAccountId:'person'}),draft('loan payment','debt_repayment',10000,{toAccountId:'loan',principalMinor:9000,feeMinor:1000,categoryId:'expense:10'}),draft('gold purchase','asset_purchase',10000,{toAccountId:'gold',feeMinor:500,categoryId:'expense:10'}),draft('service fee','fee',200,{categoryId:'expense:10'}),draft('reviewed adjustment','adjustment',700,{reason:'Bank statement checked'}),draft('refund','refund',500,{relatedId:'groceries'})];
 const bulk=bulkTransactionActions(l,l,rows,start,end,day);let single=l;for(const d of rows)single=apply(single,{type:'create_transaction',draft:d},day);
 for(const a of single.accounts)assert.equal(accountBalance(bulk.ledger,a,day),accountBalance(single,a,day),a.id);
 assert.equal(accountBalance(bulk.ledger,l.accounts.find(a=>a.id==='bank'),day),83500);
 assert.equal(accountBalance(bulk.ledger,l.accounts.find(a=>a.id==='loan'),day),41000);
 assert.equal(accountBalance(bulk.ledger,l.accounts.find(a=>a.id==='person'),day),0);
 assert.deepEqual(ledgerSummary(bulk.ledger,start,end),ledgerSummary(single,start,end));assert.deepEqual(l,before);
 const retried=bulk.actions.reduce((v,a)=>apply(v,a,day),bulk.ledger);assert.equal(retried.transactions.length,10);
 const second={...rows[2],id:'another real purchase',requestId:'another request'};const actual=bulkTransactionActions(bulk.ledger,l,[second],start,end,day).ledger;assert.equal(actual.transactions.length,11);
});
test('one bad row rejects the complete batch, dates and type-specific validations cannot be bypassed',()=>{
 const l=seed(),before=structuredClone(l),good=draft('valid','income',1000,{categoryId:'income:0'});
 for(const bad of [draft('missing recipient','transfer',500),draft('wrong principal','debt_repayment',1000,{toAccountId:'loan',principalMinor:999}),draft('refund without original','refund',100),draft('no reason','adjustment',100),draft('outside cycle','income',100,{date:'2026-11-25',categoryId:'income:0'}),draft('removed type','asset_sale',100,{toAccountId:'gold'})])assert.throws(()=>bulkTransactionActions(l,l,[good,bad],start,end,day));
 assert.deepEqual(l,before);
});
test('new people/accounts persist only if referenced; batch chronological ordering supports month-end repayments',()=>{
 const l=seed(),person={id:'new person',name:'Friend',kind:'receivable',openingDate:start,openingMinor:0,openingCutoff:'start'},unused={...person,id:'unused'};const choices={...l,accounts:[...l.accounts,person,unused]};
 const shared=draft('bill','shared_expense',3000,{date:'2026-12-01',toAccountId:person.id,principalMinor:1000,categoryId:'expense:0'}),repay=draft('repayment','settlement',1000,{date:'2026-12-02',toAccountId:person.id});
 const {ledger:result}=bulkTransactionActions(l,choices,[repay,shared],start,end,day);
 assert.equal(result.accounts.some(a=>a.id==='unused'),false);assert.equal(result.accounts.filter(a=>a.id===person.id).length,1);assert.equal(accountBalance(result,person,day),0);
});
test('duplicate comparison distinguishes transaction type, paying account, target and principal',()=>{
 const a=draft('first','expense',100,{categoryId:'expense:0'}),b={...a,id:'second'};assert(sameImportedTransaction(a,b));for(const diff of [{kind:'income'},{accountId:'wallet'},{toAccountId:'wallet'},{principalMinor:50}])assert(!sameImportedTransaction(a,{...b,...diff}));
});
