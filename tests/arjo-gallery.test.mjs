import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const app = require("../app.js");
const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

const [html, css, js, sw, readme, license, manifestText, workflow, guideJs] = await Promise.all([
  read("index.html"),
  read("style.css"),
  read("app.js"),
  read("sw.js"),
  read("README.md"),
  read("LICENSE"),
  read("manifest.json"),
  read(".github/workflows/android.yml"),
  read("guide.js"),
]);

function jpegWithExif(make) {
  // Minimal JPEG APP1/TIFF structure with one ASCII Make tag (0x010F).
  const makeBytes = [...Buffer.from(make + "\0", "ascii")];
  const tiff = [];
  const push16 = (v) => tiff.push(v & 255, (v >> 8) & 255);
  const push32 = (v) => tiff.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255);
  tiff.push(0x49, 0x49); // little endian
  push16(42);
  push32(8); // IFD0 offset
  push16(1); // one entry
  push16(0x010f); // Make
  push16(2); // ASCII
  push32(makeBytes.length);
  push32(26); // value offset: header 8 + count 2 + entry 12 + next IFD 4
  push32(0); // next IFD
  tiff.push(...makeBytes);
  const app1Payload = [...Buffer.from("Exif\0\0", "ascii"), ...tiff];
  const segmentLength = app1Payload.length + 2;
  return new Uint8Array([
    0xff, 0xd8,
    0xff, 0xe1, (segmentLength >> 8) & 255, segmentLength & 255,
    ...app1Payload,
    0xff, 0xd9,
  ]).buffer;
}

test("filename sanitization prevents paths, controls, and wrong extensions", () => {
  assert.equal(app.sanitizeFilename("../../secret\u0000 photo?.png"), "-..-secret- photo-.png");
  assert.equal(app.withCorrectExtension("holiday.png", "image/jpeg"), "holiday.jpg");
  assert.equal(app.withCorrectExtension("holiday.jpg", "image/png"), "holiday.png");
  assert.equal(app.withCorrectExtension("...", "image/webp"), "arjogallery-photo.webp");
});

test("export dimensions are capped without upscaling or distortion", () => {
  assert.deepEqual(app.cappedDimensions(6000, 3000), {
    width: 4096,
    height: 2048,
    scale: 4096 / 6000,
    capped: true,
  });
  assert.equal(app.cappedDimensions(800, 600).capped, false);
  assert.deepEqual(
    { width: app.cappedDimensions(0, -10).width, height: app.cappedDimensions(0, -10).height },
    { width: 1, height: 1 }
  );
});

test("preset catalogue is Original plus fifteen creative looks", () => {
  assert.equal(app.PRESETS.length, 16);
  assert.equal(app.PRESETS[0].name, "Original");
  assert.equal(new Set(app.PRESETS.map((preset) => preset.id)).size, 16);
  assert.match(html, /Original plus 15 preset looks/);
  assert.doesNotMatch(readme, /16 pro presets/);
});

test("EXIF parser returns attacker-controlled strings as data, not markup", () => {
  const payload = '<img src=x onerror="globalThis.pwned=1">';
  const tags = app.parseExif(jpegWithExif(payload));
  assert.equal(tags.make, payload);
  assert.equal(app.exifSummary(tags)[0].value, payload);
  assert.equal(globalThis.pwned, undefined);
});

test("EXIF rendering and vault names use textContent, never innerHTML", () => {
  assert.doesNotMatch(js, /\.innerHTML\s*=/);
  assert.match(js, /heading\.textContent = label/);
  assert.match(js, /text\.textContent = value/);
  assert.match(js, /Open vault photo \$\{photo\.name\}/);
  assert.match(html, /Content-Security-Policy/);
});

test("AES-GCM vault encryption round-trips and rejects tampering or wrong record binding", async () => {
  const key = await app.deriveVaultKey("12345678", "00112233445566778899aabbccddeeff");
  const original = new Blob(["private photo bytes"], { type: "image/jpeg" });
  const encrypted = await app.encryptBlob(key, original, "photo:abc");
  assert.notDeepEqual(new Uint8Array(encrypted.ciphertext), new Uint8Array(await original.arrayBuffer()));
  const decrypted = await app.decryptBlob(key, encrypted, "photo:abc");
  assert.equal(await decrypted.text(), "private photo bytes");
  assert.equal(decrypted.type, "image/jpeg");
  await assert.rejects(() => app.decryptBlob(key, encrypted, "photo:other"));
  const tampered = {
    ...encrypted,
    ciphertext: (() => {
      const bytes = new Uint8Array(encrypted.ciphertext.slice(0));
      bytes[0] ^= 1;
      return bytes.buffer;
    })(),
  };
  await assert.rejects(() => app.decryptBlob(key, tampered, "photo:abc"));
});

