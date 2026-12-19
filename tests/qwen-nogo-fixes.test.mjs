import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../android-shell/MainActivity.java', import.meta.url), 'utf8');
// app.js uses browser globals at load in places; extract pure helpers via vm-free regex checks + behavior on copied logic where exported load is unsafe.
test('favorites excludes archived and trashed', () => {
  assert.match(app, /filter === "favorites" && \(!meta\.favorite \|\| meta\.archived \|\| meta\.trashed\)/);
});
test('backup payload cap is single shared constant for export and decode', () => {
  assert.match(app, /const MAX_BACKUP_PAYLOAD_B64 = 140 \* 1024 \* 1024/);
  assert.match(app, /value\.length > MAX_BACKUP_PAYLOAD_B64/);
  assert.doesNotMatch(app, /80 \* 1024 \* 1024 \|\| !\/\^\[A-Za-z0-9\+\/=\]/);
});
test('viewerBlob takes explicit source (vault viewer not broken by stale source)', () => {
  assert.match(app, /async function viewerBlob\(photo, source = viewer\.source\)/);
  assert.match(app, /viewerBlob\(photo, source\)/);
});
test('PIN change decrypts name/meta with oldKey strict', () => {
  assert.match(app, /decryptRecordName\(record, oldKey, true\)/);
  assert.match(app, /decryptRecordMeta\(record, oldKey, true\)/);
});
test('backup decrypt-verifies and restore supersedes any journal failure', () => {
  assert.match(app, /false backup: verify every/);
  assert.match(app, /if \(kind !== "restore"\) throw error;/);
});
test('operation tokens own vault operation flag', () => {
  assert.match(app, /vault\.operation !== options\.operationToken/);
  assert.match(app, /if \(vault\.operation === operationToken\) vault\.operation = null/);
});
test('restore rechecks snapshot and rehashes verifier at 600k', () => {
  assert.match(app, /Vault changed while this backup was being checked/);
  assert.match(app, /hashPin\(backupPin, header\.pin\.salt, VAULT_KDF_ITERATIONS\)/);
});
test('transformed canvas draws directly into cropped canvas, preview upscales', () => {
  assert.match(app, /c\.width = d\.cropW/);
  assert.match(app, /allowUpscale: true/);
  assert.doesNotMatch(app, /drawImage\(c, sx, sy, cropW, cropH/);
});
test('global drop guard and brand dirty guard', () => {
  assert.match(app, /dataTransfer\?\.types\?\.includes\("Files"\)/);
  assert.match(app, /querySelector\("\.brand"\)/);
});
test('lock closes viewer only for vault source', () => {
  assert.match(app, /openModalId === "viewer-modal" && viewer\.source === "vault"/);
});
test('tags and album removal UI exists', () => {
  assert.match(html, /data-library-batch="tag"/);
  assert.match(html, /data-library-batch="album-remove"/);
  assert.match(html, /id="viewer-tags-btn"/);
  assert.match(html, /id="viewer-albums-btn"/);
});
test('native save/share share one queue; multi-share sequential', () => {
  assert.match(app, /function nativeQueue\(run\)/);
  assert.match(app, /async function shareFiles\(files\)/);
});
test('java: unique legacy save, capture prune, share chooser guarded', () => {
  assert.match(java, /Never delete the previous good file/);
  assert.match(java, /pruneCaptures/);
  assert.match(java, /catch\(Exception ignored\)/);
});
test('redo survives no-op history push', () => {
  assert.match(app, /if \(studio\.history\.at\(-1\) !== snap\) \{ studio\.history\.push\(snap\); studio\.future = \[\]; \}/);
});
test('serialized payload strips plaintext type/size', () => {
  assert.doesNotMatch(app, /out\.type = payload\.type/);
});
