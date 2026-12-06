import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { mcpFixture } from "./mcp-fixture.mjs";
import { createWorkspace } from "../src/workspace/model.ts";
import { catalog, collections } from "../worker/src/mcp/catalog.ts";

async function connected(f) {
  const client = new Client(
    { name: "hermes-compatible-test", version: "1.0.0" },
    {
      capabilities: {
        extensions: {
          "io.modelcontextprotocol/ui": {
            mimeTypes: ["text/html;profile=mcp-app"],
          },
        },
      },
    },
  );
  await client.connect(
    new StreamableHTTPClientTransport(new URL("https://planner.invalid/mcp"), {
      fetch: f.fetchMcp,
      requestInit: {
        headers: { Authorization: `Bearer ${f.env.MCP_API_KEY}` },
      },
    }),
  );
  return client;
}
const data = (result) => {
  assert.equal(result.isError, undefined, JSON.stringify(result));
  return result.structuredContent;
};
const read = (client, collection) =>
  client
    .callTool({
      name: "myspace_read",
      arguments: { view: "collection", collection },
    })
    .then(data);
const change = (client, expectedRevision, changes) =>
  client.callTool({
    name: "myspace_action",
    arguments: { operation: "batch", expectedRevision, changes },
  });
const expense = {
  date: "2026-12-01",
  item: "Lunch",
  amount: 12.5,
  category: "Food",
  receiptName: "",
  receiptUrl: "",
  createdAt: "2026-12-01T12:00:00Z",
};

test("MCP is disabled without a key, rejects bad credentials/origins, and allows protocol preflight without touching SQL", async () => {
  const f = mcpFixture();
  const req = (key, origin, method = "POST") =>
    new Request("https://planner.invalid/mcp", {
      method,
      headers: {
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
        ...(origin ? { Origin: origin } : {}),
      },
    });
  assert.equal(
    (await f.request(req(), { ...f.env, MCP_API_KEY: undefined })).status,
    503,
  );
  assert.equal((await f.request(req("wrong"))).status, 401);
  assert.equal(
    (await f.request(req(f.env.MCP_API_KEY, "https://untrusted.invalid")))
      .status,
    403,
  );
  const preflight = await f.request(
    req(null, "https://thayakumar.github.io", "OPTIONS"),
  );
  assert.equal(preflight.status, 204);
  assert.match(
    preflight.headers.get("Access-Control-Allow-Headers"),
    /Authorization/,
  );
  assert.equal(
    (await f.request(req(f.env.MCP_API_KEY, null, "GET"))).status,
    405,
  );
  assert.equal(f.sqlCalls(), 0);
  f.db.close();
});

test("SDK HTTP handshake exposes compact tools, exact schemas and a bundled MCP Apps resource", async () => {
  const f = mcpFixture();
  f.seed();
  const c = await connected(f);
  try {
    const tools = (await c.listTools()).tools;
    assert.deepEqual(
      tools.map((t) => t.name),
      ["myspace_catalog", "myspace_read", "myspace_action"],
    );
    assert.equal(
      tools.find((t) => t.name === "myspace_read")._meta.ui.resourceUri,
      "ui://my-space/workspace.html",
    );
    assert.equal(
      tools.find((t) => t.name === "myspace_action").annotations.readOnlyHint,
      false,
    );
    const schema = data(
      await c.callTool({
        name: "myspace_catalog",
        arguments: { collection: "expenses" },
      }),
    );
    assert.equal(schema.collections.length, 1);
    assert.equal(schema.collections[0].schema.properties.amount.type, "number");
    assert.equal(catalog().length, Object.keys(collections).length);
    const resources = (await c.listResources()).resources;
    const resource = await c.readResource({ uri: resources[0].uri });
    assert.equal(resource.contents[0].mimeType, "text/html;profile=mcp-app");
    assert.match(resource.contents[0].text, /Record JSON/);
    assert.ok(!resource.contents[0].text.includes("__APP_SCRIPT__"));
    assert.ok(!resource.contents[0].text.includes("synthetic-connection-key"));
    const summary = data(
      await c.callTool({ name: "myspace_read", arguments: {} }),
    );
    assert.equal(summary.timezone, "Asia/Kuala_Lumpur");
    assert.equal(summary.portfolio.netWorth, 0);
  } finally {
    await c.close();
    f.db.close();
  }
});

