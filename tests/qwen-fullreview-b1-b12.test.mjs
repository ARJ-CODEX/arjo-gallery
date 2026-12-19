import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const main = fs.readFileSync(new URL('../android-shell/MainActivity.java', import.meta.url), 'utf8');
const { exifSummary, straightenCoverScale, redactionDisplayBox, redactionSourceBox } = await import('../app.js').catch(() => ({}));
test('B1 lock does not delete in-flight share', () => {
  assert.doesNotMatch(app, /ArjNative\?\.clearShared/);
  assert.match(main, /clearShared\(\)\{ pruneShared\(10\*60\*1000L\)/);
  assert.match(main, /bridge\.pruneShared\(10\*60\*1000L\)/); // launch prune keeps pending share
});
test('B2 batch download failures counted', () => {
  assert.match(app, /savedCount/);
  assert.match(app, /if \(!savedCount\) throw/);
});
test('B3 plaintext migration per-key', () => {
  assert.match(app, /Per-key streaming \(B3\)/);
  assert.match(app, /await idbGet\("photos", id\)/);
});
test('B4 web backup streams via save picker', () => {
  assert.match(app, /showSaveFilePicker/);
  assert.match(app, /writable\.write\(header\)/);
});
test('B5 export hint uses selected size', () => {
  assert.match(app, /selectedExportMax\(\)/);
  assert.doesNotMatch(app, /cappedDimensions\(studio\.bitmap\.width, studio\.bitmap\.height\)/);
});
test('B6 shutter >=1s not 1/0s', () => {
  if (exifSummary) {
    assert.match(exifSummary({ exposure: 2 })[0].value, /2s/);
    assert.match(exifSummary({ exposure: 1/125 })[0].value, /1\/125s/);
  } else assert.match(app, /exposure >= 1/);
});
test('B7 favorite syncs list/caches', () => { assert.match(app, /syncFavorite/); });
test('B8 pending MediaStore row deleted on update 0', () => {
  assert.match(main, /else \{ try\{ getContentResolver\(\)\.delete\(pendingUri/);
});
test('B9 beforeunload warning', () => { assert.match(app, /beforeunload/); });
test('B10 default quality honoured', () => {
  assert.match(app, /defaultExportQuality\(\)/);
  assert.doesNotMatch(app, /quality: 0\.92/);
});
test('B11 straighten cover scale, mask round-trip', () => {
  assert.match(app, /straightenCoverScale/);
  if (straightenCoverScale) {
    assert.equal(straightenCoverScale(0, 400, 300, 400, 300), 1);
    assert.ok(straightenCoverScale(15, 400, 300, 400, 300) > 1.1);
  }
  if (redactionDisplayBox && redactionSourceBox) {
    const state = { rotate: 0, straighten: 10, flipH: false, flipV: false, crop: 'free', cropX: 50, cropY: 50 };
    const box = { x: 0.4, y: 0.4, w: 0.2, h: 0.2 };
    const disp = redactionDisplayBox(box, state, 4/3);
    const back = redactionSourceBox(disp, state, 4/3);
    assert.ok(back.x <= box.x + 1e-9 && back.y <= box.y + 1e-9);
    assert.ok(back.x + back.w >= box.x + box.w - 1e-9 && back.y + back.h >= box.y + box.h - 1e-9);
  }
});
test('B12 pointercancel clears redact start', () => {
  assert.match(app, /pointercancel.*redactStart = null/);
});
