import test from "node:test";
import assert from "node:assert/strict";
import { mcpFixture } from "./mcp-fixture.mjs";
import { TursoClient } from "../worker/src/turso.ts";
import { resetVault } from "../worker/src/vault-reset.ts";
import { deriveVaultKeys,encryptVault } from "../src/vault/crypto.ts";
async function fixture() {
  const f=mcpFixture();f.seed();
  const keys=await deriveVaultKeys("synthetic forgotten password");
  const envelope=await encryptVault([{id:"old",title:"Old login",username:"fake",password:"old-secret",website:"",notes:"",updatedAt:"2026-12-01"}],keys);
  const req=payload=>f.request(new Request("https://api.test/vault",payload?{method:"POST",body:JSON.stringify(payload)}:{}));
  const created=await(await req({action:"save",token:keys.token,envelope,expectedRevision:""})).json();
  return {...f,keys,envelope,req,revision:created.revision,client:new TursoClient(f.env.TURSO_DATABASE_URL,"",f.fetchSql)};
}
test("forgotten vault reset deletes only the vault, rejects stale restoration, and permits an empty new list",async()=>{
  const f=await fixture();
  const before=f.db.prepare("SELECT * FROM kv_state WHERE key!='login-vault' ORDER BY key").all();
  const result=await resetVault(f.client,f.revision);
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM kv_state WHERE key='login-vault'").get().n,0);
  assert.deepEqual(f.db.prepare("SELECT * FROM kv_state WHERE key NOT IN ('login-vault','login-vault-reset') ORDER BY key").all(),before);
  const info=await(await f.req()).json();assert.equal(info.initialized,false);assert.equal(info.resetId,result.resetId);
  for(const action of ["read","save"]){const r=await f.req({action,token:f.keys.token,envelope:f.envelope,expectedRevision:""});assert.equal(r.status,409);assert.equal((await r.json()).code,"VAULT_RESET");}
  const fresh=await deriveVaultKeys("synthetic automatic new device access"),envelope=await encryptVault([],fresh);
  const saved=await(await f.req({action:"save",token:fresh.token,envelope,expectedRevision:"",resetId:info.resetId})).json();assert.equal(saved.success,true);
  assert.equal((await f.req({action:"read",token:fresh.token,resetId:info.resetId})).status,200);
  assert.equal((await f.req({action:"read",token:f.keys.token,resetId:info.resetId})).status,401);
});
test("reset with an outdated revision or an interrupted transaction preserves the existing vault",async()=>{
  const f=await fixture(),before=f.db.prepare("SELECT * FROM kv_state ORDER BY key").all();
  await assert.rejects(()=>resetVault(f.client,"outdated"),/CONFLICT/);
  assert.deepEqual(f.db.prepare("SELECT * FROM kv_state ORDER BY key").all(),before);
  f.db.exec("CREATE TRIGGER block_reset BEFORE INSERT ON kv_state WHEN NEW.key='login-vault-reset' BEGIN SELECT RAISE(ABORT,'synthetic failure'); END");
  await assert.rejects(()=>resetVault(f.client,f.revision));
  assert.deepEqual(f.db.prepare("SELECT * FROM kv_state ORDER BY key").all(),before);
});