test("every encrypted vault field receives a fresh IV", async () => {
  const key = await app.deriveVaultKey("87654321", "ffeeddccbbaa99887766554433221100");
  const blob = new Blob(["same plaintext"], { type: "image/png" });
  const [a, b] = await Promise.all([
    app.encryptBlob(key, blob, "photo:same"),
    app.encryptBlob(key, blob, "photo:same"),
  ]);
  assert.notDeepEqual([...a.iv], [...b.iv]);
  assert.notDeepEqual(new Uint8Array(a.ciphertext), new Uint8Array(b.ciphertext));
});

test("plaintext migration encrypts photo, thumbnail, and name without retaining plaintext fields", async () => {
  const key = await app.deriveVaultKey("24682468", "0123456789abcdeffedcba9876543210");
  const thumb = "data:image/jpeg;base64," + Buffer.from("thumb-bytes").toString("base64");
  const legacy = {
    id: "legacy-1",
    name: "family",
    added: 123,
    blob: new Blob(["original-with-gps"], { type: "image/jpeg" }),
    thumb,
  };
  const migrated = await app.encryptedRecordFromPlaintext(legacy, key);
  assert.equal(migrated.encrypted, true);
  assert.equal("blob" in migrated, false);
  assert.equal(typeof migrated.thumb, "object");
  assert.equal(typeof migrated.name, "object");
  assert.equal(await (await app.decryptBlob(key, migrated.photo, "photo:legacy-1")).text(), "original-with-gps");
  assert.equal(await app.decryptText(key, migrated.name, "name:legacy-1"), "family");
});

test("migration is retry-safe and leaves a failed record untouched", async () => {
  const key = await app.deriveVaultKey("13571357", "102030405060708090a0b0c0d0e0f000");
  const good = {
    id: "good",
    name: "good",
    added: 1,
    blob: new Blob(["good"], { type: "image/jpeg" }),
    thumb: "data:image/jpeg;base64," + Buffer.from("t").toString("base64"),
  };
  const bad = { id: "bad", name: "bad", added: 2, blob: null, thumb: "not-a-data-url" };
  const store = new Map([[good.id, good], [bad.id, bad]]);
  const result = await app.migratePlaintextVaultRecords(key, {
    getAll: async () => [...store.values()],
    put: async (_store, value) => store.set(value.id, value),
  });
  assert.deepEqual(result, { migrated: 1, failed: 1 });
  assert.equal(store.get("good").encrypted, true);
  assert.equal(store.get("bad"), bad);
});

test("PIN lockout grows exponentially and caps at fifteen minutes", () => {
  assert.equal(app.lockoutDelayMs(2), 0);
  assert.equal(app.lockoutDelayMs(3), 30000);
  assert.equal(app.lockoutDelayMs(4), 60000);
  assert.equal(app.lockoutDelayMs(100), 15 * 60 * 1000);
  assert.equal(app.timingSafeEqual("abc", "abc"), true);
  assert.equal(app.timingSafeEqual("abc", "abd"), false);
});

test("clean export re-encodes pixels, caps size, fills transparency, and reports real type", async () => {
  const calls = [];
  globalThis.createImageBitmap = async () => ({
    width: 6000,
    height: 3000,
    close() { calls.push("close"); },
  });
  globalThis.document = {
    createElement(name) {
      assert.equal(name, "canvas");
      return {
        width: 0,
        height: 0,
        getContext() {
          return {
            fillStyle: "",
            imageSmoothingEnabled: false,
            imageSmoothingQuality: "",
            fillRect(...args) { calls.push(["fill", this.fillStyle, ...args]); },
            drawImage(...args) { calls.push(["draw", args[3], args[4]]); },
          };
        },
        toBlob(callback, type) {
          calls.push(["encode", type, this.width, this.height]);
          callback(new Blob(["new-pixels-only"], { type }));
        },
      };
    },
  };
  try {
    const source = new Blob(["original-with-exif"], { type: "image/png" });
    const cleaned = await app.reencodeImageBlob(source, {
      preferredType: "image/jpeg",
      background: "#ffffff",
    });
    assert.equal(await cleaned.blob.text(), "new-pixels-only");
    assert.equal(cleaned.blob.type, "image/jpeg");
    assert.equal(cleaned.width, 4096);
    assert.equal(cleaned.height, 2048);
    assert.equal(cleaned.capped, true);
    assert.deepEqual(calls[0], ["fill", "#ffffff", 0, 0, 4096, 2048]);
    assert.ok(calls.some((call) => Array.isArray(call) && call[0] === "encode"));
  } finally {
    delete globalThis.document;
    delete globalThis.createImageBitmap;
  }
});

