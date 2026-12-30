// Two separate browsers share one plain-text list with no setup step.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { mcpFixture } from "../tests/mcp-fixture.mjs";
const base = "http://127.0.0.1:5198/daily-journal-habit-tracker/";
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "5198", "--strictPort"], {
  env: { ...process.env, VITE_API_URL: "https://vault.test", VITE_GOOGLE_SCRIPT_URL: "" }, stdio: "ignore",
});
const f = mcpFixture();
f.seed();
const errors = [];
let browser;
async function device(viewport) {
  const context = await browser.newContext({ viewport });
  await context.route("https://vault.test/**", async (route) => {
    const r = route.request(), body = r.postData();
    const response = await f.request(new Request(r.url(), { method: r.method(), headers: r.headers(), ...(body ? { body } : {}) }));
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  return page;
}
async function add(page, title, password) {
  await page.getByLabel("Service / account name").fill(title);
  await page.getByLabel("Login password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Add login" }).click();
  await page.getByRole("heading", { name: title, exact: true }).waitFor();
}
try {
  for (let i = 0; i < 150; i++) {
    try { if ((await fetch(base)).ok) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  browser = await chromium.launch();
  const laptop = await device({ width: 1280, height: 900 });
  await laptop.goto(base);
  // A login typed into the earlier browser-only list must be carried over.
  await laptop.evaluate(async (path) => {
    const m = await import(path);
    await m.writeBrowserList([{ id: "old-1", title: "Typed earlier", username: "", password: "earlier-pass", website: "", notes: "", updatedAt: "" }], "");
  }, "/daily-journal-habit-tracker/src/vault/device-access.ts");
  await laptop.goto(base + "#vault");
  await laptop.getByRole("heading", { name: "Typed earlier", exact: true }).waitFor();
  await add(laptop, "Gmail", "gmail-pass");

  const phone = await device({ width: 360, height: 800 });
  await phone.goto(base + "#vault");
  await phone.getByRole("heading", { name: "Gmail", exact: true }).waitFor();
  assert.equal(await phone.getByLabel("Password for Gmail", { exact: true }).inputValue(), "gmail-pass");
  assert.equal(await phone.getByLabel("Password for Typed earlier", { exact: true }).inputValue(), "earlier-pass");
  await add(phone, "Netflix", "netflix-pass");
  await phone.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth + 1);
  await mkdir("work/vault-todo", { recursive: true });
  await phone.screenshot({ path: "work/vault-todo/shared-mobile.png", fullPage: true });

  // The laptop is now out of date: nothing is lost and the second save works.
  await laptop.getByLabel("Service / account name").fill("Bank");
  await laptop.getByRole("button", { name: "Add login" }).click();
  await laptop.getByRole("alert").filter({ hasText: "latest list is loaded" }).waitFor();
  await laptop.getByRole("heading", { name: "Netflix", exact: true }).waitFor();
  await laptop.getByRole("button", { name: "Add login" }).click();
  await laptop.getByRole("heading", { name: "Bank", exact: true }).waitFor();
  await laptop.getByRole("button", { name: "Delete Typed earlier" }).click();
  await laptop.getByText("Login deleted.").waitFor();
  await laptop.reload();
  await laptop.getByRole("heading", { name: "Bank", exact: true }).waitFor();
  assert.equal(await laptop.getByRole("heading", { name: "Typed earlier", exact: true }).count(), 0);
  await laptop.screenshot({ path: "work/vault-todo/shared-desktop.png", fullPage: true });
  await phone.reload();
  await phone.getByRole("heading", { name: "Bank", exact: true }).waitFor();

  // Links from the earlier version still land on the list.
  const third = await device({ width: 800, height: 800 });
  await third.goto(base + "#vault-key=anything");
  await third.getByRole("heading", { name: "Bank", exact: true }).waitFor();
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM kv_state WHERE key='login-vault'").get().n, 0);
  assert.deepEqual(errors, []);
  console.log("Shared logins: two devices, copy-over, conflict, delete and old links passed.");
} finally {
  await browser?.close();
  server.kill();
  f.db.close();
}
