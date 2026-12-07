import { latestSnapshot, loanCurrentBalance, type FinancePortfolio } from "../portfolio-model.ts";
import type { FinancePlanning } from "../planning.ts";
import { parseMoneyMinor, type FinanceLedger, type TransactionDraft } from "./model.ts";
import type { LedgerAction } from "./actions.ts";

/** Offer monthly plan choices without writing a second copy just by opening a page. */
export function entryLedger(ledger: FinanceLedger, plan?: FinancePlanning, portfolio?: FinancePortfolio): FinanceLedger {
  const result = structuredClone(ledger);
  // Portfolio banks with a recorded balance are usable immediately; persist the
  // connection only with an explicit transaction, never just by opening a page.
  for(const account of portfolio?.accounts??[]){
    if(!["bank","cash","wallet"].includes(account.kind)||account.closedOn||account.id.startsWith("ledger:credit:")||result.accounts.some(a=>a.portfolioAccountId===account.id))continue;
    const snapshot=latestSnapshot(portfolio!,account.id);
    if(!snapshot)continue;
    result.accounts.push({id:`portfolio-cash:${account.id}`,portfolioAccountId:account.id,name:account.name,kind:account.kind as "bank"|"cash"|"wallet",openingDate:snapshot.date,openingMinor:Math.round(snapshot.value*100),openingCutoff:"start"});
  }

  for(const loan of portfolio?.loans??[]){
    if(result.accounts.some(a=>a.loanId===loan.id))continue;
    const debt=loanCurrentBalance(portfolio!,loan);
    result.accounts.push({id:`portfolio-loan:${loan.id}`,loanId:loan.id,name:loan.name,kind:"loan",openingDate:debt.date,openingMinor:Math.round(debt.balance*100),openingCutoff:"start"});
  }
  for(const asset of portfolio?.accounts??[]){
    if(!["investment","gold","other"].includes(asset.kind)||asset.closedOn||asset.id.startsWith("ledger:credit:")||result.accounts.some(a=>a.portfolioAccountId===asset.id))continue;
    const snapshot=latestSnapshot(portfolio!,asset.id);if(!snapshot)continue;
    result.accounts.push({id:`portfolio-asset:${asset.id}`,portfolioAccountId:asset.id,name:asset.name,kind:asset.kind as "investment"|"gold"|"other",openingDate:snapshot.date,openingMinor:Math.round(snapshot.value*100),openingCutoff:"start"});
  }
  if (!result.categories.some(c => c.kind === "expense" && !c.archived && c.name.toLowerCase() === "commitments")) {
    let id = "expense:commitments";
    while (result.categories.some(c => c.id === id)) id += ":new";
    result.categories.push({ id, name: "Commitments", kind: "expense" });
  }
  for (const row of plan?.rows ?? []) {
    const cycle = plan?.cycles.find(c => c.id === row.cycleId);
    if (!cycle) continue;
    const id = `plan:${row.id}`;
    if (row.kind === "budget" && !result.budgets.some(b => b.id === id))
      result.budgets.push({ id, name: row.name, start: cycle.start, end: cycle.end, limitMinor: parseMoneyMinor(row.amount), accountIds: [], categoryIds: [], kind: "daily", cycleId: cycle.id });
    if (row.kind === "commitment" && !result.occurrences.some(o => o.id === id))
      result.occurrences.push({ id, name: row.name, kind: "expense", dueDate: cycle.start, expectedMinor: parseMoneyMinor(row.amount), state: "scheduled", cycleId: cycle.id, sourceId: row.id, note: "Exact bill amount from Fixed commitments. Payment is recorded once in Transactions." });
    const occurrence = result.occurrences.find(o => o.id === id && o.sourceId === row.id);
    if (row.kind === "commitment" && occurrence) {
      occurrence.name = row.name;
      occurrence.expectedMinor = parseMoneyMinor(row.amount);
    }
    const budget = result.budgets.find(b => b.id === id && b.cycleId === cycle.id);
    if (row.kind === "budget" && budget) {
      budget.name = row.name;
      budget.limitMinor = parseMoneyMinor(row.amount);
    }
  }
  return result;
}

/** Persist only referenced plan choices, in the same atomic update as the payment. */
export function entryDependencies(saved: FinanceLedger, choices: FinanceLedger, draft: TransactionDraft): LedgerAction[] {
  const actions: LedgerAction[] = [];
  const accountIds=new Set([draft.accountId,draft.toAccountId,...(draft.payments??[]).map(p=>p.accountId)]);
  for(const account of choices.accounts)
    if(accountIds.has(account.id)&&!saved.accounts.some(a=>a.id===account.id))actions.push({type:"save_account",account});

  const categoryIds = new Set([draft.categoryId, ...(draft.allocations ?? []).map(a => a.categoryId)]);
  const budgetIds = new Set([draft.budgetId, ...(draft.allocations ?? []).map(a => a.budgetId)]);
  for (const category of choices.categories)
    if (categoryIds.has(category.id) && !saved.categories.some(c => c.id === category.id)) actions.push({ type: "save_category", category });
  for (const budget of choices.budgets)
    if (budgetIds.has(budget.id) && JSON.stringify(saved.budgets.find(b => b.id === budget.id)) !== JSON.stringify(budget)) actions.push({ type: "save_budget", budget });
  const occurrence = choices.occurrences.find(o => o.id === draft.occurrenceId);
  if (occurrence && JSON.stringify(saved.occurrences.find(o => o.id === occurrence.id)) !== JSON.stringify(occurrence)) actions.push({ type: "save_occurrence", occurrence });
  return actions;
}
