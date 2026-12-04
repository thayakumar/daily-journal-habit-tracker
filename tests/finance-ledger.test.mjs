import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyLedger,
  isFinanceLedger,
  parseMoneyMinor,
} from "../src/finance/ledger/model.ts";
import { applyLedgerAction as apply } from "../src/finance/ledger/actions.ts";
import {
  accountBalance,
  ledgerSummary,
  budgetResult,
  occurrenceResult,
  checkpointResult,
} from "../src/finance/ledger/calculations.ts";
import { mergeLedgers } from "../src/finance/ledger/merge.ts";
const today = "2026-12-04";
let seq = 0;
function account(l, id, kind, openingMinor = 0) {
  return apply(
    l,
    {
      type: "save_account",
      account: {
        id,
        name: id,
        kind,
        openingDate: "2026-01-01",
        openingMinor,
        openingCutoff: "start",
      },
    },
    today,
  );
}
function post(l, kind, amountMinor, accountId, extra = {}) {
  const id = `event-${++seq}`;
  return apply(
    l,
    {
      type: "create_transaction",
      draft: {
        id,
        requestId: id,
        kind,
        amountMinor,
        accountId,
        date: "2026-11-28",
        description: id,
        categoryId: kind === "income" ? "income:0" : "expense:0",
        ...extra,
      },
    },
    today,
  );
}
const balance = (l, id, date) =>
  accountBalance(
    l,
    l.accounts.find((a) => a.id === id),
    date,
  );
