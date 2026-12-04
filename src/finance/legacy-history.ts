import type { Workspace } from "../workspace/model.ts";
export interface FinanceLegacyRevision {
  id: string;
  at: string;
  section: "expense" | "portfolio" | "planning";
  entityId: string;
  before: unknown;
  after: unknown;
}
export function financeRevision(
  section: FinanceLegacyRevision["section"],
  entityId: string,
  before: unknown,
  after: unknown,
): FinanceLegacyRevision {
  return {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    section,
    entityId,
    before: structuredClone(before ?? null),
    after: structuredClone(after ?? null),
  };
}
export function appendFinanceRevision(
  workspace: Workspace,
  revision: FinanceLegacyRevision,
): Workspace {
  return {
    ...workspace,
    financeLegacyHistory: [...(workspace.financeLegacyHistory ?? []), revision],
  };
}

export function legacyExpenseImportKey(expense: {
  id: string;
  date: string;
  item: string;
  amount: number;
}): string | null {
  if (!expense.id.includes(":expense:")) return null;
  return `${expense.id.split(":expense:")[0]}:expense:v2:${encodeURIComponent(JSON.stringify([expense.date, expense.item.trim().toLowerCase(), Math.round(expense.amount * 100)]))}`;
}
