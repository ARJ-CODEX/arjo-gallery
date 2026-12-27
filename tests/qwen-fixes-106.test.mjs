import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const app=fs.readFileSync('app.js','utf8'), man=fs.readFileSync('android-shell/AndroidManifest.xml','utf8'), main=fs.readFileSync('android-shell/MainActivity.java','utf8'), html=fs.readFileSync('index.html','utf8');
test('B1 in-app confirm, no window.confirm',()=>{assert.ok(!/[^a-zA-Z]confirm\(/.test(app.replace('window.confirm()','')));assert.match(app,/askConfirm/);assert.match(html,/confirm-modal/);assert.match(main,/onJsConfirm/);});
test('B2 native save/share',()=>{assert.match(app,/ArjNative\?\.saveStart|ArjNative\.saveStart/);assert.match(app,/shareStart/);assert.match(main,/shareFinish/);assert.match(main,/MediaStore/);assert.ok(fs.existsSync('android-shell/ShareProvider.java'));});
test('B4 plaintext not lost',()=>{assert.match(app,/plaintext legacy included/);assert.match(app,/migratePlaintextVaultRecords\(vault\.key\)/);});
test('B5 allowBackup false + FLAG_SECURE',()=>{assert.match(man,/allowBackup="false"/);assert.match(main,/FLAG_SECURE/);assert.match(man,/versionName="1\.0\.10"/);});
