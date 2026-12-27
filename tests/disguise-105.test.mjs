import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const app = read("app.js");
const html = read("index.html");
const manifest = read("android-shell/AndroidManifest.xml");
const mainActivity = read("android-shell/MainActivity.java");

const EXPECTED = [
  ["gallery", "LauncherGallery", "ARJO Gallery"],
  ["calculator", "LauncherCalculator", "CalcForge Lite"],
  ["notes", "LauncherNotes", "NoteForge"],
  ["tasks", "LauncherTasks", "TaskForge"],
  ["music", "LauncherMusic", "ARJO Music"],
  ["health", "LauncherHealth", "HealthForge"],
];

test("manifest: one enabled launcher alias, rest disabled, labels carry the disguise name", () => {
  const aliases = [...manifest.matchAll(/<activity-alias[^>]*>/g)].map((m) => m[0]);
  assert.equal(aliases.length, EXPECTED.length);
  let enabled = 0;
  for (const [key, alias, label] of EXPECTED) {
    const tag = aliases.find((a) => a.includes(`android:name=".${alias}"`));
    assert.ok(tag, `${alias} missing`);
    assert.ok(tag.includes(`android:label="${label}"`), `${alias} label must be ${label}`);
    assert.ok(tag.includes('android:targetActivity=".MainActivity"'));
    if (tag.includes('android:enabled="true"')) enabled += 1;
    else assert.ok(tag.includes('android:enabled="false"'), `${alias} must start disabled`);
    if (key !== "gallery") {
      assert.ok(tag.includes(`@mipmap/ic_disguise_${key}`), `${alias} icon`);
      assert.ok(fs.existsSync(new URL(`../disguise/${key}.png`, import.meta.url)), `disguise/${key}.png thumbnail`);
    }
  }
  assert.equal(enabled, 1, "exactly one launcher alias enabled by default");
  assert.match(manifest, /android:versionName="1\.0\.10"/);
  assert.match(manifest, /android:versionCode="10010"/);
});

test("native bridge: whitelist, enable-first, DONT_KILL_APP", () => {
  for (const [key, alias] of EXPECTED) {
    assert.ok(mainActivity.includes(`{"${key}", "${alias}"}`), `bridge mapping ${key}`);
  }
  assert.match(mainActivity, /setLauncherDisguise/);
  assert.match(mainActivity, /getLauncherDisguise/);
  assert.match(mainActivity, /DONT_KILL_APP/);
  const enableAt = mainActivity.indexOf("COMPONENT_ENABLED_STATE_ENABLED");
  const disableAt = mainActivity.indexOf("COMPONENT_ENABLED_STATE_DISABLED");
  assert.ok(enableAt > -1 && disableAt > enableAt, "new alias enabled before others disabled");
});

test("web UI: disguise options match native keys/labels and stay honest off-Android", () => {
  for (const [key, , label] of EXPECTED) {
    assert.ok(app.includes(`key: "${key}", label: "${label}"`), `UI option ${key}`);
  }
  assert.match(html, /id="disguise-grid"/);
  assert.match(app, /Launcher disguise works in the Android app/);
  assert.match(app, /setLauncherDisguise\(disguise\.key\)/);
});

test("break-in report: capped timestamps only, recorded on wrong PIN, clearable", () => {
  assert.match(app, /INTRUDER_LOG_CAP = 20/);
  assert.match(app, /attempts\.slice\(-INTRUDER_LOG_CAP\)/);
  assert.match(app, /await recordIntruderAttempt\(\)/);
  assert.match(app, /Break-in report:/);
  assert.match(html, /id="intruder-clear"/);
  assert.ok(!/recordIntruderAttempt\([^)]*pin/.test(app), "typed PIN must never be logged");
});
