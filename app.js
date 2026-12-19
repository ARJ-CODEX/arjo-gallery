/* ARJO Gallery — offline photo studio & private vault.
   Vanilla JS, zero dependencies, zero network. */

"use strict";

/* ================= helpers ================= */

const $ = (id) => document.getElementById(id);
const MAX_EXPORT_DIMENSION = 4096;
const VAULT_KDF_ITERATIONS = 600000;

let toastTimer = null;
function toast(msg, kind = "") {
  const el = $("toast");
  el.textContent = msg;
  el.className = "toast show" + (kind ? " " + kind : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

/* localStorage can throw (blocked storage, private mode, quota). Every read
   and write goes through these so a storage failure can never break startup,
   auto-lock, or settings, and is reported honestly instead of as success. */
function safeStorageGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function safeStorageSet(key, value) {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}
function safeStorageRemove(key) {
  try { localStorage.removeItem(key); return true; } catch { return false; }
}
function storageErrorMessage(error, fallback) {
  const name = error?.name || "";
  if (name === "QuotaExceededError") return "Storage is full on this device. Free some space, then try again. Nothing was saved.";
  if (name === "SecurityError" || name === "InvalidStateError") return "Storage is blocked in this browser or by another open tab. Close other ARJO Gallery tabs, check browser storage settings, then try again.";
  if (/blocked by another open tab/i.test(error?.message || "")) return "Storage is blocked by another open ARJO Gallery tab. Close the other tab, then try again.";
  return fallback || error?.message || "Storage could not be accessed on this device.";
}
function safeDateText(value) {
  const time = Number(value);
  if (!Number.isFinite(time) || time <= 0) return "Unknown date";
  try { return cellDateFormat.format(time); } catch { return "Unknown date"; }
}

function setBusy(button, busy, busyLabel) {
  if (!button) return;
  if (busy) {
    button.dataset.originalLabel = button.textContent;
    if (busyLabel) button.textContent = busyLabel;
    button.disabled = true;
    button.classList.add("is-loading");
    button.setAttribute("aria-busy", "true");
  } else {
    if (button.dataset.originalLabel) button.textContent = button.dataset.originalLabel;
    delete button.dataset.originalLabel;
    button.disabled = false;
    button.classList.remove("is-loading");
    button.removeAttribute("aria-busy");
  }
}

function bytesToHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function hexToBytes(hex) {
  if (typeof hex !== "string" || hex.length % 2 || /[^0-9a-f]/i.test(hex)) {
    throw new Error("Invalid stored key material");
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return "0 B";
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + " MB";
  return (n / 1024 / 1024 / 1024).toFixed(2) + " GB";
}

function sanitizeFilename(value, fallback = "arjogallery-photo") {
  const cleaned = String(value || "")
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 80);
  return cleaned || fallback;
}

function extensionForType(type) {
  return {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "image/avif": ".avif", "application/json": ".json", "image/heic": ".heic", "image/heif": ".heif",
  }[type] || ".jpg";
}

function withCorrectExtension(filename, type) {
  const base = sanitizeFilename(filename).replace(/\.(?:jpe?g|png|webp|gif|avif|heic|heif|json)$/i, "");
  return base + extensionForType(type);
}

function cappedDimensions(width, height, maxDim = MAX_EXPORT_DIMENSION) {
  const safeWidth = Math.max(1, Math.round(Number(width) || 1));
  const safeHeight = Math.max(1, Math.round(Number(height) || 1));
  const scale = Math.min(1, maxDim / Math.max(safeWidth, safeHeight));
  return {
    width: Math.max(1, Math.round(safeWidth * scale)),
    height: Math.max(1, Math.round(safeHeight * scale)),
    scale,
    capped: scale < 1,
  };
}


const MAX_LIBRARY_IMPORT = 200;
const PAGE_SIZE = 120;
function cleanStringList(value, maxItems = 30, maxLength = 60) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const out = [];
  for (const item of value) {
    const clean = String(item || "").normalize("NFKC").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, maxLength);
    const key = clean.toLocaleLowerCase("en-US");
    if (clean && !seen.has(key)) { seen.add(key); out.push(clean); }
    if (out.length >= maxItems) break;
  }
  return out;
}
function normalizePhotoMeta(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  return {
    favorite: source.favorite === true,
    archived: source.archived === true,
    trashed: source.trashed === true,
    albums: cleanStringList(source.albums),
    tags: cleanStringList(source.tags),
  };
}
function photoSearchText(photo) {
  const meta = normalizePhotoMeta(photo.meta || photo);
  return [photo.name, photo.type, ...meta.albums, ...meta.tags].join(" ").toLocaleLowerCase("en-US");
}
function filterSortPhotos(photos, options = {}) {
  const query = String(options.query || "").trim().toLocaleLowerCase("en-US");
  const filter = options.filter || "all";
  const album = String(options.album || "").toLocaleLowerCase("en-US");
  const sort = options.sort || "newest";
  const out = (Array.isArray(photos) ? photos : []).filter((photo) => {
    const meta = normalizePhotoMeta(photo.meta || photo);
    if (filter === "favorites" && (!meta.favorite || meta.archived || meta.trashed)) return false;
    if (filter === "archived" && (!meta.archived || meta.trashed)) return false;
    if (filter === "trash" && !meta.trashed) return false;
    if (filter === "all" && (meta.archived || meta.trashed) && options.includeHidden !== true) return false;
    if (album && !meta.albums.some((item) => item.toLocaleLowerCase("en-US") === album)) return false;
    return !query || photoSearchText(photo).includes(query);
  });
  out.sort((a, b) => {
    if (sort === "oldest") return (a.added || 0) - (b.added || 0);
    if (sort === "name") return String(a.name || "").localeCompare(String(b.name || ""));
    if (sort === "size") return (b.size || b.photo?.size || 0) - (a.size || a.photo?.size || 0);
    return (b.added || 0) - (a.added || 0);
  });
  return out;
}
function detectMetadataContainers(buffer, type = "") {
  const bytes = new Uint8Array(buffer || []);
  const found = new Set();
  const text = new TextDecoder("latin1").decode(bytes.slice(0, Math.min(bytes.length, 1024 * 1024)));
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    if (text.includes("Exif\0\0")) found.add("JPEG EXIF");
    if (text.includes("http://ns.adobe.com/xap/1.0/")) found.add("JPEG XMP");
    if (text.includes("Photoshop 3.0")) found.add("JPEG IPTC/Photoshop IRB");
    if (bytes.includes(0xfe)) found.add("JPEG comment segment possible");
  }
  if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    for (const chunk of ["tEXt", "iTXt", "zTXt", "eXIf", "tIME"]) if (text.includes(chunk)) found.add(`PNG ${chunk}`);
  }
  if (text.startsWith("RIFF") && text.slice(8, 12) === "WEBP") {
    for (const chunk of ["EXIF", "XMP ", "ICCP"]) if (text.includes(chunk)) found.add(`WebP ${chunk.trim()}`);
  }
  if (type === "image/heic" || type === "image/heif" || text.slice(4, 12).includes("ftypheic")) found.add("HEIC/HEIF metadata container possible");
  return [...found];
}
function bytesToBase64(bytes) {
  let binary = "";
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < view.length; i += 32768) binary += String.fromCharCode(...view.subarray(i, i + 32768));
  return btoa(binary);
}
const MAX_BACKUP_PAYLOAD_B64 = 140 * 1024 * 1024;
function base64ToBytes(value) {
  if (typeof value !== "string" || value.length > MAX_BACKUP_PAYLOAD_B64 || !/^[A-Za-z0-9+/=]+$/.test(value)) throw new Error("Backup contains invalid encoded data.");
  // Chunked decode aligned with the 140M export cap: a backup the app
  // exported must always be restorable (no 80M decode cliff).
  const out = [];
  let total = 0;
  for (let i = 0; i < value.length; i += 4 * 1024 * 1024) {
    const binary = atob(value.slice(i, i + 4 * 1024 * 1024));
    const bytes = new Uint8Array(binary.length);
    for (let j = 0; j < binary.length; j++) bytes[j] = binary.charCodeAt(j);
    out.push(bytes); total += bytes.length;
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const part of out) { bytes.set(part, offset); offset += part.length; }
  return bytes;
}
/* Bounded parallelism: decrypt/encrypt work overlaps without holding an
   unbounded number of plaintext buffers or object URLs in memory. */
async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}
const VAULT_PARALLEL = 8;

/* Read pixel dimensions from container headers before decoding, so a hostile
   or accidental huge image is rejected without allocating a full bitmap.
   Returns null when the header cannot be parsed; the decoder check remains. */
function imageDimensionsFromHeader(buffer) {
  const b = new Uint8Array(buffer || []);
  const u16be = (o) => (b[o] << 8) | b[o + 1];
  const u16le = (o) => b[o] | (b[o + 1] << 8);
  const u32be = (o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const u24le = (o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
  try {
    if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
      return { width: u32be(16), height: u32be(20) }; // PNG IHDR
    }
    if (b.length >= 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
      return { width: u16le(6), height: u16le(8) }; // GIF logical screen
    }
    if (b.length >= 30 && b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) {
      const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
      if (chunk === "VP8X") return { width: u24le(24) + 1, height: u24le(27) + 1 };
      if (chunk === "VP8L" && b[20] === 0x2f) {
        const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
      }
      if (chunk === "VP8 " && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
        return { width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff };
      }
      return null;
    }
    if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
      let offset = 2;
      while (offset + 9 < b.length) {
        if (b[offset] !== 0xff) return null;
        let marker = b[offset + 1];
        while (marker === 0xff && offset + 2 < b.length) { offset++; marker = b[offset + 1]; }
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) { offset += 2; continue; }
        const length = u16be(offset + 2);
        if (length < 2) return null;
        const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
        if (isSof) return { width: u16be(offset + 7), height: u16be(offset + 5) };
        if (marker === 0xda) return null; // start of scan: no SOF found
        offset += 2 + length;
      }
    }
  } catch { return null; }
  return null;
}

function validateVaultBackup(value) {
  if (!value || value.app !== "ARJO Gallery" || value.kind !== "encrypted-vault-backup" || value.version !== 1) throw new Error("This is not an ARJO Gallery encrypted vault backup.");
  const hex = (v, min, max) => typeof v === "string" && v.length >= min && v.length <= max && v.length % 2 === 0 && /^[0-9a-f]+$/i.test(v);
  if (!value.pin || (value.pin.verifierIterations!==undefined && !(Number.isFinite(value.pin.verifierIterations)&&value.pin.verifierIterations>=1000&&value.pin.verifierIterations<=2000000)) || !hex(value.pin.salt, 16, 128) || !hex(value.pin.encSalt, 16, 128) || !hex(value.pin.hash, 32, 128)) throw new Error("Backup PIN material is incomplete.");
  if (!Array.isArray(value.records) || value.records.length > 5000) throw new Error("Backup record list is invalid or too large.");
  const seen = new Set();
  const payloadOk = (payload, required) => {
    if (!payload) return !required;
    return typeof payload.iv === "string" && payload.iv.length <= 64 && /^[A-Za-z0-9+/=]+$/.test(payload.iv)
      && typeof payload.ciphertext === "string" && payload.ciphertext.length <= MAX_BACKUP_PAYLOAD_B64 && /^[A-Za-z0-9+/=]+$/.test(payload.ciphertext);
  };
  for (const record of value.records) {
    if (!record || typeof record.id !== "string" || !record.id || record.id.length > 128 || seen.has(record.id)
      || !payloadOk(record.photo, true) || !payloadOk(record.thumb, true) || !payloadOk(record.name, true) || !payloadOk(record.meta, false)) {
      throw new Error("Backup contains an incomplete or duplicate encrypted record.");
    }
    seen.add(record.id);
  }
  return value;
}

/* Streaming vault-backup parser (Qwen V6): a 512 MB backup must not become
   one giant string plus a full object graph. Records are extracted and
   validated one at a time from decoded chunks; only the current record
   (bounded by the per-payload caps in validateVaultBackup) is retained. */
function createVaultBackupParser() {
  let buffer = "";
  let header = null;
  let done = false;
  let scan = null; // resume position/state for an incomplete record (no quadratic rescan)
  const seen = new Set();
  function extract() {
    const records = [];
    if (!header) {
      const keyAt = buffer.indexOf('"records"');
      if (keyAt < 0) {
        if (buffer.length > 1024 * 1024) throw new Error("This is not an ARJO Gallery encrypted vault backup.");
        return records;
      }
      const bracketAt = buffer.indexOf("[", keyAt);
      if (bracketAt < 0) return records;
      const headerText = buffer.slice(0, keyAt).replace(/,\s*$/, "") + "}";
      let parsed;
      try { parsed = JSON.parse(headerText); } catch { throw new Error("This is not an ARJO Gallery encrypted vault backup."); }
      header = validateVaultBackup({ ...parsed, records: [] });
      buffer = buffer.slice(bracketAt + 1);
    }
    for (;;) {
      if (done) break;
      buffer = buffer.replace(/^[\s,]+/, "");
      if (!buffer) break;
      if (buffer[0] === "]") { done = true; buffer = buffer.slice(1); break; }
      if (buffer[0] !== "{") throw new Error("Backup record list is invalid.");
      if (!scan) scan = { pos: 0, depth: 0, inString: false, escaped: false };
      let { depth, inString, escaped } = scan;
      let end = -1;
      for (let i = scan.pos; i < buffer.length; i++) {
        const ch = buffer[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (ch === "\\") escaped = true;
          else if (ch === '"') inString = false;
        } else if (ch === '"') inString = true;
        else if (ch === "{") depth++;
        else if (ch === "}") { depth--; if (depth === 0) { end = i; break; } }
      }
      if (end < 0) {
        scan = { pos: buffer.length, depth, inString, escaped };
        if (buffer.length > 512 * 1024 * 1024) throw new Error("Backup contains an oversized record.");
        break; // incomplete record: wait for more chunks
      }
      scan = null;
      let record;
      try { record = JSON.parse(buffer.slice(0, end + 1)); }
      catch { throw new Error("Backup contains an incomplete or duplicate encrypted record."); }
      validateVaultBackup({ ...header, records: [record] });
      if (seen.has(record.id)) throw new Error("Backup contains an incomplete or duplicate encrypted record.");
      seen.add(record.id);
      if (seen.size > 5000) throw new Error("Backup record list is invalid or too large.");
      records.push(record);
      buffer = buffer.slice(end + 1);
    }
    return records;
  }
  return {
    push(text) { buffer += text; return extract(); },
    finish() {
      const records = extract();
      if (!header || !done || !/^[\s}]*$/.test(buffer)) {
        throw new Error("Backup file is incomplete and was not restored.");
      }
      return { header, records };
    },
    get header() { return header; },
  };
}
async function readVaultBackup(file, onRecord) {
  const parser = createVaultBackupParser();
  let count = 0;
  const emit = async (records) => { for (const record of records) { count++; await onRecord(record); } };
  if (file.stream) {
    const reader = file.stream().getReader();
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      await emit(parser.push(decoder.decode(value, { stream: true })));
    }
    await emit(parser.push(decoder.decode()));
  } else {
    const text = await file.text();
    for (let o = 0; o < text.length; o += 1024 * 1024) await emit(parser.push(text.slice(o, o + 1024 * 1024)));
  }
  const { header, records } = parser.finish();
  await emit(records);
  return { header, count };
}
async function blobBase64(blob){const b=new Uint8Array(await blob.arrayBuffer());let out="";for(let i=0;i<b.length;i+=32768)out+=String.fromCharCode(...b.subarray(i,i+32768));return btoa(out);}
function nativeQueue(run) {
  window.__arjSaveQueue=(window.__arjSaveQueue||Promise.resolve()).then(run, run);
  return window.__arjSaveQueue;
}
async function shareBlob(blob, filename) {
  const name=withCorrectExtension(filename, blob.type);
  if (window.ArjNative?.shareStart && window.ArjNative?.shareChunk && window.ArjNative?.shareFinish) {
    return nativeQueue(() => shareBlobNative(blob, name));
  }
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: "ARJO Gallery photo" });
    return true;
  }
  await download(blob, filename);
  return false;
}
async function shareBlobNative(blob, name) {
    // Stream in 512 KB chunks: a whole-blob base64 string for a large photo
    // spikes memory several times the file size (Qwen V6).
    if (!window.ArjNative.shareStart(name, blob.type||"application/octet-stream")) throw new Error("Sharing could not start on this device.");
    try {
      for (let o=0;o<blob.size;o+=524288) {
        if (!window.ArjNative.shareChunk(await blobBase64(blob.slice(o,o+524288)))) throw new Error("Sharing failed while preparing the photo.");
      }
      if (window.ArjNative.shareFinish()) return true;
      throw new Error("Sharing could not open on this device.");
    } catch (error) { window.ArjNative.shareAbort?.(); throw error; }
}

async function shareFiles(files) {
  if (window.ArjNative?.shareStart) {
    // Native bridge shares one file per chooser; queue them sequentially
    // and say so instead of silently saving copies.
    for (const file of files) await shareBlob(file, file.name);
    return "native-sequential";
  }
  if (navigator.canShare?.({ files })) { await navigator.share({ files, title: "ARJO Gallery photos" }); return "web"; }
  return null;
}
function canvasToBlobChecked(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (!blob) reject(new Error("The browser could not encode this image. Try a smaller photo or PNG format."));
        else resolve(blob);
      }, type, quality);
    } catch (error) {
      reject(error);
    }
  });
}

const MAX_IMAGE_BYTES = 100 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 80_000_000;
async function decodeImageBlob(blob) {
  if (blob?.size > MAX_IMAGE_BYTES) throw new Error("This image file is larger than 100 MB and was not decoded.");
  // Reject oversized rasters from the header before allocating a bitmap.
  try {
    const header = await blob.slice(0, 256 * 1024).arrayBuffer();
    const dims = imageDimensionsFromHeader(header);
    if (dims && dims.width * dims.height > MAX_IMAGE_PIXELS) {
      throw new Error("This image is larger than 80 megapixels and was not decoded.");
    }
  } catch (error) {
    if (/80 megapixels/.test(error.message || "")) throw error;
  }
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(blob);
    if (bitmap.width * bitmap.height > MAX_IMAGE_PIXELS) { bitmap.close?.(); throw new Error("This image is larger than 80 megapixels and was not decoded."); }
    return bitmap;
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    if (img.naturalWidth * img.naturalHeight > MAX_IMAGE_PIXELS) throw new Error("This image is larger than 80 megapixels and was not decoded.");
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/*
 * Re-encoding through Canvas is the metadata boundary: only decoded pixels are
 * copied into a brand-new file. The original Blob is never used as a "clean"
 * export. JPEG/WebP output gets an explicit background so transparency does
 * not silently become black.
 */
function isAnimatedImage(blob, buffer) {
  if (blob?.type === "image/gif") return true;
  if (buffer) { const b=new Uint8Array(buffer); const head=new TextDecoder("latin1").decode(b.slice(0, 65536));
    if (head.startsWith("RIFF") && head.slice(8,12)==="WEBP") return head.slice(12,16)==="VP8X" && (b[20] & 0x02) !== 0;
    if (b[0]===0x89 && b[1]===0x50) return head.includes("acTL");
    if (blob?.type === "image/webp" || blob?.type === "image/png") return head.includes("ANIM") || head.includes("acTL"); }
  return false;
}
async function reencodeImageBlob(blob, options = {}) {
  const maxDim = options.maxDim || MAX_EXPORT_DIMENSION;
  const quality = options.quality ?? 0.92;
  let preferredType = options.preferredType || blob.type || "image/jpeg";
  if (!["image/jpeg", "image/png", "image/webp"].includes(preferredType)) {
    preferredType = "image/jpeg";
  }
  const bitmap = await decodeImageBlob(blob);
  try {
    const dims = cappedDimensions(bitmap.width, bitmap.height, maxDim);
    const canvas = document.createElement("canvas");
    canvas.width = dims.width;
    canvas.height = dims.height;
    const ctx = canvas.getContext("2d", { alpha: preferredType === "image/png" });
    if (!ctx) throw new Error("Canvas is unavailable in this browser.");
    if (preferredType !== "image/png") {
      ctx.fillStyle = options.background || "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let out = await canvasToBlobChecked(canvas, preferredType, quality);
    // Some browsers silently fall back from WebP to PNG. Report the real type.
    if (!out.type) out = new Blob([out], { type: preferredType });
    return { blob: out, width: dims.width, height: dims.height, capped: dims.capped };
  } finally {
    bitmap.close?.();
  }
}

async function nativeSave(blob, filename) {
  const name=withCorrectExtension(filename, blob.type);
  try {
    if(!window.ArjNative.saveStart(name, blob.type||"application/octet-stream")) return false;
    for(let o=0;o<blob.size;o+=524288){ if(!window.ArjNative.saveChunk(await blobBase64(blob.slice(o,o+524288)))) throw new Error("chunk"); }
    return window.ArjNative.saveFinish() === true;
  } catch { try { window.ArjNative.saveAbort?.(); } catch {} return false; }
}
/* Stream text parts (vault backup) to the native saver without retaining
   every part plus a finished Blob in memory (Qwen V6). */
function nativeSaveTextParts(parts, filename) {
  return nativeQueue(() => nativeSaveTextPartsInner(parts, filename));
}
async function nativeSaveTextPartsInner(parts, filename) {
  try {
    if(!window.ArjNative.saveStart(filename, "application/json")) return false;
    const encoder = new TextEncoder();
    for await (const part of parts) {
      const bytes = encoder.encode(part);
      for (let o=0;o<bytes.length;o+=524288) {
        if(!window.ArjNative.saveChunk(bytesToBase64(bytes.subarray(o,o+524288)))) throw new Error("chunk");
      }
    }
    return window.ArjNative.saveFinish() === true;
  } catch { try { window.ArjNative.saveAbort?.(); } catch {} return false; }
}
function download(blob, filename) {
  if (!blob) throw new Error("Nothing to download");
  if (window.ArjNative?.saveStart) {
    const run = () => nativeSave(blob,filename).then(ok=>{ toast(ok?"File saved on this device":"Could not save the file.", ok?"success":"error"); return ok; });
    return nativeQueue(run);
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = withCorrectExtension(filename, blob.type);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return Promise.resolve(true);
}

/* ================= navigation, menus, modals ================= */

const VIEWS = ["library", "studio", "vault", "exif"];
let currentView = "library";
let lastFocusedElement = null;
let openModalId = null;
const modalStack = [];
/* Modals with unsaved or secret state register a guard so Escape, browser
   back, and Android back run the same close path as their Back/Close
   buttons (confirm unsaved settings, settle album entry, clear PINs). */
const modalGuards = {};
/* In-app confirm: Android WebView does not reliably show window.confirm()
   (no onJsConfirm), which silently cancelled delete/export/lock actions. */
let confirmResolve = null;
let confirmLastFocus = null;
function askConfirm(message, okLabel = "Confirm") {
  if (confirmResolve) return Promise.resolve(false);
  return new Promise((resolve) => {
    confirmResolve = resolve;
    confirmLastFocus = document.activeElement;
    $("confirm-message").textContent = message;
    $("confirm-ok").textContent = okLabel;
    $("confirm-modal").hidden = false;
    requestAnimationFrame(() => $("confirm-cancel")?.focus({ preventScroll: true }));
  });
}
function settleConfirm(value) {
  const resolve = confirmResolve; confirmResolve = null;
  $("confirm-modal").hidden = true;
  const target = confirmLastFocus; confirmLastFocus = null;
  if (target?.isConnected && target.getClientRects?.().length) target.focus({ preventScroll: true });
  if (resolve) resolve(value);
}

function switchView(name, options = {}) {
  if (!VIEWS.includes(name)) name = "library";
  currentView = name;
  document.querySelectorAll(".tab-btn").forEach((button) => {
      const active = button.dataset.view === name;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
      button.tabIndex = active ? 0 : -1;
    });
    document.querySelectorAll(".view").forEach((view) => {
      const active = view.id === `view-${name}`;
      view.classList.toggle("active", active);
      view.hidden = !active;
    });
    if (options.focusTab) $("tab-" + name)?.focus({ preventScroll: true });
    if (options.push !== false && location.hash !== "#" + name) {
      try { history.pushState({ view: name }, "", "#" + name); } catch {}
    }
    if (name === "vault") touchVaultActivity();
    if (name === "library" && typeof library !== "undefined" && !library.loaded) {
      renderLibrary().catch((error) => console.error(error));
    }
}

function focusableElements(container) {
  return [...container.querySelectorAll(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )].filter((el) => !el.hidden && el.getClientRects().length > 0);
}

function openModal(id, options = {}) {
  const modal = $(id);
  if (!modal || openModalId === id) return;
  if (openModalId && openModalId !== id) {
    if (options.stack) modalStack.push(openModalId);
    else { modalStack.length = 0; closeModal(openModalId, { force: true }); }
  }
  lastFocusedElement = document.activeElement;
  openModalId = id;
  modal.hidden = false;
  if (options.push !== false) {
    try { history.pushState({ view: currentView, modal: id }, "", "#" + currentView); } catch {}
  }
  requestAnimationFrame(() => {
    const target = modal.querySelector("[data-autofocus]") || focusableElements(modal)[0];
    target?.focus({ preventScroll: true });
  });
}

function closeModal(id, options = {}) {
  const modal = $(id);
  if (!modal || modal.hidden) return;
  if (options.fromHistory !== true && options.force !== true && history.state?.modal === id) {
    history.back();
    return;
  }
  if (options.force === true) { try { history.replaceState({ view: currentView }, "", "#" + currentView); } catch {} }
  modal.hidden = true;
  if (openModalId === id) openModalId = modalStack.pop() || null;
  if (id === "viewer-modal") clearViewerImage();
  // Focus return must land somewhere real: the opener may have been deleted
  // (viewer delete) or hidden (cross-tab lock) while the modal was open.
  const target = lastFocusedElement;
  if (target?.isConnected && target.getClientRects?.().length) target.focus({ preventScroll: true });
  else $("tab-" + currentView)?.focus({ preventScroll: true });
}

function requestCloseModal(id, options = {}) {
  const guard = modalGuards[id];
  if (guard) return guard(options); // may be a Promise<boolean>
  closeModal(id, options);
  return true;
}
function handleBackNavigation() {
  if (!$("confirm-modal").hidden) { settleConfirm(false); return true; }
  if (document.querySelector(".arj-guide-backdrop")) return true; // guide handles its own back
  if (openModalId) {
    requestCloseModal(openModalId);
    return true;
  }
  if (currentView === "studio" && !$("studio-workbench").hidden) {
    closeStudioPhoto(); // asks first when edits are unsaved
    return true;
  }
  if (currentView !== "library") {
    switchView("library");
    return true;
  }
  return false;
}

function bindNavigationEvents() {
  document.querySelector(".brand")?.addEventListener("click", async (event) => {
    event.preventDefault();
    if (studioIsDirty() && !(await askConfirm("You have unsaved Studio edits. Go home and discard them?"))) return;
    if (studioIsDirty()) clearStudioPhoto({ keepView: true });
    switchView("library");
  });
  ["dragover", "drop"].forEach((name) => window.addEventListener(name, (event) => {
    if (event.dataTransfer?.types?.includes("Files")) event.preventDefault();
  }));
  document.querySelectorAll(".tab-btn").forEach((button, index, buttons) => {
  button.addEventListener("click", () => switchView(button.dataset.view));
  button.addEventListener("keydown", (event) => {
    let next = null;
    if (event.key === "ArrowRight") next = buttons[(index + 1) % buttons.length];
    if (event.key === "ArrowLeft") next = buttons[(index - 1 + buttons.length) % buttons.length];
    if (event.key === "Home") next = buttons[0];
    if (event.key === "End") next = buttons[buttons.length - 1];
    if (next) {
      event.preventDefault();
      switchView(next.dataset.view, { focusTab: true });
    }
  });
});
document.querySelectorAll("[data-back-view]").forEach((button) => {
  button.addEventListener("click", () => switchView(button.dataset.backView));
});
window.addEventListener("popstate", async (event) => {
  if (!$("confirm-modal").hidden) { settleConfirm(false); try { history.pushState({ view: currentView, modal: openModalId }, "", "#" + currentView); } catch {} return; }
  if (openModalId && event.state?.modal !== openModalId) {
    const modalId = openModalId;
    if ((await requestCloseModal(modalId, { fromHistory: true })) === false) {
      // Guard declined (unsaved settings): restore the modal history entry
      // and do not switch views behind the still-open modal (Qwen V1).
      try { history.pushState({ view: currentView, modal: modalId }, "", "#" + currentView); } catch {}
      return;
    }
    if (openModalId === modalId) return; // guard handled closing itself
  }
  const view = event.state?.view || location.hash.slice(1) || "library";
  switchView(view, { push: false });
});
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (handleBackNavigation()) event.preventDefault();
    return;
  }
  if (!$("confirm-modal").hidden) {
    // Confirm sits above every modal: trap Tab inside it and keep the
    // 1-4 view shortcuts from switching views behind it (Qwen V2).
    if (event.key === "Tab") {
      event.preventDefault();
      const items = focusableElements($("confirm-modal"));
      if (!items.length) return;
      const idx = items.indexOf(document.activeElement);
      const next = event.shiftKey
        ? items[idx <= 0 ? items.length - 1 : idx - 1]
        : items[idx < 0 || idx === items.length - 1 ? 0 : idx + 1];
      next.focus({ preventScroll: true });
    } else if (["1", "2", "3", "4"].includes(event.key)) {
      event.preventDefault();
    }
    return;
  }
  if (openModalId && event.key === "Tab") {
    const items = focusableElements($(openModalId));
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
    return;
  }
  if (openModalId || document.querySelector(".arj-guide-backdrop")) return;
  if (event.target.matches("input, textarea, select, [contenteditable]") || event.metaKey || event.ctrlKey || event.altKey) return;
  const idx = ["1", "2", "3", "4"].indexOf(event.key);
  if (idx >= 0) switchView(VIEWS[idx]);
});
}

