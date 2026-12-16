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
  assert.match(js, /button\.setAttribute\("aria-label", `Open vault photo \$\{photo\.name\}`\)/);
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
  assert.match(sw, /arjogallery-v4/);
  assert.match(sw, /response\.ok/);
  assert.match(sw, /url\.origin !== self\.location\.origin/);

  const listeners = {};
  const cachedResponse = { ok: true, body: "cached", clone() { return this; } };
  const cache = {
    puts: [],
    async addAll() {},
    async put(request, response) { this.puts.push([request.url, response.body]); },
  };
  const context = {
    URL,
    Error,
    console,
    fetch: async () => { throw new Error("offline"); },
    caches: {
      async open() { return cache; },
      async keys() { return ["arjogallery-v1", "arjogallery-v4"]; },
      async delete() { return true; },
      async match(request) { return request === "./" || request.url?.endsWith("/app.js") ? cachedResponse : undefined; },
    },
    self: {
      location: { origin: "https://example.test" },
      addEventListener(name, fn) { listeners[name] = fn; },
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
  };
  vm.createContext(context);
  vm.runInContext(sw, context);
  let responsePromise;
  listeners.fetch({
    request: { method: "GET", url: "https://example.test/app.js", mode: "cors" },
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
  assert.equal(app.validateVaultBackup({ app: "ARJO Gallery", kind: "encrypted-vault-backup", version: 1, pin: { salt: "a", encSalt: "b", hash: "c" }, records: [] }).records.length, 0);
});