test("vault export never downloads the stored original blob", () => {
  assert.doesNotMatch(js, /download\(rec\.blob/);
  assert.match(js, /const cleaned = await reencodeImageBlob\(original/);
  assert.match(js, /download\(cleaned\.blob/);
});

test("view switching, menus, back controls, and modal behavior are complete", () => {
  assert.match(css, /\.view\s*\{\s*display:\s*none;/);
  assert.match(css, /\.view\.active\s*\{[^}]*display:\s*block;/s);
  for (const id of ["studio-back-btn", "studio-close-btn", "viewer-back", "viewer-close", "settings-back", "settings-close"]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /role="tablist" aria-label="Main menu"/);
  assert.match(html, /aria-controls="view-vault"/);
  assert.match(html, /role="tabpanel" aria-labelledby="tab-vault"/);
  assert.match(js, /ArrowRight/);
  assert.match(js, /event\.key === "Escape"/);
  assert.match(js, /history\.pushState/);
  assert.match(js, /addEventListener\("popstate"/);
  assert.match(js, /backButton/);
  assert.match(js, /focusableElements/);
});

test("interactive elements are real buttons with visible focus and adequate targets", () => {
  assert.match(js, /document\.createElement\("button"\)/);
  assert.match(js, /card\.setAttribute\("aria-pressed"/);
  assert.match(js, /button\.className = "vault-cell"/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /\.icon-btn \{[^}]*width: 44px;[^}]*height: 44px;/s);
  assert.match(css, /\.btn \{[^}]*min-height: 44px;/s);
  assert.match(css, /prefers-reduced-motion: reduce/);
});

test("motion and rendering are compositor-friendly and throttled", () => {
  assert.match(css, /@keyframes view-in/);
  assert.match(css, /transition: transform 180ms/);
  assert.match(css, /\.is-loading::after/);
  assert.match(js, /requestAnimationFrame/);
  assert.match(js, /requestIdleCallback/);
  assert.match(js, /previewWorkCache/);
  assert.doesNotMatch(css, /transition:[^;]*(width|height|top|left|margin|padding)/);
});

test("ARJO identity is red-dominant with black and gold, and no other brand leaks", () => {
  const combined = [html, css, js, readme, workflow].join("\n");
  assert.doesNotMatch(combined, /\bFORGE\b|Forge your|ARJ Forge|LF monogram|lensforge/i);
  assert.match(css, /glossy red 50% · glossy black 30% · shiny gold 20%/);
  assert.match(css, /linear-gradient\(145deg, #D90429/);
  assert.match(css, /--gold: #D4AF37/);
  assert.match(css, /--accent: #D90429/);
});

test("license and documentation tell the truth", () => {
  assert.match(license, /^A\.R\.J Proprietary License/);
  assert.match(license, /Copyright \(c\) A\.R\.J\. All rights reserved\./);
  assert.doesNotMatch(license, /Brand License|free to use|redistribut/i);
  assert.doesNotMatch(readme, /light themes|zero permissions|not encryption-at-rest|PNG\/WebP inputs never have GPS/i);
  assert.match(readme, /debug-signed APK/);
  assert.match(readme, /metadata inspection limits/i);
  assert.match(readme, /AES-GCM encrypted PIN vault/);
});

test("service worker is network-first, caches only successful same-origin GETs, and falls back offline", async () => {
  assert.match(sw, /arjogallery-v14/);
  assert.match(sw, /response\.ok/);
  assert.match(sw, /url\.origin !== self\.location\.origin/);

  const listeners = {};
  const cachedResponse = { ok: true, body: "cached", clone() { return this; } };
  const cache = {
    puts: [],
    async addAll() {},
    async add() {},
    async put(request, response) { this.puts.push([request.url, response.body]); },
    async match(request) { return request === "./" || request.url?.endsWith("/app.js") ? cachedResponse : undefined; },
  };
  const context = {
    URL,
    Error,
    console,
    fetch: async () => { throw new Error("offline"); },
    caches: {
      async open() { return cache; },
      async keys() { return ["arjogallery-v1", "arjogallery-v14", "other-app-v3"]; },
      async delete() { return true; },
      async match(request) { return request === "./" || request.url?.endsWith("/app.js") ? cachedResponse : undefined; },
    },
    self: {
      location: { origin: "https://example.test" },
      registration: { scope: "https://example.test/arjo-gallery/" },
      addEventListener(name, fn) { listeners[name] = fn; },
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
  };
  vm.createContext(context);
  vm.runInContext(sw, context);
  let responsePromise;
  listeners.fetch({
    request: { method: "GET", url: "https://example.test/arjo-gallery/app.js", mode: "cors", headers: new Map() },
    respondWith(promise) { responsePromise = promise; },
  });
  assert.equal(await responsePromise, cachedResponse);
});

test("manifest is English, red-led, and installable", () => {
  const manifest = JSON.parse(manifestText);
  assert.equal(manifest.lang, "en");
  assert.equal(manifest.theme_color, "#D90429");
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.icons.some((icon) => icon.sizes === "512x512"));
});

test("auto-lock clears secrets and DOM, including on backgrounding", () => {
  assert.match(js, /visibilitychange/);
  assert.match(js, /document\.visibilityState === "hidden"/);
  assert.match(js, /vault\.key = null/);
  assert.match(js, /\$\("vault-grid"\)\.replaceChildren\(\)/);
  assert.match(js, /revokeTrackedObjectUrls\(\)/);
  assert.match(js, /clearViewerImage\(\)/);
});

test("heavy synthetic workload: repeated encryption stays correct and unique", async () => {
  const key = await app.deriveVaultKey("99887766", "abcdef0123456789abcdef0123456789");
  const records = await Promise.all(
    Array.from({ length: 40 }, async (_, index) => {
      const blob = new Blob([`photo-${index}-` + "x".repeat(2048)], { type: "image/jpeg" });
      const encrypted = await app.encryptBlob(key, blob, `photo:${index}`);
      const decrypted = await app.decryptBlob(key, encrypted, `photo:${index}`);
      return { iv: Buffer.from(encrypted.iv).toString("hex"), text: await decrypted.text() };
    })
  );
  assert.equal(new Set(records.map((record) => record.iv)).size, 40);
  records.forEach((record, index) => assert.ok(record.text.startsWith(`photo-${index}-`)));
});

test("icon set is complete, framed, and declared accurately", async () => {
  const manifest = JSON.parse(manifestText);
  assert.match(html, /icon-192\.png/); assert.match(html, /apple-touch-icon\.png/); assert.match(html, /favicon\.ico/);
  assert.deepEqual(manifest.icons.slice(0, 3).map((icon) => icon.src), ["icon-192.png", "icon-512.png", "icon-maskable-512.png"]);
  for (const name of ["icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png"]) assert.ok((await import("node:fs")).statSync(new URL(`../${name}`, import.meta.url)).size > 1000);
  assert.match(await read("icon.svg"), /data:image\/png;base64,/);
  assert.match(html, /Library/); assert.match(html, /Blur area/); assert.match(html, /Encrypted backup/);
  assert.match(guideJs, /Complete Guide/); assert.doesNotMatch(guideJs, /createElement\("style"\)/);
});

test("library organization filters hostile metadata and sorts large collections", () => {
  const photos = Array.from({ length: 5000 }, (_, i) => ({ id: String(i), name: `Photo ${i}`, added: i, size: i, favorite: i % 10 === 0, archived: i === 2, trashed: i === 3, albums: ["Trip", "trip", "<script>"], tags: ["Family"] }));
  assert.equal(app.filterSortPhotos(photos, { query: "family", filter: "favorites", sort: "oldest" })[0].id, "0");
  assert.equal(app.filterSortPhotos(photos, { filter: "all" }).some((photo) => photo.id === "2"), false);
  assert.deepEqual(app.cleanStringList([" Trip ", "trip", "<b>", ""]), ["Trip", "<b>"]);
  assert.equal(app.normalizePhotoMeta({ favorite: "yes", albums: "Trip" }).favorite, false);
});

test("metadata container detection and vault backup validation are honest and strict", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...new TextEncoder().encode("tEXteXIf")]);
  assert.ok(app.detectMetadataContainers(png.buffer).length >= 2);
  assert.ok(app.detectMetadataContainers(new TextEncoder().encode("RIFF1234WEBPEXIFXMP ").buffer).includes("WebP EXIF"));
  assert.throws(() => app.validateVaultBackup({ app: "ARJO Gallery", kind: "encrypted-vault-backup", version: 1, records: [] }), /PIN/);
  assert.equal(app.validateVaultBackup({ app: "ARJO Gallery", kind: "encrypted-vault-backup", version: 1, pin: { salt: "aabbccddeeff0011", encSalt: "1122334455667788", hash: "a".repeat(64) }, records: [] }).records.length, 0);
});

test("vault grid reads the index store, never all photo ciphertext", () => {
  assert.doesNotMatch(js, /idbGetAll\("photos"\)/);
  assert.match(js, /idbGetAll\("vaultIndex"\)/);
  assert.match(js, /idbGet\("vaultThumbs", photo\.id\)/);
  assert.match(js, /createObjectStore\("vaultIndex"/);
  assert.match(js, /createObjectStore\("vaultThumbs"/);
  assert.match(js, /DB_VERSION = 4/);
  assert.match(js, /ensureVaultIndex/);
  const entry = app.vaultIndexEntry({
    id: "x1", added: 5, name: { iv: 1 }, meta: { iv: 2 },
    photo: { ciphertext: "SECRET-PHOTO", size: 99, type: "image/jpeg" },
    thumb: { ciphertext: "SECRET-THUMB" },
  });
  assert.equal("photo" in entry, false);
  assert.equal("thumb" in entry, false);
  assert.equal(JSON.stringify(entry).includes("SECRET"), false);
  assert.equal("size" in entry, false);
  assert.equal("type" in entry, false);
  assert.equal("added" in entry, false);
});

test("bounded parallel map preserves order and caps concurrency", async () => {
  let active = 0, peak = 0;
  const out = await app.mapLimit(Array.from({ length: 60 }, (_, i) => i), 8, async (i) => {
    active++; peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 1));
    active--;
    return i * 2;
  });
  assert.deepEqual(out, Array.from({ length: 60 }, (_, i) => i * 2));
  assert.ok(peak <= 8 && peak > 1, `peak concurrency ${peak}`);
  assert.deepEqual(await app.mapLimit([], 8, async () => 1), []);
});

test("image header dimensions reject hostile huge rasters before decode", () => {
  const png = new Uint8Array(24);
  png.set([0x89, 0x50, 0x4e, 0x47], 0);
  const view = new DataView(png.buffer);
  view.setUint32(16, 20000); view.setUint32(20, 20000);
  assert.deepEqual(app.imageDimensionsFromHeader(png.buffer), { width: 20000, height: 20000 });
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x0b, 0xb8, 0x0f, 0xa0, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  assert.deepEqual(app.imageDimensionsFromHeader(jpeg.buffer), { width: 4000, height: 3000 });
  assert.equal(app.imageDimensionsFromHeader(new Uint8Array([1, 2, 3]).buffer), null);
  assert.equal(app.imageDimensionsFromHeader(new Uint8Array(0).buffer), null);
  assert.match(js, /imageDimensionsFromHeader\(header\)/);
});

test("hostile vault backups are rejected before any mutation", () => {
  const pin = { salt: "aabbccddeeff0011", encSalt: "1122334455667788", hash: "a".repeat(64) };
  const payload = { iv: "AAAA", ciphertext: "AAAA" };
  const base = { app: "ARJO Gallery", kind: "encrypted-vault-backup", version: 1, pin };
  assert.throws(() => app.validateVaultBackup({ ...base, pin: { ...pin, salt: "zz" }, records: [] }), /PIN/);
  assert.throws(() => app.validateVaultBackup({ ...base, records: [{ id: "a", photo: payload, thumb: payload, name: payload }, { id: "a", photo: payload, thumb: payload, name: payload }] }), /duplicate/);
  assert.throws(() => app.validateVaultBackup({ ...base, records: [{ id: "a", photo: { iv: "<script>", ciphertext: "AAAA" }, thumb: payload, name: payload }] }), /incomplete/);
  assert.throws(() => app.validateVaultBackup({ ...base, records: [{ id: "x".repeat(200), photo: payload, thumb: payload, name: payload }] }), /incomplete/);
  assert.match(js, /feed records into journal staging through a bounded/);
});

test("lock clears decrypted vault state and stale renders cannot repaint", () => {
  assert.match(js, /vault\.photos = \[\];/);
  assert.match(js, /vault\.renderGen\+\+/);
  assert.match(js, /gen !== vault\.renderGen/);
  assert.match(js, /viewer\.photo = null/);
});

test("PIN change, backup, and restore stream one record at a time", () => {
  assert.match(js, /Verify every record decrypts with the current key before staging/);
  assert.match(js, /idbGetAllKeys\("photos"\)/);
  assert.doesNotMatch(js, /rewritten\.push/);
  assert.doesNotMatch(js, /added: 0, photo/);
  assert.match(js, /new Blob\(parts/);
  assert.match(js, /replaceVaultJournaled\("restore"/);
  assert.match(js, /replaceVaultJournaled\("pin-change"/);
});

test("async handlers capture their button before awaiting (currentTarget dies after dispatch)", () => {
  assert.doesNotMatch(js, /setBusy\(event\.currentTarget/);
  assert.match(js, /const button = event\.currentTarget;\s*\n\s*setBusy\(button, true, "Decrypting/);
});

test("first-run empty states: one primary action, no search clutter, clear labels", () => {
  assert.match(html, /id="library-empty-add"/);
  assert.match(html, /id="vault-empty-add"/);
  assert.match(html, /⚙️ Settings/);
  assert.match(html, /New PIN \(6–12 digits\)/);
  assert.match(html, />Copy to Vault</);
  assert.doesNotMatch(html, /Move copy to Vault/);
  assert.match(js, /library-toolbar"\)\.hidden/);
  assert.match(js, /No photos match this search or filter/);
  assert.match(js, /Back to Library/);
  assert.match(readme, /github\.com\/ARJ-CODEX\/arjo-gallery/);
});

test("Pro path is clear, honest, and never fakes payment", () => {
  assert.match(html, /ARJO Gallery Pro &amp; Support/);
  assert.match(html, /No payment is taken in this version/);
  assert.match(html, /free version is complete/i);
  assert.match(html, /id="pro-key"/);
  assert.match(html, /github\.com\/ARJ-CODEX/);
  assert.equal(app.PRO_GATEWAYS.sponsor.available, false);
  assert.equal(app.PRO_GATEWAYS.crypto.address, null);
  assert.ok(Object.values(app.PRO_FEATURES).every((f) => f.available === false));
  assert.doesNotMatch(html, /Sponsor link — not configured yet|Crypto checkout — not configured yet/);
  assert.match(html, /coffee icon/);
  assert.match(html, /arj-donate\.pages\.dev/);
  assert.match(js, /no stored claim can grant/);
  assert.doesNotMatch(js, /Pro key activated/);
  const body = "ABCD2345";
  const key = `ARJO-${body.slice(0,4)}-${body.slice(4)}-${app.licenseKeyChecksum(body)}`;
  assert.equal(app.validateLicenseKey(key), true);
  assert.equal(app.validateLicenseKey(key.toLowerCase()), true);
  assert.equal(app.validateLicenseKey("ARJO-ABCD-2345-XXXX"), false);
  assert.equal(app.validateLicenseKey("not-a-key"), false);
  assert.equal(app.validateLicenseKey(""), false);
  assert.doesNotMatch(js, /localStorage\.setItem\("ag-pro", JSON\.stringify\(\{[^}]*key:/);
});

test("grid rendering is batched, cached, and entrance motion is capped", () => {
  // No scroll-repaint traps: fixed backgrounds and backdrop blur over a
  // scrolling photo grid repaint the whole viewport every scroll frame.
  assert.doesNotMatch(css, /background-attachment:\s*fixed/);
  assert.doesNotMatch(css, /backdrop-filter/);
  // Panels must not re-animate on every tab switch; the view transition does.
  assert.doesNotMatch(css, /\.panel \{[^}]*animation:/s);
  // Only the first screenful of cells animates in, with a capped stagger.
  assert.match(css, /\.vault-cell\.cell-enter \{ animation: panel-in/);
  assert.match(js, /CELL_ENTER_LIMIT = 24/);
  assert.match(js, /markCellEnter\(button, index, photo\.id/);
  // Cells own a square aspect ratio; content-visibility row sizing caused
  // tall-strip cells, so it is explicitly disabled for grid items.
  assert.match(css, /\.vault-cell \{ display: block; aspect-ratio: 1 \/ 1;/);
  assert.match(css, /\.vault-cell img \{ width: 100%; height: 100%;/);
  assert.match(css, /content-visibility: visible/);
  // Both grids build off-DOM and swap once instead of appending cell by cell.
  assert.equal((js.match(/createDocumentFragment/g) || []).length, 2);
  assert.match(js, /grid\.replaceChildren\(fragment\)/);
  // Library records and the decrypted vault index/thumbnails are cached;
  // search/filter/selection must not re-read or re-decrypt everything.
  assert.match(js, /library\.loaded/);
  assert.match(js, /renderLibrary\(\{ reload: true \}\)/);
  assert.match(js, /vault\.indexLoaded/);
  assert.match(js, /vault\.thumbUrls/);
  assert.match(js, /function invalidateVaultCache/);
  // Selection toggles in place rather than rebuilding the grid.
  assert.doesNotMatch(js, /library\.selected\.delete\(photo\.id\); renderLibrary/);
});

test("studio preview renders at display resolution without per-frame encodes", () => {
  assert.match(js, /function previewMaxDimension/);
  assert.match(js, /devicePixelRatio/);
  assert.doesNotMatch(js, /transformedCanvas\(1500\)/);
  // Straighten/crop transform a downscaled source, not the full bitmap.
  assert.match(js, /function getPreviewSource/);
  assert.match(js, /previewSourceBitmap !== studio\.bitmap/);
  // Preset thumbnails are canvases drawn directly: no synchronous
  // toDataURL JPEG encodes (16 per refresh) and no decode round-trip.
  assert.doesNotMatch(js, /toDataURL/);
  assert.match(js, /canvas\.preset-thumb/);
  // The edit canvas backing store is not reallocated when size is unchanged.
  assert.match(js, /canvas\.width !== work\.width/);
  // Pending frames/timers are cancelled when the photo closes.
  assert.match(js, /function cancelStudioWork/);
  assert.match(js, /function clearStudioPhoto/);
  assert.match(js, /cancelStudioWork\(\);\n  studio\.bitmap/);
});

test("reduced motion disables animation and transform states completely", () => {
  const block = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(block, /animation: none !important/);
  assert.match(block, /transition: none !important/);
  assert.match(block, /\.vault-cell:hover/);
  assert.match(block, /transform: none !important/);
  // Hover lifts exist only on devices that can really hover.
  assert.match(css, /@media \(hover: hover\)/);
  // Transitions never animate paint-heavy box-shadow.
  assert.doesNotMatch(css, /transition:[^;]*box-shadow/);
});

test("vault journal recovery: staging rolls back, ready commits, malformed rolls back", () => {
  assert.equal(app.vaultJournalAction(null), "none");
  assert.equal(app.vaultJournalAction({ state: "staging", ids: ["a"] }), "rollback");
  assert.equal(app.vaultJournalAction({ state: "ready", ids: ["a"], pin: { k: "pin" } }), "commit");
  assert.equal(app.vaultJournalAction({ state: "ready", ids: "nope" }), "invalid");
  assert.equal(app.vaultJournalAction({ state: "bogus" }), "invalid");
  // Journal machinery: staging store, ready flip, PIN swap with journal clear.
  assert.match(js, /createObjectStore\("vaultStaging"/);
  assert.match(js, /state: "ready"/);
  assert.match(js, /recoverVaultJournal\(\)/);
  assert.match(js, /\{ store: "kv", delete: VAULT_JOURNAL_KEY \}/);
});

test("no prompt() anywhere; PIN change uses secure password fields", () => {
  assert.doesNotMatch(js, /\bprompt\(/);
  assert.match(html, /id="pin-change-modal"/);
  assert.match(html, /type="password" id="pin-change-current"/);
  assert.match(html, /type="password" id="pin-change-new"/);
  assert.match(html, /type="password" id="pin-change-repeat"/);
  assert.match(html, /id="text-entry-modal"/);
});

test("vault records store no plaintext date, size, or type", () => {
  assert.deepEqual(app.stripEncryptedPayload({ iv: 1, ciphertext: 2, type: "image/png", size: 9 }), { iv: 1, ciphertext: 2 });
  assert.doesNotMatch(js, /added: Date\.now\(\),\n    version: 2,\n    encrypted: true,\n    photo,/);
  assert.match(js, /migrateVaultMetadata/);
  assert.match(js, /metaMigratedV2/);
});

test("library listing uses index and page thumbnails, never all blobs", () => {
  assert.match(js, /createObjectStore\("libraryIndex"/);
  assert.match(js, /createObjectStore\("libraryThumbs"/);
  assert.match(js, /idbGetAll\("libraryIndex"\)/);
  assert.doesNotMatch(js, /idbGetAll\("library"\)/);
  const entry = app.libraryIndexEntry({ id: "l1", name: "x", added: 1, size: 5, type: "image/png", width: 10, height: 10, blob: new Blob(["secret"]), thumb: new Blob(["t"]) });
  assert.equal("blob" in entry, false);
  assert.equal("thumb" in entry, false);
  assert.match(js, /LIBRARY_THUMB_CACHE_LIMIT = 300/);
  assert.match(js, /libraryThumbUrl\(photo\.id/);
});

test("locking clears decrypted Studio work and unsaved edits ask first", () => {
  assert.match(js, /studio\.fromVault && studio\.bitmap\) clearStudioPhoto/);
  assert.match(js, /function studioIsDirty/);
  assert.match(js, /unsaved Studio edits\. Go back and discard/);
  assert.match(js, /Vault locks in under a minute/);
  assert.match(js, /fromVault = options\.fromVault === true/);
});

test("redaction pixelates first so privacy does not depend on ctx.filter", () => {
  const plan = app.redactionPlan(1200, 900, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
  assert.equal(plan.x, 300);
  assert.equal(plan.bw, 600);
  assert.ok(plan.block >= 10);
  assert.ok(plan.smallW <= plan.bw / 10, "pixel blocks destroy detail");
  assert.match(js, /imageSmoothingEnabled = false/);
  assert.match(js, /canvasFilterSupported/);
  assert.match(js, /Snapshot the region first/);
});

test("narrow screens, large fonts, and guide/toast overlap are handled", () => {
  assert.match(css, /grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(css, /\.toast \{ bottom: 76px;/);
  assert.match(css, /@media \(max-width: 23.75rem\)/);
  assert.match(css, /overflow-wrap: anywhere/);
  assert.match(css, /font-size: 0\.8125rem/); // rem typography scales with user font settings
  assert.doesNotMatch(css, /font-size: [0-9.]+px/);
  assert.match(guideJs, /renderGuide\(body,guideText\)/);
  assert.doesNotMatch(guideJs, /body\.textContent=guideText/);
});

test("android staging ships guide and service worker with branded adaptive icon", () => {
  assert.match(workflow, /cp index\.html style\.css app\.js guide\.js locale-en\.js sw\.js/);
  assert.match(workflow, /ic_launcher_background/);
  assert.match(workflow, /#0B0B0F/);
});

test("stress: journal action and redaction plan stay bounded on hostile input", () => {
  for (let i = 0; i < 2000; i++) {
    assert.equal(app.vaultJournalAction({ state: "ready", ids: [], pin: {} }), "commit");
    const plan = app.redactionPlan(4000, 3000, { x: 0.9, y: 0.9, w: 0.5, h: 0.5 });
    assert.ok(plan.x + plan.bw <= 4000 && plan.y + plan.bh <= 3000);
  }
});

test("cross-tab lock and sync clear decrypted material in every tab", () => {
  assert.match(js, /new BroadcastChannel\("arjogallery-sync"\)/);
  assert.match(js, /broadcastSync\("vault-lock"\)/);
  assert.match(js, /Vault locked in another tab/);
  assert.match(js, /vault-replaced/);
  assert.match(js, /library-changed/);
  assert.match(js, /addEventListener\("storage"/);
  assert.match(js, /idbWriteStoresIfPresent\("photos", id/);
  assert.match(js, /idbWriteStoresIfPresent\("library", id/);
  assert.match(js, /arjogallery-vault-admin/);
  assert.match(js, /arjogallery-vault-data/);
  assert.match(js, /assertVaultEpoch/);
  assert.match(js, /A vault already exists \(it may have been created in another tab\)/);
});

test("blocked or full storage is reported honestly, never as empty or saved", () => {
  assert.match(js, /function safeStorageGet/);
  assert.equal((js.match(/localStorage\.(getItem|setItem|removeItem)\(/g) || []).length, 3);
  assert.match(js, /Storage is full on this device/);
  assert.match(js, /Never show PIN setup when storage merely failed to read/);
  assert.match(js, /Library storage could not be read, so this list may be incomplete/);
  assert.match(js, /Settings could not be saved because storage is blocked or full/);
  assert.equal(app.storageErrorMessage({ name: "QuotaExceededError" }).includes("full"), true);
  assert.equal(app.safeDateText("garbage"), "Unknown date");
  assert.equal(app.safeDateText(0), "Unknown date");
});

test("one corrupt record cannot break the library or vault grid", () => {
  assert.match(js, /safeDateText\(photo\.added\)/);
  assert.doesNotMatch(js, /cellDateFormat\.format\(photo\.added/);
  assert.match(js, /thumbnail unavailable/);
  assert.match(js, /One Vault record is incomplete, so the backup was stopped/);
  assert.match(js, /One Vault photo could not be decrypted, so the PIN was not changed/);
});

test("modal guards, guide history/focus, and shortcut scope agree", () => {
  assert.match(js, /modalGuards\["settings-modal"\]/);
  assert.match(js, /modalGuards\["text-entry-modal"\]/);
  assert.match(js, /modalGuards\["pin-change-modal"\]/);
  assert.match(js, /arj-guide-backdrop/);
  assert.match(guideJs, /history\.pushState\(\{guide:true/);
  assert.match(guideJs, /Focus trap/);
  assert.match(guideJs, /stopPropagation/);
});

test("service worker cache scope stays inside this app and tolerates missing icons", () => {
  assert.match(sw, /key\.startsWith\("arjogallery-"\)/);
  assert.match(sw, /Promise\.all\(CORE_ASSETS/);
  assert.match(sw, /Promise\.allSettled\(OPTIONAL_ASSETS/);
  assert.match(sw, /must never break a page/);
  assert.match(sw, /CACHEABLE\.has\(name\)/);
});

test("readable text and touch targets have a floor", () => {
  const sizes = [...css.matchAll(/font-size: ([0-9.]+)rem/g)].map((m) => Number(m[1]));
  assert.ok(Math.min(...sizes) >= 0.75, `smallest font ${Math.min(...sizes)}rem`);
  assert.match(css, /\.seg-btn \{\s*min-height: 44px;/);
  assert.match(css, /input\[type="range"\] \{ min-height: 44px; \}/);
  assert.match(css, /font-size: 1rem;/);
});

test("android staging copies guide, worker, guide text, and icons tolerantly", () => {
  assert.match(workflow, /cp index\.html style\.css app\.js guide\.js locale-en\.js sw\.js GUIDE\.md LICENSE manifest\.json mobile\/www\//);
  assert.match(workflow, /for icon in icon\.png icon-192\.png icon-512\.png icon-maskable-512\.png apple-touch-icon\.png favicon\.ico icon\.svg/);
  assert.match(workflow, /Optional icon \$icon is missing/);
  assert.match(workflow, /icon\.png is missing; keeping default launcher icons/);
});