const summary = (l) => ledgerSummary(l, "2026-11-27", "2026-12-26");
test("actual salary, hibah, cash, commitments and large purchases reconcile independently", () => {
  let l = account(emptyLedger(), "MAE", "bank", 100000);
  l = account(l, "Shopee", "bank", 400000);
  l = account(l, "Cash", "cash");
  for (const [id, kind, limitMinor] of [
    ["daily", "daily", 60000],
    ["large", "oneoff", 250000],
  ])
    l = apply(
      l,
      {
        type: "save_budget",
        budget: {
          id,
          name: id,
          kind,
          start: "2026-11-27",
          end: "2026-12-26",
          limitMinor,
          accountIds: [],
          categoryIds: [],
        },
      },
      today,
    );
  l = apply(
    l,
    {
      type: "save_occurrence",
      occurrence: {
        id: "rent",
        name: "Rent",
        kind: "expense",
        dueDate: "2026-11-28",
        expectedMinor: 100000,
        state: "scheduled",
      },
    },
    today,
  );
  l = post(l, "income", 400000, "MAE");
  l = post(l, "income", 1, "MAE", { categoryId: "income:1" });
  l = post(l, "income", 5000, "Cash");
  l = post(l, "expense", 100000, "MAE", {
    categoryId: "expense:2",
    occurrenceId: "rent",
  });
  l = post(l, "expense", 30000, "MAE", { budgetId: "daily" });
  l = post(l, "expense", 200000, "Shopee", { budgetId: "large" });
  const purchase = l.transactions.at(-1);
  l = post(l, "transfer", 50000, "MAE", { toAccountId: "Shopee" });
  assert.deepEqual(
    [balance(l, "MAE"), balance(l, "Shopee"), balance(l, "Cash")],
    [320001, 250000, 5000],
  );
  assert.deepEqual(summary(l), {
    incomeMinor: 405001,
    spendingMinor: 330000,
    surplusMinor: 75001,
    assetsMinor: 575001,
    debtMinor: 0,
    netWorthMinor: 575001,
  });
  assert.equal(budgetResult(l, "daily").remainingMinor, 30000);
  assert.equal(budgetResult(l, "large").remainingMinor, 50000);
  assert.deepEqual(occurrenceResult(l, "rent"), {
    paidMinor: 100000,
    outstandingMinor: 0,
  });
  l = apply(
    l,
    {
      type: "save_checkpoint",
      checkpoint: {
        id: "statement",
        accountId: "Shopee",
        date: "2026-12-01",
        observedMinor: 230000,
        note: "Check missing transaction",
        createdAt: "",
      },
    },
    today,
  );
  assert.equal(checkpointResult(l, "statement").differenceMinor, -20000);
  assert.equal(balance(l, "Shopee"), 250000);
  l = apply(
    l,
    {
      type: "edit_transaction",
      id: purchase.id,
      draft: {
        ...purchase.draft,
        requestId: "edit-purchase",
        amountMinor: 180000,
      },
    },
    today,
  );
  assert.equal(balance(l, "Shopee"), 270000);
  assert.equal(summary(l).surplusMinor, 95001);
  assert.equal(budgetResult(l, "daily").remainingMinor, 30000);
  assert.equal(
    l.history.findLast((h) => h.action === "edit_transaction").before
      .amountMinor,
    200000,
  );
  assert.ok(isFinanceLedger(l));
});
test("wallet purchase and credit repayment preserve net worth; correction, reversal and retry", () => {
  let l = account(emptyLedger(), "bank", "bank", 100000);
  l = account(l, "wallet", "wallet");
  l = account(l, "card", "credit");
  l = post(l, "transfer", 10000, "bank", { toAccountId: "wallet" });
  l = post(l, "expense", 3500, "wallet");
  const grocery = l.transactions.at(-1);
  l = post(l, "expense", 8000, "card");
  l = post(l, "debt_repayment", 5000, "bank", {
    toAccountId: "card",
    principalMinor: 5000,
  });
  assert.deepEqual(
    [
      balance(l, "bank"),
      balance(l, "wallet"),
      balance(l, "card"),
      summary(l).spendingMinor,
      summary(l).netWorthMinor,
    ],
    [85000, 6500, 3000, 11500, 88500],
  );
  l = apply(
    l,
    {
      type: "edit_transaction",
      id: grocery.id,
      draft: { ...grocery.draft, amountMinor: 3000, requestId: "edit-grocery" },
    },
    today,
  );
  assert.deepEqual(
    [balance(l, "wallet"), summary(l).spendingMinor, summary(l).netWorthMinor],
    [7000, 11000, 89000],
  );
  const last = l.transactions.at(-1);
  assert.deepEqual(
    apply(l, { type: "create_transaction", draft: last.draft }, today),
    l,
  );
  l = post(l, "expense", 3000, "wallet");
  assert.equal(balance(l, "wallet"), 4000);
  const second = l.transactions.at(-1);
  l = apply(l, { type: "reverse_transaction", id: second.id }, today);
  assert.equal(balance(l, "wallet"), 7000);
  l = apply(l, { type: "restore_transaction", id: second.id }, today);
  assert.equal(balance(l, "wallet"), 4000);
});
test("shared bill and partial repayments across months do not inflate income", () => {
  let l = account(emptyLedger(), "bank", "bank", 100000);
  l = account(l, "friend", "receivable");
  l = post(l, "shared_expense", 12000, "bank", {
    toAccountId: "friend",
    principalMinor: 8000,
    date: "2026-01-28",
  });
  l = post(l, "settlement", 5000, "bank", {
    toAccountId: "friend",
    date: "2026-01-30",
  });
  assert.equal(balance(l, "bank", "2026-01-31"), 93000);
  assert.equal(balance(l, "friend", "2026-01-31"), 3000);
  assert.equal(
    ledgerSummary(l, "2026-01-01", "2026-01-31").spendingMinor,
    4000,
  );
  l = post(l, "settlement", 3000, "bank", {
    toAccountId: "friend",
    date: "2026-02-02",
  });
  assert.equal(balance(l, "bank"), 96000);
  assert.equal(balance(l, "friend"), 0);
  assert.equal(ledgerSummary(l, "2026-02-01", "2026-02-28").incomeMinor, 0);
});
test("refund preserves purchase, reduces spending on refund date and cannot exceed paid amount", () => {
  let l = account(emptyLedger(), "bank", "bank", 100000);
  l = post(l, "expense", 10000, "bank", { date: "2026-01-28" });
  const original = l.transactions.at(-1);
  l = post(l, "refund", 2500, "bank", {
    relatedId: original.id,
    date: "2026-02-02",
  });
  assert.equal(
    ledgerSummary(l, "2026-02-01", "2026-02-28").spendingMinor,
    -2500,
  );
  assert.equal(balance(l, "bank"), 92500);
  assert.throws(
    () =>
      post(l, "refund", 8000, "bank", {
        relatedId: original.id,
        date: "2026-02-03",
      }),
    /exceed/,
  );
  assert.throws(
    () => apply(l, { type: "reverse_transaction", id: original.id }, today),
    /refund/,
  );
});
test("opening anchors, drafts, closure and precision preserve financial history", () => {
  let l = account(emptyLedger(), "bank", "bank", 1000);
  l = post(l, "income", 1, "bank", { status: "draft", date: "2027-01-01" });
  assert.equal(balance(l, "bank"), 1000);
  assert.throws(
    () => post(l, "income", 1, "bank", { date: "2027-01-01" }),
    /today/,
  );
  assert.throws(
    () =>
      apply(
        l,
        {
          type: "save_account",
          account: { ...l.accounts[0], openingMinor: 5000 },
        },
        today,
      ),
    /history/,
  );
  assert.throws(
    () => apply(l, { type: "delete_account", id: "bank" }, today),
    /referenced/,
  );
  assert.throws(() => parseMoneyMinor("1.005"), /decimal/);
  assert.equal(parseMoneyMinor("0.01"), 1);
  assert.throws(
    () =>
      apply(
        l,
        {
          type: "save_account",
          account: { ...l.accounts[0], closedOn: today },
        },
        today,
      ),
    /zero/,
  );
});
test("independent ledger additions merge and conflicting money edits stop sync", () => {
  const base = account(emptyLedger(), "bank", "bank", 100000);
  const left = post(base, "expense", 1000, "bank"),
    right = post(base, "income", 1, "bank");
  const combined = mergeLedgers(base, left, right);
  assert.equal(balance(combined, "bank"), 99001);
  const row = left.transactions[0];
  const a = apply(
    left,
    {
      type: "edit_transaction",
      id: row.id,
      draft: { ...row.draft, amountMinor: 500, requestId: "a" },
    },
    today,
  );
  const b = apply(
    left,
    {
      type: "edit_transaction",
      id: row.id,
      draft: { ...row.draft, amountMinor: 900, requestId: "b" },
    },
    today,
  );
  assert.throws(() => mergeLedgers(left, a, b), /conflict/);
});

