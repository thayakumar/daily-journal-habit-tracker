import { scrubTransactionCopies } from "./permanent-delete.ts";
import { projectLedgerPeriods } from "./project-periods.ts";
import { emptyPortfolio } from "../portfolio-model.ts";
import type { Workspace } from "../../workspace/model.ts";
import { type FinanceLedger, isLiability } from "./model.ts";
import { accountBalance } from "./calculations.ts";
import { todayMYT } from "./actions.ts";
/** Every saved entry counts immediately. Its snapshot is dated today at the latest, because Portfolio rejects future dates. */
function balanceDate(ledger: FinanceLedger, account: FinanceLedger["accounts"][number], today: string) {
  const latest = ledger.transactions.reduce(
    (d, t) =>
      t.status === "posted" &&
      t.balanceMode === "apply" &&
      t.date > d &&
      t.postings.some((x) => x.accountId === account.id)
        ? t.date
        : d,
    account.openingDate,
  );
  return latest > today ? today : latest;
}
/** True when saved Portfolio balances no longer match the transactions. */
export function ledgerBalancesDue(workspace: Workspace, today = todayMYT()): boolean {
  const ledger = workspace.financeLedger,
    p = workspace.financePortfolio;
  if (!ledger || !p) return false;
  return ledger.accounts.some((a) => {
    const value = accountBalance(ledger, a) / 100;
    if (isLiability(a)) {
      const debt = p.debtSnapshots.find((s) => s.id === `ledger:debt:${a.id}`);
      return !!debt && (debt.balance !== Math.max(0, value) || debt.date !== balanceDate(ledger, a, today));
    }
    const saved = p.snapshots.find((s) => s.id === `ledger:balance:${a.id}`);
    return !!saved && (saved.value !== value || saved.date !== balanceDate(ledger, a, today));
  });
}
/** New accounts share stable Portfolio IDs. Existing accounts require reviewed adoption. */
export function withLedger(
  workspace: Workspace,
  ledger: FinanceLedger,
  today = todayMYT(),
): Workspace {
  ledger = structuredClone(ledger);
  const p = structuredClone(workspace.financePortfolio ?? emptyPortfolio());
  const remaining = new Set(ledger.accounts.map((a) => a.id));
  for (const removed of workspace.financeLedger?.accounts ?? []) {
    if (remaining.has(removed.id)) continue;
    if (removed.portfolioAccountId?.startsWith("ledger:account:")) {
      const id = removed.portfolioAccountId;
      if (
        p.flows.some((f) => f.fromId === id || f.toId === id) ||
        p.allocations.some((a) => a.accountId === id) ||
        p.subscriptions.some((s) => s.accountId === id) ||
        p.snapshots.some(
          (s) => s.accountId === id && s.id !== `ledger:balance:${removed.id}`,
        )
      )
        throw Error(
          "This Portfolio account has additional history. Keep the account instead of deleting it.",
        );
      p.accounts = p.accounts.filter((a) => a.id !== id);
      p.snapshots = p.snapshots.filter(
        (s) => s.id !== `ledger:balance:${removed.id}`,
      );
    }
    if (removed.kind === "credit") {
      p.accounts = p.accounts.filter(
        (a) => a.id !== `ledger:credit:${removed.id}`,
      );
      p.snapshots = p.snapshots.filter(
        (s) => s.id !== `ledger:credit:${removed.id}`,
      );
    }
    if (removed.loanId?.startsWith("ledger:loan:")) {
      p.loans = p.loans.filter((l) => l.id !== removed.loanId);
      p.debtSnapshots = p.debtSnapshots.filter(
        (s) => s.id !== `ledger:debt:${removed.id}`,
      );
    }
  }
  for (const a of ledger.accounts) {
    if (!a.portfolioAccountId && !isLiability(a)) {
      a.portfolioAccountId = `ledger:account:${a.id}`;
      p.accounts.push({
        id: a.portfolioAccountId,
        name: a.name,
        kind: ["receivable", "credit", "loan"].includes(a.kind)
          ? "other"
          : (a.kind as
              "bank" | "cash" | "wallet" | "gold" | "investment" | "other"),
        liquid: ["bank", "cash", "wallet"].includes(a.kind),
        maskedRef: "",
        vaultUrl: "",
        costBasis: 0,
        planName: "",
        trackingFrom: a.openingDate,
      });
    }
    if (!a.loanId && isLiability(a)) {
      a.loanId = `ledger:loan:${a.id}`;
      p.loans.push({
        id: a.loanId,
        name: a.name,
        principal: Math.max(0, a.openingMinor / 100),
        balance: Math.max(0, a.openingMinor / 100),
        apr: 0,
        payment: 0,
        rateType: "reducing",
        asOf: a.openingDate,
        nextDue: a.openingDate,
        planName: "",
        startDate: a.openingDate,
      });
    }
    const linked = p.accounts.find((x) => x.id === a.portfolioAccountId);
    if (linked) {
      linked.name = a.name;
      linked.closedOn = a.closedOn;
    }
    const debt = p.loans.find((x) => x.id === a.loanId);
    if (debt) debt.name = a.name;

    const date = balanceDate(ledger, a, today);
    const value = accountBalance(ledger, a) / 100;
    if (value < 0 && a.kind !== "credit")
      throw Error(
        "This account would be overdrawn. Review the opening balance or record its overdraft as borrowing before posting this event.",
      );
    const updatedAt = new Date().toISOString();
    if (a.portfolioAccountId && !isLiability(a)) {
      if (!p.accounts.some((x) => x.id === a.portfolioAccountId))
        throw Error(
          "Linked Portfolio account no longer exists. Restore it before saving ledger changes.",
        );
      const id = `ledger:balance:${a.id}`;
      const row = {
        id,
        accountId: a.portfolioAccountId,
        cycleId: "",
        phase: "current" as const,
        date,
        value,
        units: 0,
        price: 0,
        updatedAt:
          p.snapshots.find(
            (s) => s.id === id && s.value === value && s.date === date,
          )?.updatedAt ?? updatedAt,
      };
      for (const existing of p.snapshots) {
        if (
          existing.id !== id &&
          existing.accountId === row.accountId &&
          existing.cycleId === row.cycleId &&
          existing.phase === row.phase &&
          existing.date === row.date &&
          !existing.supersededBy
        )
          existing.supersededBy = id;
      }
      p.snapshots = p.snapshots.filter((s) => s.id !== id);
      p.snapshots.push(row);
    }
    if (a.kind === "credit") {
      const creditId = `ledger:credit:${a.id}`;
      if (!p.accounts.some((x) => x.id === creditId))
        p.accounts.push({
          id: creditId,
          name: `${a.name} · credit owed to you`,
          kind: "other",
          liquid: false,
          maskedRef: "",
          vaultUrl: "",
          costBasis: 0,
          planName: "",
          trackingFrom: a.openingDate,
        });
      const previous = p.snapshots.find((s) => s.id === creditId);
      const creditValue = Math.max(0, -value);
      p.snapshots = p.snapshots.filter((s) => s.id !== creditId);
      p.snapshots.push({
        id: creditId,
        accountId: creditId,
        cycleId: "",
        phase: "current",
        date,
        value: creditValue,
        units: 0,
        price: 0,
        updatedAt:
          previous?.value === creditValue && previous.date === date
            ? previous.updatedAt
            : updatedAt,
      });
    }
    if (a.loanId && isLiability(a)) {
      if (!p.loans.some((x) => x.id === a.loanId))
        throw Error(
          "Linked Portfolio loan no longer exists. Restore it before saving ledger changes.",
        );
      const id = `ledger:debt:${a.id}`;
      for (const existing of p.debtSnapshots) {
        if (
          existing.id !== id &&
          existing.loanId === a.loanId &&
          existing.cycleId === "" &&
          existing.phase === "current" &&
          existing.date === date &&
          !existing.supersededBy
        )
          existing.supersededBy = id;
      }
      p.debtSnapshots = p.debtSnapshots.filter((s) => s.id !== id);
      p.debtSnapshots.push({
        id,
        loanId: a.loanId,
        cycleId: "",
        phase: "current",
        date,
        balance: Math.max(0, value),
        updatedAt:
          (workspace.financePortfolio?.debtSnapshots ?? []).find(
            (s) => s.id === id && s.balance === value && s.date === date,
          )?.updatedAt ?? updatedAt,
      });
    }
  }
  return {
    ...workspace,
    ...(ledger.deletedTransactionIds?.length?{financeLegacyHistory:scrubTransactionCopies(workspace.financeLegacyHistory??[],ledger.deletedTransactionIds) as Workspace["financeLegacyHistory"]}:{}),
    financeLedger: ledger,
    financePortfolio: projectLedgerPeriods(
      p,
      ledger,
      workspace.financePlanning,
      today,
    ),
  };
}
