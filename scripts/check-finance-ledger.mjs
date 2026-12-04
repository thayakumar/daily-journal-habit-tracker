import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const port = 5193,
  origin = `http://127.0.0.1:${port}`,
  base = `${origin}/daily-journal-habit-tracker/`;
await fs.mkdir("work/finance-ledger", { recursive: true });
await fs.writeFile(
  "work/finance-ledger/harness.html",
  `<html><body><div id="root"></div><script type="module" src="./harness.tsx"></script></body></html>`,
);
await fs.writeFile(
  "work/finance-ledger/harness.tsx",
  `import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {LedgerWorkspace} from '../../src/finance/ledger/LedgerWorkspace';import {createWorkspace} from '../../src/workspace/model';import '../../src/index.css';function Harness(){const [data,setData]=useState(createWorkspace);return <LedgerWorkspace data={data} update={setData} receiptReady={false} start="2026-11-27" end="2026-12-26"/>;}createRoot(document.getElementById('root')!).render(<Harness/>);`,
);
const server = spawn(
  process.execPath,
  [
    "node_modules/vite/bin/vite.js",
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
  ],
  { stdio: "ignore" },
);
let browser;
try {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(base)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    timezoneId: "Asia/Kuala_Lumpur",
  });
  await page.clock.install({ time: new Date("2026-12-04T04:00:00Z") });
  await page.route("**/*", (route) =>
    route.request().url().startsWith(origin) ? route.continue() : route.abort(),
  );
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(`${base}work/finance-ledger/harness.html`);
  await page.getByRole("heading", { name: "Money transactions" }).waitFor();
  for (const [name, kind, amount] of [
    ["MAE", "bank", "1000"],
    ["Shopee", "bank", "4000"],
    ["Cash", "cash", "0"],
  ]) {
    await page
      .getByRole("button", { name: "Add account", exact: true })
      .click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Name", { exact: true }).fill(name);
    await d.getByLabel("Type", { exact: true }).selectOption(kind);
    await d.getByLabel("Date", { exact: true }).fill("2026-11-27");
    await d.getByLabel("Reviewed opening balance (RM)").fill(amount);
    await d.getByRole("button", { name: "Save account" }).click();
    await d.waitFor({ state: "hidden" });
  }
  await page.getByRole("button", { name: "Spending limits", exact: true }).click();
  for (const [name, kind, amount] of [
    ["Daily MAE", "daily", "600"],
    ["Large purchase", "oneoff", "2500"],
  ]) {
    await page.getByRole("button", { name: "Add budget" }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Name", { exact: true }).fill(name);
    await d.getByLabel("Type", { exact: true }).selectOption(kind);
    await d.getByLabel("Date", { exact: true }).fill("2026-11-27");
    await d.getByLabel("End date", { exact: true }).fill("2026-12-26");
    await d.getByLabel("Budget limit (RM)").fill(amount);
    await d.getByRole("button", { name: "Save budget" }).click();
    await d.waitFor({ state: "hidden" });
  }
  await page.getByRole("button", { name: "Transactions", exact: true }).click();
  async function tx(kind, amount, description, bank, extra = {}) {
    await page
      .getByRole("button", { name: "Other transaction types / advanced entry", exact: true })
      .click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Transaction type", { exact: true }).selectOption(kind);
    await d.getByLabel("Transaction description").fill(description);
    await d.getByLabel("Transaction date", { exact: true }).fill("2026-11-28");
    await d.getByLabel("Transaction amount (RM)").fill(amount);
    await d
      .getByLabel(
        kind === "income" ? "Receiving account" : "Pay from account",
        { exact: true },
      )
      .selectOption({ label: bank });
    if (extra.to)
      await d
        .getByLabel("Transfer to account", { exact: true })
        .selectOption({ label: extra.to });
    if (extra.category)
      await d
        .getByLabel(
          kind === "income" ? "Income category" : "Expense category",
          { exact: true },
        )
        .selectOption({ label: extra.category });
    if (extra.budget)
      await d
        .getByLabel("Count against spending limit (optional)", { exact: true })
        .selectOption({ label: extra.budget });
    await d
      .getByRole("button", { name: "Save transaction", exact: true })
      .click();
    await d.waitFor({ state: "hidden" });
  }
  await tx("income", "4000", "Salary", "MAE");
  await tx("income", "0.01", "Hibah", "MAE", {
    category: "Hibah / Bank interest",
  });
  await tx("income", "50", "Petty cash", "Cash");
  await tx("expense", "1000", "Rent", "MAE", { category: "Rent" });
  await tx("expense", "300", "Groceries", "MAE", {
    category: "Groceries",
    budget: "Daily MAE · Daily",
  });
  await tx("expense", "2000", "Laptop", "Shopee", {
    category: "Large purchase",
    budget: "Large purchase · One-off",
  });
  await tx("transfer", "500", "Move savings", "MAE", { to: "Shopee" });
  await page.getByText("Cycle totals and account balances", { exact: true }).click();
  const body = await page.locator("body").innerText();
  assert.match(body, /4,050\.01/);
  assert.match(body, /3,300\.00/);
  assert.match(body, /750\.01/);
  assert.match(body, /5,750\.01/);
  const row = page.getByRole("row").filter({ hasText: "Laptop" });
  await row.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Transaction amount (RM)").fill("1800");
  await page
    .getByRole("button", { name: "Save transaction", exact: true })
    .click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.match(await page.locator("body").innerText(), /950\.01/);
  await page.getByRole("button", { name: "Accounts", exact: true }).click();
  assert.match(await page.locator("body").innerText(), /MAE · RM\s*3,200\.01/);
  assert.match(
    await page.locator("body").innerText(),
    /Shopee · RM\s*2,700\.00/,
  );
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const sizes = await page.evaluate(() => ({
      width: innerWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    assert.ok(sizes.scroll <= width, JSON.stringify(sizes));
    await page.screenshot({
      path: `work/finance-ledger/accounts-${width}.png`,
      fullPage: true,
    });
  }
  await page.getByRole("button", { name: "Transactions", exact: true }).click();
  await page.getByText("Bulk statement import", { exact: true }).click();
  await page
    .getByLabel("Statement paying account", { exact: true })
    .selectOption({ label: "Shopee" });
  await page
    .getByLabel("Statement spending limit (optional)", { exact: true })
    .selectOption({ label: "Large purchase" });
  await page
    .getByRole("button", {
      name: "Import screenshot / pasted text",
      exact: true,
    })
    .click();
  const imported = page.getByRole("dialog");
  await imported
    .getByLabel("Extracted text (or paste transaction text)")
    .fill("28/11/2026 Coffee 10.00\n28/11/2026 Coffee 10.00");
  await imported
    .getByRole("button", { name: "Build review rows", exact: true })
    .click();
  await imported.getByLabel("Import row 1", { exact: true }).check();
  await imported.getByLabel("Import row 2", { exact: true }).check();
  await imported
    .getByRole("button", { name: "Import 2 reviewed expenses", exact: true })
    .click();
  await imported.getByText(/Possible duplicate:/).waitFor();
  await imported
    .getByLabel(
      "Keep genuine repeated purchases (I reviewed possible duplicates)",
    )
    .check();
  await imported
    .getByRole("button", { name: "Import 2 reviewed expenses", exact: true })
    .click();
  await imported.waitFor({ state: "hidden" });
  assert.equal(
    await page.getByRole("row").filter({ hasText: "Coffee" }).count(),
    2,
  );
  await page.getByRole("button", { name: "Accounts", exact: true }).click();
  assert.match(
    await page.locator("body").innerText(),
    /Shopee · RM\s*2,680\.00/,
  );
  assert.match(await page.locator("body").innerText(), /MAE · RM\s*3,200\.01/);
  assert.deepEqual(errors, []);
  await fs.writeFile(
    "work/finance-ledger/result.json",
    JSON.stringify(
      {
        scenario:
          "Salary + hibah + cash + commitment + daily + large purchase + transfer + correction + account-aware statement import",
        result: "pass",
        viewports: [320, 390, 768, 1440],
        productionRequests: 0,
      },
      null,
      2,
    ),
  );
  console.log(
    "Finance browser scenario and four viewport checks passed; no production requests.",
  );
} finally {
  await browser?.close();
  server.kill();
}