test("one split receipt posts RM60 wallet and RM40 card, counts RM100 once, and rejects mismatched totals", () => {
  let l = account(emptyLedger(), "wallet", "wallet", 10000);
  l = account(l, "card", "credit");
  l = post(l, "expense", 10000, "wallet", {
    description: "One receipt",
    payments: [
      { accountId: "wallet", amountMinor: 6000 },
      { accountId: "card", amountMinor: 4000 },
    ],
    allocations: [
      { categoryId: "expense:1", amountMinor: 6000 },
      { categoryId: "expense:0", amountMinor: 4000 },
    ],
    receiptUrl: "https://drive.google.com/file/d/synthetic/view",
  });
  assert.equal(l.transactions.length, 1);
  assert.equal(balance(l, "wallet"), 4000);
  assert.equal(balance(l, "card"), 4000);
  assert.equal(summary(l).spendingMinor, 10000);
  assert.equal(summary(l).netWorthMinor, 0);
  assert.throws(
    () =>
      post(l, "expense", 10000, "wallet", {
        payments: [{ accountId: "wallet", amountMinor: 9999 }],
      }),
    /Payment splits/,
  );
  assert.throws(
    () =>
      post(l, "expense", 10000, "wallet", {
        allocations: [{ categoryId: "expense:0", amountMinor: 9999 }],
      }),
    /Category splits/,
  );
});