test("expense CRUD updates the actual website store; stale/replayed and concurrent writes cannot overwrite newer data", async () => {
  const f = mcpFixture();
  f.seed();
  const c = await connected(f);
  try {
    let view = await read(c, "expenses");
    const first = data(
      await change(c, view.workspaceRevision, [
        {
          collection: "expenses",
          operation: "create",
          id: "expense-a",
          values: expense,
        },
      ]),
    );
    assert.equal(first.store, "workspace");
    const replay = await change(c, view.workspaceRevision, [
      {
        collection: "expenses",
        operation: "create",
        id: "expense-a",
        values: expense,
      },
    ]);
    assert.equal(replay.structuredContent.code, "CONFLICT");
    view = await read(c, "expenses");
    assert.equal(view.records[0].amount, 12.5);
    const changes = (amount) => [
      {
        collection: "expenses",
        operation: "update",
        id: "expense-a",
        values: { amount },
      },
    ];
    const race = await Promise.all([
      change(c, view.workspaceRevision, changes(20)),
      change(c, view.workspaceRevision, changes(30)),
    ]);
    assert.equal(race.filter((r) => !r.isError).length, 1);
    assert.equal(
      race.filter((r) => r.structuredContent.code === "CONFLICT").length,
      1,
    );
    const website = await f.request(
      new Request("https://planner.invalid/?action=getAll"),
    );
    assert.equal((await website.json()).workspace.financeExpenses.length, 1);
    view = await read(c, "expenses");
    data(
      await change(c, view.workspaceRevision, [
        { collection: "expenses", operation: "delete", id: "expense-a" },
      ]),
    );
    assert.equal((await read(c, "expenses")).total, 0);
  } finally {
    await c.close();
    f.db.close();
  }
});

test("dependent vehicle deletion is rejected, then child-and-parent deletion succeeds atomically", async () => {
  const f = mcpFixture();
  const w = createWorkspace();
  w.vehicles = [
    {
      id: "v1",
      name: "Myvi",
      plate: "",
      insurer: "",
      policy: "",
      roadTaxDue: "",
      insuranceDue: "",
      serviceDue: "2027-03-01",
      odometer: 50000,
      serviceAtKm: 55000,
      notes: "",
    },
  ];
  w.vehicleServices = [
    {
      id: "s1",
      vehicleId: "v1",
      date: "2026-01-01",
      odometer: 40000,
      cost: 100,
      workshop: "",
      details: "Oil change",
    },
  ];
  f.seed(w);
  const c = await connected(f);
  try {
    const view = await read(c, "vehicles");
    const remove = { collection: "vehicles", operation: "delete", id: "v1" };
    const blocked = await change(c, view.workspaceRevision, [remove]);
    assert.equal(blocked.structuredContent.code, "DEPENDENCY");
    assert.equal((await read(c, "vehicles")).total, 1);
    data(
      await change(c, view.workspaceRevision, [
        { collection: "services", operation: "delete", id: "s1" },
        remove,
      ]),
    );
    assert.equal((await read(c, "vehicles")).total, 0);
    assert.equal((await read(c, "services")).total, 0);
  } finally {
    await c.close();
    f.db.close();
  }
});

