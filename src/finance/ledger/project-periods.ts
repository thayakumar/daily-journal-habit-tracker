import {
  type FinancePortfolio,
  type PortfolioSnapshot,
  type DebtSnapshot,
} from "../portfolio-model.ts";
import type { FinancePlanning } from "../planning.ts";
import { type FinanceLedger, isLiability } from "./model.ts";
import { accountBalance } from "./calculations.ts";
/** Derive boundaries and capital movements from reviewed anchors, never from guessed old events. */
export function projectLedgerPeriods(
  p: FinancePortfolio,
  ledger: FinanceLedger,
  plan: FinancePlanning | undefined,
  today: string,
): FinancePortfolio {
  const timestamp = new Date().toISOString();
  const oldSnapshots = new Map(p.snapshots.map((s) => [s.id, s]));
  const oldDebts = new Map(p.debtSnapshots.map((s) => [s.id, s]));
  p.snapshots = p.snapshots.filter((s) => !s.id.startsWith("ledger:period:"));
  p.debtSnapshots = p.debtSnapshots.filter(
    (s) => !s.id.startsWith("ledger:period:"),
  );
  p.flows = p.flows.filter((f) => !f.id.startsWith("ledger:flow:"));
  for (const a of ledger.accounts) {
    for (const cycle of plan?.cycles ?? []) {
      for (const phase of ["opening", "closing"] as const) {
        const date = phase === "opening" ? cycle.start : cycle.end;
        if (
          date > today ||
          date < a.openingDate ||
          (phase === "opening" &&
            date === a.openingDate &&
            a.openingCutoff === "end") ||
          (a.closedOn && a.closedOn < cycle.start)
        )
          continue;
        const minor =
          phase === "closing"
            ? accountBalance(ledger, a, date)
            : a.openingMinor +
              ledger.transactions
                .filter(
                  (t) =>
                    t.status === "posted" &&
                    t.balanceMode === "apply" &&
                    t.date < date,
                )
                .flatMap((t) => t.postings)
                .filter((x) => x.accountId === a.id)
                .reduce((n, x) => n + x.deltaMinor, 0);
        const id = `ledger:period:${a.id}:${cycle.id}:${phase}`;
        if (a.portfolioAccountId && !isLiability(a)) {
          const value = minor / 100;
          const before = oldSnapshots.get(id);
          const row: PortfolioSnapshot = {
            id,
            accountId: a.portfolioAccountId,
            cycleId: cycle.id,
            phase,
            date,
            value,
            units: 0,
            price: 0,
            updatedAt:
              before?.date === date && before.value === value
                ? before.updatedAt
                : timestamp,
          };
          for (const old of p.snapshots) {
            if (
              old.id !== id &&
              old.accountId === row.accountId &&
              old.cycleId === cycle.id &&
              old.phase === phase &&
              !old.supersededBy
            )
              old.supersededBy = id;
          }
          p.snapshots.push(row);
        }
        if (a.loanId && isLiability(a)) {
          const balance = Math.max(0, minor / 100);
          const before = oldDebts.get(id);
          const row: DebtSnapshot = {
            id,
            loanId: a.loanId,
            cycleId: cycle.id,
            phase,
            date,
            balance,
            updatedAt:
              before?.date === date && before.balance === balance
                ? before.updatedAt
                : timestamp,
          };
          for (const old of p.debtSnapshots) {
            if (
              old.id !== id &&
              old.loanId === row.loanId &&
              old.cycleId === cycle.id &&
              old.phase === phase &&
              !old.supersededBy
            )
              old.supersededBy = id;
          }
          p.debtSnapshots.push(row);
        }
        if (a.kind === "credit") {
          const creditId = `${id}:credit`,
            value = Math.max(0, -minor / 100);
          const before = oldSnapshots.get(creditId);
          p.snapshots.push({
            id: creditId,
            accountId: `ledger:credit:${a.id}`,
            cycleId: cycle.id,
            phase,
            date,
            value,
            units: 0,
            price: 0,
            updatedAt:
              before?.date === date && before.value === value
                ? before.updatedAt
                : timestamp,
          });
        }
      }
    }
  }
  for (const t of ledger.transactions.filter(
    (t) =>
      t.status === "posted" &&
      t.balanceMode === "apply" &&
      t.date <= today &&
      t.kind !== "adjustment",
  )) {
    t.postings.forEach((posting, index) => {
      const a = ledger.accounts.find((a) => a.id === posting.accountId);
      if (
        !a?.portfolioAccountId ||
        !["investment", "gold"].includes(a.kind) ||
        !posting.deltaMinor
      )
        return;
      const positive = posting.deltaMinor > 0;
      p.flows.push({
        id: `ledger:flow:${t.id}:${index}`,
        cycleId: "",
        date: t.date,
        kind: positive
          ? "contribution"
          : t.kind === "fee"
            ? "fee"
            : "withdrawal",
        fromId: positive ? "" : a.portfolioAccountId,
        toId: positive ? a.portfolioAccountId : "",
        amount: Math.abs(posting.deltaMinor) / 100,
        budgetIncluded: true,
      });
    });
  }
  return p;
}