test("many partial refunds preserve each category total down to the final sen", () => {
  let l = account(emptyLedger(), "cash", "cash", 1000);
  l = post(l, "expense", 100, "cash", {
    allocations: [
      { categoryId: "expense:0", amountMinor: 60 },
      { categoryId: "expense:1", amountMinor: 40 },
    ],
  });
  const original = l.transactions[0];
  for (let i = 0; i < 100; i++)
    l = post(l, "refund", 1, "cash", { relatedId: original.id });
  for (const id of ["expense:0", "expense:1"])
    assert.equal(
      l.transactions
        .flatMap((t) => t.allocations)
        .filter((a) => a.categoryId === id)
        .reduce((s, a) => s + a.amountMinor, 0),
      0,
    );
  assert.equal(summary(l).spendingMinor, 0);
  assert.equal(balance(l, "cash"), 1000);
});
test("a card refund after repayment becomes a card credit asset, never salary or negative total debt", async () => {
  const { withLedger } = await import("../src/finance/ledger/workspace.ts");
  const { createWorkspace } = await import("../src/workspace/model.ts");
  const { portfolioTotals, isFinancePortfolio } =
    await import("../src/finance/portfolio-model.ts");
  let l = account(emptyLedger(), "bank", "bank", 100000);
  l = account(l, "card", "credit");
  l = post(l, "expense", 8000, "card");
  const original = l.transactions.at(-1);
  l = post(l, "debt_repayment", 8000, "bank", {
    toAccountId: "card",
    principalMinor: 8000,
  });
  l = post(l, "refund", 8000, "card", { relatedId: original.id });
  assert.equal(balance(l, "card"), -8000);
  assert.equal(summary(l).assetsMinor, 100000);
  assert.equal(summary(l).debtMinor, 0);
  assert.equal(summary(l).incomeMinor, 0);
  assert.equal(summary(l).spendingMinor, 0);
  const w = withLedger(createWorkspace(), l);
  assert.equal(isFinancePortfolio(w.financePortfolio), true);
  assert.equal(portfolioTotals(w.financePortfolio).netWorth, 1000);
});

test("reviewed statement batch posts to its selected bank and budget, and retry preserves genuine repeated rows", async () => {
  const { statementLedgerActions } =
    await import("../src/finance/ledger/statement-ledger.ts");
  let l = account(emptyLedger(), "MAE", "bank", 100000);
  l = account(l, "Shopee", "bank", 400000);
  l = apply(
    l,
    {
      type: "save_budget",
      budget: {
        id: "large",
        name: "One off",
        kind: "oneoff",
        start: "2026-11-27",
        end: "2026-12-26",
        limitMinor: 250000,
        accountIds: [],
        categoryIds: [],
      },
    },
    today,
  );
  const rows = [
    {
      id: "import-one",
      date: "2026-11-28",
      item: "Purchase",
      amount: 100,
      category: "Custom shop",
      receiptName: "Reviewed statement",
      receiptUrl: "",
      createdAt: "2026-11-28T00:00:00Z",
    },
    {
      id: "import-two",
      date: "2026-11-28",
      item: "Purchase",
      amount: 100,
      category: "Custom shop",
      receiptName: "Reviewed statement",
      receiptUrl: "",
      createdAt: "2026-11-28T00:00:00Z",
    },
  ];
  assert.throws(() => statementLedgerActions(l, rows, "Shopee", "large"), /current expense category/);
  l = apply(l, { type: "save_category", category: { id: "custom-shop", name: "Custom shop", kind: "expense" } }, today);
  const actions = statementLedgerActions(l, rows, "Shopee", "large");
  for (const a of actions) l = apply(l, a, today);
  assert.equal(balance(l, "MAE"), 100000);
  assert.equal(balance(l, "Shopee"), 380000);
  assert.equal(budgetResult(l, "large").spentMinor, 20000);
  for (const a of actions) l = apply(l, a, today);
  assert.equal(l.transactions.length, 2);
  assert.equal(balance(l, "Shopee"), 380000);
});
