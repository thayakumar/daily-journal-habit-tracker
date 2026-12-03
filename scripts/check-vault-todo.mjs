import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { mcpFixture } from "../tests/mcp-fixture.mjs";
import { createWorkspace } from "../src/workspace/model.ts";
const port = 5194,
  base = `http://127.0.0.1:${port}/daily-journal-habit-tracker/`;
const server = spawn(
  process.execPath,
  [
    "node_modules/vite/bin/vite.js",
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
  ],
  {
    env: {
      ...process.env,
      VITE_API_URL: "https://vault.test",
      VITE_GOOGLE_SCRIPT_URL: "",
    },
    stdio: "ignore",
  },
);
const f = mcpFixture();
const w = createWorkspace();
w.updatedAt = 1;
for (const kind of ["personal", "wishlist", "grocery", "watch"])
  for (let i = 1; i <= 3; i++)
    w.items.push({
      id: `${kind}-${i}`,
      kind,
      text: `${kind} item ${i}`,
      done: false,
      created: new Date().toISOString().slice(0, 10),
      due: "",
    });
f.seed(w);
let browser;
const errors = [],
  outbound = [];
try {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(base)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
      (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 950 },
  });
  let offline = false,
    holdNextSave = false,
    releaseSave = null;
  const routeApi = async (route) => {
    if (offline) {
      await route.abort("internetdisconnected");
      return;
    }
    const r = route.request(),
      body = r.postData();
    if (body) outbound.push(body);
    if (
      holdNextSave &&
      r.url().includes("/vault") &&
      body &&
      JSON.parse(body).action === "save"
    ) {
      holdNextSave = false;
      await new Promise((resolve) => {
        releaseSave = resolve;
      });
    }
    const response = await f.request(
      new Request(r.url(), {
        method: r.method(),
        headers: r.headers(),
        ...(body ? { body } : {}),
      }),
    );
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
    });
  };
  await context.route("https://vault.test/**", routeApi);
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "#personal");
  await page.getByRole("heading", { name: "Todo list", exact: true }).waitFor();
  for (const [kind, title] of [
    ["personal", "Todo list"],
    ["wishlist", "Shopping wishlist"],
    ["grocery", "Groceries"],
    ["watch", "Watch & read"],
  ]) {
    const section = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    await section
      .getByRole("button", { name: `Edit ${kind} item 1`, exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Edit item text").fill(`${kind} edited`);
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await section
      .getByRole("button", { name: `Move ${kind} item 3 up`, exact: true })
      .click();
    const texts = await section.locator("li p").allTextContents();
    assert.ok(
      texts.indexOf(`${kind} item 3`) < texts.indexOf(`${kind} item 2`),
    );
  }
  await page.waitForTimeout(1300);
  await page.reload();
  await page.getByRole("heading", { name: "Todo list", exact: true }).waitFor();
  assert.ok(
    await page
      .getByRole("button", { name: "Edit personal edited", exact: true })
      .count(),
  );
  // Todo belongs to the Brain dump group and remains reachable through old #personal links.
  const group = page
    .locator("aside nav > div")
    .filter({ hasText: "Brain dump" })
    .filter({ has: page.locator('a[href="#personal"]') });
  assert.equal(await group.count(), 1);
  await page.goto(base + "#vault");
  await page.getByRole("button", { name: "First time? Create vault" }).click();
  const master = "synthetic master password",
    secret = "synthetic-login-password";
  await page.getByLabel("Master password", { exact: true }).fill(master);
  await page.getByLabel("Confirm master password").fill(master);
  await page.getByRole("button", { name: "Create vault", exact: true }).click();
  await page.getByRole("button", { name: "Add login", exact: true }).waitFor();
  await page.getByRole("button", { name: "Add login", exact: true }).click();
  await page
    .getByLabel("Service / account name", { exact: true })
    .fill("QA Bank");
  await page
    .getByLabel("Username / email", { exact: true })
    .fill("qa@example.test");
  await page.getByLabel("Login password", { exact: true }).fill(secret);
  await page.getByRole("button", { name: "Save login", exact: true }).click();
  await page.getByRole("heading", { name: "QA Bank", exact: true }).waitFor();
  assert.equal(
    await page
      .getByLabel("Password for QA Bank", { exact: true })
      .getAttribute("type"),
    "password",
  );
  const cache = await page.evaluate(() =>
    localStorage.getItem("login-vault.encrypted.v1"),
  );
  assert.ok(!cache.includes(secret));
  assert.ok(!cache.includes("qa@example.test"));
  assert.ok(
    outbound.every(
      (body) =>
        !body.includes(secret) &&
        !body.includes(master) &&
        !body.includes("qa@example.test"),
    ),
  );
  // Offline reload has no backend feature flags: encrypted edits must still remain pending.
  offline = true;
  await page.reload();
  await page.getByLabel("Master password", { exact: true }).fill(master);
  await page.getByRole("button", { name: "Unlock vault", exact: true }).click();
  await page.getByRole("heading", { name: "QA Bank", exact: true }).waitFor();
  await page.getByRole("button", { name: "Edit QA Bank", exact: true }).click();
  await page
    .getByLabel("Login password", { exact: true })
    .fill("offline-synthetic-password");
  await page.getByRole("button", { name: "Save login", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("login-vault.encrypted.v1")).dirty,
    ),
    true,
  );
  offline = false;
  await page.reload();
  await page.getByLabel("Master password", { exact: true }).fill(master);
  await page.getByRole("button", { name: "Unlock vault", exact: true }).click();
  await page
    .getByRole("button", { name: "Show password for QA Bank", exact: true })
    .click();
  assert.equal(
    await page.getByLabel("Password for QA Bank", { exact: true }).inputValue(),
    "offline-synthetic-password",
  );
  await page.getByRole("button", { name: "Sync vault", exact: true }).click();
  await page
    .getByRole("status")
    .filter({ hasText: "Encrypted vault synced." })
    .waitFor();
  await page.getByRole("button", { name: "Lock vault", exact: true }).click();
  await page
    .getByLabel("Master password", { exact: true })
    .fill("wrong master password");
  await page.getByRole("button", { name: "Unlock vault", exact: true }).click();
  await page.getByRole("alert").waitFor();
  assert.equal(
    await page.getByRole("heading", { name: "QA Bank", exact: true }).count(),
    0,
  );
  await page.getByLabel("Master password", { exact: true }).fill(master);
  await page.getByRole("button", { name: "Unlock vault", exact: true }).click();
  await page.getByRole("heading", { name: "QA Bank", exact: true }).waitFor();
  await page.getByRole("button", { name: "Edit QA Bank", exact: true }).click();
  await page
    .getByLabel("Login password", { exact: true })
    .fill("updated-synthetic-password");
  await page.getByRole("button", { name: "Save login", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page
    .getByRole("button", { name: "Show password for QA Bank", exact: true })
    .click();
  assert.equal(
    await page.getByLabel("Password for QA Bank", { exact: true }).inputValue(),
    "updated-synthetic-password",
  );
  for (const width of [360, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 950 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      true,
      `Vault overflow at ${width}`,
    );
  }
  await page.setViewportSize({ width: 1280, height: 950 });
  await mkdir("work/vault-todo", { recursive: true });
  await page.screenshot({
    path: "work/vault-todo/vault.png",
    fullPage: true,
    animations: "disabled",
  });
  // A second browser device unlocks the same encrypted cloud copy.
  const otherContext = await browser.newContext();
  await otherContext.route("https://vault.test/**", routeApi);
  const second = await otherContext.newPage();
  await second.goto(base + "#vault");
  await second.getByLabel("Master password", { exact: true }).fill(master);
  await second
    .getByRole("button", { name: "Unlock vault", exact: true })
    .click();
  await second.getByRole("heading", { name: "QA Bank", exact: true }).waitFor();
  second.on("dialog", (dialog) => dialog.accept());
  await second
    .getByRole("button", { name: "Delete QA Bank", exact: true })
    .click();
  await second
    .getByText("Your vault is empty. Add your first login.")
    .waitFor();
  await otherContext.close();
  // First device cannot overwrite the newer deletion with its stale unlocked copy.
  await page.getByRole("button", { name: "Sync vault", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "Another device" }).waitFor();
  await page.goto(base + "#personal");
  await page.setViewportSize({ width: 360, height: 950 });
  await page.getByRole("heading", { name: "Todo list", exact: true }).waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    true,
    "Todo mobile overflow",
  );
  await page
    .getByRole("button", { name: "Edit personal edited", exact: true })
    .click();
  await page.getByRole("dialog").waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    true,
    "Todo editor overflow",
  );
  await page.screenshot({
    path: "work/vault-todo/todo-mobile.png",
    fullPage: true,
    animations: "disabled",
  });
  // An in-flight response cannot unlock the vault again after its inactivity lock.
  const lateContext = await browser.newContext();
  await lateContext.route("https://vault.test/**", routeApi);
  const late = await lateContext.newPage();
  await late.goto(base + "#vault");
  await late.getByLabel("Master password", { exact: true }).fill(master);
  await late.getByRole("button", { name: "Unlock vault", exact: true }).click();
  await late.getByRole("button", { name: "Add login", exact: true }).waitFor();
  await late.clock.install();
  await late.getByRole("button", { name: "Add login", exact: true }).click();
  await late
    .getByLabel("Service / account name", { exact: true })
    .fill("Late response test");
  holdNextSave = true;
  await late.getByRole("button", { name: "Save login", exact: true }).click();
  for (let i = 0; i < 50 && !releaseSave; i++)
    await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(releaseSave, "Save request was held");
  await late.clock.fastForward(601000);
  await late
    .getByRole("heading", { name: "Unlock your vault", exact: true })
    .waitFor();
  releaseSave();
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(
    await late.getByRole("button", { name: "Add login", exact: true }).count(),
    0,
  );
  await lateContext.close();
  assert.deepEqual(errors, []);
  await writeFile(
    "work/vault-todo/results.json",
    JSON.stringify(
      {
        passed: true,
        listsEdited: 4,
        listsReordered: 4,
        vaultCRUD: true,
        wrongPassword: true,
        plaintextAbsentFromStorageAndRequests: true,
        secondDevice: true,
        conflict: true,
        offlineReloadPreserved: true,
        lateSaveCannotUnlock: true,
        viewports: [360, 390, 768, 1280],
        errors,
      },
      null,
      2,
    ),
  );
  console.log(
    "Todo editing/ranking, encrypted vault CRUD, wrong-password rejection, second-device access, conflict handling and responsive layouts passed.",
  );
} finally {
  await browser?.close();
  server.kill("SIGTERM");
  f.db.close();
}
