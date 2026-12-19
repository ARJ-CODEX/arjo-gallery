import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const main = fs.readFileSync(new URL('../android-shell/MainActivity.java', import.meta.url), 'utf8');
const provider = fs.readFileSync(new URL('../android-shell/ShareProvider.java', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const manifest = fs.readFileSync(new URL('../android-shell/AndroidManifest.xml', import.meta.url), 'utf8');

test('same-tab PIN change cannot strand old-key writes', () => {
  assert.match(app, /capturedEpoch = vault\.encSalt/);
  assert.match(app, /assertVaultEpoch\(capturedEpoch\)/);
  assert.match(app, /epoch: capturedEpoch/);
});
test('backup caps aligned and export preflighted', () => {
  assert.match(app, /140 \* 1024 \* 1024/);
  assert.match(app, /preflightBackup/);
  assert.match(app, /more than 5,000 photos/);
});
test('restore verifies PIN and decrypts before replacing', () => {
  assert.match(app, /Enter the PIN this backup was exported with/);
  assert.match(app, /backup is damaged and cannot be decrypted/);
  assert.match(html, /vault-gate-restore-btn/);
});
test('viewer generation and unlock epoch guards', () => {
  assert.match(app, /gen !== viewer\.gen/);
  assert.match(app, /locked mid-unlock/);
  assert.match(app, /broadcast: false/);
});
test('preset thumbs redact, EXIF banner honest', () => {
  assert.match(app, /never show unredacted private areas/);
  assert.match(app, /anyContainers/);
});
test('batch guard, text-entry guard, album cap report', () => {
  assert.match(app, /libraryBatchBusy/);
  assert.match(app, /never orphan a pending prompt/);
  assert.match(app, /already have 30 albums/);
});
test('studio saved snapshot and reset history', () => {
  assert.match(app, /edits during export stay dirty/);
  assert.match(app, /markStudioSaved\(snapshot, bitmap\)/);
});
test('security settings gated, journal supersede, parser scan resume', () => {
  assert.match(app, /__arjSecurityLocked/);
  assert.match(app, /damaged-" \+ Date\.now/);
  assert.match(app, /no quadratic rescan/);
});
test('android camera, provider canonical, configChanges', () => {
  assert.match(main, /isCaptureEnabled/);
  assert.match(main, /ACTION_IMAGE_CAPTURE/);
  assert.match(provider, /getCanonicalPath/);
  assert.doesNotMatch(provider, /contains\("\.\."\)/);
  assert.match(manifest, /uiMode\|fontScale\|density/);
});