/* ================= EXIF parser (JPEG APP1) ================= */

const EXIF_TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

function parseExif(buffer) {
  try {
    const view = new DataView(buffer);
    if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null; // not a JPEG

    // find the Exif APP1 segment
    let offset = 2;
    let tiff = -1;
    while (offset < view.byteLength - 4) {
      const marker = view.getUint16(offset);
      if ((marker & 0xff00) !== 0xff00) break;
      const segSize = view.getUint16(offset + 2);
      if (marker === 0xffe1 && view.getUint32(offset + 4) === 0x45786966) {
        tiff = offset + 10;
        break;
      }
      offset += 2 + segSize;
    }
    if (tiff < 0 || tiff + 8 > view.byteLength) return null;

    const little = view.getUint16(tiff) === 0x4949;
    const u16 = (o) => view.getUint16(o, little);
    const u32 = (o) => view.getUint32(o, little);

    function readAscii(off, count) {
      let s = "";
      for (let i = 0; i < count - 1 && off + i < view.byteLength; i++) {
        const ch = view.getUint8(off + i);
        if (ch === 0) break;
        s += String.fromCharCode(ch);
      }
      return s.trim();
    }
    function readRationals(off, count) {
      const out = [];
      for (let i = 0; i < count; i++) {
        const num = u32(off + i * 8);
        const den = u32(off + i * 8 + 4);
        out.push(den === 0 ? 0 : num / den);
      }
      return out;
    }

    const tags = {};
    let subIfd = 0;
    let gpsIfd = 0;

    const ifd0 = tiff + u32(tiff + 4);
    const entries = u16(ifd0);
    for (let i = 0; i < entries; i++) {
      const e = ifd0 + 2 + i * 12;
      const tag = u16(e);
      const type = u16(e + 2);
      const count = u32(e + 4);
      const sz = (EXIF_TYPE_SIZE[type] || 1) * count;
      const val = sz > 4 ? tiff + u32(e + 8) : e + 8;
      if (val >= view.byteLength) continue;
      switch (tag) {
        case 0x010f: tags.make = readAscii(val, count); break;
        case 0x0110: tags.model = readAscii(val, count); break;
        case 0x0131: tags.software = readAscii(val, count); break;
        case 0x0132: tags.dateTime = readAscii(val, count); break;
        case 0x8769: subIfd = tiff + u32(e + 8); break;
        case 0x8825: gpsIfd = tiff + u32(e + 8); break;
      }
    }

    if (subIfd && subIfd + 2 < view.byteLength) {
      const n = u16(subIfd);
      for (let i = 0; i < n; i++) {
        const e = subIfd + 2 + i * 12;
        const tag = u16(e);
        const type = u16(e + 2);
        const count = u32(e + 4);
        const sz = (EXIF_TYPE_SIZE[type] || 1) * count;
        const val = sz > 4 ? tiff + u32(e + 8) : e + 8;
        if (val >= view.byteLength) continue;
        switch (tag) {
          case 0x829a: tags.exposure = readRationals(val, count)[0]; break;
          case 0x829d: tags.fnumber = readRationals(val, count)[0]; break;
          case 0x8827: tags.iso = u16(val); break;
          case 0x920a: tags.focal = readRationals(val, count)[0]; break;
        }
      }
    }

    if (gpsIfd && gpsIfd + 2 < view.byteLength) {
      const n = u16(gpsIfd);
      let latRef = "", lonRef = "", lat = null, lon = null, alt = null;
      for (let i = 0; i < n; i++) {
        const e = gpsIfd + 2 + i * 12;
        const tag = u16(e);
        const type = u16(e + 2);
        const count = u32(e + 4);
        const sz = (EXIF_TYPE_SIZE[type] || 1) * count;
        const val = sz > 4 ? tiff + u32(e + 8) : e + 8;
        switch (tag) {
          case 0x0001: latRef = readAscii(val, count); break;
          case 0x0002: {
            const r = readRationals(val, 3);
            lat = r[0] + r[1] / 60 + r[2] / 3600;
            break;
          }
          case 0x0003: lonRef = readAscii(val, count); break;
          case 0x0004: {
            const r = readRationals(val, 3);
            lon = r[0] + r[1] / 60 + r[2] / 3600;
            break;
          }
          case 0x0006: alt = readRationals(val, 1)[0]; break;
        }
      }
      if (lat !== null && lon !== null) {
        if (latRef === "S") lat = -lat;
        if (lonRef === "W") lon = -lon;
        tags.gps = { lat, lon, alt };
      }
    }

    return tags;
  } catch {
    return null;
  }
}

function exifSummary(tags) {
  const rows = [];
  if (tags.make || tags.model)
    rows.push({ label: "📱 Device", value: [tags.make, tags.model].filter(Boolean).join(" ") });
  if (tags.dateTime) rows.push({ label: "🕐 Taken", value: tags.dateTime });
  if (tags.software) rows.push({ label: "💾 Software", value: tags.software });
  if (tags.iso || tags.fnumber || tags.exposure || tags.focal) {
    const bits = [];
    if (tags.fnumber) bits.push("f/" + tags.fnumber.toFixed(1));
    if (tags.exposure) bits.push(tags.exposure >= 1 ? `${Number(tags.exposure.toFixed(2))}s` : "1/" + Math.max(1, Math.round(1 / tags.exposure)) + "s");
    if (tags.iso) bits.push("ISO " + tags.iso);
    if (tags.focal) bits.push(Math.round(tags.focal) + "mm");
    rows.push({ label: "📷 Shot", value: bits.join(" · ") });
  }
  if (tags.gps) {
    const g = tags.gps;
    rows.push({
      label: "📍 GPS location ⚠",
      value: `${Math.abs(g.lat).toFixed(5)}°${g.lat >= 0 ? "N" : "S"}, ${Math.abs(g.lon).toFixed(5)}°${g.lon >= 0 ? "E" : "W"}` +
        (g.alt != null ? ` · ${Math.round(g.alt)}m alt` : ""),
      danger: true,
    });
  }
  return rows;
}

/* ================= studio: state, presets, render ================= */

const PRESETS = [
  { id: "original", name: "Original", filter: "" },
  { id: "vivid", name: "Vivid", filter: "saturate(1.5) contrast(1.15)" },
  { id: "noir", name: "Noir", filter: "grayscale(1) contrast(1.38) brightness(0.95)" },
  { id: "fade", name: "Fade", filter: "saturate(0.72) contrast(0.88) brightness(1.06)", fx: { fade: 22 } },
  { id: "cinema", name: "Cinema", filter: "contrast(1.22) saturate(1.12) hue-rotate(-8deg)", fx: { cool: 18 } },
  { id: "warmglow", name: "Warm Glow", filter: "saturate(1.2) brightness(1.06) sepia(0.16)" },
  { id: "cool", name: "Arctic", filter: "saturate(0.95) brightness(1.02)", fx: { cool: 26 } },
  { id: "sepiafilm", name: "Sepia Film", filter: "sepia(0.62) contrast(1.05) saturate(0.9)" },
  { id: "sunset", name: "Sunset", filter: "saturate(1.32) sepia(0.28) contrast(1.05)", fx: { warm: 14 } },
  { id: "retro70", name: "Retro 70s", filter: "sepia(0.38) saturate(1.22) contrast(0.92) brightness(1.04)", fx: { fade: 16 } },
  { id: "highkey", name: "High Key", filter: "brightness(1.16) contrast(0.9) saturate(0.86)" },
  { id: "moody", name: "Moody", filter: "brightness(0.84) contrast(1.3) saturate(0.78)", fx: { vign: 24 } },
  { id: "neon", name: "Neon Night", filter: "saturate(1.8) contrast(1.28) hue-rotate(-14deg)" },
  { id: "softportrait", name: "Soft Portrait", filter: "saturate(0.92) brightness(1.05) contrast(0.95)" },
  { id: "dramatic", name: "Dramatic", filter: "contrast(1.45) saturate(1.18) brightness(0.96)", fx: { vign: 20 } },
  { id: "dream", name: "Dream", filter: "brightness(1.08) saturate(1.1) contrast(0.94)", fx: { fade: 26, warm: 10 } },
];

const ADJUST_DEFS = [
  { id: "brightness", label: "Brightness", min: -100, max: 100, def: 0 },
  { id: "contrast", label: "Contrast", min: -100, max: 100, def: 0 },
  { id: "saturation", label: "Saturation", min: -100, max: 100, def: 0 },
  { id: "warmth", label: "Warmth", min: -100, max: 100, def: 0 },
  { id: "fade", label: "Fade", min: 0, max: 100, def: 0 },
  { id: "vignette", label: "Vignette", min: 0, max: 100, def: 0 },
  { id: "grain", label: "Film grain", min: 0, max: 100, def: 0 },
];

const studio = {
  bitmap: null, // ImageBitmap or HTMLImageElement
  name: "photo",
  sizeBytes: 0,
  isJpeg: false,
  preset: "original",
  adj: {},
  rotate: 0,
  flipH: false,
  flipV: false,
  crop: "free",
  cropX: 50,
  cropY: 50,
  straighten: 0,
  caption: "",
  captionPosition: "bottom",
  captionSize: 42,
  redactions: [],
  redacting: false,
  comparing: false,
  fromVault: false,
  vaultId: null,
  libraryId: null,
  savedSnapshot: "",
  history: [],
  future: [],
};
ADJUST_DEFS.forEach((d) => (studio.adj[d.id] = d.def));

let grainTile = null;
function getGrainTile() {
  if (grainTile) return grainTile;
  const t = document.createElement("canvas");
  t.width = 160;
  t.height = 160;
  const g = t.getContext("2d");
  const img = g.createImageData(160, 160);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 90 + Math.random() * 130;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  grainTile = t;
  return t;
}

function straightenCoverScale(straightenDeg, w, h, cw, ch) {
  const t = Math.abs((straightenDeg || 0) * Math.PI / 180);
  if (!t) return 1;
  const c = Math.cos(t), sn = Math.sin(t);
  return Math.max(1, (cw * c + ch * sn) / w, (cw * sn + ch * c) / h);
}
function transformedDimensions(imgW, imgH, maxDim, options = {}) {
  let effectiveMax = Math.max(imgW, imgH);
  const swap0 = studio.rotate === 90 || studio.rotate === 270;
  const fw = swap0 ? imgH : imgW, fh = swap0 ? imgW : imgH;
  if (studio.crop !== "free") {
    const [ar, br] = studio.crop.split(":").map(Number);
    const target = ar / br;
    effectiveMax = Math.max(fw / fh > target ? fh * target : fw, fw / fh > target ? fh : fw / target);
  }
  const scale = options.allowUpscale ? maxDim / effectiveMax : Math.min(1, maxDim / effectiveMax);
  const w = Math.max(1, Math.round(imgW * scale));
  const h = Math.max(1, Math.round(imgH * scale));
  const cw = swap0 ? h : w, ch = swap0 ? w : h;
  let cropW = cw, cropH = ch, sx = 0, sy = 0;
  if (studio.crop !== "free") {
    const [ar, br] = studio.crop.split(":").map(Number);
    const target = ar / br;
    if (cw / ch > target) cropW = Math.round(ch * target); else cropH = Math.round(cw / target);
    sx = Math.round((cw - cropW) * Math.min(100, Math.max(0, studio.cropX ?? 50)) / 100);
    sy = Math.round((ch - cropH) * Math.min(100, Math.max(0, studio.cropY ?? 50)) / 100);
  }
  return { scale, w, h, cw, ch, cropW, cropH, sx, sy, capped: scale < 1 };
}
function transformedCanvas(maxDim, source, options = {}) {
  const img = source || studio.bitmap;
  const d = transformedDimensions(img.width, img.height, maxDim, options);
  // Draw directly into the final cropped canvas: a panorama cropped 1:1
  // never allocates the full uncropped raster (OOM/blank on phones), and
  // preview upscaling stays bounded by the stage size.
  const c = document.createElement("canvas");
  c.width = d.cropW;
  c.height = d.cropH;
  const g = c.getContext("2d");
  g.translate(-d.sx, -d.sy);
  g.translate(d.cw / 2, d.ch / 2);
  g.rotate(((studio.rotate + (studio.straighten || 0)) * Math.PI) / 180);
  g.scale(studio.flipH ? -1 : 1, studio.flipV ? -1 : 1);
  const cover = straightenCoverScale(studio.straighten || 0, d.w, d.h, d.cw, d.ch);
  g.drawImage(img, -d.w * cover / 2, -d.h * cover / 2, d.w * cover, d.h * cover);
  return c;
}
function buildFilterString(forPreview) {
  const p = PRESETS.find((x) => x.id === studio.preset) || PRESETS[0];
  const a = studio.adj;
  const parts = [];
  if (!forPreview && p.filter) parts.push(p.filter);
  if (a.brightness) parts.push(`brightness(${(1 + a.brightness / 100).toFixed(3)})`);
  if (a.contrast) parts.push(`contrast(${(1 + a.contrast / 100).toFixed(3)})`);
  if (a.saturation) parts.push(`saturate(${Math.max(0, 1 + a.saturation / 100).toFixed(3)})`);
  return parts.join(" ");
}

