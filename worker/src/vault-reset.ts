import type { TursoClient } from "./turso.ts";
import { sha256Hex } from "./state.ts";
/** Operator-only reset; never exposed as an unauthenticated app action. */
export async function resetVault(db: TursoClient, expectedRevision: string) {
  const result=await db.execute("SELECT revision FROM kv_state WHERE key='login-vault'");
  if(!expectedRevision||result.rows[0]?.revision!==expectedRevision)throw Error("CONFLICT: Vault changed. Read its current revision before resetting.");
  const reset={id:crypto.randomUUID(),at:new Date().toISOString()},value=JSON.stringify(reset),now=Date.now();
  await db.transaction([
    {sql:"INSERT INTO kv_state(key,value,revision,updated_at) VALUES('vault-reset-guard',CASE WHEN (SELECT revision FROM kv_state WHERE key='login-vault')=? THEN '{}' ELSE NULL END,'guard',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",args:[expectedRevision,now]},
    {sql:"DELETE FROM kv_state WHERE key='login-vault' AND revision=?",args:[expectedRevision]},
    {sql:"INSERT INTO kv_state(key,value,revision,updated_at) VALUES('login-vault-reset',?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,revision=excluded.revision,updated_at=excluded.updated_at",args:[value,await sha256Hex(value),now]},
    {sql:"DELETE FROM kv_state WHERE key='vault-reset-guard'"},
  ]);
  return {success:true,oldVaultDeleted:true,resetId:reset.id};
}
