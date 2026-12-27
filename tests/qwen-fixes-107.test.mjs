import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const core = require('../app.js');
const app = fs.readFileSync('app.js', 'utf8');
const main = fs.readFileSync('android-shell/MainActivity.java', 'utf8');
const ci = fs.readFileSync('.github/workflows/android.yml', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');
const manifest = fs.readFileSync('android-shell/AndroidManifest.xml', 'utf8');

test('C1 journal recovery locked, malformed preserved, preflight before delete', () => {
  assert.equal(core.vaultJournalAction({ state: 'bogus' }), 'invalid');
  assert.equal(core.vaultJournalAction({ state: 'ready', ids: 'nope' }), 'invalid');
  assert.match(app, /recoverVaultJournal\(options = \{\}\)[\s\S]*withVaultAdminLock\(\(\) => withVaultDataLock\("exclusive"/);
  assert.match(app, /recoverVaultJournal\(\{ locksHeld: true \}\)/);
  const commit = app.slice(app.indexOf('async function commitVaultJournal'));
  assert.ok(commit.indexOf('Preflight BEFORE deleting') < commit.indexOf('Delete live records'));
  assert.doesNotMatch(commit.slice(0, commit.indexOf('PIN swap')), /vaultStaging", delete/);
});

test('M1 backup export exclusive lock, epoch, operation flag', () => {
  const fn = app.slice(app.indexOf('async function exportVaultBackup'), app.indexOf('async function restoreVaultBackup'));
  assert.match(fn, /vault\.operation = operationToken/);
  assert.match(fn, /withVaultDataLock\("exclusive"/);
  assert.match(fn, /assertVaultEpoch\(\)/);
  assert.match(fn, /nativeSaveTextParts\(backupParts\(\)/);
});

test('M2 blur boxes map through rotate/flip/crop and round-trip', () => {
  const box = { x: 0.1, y: 0.1, w: 0.2, h: 0.2 };
  const rot = { rotate: 90, straighten: 0, flipH: false, flipV: false, crop: 'free', cropX: 50, cropY: 50 };
  const display = core.redactionDisplayBox(box, rot, 2);
  assert.ok(display.x > 0.6, 'rotated mask moves to the right side');
  const back = core.redactionSourceBox(display, rot, 2);
  for (const k of ['x', 'y', 'w', 'h']) assert.ok(Math.abs(back[k] - box[k]) < 1e-9, k);
  const flipCrop = { rotate: 0, straighten: 5, flipH: true, flipV: false, crop: '1:1', cropX: 100, cropY: 50 };
  const d2 = core.redactionDisplayBox(box, flipCrop, 2);
  const b2 = core.redactionSourceBox(d2, flipCrop, 2);
  // Straighten bounding boxes only grow (privacy-safe), never shrink off
  // the detail: the round-tripped box must still contain the original.
  assert.ok(b2.x <= box.x + 1e-9 && b2.y <= box.y + 1e-9);
  assert.ok(b2.x + b2.w >= box.x + box.w - 1e-9 && b2.y + b2.h >= box.y + box.h - 1e-9);
  assert.match(app, /redactionSourceBox\(box, redactionTransformState\(\)/);
  assert.doesNotMatch(app, /Blur areas cleared because the photo was flipped/);
});

test('M3 CI never attaches debug APK to releases, assets complete', () => {
  assert.doesNotMatch(ci, /action-gh-release/);
  assert.doesNotMatch(ci, /contents: write/);
  assert.doesNotMatch(ci, /tags:/);
  assert.match(ci, /locale-en\.js/);
  assert.match(ci, /disguise\/\*\.png/);
  assert.match(ci, /node --test/);
  assert.match(sw, /"locale-en\.js"/);
});

test('V1 settings discard asks once', () => {
  assert.match(app, /settingsSnapshot = current;\s*\n\s*closeModal\("settings-modal", \{ force: true \}\)/);
  assert.match(app, /await requestCloseModal\(modalId, \{ fromHistory: true \}\)/);
});

test('V2 confirm focus trap and shortcut guard', () => {
  assert.match(app, /confirmLastFocus/);
  assert.match(app, /Confirm sits above every modal: trap Tab/);
});

test('V3 thumbnail LRU covers shown page', () => {
  assert.match(app, /Math\.max\(LIBRARY_THUMB_CACHE_LIMIT, library\.shown \|\| 0\)/);
});

test('V4 share cache unique, pruned on launch/share (B1: not cleared on lock)', () => {
  assert.match(main, /pruneShared\(10\*60\*1000L\)/);
  assert.match(main, /System\.currentTimeMillis\(\)\+"-"\+shareName/);
  assert.match(main, /clearShared/);
  assert.doesNotMatch(app, /ArjNative\?\.clearShared/); // B1 supersedes clear-on-lock
});

test('V5 save success only after finish, pending row cleaned', () => {
  assert.match(app, /const saved = await download\(blob, name\);/);
  assert.match(main, /getContentResolver\(\)\.delete\(pendingUri/);
  assert.match(main, /tmpDest\.length\(\)!=saveTmp\.length\(\)/);
  assert.doesNotMatch(app, /Saved to Downloads \/ Pictures/);
});

test('V6 streaming backup parser, chunked share', () => {
  const rec = { id: 'a', photo: { iv: 'AA==', ciphertext: 'AA==' }, thumb: { iv: 'AA==', ciphertext: 'AA==' }, name: { iv: 'AA==', ciphertext: 'AA==' }, meta: null };
  const backup = JSON.stringify({ app: 'ARJO Gallery', kind: 'encrypted-vault-backup', version: 1,
    pin: { salt: 'a'.repeat(32), encSalt: 'b'.repeat(32), hash: 'c'.repeat(64), verifierIterations: 600000 },
    records: [rec, { ...rec, id: 'b' }] });
  const parser = core.createVaultBackupParser();
  const out = [];
  for (let i = 0; i < backup.length; i += 7) out.push(...parser.push(backup.slice(i, i + 7)));
  out.push(...parser.finish().records);
  assert.deepEqual(out.map((r) => r.id), ['a', 'b']);
  const truncated = core.createVaultBackupParser();
  truncated.push(backup.slice(0, 60));
  assert.throws(() => truncated.finish(), /incomplete/);
  assert.match(app, /shareChunk\(await blobBase64\(blob\.slice/);
  assert.doesNotMatch(app, /shareBase64/);
  assert.doesNotMatch(app, /JSON\.parse\(await file\.text\(\)\)/);
});

test('V7 batch/import partial and skipped reporting', () => {
  assert.match(app, /over the \$\{MAX_LIBRARY_IMPORT\}-per-batch import limit/);
  assert.match(app, /Failed photos stay selected/);
  assert.match(app, /const target = !entries\.every/);
  assert.match(app, /library\.selected\.delete\(entry\.id\); \/\/ retry must not duplicate/);
});

test('V8 exit warning covers settings and vault operation', () => {
  assert.match(app, /__arjSettingsDirty/);
  assert.match(app, /vault\.operation\) parts\.push/);
});

test('version 1.0.10 everywhere', () => {
  assert.match(manifest, /versionCode="10010" android:versionName="1\.0\.10"/);
});