test("habit checks use the journal revision and appear in the website journal, without changing workspace records", async () => {
  const f = mcpFixture();
  f.seed(createWorkspace(), {
    entries: [],
    habits: [
      {
        id: "water",
        name: "Water",
        color: "#000",
        lightBg: "#fff",
        ringColor: "#000",
      },
    ],
    showTasksColumn: true,
  });
  const c = await connected(f);
  try {
    let view = await read(c, "habits");
    data(
      await c.callTool({
        name: "myspace_action",
        arguments: {
          operation: "habit_check",
          expectedRevision: view.journalRevision,
          habitId: "water",
          date: "2026-01-01",
          done: true,
        },
      }),
    );
    view = await read(c, "journal_days");
    assert.equal(view.records[0].habits.water, true);
    assert.equal(view.workspaceRevision, "workspace-1");
    const wrongStore = await change(c, view.workspaceRevision, [
      { collection: "habits", operation: "delete", id: "water" },
      { collection: "expenses", operation: "create", id: "a", values: expense },
    ]);
    assert.equal(wrongStore.structuredContent.code, "INVALID_INPUT");
    const parentDelete = await change(c, view.journalRevision, [
      { collection: "habits", operation: "delete", id: "water" },
    ]);
    assert.equal(parentDelete.structuredContent.code, "DEPENDENCY");
    data(
      await change(c, view.journalRevision, [
        {
          collection: "journal_days",
          operation: "delete",
          id: view.records[0].id,
        },
        { collection: "habits", operation: "delete", id: "water" },
      ]),
    );
    assert.equal((await read(c, "habits")).total, 0);
  } finally {
    await c.close();
    f.db.close();
  }
});

test("failed batch leaves every record unchanged, meals support date-keyed CRUD, and unknown fields never enter stored data", async () => {
  const f = mcpFixture();
  f.seed();
  const c = await connected(f);
  try {
    const view = await read(c, "expenses");
    const failed = await change(c, view.workspaceRevision, [
      { collection: "expenses", operation: "create", id: "a", values: expense },
      {
        collection: "expenses",
        operation: "create",
        id: "b",
        values: { ...expense, amount: -1 },
      },
    ]);
    assert.equal(failed.isError, true);
    assert.equal((await read(c, "expenses")).total, 0);
    const meal = { breakfast: "Oats", lunch: "", dinner: "", snack: "" };
    data(
      await change(c, view.workspaceRevision, [
        {
          collection: "meals",
          operation: "create",
          id: "2026-12-01",
          values: meal,
        },
      ]),
    );
    let meals = await read(c, "meals");
    assert.equal(meals.records[0].breakfast, "Oats");
    const invalid = await change(c, meals.workspaceRevision, [
      {
        collection: "meals",
        operation: "update",
        id: "2026-12-01",
        values: { __protoField: "blocked" },
      },
    ]);
    assert.equal(invalid.isError, true);
    data(
      await change(c, meals.workspaceRevision, [
        {
          collection: "meals",
          operation: "update",
          id: "2026-12-01",
          values: { dinner: "Rice" },
        },
      ]),
    );
    meals = await read(c, "meals");
    assert.equal(meals.records[0].dinner, "Rice");
    data(
      await change(c, meals.workspaceRevision, [
        { collection: "meals", operation: "delete", id: "2026-12-01" },
      ]),
    );
    assert.equal((await read(c, "meals")).total, 0);
  } finally {
    await c.close();
    f.db.close();
  }
});

