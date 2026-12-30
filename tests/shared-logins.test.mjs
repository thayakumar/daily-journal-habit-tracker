import test from "node:test";
import assert from "node:assert/strict";
import { mcpFixture } from "./mcp-fixture.mjs";
const login = { id: "1", title: "Gmail", username: "qa@example.test", password: "synthetic-pass", website: "", notes: "", updatedAt: "2026-12-30" };
function setup() {
  const f = mcpFixture();
  f.seed();
  const post = (body) => f.request(new Request("https://api.test/logins", { method: "POST", body: JSON.stringify(body) }));
  return { ...f, post };
}
test("shared logins are plain text, survive across devices and reject stale saves", async () => {
  const f = setup();
  const empty = await (await f.post({ action: "read" })).json();
  assert.deepEqual([empty.entries, empty.revision], [[], ""]);
  const saved = await (await f.post({ action: "save", entries: [login], expectedRevision: "" })).json();
  assert.equal(saved.success, true);
  const other = await (await f.post({ action: "read" })).json();
  assert.deepEqual(other.entries, [login]);
  assert.equal(other.revision, saved.revision);
  assert.deepEqual(JSON.parse(f.db.prepare("SELECT value FROM kv_state WHERE key='shared-logins'").get().value), [login]);
  for (const expectedRevision of ["", "stale"]) {
    const r = await f.post({ action: "save", entries: [], expectedRevision });
    assert.equal(r.status, 409);
    assert.equal((await r.json()).code, "CONFLICT");
  }
  assert.equal((await f.post({ action: "save", entries: [{ id: "x" }], expectedRevision: saved.revision })).status, 400);
  f.db.close();
});
test("shared logins reject malformed requests and stay out of planner data", async () => {
  const f = setup();
  await f.post({ action: "save", entries: [login], expectedRevision: "" });
  for (const body of [null, "x", {}, { action: "save", entries: [] }]) assert.equal((await f.post(body)).status, 400);
  assert.equal((await f.request(new Request("https://api.test/logins"))).status, 405);
  for (const path of ["/?action=getAll", "/?action=poll", "/vault"]) {
    const text = await (await f.request(new Request("https://api.test" + path))).text();
    assert.ok(!text.includes(login.password), path);
  }
  f.db.close();
});
