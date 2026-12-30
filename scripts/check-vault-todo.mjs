import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { mcpFixture } from "../tests/mcp-fixture.mjs";
import { createWorkspace } from "../src/workspace/model.ts";
import { deriveVaultKeys,encryptVault,decryptVault } from "../src/vault/crypto.ts";
import { createHash } from "node:crypto";
import { resetVault } from "../worker/src/vault-reset.ts";
import { TursoClient } from "../worker/src/turso.ts";
const port = 5196,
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
      priority: i,
      text: `${kind} item ${i}`,
      done: false,
      created: new Date().toISOString().slice(0, 10),
      due: "",
    });
f.seed(w);
const master="synthetic master password",secret="synthetic-login-password";
const legacyKeys=await deriveVaultKeys(master), legacyEnvelope=await encryptVault([],legacyKeys);
f.db.prepare("INSERT INTO kv_state VALUES(?,?,?,?)").run("login-vault",JSON.stringify({envelope:legacyEnvelope,verifier:createHash("sha256").update(legacyKeys.token).digest("hex")}),"legacy-vault",1);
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
  await context.addInitScript(()=>sessionStorage.setItem("login-vault.view","old"));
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
    await section.locator("li").nth(1).getByText(`${kind} item 3`,{exact:true}).waitFor({timeout:4000});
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
  await page.goto(base+"#vault");
  await page.getByRole("button",{name:"Connect previous vault",exact:true}).click();
  await page.getByLabel("Existing vault password",{exact:true}).fill("wrong master password");
  await page.getByRole("button",{name:"Keep my saved logins",exact:true}).click();
  await page.getByRole("alert").waitFor();
  await page.getByLabel("Existing vault password",{exact:true}).fill(master);
  await page.getByRole("button",{name:"Keep my saved logins",exact:true}).click();
  await page.getByRole("button",{name:"Add login",exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:/Lock vault|Unlock vault|Create vault/}).count(),0);
  await page.getByLabel("Existing vault password",{exact:true}).waitFor({state:"detached"});
  await page.getByLabel("Service / account name",{exact:true}).fill("QA Bank");
  await page.getByLabel("Username / email",{exact:true}).fill("qa@example.test");
  await page.getByLabel("Login password",{exact:true}).fill(secret);
  await page.getByRole("button",{name:"Add login",exact:true}).click();
  await page.getByRole("heading",{name:"QA Bank",exact:true}).waitFor();
  assert.equal(await page.getByLabel("Password for QA Bank",{exact:true}).getAttribute("type"),"text");
  const cache=await page.evaluate(()=>localStorage.getItem("login-vault.encrypted.v1"));
  assert.ok(!cache.includes(secret));assert.ok(!cache.includes("qa@example.test"));
  assert.ok(outbound.every(body=>!body.includes(secret)&&!body.includes(master)&&!body.includes("qa@example.test")));
  await page.reload();
  await page.getByRole("heading",{name:"QA Bank",exact:true}).waitFor();
  assert.equal(await page.getByLabel("Existing vault password",{exact:true}).count(),0);
  offline=true;await page.reload();
  await page.getByRole("heading",{name:"QA Bank",exact:true}).waitFor();
  await page.getByRole("button",{name:"Edit QA Bank",exact:true}).click();
  await page.getByRole("dialog").getByLabel("Login password",{exact:true}).fill("offline-synthetic-password");
  await page.getByRole("button",{name:"Save login",exact:true}).click();
  await page.getByRole("dialog").waitFor({state:"hidden"});
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("login-vault.encrypted.v1")).dirty),true);
  offline=false;await page.reload();
  await page.getByRole("heading",{name:"QA Bank",exact:true}).waitFor();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem("login-vault.encrypted.v1")).dirty===false);
  assert.equal(await page.getByLabel("Password for QA Bank",{exact:true}).inputValue(),"offline-synthetic-password");
  await page.getByRole("button",{name:"Edit QA Bank",exact:true}).click();
  await page.getByRole("dialog").getByLabel("Login password",{exact:true}).fill("updated-synthetic-password");
  await page.getByRole("button",{name:"Save login",exact:true}).click();
  await page.getByRole("dialog").waitFor({state:"hidden"});
  for (const width of [360, 390, 768, 1280]) {
    await page.setViewportSize({width,height:950});
    // Wait for the responsive sidebar padding transition before measuring overflow.
    await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth + 1, null, {timeout: 3000});
  }
  await mkdir("work/vault-todo",{recursive:true});
  await page.screenshot({path:"work/vault-todo/vault.png",fullPage:true});
  const otherContext=await browser.newContext({viewport:{width:360,height:844}});await otherContext.addInitScript(()=>sessionStorage.setItem("login-vault.view","old"));await otherContext.route("https://vault.test/**",routeApi);
  const second=await otherContext.newPage();await second.goto(base+"#vault");
  // A second browser gets an isolated list without submitting credentials or replacing the cloud copy.
  const cloudRow = () => f.db.prepare("SELECT * FROM kv_state WHERE key='login-vault'").get();
  const original = cloudRow();
  await second.getByText("Saved only in this browser",{exact:true}).waitFor();
  await second.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth + 1, null, {timeout: 3000});
  assert.equal(await second.getByLabel("Existing vault password",{exact:true}).count(),0);
  assert.equal(await second.getByRole("heading",{name:"QA Bank",exact:true}).count(),0);
  assert.equal(await second.getByRole("dialog").count(),0);
  assert.equal(await second.getByLabel("Login notes",{exact:true}).count(),0);
  await second.getByLabel("Service / account name",{exact:true}).fill("Browser test");
  await second.getByLabel("Login password",{exact:true}).fill("synthetic-browser-secret");
  await second.getByRole("button",{name:"Website and notes"}).click();
  await second.getByLabel("Login website").fill("https://example.test");
  await second.getByLabel("Login notes").fill("Synthetic note");
  await second.getByRole("button",{name:"Add login",exact:true}).click();
  await second.getByRole("heading",{name:"Browser test",exact:true}).waitFor();
  assert.equal(await second.getByLabel("Login password",{exact:true}).inputValue(),"");
  await second.getByLabel("Search logins").fill("missing service");
  await second.getByText("No matching logins.").waitFor();
  await second.getByLabel("Search logins").fill(" EXAMPLE.TEST ");
  await second.getByRole("button",{name:"Hide password for Browser test"}).click();
  assert.equal(await second.getByLabel("Password for Browser test",{exact:true}).getAttribute("type"),"password");
  await second.getByRole("button",{name:"Show password for Browser test"}).click();
  await second.getByLabel("Search logins").fill("");
  await second.evaluate(() => window.scrollTo(0, 0));
  await second.screenshot({path:"work/vault-todo/mobile-browser-list.png",fullPage:true,animations:"disabled"});
  offline=true;
  await second.reload();
  await second.getByText("Synthetic note",{exact:true}).waitFor();
  await second.getByRole("heading",{name:"Browser test",exact:true}).waitFor();
  assert.equal(await second.getByLabel("Password for Browser test",{exact:true}).inputValue(),"synthetic-browser-secret");
  offline=false;
  await second.evaluate(()=>window.dispatchEvent(new Event("online")));
  await second.reload();
  await second.getByRole("heading",{name:"Browser test",exact:true}).waitFor();
  assert.deepEqual(cloudRow(),original);
  assert.equal(await second.evaluate(()=>localStorage.getItem("login-vault.encrypted.v1")),null);
  const storedList = await second.evaluate(async () => {
    const openDB = indexedDB.open("my-space-vault-device");
    return new Promise((resolve,reject)=>{
      openDB.onerror=()=>reject(openDB.error);
      openDB.onsuccess=()=>{
        const db=openDB.result;
        const req=db.transaction("access").objectStore("access").get("browser-only-v1");
        req.onsuccess=()=>{resolve(JSON.stringify(req.result));db.close();};
        req.onerror=()=>reject(req.error);
      };
    });
  });
  assert.ok(!storedList.includes("synthetic-browser-secret") && !storedList.includes("Browser test"));
  assert.ok(outbound.every(body=>!body.includes("synthetic-browser-secret") && !body.includes("Browser test")));
  await second.getByRole("button",{name:"Connect previous vault",exact:true}).click();
  await second.getByLabel("Existing vault password",{exact:true}).fill(master);
  await second.getByRole("button",{name:"Keep my saved logins",exact:true}).click();
  await second.getByRole("heading",{name:"QA Bank",exact:true}).waitFor();
  await second.reload();await second.getByRole("heading",{name:"QA Bank",exact:true}).waitFor();
  await second.getByRole("button",{name:"Open browser-only logins"}).click();
  await second.getByRole("heading",{name:"Browser test",exact:true}).waitFor();
  assert.equal(await second.getByRole("heading",{name:"QA Bank",exact:true}).count(),0);
  await second.getByRole("button",{name:"Open connected vault"}).click();
  await second.getByRole("heading",{name:"QA Bank",exact:true}).waitFor();
  assert.equal(await second.getByRole("heading",{name:"Browser test",exact:true}).count(),0);
  second.on("dialog",dialog=>dialog.accept());
  await second.getByRole("button",{name:"Delete QA Bank",exact:true}).click();
  await second.getByText("No saved logins yet.").waitFor();
  await otherContext.close();
  await page.getByRole("button",{name:"Edit QA Bank",exact:true}).click();
  await page.getByRole("dialog").getByLabel("Login password",{exact:true}).fill("stale-edit");
  await page.getByRole("button",{name:"Save login",exact:true}).click();
  await page.getByRole("alert").filter({hasText:"Another device"}).waitFor();
  const cloud=JSON.parse(f.db.prepare("SELECT value FROM kv_state WHERE key='login-vault'").get().value);
  assert.deepEqual(await decryptVault(cloud.envelope,legacyKeys),[]);
  await page.getByRole("button",{name:"Use latest saved list",exact:true}).click();
  await page.getByText("No saved logins yet.").waitFor();
  assert.ok(await page.evaluate(()=>!!localStorage.getItem("login-vault.recovery.v1")));
  await page.goto(base + "#personal");
  await page.setViewportSize({ width: 360, height: 950 });
  await page.getByRole("heading", { name: "Todo list", exact: true }).waitFor();
  await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth + 1, null, {timeout: 3000});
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
  // Idle time no longer locks the vault, including while a save is in flight.
  const lateContext=await browser.newContext();await lateContext.addInitScript(()=>sessionStorage.setItem("login-vault.view","old"));await lateContext.route("https://vault.test/**",routeApi);
  const late=await lateContext.newPage();await late.goto(base+"#vault");
  await late.getByRole("button",{name:"Connect previous vault",exact:true}).click();
  await late.getByLabel("Existing vault password",{exact:true}).fill(master);
  await late.getByRole("button",{name:"Keep my saved logins",exact:true}).click();
  await late.getByRole("button",{name:"Add login",exact:true}).waitFor();
  await late.getByLabel("Existing vault password",{exact:true}).waitFor({state:"detached"});
  await late.clock.install();
  await late.getByLabel("Service / account name",{exact:true}).fill("Late response test");
  holdNextSave=true;await late.getByRole("button",{name:"Add login",exact:true}).click();
  for(let i=0;i<50&&!releaseSave;i++)await new Promise(resolve=>setTimeout(resolve,20));
  assert.ok(releaseSave);await late.clock.fastForward(601000);
  assert.equal(await late.getByLabel("Existing vault password",{exact:true}).count(),0);
  releaseSave();await late.getByRole("heading",{name:"Late response test",exact:true}).waitFor();
  await lateContext.close();
  // Reset is operator-authorized and clears stale encrypted device data without the old password.
  const beforeReset=f.db.prepare("SELECT revision FROM kv_state WHERE key='login-vault'").get().revision;
  const reset=await resetVault(new TursoClient(f.env.TURSO_DATABASE_URL,"",f.fetchSql),beforeReset);
  await page.goto(base+"#vault");
  await page.getByRole("button",{name:"Add login",exact:true}).waitFor();
  await page.getByText("No saved logins yet.").waitFor();
  assert.equal(await page.getByLabel("Existing vault password",{exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>localStorage.getItem("login-vault.recovery.v1")),null);
  const resetState=JSON.parse(f.db.prepare("SELECT value FROM kv_state WHERE key='login-vault-reset'").get().value);
  assert.equal(resetState.id,reset.resetId);
  // A brand-new vault starts without any create/unlock form and survives reload.
  f.db.prepare("DELETE FROM kv_state WHERE key='login-vault'").run();
  const freshContext=await browser.newContext();await freshContext.addInitScript(()=>sessionStorage.setItem("login-vault.view","old"));await freshContext.route("https://vault.test/**",routeApi);
  const fresh=await freshContext.newPage();await fresh.goto(base+"#vault");
  await fresh.getByRole("button",{name:"Add login",exact:true}).waitFor();
  assert.equal(await fresh.getByLabel("Existing vault password",{exact:true}).count(),0);
  await fresh.getByLabel("Service / account name",{exact:true}).fill("Automatic vault");
  await fresh.getByLabel("Login password",{exact:true}).fill("synthetic-new-vault-password");
  await fresh.getByRole("button",{name:"Add login",exact:true}).click();
  await fresh.getByRole("heading",{name:"Automatic vault",exact:true}).waitFor();
  await fresh.reload();await fresh.getByRole("heading",{name:"Automatic vault",exact:true}).waitFor();
  await freshContext.close();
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
        browserListIsolation: true,
        conflict: true,
        offlineReloadPreserved: true,
        noIdleLock: true,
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
