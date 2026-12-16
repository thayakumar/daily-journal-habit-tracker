import test from "node:test";
import assert from "node:assert/strict";
import { emptyLedger } from "../src/finance/ledger/model.ts";
import { applyLedgerAction } from "../src/finance/ledger/actions.ts";
import {
  buildAccountHistory,
  DEFAULT_LEDGER_HISTORY_FILTER,
  filterLedgerTransactions,
  findLedgerAccountForPortfolio,
} from "../src/finance/ledger/history-filter.ts";
import { filterAndSortListItems } from "../src/workspace/list-order.ts";

function buildSampleLedger() {
  let ledger = emptyLedger();
  const today = "2026-12-15";
  ledger = applyLedgerAction(
    ledger,
    {
      type: "save_account",
      account: {
        id: "acc-bank",
        name: "Maybank MAE",
        kind: "bank",
        openingDate: "2026-09-01",
        openingMinor: 100000, // RM 1,000.00
        openingCutoff: "start",
        portfolioAccountId: "port-bank-1",
      },
    },
    today,
  );
  ledger = applyLedgerAction(
    ledger,
    {
      type: "save_account",
      account: {
        id: "acc-wallet",
        name: "Touch n Go",
        kind: "wallet",
        openingDate: "2026-09-01",
        openingMinor: 5000, // RM 50.00
        openingCutoff: "start",
      },
    },
    today,
  );
  ledger = applyLedgerAction(
    ledger,
    {
      type: "save_category",
      category: { id: "cat-food", name: "Dining", kind: "expense" },
    },
    today,
  );
  ledger = applyLedgerAction(
    ledger,
    {
      type: "save_category",
      category: { id: "cat-salary", name: "Salary", kind: "income" },
    },
    today,
  );
  // 1) October salary income (+RM 3,000.00 to Maybank MAE)
  ledger = applyLedgerAction(
    ledger,
    {
      type: "create_transaction",
      draft: {
        id: "tx-oct-salary",
        requestId: "req-1",
        kind: "income",
        date: "2026-10-28",
        description: "October payroll",
        amountMinor: 300000,
        accountId: "acc-bank",
        categoryId: "cat-salary",
        status: "posted",
      },
    },
    today,
  );
  // 2) November transfer (RM 200.00 Maybank MAE -> Touch n Go)
  ledger = applyLedgerAction(
    ledger,
    {
      type: "create_transaction",
      draft: {
        id: "tx-nov-xfer",
        requestId: "req-2",
        kind: "transfer",
        date: "2026-11-10",
        description: "Top up e-wallet",
        amountMinor: 20000,
        accountId: "acc-bank",
        toAccountId: "acc-wallet",
        status: "posted",
      },
    },
    today,
  );
  // 3) December expense with receipt (RM 45.50 from Touch n Go)
  ledger = applyLedgerAction(
    ledger,
    {
      type: "create_transaction",
      draft: {
        id: "tx-dec-lunch",
        requestId: "req-3",
        kind: "expense",
        date: "2026-12-05",
        description: "Nasi Lemak lunch",
        amountMinor: 4550,
        accountId: "acc-wallet",
        categoryId: "cat-food",
        receiptUrl: "https://drive.google.com/file/d/abc123/view",
        receiptName: "lunch-receipt.pdf",
        status: "posted",
      },
    },
    today,
  );
  // 4) December reversed expense on Maybank MAE
  ledger = applyLedgerAction(
    ledger,
    {
      type: "create_transaction",
      draft: {
        id: "tx-dec-rev",
        requestId: "req-4",
        kind: "expense",
        date: "2026-12-10",
        description: "Duplicate parking charge",
        amountMinor: 1200,
        accountId: "acc-bank",
        categoryId: "cat-food",
        status: "posted",
      },
    },
    today,
  );
  ledger = applyLedgerAction(
    ledger,
    { type: "reverse_transaction", id: "tx-dec-rev" },
    today,
  );
  return ledger;
}

