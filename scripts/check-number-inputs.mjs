import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const port=5198,origin=`http://127.0.0.1:${port}`,base=`${origin}/daily-journal-habit-tracker/`;
await fs.mkdir("work/number-inputs",{recursive:true});
await fs.writeFile("work/number-inputs/harness.html",'<html><body><div id="root"></div><script type="module" src="./harness.tsx"></script></body></html>');
await fs.writeFile("work/number-inputs/harness.tsx",`import React,{useState,useEffect} from 'react';import{createRoot}from'react-dom/client';import{NumberInput}from'../../src/workspace/NumberInput';import{parseNumberInput}from'../../src/workspace/ui';function App(){const[n,setN]=useState(0),[stored,setStored]=useState(7),[ref,setRef]=useState('0007'),[date,setDate]=useState('2026-12-06'),[saved,setSaved]=useState(0);useEffect(()=>{window.numericValue=n;},[n]);return <><form onSubmit={e=>{e.preventDefault();setSaved(v=>v+1);}}><NumberInput aria-label="Amount" required min="0" step="0.01" value={n} onChange={e=>setN(parseNumberInput(e.target.value,7))}/><button type="submit">Save</button></form><p id="saved">{saved}</p><NumberInput aria-label="Stored value" value={stored} onChange={e=>setStored(parseNumberInput(e.target.value,stored))}/><NumberInput aria-label="Recorded zero" showZero value={0} readOnly/><NumberInput aria-label="Account reference" type="text" value={ref} onChange={e=>setRef(e.target.value)}/><NumberInput aria-label="Date" type="date" value={date} onChange={e=>setDate(e.target.value)}/><button onClick={()=>setN(42)}>Fill amount</button><button onClick={()=>setN(0)}>Clear amount</button></>;}createRoot(document.getElementById('root')!).render(<App/>);`);
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port)],{stdio:'ignore'});let browser;
try{
 for(let i=0;i<100;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
 await page.goto(`${base}work/number-inputs/harness.html`);
 const amount=page.getByLabel('Amount',{exact:true});await amount.waitFor();
 assert.equal(await amount.inputValue(),'');
 await page.getByRole('button',{name:'Save',exact:true}).click();assert.equal(await page.locator('#saved').innerText(),'0');
 await amount.fill('0012');assert.equal(await amount.inputValue(),'12');
 await amount.fill('0.25');assert.equal(await amount.inputValue(),'0.25');
 await amount.fill('');await amount.press('Tab');assert.equal(await amount.inputValue(),'');
 assert.equal(await page.evaluate(()=>window.numericValue),0);
 await amount.fill('0');assert.equal(await amount.inputValue(),'0');await amount.press('Backspace');assert.equal(await amount.inputValue(),'');
 await page.getByRole('button',{name:'Fill amount',exact:true}).click();await page.waitForFunction(()=>document.querySelector('input[aria-label="Amount"]').value==='42');
 await page.getByRole('button',{name:'Clear amount',exact:true}).click();await page.waitForFunction(()=>document.querySelector('input[aria-label="Amount"]').value==='');
 assert.equal(await page.getByLabel('Stored value',{exact:true}).inputValue(),'7');
 await page.getByLabel('Stored value',{exact:true}).fill('');await amount.focus();assert.equal(await page.getByLabel('Stored value',{exact:true}).inputValue(),'');
 assert.equal(await page.getByLabel('Recorded zero',{exact:true}).inputValue(),'0');
 assert.equal(await page.getByLabel('Account reference',{exact:true}).inputValue(),'0007');
 await page.getByLabel('Date',{exact:true}).fill('2026-12-07');assert.equal(await page.getByLabel('Date',{exact:true}).inputValue(),'2026-12-07');
 assert.deepEqual(errors,[]);console.log(JSON.stringify({blankDefaults:true,clearing:true,noLeadingZeros:true,decimals:true,externalUpdates:true,existingValuesPreserved:true,nativeRequiredValidation:true,productionRequests:0}));
}finally{await browser?.close();server.kill();}
