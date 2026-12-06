import type { FinancePlanning } from "./planning.ts";
import { dueCount, type FinancePortfolio } from "./portfolio-model.ts";

/** Recurring charges preload bills; loan forecasts never write to this list. */
export function syncSubscriptionBills(plan: FinancePlanning, portfolio: FinancePortfolio, today: string, cycleId?: string): FinancePlanning {
  let rows=[...plan.rows];
  for(const cycle of plan.cycles){
    if(cycleId&&cycle.id!==cycleId)continue;
    if(cycle.end<today)continue;
    const current=cycle.start<=today;
    const prefix="portfolio:subscription:";
    if(!current)rows=rows.filter(r=>!(r.cycleId===cycle.id&&r.kind==="commitment"&&r.id.startsWith(prefix)&&!plan.commitmentOverrides?.includes(r.id)));
    for(const subscription of portfolio.subscriptions){
      const id=`${prefix}${subscription.id}:${cycle.id}`;
      if(plan.commitmentOverrides?.includes(id)||(current&&rows.some(r=>r.id===id)))continue;
      if(!subscription.active||subscription.startDate>cycle.end)continue;
      const names=[subscription.name,subscription.planName].filter(Boolean).map(name=>name.trim().toLowerCase());
      if(rows.some(r=>r.cycleId===cycle.id&&r.kind==="commitment"&&!r.id.startsWith("portfolio:")&&names.includes(r.name.trim().toLowerCase())))continue;
      const count=dueCount(subscription.nextDue,subscription.frequency,{...cycle,start:subscription.startDate>cycle.start?subscription.startDate:cycle.start});
      const amount=Math.round(subscription.amount*count*100)/100;
      if(amount>0)rows.push({id,cycleId:cycle.id,kind:"commitment",name:subscription.name,amount,categories:[],liquid:false});
    }
  }
  return {...plan,rows};
}
