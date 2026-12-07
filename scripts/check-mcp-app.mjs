import { chromium } from "playwright";
import { build } from "esbuild";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { mcpFixture } from "../tests/mcp-fixture.mjs";

const f = mcpFixture();
f.seed();
const c = new Client({ name: "mcp-panel-test", version: "1.0.0" });
await c.connect(
  new StreamableHTTPClientTransport(new URL("https://planner.invalid/mcp"), {
    fetch: f.fetchMcp,
    requestInit: { headers: { Authorization: `Bearer ${f.env.MCP_API_KEY}` } },
  }),
);
const resource = await c.readResource({ uri: "ui://my-space/workspace.html" });
const initial = await c.callTool({
  name: "myspace_read",
  arguments: { view: "collection", collection: "expenses" },
});
const host = await build({
  stdin: {
    contents: `
import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';
window.startMcpPanel = async (html, initial) => {
 const iframe = document.querySelector('iframe');
 const bridge = new AppBridge(null, { name: 'Test MCP Apps host', version: '1.0.0' }, { serverTools: {} });
 bridge.oncalltool = params => window.mcpCall(params);
 bridge.oninitialized = async () => {
  await bridge.sendToolInput({ arguments: { view: 'collection', collection: 'expenses' } });
  await bridge.sendToolResult(initial);
  window.panelReady = true;
 };
 await bridge.connect(new PostMessageTransport(iframe.contentWindow, iframe.contentWindow));
 iframe.srcdoc = html;
};`,
    resolveDir: process.cwd(),
    sourcefile: "mcp-host.ts",
  },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
});
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
});
const errors = [];
try {
  const page = await browser.newPage({
    viewport: { width: 1100, height: 900 },
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.exposeFunction("mcpCall", (params) => c.callTool(params));
  await page.setContent(
    '<html><body style="margin:0"><iframe title="My Space" style="border:0;width:100%;height:880px" sandbox="allow-scripts allow-same-origin"></iframe></body></html>',
  );
  await page.addScriptTag({ content: host.outputFiles[0].text });
  await page.evaluate(
    ({ html, initial }) => window.startMcpPanel(html, initial),
    { html: resource.contents[0].text, initial },
  );
  await page.waitForFunction(() => window.panelReady === true);
  const panel = page.frameLocator("iframe");
  await panel.locator("#add").click();
  const row = {
    id: "ui-expense",
    date: "2026-12-01",
    item: "<script>not executable</script>",
    amount: 12.5,
    category: "Food",
    receiptName: "",
    receiptUrl: "",
    createdAt: "2026-12-01T12:00:00Z",
  };
  await panel.locator("#json").fill(JSON.stringify(row));
  await panel.locator("#confirm-change").check();
  await panel.locator("#save").click();
  await panel.getByRole("button", { name: /not executable/ }).waitFor();
  let view = (
    await c.callTool({
      name: "myspace_read",
      arguments: { view: "collection", collection: "expenses" },
    })
  ).structuredContent;
  assert.equal(view.records[0].amount, 12.5);
  await panel.getByRole("button", { name: /not executable/ }).click();
  await panel.locator("#json").fill(JSON.stringify({ ...row, amount: 19.5 }));
  await panel.locator("#confirm-change").check();
  await panel.locator("#save").click();
  await page.waitForFunction(() =>
    document
      .querySelector("iframe")
      .contentDocument.querySelector("#records")
      .textContent.includes("19.5"),
  );
  await panel.getByRole("button", { name: /not executable/ }).click();
  await panel.locator("#confirm-change").check();
  await panel.locator("#delete").click();
  await panel.locator("#status").filter({ hasText: "0 records" }).waitFor();
  // Date-keyed collection navigation and schema discovery are host tool calls, not iframe network requests.
  await panel.locator("#collection").selectOption("vocabulary");
  await panel.locator("#status").filter({ hasText: "0 records" }).waitFor();
  await panel.locator("#schema").click();
  await panel
    .locator("#schema-text")
    .filter({ hasText: "definition" })
    .waitFor();
  for (const width of [360, 390, 768, 1100]) {
    await page.setViewportSize({ width, height: 900 });
    const fits = await panel
      .locator("body")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    assert.equal(fits, true, `Panel overflow at ${width}px`);
  }
  // Typed finance records are browseable without exposing a generic write bypass.
  let finance=(await c.callTool({name:"myspace_read",arguments:{view:"finance_options"}})).structuredContent;
  let saved=await c.callTool({name:"myspace_action",arguments:{operation:"finance_ledger",expectedRevision:finance.workspaceRevision,action:{type:"save_account",account:{id:"panel-bank",name:"Panel bank",kind:"bank",openingDate:finance.date,openingMinor:10000,openingCutoff:"start"}}}});
  assert.equal(saved.isError,undefined);
  finance=(await c.callTool({name:"myspace_read",arguments:{view:"finance_options"}})).structuredContent;
  saved=await c.callTool({name:"myspace_action",arguments:{operation:"finance_transactions",expectedRevision:finance.workspaceRevision,cycleId:finance.cycle.id,drafts:[{id:"panel-purchase",requestId:"panel-request",kind:"expense",date:finance.date,description:"Typed panel purchase",amountMinor:500,accountId:"panel-bank",categoryId:"expense:0"}]}});
  assert.equal(saved.isError,undefined);
  await panel.locator("#collection").selectOption("transactions");
  await panel.getByRole("button",{name:/Typed panel purchase/}).waitFor();
  assert.equal(await panel.locator("#add").isVisible(),false);
  await panel.getByRole("button",{name:/Typed panel purchase/}).click();
  assert.equal(await panel.locator("#json").getAttribute("readonly"),"");
  assert.equal(await panel.locator("#save").isVisible(),false);
  assert.equal(await panel.locator("#delete").isVisible(),false);
  await panel.locator("#cancel").click();
  await panel.locator("#collection").selectOption("expenses");
  await panel.locator("#status").filter({hasText:"0 records"}).waitFor();
  assert.equal(await panel.locator("#add").isVisible(),false);
  assert.deepEqual(errors, []);
  await mkdir("work/mcp", { recursive: true });
  await page.screenshot({ path: "work/mcp/panel.png", fullPage: true });
  await writeFile(
    "work/mcp/panel-results.json",
    JSON.stringify(
      {
        passed: true,
        tested: [
          "MCP Apps initialization",
          "host-forwarded CRUD",
          "safe text rendering",
          "schema guide",
          "collection navigation",
          "managed finance read-only panel and typed action routing",
        ],
        viewports: [360, 390, 768, 1100],
        errors,
      },
      null,
      2,
    ),
  );
  console.log(
    "MCP Apps panel: create/edit/delete, schema discovery and 4 responsive viewports passed.",
  );
} finally {
  await browser.close();
  await c.close();
  f.db.close();
}
