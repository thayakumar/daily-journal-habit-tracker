import type { FinanceLedger } from "./ledger/model.ts";
import type { FinancePlanning } from "./planning.ts";
import { dueCount, loanCurrentBalance, type FinancePortfolio } from "./portfolio-model.ts";

/** Known recurring charges preload bills; manually adjusted invoices stay authoritative. */
export function syncRecurringBills(plan: FinancePlanning, portfolio: FinancePortfolio, today: string, cycleId?: string, ledger?: FinanceLedger): FinancePlanning {
  let rows=[...plan.rows];
  // A persisted occurrence is payment/history-linked. Keep its exact bill even
  // when the loan schedule moves; previews alone never persist occurrences.
  const linkedBills=new Set(ledger?.occurrences.map(o=>o.sourceId).filter(Boolean)??[]);
  for(const cycle of plan.cycles){
    if(cycleId&&cycle.id!==cycleId)continue;
    if(cycle.end<today)continue;
    const current=cycle.start<=today;
    const prefix="portfolio:";
    rows=rows.filter(r=>!(r.cycleId===cycle.id&&r.kind==="commitment"&&
      (current ? r.id.startsWith("portfolio:loan:") : /^portfolio:(subscription|loan):/.test(r.id))&&
      !plan.commitmentOverrides?.includes(r.id)&&!linkedBills.has(r.id)));
    const charges=[
      ...portfolio.subscriptions.map(s=>({...s,kind:"subscription",enabled:s.active})),
      ...portfolio.loans.map(l=>({id:l.id,name:l.name,planName:l.planName,amount:l.payment,frequency:"monthly" as const,nextDue:l.nextDue,startDate:l.startDate,kind:"loan",enabled:loanCurrentBalance(portfolio,l).balance>0})),
    ];
    for(const charge of charges){
      const id=`${prefix}${charge.kind}:${charge.id}:${cycle.id}`;
      if(plan.commitmentOverrides?.includes(id)||rows.some(r=>r.id===id))continue;
      if(!charge.enabled||charge.startDate>cycle.end)continue;
      const names=[charge.name,charge.planName].filter(Boolean).map(name=>name.trim().toLowerCase());
      if(rows.some(r=>r.cycleId===cycle.id&&r.kind==="commitment"&&!r.id.startsWith("portfolio:")&&names.includes(r.name.trim().toLowerCase())))continue;
      const start=[cycle.start,charge.startDate,...(charge.kind==="loan"?[charge.nextDue]:[])].sort().at(-1)!;
      const count=start>cycle.end?0:dueCount(charge.nextDue,charge.frequency,{...cycle,start});
      const amount=Math.round(charge.amount*count*100)/100;
      if(amount>0)rows.push({id,cycleId:cycle.id,kind:"commitment",name:charge.name,amount,categories:[],liquid:false});
    }
  }
  return {...plan,rows};
}

/** Compatibility for older imports; both kinds now use the same invoice rules. */
export const syncSubscriptionBills=syncRecurringBills;