function applyOverlays(g, w, h, fx) {
  const a = studio.adj;
  const warm = (a.warmth || 0) + (fx.warm || 0);
  const coolFx = fx.cool || 0;

  if (warm > 0) {
    g.save();
    g.globalCompositeOperation = "soft-light";
    g.fillStyle = `rgba(255, 140, 50, ${Math.min(0.7, warm / 200)})`;
    g.fillRect(0, 0, w, h);
    g.restore();
  }
  const coolTotal = (a.warmth || 0) < 0 ? -a.warmth : 0;
  if (coolTotal > 0 || coolFx > 0) {
    g.save();
    g.globalCompositeOperation = "soft-light";
    g.fillStyle = `rgba(60, 124, 255, ${Math.min(0.7, (coolTotal + coolFx) / 200)})`;
    g.fillRect(0, 0, w, h);
    g.restore();
  }

  const fade = (a.fade || 0) + (fx.fade || 0);
  if (fade > 0) {
    g.save();
    g.globalCompositeOperation = "lighten";
    g.fillStyle = `rgba(30, 32, 38, ${Math.min(0.85, fade / 130)})`;
    g.fillRect(0, 0, w, h);
    g.restore();
  }

  const vign = (a.vignette || 0) + (fx.vign || 0);
  if (vign > 0) {
    const r = Math.sqrt(w * w + h * h) / 2;
    const grad = g.createRadialGradient(w / 2, h / 2, r * 0.42, w / 2, h / 2, r);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, vign / 120)})`);
    g.save();
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.restore();
  }

  const grain = a.grain || 0;
  if (grain > 0) {
    g.save();
    g.globalCompositeOperation = "overlay";
    g.globalAlpha = Math.min(0.6, grain / 160);
    const pattern = g.createPattern(getGrainTile(), "repeat");
    g.fillStyle = pattern;
    g.fillRect(0, 0, w, h);
    g.restore();
  }
}

function renderTo(canvas, work, withFx, options = {}) {
  // Resizing a canvas reallocates its backing store and forces a full
  // repaint; only do it when the dimensions actually change.
  if (canvas.width !== work.width || canvas.height !== work.height) {
    canvas.width = work.width;
    canvas.height = work.height;
  }
  const g = canvas.getContext("2d", { alpha: !options.background });
  g.clearRect(0, 0, canvas.width, canvas.height);
  if (options.background) {
    g.fillStyle = options.background;
    g.fillRect(0, 0, canvas.width, canvas.height);
  }
  if (studio.comparing && !options.ignoreCompare) {
    g.drawImage(work, 0, 0);
    drawStudioFinish(g, work.width, work.height); // redactions must survive Compare (privacy)
    return;
  }
  g.save();
  const filter = buildFilterString(false);
  if (filter) g.filter = filter;
  g.drawImage(work, 0, 0);
  g.restore();
  if (withFx) applyOverlays(g, work.width, work.height, withFx);
  drawStudioFinish(g, work.width, work.height);
}

/* Blur boxes are stored in SOURCE-image coordinates, never display
   coordinates: rotate/flip/crop/straighten after drawing a mask must move
   the mask with the photo, not leave it over a different region where the
   private detail would export unblurred (Qwen M2). Mapping goes through
   the same transform transformedCanvas applies (rotate+straighten, flip,
   then crop window), in both directions, using corner bounding boxes so
   a rotated mask only ever grows, never shrinks off the detail. */
function redactionTransformState() {
  return { rotate: studio.rotate || 0, straighten: studio.straighten || 0,
    flipH: Boolean(studio.flipH), flipV: Boolean(studio.flipV),
    crop: studio.crop || "free", cropX: studio.cropX ?? 50, cropY: studio.cropY ?? 50 };
}
function redactionPointToDisplay(point, state, aspect) {
  const swap = state.rotate === 90 || state.rotate === 270;
  const cw = swap ? 1 : aspect, ch = swap ? aspect : 1;
  const theta = ((state.rotate + state.straighten) * Math.PI) / 180;
  const px = (point.x - 0.5) * aspect * (state.flipH ? -1 : 1);
  const py = (point.y - 0.5) * (state.flipV ? -1 : 1);
  const cover = straightenCoverScale(state.straighten, aspect, 1, cw, ch);
  const rx = (px * Math.cos(theta) - py * Math.sin(theta)) * cover;
  const ry = (px * Math.sin(theta) + py * Math.cos(theta)) * cover;
  let x = 0.5 + rx / cw, y = 0.5 + ry / ch;
  if (state.crop !== "free") {
    const [ar, br] = String(state.crop).split(":").map(Number);
    const target = ar / br;
    let cropW = cw, cropH = ch;
    if (cw / ch > target) cropW = ch * target; else cropH = cw / target;
    const sx = (cw - cropW) * Math.min(100, Math.max(0, state.cropX)) / 100;
    const sy = (ch - cropH) * Math.min(100, Math.max(0, state.cropY)) / 100;
    x = (x * cw - sx) / cropW;
    y = (y * ch - sy) / cropH;
  }
  return { x, y };
}
function redactionPointToSource(point, state, aspect) {
  const swap = state.rotate === 90 || state.rotate === 270;
  const cw = swap ? 1 : aspect, ch = swap ? aspect : 1;
  let x = point.x, y = point.y;
  if (state.crop !== "free") {
    const [ar, br] = String(state.crop).split(":").map(Number);
    const target = ar / br;
    let cropW = cw, cropH = ch;
    if (cw / ch > target) cropW = ch * target; else cropH = cw / target;
    const sx = (cw - cropW) * Math.min(100, Math.max(0, state.cropX)) / 100;
    const sy = (ch - cropH) * Math.min(100, Math.max(0, state.cropY)) / 100;
    x = (x * cropW + sx) / cw;
    y = (y * cropH + sy) / ch;
  }
  const cover = straightenCoverScale(state.straighten, aspect, 1, cw, ch);
  const rx = (x - 0.5) * cw / cover, ry = (y - 0.5) * ch / cover;
  const theta = ((state.rotate + state.straighten) * Math.PI) / 180;
  const px = rx * Math.cos(theta) + ry * Math.sin(theta);
  const py = -rx * Math.sin(theta) + ry * Math.cos(theta);
  return {
    x: 0.5 + (px * (state.flipH ? -1 : 1)) / aspect,
    y: 0.5 + py * (state.flipV ? -1 : 1),
  };
}
function redactionMapBox(box, state, aspect, toDisplay) {
  if (!box || !(aspect > 0) || !Number.isFinite(aspect)) return box;
  const corners = [
    { x: box.x, y: box.y }, { x: box.x + box.w, y: box.y },
    { x: box.x, y: box.y + box.h }, { x: box.x + box.w, y: box.y + box.h },
  ].map((pt) => (toDisplay ? redactionPointToDisplay(pt, state, aspect)
                             : redactionPointToSource(pt, state, aspect)));
  const xs = corners.map((c) => c.x), ys = corners.map((c) => c.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const y0 = Math.min(...ys), y1 = Math.max(...ys);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
const redactionDisplayBox = (box, state, aspect) => redactionMapBox(box, state, aspect, true);
const redactionSourceBox = (box, state, aspect) => redactionMapBox(box, state, aspect, false);
function redactionPlan(w, h, box) {
  const x = Math.max(0, Math.floor(box.x * w));
  const y = Math.max(0, Math.floor(box.y * h));
  const bw = Math.min(w - x, Math.max(1, Math.ceil(box.w * w)));
  const bh = Math.min(h - y, Math.max(1, Math.ceil(box.h * h)));
  // Pixel block is large enough that faces, plates, and text are destroyed,
  // not merely softened, even on browsers without CanvasRenderingContext2D.filter.
  const block = Math.max(10, Math.round(Math.min(w, h) / 26));
  return { x, y, bw, bh, block, smallW: Math.max(1, Math.round(bw / block)), smallH: Math.max(1, Math.round(bh / block)) };
}
function canvasFilterSupported(g) {
  if (!("filter" in g)) return false;
  const previous = g.filter;
  try {
    g.filter = "blur(2px)";
    const supported = g.filter === "blur(2px)";
    g.filter = previous || "none";
    return supported;
  } catch { return false; }
}
function drawStudioFinish(g, w, h) {
  const aspect = studio.bitmap ? studio.bitmap.width / studio.bitmap.height : 0;
  for (const sourceBox of studio.redactions || []) {
    const box = aspect ? redactionDisplayBox(sourceBox, redactionTransformState(), aspect) : sourceBox;
    if (box.x + box.w <= 0 || box.y + box.h <= 0 || box.x >= 1 || box.y >= 1) continue; // cropped out entirely
    const { x, y, bw, bh, smallW, smallH } = redactionPlan(w, h, box);
    if (bw < 2 || bh < 2) continue;
    // Snapshot the region first: drawing a canvas onto itself is a no-op
    // or undefined in some engines, which would leave private detail visible.
    const region = document.createElement("canvas");
    region.width = bw; region.height = bh;
    region.getContext("2d").drawImage(g.canvas, x, y, bw, bh, 0, 0, bw, bh);
    // Pixelate (destroys detail everywhere), then blur on top where supported.
    const small = document.createElement("canvas");
    small.width = smallW; small.height = smallH;
    const sg = small.getContext("2d");
    sg.imageSmoothingEnabled = true;
    sg.drawImage(region, 0, 0, smallW, smallH);
    g.save();
    g.beginPath(); g.rect(x, y, bw, bh); g.clip();
    g.imageSmoothingEnabled = false;
    if (canvasFilterSupported(g)) g.filter = `blur(${Math.max(6, Math.round(Math.min(w, h) / 60))}px)`;
    g.drawImage(small, x, y, bw, bh);
    g.restore();
    g.save(); g.fillStyle = "rgba(11,11,15,0.28)"; g.fillRect(x, y, bw, bh); g.restore();
  }
  const caption = String(studio.caption || "").trim();
  if (caption) {
    const size = Math.max(14, Math.min(160, (studio.captionSize || 42) * Math.max(w, h) / 1200));
    g.save();
    g.font = `800 ${size}px system-ui, sans-serif`;
    g.textAlign = "center"; g.textBaseline = "middle";
    const y = studio.captionPosition === "top" ? size : studio.captionPosition === "center" ? h / 2 : h - size;
    const width = Math.min(w - 24, g.measureText(caption).width + size);
    g.fillStyle = "rgba(11,11,15,0.62)";
    g.beginPath(); g.roundRect?.((w - width) / 2, y - size * 0.72, width, size * 1.44, size * 0.35); g.fill();
    g.fillStyle = "#FFF8F0"; g.shadowColor = "rgba(0,0,0,.7)"; g.shadowBlur = 6;
    g.fillText(caption, w / 2, y, w - 40);
    g.restore();
  }
}
function studioSnapshot() {
  return JSON.stringify({ preset: studio.preset, adj: studio.adj, rotate: studio.rotate, flipH: studio.flipH, flipV: studio.flipV, crop: studio.crop, cropX: studio.cropX, cropY: studio.cropY, straighten: studio.straighten, caption: studio.caption, captionPosition: studio.captionPosition, captionSize: studio.captionSize, redactions: studio.redactions });
}
function studioIsDirty() {
  return Boolean(studio.bitmap) && studioSnapshot() !== studio.savedSnapshot;
}
function markStudioSaved(snapshot, bitmap) {
  if (bitmap && studio.bitmap !== bitmap) return; // photo replaced during export: do not corrupt new dirty state
  studio.savedSnapshot = snapshot || studioSnapshot();
}
function applyStudioSnapshot(text) {
  const value = JSON.parse(text);
  Object.assign(studio, value); studio.adj = { ...studio.adj, ...(value.adj || {}) };
  syncStudioControls(); invalidatePreviewCache(); scheduleStudioRender(); scheduleThumbRefresh(); updateHistoryButtons();
}
function pushStudioHistory() {
  if (!studio.bitmap) return;
  const snap = studioSnapshot();
  if (studio.history.at(-1) !== snap) { studio.history.push(snap); studio.future = []; }
  if (studio.history.length > 60) studio.history.shift();
  updateHistoryButtons();
}
function updateHistoryButtons() {
  const undo = $("undo-btn"), redo = $("redo-btn");
  if (undo) undo.disabled = studio.history.length < 2;
  if (redo) redo.disabled = !studio.future.length;
}
function syncStudioControls() {
  $("crop-select").value = studio.crop;
  $("straighten").value = studio.straighten; $("straighten-val").textContent = `${studio.straighten}°`;
  $("crop-x").value = studio.cropX; $("crop-x-val").textContent = studio.cropX;
  $("crop-y").value = studio.cropY; $("crop-y-val").textContent = studio.cropY;
  $("caption-text").value = studio.caption; $("caption-position").value = studio.captionPosition; $("caption-size").value = studio.captionSize;
  document.querySelectorAll(".preset-card").forEach((card) => { const active = card.dataset.preset === studio.preset; card.classList.toggle("active", active); card.setAttribute("aria-pressed", String(active)); });
  ADJUST_DEFS.forEach((def) => { const input = $("adj-" + def.id); if (input) input.value = studio.adj[def.id]; const val = $("adjv-" + def.id); if (val) val.textContent = studio.adj[def.id]; });
}

let previewWorkCache = null;
let previewCacheKey = "";
let studioFrame = 0;
let thumbFrame = 0;
let thumbIsIdle = false;
let thumbTimer = null;

function cancelStudioWork() {
  if (studioFrame) cancelAnimationFrame(studioFrame);
  studioFrame = 0;
  clearTimeout(thumbTimer);
  thumbTimer = null;
  if (thumbFrame) {
    if (thumbIsIdle && "cancelIdleCallback" in window) cancelIdleCallback(thumbFrame);
    else cancelAnimationFrame(thumbFrame);
  }
  thumbFrame = 0;
}

function invalidatePreviewCache() {
  // Only the transform is invalidated; the downscaled preview source is
  // keyed by bitmap identity below and survives slider drags.
  previewWorkCache = null;
  previewCacheKey = "";
}

function previewMaxDimension() {
  // Render the preview at display resolution, not a fixed 1500px: on a
  // phone the canvas is ~350 CSS px wide, so 1500px meant filtering and
  // compositing roughly 5x more pixels than can be seen, every slider frame.
  const stage = $("canvas-stage");
  const cssWidth = stage?.clientWidth || 0;
  if (!cssWidth) return 1024;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  return Math.round(Math.min(1280, Math.max(640, cssWidth * dpr)) / 64) * 64;
}

let previewSource = null;
let previewSourceKey = "";
let previewSourceBitmap = null;
function getPreviewSource(maxDim) {
  // Downscale the full-resolution bitmap once per photo/size. Straighten
  // and crop sliders invalidate the transform cache every frame; without
  // this they re-scaled a multi-megapixel bitmap on each of those frames.
  const key = `${maxDim}|${studio.bitmap.width}x${studio.bitmap.height}`;
  if (!previewSource || previewSourceKey !== key || previewSourceBitmap !== studio.bitmap) {
    const scale = Math.min(1, maxDim / Math.max(studio.bitmap.width, studio.bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(studio.bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(studio.bitmap.height * scale));
    canvas.getContext("2d").drawImage(studio.bitmap, 0, 0, canvas.width, canvas.height);
    previewSource = canvas;
    previewSourceKey = key;
    previewSourceBitmap = studio.bitmap;
  }
  return previewSource;
}

function getPreviewWork() {
  const maxDim = previewMaxDimension();
  const key = [maxDim, studio.rotate, studio.straighten, studio.flipH, studio.flipV, studio.crop, studio.cropX, studio.cropY].join("|");
  if (!previewWorkCache || previewCacheKey !== key) {
    previewWorkCache = transformedCanvas(maxDim, getPreviewSource(maxDim), { allowUpscale: true });
    previewCacheKey = key;
  }
  return previewWorkCache;
}

function defaultExportQuality() { const q = Number(safeStorageGet("ag-quality") || $("export-quality")?.value || 92); return Math.min(100, Math.max(50, q || 92)) / 100; }
function selectedExportMax() { return Math.min(MAX_EXPORT_DIMENSION, Number($("export-size")?.value) || MAX_EXPORT_DIMENSION); }
function renderStudio() {
  if (!studio.bitmap) return;
  const work = getPreviewWork();
  const preset = PRESETS.find((x) => x.id === studio.preset) || PRESETS[0];
  renderTo($("edit-canvas"), work, preset.fx || {});
  const exportDims = transformedDimensions(studio.bitmap.width, studio.bitmap.height, selectedExportMax());
  $("img-dims").textContent = exportDims.capped
    ? `${studio.bitmap.width} × ${studio.bitmap.height} px · export capped at ${exportDims.cropW} × ${exportDims.cropH} px`
    : `${studio.bitmap.width} × ${studio.bitmap.height} px · export ${exportDims.cropW} × ${exportDims.cropH} px`;
}

function scheduleStudioRender() {
  if (studioFrame) return;
  studioFrame = requestAnimationFrame(() => {
    studioFrame = 0;
    renderStudio();
  });
}

function scheduleThumbRefresh() {
  clearTimeout(thumbTimer);
  thumbTimer = setTimeout(() => {
    if (thumbFrame) return;
    const run = () => {
      thumbFrame = 0;
      renderPresetThumbs();
    };
    if ("requestIdleCallback" in window) { thumbIsIdle = true; thumbFrame = requestIdleCallback(run, { timeout: 500 }); }
    else { thumbIsIdle = false; thumbFrame = requestAnimationFrame(run); }
  }, 220);
}

function renderPresetThumbs() {
  if (!studio.bitmap || $("studio-workbench").hidden) return;
  const work = transformedCanvas(160);
  document.querySelectorAll(".preset-card").forEach((card) => {
    const preset = PRESETS.find((x) => x.id === card.dataset.preset);
    if (!preset) return;
    const thumb = document.createElement("canvas");
    const g = thumb.getContext("2d");
    thumb.width = work.width;
    thumb.height = work.height;
    g.save();
    const parts = [];
    if (preset.filter) parts.push(preset.filter);
    const a = studio.adj;
    if (a.brightness) parts.push(`brightness(${1 + a.brightness / 100})`);
    if (a.contrast) parts.push(`contrast(${1 + a.contrast / 100})`);
    if (a.saturation) parts.push(`saturate(${Math.max(0, 1 + a.saturation / 100)})`);
    if (parts.length) g.filter = parts.join(" ");
    g.drawImage(work, 0, 0);
    g.restore();
    applyOverlays(g, work.width, work.height, preset.fx || {});
    if ((studio.redactions || []).length || String(studio.caption || "").trim()) drawStudioFinish(g, work.width, work.height); // caption + never show unredacted private areas
    const target = card.querySelector("canvas.preset-thumb");
    if (target) {
      if (target.width !== thumb.width || target.height !== thumb.height) {
        target.width = thumb.width;
        target.height = thumb.height;
      }
      target.getContext("2d").drawImage(thumb, 0, 0);
    }
  });
}

function buildStudioUI() {
  const grid = $("preset-grid");
  grid.replaceChildren();
  PRESETS.forEach((preset) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "preset-card" + (preset.id === studio.preset ? " active" : "");
    card.dataset.preset = preset.id;
    card.setAttribute("aria-pressed", preset.id === studio.preset ? "true" : "false");
    card.setAttribute("aria-label", `Apply ${preset.name} preset`);
    const img = document.createElement("canvas");
    img.className = "preset-thumb";
    img.width = 160;
    img.height = 160;
    img.setAttribute("aria-hidden", "true");
    const name = document.createElement("span");
    name.className = "preset-name";
    name.textContent = preset.name;
    card.append(img, name);
    card.addEventListener("click", () => {
      studio.preset = preset.id; pushStudioHistory();
      document.querySelectorAll(".preset-card").forEach((item) => {
        const active = item.dataset.preset === preset.id;
        item.classList.toggle("active", active);
        item.setAttribute("aria-pressed", active ? "true" : "false");
      });
      scheduleStudioRender();
      toast(`Preset: ${preset.name}`, "success");
    });
    grid.appendChild(card);
  });

  const wrap = $("adjust-sliders");
  wrap.replaceChildren();
  ADJUST_DEFS.forEach((def) => {
    const row = document.createElement("div");
    row.className = "slider-row";
    const label = document.createElement("label");
    label.htmlFor = "adj-" + def.id;
    label.textContent = def.label;
    const input = document.createElement("input");
    input.type = "range";
    input.id = "adj-" + def.id;
    input.min = String(def.min);
    input.max = String(def.max);
    input.value = String(studio.adj[def.id]);
    const value = document.createElement("span");
    value.className = "slider-val";
    value.id = "adjv-" + def.id;
    value.textContent = String(studio.adj[def.id]);
    input.addEventListener("change", pushStudioHistory);
    input.addEventListener("input", () => {
      studio.adj[def.id] = Number(input.value);
      value.textContent = input.value;
      scheduleStudioRender();
      scheduleThumbRefresh();
    });
    row.append(label, input, value);
    wrap.appendChild(row);
  });
}

function clearStudioPhoto(options = {}) {
  cancelStudioWork();
  studio.bitmap?.close?.();
  studio.bitmap = null;
  studio.comparing = false;
  studio.fromVault = false;
  studio.vaultId = null;
  studio.libraryId = null;
  studio.name = "photo";
  studio.caption = "";
  studio.redactions = [];
  studio.history = [];
  studio.future = [];
  studio.savedSnapshot = "";
  invalidatePreviewCache();
  previewSource = null;
  previewSourceBitmap = null;
  const canvas = $("edit-canvas");
  if (canvas) { canvas.width = 1; canvas.height = 1; }
  document.querySelectorAll("canvas.preset-thumb").forEach((thumb) => { thumb.width = 1; thumb.height = 1; });
  $("caption-text").value = "";
  $("export-name").value = "";
  $("studio-workbench").hidden = true;
  $("studio-empty").hidden = false;
  $("img-dims").textContent = "";
  $("exif-note").textContent = "";
  if (!options.keepView) {
    switchView("studio");
    $("open-photo-btn")?.focus({ preventScroll: true });
  }
}
async function closeStudioPhoto() {
  if (studioIsDirty()
    && !(await askConfirm("You have unsaved Studio edits. Go back and discard them?"))) return;
  clearStudioPhoto();
}

async function loadStudioFile(file, options = {}) {
  if (!file || !file.type.startsWith("image/")) {
    toast("Please pick an image file", "error");
    return;
  }
  if (studio.bitmap && studioIsDirty() && !options.force
    && !(await askConfirm("You have unsaved Studio edits. Replace this photo and discard them?"))) return;
  const openButton = $("studio-workbench").hidden ? $("open-photo-btn") : $("replace-photo-btn");
  setBusy(openButton, true, "Opening…");
  try {
    const bitmap = await decodeImageBlob(file);
    if (options.fromVault && (options.lockEpoch !== (vault.lockEpoch || 0) || !vault.unlocked)) { bitmap.close?.(); toast("Vault locked, so the photo was not opened in Studio.", "error"); return; }
    studio.bitmap?.close?.();
    studio.bitmap = bitmap;
    studio.fromVault = options.fromVault === true;
    studio.vaultId = options.vaultId || null;
    studio.libraryId = options.libraryId || null;
    studio.name = sanitizeFilename(file.name.replace(/\.[^.]+$/, ""), "photo");
    studio.sizeBytes = file.size;
    studio.isJpeg = file.type === "image/jpeg";
    studio.preset = "original";
    studio.rotate = 0;
    studio.flipH = false;
    studio.flipV = false;
    studio.crop = "free"; studio.cropX = 50; studio.cropY = 50; studio.straighten = 0;
    studio.caption = ""; studio.captionPosition = "bottom"; studio.captionSize = 42; studio.redactions = []; studio.redacting = false; $("edit-canvas")?.classList.remove("redacting"); $("redact-btn")?.setAttribute("aria-pressed", "false");
    studio.history = []; studio.future = [];
    studio.comparing = false;
    invalidatePreviewCache();
    $("crop-select").value = "free";
    document.querySelectorAll(".preset-card").forEach((card) => {
      const active = card.dataset.preset === "original";
      card.classList.toggle("active", active);
      card.setAttribute("aria-pressed", active ? "true" : "false");
    });
    document.querySelectorAll("#flip-seg .seg-btn").forEach((button) => button.setAttribute("aria-pressed", "false"));
    ADJUST_DEFS.forEach((def) => {
      studio.adj[def.id] = def.def;
      const input = $("adj-" + def.id);
      if (input) input.value = def.def;
      const val = $("adjv-" + def.id);
      if (val) val.textContent = def.def;
    });

    $("studio-empty").hidden = true;
    $("studio-workbench").hidden = false;
    $("export-name").value = studio.name + "-arjogallery";

    // EXIF APP1 lives near the start of a JPEG; avoid loading a huge file twice.
    const tags = studio.isJpeg
      ? parseExif(await file.slice(0, 4 * 1024 * 1024).arrayBuffer())
      : null;
    const mp = ((bitmap.width * bitmap.height) / 1e6).toFixed(1);
    if (tags?.gps) {
      $("exif-note").textContent = `⚠ Loaded ${mp} MP — this file carries GPS location. Every export re-encodes the pixels and strips it.`;
    } else if (tags && (tags.make || tags.model || tags.dateTime)) {
      $("exif-note").textContent = `Loaded ${mp} MP — device metadata detected; exports are re-encoded without it.`;
    } else if (studio.isJpeg) {
      $("exif-note").textContent = `Loaded ${mp} MP — no readable JPEG EXIF found; exports are still re-encoded clean.`;
    } else {
      $("exif-note").textContent = `Loaded ${mp} MP — the inspector reads JPEG EXIF only, and exports are re-encoded clean.`;
    }

    syncStudioControls(); pushStudioHistory(); markStudioSaved();
    renderStudio();
    scheduleThumbRefresh();
    toast("Photo loaded — make it bold!", "success");
  } catch (error) {
    console.error(error);
    toast("Could not read that image. Try JPEG, PNG, or WebP.", "error");
  } finally {
    setBusy(openButton, false);
  }
}

/* ---- studio events ---- */

function bindStudioEvents() {
  window.addEventListener("resize", () => {
    if (studio.bitmap && !$("studio-workbench").hidden) scheduleStudioRender();
  }, { passive: true });
  $("open-photo-btn").addEventListener("click", () => $("studio-file").click());
  $("replace-photo-btn").addEventListener("click", () => $("studio-file-2").click());
  $("studio-back-btn").addEventListener("click", closeStudioPhoto);
  $("studio-close-btn").addEventListener("click", closeStudioPhoto);
  $("studio-file").addEventListener("change", (event) => {
    loadStudioFile(event.target.files[0]);
    event.target.value = "";
  });
  $("studio-file-2").addEventListener("change", (event) => {
    loadStudioFile(event.target.files[0]);
    event.target.value = "";
  });

  $("reset-adjust-btn").addEventListener("click", () => { pushStudioHistory();
    ADJUST_DEFS.forEach((def) => {
      studio.adj[def.id] = def.def;
      $("adj-" + def.id).value = def.def;
      $("adjv-" + def.id).textContent = def.def;
    });
    pushStudioHistory();
    scheduleStudioRender();
    scheduleThumbRefresh();
    toast("Adjustments reset", "success");
  });

  const compare = $("compare-btn");
  const startCompare = (event) => {
    event.preventDefault();
    studio.comparing = true;
    compare.setAttribute("aria-pressed", "true");
    scheduleStudioRender();
  };
  const stopCompare = () => {
    if (!studio.comparing) return;
    studio.comparing = false;
    compare.setAttribute("aria-pressed", "false");
    scheduleStudioRender();
  };
  compare.setAttribute("aria-pressed", "false");
  compare.addEventListener("pointerdown", startCompare);
  compare.addEventListener("keydown", (event) => {
    if (event.key === " " || event.key === "Enter") startCompare(event);
  });
  compare.addEventListener("keyup", stopCompare);
  window.addEventListener("pointerup", stopCompare);
  window.addEventListener("pointercancel", stopCompare);

  document.querySelectorAll("#rotate-seg .seg-btn").forEach((button) => {
    button.addEventListener("click", () => {
      studio.rotate = (studio.rotate + Number(button.dataset.rotate)) % 360; pushStudioHistory();
      invalidatePreviewCache();
      scheduleStudioRender();
      scheduleThumbRefresh();
    });
  });
  document.querySelectorAll("#flip-seg .seg-btn").forEach((button) => {
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => {
      if (button.dataset.flip === "h") studio.flipH = !studio.flipH;
      else studio.flipV = !studio.flipV;
      button.setAttribute("aria-pressed", String(button.dataset.flip === "h" ? studio.flipH : studio.flipV)); pushStudioHistory();
      invalidatePreviewCache();
      scheduleStudioRender();
      scheduleThumbRefresh();
    });
  });
  $("crop-select").addEventListener("change", (event) => {
    studio.crop = event.target.value; pushStudioHistory();
    invalidatePreviewCache();
    scheduleStudioRender();
    scheduleThumbRefresh();
  });

  $("export-size").addEventListener("change", () => renderStudio());
  $("export-format").addEventListener("change", (event) => {
    $("quality-label").hidden = event.target.value === "png";
  });
  $("export-btn").addEventListener("click", exportPhoto);
  $("undo-btn").addEventListener("click", () => { if (studio.history.length < 2) return; studio.future.push(studio.history.pop()); applyStudioSnapshot(studio.history.at(-1)); });
  $("redo-btn").addEventListener("click", () => { const next = studio.future.pop(); if (!next) return; studio.history.push(next); applyStudioSnapshot(next); });
  const bindRange = (id, key, suffix = "") => { const el = $(id); el.addEventListener("input", () => { studio[key] = Number(el.value); $(id + "-val").textContent = el.value + suffix; invalidatePreviewCache(); scheduleStudioRender(); }); el.addEventListener("change", pushStudioHistory); };
  bindRange("straighten", "straighten", "°"); bindRange("crop-x", "cropX"); bindRange("crop-y", "cropY");
  $("caption-text").addEventListener("input", (event) => { studio.caption = event.target.value; scheduleStudioRender(); scheduleThumbRefresh(); });
  $("caption-text").addEventListener("change", pushStudioHistory);
  $("caption-position").addEventListener("change", (event) => { studio.captionPosition = event.target.value; pushStudioHistory(); scheduleStudioRender(); });
  $("caption-size").addEventListener("input", (event) => { studio.captionSize = Number(event.target.value); scheduleStudioRender(); });
  $("caption-size").addEventListener("change", pushStudioHistory);
  $("redact-btn").addEventListener("click", (event) => { studio.redacting = !studio.redacting; event.currentTarget.setAttribute("aria-pressed", String(studio.redacting)); $("edit-canvas").classList.toggle("redacting", studio.redacting); toast(studio.redacting ? "Drag on the photo to blur a private area." : "Blur tool off."); });
  $("redact-clear-btn").addEventListener("click", () => { studio.redactions = []; pushStudioHistory(); scheduleStudioRender(); });
  let redactStart = null;
  const canvas = $("edit-canvas");
  canvas.addEventListener("pointerdown", (event) => { if (!studio.redacting) return; const r = canvas.getBoundingClientRect(); redactStart = { x: (event.clientX - r.left) / r.width, y: (event.clientY - r.top) / r.height }; canvas.setPointerCapture?.(event.pointerId); });
  canvas.addEventListener("pointercancel", () => { redactStart = null; });
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", "Photo canvas. With Blur area on, use arrow keys to move the blur box, plus and minus to resize, and Enter to apply it.");
  let redactKey = { x: 0.5, y: 0.5, w: 0.3, h: 0.2 };
  canvas.addEventListener("keydown", (event) => {
    if (!studio.redacting) return;
    const step = event.shiftKey ? 0.1 : 0.03;
    if (event.key.startsWith("Arrow")) { event.preventDefault(); redactKey.x = Math.min(1, Math.max(0, redactKey.x + (event.key === "ArrowRight" ? step : event.key === "ArrowLeft" ? -step : 0))); redactKey.y = Math.min(1, Math.max(0, redactKey.y + (event.key === "ArrowDown" ? step : event.key === "ArrowUp" ? -step : 0))); toast(`Blur box at ${Math.round(redactKey.x*100)}%, ${Math.round(redactKey.y*100)}%. Press Enter to apply.`); }
    else if (event.key === "+" || event.key === "=" || event.key === "-") { event.preventDefault(); const d = event.key === "-" ? -0.05 : 0.05; redactKey.w = Math.min(0.9, Math.max(0.05, redactKey.w + d)); redactKey.h = Math.min(0.9, Math.max(0.05, redactKey.h + d)); }
    else if (event.key === "Enter") { event.preventDefault(); const box = { x: Math.max(0, redactKey.x - redactKey.w/2), y: Math.max(0, redactKey.y - redactKey.h/2), w: redactKey.w, h: redactKey.h }; const aspect = studio.bitmap ? studio.bitmap.width / studio.bitmap.height : 0; studio.redactions.push(aspect ? redactionSourceBox(box, redactionTransformState(), aspect) : box); pushStudioHistory(); scheduleStudioRender(); toast("Blur area added."); }
  });
  canvas.addEventListener("pointerup", (event) => { if (!studio.redacting || !redactStart) return; const r = canvas.getBoundingClientRect(); const end = { x: (event.clientX - r.left) / r.width, y: (event.clientY - r.top) / r.height }; const box = { x: Math.min(redactStart.x, end.x), y: Math.min(redactStart.y, end.y), w: Math.abs(end.x - redactStart.x), h: Math.abs(end.y - redactStart.y) }; redactStart = null; if (box.w > 0.015 && box.h > 0.015) { const aspect = studio.bitmap ? studio.bitmap.width / studio.bitmap.height : 0; studio.redactions.push(aspect ? redactionSourceBox(box, redactionTransformState(), aspect) : box); pushStudioHistory(); scheduleStudioRender(); } });
  $("save-library-btn").addEventListener("click", async (event) => { if (studioOpBusy) return; studioOpBusy = true; const button = event.currentTarget; setBusy(button, true, "Saving…"); try { const { blob, name, snapshot, bitmap } = await buildExportBlob(); await libraryAddBlob(blob, name.replace(/\.[^.]+$/, "")); markStudioSaved(snapshot, bitmap); toast("Saved to Library", "success"); } catch (error) { toast(error.message || "Could not save to Library.", "error"); } finally { studioOpBusy = false; setBusy(button, false); } });
  $("share-photo-btn").addEventListener("click", async (event) => { if (studioOpBusy) return; studioOpBusy = true; const button = event.currentTarget; setBusy(button, true, "Preparing…"); try { const { blob, name, snapshot, bitmap } = await buildExportBlob(); const shared = await shareBlob(blob, name); /* share chooser opening is not a save: edits stay dirty */ toast(shared ? "Share sheet opened." : "Sharing is unavailable here, so a clean copy was downloaded.", "success"); } catch (error) { if (error.name !== "AbortError") toast(error.message || "Could not share this photo.", "error"); } finally { studioOpBusy = false; setBusy(button, false); } });

  $("save-vault-btn").addEventListener("click", async (event) => {
    if (!vault.unlocked || !vault.key) {
      toast("Unlock the Vault first 🔐", "error");
      switchView("vault");
      return;
    }
    const button = event.currentTarget;
    setBusy(button, true, "Encrypting…");
    try {
      const { blob, name, snapshot, bitmap } = await buildExportBlob();
      await vaultAddBlob(blob, name.replace(/\.[^.]+$/, ""));
      markStudioSaved(snapshot, bitmap);
      toast("Encrypted copy saved into the Vault 🔐", "success");
    } catch (error) {
      console.error(error);
      toast(error.message || "Could not save into the Vault.", "error");
    } finally {
      setBusy(button, false);
    }
  });
}

async function buildExportBlob() {
  if (!studio.bitmap) throw new Error("Open a photo first.");
  const buildSnapshot = studioSnapshot(); // edits during export stay dirty
  const buildBitmap = studio.bitmap;
  const maxSize = selectedExportMax();
  const dims = transformedDimensions(studio.bitmap.width, studio.bitmap.height, maxSize);
  const work = transformedCanvas(maxSize);
  const out = document.createElement("canvas");
  const format = $("export-format").value;
  const quality = Number($("export-quality").value) / 100;
  const requestedType = format === "png" ? "image/png" : format === "webp" ? "image/webp" : "image/jpeg";
  renderTo(
    out,
    work,
    (PRESETS.find((preset) => preset.id === studio.preset) || PRESETS[0]).fx || {},
    { ignoreCompare: true, background: requestedType === "image/png" ? null : "#ffffff" }
  );
  const blob = await canvasToBlobChecked(out, requestedType, quality);
  const rawName = ($("export-name").value || "arjogallery-photo").trim() || "arjogallery-photo";
  return {
    blob,
    bitmap: buildBitmap,
    snapshot: buildSnapshot,
    name: withCorrectExtension(rawName, blob.type || requestedType),
    width: out.width,
    height: out.height,
    capped: dims.capped,
  };
}

let studioOpBusy = false;
async function exportPhoto(event) {
  if (!studio.bitmap || studioOpBusy) return;
  studioOpBusy = true;
  const button = event?.currentTarget || $("export-btn");
  const dims = transformedDimensions(studio.bitmap.width, studio.bitmap.height, selectedExportMax());
  if (dims.capped) {
    toast(`Large photo: export will be capped at ${dims.cropW} × ${dims.cropH} px for device safety.`);
  }
  setBusy(button, true, "Exporting…");
  try {
    const { blob, name, snapshot, bitmap } = await buildExportBlob();
    const saved = await download(blob, name);
    if (!saved) throw new Error("Export could not be saved on this device.");
    markStudioSaved(snapshot, bitmap);
    toast(`Exported ${formatBytes(blob.size)} — metadata stripped ✅`, "success");
  } catch (error) {
    console.error(error);
    toast(error.message || "Export failed. Try PNG or a smaller photo.", "error");
  } finally {
    studioOpBusy = false;
    setBusy(button, false);
  }
}


/* ================= library ================= */
const library = { photos: [], selected: new Set(), selecting: false, shown: PAGE_SIZE, thumbUrls: new Map(), loaded: false, renderGen: 0, loadError: null, seenEnterIds: new Set() };
const LIBRARY_THUMB_CACHE_LIMIT = 300;
/* Library index entries carry organization metadata only — never the full
   photo blob. Full records stay in "library", thumbnails in "libraryThumbs",
   so listing/searching a large library does not hold every original in RAM. */
function libraryIndexEntry(record) {
  return {
    id: record.id,
    name: record.name,
    added: record.added || 0,
    modified: record.modified || record.added || 0,
    size: record.size || record.blob?.size || 0,
    type: record.type || record.blob?.type || "application/octet-stream",
    width: record.width || 0,
    height: record.height || 0,
    ...normalizePhotoMeta(record),
  };
}
async function ensureLibraryIndex() {
  const [photoIds, indexIds, thumbIds] = await Promise.all([
    idbGetAllKeys("library"), idbGetAllKeys("libraryIndex"), idbGetAllKeys("libraryThumbs"),
  ]);
  const indexed = new Set(indexIds);
  const thumbed = new Set(thumbIds);
  const photoIdSet = new Set(photoIds);
  let corrupt = 0;
  for (const id of photoIds) {
    if (indexed.has(id) && thumbed.has(id)) continue;
    const record = await idbGet("library", id); // one original at a time
    if (!record?.blob) {
      // Corrupt full record: drop only its index/thumbnail so one bad
      // record cannot break or haunt the grid. The record itself is left
      // untouched for possible recovery.
      corrupt++;
      await idbWriteStores([
        { store: "libraryIndex", delete: id },
        { store: "libraryThumbs", delete: id },
      ]).catch(() => {});
      continue;
    }
    const thumb = record.thumb instanceof Blob ? record.thumb : await makeThumbBlob(record.blob, 360).catch(() => null);
    const writes = [{ store: "libraryIndex", value: libraryIndexEntry(record) }];
    if (thumb) writes.push({ store: "libraryThumbs", value: { id, thumb } });
    // Conditional: a photo deleted in another tab during backfill stays deleted.
    await idbWriteStoresIfPresent("library", id, writes);
  }
  if (corrupt) toast(`${corrupt} damaged Library photo record(s) could not be shown and were left untouched in storage.`, "error");
  const stale = [...new Set([...indexIds, ...thumbIds])].filter((id) => !photoIdSet.has(id));
  if (stale.length) {
    await idbWriteStores(stale.flatMap((id) => [
      { store: "libraryIndex", delete: id },
      { store: "libraryThumbs", delete: id },
    ]));
  }
}
function libraryThumbUrl(id, blob) {
  let url = library.thumbUrls.get(id);
  if (url) {
    library.thumbUrls.delete(id);
    library.thumbUrls.set(id, url); // refresh LRU position
    return url;
  }
  url = URL.createObjectURL(blob);
  library.thumbUrls.set(id, url);
  while (library.thumbUrls.size > Math.max(LIBRARY_THUMB_CACHE_LIMIT, library.shown || 0)) {
    const [oldestId, oldestUrl] = library.thumbUrls.entries().next().value;
    URL.revokeObjectURL(oldestUrl);
    library.thumbUrls.delete(oldestId);
  }
  return url;
}
function libraryDropThumbUrl(id) {
  const url = library.thumbUrls.get(id);
  if (url) { URL.revokeObjectURL(url); library.thumbUrls.delete(id); }
}
// Entrance motion is capped to the first screenful of cells; animating all
// 120 cells of a page at once is a guaranteed jank spike on phones.
const CELL_ENTER_LIMIT = 24;
const cellDateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "short" });
function refreshAlbumSelect(select, albums) {
  // Rebuilding <option>s on every render invalidates layout for nothing
  // when the album list has not changed.
  const signature = albums.join("\u0000");
  if (select.dataset.albumSignature === signature) return;
  select.dataset.albumSignature = signature;
  const selected = select.value;
  select.replaceChildren(new Option("All albums", ""), ...albums.map((album) => new Option(album, album)));
  select.value = albums.includes(selected) ? selected : "";
}
function markCellEnter(button, index, id, seen) {
  // Entrance animation only for genuinely new cells: search/filter/sort
  // re-renders must not replay it for cells already shown (Qwen C2).
  if (seen && id) { if (seen.has(id)) return; seen.add(id); if (seen.size > 2000) seen.clear(), seen.add(id); }
  if (index >= CELL_ENTER_LIMIT) return;
  button.classList.add("cell-enter");
  button.style.setProperty("--enter-delay", `${Math.min(index, 12) * 24}ms`);
}
async function libraryAddBlob(blob, name, meta = {}) {
  if (!(blob instanceof Blob) || !blob.type.startsWith("image/")) throw new Error("Only image files can be added to the Library.");
  const bitmap = await decodeImageBlob(blob);
  const width = bitmap.width, height = bitmap.height;
  let thumb;
  try { thumb = await makeThumbBlob(blob, 360, bitmap); } finally { bitmap.close?.(); }
  const record = { id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`, name: sanitizeFilename(name, "photo"), added: Date.now(), modified: Date.now(), size: blob.size, type: blob.type, width, height, blob, thumb, ...normalizePhotoMeta(meta) };
  await idbWriteStores([
    { store: "library", value: record },
    { store: "libraryIndex", value: libraryIndexEntry(record) },
    { store: "libraryThumbs", value: { id: record.id, thumb } },
  ]);
  library.loaded = false;
  broadcastSync("library-changed", { id: record.id });
  return libraryIndexEntry(record);
}
let libraryImportBusy = false;
async function libraryImportFiles(files) {
  if (libraryImportBusy) { toast("An import is already running. Wait for it to finish.", "error"); return; }
  libraryImportBusy = true;
  try { return await libraryImportFilesInner(files); } finally { libraryImportBusy = false; }
}
function isImageFile(file) {
  return file.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name || "");
}
async function libraryImportFilesInner(files) {
  const all = [...files];
  const imageFiles = all.filter(isImageFile);
  const images = imageFiles.slice(0, MAX_LIBRARY_IMPORT);
  const nonImages = all.length - imageFiles.length;
  const overCap = imageFiles.length - images.length;
  const skipped = nonImages + overCap;
  if (!images.length) { toast("Choose image files to import.", "error"); return; }
  let ok = 0;
  const failures = [];
  for (const file of images) {
    try { await libraryAddBlob(file, file.name.replace(/\.[^.]+$/, "")); ok++; }
    catch (error) { console.error(error); failures.push({ name: file.name, error }); }
  }
  await renderLibrary({ reload: true });
  const skippedNote = skipped ? ` ${skipped} file(s) skipped${nonImages ? ` (${nonImages} not images)` : ""}${overCap ? ` (${overCap} over the ${MAX_LIBRARY_IMPORT}-per-batch import limit)` : ""}.` : "";
  if (failures.length) {
    toast(`${ok} added, ${failures.length} failed (first: “${failures[0].name}”). ${storageErrorMessage(failures[0].error, "The format may be unsupported.")}${skippedNote}`, "error");
  } else if (ok) toast(`${ok} photo${ok === 1 ? "" : "s"} added to Library.${skippedNote}`, skipped ? "error" : "success");
}
function currentLibraryPhotos() {
  return filterSortPhotos(library.photos, { query: $("library-search").value, filter: $("library-filter").value, album: $("library-album-filter").value, sort: $("library-sort").value });
}
async function renderLibrary(options = {}) {
  const gen = ++library.renderGen;
  // Records (including full photo blobs) are cached after the first load.
  // Search, filter, sort, and "Show more" re-render from the cache instead
  // of re-reading every blob from IndexedDB on each keystroke; mutations
  // pass { reload: true } or clear library.loaded.
  if (options.reload || !library.loaded) {
    let loadError = null;
    await ensureLibraryIndex().catch((error) => { console.error(error); loadError = error; });
    let rawRecords = [];
    try { rawRecords = await idbGetAll("libraryIndex"); }
    catch (error) { console.error(error); loadError = error; }
    if (gen !== library.renderGen) return; // a newer render superseded this one
    // One corrupt index record must not break the library: coerce every
    // field the grid/search/sort touches to a safe type.
    const corruptCount = rawRecords.filter((photo) => !photo || typeof photo.id !== "string" || !photo.id).length;
    if (corruptCount) toast(`${corruptCount} damaged Library record(s) could not be shown and were left untouched in storage.`, "error");
    library.photos = rawRecords
      .filter((photo) => photo && typeof photo.id === "string" && photo.id)
      .map((photo) => ({
        ...photo,
        name: sanitizeFilename(typeof photo.name === "string" ? photo.name : "photo", "photo"),
        added: Number.isFinite(Number(photo.added)) ? Number(photo.added) : 0,
        size: Number.isFinite(Number(photo.size)) ? Number(photo.size) : 0,
        type: typeof photo.type === "string" ? photo.type : "application/octet-stream",
        width: Number.isFinite(Number(photo.width)) ? Number(photo.width) : 0,
        height: Number.isFinite(Number(photo.height)) ? Number(photo.height) : 0,
        ...normalizePhotoMeta(photo),
      }));
    library.loaded = !loadError;
    library.loadError = loadError;
    if (loadError) toast(storageErrorMessage(loadError, "Library storage could not be read. Your photos were not changed."), "error");
  }
  refreshAlbumSelect($("library-album-filter"), cleanStringList(library.photos.flatMap((photo) => photo.albums), 200));
  const photos = currentLibraryPhotos();
  const grid = $("library-grid");
  // Fetch only the visible page of thumbnails; object URLs are cached by id
  // and reused across search/filter renders instead of recreated per keystroke.
  const pagePhotos = photos.slice(0, library.shown);
  const missingThumbs = pagePhotos.filter((photo) => !library.thumbUrls.has(photo.id));
  if (missingThumbs.length) {
    await mapLimit(missingThumbs, VAULT_PARALLEL, async (photo) => {
      const entry = await idbGet("libraryThumbs", photo.id).catch(() => null);
      if (entry?.thumb instanceof Blob) libraryThumbUrl(photo.id, entry.thumb);
    });
    if (gen !== library.renderGen) return;
  }
  const density = safeStorageGet("ag-density") || "comfortable";
  if (document.body.dataset.density !== density) document.body.dataset.density = density;
  // Build off-DOM and swap once: appending 120 cells one by one to the live
  // grid forces repeated layout of the whole page.
  const fragment = document.createDocumentFragment();
  pagePhotos.forEach((photo, index) => {
    const li = document.createElement("li");
    const button = document.createElement("button"); button.type = "button"; button.className = "vault-cell library-cell" + (library.selected.has(photo.id) ? " selected" : "");
    button.dataset.photoId = photo.id;
    button.dataset.photoName = photo.name;
    markCellEnter(button, index, photo.id, library.seenEnterIds);
    button.setAttribute("aria-label", `${library.selecting ? "Select" : "Open"} ${photo.name}`);
    button.setAttribute("aria-pressed", String(library.selected.has(photo.id)));
    const img = document.createElement("img"); const url = library.thumbUrls.get(photo.id); if (url) img.src = url; img.alt = ""; img.width = 360; img.height = 360;
    // First screenful loads eagerly; the rest stays lazy and low priority.
    img.loading = index < 12 ? "eager" : "lazy"; img.decoding = "async";
    if (index >= 12) img.fetchPriority = "low";
    const label = document.createElement("span"); label.className = "cell-name"; label.textContent = `${photo.favorite ? "★ " : ""}${photo.name}`;
    const date = document.createElement("span"); date.className = "cell-date"; date.textContent = safeDateText(photo.added);
    button.append(img, label, date);
    button.addEventListener("click", () => {
      if (library.selecting) {
        // Toggle in place: a full re-render here rebuilt the entire grid,
        // recreated every object URL, and replayed every entrance animation.
        const selected = !library.selected.has(photo.id);
        if (selected) library.selected.add(photo.id); else library.selected.delete(photo.id);
        button.classList.toggle("selected", selected);
        button.setAttribute("aria-pressed", String(selected));
        $("library-selected-count").textContent = `${library.selected.size} selected`;
      } else openPhotoViewer("library", photo, photos);
    });
    li.appendChild(button); fragment.appendChild(li);
  });
  grid.replaceChildren(fragment);
  $("library-empty").hidden = photos.length > 0;
  if (photos.length === 0) {
    $("library-empty-text").textContent = library.loadError
      ? "Library storage could not be read, so this list may be incomplete. Your photos were not changed. Close other ARJO Gallery tabs, check storage, then reload."
      : library.photos.length === 0
        ? "Start here: add your first photos. They stay on this device — organize, edit, favorite, and export them offline."
        : "No photos match this search or filter. Clear the search or choose All photos.";
    $("library-empty-add").hidden = library.photos.length > 0 || Boolean(library.loadError);
  }
  const libraryToolsHidden = library.photos.length === 0;
  $("library-toolbar").hidden = libraryToolsHidden;
  $("library-toolbar-actions").hidden = libraryToolsHidden;
  $("library-count").textContent = library.loadError ? "Library unavailable" : `${photos.length} photo${photos.length === 1 ? "" : "s"}`;
  $("library-more-btn").hidden = photos.length <= library.shown;
  $("library-selection-bar").hidden = !library.selecting;
  $("library-selected-count").textContent = `${library.selected.size} selected`;
}
async function updateLibraryPhotos(ids, updater) {
  let done = 0;
  const failures = [];
  try {
    for (const id of ids) {
      try {
        const record = await idbGet("library", id);
        if (!record?.blob) { failures.push(id); continue; }
        const written = await idbWriteStoresIfPresent("library", id, [], (fresh) => {
          if (!fresh?.blob) return null;
          const updated = { ...fresh, ...updater(fresh), modified: Date.now() };
          return [
            { store: "library", value: updated },
            { store: "libraryIndex", value: libraryIndexEntry(updated) },
          ];
        });
        if (written) done++; else failures.push(id);
      } catch (error) { console.error(error); failures.push(id); }
    }
    if (done) broadcastSync("library-changed", {});
  } finally {
    await renderLibrary({ reload: true }).catch((error) => console.error(error));
  }
  if (failures.length && !done) throw new Error("Could not update the selected photo(s). They were not changed.");
  return { done, failed: failures.length };
}
async function libraryRecord(id) {
  const record = await idbGet("library", id);
  if (!record?.blob) throw new Error("Library photo was not found.");
  return record;
}
let libraryBatchBusy = false;
async function libraryBatch(action) {
  if (libraryBatchBusy) return;
  libraryBatchBusy = true;
  try { return await libraryBatchInner(action); } finally { libraryBatchBusy = false; }
}
async function libraryBatchInner(action) {
  const ids = [...library.selected];
  if (!ids.length) { toast("Select at least one photo.", "error"); return; }
  const entries = library.photos.filter((photo) => ids.includes(photo.id));
  const report = (done, failed, verb) => {
    if (failed) toast(`${done} ${verb}, ${failed} failed. Failed photos stay selected so you can retry only those.`, "error");
    else if (done) toast(`${done} photo${done === 1 ? "" : "s"} ${verb}`, "success");
  };
  if (action === "favorite" || action === "archive" || action === "trash") {
    // Explicit target state (not per-record toggle): retrying a partially
    // failed batch can never flip already-updated photos back (Qwen V7).
    const key = action === "favorite" ? "favorite" : action === "archive" ? "archived" : "trashed";
    const target = !entries.every((photo) => photo[key]);
    const updater = action === "archive"
      ? () => ({ archived: target, trashed: false })
      : () => ({ [key]: target });
    const { done, failed } = await updateLibraryPhotos(ids, updater);
    report(done, failed, action === "favorite" ? (target ? "favorited" : "unfavorited") : action === "archive" ? (target ? "archived" : "unarchived") : (target ? "moved to trash" : "restored"));
  }
  else if (action === "album") {
    const album = await askTextEntry("Album name", "Add selected photos to album");
    if (album?.trim() && album.trim().length > 60) toast("Album names are limited to 60 characters, so nothing was changed.", "error");
    else if (album?.trim()) {
      let capped = 0;
      const { done, failed } = await updateLibraryPhotos(ids, (r) => { const target = album.trim().normalize("NFKC").toLocaleLowerCase("en-US"); const already = (r.albums || []).some((a) => String(a).normalize("NFKC").trim().toLocaleLowerCase("en-US") === target); const albums = cleanStringList([...(r.albums || []), album.trim()]); if (!already && !albums.some((a) => a.toLocaleLowerCase("en-US") === target)) capped++; return { albums }; });
      if (capped) toast(`${Math.max(0, done - capped)} added to album; ${capped} already have 30 albums, so this album was not added to them${failed ? `; ${failed} failed` : ""}.`, "error");
      else report(done, failed, "added to album");
    }
  }
  else if (action === "tag") {
    const tag = await askTextEntry("Tag name", "Add tag to selected photos");
    if (tag?.trim()) {
      const { done, failed } = await updateLibraryPhotos(ids, (r) => ({ tags: cleanStringList([...(r.tags || []), tag.trim()]) }));
      report(done, failed, "tagged");
    }
  }
  else if (action === "album-remove") {
    const album = await askTextEntry("Album name", "Remove selected photos from album");
    if (album?.trim()) {
      const { done, failed } = await updateLibraryPhotos(ids, (r) => ({ albums: (r.albums || []).filter((a) => a.toLocaleLowerCase("en-US") !== album.trim().toLocaleLowerCase("en-US")) }));
      report(done, failed, "removed from album");
    }
  }
  else if (action === "delete") {
    if (!(await askConfirm(`Delete ${ids.length} photo(s) forever? This cannot be undone.`)) ) return;
    const deletedIds = [];
    let failed = 0;
    try {
      for (const id of ids) {
        try {
          await idbWriteStores([{ store: "library", delete: id }, { store: "libraryIndex", delete: id }, { store: "libraryThumbs", delete: id }]);
          libraryDropThumbUrl(id);
          deletedIds.push(id); library.selected.delete(id);
        } catch (error) { console.error(error); failed++; }
      }
    } finally {
      if (deletedIds.length) broadcastSync("library-changed", { deletedIds });
      if (viewer.source === "library" && deletedIds.includes(viewer.photo?.id)) { viewer.photo = null; viewer.list = []; }
      if (deletedIds.includes(studio.libraryId)) clearStudioPhoto({ keepView: currentView !== "studio" });
      await renderLibrary({ reload: true }).catch((error) => console.error(error));
    }
    report(deletedIds.length, failed, "deleted forever");
  }
  else if (action === "export" || action === "share") {
    const files = [];
    let failed = 0;
    for (const entry of entries) {
      try {
        const record = await libraryRecord(entry.id);
        const cleaned = await reencodeImageBlob(record.blob, { preferredType: record.type === "image/png" ? "image/png" : "image/jpeg", quality: defaultExportQuality(), background: "#ffffff" });
        files.push(new File([cleaned.blob], withCorrectExtension(record.name + "-clean", cleaned.blob.type), { type: cleaned.blob.type }));
      } catch (error) { console.error(error); failed++; }
    }
    if (!files.length) throw new Error("No clean copies could be prepared.");
    if (action === "share" && await shareFiles(files)) {
      toast(files.length > 1 && window.ArjNative?.shareStart ? `${files.length} clean copies shared one by one${failed ? `, ${failed} failed` : ""}` : `${files.length} metadata-clean cop${files.length === 1 ? "y" : "ies"} prepared${failed ? `, ${failed} failed` : ""}`, failed ? "error" : "success");
      return;
    }
    else {
      let savedCount = 0;
      for (const file of files) { if (await download(file, file.name)) savedCount++; else failed++; }
      if (!savedCount) throw new Error("Export could not be saved on this device.");
      toast(`${savedCount} metadata-clean cop${savedCount === 1 ? "y" : "ies"} saved${failed ? `, ${failed} failed` : ""}`, failed ? "error" : "success");
      return;
    }
  } else if (action === "vault") {
    if (!vault.unlocked || !vault.key) { toast("Unlock the Vault first.", "error"); switchView("vault"); return; }
    let done = 0, failed = 0;
    for (const entry of entries) {
      try {
        const record = await libraryRecord(entry.id);
        await vaultAddBlob(record.blob, record.name);
        done++; library.selected.delete(entry.id); // retry must not duplicate copies
      } catch (error) { console.error(error); failed++; }
    }
    await renderVaultGrid();
    await renderLibrary({ reload: true }).catch(() => {});
    report(done, failed, "encrypted into Vault");
  }
}
let textEntryResolve = null;
function askTextEntry(label, title, options = {}) {
  if (textEntryResolve) return Promise.resolve(null); // never orphan a pending prompt
  return new Promise((resolve) => {
    textEntryResolve = resolve;
    $("text-entry-title").textContent = title || label;
    $("text-entry-label").textContent = label;
    const input = $("text-entry-input");
    input.value = options.initial || "";
    input.type = options.password ? "password" : "text";
    input.inputMode = options.password ? "numeric" : "";
    input.maxLength = options.password ? 12 : 60;
    openModal("text-entry-modal", { stack: Boolean(openModalId) });
  });
}
function settleTextEntry(value) {
  $("text-entry-input").value = "";
  const resolve = textEntryResolve;
  textEntryResolve = null;
  closeModal("text-entry-modal", { force: true });
  resolve?.(value);
}
function bindTextEntryEvents() {
  $("confirm-ok").addEventListener("click", () => settleConfirm(true));
  $("confirm-cancel").addEventListener("click", () => settleConfirm(false));
  modalGuards["text-entry-modal"] = () => { settleTextEntry(null); return true; };
  $("text-entry-submit").addEventListener("click", () => settleTextEntry($("text-entry-input").value));
  ["text-entry-back", "text-entry-close", "text-entry-cancel"].forEach((id) => $(id).addEventListener("click", () => settleTextEntry(null)));
  $("text-entry-input").addEventListener("keydown", (event) => {
    if (event.key === "Enter") settleTextEntry(event.currentTarget.value);
  });
}
function bindLibraryEvents() {
  $("library-add-btn").addEventListener("click", () => $("library-file").click());
  $("library-empty-add").addEventListener("click", () => $("library-file").click());
  $("library-camera-btn").addEventListener("click", () => $("library-camera-file").click());
  $("library-file").addEventListener("change", (event) => { libraryImportFiles(event.target.files); event.target.value = ""; });
  $("library-camera-file").addEventListener("change", (event) => { libraryImportFiles(event.target.files); event.target.value = ""; });
  let searchTimer = null;
  $("library-search").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { library.shown = PAGE_SIZE; renderLibrary(); }, 160); });
  ["library-filter", "library-album-filter", "library-sort"].forEach((id) => $(id).addEventListener("change", () => { library.shown = PAGE_SIZE; renderLibrary(); }));
  $("library-more-btn").addEventListener("click", () => { library.shown += PAGE_SIZE; renderLibrary(); });
  $("library-select-btn").addEventListener("click", (event) => {
    library.selecting = !library.selecting;
    if (!library.selecting) library.selected.clear();
    event.currentTarget.setAttribute("aria-pressed", String(library.selecting));
    // Update labels/selection in place instead of rebuilding the grid.
    document.querySelectorAll("#library-grid .library-cell").forEach((cell) => {
      const selected = library.selected.has(cell.dataset.photoId);
      cell.classList.toggle("selected", selected);
      cell.setAttribute("aria-pressed", String(selected));
      cell.setAttribute("aria-label", `${library.selecting ? "Select" : "Open"} ${cell.dataset.photoName || "photo"}`);
    });
    $("library-selection-bar").hidden = !library.selecting;
    $("library-selected-count").textContent = `${library.selected.size} selected`;
  });
  $("library-new-album-btn").addEventListener("click", async () => {
    if (!library.selected.size) { toast("Select photos, then choose Album to add them.", "error"); return; }
    const album = await askTextEntry("New album name", "Create album for selected photos");
    if (!album?.trim()) return;
    if (album.trim().length > 60) { toast("Album names are limited to 60 characters, so nothing was changed.", "error"); return; }
    try {
      let capped = 0;
      const { done, failed } = await updateLibraryPhotos([...library.selected], (r) => { const target = album.trim().normalize("NFKC").toLocaleLowerCase("en-US"); const already = (r.albums || []).some((a) => String(a).normalize("NFKC").trim().toLocaleLowerCase("en-US") === target); const albums = cleanStringList([...(r.albums || []), album.trim()]); if (!already && !albums.some((a) => a.toLocaleLowerCase("en-US") === target)) capped++; return { albums }; });
      if (capped) toast(`${Math.max(0, done - capped)} added to album “${album.trim()}”; ${capped} already have 30 albums${failed ? `; ${failed} failed` : ""}.`, "error");
      else if (failed) toast(`${done} added to album “${album.trim()}”, ${failed} failed.`, "error");
      else toast(`Added to album “${album.trim()}”`, "success");
    } catch (error) { toast(storageErrorMessage(error, "Could not add photos to that album. They were not changed."), "error"); }
  });
  document.querySelectorAll("[data-library-batch]").forEach((button) => button.addEventListener("click", () => libraryBatch(button.dataset.libraryBatch).catch((error) => { if (error.name !== "AbortError") toast(error.message || "Batch action failed.", "error"); })));
  const zone = $("library-dropzone");
  ["dragenter", "dragover"].forEach((name) => zone.addEventListener(name, (event) => { event.preventDefault(); zone.classList.add("dragging"); }));
  ["dragleave", "drop"].forEach((name) => zone.addEventListener(name, (event) => { event.preventDefault(); zone.classList.remove("dragging"); }));
  zone.addEventListener("drop", (event) => libraryImportFiles(event.dataTransfer.files));
}

