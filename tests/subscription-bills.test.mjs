import test from "node:test";
import assert from "node:assert/strict";
import { syncSubscriptionBills } from "../src/finance/subscription-bills.ts";
import { emptyPortfolio } from "../src/finance/portfolio-model.ts";
import { synchronizePortfolioPlan } from "../src/finance/sync-portfolio-plan.ts";
const today="2026-12-06";
const cycles=[{id:"old",month:"2026-11",start:"2026-10-26",end:"2026-11-25"},{id:"current",month:"2026-12",start:"2026-11-26",end:"2026-12-25"},{id:"next",month:"2027-01",start:"2026-12-26",end:"2027-01-25"}];
const plan=()=>({defaultStartDay:26,cycles:structuredClone(cycles),rows:[]});
const subscription={id:"music",name:"Music",amount:15.9,frequency:"monthly",nextDue:"2026-12-01",active:true,accountId:"",manageUrl:"",planName:"",startDate:"2026-10-01"};
function portfolio(){return {...emptyPortfolio(),subscriptions:[structuredClone(subscription)]};}
test("subscription charges preload current and future cycles once, without changing historical months",()=>{
 const p=portfolio(),first=syncSubscriptionBills(plan(),p,today);
 assert.deepEqual(first.rows.map(r=>[r.cycleId,r.amount]),[["current",15.9],["next",15.9]]);
 assert.deepEqual(syncSubscriptionBills(first,p,today).rows,first.rows);
 const newPlan={...first,cycles:[...first.cycles,{id:"future",month:"2027-02",start:"2027-01-26",end:"2027-02-25"}]};
 assert.equal(syncSubscriptionBills(newPlan,p,today).rows.find(r=>r.cycleId==="future").amount,15.9);
 const edited=structuredClone(p);edited.subscriptions[0].amount=20;
 const next=syncSubscriptionBills(first,edited,today);
 assert.equal(next.rows.find(r=>r.cycleId==="current").amount,15.9);
 assert.equal(next.rows.find(r=>r.cycleId==="next").amount,20);
 edited.subscriptions[0].active=false;
 const stopped=syncSubscriptionBills(next,edited,today);
 assert.deepEqual(stopped.rows.map(r=>r.cycleId),["current"]);
});
test("exact manually entered or adjusted invoices take priority over recurring charges",()=>{
 const p=portfolio(),manual={id:"invoice",cycleId:"current",kind:"commitment",name:"music",amount:12,categories:[],liquid:false};
 const result=syncSubscriptionBills({...plan(),rows:[manual]},p,today);
 assert.equal(result.rows.filter(r=>r.cycleId==="current").length,1);
 assert.deepEqual(result.rows.find(r=>r.id==="invoice"),manual);
 const id="portfolio:subscription:music:next",custom={...manual,id,cycleId:"next",amount:11};
 const overridden=syncSubscriptionBills({...plan(),rows:[custom],commitmentOverrides:[id]},p,today);
 assert.equal(overridden.rows.find(r=>r.id===id).amount,11);
});
test("billing frequency, start dates, and selected-cycle sync determine the exact charge",()=>{
 const p=portfolio();p.subscriptions[0]={...subscription,frequency:"yearly",nextDue:"2027-01-05",startDate:"2026-12-10",amount:120};
 const yearly=syncSubscriptionBills(plan(),p,today);
 assert.deepEqual(yearly.rows.map(r=>[r.cycleId,r.amount]),[["next",120]]);
 const scoped=syncSubscriptionBills(plan(),portfolio(),today,"next");
 assert.deepEqual(scoped.rows.map(r=>r.cycleId),["next"]);
 const before=emptyPortfolio(),after=portfolio();
 assert.equal(synchronizePortfolioPlan(plan(),before,after,today).rows.length,2);
});

