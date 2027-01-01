import test from "node:test";
import assert from "node:assert/strict";
import { createWorkspace } from "../src/workspace/model.ts";
import { emptyLedger } from "../src/finance/ledger/model.ts";
import { emptyPortfolio, latestSnapshot, portfolioCycleError } from "../src/finance/portfolio-model.ts";
import { applyLedgerAction as apply } from "../src/finance/ledger/actions.ts";
import { ledgerBalancesDue, withLedger } from "../src/finance/ledger/workspace.ts";
import { buildAccountHistory } from "../src/finance/ledger/history-filter.ts";
import { ledgerSummary } from "../src/finance/ledger/calculations.ts";

const today = "2027-01-01", next = "2027-01-02";
const cycles = [
  { id: "dec", month: "2026-12", start: "2026-12-01", end: today },
  { id: "jan", month: "2027-01", start: next, end: "2027-02-01" },
];
const draft = (extra = {}) => ({ id: "t", requestId: "r", kind: "expense", date: next, description: "Large purchase", amountMinor: 222185, accountId: "mae", categoryId: "expense:0", ...extra });
function seed() {
  let l = emptyLedger();
  for (const [id, kind] of [["mae", "bank"], ["gold", "gold"]])
    l = apply(l, { type: "save_account", account: { id, name: id, kind, openingDate: "2026-12-01", openingMinor: 500000, openingCutoff: "start" } }, today);
  return l;
}
const workspace = () => ({ ...createWorkspace(), financePortfolio: emptyPortfolio(), financePlanning: { defaultStartDay: 1, cycles, rows: [] } });
const value = (w, id = "mae") => latestSnapshot(w.financePortfolio, `ledger:account:${id}`).value;

test("a payment for the next salary cycle counts in current balances immediately, not in the closed cycle", () => {
  const l = apply(seed(), { type: "create_transaction", draft: draft() }, today);
  const w = withLedger(workspace(), l, today);
  assert.equal(value(w), 2778.15);
  const closing = w.financePortfolio.snapshots.find((s) => s.id === "ledger:period:mae:dec:closing");
  assert.equal(closing.value, 5000);
  assert.equal(closing.date, today);
  assert.equal(buildAccountHistory(l, l.accounts.find((a) => a.id === "mae")).currentBalanceMinor, 277815);
  // Balances saved by the earlier version repair themselves.
  const stale = structuredClone(w);
  Object.assign(stale.financePortfolio.snapshots.find((s) => s.id === "ledger:balance:mae"), { value: 5000 });
  assert.equal(ledgerBalancesDue(stale, today), true);
  assert.equal(value(withLedger(stale, l, today)), 2778.15);
  assert.equal(ledgerSummary(l, next, "2027-02-01").spendingMinor, 222185);
  assert.equal(portfolioCycleError(w.financePortfolio, cycles, today), "");
  assert.equal(ledgerBalancesDue(w, today), false);
  assert.equal(ledgerBalancesDue(w, next), true);
  const later = withLedger(w, w.financeLedger, next);
  assert.equal(value(later), 2778.15);
  assert.equal(ledgerBalancesDue(later, next), false);
});

test("an upcoming gold purchase adds no future-dated portfolio movement", () => {
  const l = apply(seed(), { type: "create_transaction", draft: draft({ kind: "asset_purchase", toAccountId: "gold" }) }, today);
  const w = withLedger(workspace(), l, today);
  assert.equal(w.financePortfolio.flows.length, 0);
  assert.equal(portfolioCycleError(w.financePortfolio, cycles, today), "");
  const later = withLedger(w, l, next);
  assert.equal(later.financePortfolio.flows.length, 1);
  assert.equal(value(later, "gold"), 7221.85);
});

test("mistyped years and upcoming overdrafts are still rejected", () => {
  assert.throws(() => apply(seed(), { type: "create_transaction", draft: draft({ date: "2072-01-02" }) }, today), /two months/);
  const l = apply(seed(), { type: "create_transaction", draft: draft({ amountMinor: 600000 }) }, today);
  assert.throws(() => withLedger(workspace(), l, today), /overdrawn/);
});

test("a same-day manual valuation still wins over the derived ledger balance", () => {
  const w = withLedger(workspace(), seed(), today);
  w.financePortfolio.snapshots.push({ id: "manual", accountId: "ledger:account:gold", cycleId: "", phase: "current", date: today, value: 5100, units: 0, price: 0, updatedAt: "2099-01-01T00:00:00.000Z" });
  assert.equal(value(w, "gold"), 5100);
});