test("salary cycle helper respects configurable boundaries and recurring checks can be undone", async () => {
  const f = mcpFixture();
  const w = createWorkspace();
  w.recurring = [
    {
      id: "routine",
      name: "Haircut",
      interval: 14,
      lastDone: "2026-01-01",
      reminder: "",
    },
  ];
  f.seed(w);
  const c = await connected(f);
  try {
    let view = await read(c, "cycles");
    data(
      await c.callTool({
        name: "myspace_action",
        arguments: {
          operation: "create_cycle",
          expectedRevision: view.workspaceRevision,
          id: "dec",
          month: "2026-12",
          startDay: 26,
        },
      }),
    );
    view = await read(c, "cycles");
    assert.equal(view.records[0].start, "2026-11-26");
    assert.equal(view.records[0].end, "2026-12-25");
    data(
      await c.callTool({
        name: "myspace_action",
        arguments: {
          operation: "routine_check",
          expectedRevision: view.workspaceRevision,
          habitId: "routine",
          date: "2026-01-15",
          done: true,
        },
      }),
    );
    view = await read(c, "routines");
    assert.equal(view.records[0].lastDone, "2026-01-15");
    data(
      await c.callTool({
        name: "myspace_action",
        arguments: {
          operation: "routine_check",
          expectedRevision: view.workspaceRevision,
          habitId: "routine",
          date: "2026-01-15",
          done: false,
        },
      }),
    );
    assert.equal((await read(c, "routines")).records[0].lastDone, "2026-01-01");
  } finally {
    await c.close();
    f.db.close();
  }
});

test("portfolio totals reuse website calculations and parent removal preserves referenced financial history", async () => {
  const f = mcpFixture();
  f.seed();
  const c = await connected(f);
  try {
    let view = await read(c, "accounts");
    data(
      await change(c, view.workspaceRevision, [
        {
          collection: "accounts",
          operation: "create",
          id: "bank",
          values: {
            name: "Bank",
            kind: "bank",
            liquid: true,
            maskedRef: "1234",
            vaultUrl: "",
            costBasis: 0,
            planName: "",
            trackingFrom: "2026-01-01",
          },
        },
        {
          collection: "valuations",
          operation: "create",
          id: "balance",
          values: {
            accountId: "bank",
            cycleId: "",
            phase: "current",
            date: "2026-12-01",
            value: 1000,
            units: 0,
            price: 0,
            updatedAt: "2026-12-01T12:00:00Z",
          },
        },
        {
          collection: "loans",
          operation: "create",
          id: "loan",
          values: {
            name: "Car",
            principal: 500,
            balance: 200,
            apr: 0,
            payment: 50,
            rateType: "reducing",
            asOf: "2026-12-01",
            nextDue: "2026-12-26",
            planName: "",
            startDate: "2026-01-01",
          },
        },
      ]),
    );
    const summary = data(
      await c.callTool({ name: "myspace_read", arguments: {} }),
    );
    assert.equal(summary.portfolio.assets, 1000);
    assert.equal(summary.portfolio.debt, 200);
    assert.equal(summary.portfolio.netWorth, 800);
    view = await read(c, "accounts");
    const blocked = await change(c, view.workspaceRevision, [
      { collection: "accounts", operation: "delete", id: "bank" },
    ]);
    assert.equal(blocked.structuredContent.code, "DEPENDENCY");
    assert.equal((await read(c, "valuations")).total, 1);
  } finally {
    await c.close();
    f.db.close();
  }
});

test("skincare history keeps its products until references are explicitly removed in the same batch", async () => {
  const f = mcpFixture();
  f.seed();
  const c = await connected(f);
  try {
    let view = await read(c, "skin_products");
    data(
      await change(c, view.workspaceRevision, [
        {
          collection: "skin_products",
          operation: "create",
          id: "cleanser",
          values: {
            name: "Cleanser",
            brand: "",
            type: "",
            notes: "",
            started: "",
            stopped: "",
            active: true,
          },
        },
        {
          collection: "skin_days",
          operation: "create",
          id: "skin:2026-12-01",
          values: {
            date: "2026-12-01",
            notes: "Calm",
            reaction: "",
            productIds: ["cleanser"],
            updatedAt: "2026-12-01T12:00:00Z",
          },
        },
      ]),
    );
    view = await read(c, "skin_days");
    const blocked = await change(c, view.workspaceRevision, [
      { collection: "skin_products", operation: "delete", id: "cleanser" },
    ]);
    assert.equal(blocked.structuredContent.code, "DEPENDENCY");
    data(
      await change(c, view.workspaceRevision, [
        {
          collection: "skin_days",
          operation: "update",
          id: "skin:2026-12-01",
          values: { productIds: [] },
        },
        { collection: "skin_products", operation: "delete", id: "cleanser" },
      ]),
    );
    assert.equal((await read(c, "skin_days")).records[0].notes, "Calm");
    assert.equal((await read(c, "skin_products")).total, 0);
  } finally {
    await c.close();
    f.db.close();
  }
});