/* ================= vault ================= */

const DB_NAME = "arjogallery";
const DB_VERSION = 4;
let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("photos")) db.createObjectStore("photos", { keyPath: "id" });
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv", { keyPath: "k" });
      if (!db.objectStoreNames.contains("library")) db.createObjectStore("library", { keyPath: "id" });
      // v3: vault index/thumbnail stores keep grid rendering from loading
      // every photo ciphertext. "photos" remains the full-record store and
      // the migration source, so existing vaults upgrade in place.
      if (!db.objectStoreNames.contains("vaultIndex")) db.createObjectStore("vaultIndex", { keyPath: "id" });
      if (!db.objectStoreNames.contains("vaultThumbs")) db.createObjectStore("vaultThumbs", { keyPath: "id" });
      // v4: staging store for journaled, crash-safe PIN change / restore,
      // plus Library index/thumbnail stores so listing and searching never
      // load every full photo blob into memory. Existing stores remain the
      // migration source; nothing is deleted by the upgrade.
      if (!db.objectStoreNames.contains("vaultStaging")) db.createObjectStore("vaultStaging", { keyPath: "id" });
      if (!db.objectStoreNames.contains("libraryIndex")) db.createObjectStore("libraryIndex", { keyPath: "id" });
      if (!db.objectStoreNames.contains("libraryThumbs")) db.createObjectStore("libraryThumbs", { keyPath: "id" });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => { dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
    req.onblocked = () => {
      // Do not cache the rejection forever: once the other tab closes, the
      // next attempt must be able to open storage without a reload.
      dbPromise = null;
      reject(new Error("Vault storage is blocked by another open tab."));
    };
  });
  return dbPromise;
}

