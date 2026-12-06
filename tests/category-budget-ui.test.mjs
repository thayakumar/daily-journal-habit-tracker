import test from 'node:test';import assert from 'node:assert/strict';
import {categoryAppearance} from '../src/finance/ledger/category-style.ts';
import {emptyLedger,isFinanceLedger} from '../src/finance/ledger/model.ts';
import {applyLedgerAction} from '../src/finance/ledger/actions.ts';
import {previousBudgetRows,copyPreviousBudgets} from '../src/finance/copy-budget.ts';
test('category appearance persists through edits without changing financial references; old categories get readable defaults',()=>{
 let l=emptyLedger();const c=l.categories[0];
 assert.ok(categoryAppearance({name:'Groceries'}).emoji);
 l=applyLedgerAction(l,{type:'save_category',category:{...c,emoji:'🛒',color:'#7E22CE'}});
 assert.equal(isFinanceLedger(l),true);assert.equal(l.categories[0].emoji,'🛒');assert.equal(l.categories[0].id,c.id);
 assert.deepEqual(categoryAppearance(l.categories[0]),{emoji:'🛒',color:'#7E22CE'});
 assert.throws(()=>applyLedgerAction(l,{type:'save_category',category:{...c,color:'red;position:absolute'}}),/color|pattern/);
});
test('copy previous budget copies amounts/categories only, skips existing names and is repeat-safe',()=>{
 const p={defaultStartDay:26,cycles:[{id:'previous',month:'2026-11',start:'2026-10-26',end:'2026-11-25'},{id:'now',month:'2026-12',start:'2026-11-26',end:'2026-12-25'}],rows:[{id:'a',cycleId:'previous',kind:'budget',name:'Groceries',amount:300,categories:['Groceries'],liquid:false},{id:'b',cycleId:'previous',kind:'commitment',name:'Rent',amount:1000,categories:[],liquid:false}]};
 assert.deepEqual(previousBudgetRows(p,'previous'),[]);
 const copied=copyPreviousBudgets(p,'now',()=> 'new');assert.equal(copied.rows.length,3);assert.equal(copied.rows[2].amount,300);assert.equal(copied.rows[2].cycleId,'now');assert.equal(copied.rows[2].id,'new');assert.notEqual(copied.rows[2].categories,p.rows[0].categories);
 assert.equal(copyPreviousBudgets(copied,'now',()=> 'again'),copied);
 const existing={...p,rows:[...p.rows,{...p.rows[0],id:'manual',cycleId:'now',name:' groceries ',amount:450}]};
 assert.equal(copyPreviousBudgets(existing,'now',()=> 'again'),existing);assert.equal(existing.rows[2].amount,450);
 assert.equal(copyPreviousBudgets({...p,cycles:[]},'missing',()=> 'none').rows.length,2);
});
