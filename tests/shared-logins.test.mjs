import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mcpFixture } from "./mcp-fixture.mjs";
const KEY = "synthetic-private-link-key-0123456789";
const login = { id: "1", title: "Gmail", username: "qa@example.test", password: "synthetic-pass", website: "", notes: "", updatedAt: "2026-12-30" };
function setup() {
  const f = mcpFixture();
  f.seed();
  const env = { ...f.env, VAULT_LINK_HASH: createHash("sha256").update(KEY).digest("hex") };
  const post = (body, e = env) => f.request(new Request("https://api.test/logins", { method: "POST", body: JSON.stringify(body) }), e);
  return { ...f, env, post };
}
test("shared logins are plain text, survive across devices and reject stale saves", async () => {
  const f = setup();
  const empty = await (await f.post({ key: KEY, action: "read" })).json();
  assert.deepEqual([empty.entries, empty.revision], [[], ""]);
  const saved = await (await f.post({ key: KEY, action: "save", entries: [login], expectedRevision: "" })).json();
  assert.equal(saved.success, true);
  const other = await (await f.post({ key: KEY, action: "read" })).json();
  assert.deepEqual(other.entries, [login]);
  assert.equal(other.revision, saved.revision);
  assert.deepEqual(JSON.parse(f.db.prepare("SELECT value FROM kv_state WHERE key='shared-logins'").get().value), [login]);
  for (const expectedRevision of ["", "stale"]) {
    const r = await f.post({ key: KEY, action: "save", entries: [], expectedRevision });
    assert.equal(r.status, 409);
    assert.equal((await r.json()).code, "CONFLICT");
  }
  assert.equal((await f.post({ key: KEY, action: "save", entries: [{ id: "x" }], expectedRevision: saved.revision })).status, 400);
  f.db.close();
});
test("shared logins stay hidden without the private link and never appear in planner data", async () => {
  const f = setup();
  await f.post({ key: KEY, action: "save", entries: [login], expectedRevision: "" });
  for (const body of [{ action: "read" }, { key: "", action: "read" }, { key: KEY + "x", action: "read" }, { key: [KEY], action: "read" }, null,
    { key: "wrong", action: "save", entries: [], expectedRevision: "" }]) {
    const r = await f.post(body);
    assert.equal(r.status, 401);
    assert.ok(!(await r.text()).includes(login.password));
  }
  assert.equal((await f.request(new Request("https://api.test/logins"), f.env)).status, 405);
  assert.equal((await f.post({ key: "", action: "read" }, { ...f.env, VAULT_LINK_HASH: "" })).status, 503);
  for (const path of ["/?action=getAll", "/?action=poll", "/?action=importBackup&id=shared-logins", "/vault"]) {
    const text = await (await f.request(new Request("https://api.test" + path), f.env)).text();
    assert.ok(!text.includes(login.password), path);
  }
  f.db.close();
});
