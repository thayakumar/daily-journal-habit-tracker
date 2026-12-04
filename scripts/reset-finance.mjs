import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { TursoClient } from "../worker/src/turso.ts";
import { resetFinance } from "../worker/src/finance-reset.ts";
import { readStateRows } from "../worker/src/state.ts";
if (process.env.FINANCE_RESET_CONFIRMATION !== "DELETE_FINANCE_DATA")
  throw Error("Explicit finance deletion confirmation is required.");
const startsOn = process.env.FINANCE_START_DATE,
  expected = process.env.FINANCE_EXPECTED_REVISION;
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kuala_Lumpur",
}).format(new Date());
if (!startsOn || startsOn > today || !expected)
  throw Error(
    "A valid start date and current workspace revision are required.",
  );
if (!process.env.TURSO_DATABASE_URL || !process.env.TURSO_AUTH_TOKEN)
  throw Error("Database connection is not configured.");
const db = new TursoClient(
  process.env.TURSO_DATABASE_URL,
  process.env.TURSO_AUTH_TOKEN,
);
const before = await readStateRows(db),
  old = JSON.parse(before.get("workspace")?.value ?? "null");
if (!old || before.get("workspace").revision !== expected)
  throw Error(
    "Workspace revision changed. Fetch the current revision before resetting.",
  );
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const other = (w) =>
  Object.fromEntries(
    Object.entries(w).filter(
      ([k]) => !k.startsWith("finance") && k !== "updatedAt",
    ),
  );
const otherBefore = digest(other(old)),
  journalBefore = before.get("journal")?.revision;
const result = await resetFinance(db, expected, startsOn);
const after = await readStateRows(db),
  fresh = JSON.parse(after.get("workspace").value);
assert.equal(
  digest(other(fresh)),
  otherBefore,
  "Non-finance data changed unexpectedly",
);
assert.equal(
  after.get("journal")?.revision,
  journalBefore,
  "Journal revision changed during verification",
);
assert.equal(fresh.financeExpenses.length, 0);
assert.equal(fresh.financeLedger.transactions.length, 0);
assert.equal(fresh.financePortfolio.accounts.length, 0);
assert.equal(fresh.financePortfolio.loans.length, 0);
assert.equal(fresh.financePlanning.rows.length, 0);
console.log(
  JSON.stringify(
    {
      ...result,
      previousExpenseCount: old.financeExpenses?.length ?? 0,
      nonFinanceVerified: true,
      journalVerified: true,
      remainingExpenseCount: 0,
      remainingAccountCount: 0,
      remainingLoanCount: 0,
    },
    null,
    2,
  ),
);
