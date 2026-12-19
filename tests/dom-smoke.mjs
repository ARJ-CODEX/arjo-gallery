// Real DOM smoke (Chromium via CDP, no npm deps): fresh profile ->
// Create vault -> Add photo -> Lock -> Unlock -> Change PIN -> Backup -> Restore.
// Requires CHROME_BIN or a Playwright Chromium cache. Not part of node --test.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const mime = { ".html":"text/html", ".js":"text/javascript", ".css":"text/css", ".json":"application/json", ".png":"image/png", ".svg":"image/svg+xml", ".md":"text/markdown" };
const server = http.createServer((req,res)=>{ const p=path.join(root, decodeURIComponent(new URL(req.url,"http://x").pathname==="/"?"index.html":new URL(req.url,"http://x").pathname)); if(!p.startsWith(root)||!fs.existsSync(p)||fs.statSync(p).isDirectory()){res.writeHead(404);return res.end();} res.writeHead(200,{"content-type":mime[path.extname(p)]||"application/octet-stream"}); fs.createReadStream(p).pipe(res); });
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const port = server.address().port;
function findChrome(){ if(process.env.CHROME_BIN) return process.env.CHROME_BIN; const base=path.join(os.homedir(),".cache/ms-playwright"); for(const d of fs.existsSync(base)?fs.readdirSync(base):[]){ for(const rel of ["chrome-headless-shell-linux64/chrome-headless-shell","chrome-linux/chrome"]){ const p=path.join(base,d,rel); if(fs.existsSync(p)) return p; } } throw new Error("Chromium not found; set CHROME_BIN"); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),"gallery-smoke-"));
const downloads = path.join(tmp,"downloads"); fs.mkdirSync(downloads);
const chrome = spawn(findChrome(), ["--headless","--disable-gpu","--no-sandbox",`--user-data-dir=${path.join(tmp,"profile")}`,"--remote-debugging-port=0","about:blank"], {stdio:["ignore","pipe","pipe"]});
let wsUrl = await new Promise((resolve,reject)=>{ let buf=""; chrome.stderr.on("data",d=>{buf+=d; const m=buf.match(/ws:\/\/[^\s]+/); if(m) resolve(m[0]);}); chrome.on("exit",()=>reject(new Error("Chromium exited: "+buf))); setTimeout(()=>reject(new Error("CDP timeout "+buf)),15000); });
// Browser-level WS -> create target
function connect(url){ return new Promise((resolve,reject)=>{ const ws=new WebSocket(url); let id=0; const pending=new Map(); const listeners=[]; ws.onmessage=e=>{ const msg=JSON.parse(e.data); if(msg.id&&pending.has(msg.id)){ const {resolve,reject}=pending.get(msg.id); pending.delete(msg.id); msg.error?reject(new Error(JSON.stringify(msg.error))):resolve(msg.result);} else listeners.forEach(f=>f(msg)); }; ws.onopen=()=>resolve({send(method,params={},sessionId){ return new Promise((resolve,reject)=>{ const i=++id; pending.set(i,{resolve,reject}); ws.send(JSON.stringify({id:i,method,params,sessionId})); }); }, on:f=>listeners.push(f), close:()=>ws.close()}); ws.onerror=reject; }); }
const browser = await connect(wsUrl);
const { targetId } = await browser.send("Target.createTarget",{url:`http://127.0.0.1:${port}/index.html#vault`});
const { sessionId } = await browser.send("Target.attachToTarget",{targetId,flatten:true});
const errors=[];
browser.on(msg=>{ if(msg.sessionId!==sessionId) return; if(msg.method==="Runtime.consoleAPICalled"&&msg.params.type==="error") errors.push(msg.params.args.map(a=>a.value||a.description||"").join(" ")); if(msg.method==="Runtime.exceptionThrown") errors.push(msg.params.exceptionDetails?.exception?.description||msg.params.exceptionDetails?.text||"exception"); });
const send=(m,p={})=>browser.send(m,p,sessionId);
await send("Page.enable"); await send("Runtime.enable"); await send("DOM.enable");
await browser.send("Browser.setDownloadBehavior",{behavior:"allow",downloadPath:downloads,eventsEnabled:true}).catch(()=>send("Page.setDownloadBehavior",{behavior:"allow",downloadPath:downloads}));
async function ev(expr){ const r=await send("Runtime.evaluate",{expression:expr,awaitPromise:true,returnByValue:true}); if(r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text); return r.result.value; }
async function wait(expr,label,ms=30000){ const t=Date.now(); while(Date.now()-t<ms){ if(await ev(`Boolean(${expr})`)) return; await new Promise(r=>setTimeout(r,200)); } throw new Error("Timeout: "+label+" state="+await ev(`document.body.innerText.slice(0,500)`)); }
async function setFiles(selector,files){ const {root:doc}=await send("DOM.getDocument"); const {nodeId}=await send("DOM.querySelector",{nodeId:doc.nodeId,selector}); await send("DOM.setFileInputFiles",{nodeId,files}); }
try{
  await wait(`document.querySelector('#pin-create-btn') && !document.querySelector('#vault-setup').hidden`,"fresh vault setup");
  await ev(`document.querySelector('#pin-new').value='123456';document.querySelector('#pin-repeat').value='123456';document.querySelector('#pin-create-btn').click()`);
  await wait(`!document.querySelector('#vault-open').hidden`,"vault created/unlocked");
  await setFiles("#vault-file",[path.join(root,"icon-192.png")]);
  await wait(`document.querySelectorAll('#vault-grid .vault-cell').length===1`,"photo added");
  await ev(`document.querySelector('#vault-lock-btn').click()`);
  await wait(`!document.querySelector('#vault-unlock').hidden`,"locked");
  await ev(`document.querySelector('#pin-enter').value='123456';document.querySelector('#pin-unlock-btn').click()`);
  await wait(`!document.querySelector('#vault-open').hidden && document.querySelectorAll('#vault-grid .vault-cell').length===1`,"unlocked with photo");
  await ev(`document.querySelector('#vault-change-pin-btn').click()`);
  await wait(`!document.querySelector('#pin-change-modal').hidden`,"pin change open");
  await ev(`document.querySelector('#pin-change-current').value='123456';document.querySelector('#pin-change-new').value='654321';document.querySelector('#pin-change-repeat').value='654321';document.querySelector('#pin-change-submit').click()`);
  await wait(`document.querySelector('#pin-change-modal').hidden`,"pin changed");
  await ev(`delete window.showSaveFilePicker;document.querySelector('#vault-backup-btn').click()`);
  await wait(`!document.querySelector('#confirm-modal').hidden`,"backup confirm");
  await ev(`document.querySelector('#confirm-ok').click()`);
  let backup; for(let i=0;i<100;i++){ backup=fs.readdirSync(downloads).find(f=>f.endsWith(".json")); if(backup) break; await new Promise(r=>setTimeout(r,200)); }
  if(!backup) throw new Error("backup download missing");
  await setFiles("#vault-backup-file",[path.join(downloads,backup)]);
  await wait(`!document.querySelector('#text-entry-modal').hidden`,"restore PIN prompt");
  await ev(`document.querySelector('#text-entry-input').value='654321';document.querySelector('#text-entry-submit').click()`);
  await wait(`!document.querySelector('#confirm-modal').hidden`,"restore confirm");
  await ev(`document.querySelector('#confirm-ok').click()`);
  await wait(`!document.querySelector('#vault-unlock').hidden`,"restored and locked");
  await ev(`document.querySelector('#pin-enter').value='654321';document.querySelector('#pin-unlock-btn').click()`);
  await wait(`!document.querySelector('#vault-open').hidden && document.querySelectorAll('#vault-grid .vault-cell').length===1`,"restore unlock");
  // P0 regression: viewer must actually open (TDZ bug broke every open)
  await ev(`document.querySelector('#vault-grid .vault-cell').click()`);
  await wait(`!document.querySelector('#viewer-modal').hidden && document.querySelector('#viewer-info').textContent.includes('1 of 1')`,"vault viewer opens");
  await ev(`document.querySelector('#viewer-back').click()`);
  await wait(`document.querySelector('#viewer-modal').hidden`,"vault viewer closes");
  await ev(`document.querySelector('#tab-library').click()`);
  await setFiles("#library-file",[path.join(root,"icon-192.png"),path.join(root,"icon-512.png")]);
  await wait(`document.querySelectorAll('#library-grid .vault-cell, #library-grid .library-cell').length>=2`,"library photos added");
  await ev(`document.querySelector('#library-grid .vault-cell, #library-grid .library-cell').click()`);
  await wait(`!document.querySelector('#viewer-modal').hidden && /1 of 2|2 of 2/.test(document.querySelector('#viewer-info').textContent)`,"library viewer opens");
  const before=await ev(`document.querySelector('#viewer-info').textContent`);
  await ev(`(document.querySelector('#viewer-next-btn').disabled?document.querySelector('#viewer-prev-btn'):document.querySelector('#viewer-next-btn')).click()`);
  await wait(`document.querySelector('#viewer-info').textContent!==${JSON.stringify(before)}`,"viewer prev/next");
  await ev(`document.querySelector('#viewer-back').click()`);
  await wait(`document.querySelector('#viewer-modal').hidden`,"library viewer closes");
  if(errors.length) throw new Error("Console errors: "+errors.join(" | "));
  console.log("DOM SMOKE OK create/add/lock/unlock/change-pin/backup/restore/viewer-library+vault/prev-next, zero console errors");
} finally { browser.close(); chrome.kill("SIGKILL"); server.close(); fs.rmSync(tmp,{recursive:true,force:true}); }
