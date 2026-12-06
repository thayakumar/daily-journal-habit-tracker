import { purgeDeletedTransactions, scrubTransactionCopies } from "../../src/finance/ledger/permanent-delete.ts";
import { withLedger } from "../../src/finance/ledger/workspace.ts";
import type { Workspace } from "../../src/workspace/model.ts";
import type { TursoClient, SqlStatement } from "./turso.ts";
async function hash(value:string){return [...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value)))].map(b=>b.toString(16).padStart(2,"0")).join("");}
/** CAS, internal backup scrubbing and unused receipt mapping removal commit together. */
export async function writePurgedWorkspace(db:TursoClient,previous:Workspace,next:Workspace,expectedRevision:string,serialized:string,revision:string,now:number){
 const ids=next.financeLedger?.deletedTransactionIds??[];
 const statements:SqlStatement[]=[
 {sql:"INSERT INTO kv_state(key,value,revision,updated_at) VALUES ('finance-delete-guard',CASE WHEN (SELECT revision FROM kv_state WHERE key='workspace')=? THEN '{}' ELSE NULL END,'guard',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",args:[expectedRevision,now]},
 {sql:"UPDATE kv_state SET value=?,revision=?,updated_at=? WHERE key='workspace' AND revision=?",args:[serialized,revision,now,expectedRevision]},
 ];
 const retainedCopies=[serialized];
 const backups=await db.execute("SELECT key,value FROM kv_state WHERE key LIKE 'pre-import:%'");
 for(const row of backups.rows){
   const original=JSON.parse(String(row.value));
   const backup=structuredClone(original) as {workspace?:Workspace};
   if(backup.workspace){
     if(backup.workspace.financeLegacyHistory)backup.workspace.financeLegacyHistory=scrubTransactionCopies(backup.workspace.financeLegacyHistory,ids) as Workspace["financeLegacyHistory"];
     if(backup.workspace.financePortfolio)backup.workspace.financePortfolio=scrubTransactionCopies(backup.workspace.financePortfolio,ids) as Workspace["financePortfolio"];
   }
   if(backup.workspace?.financeLedger){
     backup.workspace.financeLedger=purgeDeletedTransactions(backup.workspace.financeLedger,ids);
     try{backup.workspace=withLedger(backup.workspace,backup.workspace.financeLedger);}catch{/* Raw transaction copies are still removed from historical backups. */}
   }
   const value=JSON.stringify(backup);
   retainedCopies.push(value);
   if(value!==String(row.value))statements.push({sql:"UPDATE kv_state SET value=?,revision=?,updated_at=? WHERE key=?",args:[value,await hash(value),now,String(row.key)]});
 }
 const remaining=retainedCopies.join("\n"),urls=new Set<string>();
 const collect=(value:unknown)=>{if(!value||typeof value!=="object")return;if(Array.isArray(value)){value.forEach(collect);return;}const r=value as Record<string,unknown>;if(typeof r.receiptUrl==="string")urls.add(r.receiptUrl);Object.values(r).forEach(collect);};
 for(const t of previous.financeLedger?.transactions??[])if(ids.includes(t.id))collect(t);
 for(const h of previous.financeLedger?.history??[])if(h.entity==="transaction"&&ids.includes(h.entityId))collect(h);
 for(const receiptUrl of urls){
   if(remaining.includes(receiptUrl))continue;
   try{const url=new URL(receiptUrl);const id=url.searchParams.get("id");if(url.searchParams.get("action")==="receipt"&&id)statements.push({sql:"DELETE FROM media_staging WHERE kind='receipt' AND id=?",args:[id]});}catch{/* Original external receipt files are outside this app-data deletion. */}
 }
 statements.push({sql:"DELETE FROM kv_state WHERE key='finance-delete-guard'"});
 try{await db.transaction(statements);}
 catch(error){
   const current=await db.execute("SELECT revision FROM kv_state WHERE key='workspace'");
   if(String(current.rows[0]?.revision??"")!==expectedRevision)return {affectedRowCount:0};
   throw error;
 }
 return {affectedRowCount:1};
}