async function idbRequest(store, mode, operation) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    let request;
    try {
      request = operation(tx.objectStore(store));
    } catch (error) {
      reject(error);
      return;
    }
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Vault storage transaction was aborted."));
  });
}
const idbPut = (store, value) => idbRequest(store, "readwrite", (objectStore) => objectStore.put(value));
const idbGetAll = async (store) => (await idbRequest(store, "readonly", (objectStore) => objectStore.getAll())) || [];
const idbGet = (store, key) => idbRequest(store, "readonly", (objectStore) => objectStore.get(key));
const idbDelete = (store, key) => idbRequest(store, "readwrite", (objectStore) => objectStore.delete(key));
const idbGetAllKeys = async (store) => (await idbRequest(store, "readonly", (objectStore) => objectStore.getAllKeys())) || [];
/* One transaction across stores: a vault record, its index entry, and its
   thumbnail appear or disappear together, never half-written. */
async function idbWriteStores(writes) {
  const db = await openDB();
  const stores = [...new Set(writes.map((write) => write.store))];
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, "readwrite");
    for (const write of writes) {
      const objectStore = tx.objectStore(write.store);
      if (write.delete !== undefined) objectStore.delete(write.delete);
      else objectStore.put(write.value);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Vault storage transaction was aborted."));
  });
}
/* Conditional multi-store write: the writes land only if `key` still exists
   in `store` at transaction time. A record deleted in another tab while
   this tab was encrypting/reading is never resurrected by a stale write. */
async function idbWriteStoresIfPresent(store, key, writes, transform) {
  const db = await openDB();
  const stores = [...new Set([store, ...writes.map((write) => write.store)])];
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, "readwrite");
    let present = false;
    const check = tx.objectStore(store).get(key);
    check.onsuccess = () => {
      present = check.result !== undefined;
      if (!present) return;
      // Optional transform re-reads the fresh record inside this transaction
      // so a concurrent tab's change is merged, never silently reverted.
      const finalWrites = transform ? transform(check.result) : writes;
      if (!finalWrites) { present = false; return; }
      for (const write of finalWrites) {
        const objectStore = tx.objectStore(write.store);
        if (write.delete !== undefined) objectStore.delete(write.delete);
        else objectStore.put(write.value);
      }
    };
    tx.oncomplete = () => resolve(present);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Vault storage transaction was aborted."));
  });
}
/* Index entries carry only encrypted name/meta plus sizes: no photo or
   thumbnail ciphertext, so listing/searching never loads originals. */
function vaultIndexEntry(record) {
  // No plaintext date, size, or type: those live inside the encrypted meta
  // payload (metaV 2). Only the id and encrypted name/meta are indexed, so
  // someone with database access learns record count and ciphertext sizes,
  // not when photos were added or what format they are.
  return {
    id: record.id,
    version: 2,
    metaV: 2,
    encrypted: true,
    name: record.name,
    meta: record.meta || null,
  };
}
/* Strip plaintext type/size from an encrypted payload before storage.
   The real type/size travel inside the encrypted meta payload instead. */
function stripEncryptedPayload(payload) {
  if (!payload) return payload;
  return { iv: payload.iv, ciphertext: payload.ciphertext };
}
function vaultThumbEntry(record) {
  return { id: record.id, thumb: record.thumb };
}
async function putVaultRecord(record, options = {}) {
  invalidateVaultCache(record.id);
  const writes = [
    { store: "photos", value: record },
    { store: "vaultIndex", value: vaultIndexEntry(record) },
    { store: "vaultThumbs", value: vaultThumbEntry(record) },
  ];
  if (options.internal) { // journal commit / migration inside a held lock
    if (options.ifPresent) return idbWriteStoresIfPresent("photos", record.id, writes);
    await idbWriteStores(writes);
    return true;
  }
  return withVaultDataLock("shared", async () => {
    await assertVaultEpoch(options.epoch);
    if (options.ifPresent) {
      const written = await idbWriteStoresIfPresent("photos", record.id, writes);
      if (written) broadcastSync("vault-changed", { id: record.id });
      return written;
    }
    await idbWriteStores(writes);
    broadcastSync("vault-changed", { id: record.id });
    return true;
  });
}
async function deleteVaultRecord(id) {
  invalidateVaultCache(id);
  await withVaultDataLock("shared", async () => {
    await assertVaultEpoch();
    await idbWriteStores([
      { store: "photos", delete: id },
      { store: "vaultIndex", delete: id },
      { store: "vaultThumbs", delete: id },
    ]);
    broadcastSync("vault-changed", { id, deletedIds: [id] });
  });
}
/* Backfill index/thumbnail stores for pre-v3 vaults one record at a time
   (keys first), and drop stale index entries. Photo ciphertext is read
   only for records that are not indexed yet, never all at once. */
async function ensureVaultIndex() {
  const [photoIds, indexIds, thumbIds] = await Promise.all([
    idbGetAllKeys("photos"), idbGetAllKeys("vaultIndex"), idbGetAllKeys("vaultThumbs"),
  ]);
  const indexed = new Set(indexIds);
  const thumbed = new Set(thumbIds);
  const photoIdSet = new Set(photoIds);
  const legacyIndexIds = new Set();
  for (const entry of await idbGetAll("vaultIndex")) {
    if (entry && entry.metaV !== 2) legacyIndexIds.add(entry.id);
  }
  for (const id of photoIds) {
    if (indexed.has(id) && thumbed.has(id) && !legacyIndexIds.has(id)) continue;
    const record = await idbGet("photos", id);
    if (!record?.encrypted) continue; // plaintext legacy: migration handles it
    await idbWriteStoresIfPresent("photos", id, [
      { store: "vaultIndex", value: vaultIndexEntry(record) },
      { store: "vaultThumbs", value: vaultThumbEntry(record) },
    ]);
  }
  const stale = [...new Set([...indexIds, ...thumbIds])].filter((id) => !photoIdSet.has(id));
  if (stale.length) {
    await idbWriteStores(stale.flatMap((id) => [
      { store: "vaultIndex", delete: id },
      { store: "vaultThumbs", delete: id },
    ]));
  }
}

/* ================= journaled vault replacement (PIN change / restore) =================
   Replacing every vault record is not one IndexedDB transaction at vault
   scale, so it runs as a journaled two-phase operation:
   1. "staging": new encrypted records are written to vaultStaging one at a
      time. The live vault is untouched. A crash here rolls back by simply
      deleting the staging area; the old PIN keeps working.
   2. "ready": one kv write flips the journal. From here recovery always
      finishes the commit: staged records are copied over the live stores
      (each copy deletes its staging entry in the same transaction), records
      absent from the replacement set are deleted, and the PIN record is
      swapped last in the same transaction that clears the journal.
   Recovery needs no PIN: it only moves ciphertext. It runs at startup and
   before unlock, so an interrupted change can never strand the vault in a
   mixed old/new-key state. */
const VAULT_JOURNAL_KEY = "vaultJournal";
function vaultJournalAction(journal) {
  if (!journal || typeof journal !== "object") return "none";
  if (journal.state === "staging") return "rollback";
  if (journal.state === "ready" && journal.pin && Array.isArray(journal.ids)) return "commit";
  // Malformed journal: live records may already be partly committed, so
  // rolling back could destroy them. Preserve everything and stop.
  return "invalid";
}
async function clearVaultStaging() {
  const ids = await idbGetAllKeys("vaultStaging");
  if (ids.length) await idbWriteStores(ids.map((id) => ({ store: "vaultStaging", delete: id })));
}
async function commitVaultJournal(journal) {
  // Preflight BEFORE deleting anything: every staged record must exist
  // (legacy journals excepted, see below) or the live vault stays intact.
  if (journal.version === 2) {
    for (const id of journal.ids) {
      const staged = await idbGet("vaultStaging", id);
      if (!staged || staged.id !== id || !staged.photo || !staged.thumb || !staged.name) {
        throw new Error("Vault recovery data is missing for one photo; recovery stopped before changing anything and nothing was cleared.");
      }
    }
  }
  const keep = new Set(journal.ids);
  // Delete live records that are not part of the replacement set (restore).
  for (const id of await idbGetAllKeys("photos")) {
    if (!keep.has(id)) {
      await idbWriteStores([
        { store: "photos", delete: id },
        { store: "vaultIndex", delete: id },
        { store: "vaultThumbs", delete: id },
      ]);
    }
  }
  // Copy staged records over the live stores, one bounded record at a time.
  // Staging entries are NOT deleted during the copy: if the app dies
  // mid-commit, recovery re-copies the same staged records idempotently.
  // A missing staged record therefore means real loss/corruption, and the
  // commit must stop BEFORE the PIN swap instead of skipping it and
  // stranding that photo under the old key (Qwen C1). Legacy journals
  // (written before journal version 2, when staging was deleted per copy)
  // keep the old continue-if-live behaviour so an interrupted 1.0.6 commit
  // can still finish after upgrading.
  for (const id of journal.ids) {
    const record = await idbGet("vaultStaging", id);
    if (!record) {
      const live = await idbGet("photos", id);
      if (live && journal.version !== 2) continue;
      throw new Error("Vault recovery data is missing for one photo; recovery stopped before changing the PIN and nothing was cleared.");
    }
    await idbWriteStores([
      { store: "photos", value: record },
      { store: "vaultIndex", value: vaultIndexEntry(record) },
      { store: "vaultThumbs", value: vaultThumbEntry(record) },
    ]);
  }
  // PIN swap and journal clear are one transaction: the vault is never
  // observable with new records under the old PIN record or vice versa.
  await idbWriteStores([
    { store: "kv", value: journal.pin },
    { store: "kv", delete: VAULT_JOURNAL_KEY },
  ]);
  await clearVaultStaging().catch(() => {});
  invalidateVaultCache();
}
async function recoverVaultJournalLocked() {
  const journal = await idbGet("kv", VAULT_JOURNAL_KEY).catch(() => null);
  const action = vaultJournalAction(journal);
  if (action === "none") {
    // Orphan staging with no journal (crash after journal clear): safe to
    // drop only while holding the exclusive locks.
    await clearVaultStaging().catch(() => {});
    return "none";
  }
  if (action === "invalid") {
    throw new Error("Vault recovery data is damaged; nothing was changed. Relaunch the app or restore an encrypted backup.");
  }
  if (action === "rollback") {
    await clearVaultStaging();
    await idbDelete("kv", VAULT_JOURNAL_KEY);
    return "rolled-back";
  }
  await commitVaultJournal(journal);
  return "committed";
}
/* Recovery must never run unlocked: a second tab (or this tab after
   backgrounding) rolling back the staging area of a LIVE PIN change in
   another tab, then that tab committing past the missing records and
   swapping the PIN, permanently strands photos under the old key
   (Qwen C1). Admin + exclusive data locks serialize recovery against
   PIN change/restore; callers already holding both pass locksHeld. */
async function recoverVaultJournal(options = {}) {
  if (options.locksHeld) return recoverVaultJournalLocked();
  return withVaultAdminLock(() => withVaultDataLock("exclusive", recoverVaultJournalLocked));
}
/* Stage a full replacement set, flip the journal to ready, then commit.
   `produce` is called once per id and must return the encrypted record;
   plaintext/ciphertext for only one record is held at a time. If producing
   a record fails, staging is rolled back and the live vault is untouched. */
async function replaceVaultJournaled(kind, ids, pinRecord, produce, options = {}) {
  if (vault.operation && vault.operation !== options.operationToken) throw new Error("Another Vault operation is already running. Wait for it to finish.");
  const operationToken = options.operationToken || kind;
  vault.operation = operationToken;
  try {
    const run = async () => {
    try { await recoverVaultJournal({ locksHeld: true }); }
    catch (error) {
      // A verified restore may supersede a damaged journal (the recovery
      // error itself suggests restoring); quarantine it instead of dead-ending.
      if (kind !== "restore") throw error; // verified backup supersedes any journal failure (missing staged, damaged, invalid)
      const damaged = await idbGet("kv", VAULT_JOURNAL_KEY).catch(() => null);
      if (damaged) {
        const prior = (await idbGetAllKeys("kv").catch(() => [])).filter((k) => String(k).startsWith(VAULT_JOURNAL_KEY + "-damaged-")).sort();
        for (const stale of prior.slice(0, Math.max(0, prior.length - 2))) await idbDelete("kv", stale).catch(() => {});
        await idbPut("kv", { ...damaged, k: VAULT_JOURNAL_KEY + "-damaged-" + Date.now() }).catch(() => {});
      }
      await idbDelete("kv", VAULT_JOURNAL_KEY).catch(() => {});
      await clearVaultStaging().catch(() => {});
    }
    await clearVaultStaging();
    await idbPut("kv", { k: VAULT_JOURNAL_KEY, version: 2, kind, state: "staging", ids, pin: pinRecord, startedAt: Date.now() });
    try {
      for (const id of ids) {
        const record = await produce(id);
        if (!record || record.id !== id) throw new Error("Vault replacement produced an invalid record.");
        await idbPut("vaultStaging", record);
      }
    } catch (error) {
      await clearVaultStaging().catch(() => {});
      await idbDelete("kv", VAULT_JOURNAL_KEY).catch(() => {});
      throw error;
    }
    const journal = { k: VAULT_JOURNAL_KEY, version: 2, kind, state: "ready", ids, pin: pinRecord, startedAt: Date.now() };
    await idbPut("kv", journal);
    await commitVaultJournal(journal);
    broadcastSync("vault-replaced", { kind });
    };
    // Web Locks are not reentrant: callers that already hold the admin and
    // exclusive data locks (PIN change verify+snapshot) pass locksHeld.
    if (options.locksHeld) return await run();
    return await withVaultAdminLock(() => withVaultDataLock("exclusive", run));
  } finally {
    if (vault.operation === operationToken) vault.operation = null;
  }
}
function assertVaultIdle() {
  if (vault.operation) throw new Error("A Vault PIN change or restore is running. Wait for it to finish before changing Vault photos.");
}

/* Move legacy plaintext date/type/size into encrypted meta and strip them
   from stored records. Runs once (kv flag), one record at a time, each
   record updated in a single multi-store transaction, so interruption is
   retry-safe and never loses a photo. */
async function migrateVaultMetadata(key) {
  const done = await idbGet("kv", "metaMigratedV2").catch(() => null);
  if (done) return 0;
  let migrated = 0;
  let failed = 0;
  for (const id of await idbGetAllKeys("photos")) {
   try {
    const record = await idbGet("photos", id);
    if (!record?.encrypted) continue;
    const leaks = record.added !== undefined || record.photo?.type !== undefined
      || record.photo?.size !== undefined || record.thumb?.type !== undefined;
    if (!leaks) continue;
    let meta = {};
    if (record.meta) { try { meta = JSON.parse(await decryptText(key, record.meta, `meta:${id}`)); } catch { failed++; continue; } }
    const cleanMeta = {
      ...normalizePhotoMeta(meta),
      added: Number(meta.added) || record.added || 0,
      size: Number(meta.size) || record.photo?.size || 0,
      type: meta.type || record.photo?.type || "application/octet-stream",
    };
    const updated = {
      id,
      version: 2,
      encrypted: true,
      photo: stripEncryptedPayload(record.photo),
      thumb: stripEncryptedPayload(record.thumb),
      name: record.name,
      meta: await encryptText(key, JSON.stringify(cleanMeta), `meta:${id}`),
    };
    const written = await idbWriteStoresIfPresent("photos", id, [
      { store: "photos", value: updated },
      { store: "vaultIndex", value: vaultIndexEntry(updated) },
      { store: "vaultThumbs", value: vaultThumbEntry(updated) },
    ]);
    if (written) migrated++;
   } catch (error) {
    // One corrupt/full record must not stop the rest; flag stays unset so
    // the next unlock retries only what is left.
    console.error("Vault metadata migration failed for one record", error);
    failed++;
   }
  }
  if (!failed) await idbPut("kv", { k: "metaMigratedV2", at: Date.now() });
  if (migrated) invalidateVaultCache();
  return migrated;
}

async function derivePinBits(pin, saltHex, iterations = VAULT_KDF_ITERATIONS) {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits", "deriveKey"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: hexToBytes(saltHex), iterations, hash: "SHA-256" },
    material,
    256
  );
  return { material, bits: new Uint8Array(bits) };
}

async function hashPin(pin, saltHex, iterations = VAULT_KDF_ITERATIONS) {
  const { bits } = await derivePinBits(pin, saltHex, iterations);
  return bytesToHex(bits);
}

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function deriveVaultKey(pin, encSaltHex) {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: hexToBytes(encSaltHex),
      iterations: VAULT_KDF_ITERATIONS,
      hash: "SHA-256",
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptBytes(key, bytes, additionalData) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: new TextEncoder().encode(additionalData),
    },
    key,
    bytes
  );
  return { iv, ciphertext };
}

async function decryptBytes(key, payload, additionalData) {
  if (!payload?.iv || !payload?.ciphertext) throw new Error("Encrypted vault record is incomplete.");
  return crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: payload.iv,
      additionalData: new TextEncoder().encode(additionalData),
    },
    key,
    payload.ciphertext
  );
}

async function encryptBlob(key, blob, additionalData) {
  const encrypted = await encryptBytes(key, await blob.arrayBuffer(), additionalData);
  return { ...encrypted, type: blob.type || "application/octet-stream", size: blob.size };
}

async function decryptBlob(key, payload, additionalData) {
  const bytes = await decryptBytes(key, payload, additionalData);
  return new Blob([bytes], { type: payload.type || "application/octet-stream" });
}

async function encryptText(key, text, additionalData) {
  return encryptBytes(key, new TextEncoder().encode(text), additionalData);
}

async function decryptText(key, payload, additionalData) {
  return new TextDecoder().decode(await decryptBytes(key, payload, additionalData));
}

function dataUrlToBlob(dataUrl) {
  const [header, encoded = ""] = String(dataUrl).split(",", 2);
  const type = /data:([^;]+)/.exec(header)?.[1] || "image/jpeg";
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

async function makeThumbBlob(blob, maxDim = 240, existingBitmap = null) {
  const bitmap = existingBitmap || await decodeImageBlob(blob);
  try {
    const dims = cappedDimensions(bitmap.width, bitmap.height, maxDim);
    const canvas = document.createElement("canvas");
    canvas.width = dims.width;
    canvas.height = dims.height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#0B0B0F"; // glossy black behind transparent thumbnails, never white
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvasToBlobChecked(canvas, "image/jpeg", 0.78);
  } finally {
    if (!existingBitmap) bitmap.close?.();
  }
}

const vault = {
  unlocked: false,
  key: null,
  encSalt: null,
  lastActive: Date.now(),
  objectUrls: new Set(),
  viewerObjectUrl: null,
  viewerName: "vault-photo",
  photos: [],
  shown: PAGE_SIZE,
  migrating: false,
  renderGen: 0,
  indexLoaded: false,
  thumbUrls: new Map(),
  operation: null,
  seenEnterIds: new Set(),
};

// Any vault write invalidates the decrypted index cache; thumbnail object
// URLs are dropped per record and all of them on lock.
function invalidateVaultCache(id) {
  vault.indexLoaded = false;
  if (!id) {
    vault.thumbUrls.forEach((url) => { URL.revokeObjectURL(url); vault.objectUrls.delete(url); });
    vault.thumbUrls.clear();
  }
  if (id && vault.thumbUrls.has(id)) {
    const url = vault.thumbUrls.get(id);
    URL.revokeObjectURL(url);
    vault.objectUrls.delete(url);
    vault.thumbUrls.delete(id);
  }
}

function trackObjectUrl(url) {
  vault.objectUrls.add(url);
  return url;
}
function revokeTrackedObjectUrls() {
  vault.objectUrls.forEach((url) => URL.revokeObjectURL(url));
  vault.objectUrls.clear();
}

function vaultMsg(text, kind) {
  const el = $("vault-msg");
  el.textContent = text;
  el.className = "insight " + (kind || "");
}

function touchVaultActivity() {
  if (!vault.unlocked) return;
  if (currentView === "vault" || (currentView === "studio" && studio.fromVault && studio.bitmap)) {
    vault.lastActive = Date.now();
    vault.lockWarned = false;
  }
}

async function ensureEncryptionSalt(pinRecord) {
  if (pinRecord.encSalt) return pinRecord;
  const updated = {
    ...pinRecord,
    encSalt: bytesToHex(crypto.getRandomValues(new Uint8Array(16))),
    version: 2,
  };
  // Persist the salt before encrypting any record. If migration is interrupted,
  // the same key can be derived again and no record is orphaned.
  await idbPut("kv", updated);
  return updated;
}

async function encryptedRecordFromPlaintext(record, key) {
  if (!(record.blob instanceof Blob) || (record.blob.type && !record.blob.type.startsWith("image/"))) {
    throw new Error("Legacy vault record does not contain a valid image Blob.");
  }
  const photoBlob = record.blob;
  let thumbBlob;
  if (typeof record.thumb === "string") {
    thumbBlob = /^data:image\/[a-z0-9.+-]+;base64,/i.test(record.thumb) ? dataUrlToBlob(record.thumb) : await makeThumbBlob(photoBlob);
  } else if (record.thumb instanceof Blob && record.thumb.type.startsWith("image/")) {
    thumbBlob = record.thumb;
  } else if (!record.thumb) {
    thumbBlob = await makeThumbBlob(photoBlob);
  } else {
    thumbBlob = await makeThumbBlob(photoBlob);
  }
  const [photo, thumb, name, meta] = await Promise.all([
    encryptBlob(key, photoBlob, `photo:${record.id}`),
    encryptBlob(key, thumbBlob, `thumb:${record.id}`),
    encryptText(key, sanitizeFilename(record.name, "photo"), `name:${record.id}`),
    encryptText(key, JSON.stringify({ ...normalizePhotoMeta(record), added: record.added || Date.now(), size: photoBlob.size, type: photoBlob.type || "application/octet-stream" }), `meta:${record.id}`),
  ]);
  return {
    id: record.id,
    version: 2,
    encrypted: true,
    photo: stripEncryptedPayload(photo),
    thumb: stripEncryptedPayload(thumb),
    name,
    meta,
  };
}

async function migratePlaintextVaultRecords(key, deps = {}) {
  const getAll = deps.getAll || null;
  const put = deps.put || null;
  if (vault.migrating) return { migrated: 0, failed: 0 };
  vault.migrating = true;
  let migrated = 0;
  let failed = 0;
  try {
    // Stream by key so a large legacy vault never loads every photo at once.
    // Injected deps (tests) may still supply an in-memory record list.
    // Per-key streaming (B3): never hold every legacy blob in RAM at once.
    // Injected deps (tests) may supply an in-memory list; production reads
    // one record, encrypts it, writes it, then releases it before the next.
    const recordSource = getAll ? await getAll("photos") : null;
    const ids = recordSource ? recordSource.map((r) => r.id) : await idbGetAllKeys("photos");
    for (const id of ids) {
      const record = recordSource ? recordSource.find((r) => r.id === id) : await idbGet("photos", id);
      if (!record) continue;
      if (record.encrypted && record.version === 2) continue;
      try {
        const encrypted = await encryptedRecordFromPlaintext(record, key);
        if (put) await put("photos", encrypted);
        else await putVaultRecord(encrypted, { internal: true, ifPresent: true });
        migrated++;
      } catch (error) {
        // Leave the original record untouched. A later unlock can retry.
        console.error("Vault migration failed for one record", error);
        failed++;
      }
    }
  } finally {
    vault.migrating = false;
  }
  return { migrated, failed };
}

function lockoutDelayMs(failedAttempts) {
  if (failedAttempts < 3) return 0;
  return Math.min(15 * 60 * 1000, 30000 * 2 ** (failedAttempts - 3));
}

/* Break-in report (free clean-room equivalent of paid vault alerts):
   timestamps of failed PIN attempts only — never the typed PIN, no photo. */
const INTRUDER_LOG_KEY = "intruder-log";
const INTRUDER_LOG_CAP = 20;
async function recordIntruderAttempt(now = Date.now()) {
  const existing = await idbGet("kv", INTRUDER_LOG_KEY).catch(() => null);
  const attempts = Array.isArray(existing?.attempts) ? existing.attempts.filter(Number.isFinite) : [];
  attempts.push(now);
  await idbPut("kv", { k: INTRUDER_LOG_KEY, attempts: attempts.slice(-INTRUDER_LOG_CAP) });
}
async function readIntruderLog() {
  const existing = await idbGet("kv", INTRUDER_LOG_KEY).catch(() => null);
  return Array.isArray(existing?.attempts) ? existing.attempts.filter(Number.isFinite) : [];
}

function bindVaultEvents() {
  $("pin-create-btn").addEventListener("click", async (event) => {
    const pin = $("pin-new").value.trim();
    const repeat = $("pin-repeat").value.trim();
    if (!/^\d{6,12}$/.test(pin)) {
      vaultMsg("New PIN must be 6–12 digits.", "err");
      return;
    }
    if (pin !== repeat) {
      vaultMsg("PINs don't match — try again.", "err");
      return;
    }
    const button = event.currentTarget;
    setBusy(button, true, "Creating…");
    try {
      // Admin lock + existence re-check: a second tab still showing the
      // setup form must never overwrite the PIN another tab just created.
      const record = await withVaultAdminLock(async () => {
        const existing = await idbGet("kv", "pin");
        if (existing) return null;
        const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
        const encSalt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
        const hash = await hashPin(pin, salt);
        const created = { k: "pin", salt, encSalt, hash, verifierIterations: VAULT_KDF_ITERATIONS, version: 2, failedAttempts: 0, lockedUntil: 0 };
        await idbPut("kv", created);
        return created;
      });
      $("pin-new").value = "";
      $("pin-repeat").value = "";
      if (!record) {
        await refreshVaultGate();
        vaultMsg("A vault already exists (it may have been created in another tab). Enter its PIN to unlock.", "err");
        return;
      }
      broadcastSync("vault-replaced", { kind: "create" });
      vaultMsg("Encrypted vault created 🔒", "ok");
      await unlockVault(pin, record);
    } catch (error) {
      console.error(error);
      vaultMsg(storageErrorMessage(error, "Could not create the vault on this device."), "err");
    } finally {
      setBusy(button, false);
    }
  });

  $("pin-unlock-btn").addEventListener("click", async (event) => {
    const pin = $("pin-enter").value.trim();
    if (!/^\d{4,12}$/.test(pin)) {
      vaultMsg("Enter your PIN.", "err");
      return;
    }
    const button = event.currentTarget;
    setBusy(button, true, "Decrypting…");
    try {
      // Admin lock serializes PIN verification across tabs so parallel
      // guesses cannot clobber the lockout counter or verifier upgrade.
      const outcome = await withVaultAdminLock(async () => {
      let record = await idbGet("kv", "pin");
      if (!record) return { error: "No vault yet — create one first." };
      const now = Date.now();
      if (record.lockedUntil && record.lockedUntil > now) {
        const seconds = Math.ceil((record.lockedUntil - now) / 1000);
        return { error: `Too many wrong attempts. Try again in ${seconds} seconds.` };
      }
      const hash = await hashPin(pin, record.salt, record.verifierIterations || 150000);
      if (!timingSafeEqual(hash, record.hash)) {
        const failedAttempts = Number(record.failedAttempts || 0) + 1;
        const delay = lockoutDelayMs(failedAttempts);
        record = {
          ...record,
          failedAttempts,
          lockedUntil: delay ? Date.now() + delay : 0,
        };
        await idbPut("kv", record).catch(() => {});
        await recordIntruderAttempt().catch(() => {});
        return { error: delay
          ? `Wrong PIN. Vault locked for ${Math.ceil(delay / 1000)} seconds.`
          : "Wrong PIN." };
      }
      record = await ensureEncryptionSalt(record);
      if ((record.verifierIterations || 150000) < VAULT_KDF_ITERATIONS) {
        record = { ...record, hash: await hashPin(pin, record.salt), verifierIterations: VAULT_KDF_ITERATIONS };
        await idbPut("kv", record);
      }
      if (record.failedAttempts || record.lockedUntil) {
        record = { ...record, failedAttempts: 0, lockedUntil: 0 };
        await idbPut("kv", record);
      }
      return { record };
      });
      $("pin-enter").value = "";
      if (outcome.error) {
        vaultMsg(outcome.error, "err");
        if (/No vault yet/.test(outcome.error)) await refreshVaultGate();
        return;
      }
      await unlockVault(pin, outcome.record);
      const intruderAttempts = await readIntruderLog();
      if (intruderAttempts.length) {
        toast(`🚨 Break-in report: ${intruderAttempts.length} failed PIN attempt${intruderAttempts.length === 1 ? "" : "s"} recorded. See Settings to review or clear.`, "error");
      }
    } catch (error) {
      console.error(error);
      vaultMsg(storageErrorMessage(error, "Could not unlock the vault. Your stored photos were not changed."), "err");
    } finally {
      setBusy(button, false);
    }
  });

  $("pin-enter").addEventListener("keydown", (event) => {
    if (event.key === "Enter") $("pin-unlock-btn").click();
  });
  $("pin-repeat").addEventListener("keydown", (event) => {
    if (event.key === "Enter") $("pin-create-btn").click();
  });

  const openVaultPicker = () => { window.__arjChooserPendingUntil = Date.now() + 5 * 60 * 1000; $("vault-file").click(); };
  $("vault-add-btn").addEventListener("click", openVaultPicker);
  $("vault-empty-add").addEventListener("click", openVaultPicker);
  window.addEventListener("focus", () => { window.__arjChooserPendingUntil = 0; });
  $("vault-file").addEventListener("change", async (event) => {
    window.__arjChooserPendingUntil = 0;
    const files = [...event.target.files].filter((file) => file.type.startsWith("image/"));
    event.target.value = "";
    if (!files.length) return;
    if (!vault.unlocked || !vault.key) {
      toast("Unlock the Vault first 🔐", "error");
      return;
    }
    toast(`Encrypting ${files.length} photo${files.length > 1 ? "s" : ""}…`);
    let ok = 0;
    const failures = [];
    for (const file of files) {
      try {
        await vaultAddBlob(file, file.name.replace(/\.[^.]+$/, ""));
        ok++;
      } catch (error) {
        console.error(error);
        failures.push({ name: file.name, error });
      }
    }
    await renderVaultGrid();
    if (failures.length) toast(`${ok} encrypted, ${failures.length} failed (first: “${failures[0].name}”). ${storageErrorMessage(failures[0].error, "The image may be unsupported.")}`, "error");
    else if (ok) toast(`${ok} photo${ok > 1 ? "s" : ""} encrypted in the vault 🔐`, "success");
  });

  $("vault-lock-btn").addEventListener("click", async () => {
    if (studio.fromVault && studio.bitmap && studioIsDirty()
      && !(await askConfirm("You have unsaved edits to a Vault photo in Studio. Locking clears that decrypted photo and discards the edits. Lock anyway?"))) return;
    lockVault("Vault locked 🔒");
  });
  $("viewer-back").addEventListener("click", () => closeModal("viewer-modal"));
  $("viewer-close").addEventListener("click", () => closeModal("viewer-modal"));
  $("viewer-export-btn").addEventListener("click", exportViewerPhoto);
  $("viewer-share-btn").addEventListener("click", (event) => exportViewerPhoto(event, true));
  $("viewer-delete-btn").addEventListener("click", deleteViewerPhoto);
  $("viewer-favorite-btn").addEventListener("click", toggleViewerFavorite);
  $("viewer-tags-btn")?.addEventListener("click", () => editViewerMetaList("tags"));
  $("viewer-albums-btn")?.addEventListener("click", () => editViewerMetaList("albums"));
  $("viewer-original-btn").addEventListener("click", async () => { if (!viewer.photo) return; const photo = viewer.photo, source = viewer.source, epoch = vault.lockEpoch || 0; if (!(await askConfirm("Export the original file? It may contain GPS and device metadata.")) ) return; if (source === "vault" && (epoch !== (vault.lockEpoch || 0) || !vault.unlocked)) { toast("Vault locked, so the original was not exported.", "error"); return; } const saved = await download(await viewerBlob(photo, source), photo.name); if (!saved) toast("Original could not be saved on this device.", "error"); });
  $("viewer-zoom-btn").addEventListener("click", (event) => { const img = $("viewer-img"); const zoomed = img.classList.toggle("zoomed"); event.currentTarget.setAttribute("aria-pressed", String(zoomed)); });
  $("viewer-img").addEventListener("click", () => $("viewer-zoom-btn").click());
  $("vault-change-pin-btn").addEventListener("click", openPinChangeModal);
  $("pin-change-submit").addEventListener("click", changeVaultPin);
  const closePinChange = (options = {}) => {
    $("pin-change-current").value = ""; $("pin-change-new").value = ""; $("pin-change-repeat").value = "";
    closeModal("pin-change-modal", options);
    return true;
  };
  modalGuards["pin-change-modal"] = closePinChange;
  ["pin-change-back", "pin-change-close", "pin-change-cancel"].forEach((id) => $(id).addEventListener("click", () => closePinChange()));
  $("viewer-prev-btn").addEventListener("click", () => { const i = viewer.list.findIndex((item) => item.id === viewer.photo?.id); if (i > 0) openPhotoViewer(viewer.source, viewer.list[i - 1], viewer.list); });
  $("viewer-next-btn").addEventListener("click", () => { const i = viewer.list.findIndex((item) => item.id === viewer.photo?.id); if (i >= 0 && i < viewer.list.length - 1) openPhotoViewer(viewer.source, viewer.list[i + 1], viewer.list); });
  $("viewer-edit-btn").addEventListener("click", async () => { if (!viewer.photo) return; const photo = viewer.photo; const fromVault = viewer.source === "vault"; const epoch = vault.lockEpoch || 0; const blob = await viewerBlob(photo, viewer.source); if (fromVault && (epoch !== (vault.lockEpoch || 0) || !vault.unlocked)) { toast("Vault locked, so the photo was not opened in Studio.", "error"); return; } closeModal("viewer-modal", { force: true }); switchView("studio"); await loadStudioFile(new File([blob], photo.name + extensionForType(blob.type), { type: blob.type }), { fromVault, vaultId: fromVault ? photo.id : null, libraryId: fromVault ? null : photo.id, lockEpoch: epoch }); });
  let vaultSearchTimer = null;
  $("vault-search").addEventListener("input", () => { clearTimeout(vaultSearchTimer); vaultSearchTimer = setTimeout(() => { vault.shown = PAGE_SIZE; renderVaultGrid(); }, 160); });
  ["vault-filter", "vault-album-filter", "vault-sort"].forEach((id) => $(id).addEventListener("change", () => { vault.shown = PAGE_SIZE; renderVaultGrid(); }));
  $("vault-more-btn").addEventListener("click", () => { vault.shown += PAGE_SIZE; renderVaultGrid(); });
  $("vault-backup-btn").addEventListener("click", () => exportVaultBackup().catch((error) => { if (error.name !== "AbortError") toast(error.message, "error"); }));
  $("vault-restore-btn").addEventListener("click", () => $("vault-backup-file").click());
  $("vault-gate-restore-btn")?.addEventListener("click", () => $("vault-backup-file").click());
  $("vault-backup-file").addEventListener("change", async (event) => { const file = event.target.files[0]; event.target.value = ""; if (file) restoreVaultBackup(file).catch((error) => toast(error.message || "Could not restore backup.", "error")); });

  ["pointerdown", "keydown", "touchstart"].forEach((eventName) =>
    window.addEventListener(eventName, touchVaultActivity, { passive: true })
  );
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && vault.unlocked) {
      // A native file/share chooser hides the page but is not backgrounding:
      // locking then would discard the selection the user is about to make.
      if (window.__arjChooserPendingUntil && Date.now() < window.__arjChooserPendingUntil) return;
      lockVault("Vault locked because the app went to the background 🔒", { broadcast: false });
    }
  });
  let autoLockTimer = null;
  const startAutoLockTimer = () => {
    if (autoLockTimer !== null) return;
    autoLockTimer = setInterval(autoLockTick, 15000);
  };
  window.addEventListener("pagehide", () => {
    if (autoLockTimer !== null) { clearInterval(autoLockTimer); autoLockTimer = null; }
    if (vault.unlocked) lockVault("Vault locked 🔒", { broadcast: false });
  });
  window.addEventListener("pageshow", startAutoLockTimer);
  function autoLockTick() {
    if (!vault.unlocked || vault.operation) return;
    const minutes = Math.min(60, Math.max(1, Number(safeStorageGet("ag-autolock") || 5)));
    const idleMs = Date.now() - vault.lastActive;
    const limitMs = minutes * 60 * 1000;
    if (idleMs > limitMs) {
      lockVault(`Vault auto-locked after ${minutes} min of inactivity 🔒`);
    } else if (limitMs - idleMs < 60000 && !vault.lockWarned) {
      vault.lockWarned = true;
      toast(studio.fromVault && studio.bitmap && studioIsDirty()
        ? "Vault locks in under a minute and will clear your unsaved Studio edit. Save or export it now, or keep editing to stay unlocked."
        : "Vault will auto-lock in under a minute. Interact with the Vault to stay unlocked.");
    }
  }
  startAutoLockTimer();
}

