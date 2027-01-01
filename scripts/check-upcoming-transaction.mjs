import {chromium} from 'playwright';import {createServer} from 'vite';import fs from 'node:fs/promises';import assert from 'node:assert/strict';
// A salary cycle starting tomorrow must accept entries, and every balance must include them immediately.
const dir='work/upcoming-transaction';await fs.mkdir(dir,{recursive:true});
await fs.writeFile(`${dir}/index.html`,'<html><body><div id="root"></div><script type="module" src="./harness.tsx"></script></body></html>');
await fs.writeFile(`${dir}/harness.tsx`,`import React,{useState,useCallback} from 'react';import {createRoot} from 'react-dom/client';import Finance from '../../src/finance/Finance';import {createWorkspace} from '../../src/workspace/model';import {emptyPortfolio} from '../../src/finance/portfolio-model';import {emptyLedger} from '../../src/finance/ledger/model';import {applyLedgerAction} from '../../src/finance/ledger/actions';import {withLedger} from '../../src/finance/ledger/workspace';import '../../src/index.css';
function seed(){const saved=localStorage.getItem('w');if(saved)return JSON.parse(saved);const w:any={...createWorkspace(),financePortfolio:emptyPortfolio(),financePlanning:{defaultStartDay:1,cycles:[{id:'dec',month:'2026-12',start:'2026-12-01',end:'2027-01-01'},{id:'jan',month:'2027-01',start:'2027-01-02',end:'2027-02-01'}],rows:[]}};return withLedger(w,applyLedgerAction(emptyLedger(),{type:'save_account',account:{id:'mae',name:'MAE',kind:'bank',openingDate:'2026-12-01',openingMinor:500000,openingCutoff:'start'}}));}
function App(){const [w,setW]=useState<any>(seed);(window as any).state=w;(window as any).renders=((window as any).renders??0)+1;localStorage.setItem('w',JSON.stringify(w));const update=useCallback((f:any)=>setW(f),[]);return <Finance data={w} update={update} receiptReady={false} onSync={()=>{}} planningReady portfolioReady/>;}
createRoot(document.getElementById('root')!).render(<App/>);`);
const server=await createServer({server:{host:'127.0.0.1',port:5198},logLevel:'error'});await server.listen();let browser;
try{
 const origin='http://127.0.0.1:5198';browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 const context=await browser.newContext({timezoneId:'Asia/Kuala_Lumpur'}),errors=[];
 async function open(time){const p=await context.newPage();p.setDefaultTimeout(8000);p.on('pageerror',e=>errors.push(e.message));await p.clock.setFixedTime(new Date(time));await p.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());await p.goto(`${origin}/daily-journal-habit-tracker/${dir}/index.html`,{waitUntil:'commit',timeout:30000});await p.locator('#expense-form-root, form').first().waitFor({timeout:30000});return p;}
 const balance=p=>p.evaluate(()=>window.state.financePortfolio.snapshots.find(s=>s.id==='ledger:balance:mae').value);
 let p=await open('2027-01-01T13:30:00Z');await p.getByLabel('Salary cycle',{exact:true}).selectOption('jan');
 const date=p.getByLabel('Transaction date',{exact:true});assert.equal(await date.inputValue(),'2027-01-02');assert.equal(await date.getAttribute('max'),'2027-02-01');
 await p.getByLabel('Transaction description').fill('Upcoming purchase');await p.getByLabel('Transaction amount (RM)',{exact:true}).fill('2221.85');
 await p.getByRole('group',{name:'Expense category',exact:true}).getByRole('button',{name:'Groceries',exact:true}).dispatchEvent('click');
 await p.getByRole('button',{name:'Save transaction',exact:true}).dispatchEvent('click');await p.getByRole('row').filter({hasText:'Upcoming purchase'}).waitFor();assert.equal(await balance(p),2778.15);
 await p.getByRole('tab',{name:'Portfolio',exact:true}).dispatchEvent('click');await p.locator('#finance-portfolio').getByText('2,778.15').first().waitFor();await p.close();
 p=await open('2027-01-02T01:00:00Z');await p.waitForFunction(()=>window.state.financePortfolio.snapshots.find(s=>s.id==='ledger:balance:mae').value===2778.15);
 await p.waitForTimeout(1000);const renders=await p.evaluate(()=>window.renders);assert.ok(renders<10,`Render loop: ${renders}`);assert.deepEqual(errors,[]);console.log('Upcoming transaction: saved on 1 Jan, shown in Portfolio immediately, unchanged on 2 Jan.');
}finally{await browser?.close();await server.close();}
