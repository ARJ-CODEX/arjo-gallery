import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
const app=fs.readFileSync(new URL("../app.js",import.meta.url),"utf8");
test("P0 index declared before viewer-info use",()=>{const fn=app.slice(app.indexOf("async function openPhotoViewer"));assert.ok(fn.indexOf("const index =")<fn.indexOf('$("viewer-info")'));assert.equal((fn.match(/const index =/g)||[]).length,1);});
test("P1 compare keeps redactions",()=>{assert.match(app,/studio\.comparing[\s\S]{0,200}drawStudioFinish\(g, work\.width, work\.height\)/);});
test("D3 already-album not capped, D4 AbortError silent, D5 split skipped",()=>{assert.match(app,/const already =/);assert.match(app,/vault-backup-btn.*AbortError/);assert.match(app,/nonImages.*overCap|over the/);});
test("D6 bitmap guard, D7 toast key, D8 prune, D9 admin lock counter",()=>{assert.match(app,/studio\.bitmap !== bitmap/);assert.match(app,/thumbToastKey/);assert.match(app,/damaged-.*prior|prior\.slice/);assert.match(app,/pinCheck = await withVaultAdminLock/);});