async function unlockVault(pin, pinRecord) {
  const startEpoch = vault.lockEpoch || 0;
  await recoverVaultJournal();
  const fresh = await idbGet("kv", "pin");
  if (pinRecord && fresh && (fresh.encSalt !== pinRecord.encSalt || fresh.hash !== pinRecord.hash)) {
    // Recovery finished another tab's PIN change/restore while we waited:
    // the PIN just verified no longer matches the vault generation.
    throw new Error("Vault changed in another tab. Unlock with the current PIN.");
  }
  const record = pinRecord || await ensureEncryptionSalt(fresh);
  vault.key = await deriveVaultKey(pin, record.encSalt);
  vault.encSalt = record.encSalt;
  vault.unlocked = true;
  vault.lastActive = Date.now();
  // Shared data lock: migration/backfill cannot interleave with another
  // tab's PIN change/restore, and the epoch check catches a replacement
  // that finished while this tab was deriving its key.
  let migration;
  try {
  migration = await withVaultDataLock("shared", async () => {
    if ((vault.lockEpoch || 0) !== startEpoch || !vault.unlocked) throw new Error("Vault was locked while unlocking.");
    await assertVaultEpoch();
    const result = await migratePlaintextVaultRecords(vault.key);
    await ensureVaultIndex();
    await migrateVaultMetadata(vault.key).catch((error) => console.error("Vault metadata migration deferred", error));
    return result;
  });
  } catch (error) { lockVault("Vault unlock did not finish, so it stayed locked 🔒"); throw error; }
  if ((vault.lockEpoch || 0) !== startEpoch || !vault.unlocked) return; // locked mid-unlock: stay locked
  $("vault-setup").hidden = true;
  $("vault-unlock").hidden = true;
  $("vault-gate").hidden = true;
  $("vault-open").hidden = false;
  await renderVaultGrid();
  if (migration.failed) {
    toast("Vault unlocked, but some older photos could not be encrypted yet. They were left unchanged.", "error");
  } else if (migration.migrated) {
    toast(`Vault unlocked and ${migration.migrated} older photo${migration.migrated === 1 ? "" : "s"} encrypted 🔓`, "success");
  } else {
    toast("Vault unlocked 🔓", "success");
  }
}

function clearViewerImage() {
  const img = $("viewer-img");
  if (img) {
    img.removeAttribute("src");
    img.dataset.id = "";
  }
  if (vault.viewerObjectUrl) {
    URL.revokeObjectURL(vault.viewerObjectUrl);
    vault.objectUrls.delete(vault.viewerObjectUrl);
    vault.viewerObjectUrl = null;
  }
  vault.viewerName = "vault-photo";
  if (viewer.objectUrl && viewer.source !== "vault") URL.revokeObjectURL(viewer.objectUrl);
  viewer.objectUrl = null;
  $("viewer-name").textContent = "Photo"; $("viewer-info").textContent = "";
}


/* ================= cross-tab coordination =================
   Tabs share one IndexedDB/localStorage origin, so one tab must never
   clobber or resurrect another tab's work:
   - BroadcastChannel (storage-event fallback) announces lock, vault/library
     changes, vault replacement (PIN create/change/restore), and settings.
     Locking in one tab clears decrypted material, viewer, and Studio in
     every other tab; a replacement locks other tabs outright.
   - Web Locks serialize PIN-record administration across tabs and keep
     vault mutations (shared) out of a PIN change/restore (exclusive), so a
     photo added mid-replacement cannot be deleted by the commit or left
     encrypted under the old key. Where Web Locks are unavailable, the
     epoch check below plus broadcasts still narrow the race. */
const TAB_ID = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
let syncChannel = null;
function broadcastSync(type, detail = {}) {
  const message = { type, detail, tab: TAB_ID, at: Date.now(), mid: `${TAB_ID}:${Date.now()}:${Math.random()}` };
  try { syncChannel?.postMessage(message); } catch {}
  // Storage-event fallback for engines without BroadcastChannel. The value
  // carries no photo data, only the event type and affected record ids.
  safeStorageSet("ag-sync", JSON.stringify(message));
}
const seenSyncIds = new Set();
function handleSyncMessage(message) {
  if (!message || message.tab === TAB_ID) return;
  // BroadcastChannel + storage fallback can both deliver: handle once.
  if (message.mid) { if (seenSyncIds.has(message.mid)) return; seenSyncIds.add(message.mid); if (seenSyncIds.size > 200) seenSyncIds.clear(), seenSyncIds.add(message.mid); }
  const detail = message.detail || {};
  if (message.type === "vault-lock") {
    if (vault.unlocked) lockVault("Vault locked in another tab 🔒", { broadcast: false });
  } else if (message.type === "vault-replaced") {
    // PIN created/changed or backup restored elsewhere: any key held here
    // is stale. Lock, then show the correct gate for the new state.
    lockVault("Vault changed in another tab. Unlock with the current PIN 🔒", { broadcast: false });
    refreshVaultGate().catch(() => {});
  } else if (message.type === "vault-changed") {
    invalidateVaultCache(detail.id);
    const deleted = detail.deletedIds || [];
    if (viewer.source === "vault" && deleted.includes(viewer.photo?.id)) {
      viewer.photo = null; viewer.list = [];
      if (openModalId === "viewer-modal") closeModal("viewer-modal", { force: true });
      else clearViewerImage();
      toast("That Vault photo was deleted in another tab.", "error");
    }
    if (studio.fromVault && deleted.includes(studio.vaultId)) clearStudioPhoto({ keepView: currentView !== "studio" });
    if (vault.unlocked) renderVaultGrid().catch((error) => console.error(error));
  } else if (message.type === "library-changed") {
    library.loaded = false;
    (detail.deletedIds || []).forEach((id) => { libraryDropThumbUrl(id); library.selected.delete(id); });
    if (viewer.source === "library" && (detail.deletedIds || []).includes(viewer.photo?.id)) {
      viewer.photo = null; viewer.list = [];
      if (openModalId === "viewer-modal") closeModal("viewer-modal", { force: true });
      else clearViewerImage();
      toast("That Library photo was deleted in another tab.", "error");
    }
    if ((detail.deletedIds || []).includes(studio.libraryId)) clearStudioPhoto({ keepView: currentView !== "studio" });
    renderLibrary({ reload: true }).catch((error) => console.error(error));
  } else if (message.type === "settings-changed") {
    $("export-quality").value = safeStorageGet("ag-quality") || 92;
    if (openModalId !== "settings-modal") {
      $("library-sort").value = safeStorageGet("ag-sort") || "newest";
      renderLibrary().catch((error) => console.error(error));
    }
  }
}
function bindCrossTabSync() {
  try {
    if ("BroadcastChannel" in window) {
      syncChannel = new BroadcastChannel("arjogallery-sync");
      syncChannel.addEventListener("message", (event) => handleSyncMessage(event.data));
    }
  } catch { syncChannel = null; }
  window.addEventListener("storage", (event) => {
    if (event.key !== "ag-sync" || !event.newValue) return;
    try { handleSyncMessage(JSON.parse(event.newValue)); } catch {}
  });
}
async function withWebLock(name, mode, fn) {
  if (navigator.locks?.request) {
    try { return await navigator.locks.request(name, { mode }, fn); }
    catch (error) {
      // A lock request failure must not silently run unserialized work that
      // already started; only fall back when the lock never engaged.
      if (error?.name === "NotSupportedError") return fn();
      throw error;
    }
  }
  return fn();
}
const withVaultAdminLock = (fn) => withWebLock("arjogallery-vault-admin", "exclusive", fn);
const withVaultDataLock = (mode, fn) => withWebLock("arjogallery-vault-data", mode, fn);
/* Epoch guard: the encSalt captured at unlock identifies the PIN generation
   this tab's key belongs to. If another tab changed/restored the vault, a
   queued mutation must fail and lock instead of writing old-key records. */
async function assertVaultEpoch(expectedEncSalt) {
  const record = await idbGet("kv", "pin").catch(() => null);
  const expected = expectedEncSalt || vault.encSalt;
  if (!record || !expected || record.encSalt !== expected) {
    lockVault("Vault changed in another tab. Unlock with the current PIN 🔒", { broadcast: false });
    throw new Error("Vault changed in another tab, so this change was not saved. Unlock with the current PIN and try again.");
  }
}
async function refreshVaultGate() {
  if (vault.unlocked) return;
  let pinRec = null;
  try { pinRec = await idbGet("kv", "pin"); }
  catch (error) {
    $("vault-setup").hidden = true;
    $("vault-unlock").hidden = false;
    vaultMsg(storageErrorMessage(error, "Vault storage could not be read. Your photos were not changed."), "err");
    return;
  }
  $("vault-setup").hidden = Boolean(pinRec);
  $("vault-unlock").hidden = !pinRec;
  if (pinRec?.lockedUntil && pinRec.lockedUntil > Date.now()) {
    vaultMsg(`Too many wrong attempts. Try again in ${Math.ceil((pinRec.lockedUntil - Date.now()) / 1000)} seconds.`, "err");
  }
}

function lockVault(msg, options = {}) { vault.lockEpoch=(vault.lockEpoch||0)+1;
  // B1: never clearShared on lock: opening the share chooser hides the page,
  // which locks the Vault; deleting cacheDir/shared then breaks the receiver.
  // Native prune on launch / before next share (10 min) bounds decrypted copies.
  const wasUnlocked = vault.unlocked;
  vault.unlocked = false;
  vault.key = null;
  vault.encSalt = null;
  vault.lockWarned = false;
  // A decrypted Vault photo open in Studio must not survive locking:
  // bitmap, preview caches, preset thumbnails, caption, and history go.
  if (studio.fromVault && studio.bitmap) clearStudioPhoto({ keepView: currentView !== "studio" });
  ["pin-change-current", "pin-change-new", "pin-change-repeat"].forEach((id) => { const el = $(id); if (el) el.value = ""; });
  if (openModalId === "pin-change-modal") closeModal("pin-change-modal", { force: true });
  vault.renderGen++;
  vault.photos = [];
  vault.indexLoaded = false;
  vault.thumbUrls.clear(); // URLs themselves are revoked just below
  if (viewer.source === "vault") { viewer.photo = null; viewer.list = []; }
  const search = $("vault-search");
  if (search) search.value = "";
  revokeTrackedObjectUrls();
  $("vault-grid").replaceChildren();
  $("vault-count").textContent = "0 photos";
  $("vault-open").hidden = true;
  $("vault-gate").hidden = false;
  $("vault-setup").hidden = true;
  $("vault-unlock").hidden = false;
  $("pin-enter").value = "";
  vaultMsg(msg || "", "ok");
  if (openModalId === "viewer-modal" && viewer.source === "vault") closeModal("viewer-modal", { force: true });
  else if (viewer.source === "vault") clearViewerImage();
  window.__arjSecurityLocked = true;
  const albumFilter = $("vault-album-filter");
  if (albumFilter) { albumFilter.replaceChildren(new Option("All albums", "")); albumFilter.dataset.albumSignature = ""; }
  if (openModalId === "settings-modal") closeModal("settings-modal", { force: true });
  if (wasUnlocked && options.broadcast !== false) broadcastSync("vault-lock");
}

async function vaultAddBlob(blob, name) {
  assertVaultIdle();
  if (!vault.unlocked || !vault.key) throw new Error("Unlock the Vault first.");
  if (!(blob instanceof Blob) || !blob.type.startsWith("image/")) {
    throw new Error("Only image files can be added to the Vault.");
  }
  if (blob.size > MAX_IMAGE_BYTES) throw new Error("This image file is larger than 100 MB and was not added to the Vault.");
  const capturedKey = vault.key, capturedEpoch = vault.encSalt;
  const id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  const thumbBlob = await makeThumbBlob(blob);
  const [photo, thumb, encryptedName, meta] = await Promise.all([
    encryptBlob(capturedKey, blob, `photo:${id}`),
    encryptBlob(capturedKey, thumbBlob, `thumb:${id}`),
    encryptText(capturedKey, sanitizeFilename(name, "photo"), `name:${id}`),
    encryptText(capturedKey, JSON.stringify({ ...normalizePhotoMeta(), added: Date.now(), size: blob.size, type: blob.type || "application/octet-stream" }), `meta:${id}`),
  ]);
  await putVaultRecord({
    id,
    version: 2,
    encrypted: true,
    photo: stripEncryptedPayload(photo),
    thumb: stripEncryptedPayload(thumb),
    name: encryptedName,
    meta,
  }, { epoch: capturedEpoch });
}

