import test from "node:test";
import assert from "node:assert/strict";
import { createWorkspace } from "../src/workspace/model.ts";
import { mergeWorkspaces } from "../src/workspace/merge.ts";
import {
  emptyPortfolio,
  latestSnapshot,
  loanForecast,
  goalProgress,
  syncPortfolioCommitments,
} from "../src/finance/portfolio-model.ts";
import { parseLegacyTab, migrateLegacy } from "../src/finance/legacy-import.ts";
import { synchronizePortfolioPlan } from "../src/finance/sync-portfolio-plan.ts";
const cycle = {
  id: "a",
  month: "2026-02",
  start: "2026-01-27",
  end: "2026-02-26",
};
const loan = {
  id: "loan",
  name: "Loan",
  principal: 1000,
  balance: 50,
  apr: 0,
  payment: 100,
  rateType: "reducing",
  asOf: "2026-01-01",
  nextDue: "2026-01-31",
  planName: "",
  startDate: "2025-01-01",
};
const bank = {
  id: "bank",
  name: "Bank",
  kind: "bank",
  liquid: true,
  maskedRef: "",
  vaultUrl: "",
  costBasis: 0,
  planName: "",
  trackingFrom: "2025-01-01",
};
test("same-month offline cycle IDs retain RM1000 valuation and RM100 flow", () => {
  const base = createWorkspace(),
    left = structuredClone(base),
    right = structuredClone(base);
  left.financePlanning.cycles = [cycle];
  right.financePlanning.cycles = [{ ...cycle, id: "b" }];
  left.financePortfolio.accounts = [bank];
  right.financePortfolio.accounts = [bank];
  right.financePortfolio.snapshots = [
    {
      id: "balance",
      accountId: "bank",
      cycleId: "b",
      phase: "opening",
      date: cycle.start,
      value: 1000,
      units: 0,
      price: 0,
      updatedAt: "2026-01-27T12:00:00Z",
    },
  ];
  right.financePortfolio.flows = [
    {
      id: "flow",
      cycleId: "b",
      date: "2026-02-01",
      kind: "contribution",
      fromId: "",
      toId: "bank",
      amount: 100,
      budgetIncluded: false,
    },
  ];
  const result = mergeWorkspaces(base, left, right);
  assert.equal(result.financePortfolio.snapshots[0].value, 1000);
  assert.equal(result.financePortfolio.flows[0].amount, 100);
  assert.equal(
    result.financePortfolio.snapshots[0].cycleId,
    result.financePlanning.cycles[0].id,
  );
});
test("concurrent merchant and amount edits merge without reverting RM30 to RM35", () => {
  const base = createWorkspace();
  base.financeExpenses = [
    {
      id: "x",
      date: "2026-01-28",
      item: "Lunch",
      amount: 35,
      category: "Food",
      receiptUrl: "",
      receiptName: "",
      createdAt: "2026-01-28T00:00:00Z",
    },
  ];
  const a = structuredClone(base),
    b = structuredClone(base);
  a.financeExpenses[0].item = "Dinner";
  b.financeExpenses[0].amount = 30;
  const result = mergeWorkspaces(base, a, b).financeExpenses[0];
  assert.equal(result.item, "Dinner");
  assert.equal(result.amount, 30);
  b.financeExpenses[0].item = "Breakfast";
  assert.throws(() => mergeWorkspaces(base, a, b), /conflict/);
});
test("final loan commitment is capped and monthly dates retain the original 31st anchor", () => {
  const p = emptyPortfolio();
  p.loans = [loan];
  const plan = { defaultStartDay: 27, cycles: [cycle], rows: [] };
  assert.equal(syncPortfolioCommitments(plan, p, cycle).rows[0].amount, 50);
  const forecast = loanForecast(
    { ...loan, balance: 100 },
    0,
    100,
    "2026-05-01",
  );
  assert.equal(forecast.completion, "2026-05-31");
  const customized = {
    ...plan,
    rows: [
      {
        id: "portfolio:loan:loan:a",
        cycleId: "a",
        kind: "commitment",
        name: "Loan custom occurrence",
        amount: 25,
        categories: [],
        liquid: false,
      },
    ],
    commitmentOverrides: ["portfolio:loan:loan:a"],
  };
  assert.equal(
    syncPortfolioCommitments(customized, p, cycle).rows[0].amount,
    25,
  );
  const goalEdit = {
    ...p,
    goals: [
      {
        id: "g",
        name: "Goal",
        target: 100,
        deadline: "2026-12-01",
        monthlyContribution: 10,
      },
    ],
  };
  assert.deepEqual(
    synchronizePortfolioPlan(customized, p, goalEdit, "2026-01-01"),
    customized,
  );
});
test("loan forecasts and subscription changes never overwrite an owner-entered invoice", () => {
  const before=emptyPortfolio();
  const planning={defaultStartDay:27,cycles:[cycle],rows:[{id:"invoice",cycleId:cycle.id,kind:"commitment",name:"Exact invoice",amount:123.45,categories:[],liquid:false}]};
  const after={...before,loans:[{...loan,planName:"Exact invoice",payment:999}],subscriptions:[{id:"subscription",name:"Subscription",amount:50,frequency:"monthly",nextDue:cycle.start,startDate:cycle.start,active:true,accountId:"",manageUrl:"",planName:"Exact invoice"}]};
  const result=synchronizePortfolioPlan(planning,before,after,cycle.start);
  assert.deepEqual(result.rows,planning.rows);
  assert.equal(result.rows[0].amount,123.45);
  const removed=synchronizePortfolioPlan(result,after,before,cycle.start);
  assert.deepEqual(removed.rows,planning.rows);
});
test("goal recommendation and same-day corrected valuation use consistent schedules", () => {
  const p = emptyPortfolio(),
    goal = {
      id: "g",
      name: "Goal",
      target: 200,
      deadline: "2026-02-01",
      monthlyContribution: 200,
    };
  const g = goalProgress(p, goal, "2026-01-01");
  assert.equal(g.required, 200);
  assert.equal(g.completion, "2026-02-01");
  assert.equal(
    goalProgress(
      p,
      { ...goal, target: 100, deadline: "2026-04-01" },
      "2026-01-01",
    ).required,
    33.34,
  );
  p.accounts = [bank];
  p.snapshots = [
    {
      id: "closing",
      accountId: "bank",
      cycleId: "a",
      phase: "closing",
      date: "2026-02-26",
      value: 1000,
      units: 0,
      price: 0,
      updatedAt: "2026-02-26T12:00:00Z",
    },
    {
      id: "corrected",
      accountId: "bank",
      cycleId: "",
      phase: "current",
      date: "2026-02-26",
      value: 900,
      units: 0,
      price: 0,
      updatedAt: "2026-02-26T13:00:00Z",
    },
  ];
  assert.equal(latestSnapshot(p, "bank").value, 900);
});
test("legacy import recognizes all months and row insertion cannot hide a new expense", () => {
  for (const name of ["Jan 26", "September 2026", "Dec 26", "Jan 27"])
    assert.ok(parseLegacyTab({ name, sheetId: 1, values: [] }));
  const source = {
    name: "Nov 26",
    sheetId: 1,
    month: "2026-11",
    income: [],
    commitments: [],
    budgets: [],
    balances: [],
    undated: 0,
    expenses: [
      {
        row: 2,
        date: "2026-11-01",
        item: "Original",
        amount: 10,
        category: "Food",
        receiptUrl: "",
      },
    ],
  };
  const choices = [
    {
      sheetId: 1,
      selected: true,
      start: "2026-10-27",
      end: "2026-11-26",
      balanceDate: "",
    },
  ];
  const first = migrateLegacy(
    createWorkspace(),
    [source],
    choices,
    [],
    "2026-12-04",
  ).workspace; // Return contract below is checked explicitly.
  assert.ok(first);
  const moved = {
    ...source,
    expenses: [
      { ...source.expenses[0], row: 2, item: "New", amount: 20 },
      { ...source.expenses[0], row: 3 },
    ],
  };
  const result = migrateLegacy(first, [moved], choices, [], "2026-12-04");
  assert.equal(result.workspace.financeExpenses.length, 2);
  const deleted = structuredClone(first);
  deleted.financeIgnoredImports = [first.financeExpenses[0].id];
  deleted.financeExpenses = [];
  assert.equal(
    migrateLegacy(deleted, [source], choices, [], "2026-12-04").workspace
      .financeExpenses.length,
    0,
  );
});