test("editing/removing older routine history recalculates later undo dependencies instead of restoring a removed completion", async () => {
  const f = mcpFixture();
  const w = createWorkspace();
  w.recurring = [
    {
      id: "r",
      name: "Routine",
      interval: 2,
      lastDone: "2026-01-01",
      reminder: "",
    },
  ];
  f.seed(w);
  const c = await connected(f);
  try {
    for (const date of ["2026-01-03", "2026-01-05"]) {
      const v = await read(c, "routines");
      data(
        await c.callTool({
          name: "myspace_action",
          arguments: {
            operation: "routine_check",
            expectedRevision: v.workspaceRevision,
            habitId: "r",
            date,
            done: true,
          },
        }),
      );
    }
    let v = await read(c, "routine_checks");
    const old = v.records.find((r) => r.date === "2026-01-03");
    data(
      await change(c, v.workspaceRevision, [
        { collection: "routine_checks", operation: "delete", id: old.id },
      ]),
    );
    v = await read(c, "routines");
    data(
      await c.callTool({
        name: "myspace_action",
        arguments: {
          operation: "routine_check",
          expectedRevision: v.workspaceRevision,
          habitId: "r",
          date: "2026-01-05",
          done: false,
        },
      }),
    );
    assert.equal((await read(c, "routines")).records[0].lastDone, "2026-01-01");
  } finally {
    await c.close();
    f.db.close();
  }
});

test("MCP cannot recreate standalone schedules or limits; monthly bill links still work", async () => {
  const f=mcpFixture();const w=createWorkspace();
  w.financePlanning={defaultStartDay:26,cycles:[{id:"dec",month:"2026-12",start:"2026-11-26",end:"2026-12-25"}],rows:[{id:"invoice",cycleId:"dec",kind:"commitment",name:"Internet bill",amount:100,categories:[],liquid:false}]};
  f.seed(w);const c=await connected(f);
  try {
    const snapshot=data(await c.callTool({name:"myspace_read",arguments:{view:"finance_ledger"}}));
    const revision=snapshot.workspaceRevision;
    for(const action of [
      {type:"save_budget",budget:{id:"extra-limit",name:"Extra",start:"2026-12-01",end:"2026-12-31",limitMinor:10000,accountIds:[],categoryIds:[],kind:"daily"}},
      {type:"save_occurrence",occurrence:{id:"extra-schedule",name:"Extra",kind:"expense",dueDate:"2026-12-01",expectedMinor:10000,state:"scheduled"}},
    ]) {
      const result=await c.callTool({name:"myspace_action",arguments:{operation:"finance_ledger",expectedRevision:revision,action}});
      assert.equal(result.isError,true);assert.match(JSON.stringify(result),/Monthly Budget/);
    }
    const {entryLedger}=await import("../src/finance/ledger/entry-plans.ts");
    const {emptyLedger}=await import("../src/finance/ledger/model.ts");
    const occurrence=entryLedger(emptyLedger(),w.financePlanning).occurrences[0];
    data(await c.callTool({name:"myspace_action",arguments:{operation:"finance_ledger",expectedRevision:revision,action:{type:"save_occurrence",occurrence}}}));
    const after=data(await c.callTool({name:"myspace_read",arguments:{view:"finance_ledger"}}));
    assert.equal(after.ledger.occurrences.length,1);assert.equal(after.ledger.occurrences[0].id,"plan:invoice");assert.equal(after.ledger.budgets.length,0);
  } finally {await c.close();f.db.close();}
});
