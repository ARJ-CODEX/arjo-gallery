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
    "image/avif": ".avif",
  }[type] || ".jpg";
}

function withCorrectExtension(filename, type) {
  const base = sanitizeFilename(filename).replace(/\.(?:jpe?g|png|webp|gif|avif|heic|heif)$/i, "");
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

async function decodeImageBlob(blob) {
  if (typeof createImageBitmap === "function") return createImageBitmap(blob);
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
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

function download(blob, filename) {
  if (!blob) throw new Error("Nothing to download");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = withCorrectExtension(filename, blob.type);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ================= navigation, menus, modals ================= */

const VIEWS = ["studio", "vault", "exif"];
let currentView = "studio";
let lastFocusedElement = null;
let openModalId = null;

function switchView(name, options = {}) {
  if (!VIEWS.includes(name)) name = "studio";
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
}

function focusableElements(container) {
  return [...container.querySelectorAll(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )].filter((el) => !el.hidden && el.offsetParent !== null);
}

function openModal(id, options = {}) {
  const modal = $(id);
  if (!modal || openModalId === id) return;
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
  if (options.fromHistory !== true && history.state?.modal === id) {
    history.back();
    return;
  }
  modal.hidden = true;
  if (openModalId === id) openModalId = null;
  if (id === "viewer-modal") clearViewerImage();
  lastFocusedElement?.focus?.({ preventScroll: true });
}

function handleBackNavigation() {
  if (openModalId) {
    closeModal(openModalId);
    return true;
  }
  if (currentView !== "studio") {
    switchView("studio");
    return true;
  }
  if (!$("studio-workbench").hidden) {
    closeStudioPhoto();
    return true;
  }
  return false;
}

function bindNavigationEvents() {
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
window.addEventListener("popstate", (event) => {
  if (openModalId && event.state?.modal !== openModalId) {
    closeModal(openModalId, { fromHistory: true });
  }
  const view = event.state?.view || location.hash.slice(1) || "studio";
  switchView(view, { push: false });
});
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (handleBackNavigation()) event.preventDefault();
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
  if (event.target.matches("input, textarea, select") || event.metaKey || event.ctrlKey || event.altKey) return;
  const idx = ["1", "2", "3"].indexOf(event.key);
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
    if (tags.exposure) bits.push("1/" + Math.round(1 / tags.exposure) + "s");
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
  comparing: false,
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

function transformedCanvas(maxDim) {
  const img = studio.bitmap;
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const swap = studio.rotate === 90 || studio.rotate === 270;
  const cw = swap ? h : w;
  const ch = swap ? w : h;

  const c = document.createElement("canvas");
  c.width = cw;
  c.height = ch;
  const g = c.getContext("2d");
  g.translate(cw / 2, ch / 2);
  g.rotate((studio.rotate * Math.PI) / 180);
  g.scale(studio.flipH ? -1 : 1, studio.flipV ? -1 : 1);
  g.drawImage(img, -w / 2, -h / 2, w, h);
  g.setTransform(1, 0, 0, 1, 0, 0);

  if (studio.crop !== "free") {
    const [ar, br] = studio.crop.split(":").map(Number);
    const target = ar / br;
    let cropW = cw;
    let cropH = ch;
    if (cw / ch > target) cropW = Math.round(ch * target);
    else cropH = Math.round(cw / target);
    const sx = Math.round((cw - cropW) / 2);
    const sy = Math.round((ch - cropH) / 2);
    const cc = document.createElement("canvas");
    cc.width = cropW;
    cc.height = cropH;
    cc.getContext("2d").drawImage(c, sx, sy, cropW, cropH, 0, 0, cropW, cropH);
    return cc;
  }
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
  const cool = (a.warmth || 0) < 0 ? -a.warmth : 0;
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
  canvas.width = work.width;
  canvas.height = work.height;
  const g = canvas.getContext("2d", { alpha: !options.background });
  if (options.background) {
    g.fillStyle = options.background;
    g.fillRect(0, 0, canvas.width, canvas.height);
  }
  if (studio.comparing && !options.ignoreCompare) {
    g.drawImage(work, 0, 0);
    return;
  }
  g.save();
  const filter = buildFilterString(false);
  if (filter) g.filter = filter;
  g.drawImage(work, 0, 0);
  g.restore();
  if (withFx) applyOverlays(g, work.width, work.height, withFx);
}

let previewWorkCache = null;
let previewCacheKey = "";
let studioFrame = 0;
let thumbFrame = 0;
let thumbTimer = null;

function invalidatePreviewCache() {
  previewWorkCache = null;
  previewCacheKey = "";
}

function getPreviewWork() {
  const key = [studio.rotate, studio.flipH, studio.flipV, studio.crop].join("|");
  if (!previewWorkCache || previewCacheKey !== key) {
    previewWorkCache = transformedCanvas(1500);
    previewCacheKey = key;
  }
  return previewWorkCache;
}

function renderStudio() {
  if (!studio.bitmap) return;
  const work = getPreviewWork();
  const preset = PRESETS.find((x) => x.id === studio.preset) || PRESETS[0];
  renderTo($("edit-canvas"), work, preset.fx || {});
  const exportDims = cappedDimensions(studio.bitmap.width, studio.bitmap.height);
  $("img-dims").textContent = exportDims.capped
    ? `${studio.bitmap.width} × ${studio.bitmap.height} px · export capped at ${exportDims.width} × ${exportDims.height} px`
    : `${studio.bitmap.width} × ${studio.bitmap.height} px`;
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
    if ("requestIdleCallback" in window) thumbFrame = requestIdleCallback(run, { timeout: 500 });
    else thumbFrame = requestAnimationFrame(run);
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
    const img = card.querySelector("img");
    if (img) img.src = thumb.toDataURL("image/jpeg", 0.8);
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
    const img = document.createElement("img");
    img.className = "preset-thumb";
    img.alt = "";
    img.loading = "lazy";
    const name = document.createElement("span");
    name.className = "preset-name";
    name.textContent = preset.name;
    card.append(img, name);
    card.addEventListener("click", () => {
      studio.preset = preset.id;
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

function closeStudioPhoto() {
  studio.bitmap?.close?.();
  studio.bitmap = null;
  studio.comparing = false;
  invalidatePreviewCache();
  $("studio-workbench").hidden = true;
  $("studio-empty").hidden = false;
  $("img-dims").textContent = "";
  $("exif-note").textContent = "";
  switchView("studio");
  $("open-photo-btn")?.focus({ preventScroll: true });
}

async function loadStudioFile(file) {
  if (!file || !file.type.startsWith("image/")) {
    toast("Please pick an image file", "error");
    return;
  }
  const openButton = $("studio-workbench").hidden ? $("open-photo-btn") : $("replace-photo-btn");
  setBusy(openButton, true, "Opening…");
  try {
    const bitmap = await decodeImageBlob(file);
    studio.bitmap?.close?.();
    studio.bitmap = bitmap;
    studio.name = sanitizeFilename(file.name.replace(/\.[^.]+$/, ""), "photo");
    studio.sizeBytes = file.size;
    studio.isJpeg = file.type === "image/jpeg";
    studio.preset = "original";
    studio.rotate = 0;
    studio.flipH = false;
    studio.flipV = false;
    studio.crop = "free";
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

  $("reset-adjust-btn").addEventListener("click", () => {
    ADJUST_DEFS.forEach((def) => {
      studio.adj[def.id] = def.def;
      $("adj-" + def.id).value = def.def;
      $("adjv-" + def.id).textContent = def.def;
    });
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
      studio.rotate = (studio.rotate + Number(button.dataset.rotate)) % 360;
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
      button.setAttribute("aria-pressed", String(button.dataset.flip === "h" ? studio.flipH : studio.flipV));
      invalidatePreviewCache();
      scheduleStudioRender();
      scheduleThumbRefresh();
    });
  });
  $("crop-select").addEventListener("change", (event) => {
    studio.crop = event.target.value;
    invalidatePreviewCache();
    scheduleStudioRender();
    scheduleThumbRefresh();
  });

  $("export-format").addEventListener("change", (event) => {
    $("quality-label").hidden = event.target.value === "png";
  });
  $("export-btn").addEventListener("click", exportPhoto);

  $("save-vault-btn").addEventListener("click", async (event) => {
    if (!vault.unlocked || !vault.key) {
      toast("Unlock the Vault first 🔐", "error");
      switchView("vault");
      return;
    }
    const button = event.currentTarget;
    setBusy(button, true, "Encrypting…");
    try {
      const { blob, name } = await buildExportBlob();
      await vaultAddBlob(blob, name.replace(/\.[^.]+$/, ""));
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
  const dims = cappedDimensions(studio.bitmap.width, studio.bitmap.height);
  const work = transformedCanvas(MAX_EXPORT_DIMENSION);
  const out = document.createElement("canvas");
  const format = $("export-format").value;
  const quality = Number($("export-quality").value) / 100;
  const requestedType = format === "png" ? "image/png" : "image/jpeg";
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
    name: withCorrectExtension(rawName, blob.type || requestedType),
    width: out.width,
    height: out.height,
    capped: dims.capped,
  };
}

async function exportPhoto(event) {
  if (!studio.bitmap) return;
  const button = event?.currentTarget || $("export-btn");
  const dims = cappedDimensions(studio.bitmap.width, studio.bitmap.height);
  if (dims.capped) {
    toast(`Large photo: export will be capped at ${dims.width} × ${dims.height} px for device safety.`);
  }
  setBusy(button, true, "Exporting…");
  try {
    const { blob, name } = await buildExportBlob();
    download(blob, name);
    toast(`Exported ${formatBytes(blob.size)} — metadata stripped ✅`, "success");
  } catch (error) {
    console.error(error);
    toast(error.message || "Export failed. Try PNG or a smaller photo.", "error");
  } finally {
    setBusy(button, false);
  }
}

/* ================= vault ================= */

const DB_NAME = "arjogallery";
const DB_VERSION = 1;
let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("photos")) db.createObjectStore("photos", { keyPath: "id" });
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv", { keyPath: "k" });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
    req.onblocked = () => reject(new Error("Vault storage is blocked by another open tab."));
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

async function derivePinBits(pin, saltHex, iterations = 150000) {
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

async function hashPin(pin, saltHex) {
  const { bits } = await derivePinBits(pin, saltHex);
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

async function makeThumbBlob(blob, maxDim = 240) {
  const bitmap = await decodeImageBlob(blob);
  try {
    const dims = cappedDimensions(bitmap.width, bitmap.height, maxDim);
    const canvas = document.createElement("canvas");
    canvas.width = dims.width;
    canvas.height = dims.height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvasToBlobChecked(canvas, "image/jpeg", 0.78);
  } finally {
    bitmap.close?.();
  }
}

const vault = {
  unlocked: false,
  key: null,
  lastActive: Date.now(),
  objectUrls: new Set(),
  viewerObjectUrl: null,
  viewerName: "vault-photo",
  migrating: false,
};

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
  if (vault.unlocked && currentView === "vault") vault.lastActive = Date.now();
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
  if (!(record.blob instanceof Blob) || !record.blob.type.startsWith("image/")) {
    throw new Error("Legacy vault record does not contain a valid image Blob.");
  }
  const photoBlob = record.blob;
  let thumbBlob;
  if (typeof record.thumb === "string") {
    if (!/^data:image\/[a-z0-9.+-]+;base64,/i.test(record.thumb)) {
      throw new Error("Legacy vault thumbnail is not a valid image data URL.");
    }
    thumbBlob = dataUrlToBlob(record.thumb);
  } else if (record.thumb instanceof Blob && record.thumb.type.startsWith("image/")) {
    thumbBlob = record.thumb;
  } else if (!record.thumb) {
    thumbBlob = await makeThumbBlob(photoBlob);
  } else {
    throw new Error("Legacy vault thumbnail has an unsupported format.");
  }
  const [photo, thumb, name] = await Promise.all([
    encryptBlob(key, photoBlob, `photo:${record.id}`),
    encryptBlob(key, thumbBlob, `thumb:${record.id}`),
    encryptText(key, sanitizeFilename(record.name, "photo"), `name:${record.id}`),
  ]);
  return {
    id: record.id,
    added: record.added || Date.now(),
    version: 2,
    encrypted: true,
    photo,
    thumb,
    name,
  };
}

async function migratePlaintextVaultRecords(key, deps = {}) {
  const getAll = deps.getAll || idbGetAll;
  const put = deps.put || idbPut;
  if (vault.migrating) return { migrated: 0, failed: 0 };
  vault.migrating = true;
  let migrated = 0;
  let failed = 0;
  try {
    const records = await getAll("photos");
    for (const record of records) {
      if (record.encrypted && record.version === 2) continue;
      try {
        const encrypted = await encryptedRecordFromPlaintext(record, key);
        await put("photos", encrypted);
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

function bindVaultEvents() {
  $("pin-create-btn").addEventListener("click", async (event) => {
    const pin = $("pin-new").value.trim();
    const repeat = $("pin-repeat").value.trim();
    if (!/^\d{4,8}$/.test(pin)) {
      vaultMsg("PIN must be 4–8 digits.", "err");
      return;
    }
    if (pin !== repeat) {
      vaultMsg("PINs don't match — try again.", "err");
      return;
    }
    setBusy(event.currentTarget, true, "Creating…");
    try {
      const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
      const encSalt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
      const hash = await hashPin(pin, salt);
      const record = { k: "pin", salt, encSalt, hash, version: 2, failedAttempts: 0, lockedUntil: 0 };
      await idbPut("kv", record);
      $("pin-new").value = "";
      $("pin-repeat").value = "";
      vaultMsg("Encrypted vault created 🔒", "ok");
      await unlockVault(pin, record);
    } catch (error) {
      console.error(error);
      vaultMsg("Could not create the vault on this device.", "err");
    } finally {
      setBusy(event.currentTarget, false);
    }
  });

  $("pin-unlock-btn").addEventListener("click", async (event) => {
    const pin = $("pin-enter").value.trim();
    if (!/^\d{4,8}$/.test(pin)) {
      vaultMsg("Enter your PIN (4–8 digits).", "err");
      return;
    }
    setBusy(event.currentTarget, true, "Decrypting…");
    try {
      let record = await idbGet("kv", "pin");
      if (!record) {
        vaultMsg("No vault yet — create one first.", "err");
        return;
      }
      const now = Date.now();
      if (record.lockedUntil && record.lockedUntil > now) {
        const seconds = Math.ceil((record.lockedUntil - now) / 1000);
        vaultMsg(`Too many wrong attempts. Try again in ${seconds} seconds.`, "err");
        return;
      }
      const hash = await hashPin(pin, record.salt);
      if (!timingSafeEqual(hash, record.hash)) {
        const failedAttempts = Number(record.failedAttempts || 0) + 1;
        const delay = lockoutDelayMs(failedAttempts);
        record = {
          ...record,
          failedAttempts,
          lockedUntil: delay ? Date.now() + delay : 0,
        };
        await idbPut("kv", record).catch(() => {});
        $("pin-enter").value = "";
        vaultMsg(
          delay
            ? `Wrong PIN. Vault locked for ${Math.ceil(delay / 1000)} seconds.`
            : "Wrong PIN.",
          "err"
        );
        return;
      }
      record = await ensureEncryptionSalt(record);
      if (record.failedAttempts || record.lockedUntil) {
        record = { ...record, failedAttempts: 0, lockedUntil: 0 };
        await idbPut("kv", record);
      }
      $("pin-enter").value = "";
      await unlockVault(pin, record);
    } catch (error) {
      console.error(error);
      vaultMsg("Could not unlock the vault. Your stored photos were not changed.", "err");
    } finally {
      setBusy(event.currentTarget, false);
    }
  });

  $("pin-enter").addEventListener("keydown", (event) => {
    if (event.key === "Enter") $("pin-unlock-btn").click();
  });
  $("pin-repeat").addEventListener("keydown", (event) => {
    if (event.key === "Enter") $("pin-create-btn").click();
  });

  $("vault-add-btn").addEventListener("click", () => $("vault-file").click());
  $("vault-file").addEventListener("change", async (event) => {
    const files = [...event.target.files].filter((file) => file.type.startsWith("image/"));
    event.target.value = "";
    if (!files.length) return;
    if (!vault.unlocked || !vault.key) {
      toast("Unlock the Vault first 🔐", "error");
      return;
    }
    toast(`Encrypting ${files.length} photo${files.length > 1 ? "s" : ""}…`);
    let ok = 0;
    for (const file of files) {
      try {
        await vaultAddBlob(file, file.name.replace(/\.[^.]+$/, ""));
        ok++;
      } catch (error) {
        console.error(error);
        toast(`Couldn't save “${file.name}”. Storage may be full or the image is unsupported.`, "error");
        break;
      }
    }
    await renderVaultGrid();
    if (ok) toast(`${ok} photo${ok > 1 ? "s" : ""} encrypted in the vault 🔐`, "success");
  });

  $("vault-lock-btn").addEventListener("click", () => lockVault("Vault locked 🔒"));
  $("viewer-back").addEventListener("click", () => closeModal("viewer-modal"));
  $("viewer-close").addEventListener("click", () => closeModal("viewer-modal"));
  $("viewer-export-btn").addEventListener("click", exportViewerPhoto);
  $("viewer-delete-btn").addEventListener("click", deleteViewerPhoto);

  ["pointerdown", "keydown", "touchstart"].forEach((eventName) =>
    window.addEventListener(eventName, touchVaultActivity, { passive: true })
  );
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && vault.unlocked) {
      lockVault("Vault locked because the app went to the background 🔒");
    }
  });
  window.addEventListener("pagehide", () => {
    if (vault.unlocked) lockVault("Vault locked 🔒");
  });
  setInterval(() => {
    if (!vault.unlocked) return;
    const minutes = Math.min(60, Math.max(1, Number(localStorage.getItem("ag-autolock") || 5)));
    if (Date.now() - vault.lastActive > minutes * 60 * 1000) {
      lockVault(`Vault auto-locked after ${minutes} min of inactivity 🔒`);
    }
  }, 15000);
}

async function unlockVault(pin, pinRecord) {
  const record = pinRecord || await ensureEncryptionSalt(await idbGet("kv", "pin"));
  vault.key = await deriveVaultKey(pin, record.encSalt);
  vault.unlocked = true;
  vault.lastActive = Date.now();
  const migration = await migratePlaintextVaultRecords(vault.key);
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
  $("viewer-name").textContent = "Vault photo";
}

function lockVault(msg) {
  vault.unlocked = false;
  vault.key = null;
  revokeTrackedObjectUrls();
  $("vault-grid").replaceChildren();
  $("vault-count").textContent = "0 photos";
  $("vault-open").hidden = true;
  $("vault-gate").hidden = false;
  $("vault-setup").hidden = true;
  $("vault-unlock").hidden = false;
  $("pin-enter").value = "";
  vaultMsg(msg || "", "ok");
  if (openModalId === "viewer-modal") closeModal("viewer-modal", { fromHistory: true });
  else clearViewerImage();
}

async function vaultAddBlob(blob, name) {
  if (!vault.unlocked || !vault.key) throw new Error("Unlock the Vault first.");
  if (!(blob instanceof Blob) || !blob.type.startsWith("image/")) {
    throw new Error("Only image files can be added to the Vault.");
  }
  const id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  const thumbBlob = await makeThumbBlob(blob);
  const [photo, thumb, encryptedName] = await Promise.all([
    encryptBlob(vault.key, blob, `photo:${id}`),
    encryptBlob(vault.key, thumbBlob, `thumb:${id}`),
    encryptText(vault.key, sanitizeFilename(name, "photo"), `name:${id}`),
  ]);
  await idbPut("photos", {
    id,
    added: Date.now(),
    version: 2,
    encrypted: true,
    photo,
    thumb,
    name: encryptedName,
  });
}

async function decryptRecordName(record) {
  if (!record.encrypted) return sanitizeFilename(record.name, "photo");
  try {
    return sanitizeFilename(await decryptText(vault.key, record.name, `name:${record.id}`), "photo");
  } catch {
    return "photo";
  }
}

async function renderVaultGrid() {
  const grid = $("vault-grid");
  revokeTrackedObjectUrls();
  grid.replaceChildren();
  if (!vault.unlocked || !vault.key) return;
  const photos = await idbGetAll("photos");
  photos.sort((a, b) => (b.added || 0) - (a.added || 0));
  let rendered = 0;
  for (const photo of photos) {
    try {
      const thumbBlob = photo.encrypted
        ? await decryptBlob(vault.key, photo.thumb, `thumb:${photo.id}`)
        : typeof photo.thumb === "string"
          ? dataUrlToBlob(photo.thumb)
          : photo.thumb;
      const name = await decryptRecordName(photo);
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "vault-cell";
      button.setAttribute("aria-label", `Open vault photo ${name}`);
      const img = document.createElement("img");
      img.src = trackObjectUrl(URL.createObjectURL(thumbBlob));
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      const date = document.createElement("span");
      date.className = "cell-date";
      date.textContent = new Date(photo.added || Date.now()).toLocaleDateString();
      button.append(img, date);
      button.addEventListener("click", () => openViewer(photo));
      li.appendChild(button);
      grid.appendChild(li);
      rendered++;
    } catch (error) {
      console.error("Could not decrypt a vault thumbnail", error);
    }
  }
  $("vault-empty").hidden = photos.length > 0;
  $("vault-count").textContent = `${photos.length} photo${photos.length === 1 ? "" : "s"}`;
  if (rendered !== photos.length) {
    toast("Some vault photos could not be decrypted and were left untouched.", "error");
  }
}

async function openViewer(photo) {
  if (!vault.unlocked || !vault.key) return;
  try {
    const blob = photo.encrypted
      ? await decryptBlob(vault.key, photo.photo, `photo:${photo.id}`)
      : photo.blob;
    clearViewerImage();
    vault.viewerName = await decryptRecordName(photo);
    vault.viewerObjectUrl = trackObjectUrl(URL.createObjectURL(blob));
    const img = $("viewer-img");
    img.src = vault.viewerObjectUrl;
    img.alt = vault.viewerName;
    img.dataset.id = photo.id;
    $("viewer-name").textContent = vault.viewerName;
    openModal("viewer-modal");
    touchVaultActivity();
  } catch (error) {
    console.error(error);
    toast("Could not decrypt this vault photo.", "error");
  }
}

function closeViewer() {
  closeModal("viewer-modal");
}

async function exportViewerPhoto(event) {
  const id = $("viewer-img").dataset.id;
  if (!id || !vault.unlocked || !vault.key) return;
  const button = event.currentTarget;
  setBusy(button, true, "Cleaning…");
  try {
    const record = await idbGet("photos", id);
    if (!record) throw new Error("This vault photo no longer exists.");
    const original = record.encrypted
      ? await decryptBlob(vault.key, record.photo, `photo:${record.id}`)
      : record.blob;
    const name = await decryptRecordName(record);
    const preferredType = original.type === "image/png" ? "image/png" : "image/jpeg";
    const cleaned = await reencodeImageBlob(original, {
      preferredType,
      quality: 0.92,
      background: "#ffffff",
    });
    download(cleaned.blob, `${name}-arjogallery-clean`);
    toast(
      cleaned.capped
        ? `Exported metadata-clean copy at ${cleaned.width} × ${cleaned.height} px ✅`
        : "Exported metadata-clean copy ✅",
      "success"
    );
  } catch (error) {
    console.error(error);
    toast(error.message || "Could not export a clean copy.", "error");
  } finally {
    setBusy(button, false);
  }
}

async function deleteViewerPhoto() {
  const id = $("viewer-img").dataset.id;
  if (!id) return;
  if (!confirm("Delete this photo from the vault? This cannot be undone.")) return;
  await idbDelete("photos", id);
  closeModal("viewer-modal");
  await renderVaultGrid();
  toast("Deleted 🗑", "success");
}

/* ================= privacy tab ================= */

let exifSourceFile = null;

function bindExifEvents() {
  $("exif-open-btn").addEventListener("click", () => $("exif-file").click());
  $("exif-file").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    exifSourceFile = file;
    await showExif(file);
  });
  $("exif-clean-export-btn").addEventListener("click", async (event) => {
    if (!exifSourceFile) return;
    const button = event.currentTarget;
    setBusy(button, true, "Stripping…");
    try {
      const preferredType = exifSourceFile.type === "image/png" ? "image/png" : "image/jpeg";
      const cleaned = await reencodeImageBlob(exifSourceFile, {
        preferredType,
        quality: 0.92,
        background: "#ffffff",
      });
      const base = sanitizeFilename(exifSourceFile.name.replace(/\.[^.]+$/, ""), "photo");
      download(cleaned.blob, `${base}-clean`);
      toast(
        cleaned.capped
          ? `Exported stripped copy at ${cleaned.width} × ${cleaned.height} px ✅`
          : "Exported stripped copy — embedded metadata was not copied ✅",
        "success"
      );
    } catch (error) {
      console.error(error);
      toast(error.message || "Could not create a stripped copy. Try JPEG or PNG.", "error");
    } finally {
      setBusy(button, false);
    }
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

async function showExif(file) {
  const list = $("exif-list");
  list.replaceChildren();
  let tags = null;
  let inspectionNote = "";
  if (file.type === "image/jpeg") {
    tags = parseExif(await file.slice(0, 4 * 1024 * 1024).arrayBuffer());
    if (!tags) {
      inspectionNote = "No readable JPEG EXIF segment was found. Other metadata containers may still exist.";
    }
  } else {
    inspectionNote = "This inspector reads JPEG EXIF only. PNG, WebP, HEIC, and other formats can also contain metadata; export re-encodes the pixels into a new file.";
  }

  const rows = tags ? exifSummary(tags) : [];
  rows.forEach((row) => appendExifRow(list, row.label, row.value, row.danger));
  if (!rows.length) {
    appendExifRow(
      list,
      "Result",
      inspectionNote || "No readable GPS or device EXIF tags were found in the inspected JPEG segment."
    );
  } else if (inspectionNote) {
    appendExifRow(list, "Inspection limit", inspectionNote);
  }
  list.hidden = false;
  const hasGps = rows.some((row) => row.danger);
  // Only claim a clean inspection when a JPEG EXIF segment was read and no
  // sensitive rows were present. GPS must never show beside a clean message.
  $("exif-clean").hidden = !(tags && rows.length === 0 && !hasGps);
  $("exif-export-row").hidden = false;
}

/* ================= settings ================= */

function bindSettingsEvents() {
  $("settings-btn").addEventListener("click", async () => {
    $("s-autolock").value = localStorage.getItem("ag-autolock") || 5;
    $("s-quality").value = localStorage.getItem("ag-quality") || 92;
    $("export-quality").value = $("s-quality").value;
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
    settingsSnapshot = JSON.stringify([$("s-autolock").value, $("s-quality").value]);
    openModal("settings-modal");
  });
  let settingsSnapshot = "";
  const closeSettings = (force = false) => {
    const current = JSON.stringify([$("s-autolock").value, $("s-quality").value]);
    if (!force && current !== settingsSnapshot && !confirm("You have unsaved settings changes. Go back and discard them?")) return;
    closeModal("settings-modal");
  };
  $("settings-back").addEventListener("click", closeSettings);
  $("settings-close").addEventListener("click", closeSettings);
  $("settings-cancel").addEventListener("click", closeSettings);
  $("settings-save").addEventListener("click", () => {
    const lock = Math.min(60, Math.max(1, Number($("s-autolock").value) || 5));
    const quality = Math.min(100, Math.max(50, Number($("s-quality").value) || 92));
    localStorage.setItem("ag-autolock", String(lock));
    localStorage.setItem("ag-quality", String(quality));
    $("export-quality").value = quality;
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
    else appPlugin.exitApp?.();
  });
}

async function init() {
  bindNavigationEvents();
  buildStudioUI();
  bindStudioEvents();
  bindVaultEvents();
  bindExifEvents();
  bindSettingsEvents();
  registerServiceWorker();
  bindNativeBackButton();

  $("export-quality").value = localStorage.getItem("ag-quality") || 92;

  const pinRec = await idbGet("kv", "pin").catch(() => null);
  if (pinRec) {
    $("vault-setup").hidden = true;
    $("vault-unlock").hidden = false;
    if (pinRec.lockedUntil && pinRec.lockedUntil > Date.now()) {
      const seconds = Math.ceil((pinRec.lockedUntil - Date.now()) / 1000);
      vaultMsg(`Too many wrong attempts. Try again in ${seconds} seconds.`, "err");
    }
  } else {
    $("vault-setup").hidden = false;
    $("vault-unlock").hidden = true;
  }

  try {
    if (navigator.storage?.persist) await navigator.storage.persist();
  } catch {}

  const initialView = location.hash.slice(1);
  switchView(VIEWS.includes(initialView) ? initialView : "studio", { push: false });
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
  };
}