test("malformed loan cannot trigger destructive finance repair; closing a bank stops future zero requirements", async () => {
  const { repairWorkspace, isWorkspace } =
    await import("../src/workspace/model.ts");
  const { isFinancePortfolio, cycleReconciliation } =
    await import("../src/finance/portfolio-model.ts");
  const w = createWorkspace();
  w.financePortfolio.accounts = [bank];
  w.financePortfolio.snapshots = [
    {
      id: "bank-1000",
      accountId: "bank",
      cycleId: "",
      phase: "current",
      date: "2026-01-01",
      value: 1000,
      units: 0,
      price: 0,
      updatedAt: "2026-01-01T00:00:00Z",
    },
  ];
  w.financePortfolio.loans = [{ id: "bad-loan" }];
  assert.equal(repairWorkspace(w), null);
  assert.equal(w.financePortfolio.snapshots[0].value, 1000);
  const p = emptyPortfolio();
  p.accounts = [{ ...bank, closedOn: "2026-01-31" }];
  p.snapshots = [
    {
      id: "closed",
      accountId: "bank",
      cycleId: "",
      phase: "current",
      date: "2026-01-31",
      value: 0,
      units: 0,
      price: 0,
      updatedAt: "2026-01-31T00:00:00Z",
    },
  ];
  assert.equal(isFinancePortfolio(p), true);
  assert.deepEqual(
    cycleReconciliation(
      p,
      { id: "feb", month: "2026-02", start: "2026-02-01", end: "2026-02-28" },
      0,
    ).missing,
    [],
  );
  assert.equal(
    isWorkspace({ ...createWorkspace(), financePortfolio: p }),
    true,
  );
});
