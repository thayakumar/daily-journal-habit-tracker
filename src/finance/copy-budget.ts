import type { FinancePlanning, FinancePlanRow } from "./planning.ts";
export function previousBudgetRows(plan:FinancePlanning,cycleId:string):FinancePlanRow[]{
 const current=plan.cycles.find(c=>c.id===cycleId);if(!current)return [];
 const previous=plan.cycles.filter(c=>c.end<current.start).sort((a,b)=>b.end.localeCompare(a.end))[0];
 if(!previous)return [];
 const names=new Set(plan.rows.filter(r=>r.cycleId===cycleId&&r.kind==="budget").map(r=>r.name.trim().toLowerCase()));
 return plan.rows.filter(r=>r.cycleId===previous.id&&r.kind==="budget"&&!names.has(r.name.trim().toLowerCase()));
}
export function copyPreviousBudgets(plan:FinancePlanning,cycleId:string,makeId:()=>string):FinancePlanning{
 const rows=previousBudgetRows(plan,cycleId);if(!rows.length)return plan;
 const copied=rows.map(r=>({...r,id:makeId(),cycleId,categories:[...r.categories]}));
 return {...plan,rows:[...plan.rows,...copied]};
}
