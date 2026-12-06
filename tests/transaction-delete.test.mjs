import test from 'node:test';import assert from 'node:assert/strict';
import {emptyLedger,isFinanceLedger} from '../src/finance/ledger/model.ts';
import {applyLedgerAction as apply} from '../src/finance/ledger/actions.ts';
import {accountBalance} from '../src/finance/ledger/calculations.ts';
import {mergeLedgers} from '../src/finance/ledger/merge.ts';
import {withLedger} from '../src/finance/ledger/workspace.ts';
import {createWorkspace} from '../src/workspace/model.ts';
import {handleSaveWorkspace} from '../worker/src/state.ts';
import {TursoClient} from '../worker/src/turso.ts';
import {act as mcpAct} from '../worker/src/mcp/data.ts';
import {writePurgedWorkspace} from '../worker/src/transaction-purge.ts';
import {mcpFixture} from './mcp-fixture.mjs';
const today='2026-12-04';
function seed(){let l=apply(emptyLedger(),{type:'save_account',account:{id:'bank',name:'Bank',kind:'bank',openingDate:today,openingMinor:100000,openingCutoff:'start'}},today);return apply(l,{type:'create_transaction',draft:{id:'erase-tx',requestId:'request',kind:'expense',date:today,description:'Private merchant',accountId:'bank',categoryId:'expense:0',amountMinor:10000,receiptUrl:'https://api.test/?action=receipt&id=file-1'}},today);}
const remove={type:'delete_transaction',id:'erase-tx',confirmation:'DELETE_TRANSACTION'};
test('permanent deletion removes the record, correction history and request content, restores balances, and prevents stale resurrection',()=>{
 const base=seed();let edited=apply(base,{type:'edit_transaction',id:'erase-tx',draft:{...base.transactions[0].draft,requestId:'edit',amountMinor:9000}},today);
 const deleted=apply(edited,remove,today);
 assert.equal(isFinanceLedger(deleted),true);assert.equal(deleted.transactions.length,0);assert.equal(deleted.requests.length,0);
 assert.equal(deleted.history.some(h=>h.entity==='transaction'),false);assert.equal(JSON.stringify(deleted).includes('Private merchant'),false);
 assert.equal(accountBalance(deleted,deleted.accounts[0],today),100000);
 assert.throws(()=>apply(deleted,{type:'create_transaction',draft:base.transactions[0].draft},today),/permanently deleted/);
 const merged=mergeLedgers(base,edited,deleted);assert.equal(merged.transactions.length,0);assert.equal(merged.requests.length,0);
 assert.deepEqual(apply(deleted,remove,today),deleted);
});
test('a purchase with a linked refund cannot be deleted until the refund is removed',()=>{
 let l=seed();l=apply(l,{type:'create_transaction',draft:{id:'refund',requestId:'refund',kind:'refund',date:today,description:'Refund',amountMinor:1000,accountId:'bank',categoryId:'expense:0',relatedId:'erase-tx'}},today);
 assert.throws(()=>apply(l,remove,today),/linked refunds/);assert.equal(l.transactions.length,2);
 l=apply(l,{type:'delete_transaction',id:'refund',confirmation:'DELETE_TRANSACTION'},today);l=apply(l,remove,today);assert.equal(l.transactions.length,0);assert.equal(accountBalance(l,l.accounts[0],today),100000);
});
async function storedFixture(){const f=mcpFixture();const w=withLedger(createWorkspace(),seed());f.seed(w);f.db.exec("CREATE TABLE media_staging(id TEXT PRIMARY KEY,kind TEXT)");f.db.exec("INSERT INTO media_staging VALUES('file-1','receipt'),('keep','receipt')");f.db.prepare('INSERT INTO kv_state VALUES(?,?,?,?)').run('pre-import:old',JSON.stringify({workspace:w,journal:{keep:true,entries:[{id:'erase-tx',text:'Unrelated journal entry'}]}}),'backup-1',1);return {f,w,db:new TursoClient(f.env.TURSO_DATABASE_URL,'synthetic',f.fetchSql)};}
test('Worker deletion scrubs internal backups and unused receipt mappings atomically and rejects an old client restoring the record',async()=>{
 const {f,w,db}=await storedFixture();try{
 const next=withLedger(w,apply(w.financeLedger,remove,today));
 const result=await (await handleSaveWorkspace({data:next,baseRevision:'workspace-1'},db,null)).json();assert.equal(result.success,true,JSON.stringify(result));
 const stored=JSON.parse(f.db.prepare("SELECT value FROM kv_state WHERE key='workspace'").get().value);
 assert.equal(stored.financeLedger.transactions.length,0);assert.equal(JSON.stringify(stored).includes('Private merchant'),false);
 const backup=f.db.prepare("SELECT value FROM kv_state WHERE key='pre-import:old'").get().value;assert.equal(backup.includes('Private merchant'),false);assert.equal(JSON.parse(backup).journal.keep,true);assert.equal(JSON.parse(backup).journal.entries[0].text,'Unrelated journal entry');
 assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM media_staging WHERE id='file-1'").get().n,0);assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM media_staging WHERE id='keep'").get().n,1);
 const stale=await (await handleSaveWorkspace({data:w,baseRevision:result.workspaceRevision},db,null)).json();assert.equal(stale.code,'CONFLICT');
 }finally{f.db.close();}
});
test('a failed internal-backup scrub rolls back the transaction deletion and receipt removal',async()=>{
 const {f,w,db}=await storedFixture();try{
 f.db.exec("CREATE TRIGGER reject_scrub BEFORE UPDATE ON kv_state WHEN OLD.key LIKE 'pre-import:%' BEGIN SELECT RAISE(ABORT,'backup scrub failed'); END");
 const next=withLedger(w,apply(w.financeLedger,remove,today));
 await assert.rejects(()=>handleSaveWorkspace({data:next,baseRevision:'workspace-1'},db,null));
 assert.equal(JSON.parse(f.db.prepare("SELECT value FROM kv_state WHERE key='workspace'").get().value).financeLedger.transactions.length,1);
 assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM media_staging WHERE id='file-1'").get().n,1);
 }finally{f.db.close();}
});