async function decryptRecordName(record, key = vault.key, strict = false) {
  if (!record.encrypted) return sanitizeFilename(record.name, "photo");
  try { return sanitizeFilename(await decryptText(key, record.name, `name:${record.id}`), "photo"); }
  catch (error) { if (strict) throw error; return "photo"; }
}
async function decryptRecordMeta(record, key = vault.key, strict = false) {
  if (!record.encrypted || !record.meta) return normalizePhotoMeta(record);
  try { const parsed = JSON.parse(await decryptText(key, record.meta, `meta:${record.id}`)); return { ...normalizePhotoMeta(parsed), added: Number(parsed.added) || record.added || 0, size: Number(parsed.size) || record.photo?.size || 0, type: parsed.type || record.photo?.type || "application/octet-stream" }; }
  catch (error) { if (strict) throw error; return normalizePhotoMeta(); }
}
async function saveVaultMeta(recordOrId, meta) {
  assertVaultIdle();
  const clean = normalizePhotoMeta(meta);
  const id = typeof recordOrId === "string" ? recordOrId : recordOrId.id;
  const record = await idbGet("photos", id);
  if (!record?.encrypted) throw new Error("Vault photo was not found.");
  invalidateVaultCache(id);
  const capturedKey = vault.key, capturedEpoch = vault.encSalt;
  const previous = await decryptRecordMeta(record);
  const encryptedMeta = await encryptText(capturedKey, JSON.stringify({ ...clean, added: previous.added || 0, size: previous.size || 0, type: previous.type || "application/octet-stream" }), `meta:${id}`);
  let updated = null;
  await withVaultDataLock("shared", async () => {
    await assertVaultEpoch(capturedEpoch);
    const fresh = await idbGet("photos", id);
    if (!fresh?.encrypted) throw new Error("Vault photo was not found. It may have been deleted in another tab.");
    updated = { ...fresh, meta: encryptedMeta };
    const written = await idbWriteStoresIfPresent("photos", id, [
      { store: "photos", value: updated },
      { store: "vaultIndex", value: vaultIndexEntry(updated) },
    ]);
    if (!written) throw new Error("Vault photo was not found. It may have been deleted in another tab.");
    broadcastSync("vault-changed", { id });
  });
  return { ...vaultIndexEntry(updated), name: await decryptRecordName(updated), meta: { ...clean, added: previous.added || 0, size: previous.size || 0, type: previous.type }, added: previous.added || 0, size: previous.size || 0, type: previous.type };
}
async function renderVaultGrid() {
  const grid = $("vault-grid");
  const gen = ++vault.renderGen;
  if (!vault.unlocked || !vault.key) { grid.replaceChildren(); return; }
  // The decrypted index and thumbnail object URLs are cached while unlocked.
  // Search, filter, sort, and "Show more" used to re-read the index,
  // re-decrypt every name/meta, and re-decrypt the whole page of thumbnails
  // on each keystroke; now only a vault write or lock invalidates the cache.
  if (!vault.indexLoaded) {
    // Index store only: encrypted name/meta + sizes. Photo and thumbnail
    // ciphertext stay in their stores until a page or a photo is opened.
    let entries;
    try {
      entries = (await idbGetAll("vaultIndex")).filter((entry) => entry && typeof entry.id === "string" && entry.id && entry.encrypted);
    } catch (error) {
      console.error(error);
      toast(storageErrorMessage(error, "Vault storage could not be read. Your photos were not changed."), "error");
      return;
    }
    if (gen !== vault.renderGen || !vault.unlocked) return;
    const photos = await mapLimit(entries, VAULT_PARALLEL, async (entry) => {
      const [meta, name] = await Promise.all([decryptRecordMeta(entry), decryptRecordName(entry)]);
      return { ...entry, added: meta.added || 0, name, meta, size: meta.size || 0, type: meta.type || "application/octet-stream" };
    });
    if (gen !== vault.renderGen || !vault.unlocked) { vault.photos = []; return; }
    vault.photos = photos;
    vault.indexLoaded = true;
  }
  const albumSelect = $("vault-album-filter");
  refreshAlbumSelect(albumSelect, cleanStringList(vault.photos.flatMap((photo) => photo.meta.albums), 200));
  const photos = filterSortPhotos(vault.photos, { query: $("vault-search").value, filter: $("vault-filter").value, album: albumSelect.value, sort: $("vault-sort").value, includeHidden: true });
  const pagePhotos = photos.slice(0, vault.shown);
  // Fetch and decrypt only thumbnails that are not already cached, with
  // bounded parallelism so a 120-photo page cannot spike memory.
  const missing = pagePhotos.filter((photo) => !vault.thumbUrls.has(photo.id));
  if (missing.length) {
    const thumbResults = await mapLimit(missing, VAULT_PARALLEL, async (photo) => {
      try {
        const entry = await idbGet("vaultThumbs", photo.id);
        if (!entry?.thumb) throw new Error("Vault thumbnail is missing.");
        const thumbBlob = await decryptBlob(vault.key, entry.thumb, `thumb:${photo.id}`);
        return { id: photo.id, url: trackObjectUrl(URL.createObjectURL(new Blob([thumbBlob], { type: "image/jpeg" }))) };
      } catch {
        // Placeholder cell + toast report this; no console noise per record.
        return { id: photo.id, url: null };
      }
    });
    if (gen !== vault.renderGen || !vault.unlocked) {
      // Superseded or locked mid-decrypt: do not keep decrypted thumbnails.
      thumbResults.forEach(({ url }) => { if (url) { URL.revokeObjectURL(url); vault.objectUrls.delete(url); } });
      return;
    }
    thumbResults.forEach(({ id, url }) => { if (url) vault.thumbUrls.set(id, url); });
  }
  let rendered = 0;
  const fragment = document.createDocumentFragment();
  pagePhotos.forEach((photo, index) => {
    const url = vault.thumbUrls.get(photo.id);
    const li = document.createElement("li");
    const button = document.createElement("button"); button.type = "button"; button.className = "vault-cell";
    markCellEnter(button, index, photo.id, vault.seenEnterIds);
    // A corrupt/missing thumbnail must not hide the photo: render a labeled
    // placeholder cell so it can still be opened, exported, or deleted.
    button.setAttribute("aria-label", url ? `Open vault photo ${photo.name}` : `Open vault photo ${photo.name} (thumbnail unavailable)`);
    const img = document.createElement("img"); if (url) img.src = url; img.alt = url ? "" : "Thumbnail unavailable"; img.width = 360; img.height = 360;
    img.loading = index < 12 ? "eager" : "lazy"; img.decoding = "async";
    if (index >= 12) img.fetchPriority = "low";
    const label = document.createElement("span"); label.className = "cell-name"; label.textContent = `${photo.meta.favorite ? "★ " : ""}${photo.name}`;
    const date = document.createElement("span"); date.className = "cell-date"; date.textContent = safeDateText(photo.added);
    button.append(img, label, date);
    button.addEventListener("click", () => openPhotoViewer("vault", photo, photos));
    li.appendChild(button); fragment.appendChild(li); if (url) rendered++;
  });
  grid.replaceChildren(fragment);
  $("vault-empty").hidden = photos.length > 0;
  if (photos.length === 0) {
    $("vault-empty-text").textContent = vault.photos.length === 0
      ? "Your vault is ready. Add photos and they are encrypted on this device. Only your PIN can open them."
      : "No vault photos match this search or filter. Clear the search or choose All photos.";
    $("vault-empty-add").hidden = vault.photos.length > 0;
  }
  $("vault-toolbar").hidden = vault.photos.length === 0;
  $("vault-count").textContent = `${photos.length} photo${photos.length === 1 ? "" : "s"}`;
  $("vault-more-btn").hidden = photos.length <= vault.shown;
  const failedThumbs = pagePhotos.filter((photo) => !vault.thumbUrls.has(photo.id)).map((photo) => photo.id).sort().join(",");
  if (failedThumbs && vault.thumbToastKey !== failedThumbs) { vault.thumbToastKey = failedThumbs; toast("Some vault thumbnails could not be decrypted. Those photos are shown as placeholders and were left untouched.", "error"); }
  if (!failedThumbs) vault.thumbToastKey = "";
}
const viewer = { source: "library", photo: null, list: [], objectUrl: null, gen: 0 };
async function viewerBlob(photo, source = viewer.source) {
  if (source === "vault") {
    if (!vault.unlocked || !vault.key) throw new Error("Unlock the Vault first.");
    // Grid entries are index-only; load this one photo ciphertext on demand.
    const record = photo.photo ? photo : await idbGet("photos", photo.id);
    if (!record?.photo) throw new Error("Vault photo was not found.");
    const blob = await decryptBlob(vault.key, record.photo, `photo:${photo.id}`);
    // Stored payloads carry no plaintext type; the encrypted meta does.
    return blob.type && blob.type !== "application/octet-stream" ? blob : new Blob([blob], { type: photo.type || photo.meta?.type || "image/jpeg" });
  }
  if (photo.blob instanceof Blob) return photo.blob;
  const record = await idbGet("library", photo.id);
  if (!record?.blob) throw new Error("Library photo was not found.");
  return record.blob;
}
async function openPhotoViewer(source, photo, list = [photo]) {
  const epoch=vault.lockEpoch||0;
  const gen = ++viewer.gen;
  try {
    const blob = await viewerBlob(photo, source);
    if (gen !== viewer.gen) return; // a newer prev/next won; never show A while acting on B
    if (source==="vault" && (epoch!==(vault.lockEpoch||0) || !vault.unlocked)) return;
    viewer.source = source; viewer.photo = photo; viewer.list = list.length ? list : [photo];
    clearViewerImage();
    $("viewer-img").classList.remove("zoomed"); $("viewer-zoom-btn").setAttribute("aria-pressed", "false");
    viewer.objectUrl = URL.createObjectURL(blob);
    if (source === "vault") { vault.viewerObjectUrl = trackObjectUrl(viewer.objectUrl); }
    const img = $("viewer-img"); img.src = viewer.objectUrl; img.alt = photo.name; img.dataset.id = photo.id;
    $("viewer-name").textContent = photo.name;
    const meta = normalizePhotoMeta(photo.meta || photo);
    $("viewer-favorite-btn").textContent = meta.favorite ? "★ Favorite" : "☆ Favorite";
    $("viewer-favorite-btn").setAttribute("aria-pressed", String(meta.favorite));
    const dims = photo.width && photo.height ? `${photo.width} × ${photo.height} px · ` : "";
    const index = viewer.list.findIndex((item) => item.id === photo.id);
    $("viewer-info").textContent = `${source === "vault" ? "Encrypted vault" : "Library"} · ${dims}${formatBytes(photo.size || blob.size)} · ${Number.isFinite(Number(photo.added)) && Number(photo.added) > 0 ? new Date(Number(photo.added)).toLocaleString("en-US") : "Unknown date"}${meta.albums.length ? " · Albums: " + meta.albums.join(", ") : ""}${meta.tags.length ? " · Tags: " + meta.tags.join(", ") : ""}${index >= 0 ? ` · ${index + 1} of ${viewer.list.length}` : ""}`;
    $("viewer-prev-btn").disabled = index <= 0;
    $("viewer-next-btn").disabled = index < 0 || index >= viewer.list.length - 1;
    $("viewer-back").textContent = source === "vault" ? "← Back to Vault" : "← Back to Library";
    $("viewer-modal").setAttribute("aria-label", source === "vault" ? "Vault photo viewer" : "Library photo viewer");
    openModal("viewer-modal"); touchVaultActivity();
  } catch (error) { console.error(error); toast("Could not open this photo.", "error"); }
}
let viewerOpBusy = false;
async function exportViewerPhoto(event, share = false) {
  if (!viewer.photo || viewerOpBusy) return;
  viewerOpBusy = true;
  const photo = viewer.photo, source = viewer.source, epoch = vault.lockEpoch || 0;
  const button = event.currentTarget; setBusy(button, true, "Cleaning…");
  try {
    const original = await viewerBlob(photo, source);
    const cleaned = await reencodeImageBlob(original, { preferredType: original.type === "image/png" ? "image/png" : "image/jpeg", quality: defaultExportQuality(), background: "#ffffff" });
    if (source === "vault" && (epoch !== (vault.lockEpoch || 0) || !vault.unlocked)) throw new Error("Vault locked, so the clean copy was not exported.");
    if (share) await shareBlob(cleaned.blob, `${photo.name}-arjogallery-clean`);
    else if (!(await download(cleaned.blob, `${photo.name}-arjogallery-clean`))) throw new Error("Export could not be saved on this device.");
    toast(cleaned.capped ? `Prepared metadata-clean copy at ${cleaned.width} × ${cleaned.height} px` : "Prepared metadata-clean copy", "success");
  } catch (error) { if (error.name !== "AbortError") toast(error.message || "Could not export a clean copy.", "error"); }
  finally { viewerOpBusy = false; setBusy(button, false); }
}
async function deleteViewerPhoto() {
  if (!viewer.photo) return;
  if (viewer.source === "vault") { try { assertVaultIdle(); } catch (error) { toast(error.message, "error"); return; } }
  if (!(await askConfirm(`Delete “${viewer.photo.name}” ${viewer.source === "vault" ? "from the vault" : "from the Library"}? This cannot be undone.`)) ) return;
  const source = viewer.source;
  const id = viewer.photo.id;
  try {
    if (source === "vault") await deleteVaultRecord(id);
    else {
      libraryDropThumbUrl(id);
      await idbWriteStores([{ store: "library", delete: id }, { store: "libraryIndex", delete: id }, { store: "libraryThumbs", delete: id }]);
      broadcastSync("library-changed", { deletedIds: [id] });
      if (studio.libraryId === id) clearStudioPhoto({ keepView: currentView !== "studio" });
    }
  } catch (error) {
    console.error(error);
    toast(storageErrorMessage(error, "Could not delete this photo. It was not removed."), "error");
    return;
  }
  library.selected.delete(id);
  viewer.photo = null; viewer.list = [];
  closeModal("viewer-modal", { force: true });
  if (source === "vault") await renderVaultGrid(); else await renderLibrary({ reload: true });
  document.querySelector(source === "vault" ? "#vault-grid .vault-cell" : "#library-grid .vault-cell")?.focus({ preventScroll: true });
  toast("Deleted", "success");
}
async function editViewerMetaList(key) {
  if (!viewer.photo) return;
  const meta = normalizePhotoMeta(viewer.photo.meta || viewer.photo);
  const value = await askTextEntry(key === "tags" ? "Tags (comma separated)" : "Albums (comma separated)",
    key === "tags" ? "Edit tags" : "Edit albums", { initial: meta[key].join(", ") });
  if (value === null) return;
  meta[key] = cleanStringList(value.split(",").map((item) => item.trim()).filter(Boolean));
  try {
    if (viewer.source === "vault") { viewer.photo = await saveVaultMeta(viewer.photo.id, meta); await renderVaultGrid(); }
    else { await updateLibraryPhotos([viewer.photo.id], () => ({ [key]: meta[key] })); viewer.photo = { ...viewer.photo, [key]: meta[key] }; }
    const at = viewer.list.findIndex((item) => item.id === viewer.photo.id);
    if (at >= 0) viewer.list[at] = viewer.photo;
    const infoMeta = normalizePhotoMeta(viewer.photo.meta || viewer.photo);
    $("viewer-info").textContent = `${viewer.source === "vault" ? "Encrypted vault" : "Library"} · ${formatBytes(viewer.photo.size || 0)}${infoMeta.albums.length ? " · Albums: " + infoMeta.albums.join(", ") : ""}${infoMeta.tags.length ? " · Tags: " + infoMeta.tags.join(", ") : ""}${at >= 0 ? ` · ${at + 1} of ${viewer.list.length}` : ""}`;
    toast(key === "tags" ? "Tags saved" : "Albums saved", "success");
  } catch (error) { toast(storageErrorMessage(error, "Could not save that change."), "error"); }
}
async function toggleViewerFavorite() {
  if (!viewer.photo) return;
  const meta = normalizePhotoMeta(viewer.photo.meta || viewer.photo); meta.favorite = !meta.favorite;
  try {
    if (viewer.source === "vault") {
      viewer.photo = await saveVaultMeta(viewer.photo.id, meta); await renderVaultGrid();
    } else {
      await updateLibraryPhotos([viewer.photo.id], () => ({ favorite: meta.favorite }));
      viewer.photo = { ...viewer.photo, favorite: meta.favorite };
    }
  } catch (error) {
    console.error(error);
    toast(storageErrorMessage(error, "Could not update this photo."), "error");
    return;
  }
  // Keep list/cache entries in sync (B7) so prev/next navigation and the
  // grid do not show the stale favorite state.
  const syncFavorite = (entry) => { if (entry && entry.id === viewer.photo.id) { if (entry.meta) entry.meta = { ...entry.meta, favorite: meta.favorite }; entry.favorite = meta.favorite; } };
  viewer.list.forEach(syncFavorite);
  vault.photos.forEach(syncFavorite);
  library.photos.forEach(syncFavorite);
  $("viewer-favorite-btn").textContent = meta.favorite ? "★ Favorite" : "☆ Favorite";
  $("viewer-favorite-btn").setAttribute("aria-pressed", String(meta.favorite));
}
function serializeEncryptedPayload(payload) {
  // Never export legacy plaintext type/size alongside ciphertext.
  return { iv: bytesToBase64(payload.iv), ciphertext: bytesToBase64(payload.ciphertext) };
}
function deserializeEncryptedPayload(payload) {
  return { iv: base64ToBytes(payload.iv), ciphertext: base64ToBytes(payload.ciphertext).buffer };
}
function openPinChangeModal() {
  if (!vault.unlocked || !vault.key) return;
  try { assertVaultIdle(); } catch (error) { toast(error.message, "error"); return; }
  $("pin-change-current").value = "";
  $("pin-change-new").value = "";
  $("pin-change-repeat").value = "";
  $("pin-change-msg").textContent = "";
  openModal("pin-change-modal");
}
async function changeVaultPin(event) {
  const button = event?.currentTarget || $("pin-change-submit");
  const msg = $("pin-change-msg");
  const current = $("pin-change-current").value.trim();
  const next = $("pin-change-new").value.trim();
  const repeat = $("pin-change-repeat").value.trim();
  const fail = (text) => { msg.textContent = text; msg.className = "insight err"; };
  if (!vault.unlocked || !vault.key) { fail("Unlock the Vault first."); return; }
  if (!/^\d{4,12}$/.test(current)) { fail("Enter your current PIN."); return; }
  if (!/^\d{6,12}$/.test(next)) { fail("New PIN must be 6–12 digits."); return; }
  if (next !== repeat) { fail("New PINs do not match."); return; }
  if (next === current) { fail("Choose a different PIN from the current one."); return; }
  setBusy(button, true, "Re-encrypting…");
  const wasUnlocked = vault.unlocked;
  try {
    // Verify + wrong-PIN counter inside admin lock: concurrent tabs cannot
    // lose counter increments or race lockout (D9).
    const pinCheck = await withVaultAdminLock(async () => {
      const pinRecord = await idbGet("kv", "pin");
      if (pinRecord?.lockedUntil && pinRecord.lockedUntil > Date.now()) return { locked: Math.ceil((pinRecord.lockedUntil - Date.now()) / 1000) };
      if (!pinRecord || !timingSafeEqual(await hashPin(current, pinRecord.salt, pinRecord.verifierIterations || 150000), pinRecord.hash)) {
        if (pinRecord) {
          const failedAttempts = Number(pinRecord.failedAttempts || 0) + 1;
          const delay = lockoutDelayMs(failedAttempts);
          await idbPut("kv", { ...pinRecord, failedAttempts, lockedUntil: delay ? Date.now() + delay : 0 }).catch(() => {});
          await recordIntruderAttempt().catch(() => {});
        }
        return { wrong: true };
      }
      return { ok: true };
    });
    if (pinCheck.locked) { fail(`Too many wrong attempts. Try again in ${pinCheck.locked} seconds.`); return; }
    if (!pinCheck.ok) { fail("Current PIN is incorrect."); return; }
    const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
    const encSalt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
    const newKey = await deriveVaultKey(next, encSalt);
    const oldKey = vault.key;
    // Exclusive across snapshot, verify, and journal commit: a photo added
    // in another tab mid-change waits, then fails its epoch check instead
    // of being deleted by the commit or stranded under the old key.
    await withVaultAdminLock(() => withVaultDataLock("exclusive", async () => {
    await assertVaultEpoch();
    const ids = [];
    for (const id of await idbGetAllKeys("photos")) {
      const record = await idbGet("photos", id);
      if (record) ids.push(id); // plaintext legacy included: commit deletes absent ids
    }
    // Verify every record decrypts with the current key before staging
    // anything, one record at a time (bounded memory).
    for (const id of ids) {
      const record = await idbGet("photos", id);
      if (!record?.encrypted) { try { await encryptedRecordFromPlaintext(record, newKey); } catch { throw new Error("One legacy Vault photo could not be migrated, so the PIN was not changed and no photo was removed."); } continue; }
      try {
        await Promise.all([
          decryptBlob(oldKey, record.photo, `photo:${id}`),
          decryptBlob(oldKey, record.thumb, `thumb:${id}`),
          decryptText(oldKey, record.name, `name:${id}`),
          record.meta ? decryptText(oldKey, record.meta, `meta:${id}`) : Promise.resolve(),
        ]);
      } catch {
        // Never skip a corrupt record: the commit would delete it. Stop
        // with the PIN unchanged so the record stays recoverable.
        throw new Error("One Vault photo could not be decrypted, so the PIN was not changed and no photo was removed. Export an encrypted backup, then check that photo.");
      }
    }
    const updatedPin = { k: "pin", salt, encSalt, hash: await hashPin(next, salt), verifierIterations: VAULT_KDF_ITERATIONS, version: 2, failedAttempts: 0, lockedUntil: 0 };
    await replaceVaultJournaled("pin-change", ids, updatedPin, async (id) => {
      const record = await idbGet("photos", id);
      if (!record?.encrypted) return encryptedRecordFromPlaintext(record, newKey);
      const [photoBlob, thumbBlob, name, meta] = await Promise.all([
        decryptBlob(oldKey, record.photo, `photo:${id}`),
        decryptBlob(oldKey, record.thumb, `thumb:${id}`),
        decryptRecordName(record, oldKey, true),
        decryptRecordMeta(record, oldKey, true),
      ]);
      const type = meta.type || record.photo?.type || photoBlob.type || "application/octet-stream";
      const [photo, thumb, encryptedName, encryptedMeta] = await Promise.all([
        encryptBlob(newKey, photoBlob, `photo:${id}`),
        encryptBlob(newKey, thumbBlob, `thumb:${id}`),
        encryptText(newKey, name, `name:${id}`),
        encryptText(newKey, JSON.stringify({ ...normalizePhotoMeta(meta), added: meta.added || record.added || Date.now(), size: meta.size || photoBlob.size, type }), `meta:${id}`),
      ]);
      return { id, version: 2, encrypted: true, photo: stripEncryptedPayload(photo), thumb: stripEncryptedPayload(thumb), name: encryptedName, meta: encryptedMeta };
    }, { locksHeld: true });
    }));
    await idbPut("kv", { k: "metaMigratedV2", at: Date.now() }).catch(() => {});
    $("pin-change-current").value = "";
    $("pin-change-new").value = "";
    $("pin-change-repeat").value = "";
    closeModal("pin-change-modal", { force: true });
    if (wasUnlocked && vault.unlocked) {
      vault.key = newKey;
      vault.encSalt = encSalt;
      vault.lastActive = Date.now();
      invalidateVaultCache();
      await renderVaultGrid();
      toast("Vault PIN changed and photos re-encrypted", "success");
    } else {
      // Locked while re-encrypting: do not resurrect the unlocked state.
      lockVault("Vault PIN changed. Unlock with the new PIN.");
    }
  } catch (error) {
    console.error(error);
    fail(/could not be decrypted|changed in another tab/.test(error.message || "")
      ? error.message
      : "PIN change stopped before finishing. The journal keeps the vault consistent: unlock with the old PIN, or relaunch the app to finish recovery, then try again.");
  } finally {
    setBusy(button, false);
  }
}
async function exportVaultBackup() {
  if (!vault.unlocked) return;
  assertVaultIdle();
  const operationToken = "backup:" + Date.now() + ":" + Math.random();
  vault.operation = operationToken;
  try {
  const pickerPath = !window.ArjNative?.saveStart && Boolean(window.showSaveFilePicker);
  if (!pickerPath && !(await askConfirm("Export an encrypted vault backup? Anyone with the backup can try PINs offline, so store it securely and use a long PIN.")) ) return;
  // Shared data lock + epoch for the whole export (Qwen M1): a PIN change
  // in another tab can no longer interleave and produce a mixed-generation
  // backup, and plaintext migration runs inside the same lock instead of
  // bypassing it through the internal write path.
  const capturedKey = vault.key;
  await withVaultDataLock("exclusive", async () => {
    await assertVaultEpoch();
    if (!vault.unlocked || vault.key !== capturedKey) throw new Error("Vault locked during backup, so no backup was exported.");
    const pin = await idbGet("kv", "pin");
    if (!pin?.salt || !pin?.encSalt || !pin?.hash) throw new Error("Vault PIN material is missing, so no backup was exported. Your photos were not changed.");
    if (pin.encSalt !== vault.encSalt) throw new Error("Vault changed in another tab, so no backup was exported. Unlock with the current PIN and try again.");
    const mig = await migratePlaintextVaultRecords(vault.key);
    if (mig.failed) throw new Error("A legacy Vault photo could not be encrypted, so no backup was exported. Nothing was changed.");
    await assertVaultEpoch();
    const ids = await idbGetAllKeys("photos");
    if (ids.length > 5000) throw new Error("This vault has more than 5,000 photos, so a single backup would not be restorable. Nothing was exported.");
    const header = `{"app":"ARJO Gallery","kind":"encrypted-vault-backup","version":1,"exportedAt":${JSON.stringify(new Date().toISOString())},"pin":${JSON.stringify({ salt: pin.salt, encSalt: pin.encSalt, hash: pin.hash, verifierIterations: pin.verifierIterations || 150000, version: 2 })},"records":[`;
    const serializeRecord = async (id) => {
      const record = await idbGet("photos", id);
      if (!record?.encrypted) throw new Error("A Vault record is not encrypted, so no backup was exported. Nothing was changed.");
      if (!record.photo?.iv || !record.photo?.ciphertext || !record.thumb?.iv || !record.thumb?.ciphertext || !record.name?.iv || !record.name?.ciphertext) {
        throw new Error("One Vault record is incomplete, so the backup was stopped and nothing was exported. That record was left untouched.");
      }
      for (const payload of [record.photo, record.thumb, record.name, record.meta]) if (payload && serializeEncryptedPayload(payload).ciphertext.length > MAX_BACKUP_PAYLOAD_B64) throw new Error("One Vault photo is too large for a restorable backup, so nothing was exported.");
      // A backup that cannot decrypt is a false backup: verify every
      // payload with the captured key before exporting success.
      try {
        await decryptBlob(capturedKey, record.photo, `photo:${record.id}`);
        await decryptBlob(capturedKey, record.thumb, `thumb:${record.id}`);
        await decryptText(capturedKey, record.name, `name:${record.id}`);
        if (record.meta) await decryptText(capturedKey, record.meta, `meta:${record.id}`);
      } catch { throw new Error("One Vault photo could not be decrypted, so no backup was exported. That record was left untouched."); }
      const text = JSON.stringify({ id: record.id, version: 2, encrypted: true, photo: serializeEncryptedPayload(record.photo), thumb: serializeEncryptedPayload(record.thumb), name: serializeEncryptedPayload(record.name), meta: record.meta ? serializeEncryptedPayload(record.meta) : null });
      return text;
    };
    const preflightBackup = async () => { let total = header.length + 2; for (const id of ids) total += (await serializeRecord(id)).length + 1; if (total > 512 * 1024 * 1024) throw new Error("This vault backup would exceed 512 MB and would not be restorable, so nothing was exported."); };
    let saved;
    if (window.ArjNative?.saveStart) {
      // Stream header/records/footer straight to the native saver; a large
      // vault never exists as retained parts + a finished Blob (Qwen V6).
      // Serialize the first record before opening the file so an incomplete
      // vault fails before any file is created.
      await preflightBackup(); // validate + restorable-size pass, discarded
      async function* backupParts() {
        yield header;
        let first = true;
        for (const id of ids) { yield (first ? "" : ",") + await serializeRecord(id); first = false; }
        yield "]}";
      }
      saved = await nativeSaveTextParts(backupParts(), "arjo-gallery-vault-backup.json");
      if (!saved) throw new Error("The backup file could not be saved on this device. Your photos were not changed.");
      toast("Encrypted vault backup saved on this device", "success");
    } else if (window.showSaveFilePicker) {
      // Stream to the chosen file (B4): serialized records are written and
      // released one at a time instead of retained as parts + Blob.
      await preflightBackup(); // validate before picker
      // Confirm after preflight so the click gives fresh transient
      // activation for showSaveFilePicker on large vaults.
      if (!(await askConfirm("Export an encrypted vault backup? Anyone with the backup can try PINs offline, so store it securely and use a long PIN."))) return;
      const handle = await window.showSaveFilePicker({ suggestedName: "arjo-gallery-vault-backup.json", types: [{ description: "ARJO Gallery vault backup", accept: { "application/json": [".json"] } }] });
      const writable = await handle.createWritable();
      try {
        await writable.write(header);
        let first = true;
        for (const id of ids) { await writable.write((first ? "" : ",") + await serializeRecord(id)); first = false; }
        await writable.write("]}");
        await writable.close();
      } catch (error) { await writable.abort?.().catch(() => {}); throw error; }
      saved = true;
      toast("Encrypted vault backup exported", "success");
    } else {
      await preflightBackup();
      const parts = [header];
      let first = true;
      for (const id of ids) { parts.push((first ? "" : ",") + await serializeRecord(id)); first = false; }
      parts.push("]}");
      saved = await download(new Blob(parts, { type: "application/json" }), "arjo-gallery-vault-backup.json");
      if (!saved) throw new Error("The backup file could not be saved on this device. Your photos were not changed.");
      toast("Encrypted vault backup exported", "success");
    }
  });
  } finally { if (vault.operation === operationToken) vault.operation = null; }
}
async function restoreVaultBackup(file) {
  assertVaultIdle();
  const operationToken = "restore:" + Date.now() + ":" + Math.random();
  vault.operation = operationToken;
  try { return await restoreVaultBackupInner(file, operationToken); }
  finally { if (vault.operation === operationToken) vault.operation = null; }
}
async function restoreVaultBackupInner(file, operationToken) {
  const snapshotPin = await idbGet("kv", "pin").catch(() => null);
  const snapshotIds = (await idbGetAllKeys("photos")).slice().sort().join("\u0000");
  const snapshotEncSalt = snapshotPin?.encSalt || "";
  if (file.size > 512 * 1024 * 1024) throw new Error("Backup file is larger than 512 MB and was not restored.");
  // Pass 1 (streaming): validate every record and collect ids only.
  const ids = [];
  const { header } = await readVaultBackup(file, async (record) => { ids.push(record.id); });
  // Verify the backup PIN and that every payload actually decrypts BEFORE
  // anything is replaced: a corrupted backup or a forgotten backup PIN must
  // never destroy the current vault.
  const backupPin = await askTextEntry("Backup PIN", "Enter the PIN this backup was exported with", { password: true });
  if (!backupPin) return;
  if (!timingSafeEqual(await hashPin(backupPin, header.pin.salt, header.pin.verifierIterations || 150000), header.pin.hash)) {
    throw new Error("That PIN does not match this backup, so nothing was restored. Your current vault was not changed.");
  }
  const backupKey = await deriveVaultKey(backupPin, header.pin.encSalt);
  await readVaultBackup(file, async (record) => {
    try {
      await decryptBlob(backupKey, deserializeEncryptedPayload(record.photo), `photo:${record.id}`);
      await decryptBlob(backupKey, deserializeEncryptedPayload(record.thumb), `thumb:${record.id}`);
      await decryptText(backupKey, deserializeEncryptedPayload(record.name), `name:${record.id}`);
      if (record.meta) await decryptText(backupKey, deserializeEncryptedPayload(record.meta), `meta:${record.id}`);
    } catch { throw new Error("This backup is damaged and cannot be decrypted, so nothing was restored. Your current vault was not changed."); }
  });
  const existing = await idbGet("kv", "pin");
  const when = header.exportedAt ? ` exported ${new Date(header.exportedAt).toLocaleString("en-US")}` : "";
  if ((existing || (await idbGetAllKeys("photos")).length) && !(await askConfirm(`Replace the current vault with this backup${when} (${ids.length} encrypted photo(s))? The replacement is journaled and crash-safe. Export the current vault first if needed.`)) ) return;
  // Re-check the live vault did not change during the long verify/confirm
  // window; abort instead of silently deleting photos added meanwhile.
  const nowPin = await idbGet("kv", "pin");
  const nowIds = (await idbGetAllKeys("photos")).slice().sort().join("\u0000");
  if ((nowPin?.encSalt || "") !== snapshotEncSalt || nowIds !== snapshotIds) throw new Error("The Vault changed while this backup was being checked, so nothing was restored. Try again.");
  // Rehash verifier at full KDF strength: never import a weak legacy
  // iteration count that makes offline PIN guessing fast.
  const pinRecord = { k: "pin", salt: header.pin.salt, encSalt: header.pin.encSalt, hash: await hashPin(backupPin, header.pin.salt, VAULT_KDF_ITERATIONS), verifierIterations: VAULT_KDF_ITERATIONS, version: 2, failedAttempts: 0, lockedUntil: 0 };
  // Pass 2 (streaming): feed records into journal staging through a bounded
  // queue, so a large backup is never held whole in memory (Qwen V6).
  const queue = [];
  let feedDone = false, feedError = null, aborted = false;
  let notify = null;
  const wake = () => { const n = notify; notify = null; n?.(); };
  const waitChange = () => new Promise((resolve) => { notify = resolve; });
  const feed = readVaultBackup(file, async (record) => {
    if (aborted) throw new Error("Restore stopped.");
    queue.push(record); wake();
    while (queue.length > 2 && !aborted) await waitChange();
  }).then(() => { feedDone = true; wake(); }, (error) => { feedError = error; feedDone = true; wake(); });
  try {
    await replaceVaultJournaled("restore", ids, pinRecord, async (id) => {
      while (!queue.length && !feedDone) await waitChange();
      if (feedError) throw feedError;
      const record = queue.shift(); wake();
      if (!record || record.id !== id) throw new Error("Backup changed while restoring; nothing was replaced.");
      return {
        id,
        version: 2,
        encrypted: true,
        photo: deserializeEncryptedPayload(record.photo),
        thumb: deserializeEncryptedPayload(record.thumb),
        name: deserializeEncryptedPayload(record.name),
        meta: record.meta ? deserializeEncryptedPayload(record.meta) : null,
      };
    }, { operationToken });
  } catch (error) {
    aborted = true; wake();
    await feed.catch(() => {});
    throw error;
  }
  await feed;
  if (feedError) throw feedError;
  // Restored legacy backups may carry plaintext type/size again; allow the
  // metadata migration to strip them on next unlock.
  await idbDelete("kv", "metaMigratedV2").catch(() => {});
  lockVault("Backup restored. Unlock with the backup PIN.");
  toast("Encrypted vault backup restored", "success");
}