test("filterLedgerTransactions searches every data point and filters by account, date range, amount, status, and receipt", () => {
  const ledger = buildSampleLedger();
  const start = "2026-11-26";
  const end = "2026-12-25";

  // Default cycle scope returns only December transactions (2)
  assert.equal(
    filterLedgerTransactions(ledger, start, end, DEFAULT_LEDGER_HISTORY_FILTER)
      .length,
    2,
  );

  // Universal search across amount, account name, category, type, receipt name, and month
  const allCycles = { ...DEFAULT_LEDGER_HISTORY_FILTER, includeOtherCycles: true };
  assert.deepEqual(
    filterLedgerTransactions(ledger, start, end, {
      ...allCycles,
      search: "45.50",
    }).map((t) => t.id),
    ["tx-dec-lunch"],
  );
  assert.deepEqual(
    filterLedgerTransactions(ledger, start, end, {
      ...allCycles,
      search: "maybank transfer",
    }).map((t) => t.id),
    ["tx-nov-xfer"],
  );
  assert.deepEqual(
    filterLedgerTransactions(ledger, start, end, {
      ...allCycles,
      search: "lunch-receipt.pdf",
    }).map((t) => t.id),
    ["tx-dec-lunch"],
  );
  assert.deepEqual(
    filterLedgerTransactions(ledger, start, end, {
      ...allCycles,
      search: "october salary",
    }).map((t) => t.id),
    ["tx-oct-salary"],
  );

  // Explicit date range automatically searches across other cycles
  assert.deepEqual(
    filterLedgerTransactions(ledger, start, end, {
      ...DEFAULT_LEDGER_HISTORY_FILTER,
      dateFrom: "2026-10-01",
      dateTo: "2026-11-30",
    }).map((t) => t.id),
    ["tx-nov-xfer", "tx-oct-salary"],
  );

  // Account filter catches both source and destination postings
  assert.deepEqual(
    filterLedgerTransactions(ledger, start, end, {
      ...allCycles,
      accountId: "acc-wallet",
    }).map((t) => t.id),
    ["tx-dec-lunch", "tx-nov-xfer"],
  );

  // Status, receipt, and amount range filters
  assert.deepEqual(
    filterLedgerTransactions(ledger, start, end, {
      ...allCycles,
      status: "reversed",
    }).map((t) => t.id),
    ["tx-dec-rev"],
  );
  assert.deepEqual(
    filterLedgerTransactions(ledger, start, end, {
      ...allCycles,
      receipt: "with",
    }).map((t) => t.id),
    ["tx-dec-lunch"],
  );
  assert.deepEqual(
    filterLedgerTransactions(ledger, start, end, {
      ...allCycles,
      minAmount: "100",
      maxAmount: "500",
    }).map((t) => t.id),
    ["tx-nov-xfer"],
  );
});

test("buildAccountHistory returns all-time transactions across months with running balances and Portfolio resolution", () => {
  const ledger = buildSampleLedger();
  const bank = findLedgerAccountForPortfolio(ledger, "port-bank-1");
  assert.ok(bank);
  assert.equal(bank.id, "acc-bank");

  const hist = buildAccountHistory(ledger, bank);
  // Oct salary (+3000) + Nov transfer (-200) + Dec reversed (-12 ignored in balance)
  assert.equal(hist.rows.length, 3);
  assert.equal(hist.earliestDate, "2026-10-28");
  assert.equal(hist.latestDate, "2026-12-10");
  assert.equal(hist.postedCount, 2);
  assert.equal(hist.reversedCount, 1);
  assert.equal(hist.totalInMinor, 300000);
  assert.equal(hist.totalOutMinor, 20000);
  // Opening 1000 + 3000 - 200 = 3800 (380000 sen)
  assert.equal(hist.currentBalanceMinor, 380000);
  // Newest first: reversed row (null running), Nov transfer (380000), Oct salary (400000)
  assert.equal(hist.rows[0].transaction.id, "tx-dec-rev");
  assert.equal(hist.rows[0].runningBalanceMinor, null);
  assert.equal(hist.rows[1].transaction.id, "tx-nov-xfer");
  assert.equal(hist.rows[1].deltaMinor, -20000);
  assert.equal(hist.rows[1].runningBalanceMinor, 380000);
  assert.equal(hist.rows[1].counterpartyNames, "Touch n Go");
  assert.equal(hist.rows[2].transaction.id, "tx-oct-salary");
  assert.equal(hist.rows[2].runningBalanceMinor, 400000);
});

test("filterAndSortListItems searches text/due date and sorts by manual, name, and due date with undated items last", () => {
  const items = [
    {
      id: "1",
      kind: "personal",
      text: "Renew passport",
      done: false,
      priority: 1,
      created: "2026-12-01",
      due: "2026-12-20",
    },
    {
      id: "2",
      kind: "personal",
      text: "Buy oat milk",
      done: false,
      priority: 2,
      created: "2026-12-02",
      due: "",
    },
    {
      id: "3",
      kind: "personal",
      text: "Call dentist",
      done: false,
      priority: 3,
      created: "2026-12-03",
      due: "2026-12-16",
    },
  ];

  // Search by name & due date
  assert.deepEqual(
    filterAndSortListItems(items, "oat", "manual").map((i) => i.id),
    ["2"],
  );
  assert.deepEqual(
    filterAndSortListItems(items, "12-16", "manual").map((i) => i.id),
    ["3"],
  );

  // Manual order preserved
  assert.deepEqual(
    filterAndSortListItems(items, "", "manual").map((i) => i.id),
    ["1", "2", "3"],
  );

  // Name A-Z & Z-A
  assert.deepEqual(
    filterAndSortListItems(items, "", "name-asc").map((i) => i.text),
    ["Buy oat milk", "Call dentist", "Renew passport"],
  );
  assert.deepEqual(
    filterAndSortListItems(items, "", "name-desc").map((i) => i.text),
    ["Renew passport", "Call dentist", "Buy oat milk"],
  );

  // Due date Soonest & Latest (undated item always last)
  assert.deepEqual(
    filterAndSortListItems(items, "", "due-asc").map((i) => i.id),
    ["3", "1", "2"],
  );
  assert.deepEqual(
    filterAndSortListItems(items, "", "due-desc").map((i) => i.id),
    ["1", "3", "2"],
  );
});