test("saved loan instalments preload once by due dates, preserve manual bills and stop future bills at payoff",()=>{
 const p=emptyPortfolio();p.loans=[{id:"bike",name:"Bike loan",principal:5000,balance:3000,apr:5,payment:200,rateType:"reducing",asOf:"2026-11-01",nextDue:"2026-12-10",startDate:"2025-01-01",planName:""}];
 const first=syncSubscriptionBills(plan(),p,today);
 assert.deepEqual(first.rows.map(r=>[r.cycleId,r.amount]),[["current",200],["next",200]]);
 assert.deepEqual(syncSubscriptionBills(first,p,today).rows,first.rows);
 const changed=structuredClone(p);changed.loans[0].payment=250;
 const second=syncSubscriptionBills(first,changed,today);
 assert.equal(second.rows.find(r=>r.cycleId==="current").amount,250);
 assert.equal(second.rows.find(r=>r.cycleId==="next").amount,250);
 changed.debtSnapshots=[{id:"paid",loanId:"bike",cycleId:"",phase:"current",date:today,balance:0,updatedAt:today+"T00:00:00Z"}];
 assert.deepEqual(syncSubscriptionBills(second,changed,today).rows,[]);
 const manual={id:"invoice",cycleId:"current",kind:"commitment",name:"Bike loan",amount:180,categories:[],liquid:false};
 const third=syncSubscriptionBills({...plan(),rows:[manual]},p,today);
 assert.equal(third.rows.filter(r=>r.cycleId==="current").length,1);assert.equal(third.rows[0].amount,180);
 p.loans[0].nextDue="2027-01-10";
 assert.deepEqual(syncSubscriptionBills(plan(),p,today).rows.map(r=>r.cycleId),["next"]);
 const synced=synchronizePortfolioPlan(plan(),emptyPortfolio(),p,today);
 assert.equal(synced.rows[0].id,"portfolio:loan:bike:next");
});

test("a January 10 instalment is excluded from the November 26–December 27 cycle and appears in the next cycle",()=>{
 const p=emptyPortfolio(),base={principal:1000,balance:500,apr:0,payment:100,rateType:'reducing',asOf:'2026-11-17',startDate:'2026-01-01',planName:''};p.loans=[{...base,id:'ptptn',name:'Education loan',nextDue:'2026-12-02'},{...base,id:'shopee',name:'Shopping loan',payment:200,nextDue:'2027-01-10'}];
 const result=syncSubscriptionBills({defaultStartDay:26,cycles:[{id:'dec',month:'2026-12',start:'2026-11-26',end:'2026-12-27'},{id:'jan',month:'2027-01',start:'2026-12-28',end:'2027-01-27'}],rows:[]},p,'2026-12-07');
 assert.deepEqual(result.rows.filter(r=>r.cycleId==='dec').map(r=>r.name),['Education loan']);assert.equal(result.rows.find(r=>r.cycleId==='jan'&&r.name==='Shopping loan').amount,200);assert.equal(p.loans[1].nextDue,'2027-01-10');
});


test("changing a loan due date refreshes unedited current bills and repairs already-stale bills",()=>{
 const p=emptyPortfolio();p.loans=[{id:"education",name:"Education loan",principal:1000,balance:800,apr:1,payment:100,rateType:"flat",asOf:today,nextDue:"2026-12-02",startDate:"2026-01-01",planName:""}];
 const first=syncSubscriptionBills(plan(),p,today),before=structuredClone(p);
 p.loans[0].nextDue="2027-01-02";p.loans[0].payment=90;
 const moved=synchronizePortfolioPlan(first,before,p,today);
 assert.equal(moved.rows.some(r=>r.cycleId==="current"),false);
 assert.equal(moved.rows.find(r=>r.cycleId==="next").amount,90);
 // Opening Monthly Budget also repairs a stale saved row without another loan edit.
 assert.deepEqual(syncSubscriptionBills(first,p,today).rows,moved.rows);
 assert.deepEqual(syncSubscriptionBills(moved,p,today).rows,moved.rows);
 p.loans[0].nextDue="2026-12-12";
 assert.equal(syncSubscriptionBills(moved,p,today).rows.find(r=>r.cycleId==="current").amount,90);
});

test("schedule refresh preserves payment-linked, manually overridden and closed-cycle loan bills",()=>{
 const p=emptyPortfolio();p.loans=[{id:"education",name:"Education loan",principal:1000,balance:800,apr:1,payment:100,rateType:"flat",asOf:today,nextDue:"2026-12-02",startDate:"2026-01-01",planName:""}];
 const first=syncSubscriptionBills(plan(),p,today),id="portfolio:loan:education:current",bill=first.rows.find(r=>r.id===id);
 p.loans[0].nextDue="2027-01-02";
 const manual=syncSubscriptionBills({...first,commitmentOverrides:[id]},p,today);
 assert.deepEqual(manual.rows.find(r=>r.id===id),bill);
 const ledger={occurrences:[{id:`plan:${id}`,sourceId:id}]};
 assert.deepEqual(syncSubscriptionBills(first,p,today,undefined,ledger).rows.find(r=>r.id===id),bill);
 const historical={...bill,id:"portfolio:loan:education:old",cycleId:"old"};
 const closed=syncSubscriptionBills({...first,rows:[...first.rows,historical]},p,today);
 assert.deepEqual(closed.rows.find(r=>r.id===historical.id),historical);
 const scoped=syncSubscriptionBills(first,p,today,"next");
 assert.deepEqual(scoped.rows.find(r=>r.id===id),bill);
});
