import test from "node:test";
import assert from "node:assert/strict";
import {
  deriveVaultKeys,
  encryptVault,
  decryptVault,
  isEnvelope,
} from "../src/vault/crypto.ts";
import { mcpFixture } from "./mcp-fixture.mjs";
import { createWorkspace, isWorkspace } from "../src/workspace/model.ts";
import { mergeWorkspaces } from "../src/workspace/merge.ts";
import { orderedList, moveListItem } from "../src/workspace/list-order.ts";
const master = "synthetic master password";
const login = {
  id: "account-1",
  title: "Synthetic bank",
  username: "qa@example.test",
  password: "synthetic-login-password",
  website: "https://example.test",
  notes: "Private QA notes",
  updatedAt: "2026-12-03T12:00:00Z",
};

test("vault encrypts every login field, uses fresh IVs, rejects a wrong password or modified ciphertext", async () => {
  const keys = await deriveVaultKeys(master);
  const first = await encryptVault([login], keys),
    second = await encryptVault([login], keys);
  assert.equal(isEnvelope(first), true);
  assert.notEqual(first.iv, second.iv);
  assert.notEqual(first.ciphertext, second.ciphertext);
  for (const secret of [master, login.username, login.password, login.notes])
    assert.ok(!JSON.stringify(first).includes(secret));
  assert.deepEqual(await decryptVault(first, keys), [login]);
  await assert.rejects(
    decryptVault(first, await deriveVaultKeys("wrong password", keys.salt)),
  );
  await assert.rejects(
    decryptVault(
      {
        ...first,
        ciphertext:
          (first.ciphertext[0] === "A" ? "B" : "A") + first.ciphertext.slice(1),
      },
      keys,
    ),
  );
  assert.equal(isEnvelope({ ...first, plaintext: login.password }), false);
});

test("vault API authenticates separately, stores ciphertext only, and rejects stale or concurrent saves", async () => {
  const f = mcpFixture();
  f.seed();
  const req = (payload) =>
    f.request(
      new Request(
        "https://planner.invalid/vault",
        payload ? { method: "POST", body: JSON.stringify(payload) } : {},
      ),
    );
  try {
    assert.equal((await (await req()).json()).initialized, false);
    const keys = await deriveVaultKeys(master),
      envelope = await encryptVault([login], keys);
    const created = await (
      await req({
        action: "save",
        token: keys.token,
        expectedRevision: "",
        envelope,
      })
    ).json();
    assert.equal(created.success, true);
    const info = await (await req()).json();
    assert.equal(info.initialized, true);
    assert.equal(info.salt, keys.salt);
    assert.ok(!("envelope" in info));
    assert.ok(!("verifier" in info));
    const wrong = await deriveVaultKeys("wrong password", keys.salt);
    assert.equal(
      (await req({ action: "read", token: wrong.token })).status,
      401,
    );
    assert.equal(
      (
        await req({
          action: "save",
          token: wrong.token,
          expectedRevision: info.revision,
          envelope,
        })
      ).status,
      401,
    );
    const read = await (
      await req({ action: "read", token: keys.token })
    ).json();
    assert.deepEqual(await decryptVault(read.envelope, keys), [login]);
    const races = await Promise.all([
      req({
        action: "save",
        token: keys.token,
        expectedRevision: read.revision,
        envelope: await encryptVault([], keys),
      }),
      req({
        action: "save",
        token: keys.token,
        expectedRevision: read.revision,
        envelope: await encryptVault([login], keys),
      }),
    ]);
    assert.deepEqual(races.map((r) => r.status).sort(), [200, 409]);
    const raw = JSON.stringify(
      f.db.prepare("SELECT * FROM kv_state WHERE key = 'login-vault'").all(),
    );
    assert.ok(!raw.includes(master));
    assert.ok(!raw.includes(keys.token));
    assert.ok(!raw.includes(login.password));
    assert.ok(!raw.includes(login.username));
    const planner = await (
      await f.request(new Request("https://planner.invalid/?action=getAll"))
    ).json();
    assert.ok(!JSON.stringify(planner).includes(envelope.ciphertext));
    assert.ok(!JSON.stringify(planner).includes(keys.token));
  } finally {
    f.db.close();
  }
});

test("manual priority preserves independent lists, hidden completed records, old data and concurrent edits", () => {
  const item = (id, kind = "personal", done = false) => ({
    id,
    kind,
    text: id,
    done,
    created: "2026-12-03",
    due: "",
  });
  const base = createWorkspace();
  base.items = [
    item("a"),
    item("b", "personal", true),
    item("groceries", "grocery"),
    item("c"),
  ];
  assert.deepEqual(
    orderedList(base.items, "personal").map((i) => i.id),
    ["a", "b", "c"],
  );
  const local = structuredClone(base);
  local.items = moveListItem(local.items, "personal", "c", "a");
  assert.deepEqual(
    orderedList(local.items, "personal").map((i) => i.id),
    ["c", "b", "a"],
  );
  assert.deepEqual(
    local.items.find((i) => i.id === "groceries"),
    base.items[2],
  );
  assert.equal(isWorkspace(local), true);
  const remote = structuredClone(base);
  remote.items.find(i => i.id === "c").text = "Edited on the other device";
  remote.ideas.push({ id: "idea", title: "Other device", url: "", note: "" });
  const merged = mergeWorkspaces(base, local, remote);
  assert.deepEqual(
    orderedList(merged.items, "personal").map((i) => i.id),
    ["c", "b", "a"],
  );
  assert.equal(merged.ideas.length, 1);
  assert.equal(merged.items.find(i => i.id === "c").text, "Edited on the other device");
  const reverse = mergeWorkspaces(base, remote, local);
  assert.deepEqual(orderedList(reverse.items, "personal").map(i => i.id), ["c", "b", "a"]);
  assert.equal(reverse.items.find(i => i.id === "c").text, "Edited on the other device");
  assert.equal(
    moveListItem(base.items, "personal", "a", undefined),
    base.items,
  );
});

test("priority order round-trips through the existing legacy Sheet tables without requiring a schema change", async () => {
  const { createBackend } = await import("./apps-script-mock.mjs");
  const w = createWorkspace();
  w.updatedAt = 1;
  w.items = ["a", "b", "c"].map((id) => ({
    id,
    kind: "personal",
    text: id,
    done: false,
    created: "2026-12-03",
    due: "",
  }));
  const b = createBackend(w);
  const initial = await (
    await b.fetch("https://sheet.test/exec?action=getAll")
  ).json();
  const next = {
    ...initial.workspace,
    items: moveListItem(initial.workspace.items, "personal", "c", "b"),
    updatedAt: 2,
  };
  const saved = await (
    await b.fetch("https://sheet.test/exec", {
      method: "POST",
      body: JSON.stringify({
        action: "saveWorkspace",
        data: next,
        baseRevision: initial.workspaceRevision,
      }),
    })
  ).json();
  assert.equal(saved.success, true);
  const result = await (
    await b.fetch("https://sheet.test/exec?action=getAll")
  ).json();
  assert.deepEqual(
    orderedList(result.workspace.items, "personal").map((i) => i.id),
    ["a", "c", "b"],
  );
});
