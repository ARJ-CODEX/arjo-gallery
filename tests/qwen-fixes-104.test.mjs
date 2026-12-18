import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const app=fs.readFileSync(new URL("../app.js",import.meta.url),"utf8");
const css=fs.readFileSync(new URL("../style.css",import.meta.url),"utf8");
test("canvas scrolls unless redacting",()=>{assert.match(css,/#edit-canvas \{ touch-action:pan-y; \}/);assert.match(css,/#edit-canvas\.redacting \{ touch-action:none; \}/);});
test("enter animation only new cells",()=>{assert.match(app,/seenEnterIds/);assert.match(app,/if \(seen\.has\(id\)\) return/);});
test("sync dedupe",()=>{assert.match(app,/seenSyncIds/);assert.match(app,/message\.mid/);});