test('MCP permanent deletion uses the same atomic purge without retaining a transaction audit record',async()=>{
 const {f,db}=await storedFixture();try{
 const result=await mcpAct(db,{operation:'finance_ledger',expectedRevision:'workspace-1',action:remove});assert.equal(result.success,true);
 const w=JSON.parse(f.db.prepare("SELECT value FROM kv_state WHERE key='workspace'").get().value);
 assert.equal(w.financeLedger.transactions.length,0);assert.equal(w.financeLedger.history.some(h=>h.entity==='transaction'),false);
 assert.equal(f.db.prepare("SELECT value FROM kv_state WHERE key='pre-import:old'").get().value.includes('Private merchant'),false);
 }finally{f.db.close();}
});
test('deleting a transaction preserves a receipt mapping used by another transaction',async()=>{
 const {f,w,db}=await storedFixture();try{
 const l=apply(w.financeLedger,{type:'create_transaction',draft:{...w.financeLedger.transactions[0].draft,id:'keep-tx',requestId:'keep-request',description:'Keep this purchase',amountMinor:500}},today);
 const both=withLedger(w,l);f.seed(both);
 const next=withLedger(both,apply(l,remove,today));
 const result=await (await handleSaveWorkspace({data:next,baseRevision:'workspace-1'},db,null)).json();assert.equal(result.success,true);
 assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM media_staging WHERE id='file-1'").get().n,1);
 const stored=JSON.parse(f.db.prepare("SELECT value FROM kv_state WHERE key='workspace'").get().value);assert.equal(stored.financeLedger.transactions[0].description,'Keep this purchase');
 }finally{f.db.close();}
});

test('a receipt referenced by an unrelated retained backup is not removed',async()=>{
 const {f,w,db}=await storedFixture();try{
 const l=apply(w.financeLedger,{type:'create_transaction',draft:{...w.financeLedger.transactions[0].draft,id:'backup-keep',requestId:'backup-keep',description:'Unrelated archived purchase',amountMinor:500}},today);
 f.db.prepare("UPDATE kv_state SET value=? WHERE key='pre-import:old'").run(JSON.stringify({workspace:withLedger(w,l),journal:{keep:true}}));
 const result=await (await handleSaveWorkspace({data:withLedger(w,apply(w.financeLedger,remove,today)),baseRevision:'workspace-1'},db,null)).json();assert.equal(result.success,true);
 assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM media_staging WHERE id='file-1'").get().n,1);
 const backup=JSON.parse(f.db.prepare("SELECT value FROM kv_state WHERE key='pre-import:old'").get().value);assert.equal(backup.workspace.financeLedger.transactions.length,1);assert.equal(backup.workspace.financeLedger.transactions[0].id,'backup-keep');
 }finally{f.db.close();}
});

test('a concurrent workspace save prevents every part of permanent deletion',async()=>{
 const {f,w,db}=await storedFixture();try{
 const next=withLedger(w,apply(w.financeLedger,remove,today));
 const result=await writePurgedWorkspace(db,w,next,'stale-revision',JSON.stringify(next),'not-written',Date.now());assert.equal(result.affectedRowCount,0);
 assert.equal(JSON.parse(f.db.prepare("SELECT value FROM kv_state WHERE key='workspace'").get().value).financeLedger.transactions.length,1);
 assert.equal(f.db.prepare("SELECT value FROM kv_state WHERE key='pre-import:old'").get().value.includes('Private merchant'),true);
 assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM media_staging WHERE id='file-1'").get().n,1);
 assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM kv_state WHERE key='finance-delete-guard'").get().n,0);
 }finally{f.db.close();}
});
