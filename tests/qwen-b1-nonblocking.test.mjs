import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
const guide = fs.readFileSync(new URL("../guide.js", import.meta.url), "utf8");
const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const workflow = fs.readFileSync(new URL("../.github/workflows/android.yml", import.meta.url), "utf8");
test("B1 vault creation reads existing PIN inside admin lock", () => {
  assert.match(app, /withVaultAdminLock\(async \(\) => \{\s*const existing = await idbGet\("kv", "pin"\);/);
  assert.doesNotMatch(app, /const existing = snapshotPin;/);
});
test("nonblocking fixes", () => {
  assert.match(app, /if \(url\) rendered\+\+/);
  assert.match(app, /vault\.objectUrls\.delete\(url\)/);
  assert.match(app, /Library photo viewer/);
  assert.match(app, /modalStack\.push\(openModalId\)/);
  assert.match(app, /__arjPinExists/);
  assert.match(app, /head\.includes\("ANIM"\) \|\| head\.includes\("acTL"\)/);
  assert.match(guide, /replace\(\/<!--/);
  assert.doesNotMatch(html, /max="(?:60|100)" \/ lang/);
  assert.match(workflow, /for f in disguise\/\*\.png/);
});