/* ================= privacy tab ================= */

let exifSourceFiles = [];
let exifGen = 0;

function bindExifEvents() {
  $("exif-open-btn").addEventListener("click", () => $("exif-file").click());
  $("exif-file").addEventListener("change", async (event) => {
    const chosen = [...event.target.files].filter(isImageFile);
    const files = chosen.slice(0, MAX_LIBRARY_IMPORT);
    event.target.value = "";
    if (chosen.length > files.length) toast(`Only the first ${MAX_LIBRARY_IMPORT} photos are inspected; ${chosen.length - files.length} skipped.`, "error");
    if (!files.length) return;
    exifSourceFiles = files;
    await showExif(files);
  });
  $("exif-clean-export-btn").addEventListener("click", async (event) => {
    if (!exifSourceFiles.length) return;
    const button = event.currentTarget; setBusy(button, true, "Stripping…");
    try {
      let done = 0, failed = 0;
      const animated = [];
      for (const file of exifSourceFiles) {
        const head = ["image/webp","image/png"].includes(file.type) ? await file.slice(0, 65536).arrayBuffer().catch(() => null) : null;
        if (isAnimatedImage(file, head)) animated.push(file);
      }
      if (animated.length) toast("Animated images export as a still frame; originals stay unchanged.", "error");
      for (const file of exifSourceFiles) {
        try {
          const cleaned = await reencodeImageBlob(file, { preferredType: file.type === "image/png" ? "image/png" : "image/jpeg", quality: defaultExportQuality(), background: "#ffffff" });
          if (await download(cleaned.blob, `${sanitizeFilename(file.name.replace(/\.[^.]+$/, ""), "photo")}-clean`)) done++;
          else failed++;
        } catch { failed++; }
      }
      if (!done) throw new Error("Stripped copies could not be saved on this device.");
      toast(`${done} stripped cop${done === 1 ? "y" : "ies"} exported${failed ? `, ${failed} failed — retry exports all files again` : " — embedded metadata was not copied"}`, failed ? "error" : "success");
    } catch (error) { console.error(error); toast(error.message || "Could not create stripped copies.", "error"); }
    finally { setBusy(button, false); }
  });
}

function appendExifRow(list, label, value, danger = false) {
  const li = document.createElement("li");
  if (danger) li.className = "danger";
  const heading = document.createElement("b");
  heading.textContent = label;
  const text = document.createElement("span");
  text.textContent = value;
  li.append(heading, document.createElement("br"), text);
  list.appendChild(li);
}

async function showExif(files) {
  const gen = ++exifGen;
  const list = $("exif-list"); list.replaceChildren();
  let anyGps = false, anyRows = false, anyContainers = false;
  for (const file of files) {
    const buffer = await file.slice(0, 4 * 1024 * 1024).arrayBuffer();
    if (gen !== exifGen) return;
    const containers = detectMetadataContainers(buffer, file.type);
    const tags = file.type === "image/jpeg" ? parseExif(buffer) : null;
    const rows = tags ? exifSummary(tags) : [];
    anyGps ||= rows.some((row) => row.danger); anyRows ||= rows.length > 0; anyContainers ||= containers.length > 0;
    appendExifRow(list, file.name, containers.length ? `Detected: ${containers.join(", ")}` : "No common metadata container detected in the inspected bytes.");
    rows.forEach((row) => appendExifRow(list, row.label, row.value, row.danger));
    if (!rows.length) appendExifRow(list, "Readable EXIF", file.type === "image/jpeg" ? "No readable GPS/device EXIF tags found." : "Detailed EXIF parsing is JPEG-only; clean export still re-encodes pixels.");
  }
  list.hidden = false;
  $("exif-clean").hidden = anyGps || anyRows || anyContainers;
  $("exif-export-row").hidden = false;
}

/* ================= Pro / support entitlements =================
   Architecture only, honest by design: the free app is complete, no payment
   is taken here, and no wallet/checkout is invented. Future Pro features
   check isProFeatureEnabled(); sponsor/crypto gateways plug into
   PRO_GATEWAYS once the owner supplies real public payment details. */
const PRO_FEATURES = Object.freeze({
  // Planned supporter features. None of today's free features are gated.
  priorityPresets: { tier: "pro", available: false },
  batchVaultExport: { tier: "pro", available: false },
  supporterBadge: { tier: "pro", available: false },
});
const PRO_GATEWAYS = Object.freeze({
  sponsor: { available: false, url: null },
  crypto: { available: false, address: null },
});
function proEntitlement() {
  // No license verifier is configured yet, so no stored claim can grant
  // Pro: any earlier locally stored "active" state is downgraded to Free.
  return { status: "free" };
}
function isProFeatureEnabled(featureId) {
  const feature = PRO_FEATURES[featureId];
  if (!feature) return false;
  if (feature.tier === "free") return true;
  return feature.available && proEntitlement().status === "active";
}
/* License keys: ARJO-XXXX-XXXX-CCCC where CCCC is a checksum of the first
   8 characters. This validates format/integrity locally only; it is not a
   payment or server verification, and the UI says so. */
function licenseKeyChecksum(body) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let hash = 0x811c9dc5;
  for (const ch of body) { hash ^= ch.charCodeAt(0); hash = Math.imul(hash, 0x01000193) >>> 0; }
  let out = "";
  for (let i = 0; i < 4; i++) { out += alphabet[hash % alphabet.length]; hash = Math.floor(hash / alphabet.length) + i * 7; }
  return out;
}
function validateLicenseKey(value) {
  const match = /^ARJO-([A-HJ-NP-Z2-9]{4})-([A-HJ-NP-Z2-9]{4})-([A-HJ-NP-Z2-9]{4})$/.exec(String(value || "").trim().toUpperCase());
  if (!match) return false;
  return licenseKeyChecksum(match[1] + match[2]) === match[3];
}
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return bytesToHex(new Uint8Array(digest));
}
function renderProStatus() {
  const entitlement = proEntitlement();
  const status = $("pro-status");
  if (!status) return;
  status.textContent = entitlement.status === "active" ? "Pro key active on this device" : "Free";
  $("pro-remove-btn").hidden = entitlement.status !== "active";
}
function bindProEvents() {
  renderProStatus();
  $("pro-activate-btn").addEventListener("click", (event) => {
    const msg = $("pro-msg");
    const key = $("pro-key").value.trim().toUpperCase();
    if (!validateLicenseKey(key)) {
      msg.textContent = "That key format does not look valid. Check it and try again \u2014 nothing was charged or changed.";
      msg.className = "insight err";
      return;
    }
    // Format/checksum only: with no configured verifier, activation stays
    // closed, the key is not stored, and the plan remains Free.
    $("pro-key").value = "";
    renderProStatus();
    msg.textContent = "Key format is valid, but license activation is not available yet because no verifier is configured. Nothing was stored or charged, and the plan remains Free.";
    msg.className = "insight";
  });
  $("pro-remove-btn").addEventListener("click", () => {
    if (!safeStorageRemove("ag-pro")) {
      $("pro-msg").textContent = "The key could not be removed because storage is blocked.";
      $("pro-msg").className = "insight err";
      return;
    }
    renderProStatus();
    $("pro-msg").textContent = "Pro key removed from this device. The free version remains complete.";
    $("pro-msg").className = "insight ok";
  });
}

/* ================= launcher disguise =================
   Free clean-room equivalent of the paid disguise icon/name in vault
   competitors. Icons and names are A.R.J's own apps; the Android shell
   switches activity-alias components (icon + label together). */
const LAUNCHER_DISGUISES = [
  { key: "gallery", label: "ARJO Gallery", icon: "icon-192.png" },
  { key: "calculator", label: "CalcForge Lite", icon: "disguise/calculator.png" },
  { key: "notes", label: "NoteForge", icon: "disguise/notes.png" },
  { key: "tasks", label: "TaskForge", icon: "disguise/tasks.png" },
  { key: "music", label: "ARJO Music", icon: "disguise/music.png" },
  { key: "health", label: "HealthForge", icon: "disguise/health.png" },
];

function currentLauncherDisguise() {
  try {
    const key = window.ArjNative?.getLauncherDisguise?.();
    if (LAUNCHER_DISGUISES.some((d) => d.key === key)) return key;
  } catch { /* native bridge unavailable */ }
  return safeStorageGet("ag-disguise") || "gallery";
}

function renderLauncherDisguises() {
  const grid = $("disguise-grid");
  if (!grid) return;
  const native = typeof window.ArjNative?.setLauncherDisguise === "function";
  const current = currentLauncherDisguise();
  grid.replaceChildren(...LAUNCHER_DISGUISES.map((disguise) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "disguise-opt";
    button.setAttribute("role", "radio");
    button.setAttribute("aria-checked", String(disguise.key === current));
    button.disabled = !native || Boolean(window.__arjSecurityLocked);
    button.tabIndex = disguise.key === current ? 0 : -1;
    const img = document.createElement("img");
    img.src = disguise.icon;
    img.alt = "";
    img.width = 52;
    img.height = 52;
    img.loading = "lazy";
    const label = document.createElement("span");
    label.textContent = disguise.label;
    button.append(img, label);
    button.addEventListener("click", () => {
      let ok = false;
      try { ok = window.ArjNative.setLauncherDisguise(disguise.key) === true; } catch { ok = false; }
      const msg = $("disguise-msg");
      if (ok) {
        safeStorageSet("ag-disguise", disguise.key);
        msg.textContent = `Home-screen icon and name are now “${disguise.label}”. Some launchers refresh after a few seconds.`;
        msg.className = "insight ok";
        toast(`Launcher disguise: ${disguise.label} 🕶️`, "success");
      } else {
        msg.textContent = "The launcher could not be changed on this device. The current icon was kept.";
        msg.className = "insight err";
      }
      renderLauncherDisguises();
    });
    button.addEventListener("keydown", (event) => {
      if (!["ArrowRight","ArrowDown","ArrowLeft","ArrowUp","Home","End"].includes(event.key)) return;
      event.preventDefault();
      const options = [...grid.querySelectorAll(".disguise-opt:not([disabled])")];
      const at = options.indexOf(button);
      const next = event.key === "Home" ? options[0] : event.key === "End" ? options[options.length-1] : options[(at + (event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length];
      options.forEach((o)=>{o.tabIndex=o===next?0:-1;}); next?.focus();
    });
    return button;
  }));
  if (!native) {
    const msg = $("disguise-msg");
    msg.textContent = "Launcher disguise works in the Android app; it cannot change a browser or desktop icon.";
    msg.className = "insight";
  }
}

async function renderIntruderReport() {
  const info = $("intruder-info");
  if (!info) return;
  if (window.__arjSecurityLocked) { info.textContent = "Unlock the Vault to view the break-in report."; return; }
  const attempts = await readIntruderLog();
  info.textContent = attempts.length
    ? `${attempts.length} failed vault PIN attempt${attempts.length === 1 ? "" : "s"} recorded. Last: ${new Date(attempts[attempts.length - 1]).toLocaleString()}.`
    : "No failed vault PIN attempts recorded.";
}

/* ================= settings ================= */

function bindSettingsEvents() {
  $("settings-btn").addEventListener("click", async () => {
    $("s-autolock").value = safeStorageGet("ag-autolock") || 5;
    $("s-quality").value = safeStorageGet("ag-quality") || 92;
    $("s-density").value = safeStorageGet("ag-density") || "comfortable";
    $("s-sort").value = safeStorageGet("ag-sort") || "newest";
    try {
      if (navigator.storage?.estimate) {
        const estimate = await navigator.storage.estimate();
        $("storage-used").textContent = formatBytes(estimate.usage || 0);
      } else {
        $("storage-used").textContent = "unavailable";
      }
    } catch {
      $("storage-used").textContent = "unavailable";
    }
    settingsSnapshot = JSON.stringify([$("s-autolock").value, $("s-quality").value, $("s-density").value, $("s-sort").value]);
    const pinExists = Boolean(await idbGet("kv", "pin").catch(() => null));
    const securityLocked = pinExists && !vault.unlocked;
    $("s-autolock").disabled = securityLocked;
    if ($("intruder-clear")) $("intruder-clear").disabled = securityLocked;
    window.__arjSecurityLocked = securityLocked;
    window.__arjPinExists = pinExists;
    renderLauncherDisguises();
    renderIntruderReport().catch(() => {});
    openModal("settings-modal");
  });
  $("intruder-clear")?.addEventListener("click", async () => {
    if (window.__arjSecurityLocked || !vault.unlocked) { toast("Unlock the Vault first to manage the break-in report.", "error"); return; }
    await idbDelete("kv", INTRUDER_LOG_KEY).catch(() => {});
    await renderIntruderReport().catch(() => {});
    toast("Break-in report cleared.", "success");
  });
  let settingsSnapshot = "";
  const closeSettings = async (options = {}) => {
    const force = options === true || options.force === true;
    const current = JSON.stringify([$("s-autolock").value, $("s-quality").value, $("s-density").value, $("s-sort").value]);
    if (!force && current !== settingsSnapshot && !(await askConfirm("You have unsaved settings changes. Go back and discard them?"))) {
      return false;
    }
    // One confirm only (Qwen V1): mark clean and force-close so history.back
    // cannot re-enter the guard and ask a second time (also after Save).
    settingsSnapshot = current;
    closeModal("settings-modal", { force: true });
    return true;
  };
  // Escape / browser back / Android back use this same guard.
  modalGuards["settings-modal"] = (options) => closeSettings(options);
  window.__arjSettingsDirty = () => {
    try {
      return JSON.stringify([$("s-autolock").value, $("s-quality").value, $("s-density").value, $("s-sort").value]) !== settingsSnapshot
        && !$("settings-modal").hidden;
    } catch { return false; }
  };
  $("settings-back").addEventListener("click", () => closeSettings());
  $("settings-close").addEventListener("click", () => closeSettings());
  $("settings-cancel").addEventListener("click", () => closeSettings());
  $("settings-save").addEventListener("click", () => {
    const lock = (window.__arjSecurityLocked || (window.__arjPinExists && !vault.unlocked)) ? Math.min(60, Math.max(1, Number(safeStorageGet("ag-autolock") || 5))) : Math.min(60, Math.max(1, Number($("s-autolock").value) || 5));
    const quality = Math.min(100, Math.max(50, Number($("s-quality").value) || 92));
    const saved = [
      safeStorageSet("ag-autolock", String(lock)),
      safeStorageSet("ag-quality", String(quality)),
      safeStorageSet("ag-density", $("s-density").value),
      safeStorageSet("ag-sort", $("s-sort").value),
    ].every(Boolean);
    if (!saved) {
      toast("Settings could not be saved because storage is blocked or full. They will not persist.", "error");
      return;
    }
    $("library-sort").value = $("s-sort").value; renderLibrary();
    $("export-quality").value = quality;
    broadcastSync("settings-changed", {});
    closeSettings(true);
    toast("Settings saved ✅", "success");
  });
}

/* ================= init ================= */

function registerServiceWorker() {
  if (
    "serviceWorker" in navigator &&
    (location.protocol === "https:" || ["localhost", "127.0.0.1"].includes(location.hostname))
  ) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    });
  }
}

function bindNativeBackButton() {
  const appPlugin = window.Capacitor?.Plugins?.App;
  appPlugin?.addListener?.("backButton", ({ canGoBack } = {}) => {
    if (handleBackNavigation()) return;
    if (canGoBack) history.back();
    else if (window.__arjRequestExit) window.__arjRequestExit(); else appPlugin.exitApp?.();
  });
}

async function init() {
  document.body.dataset.density = safeStorageGet("ag-density") || "comfortable";
  bindNavigationEvents();
  bindTextEntryEvents();
  bindLibraryEvents();
  buildStudioUI();
  bindStudioEvents();
  bindVaultEvents();
  bindExifEvents();
  bindSettingsEvents();
  bindProEvents();
  registerServiceWorker();
  bindNativeBackButton();
  bindCrossTabSync();

  $("export-quality").value = safeStorageGet("ag-quality") || 92;
  $("library-sort").value = safeStorageGet("ag-sort") || "newest";
  renderLibrary().catch((error) => console.error(error));

  await recoverVaultJournal().catch((error) => {
    console.error("Vault journal recovery deferred", error);
    toast(storageErrorMessage(error, "Vault recovery could not finish. Your photos were not changed; reload to retry."), "error");
  });
  // Never show PIN setup when storage merely failed to read: creating a
  // new PIN over an unreadable vault would orphan every encrypted photo.
  await refreshVaultGate();

  try {
    if (navigator.storage?.persist) await navigator.storage.persist();
  } catch {}

  const initialView = location.hash.slice(1);
  switchView(VIEWS.includes(initialView) ? initialView : "library", { push: false });
  if (!location.hash) { try { history.replaceState({ view: currentView }, "", "#" + currentView); } catch {} }
}

if (typeof document !== "undefined") {
  init().catch((error) => {
    console.error(error);
    toast("ARJO Gallery could not finish starting. Reload the app and try again.", "error");
  });
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    MAX_EXPORT_DIMENSION,
    PRESETS,
    sanitizeFilename,
    withCorrectExtension,
    cappedDimensions,
    reencodeImageBlob,
    parseExif,
    exifSummary,
    timingSafeEqual,
    deriveVaultKey,
    encryptBlob,
    decryptBlob,
    encryptText,
    decryptText,
    dataUrlToBlob,
    encryptedRecordFromPlaintext,
    migratePlaintextVaultRecords,
    lockoutDelayMs,
    normalizePhotoMeta,
    filterSortPhotos,
    detectMetadataContainers,
    validateVaultBackup,
    createVaultBackupParser,
    cleanStringList,
    mapLimit,
    imageDimensionsFromHeader,
    vaultIndexEntry,
    stripEncryptedPayload,
    vaultJournalAction,
    libraryIndexEntry,
    redactionPlan,
    straightenCoverScale,
    transformedDimensions,
    base64ToBytes,
    MAX_BACKUP_PAYLOAD_B64,
    isImageFile,
    isAnimatedImage,
    redactionDisplayBox,
    redactionSourceBox,
    validateLicenseKey,
    storageErrorMessage,
    safeDateText,
    licenseKeyChecksum,
    PRO_FEATURES,
    PRO_GATEWAYS,
  };
}

/* ---- Back law (2026-12-17) by A.R.J ----
   Internal Back is immediate unless unsaved data or a running operation
   would be lost. Back on the root screen (Android) and closing the desktop
   window ask Stay/Exit first. The Android shell calls __arjBack(); the
   desktop shell calls __arjRequestExit() and closes only if it resolves
   true. */
(function () {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  var NAME = "ARJO Gallery", RED_DOMINANT = true;
  var open = false, settle = null, backdropEl = null, lastFocus = null;

  function warning() {
    try {
      var parts = [];
      if (typeof studioIsDirty === "function" && studioIsDirty()) parts.push("unsaved Studio edits that will be lost");
      if (window.__arjSettingsDirty && window.__arjSettingsDirty()) parts.push("unsaved settings changes that will be lost");
      if (typeof vault !== "undefined" && vault.operation) parts.push("a Vault " + vault.operation + " is running and will be interrupted (recovery finishes or rolls back safely on next launch)");
      return parts.length ? "You have " + parts.join(", and ") + "." : null;
    } catch (e) { return null; }
  }
  function closeDialog(result) {
    if (!open) return;
    open = false;
    if (backdropEl) { backdropEl.remove(); backdropEl = null; }
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
    var s = settle; settle = null;
    if (s) s(result);
  }
  function exitNow() {
    closeDialog(true);
    try {
      if (window.ArjNative && window.ArjNative.exitApp) { window.ArjNative.exitApp(); return; }
      var cap = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
      if (cap && cap.exitApp) { cap.exitApp(); return; }
    } catch (e) { /* desktop shell closes via the resolved promise */ }
  }
  function showDialog(title, body, stayLabel, exitLabel, onExit) {
    if (open) return Promise.resolve(false);
    open = true;
    lastFocus = document.activeElement;
    return new Promise(function (resolve) {
      settle = resolve;
      var gold = "#f5c542", red = "#e8102e";
      backdropEl = document.createElement("div");
      backdropEl.setAttribute("role", "alertdialog");
      backdropEl.setAttribute("aria-modal", "true");
      backdropEl.setAttribute("aria-label", title);
      backdropEl.style.cssText = "position:fixed;inset:0;z-index:2147483000;display:flex;" +
        "align-items:center;justify-content:center;padding:20px;box-sizing:border-box;" +
        "background:rgba(0,0,0,.66);backdrop-filter:blur(3px)";
      var panel = document.createElement("div");
      panel.style.cssText = "max-width:420px;width:100%;box-sizing:border-box;border-radius:18px;" +
        "padding:24px;color:#fff;font:inherit;border:1px solid " + gold + ";" +
        "box-shadow:0 24px 60px rgba(0,0,0,.65),inset 0 1px 0 rgba(255,255,255,.25);" +
        "background:" + (RED_DOMINANT
          ? "linear-gradient(150deg,#5c0a12 0%,#a30d20 34%,#160507 72%,#0b0b0f 100%)"
          : "linear-gradient(150deg,#26262e 0%,#0b0b0f 55%,#1a0508 100%)");
      var h = document.createElement("h2");
      h.textContent = title;
      h.style.cssText = "margin:0 0 10px;font-size:1.35rem;line-height:1.25;color:" + gold;
      var p = document.createElement("p");
      p.textContent = body;
      p.style.cssText = "margin:0 0 20px;line-height:1.55;font-size:1rem";
      var row = document.createElement("div");
      row.style.cssText = "display:flex;gap:12px;flex-wrap:wrap;justify-content:flex-end";
      function button(label, primary) {
        var b = document.createElement("button");
        b.type = "button"; b.textContent = label;
        b.style.cssText = "min-height:48px;padding:12px 26px;border-radius:999px;cursor:pointer;" +
          "font:inherit;font-weight:700;font-size:1rem;" +
          (primary
            ? "border:1px solid " + gold + ";color:#fff;background:linear-gradient(180deg,#ff3350," + red + " 55%,#8f0a1d);box-shadow:0 8px 22px rgba(232,16,46,.45),inset 0 1px 0 rgba(255,255,255,.5)"
            : "border:1px solid " + gold + ";color:" + gold + ";background:linear-gradient(180deg,#2c2c34,#0b0b0f);box-shadow:inset 0 1px 0 rgba(255,255,255,.25)");
        return b;
      }
      var stay = button(stayLabel, false), exit = button(exitLabel, true);
      stay.addEventListener("click", function () { closeDialog(false); });
      exit.addEventListener("click", function () { onExit(); });
      backdropEl.addEventListener("mousedown", function (e) { if (e.target === backdropEl) closeDialog(false); });
      backdropEl.addEventListener("keydown", function (e) {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeDialog(false); }
        if (e.key === "Tab") {
          e.preventDefault();
          (document.activeElement === stay ? exit : stay).focus();
        }
      });
      row.appendChild(stay); row.appendChild(exit);
      panel.appendChild(h); panel.appendChild(p); panel.appendChild(row);
      backdropEl.appendChild(panel);
      document.body.appendChild(backdropEl);
      stay.focus();
    });
  }
  function showExit() {
    var w = warning();
    return showDialog("Exit " + NAME + "?",
      w ? w + " Exit anyway, or stay?" : "You are on the main screen. Exit " + NAME + ", or stay?",
      "Stay", "Exit", exitNow);
  }
  function showDiscard(onDiscard) {
    return showDialog("Discard unsaved changes?",
      "These settings have not been saved. Discard them, or keep editing?",
      "Keep editing", "Discard changes", function () { closeDialog(true); onDiscard(); });
  }
  window.__arjRequestExit = function () { return showExit(); };
  window.addEventListener("beforeunload", function (e) {
    if (warning()) { e.preventDefault(); e.returnValue = ""; }
  });
  window.__arjBack = function () {
    if (open) { closeDialog(false); return true; }
    if (document.querySelector(".arj-guide-backdrop")) { try { history.back(); } catch (e) {} return true; }
    if (handleBackNavigation()) return true;
    showExit();
    return true;
  };
})();

