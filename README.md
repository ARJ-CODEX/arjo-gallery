<p align="center">

![App icon](icon.svg)

  <img src="icon-512.png" width="140" alt="ARJO Gallery icon — glossy red and shiny gold aperture on glossy black" />
</p>

# 📷 ARJO Gallery

<!-- download-status:start -->
## Download

**Current version:** 1.0.5 (2026-12-18)

**Official downloads:** [GitHub Releases](https://github.com/ARJ-CODEX/arjo-gallery/releases) (tag `v1.0.5`)

Version 1.0.5 is a native Android release by A.R.J. Download `ARJO-Gallery-1.0.5-android.apk` from the official GitHub Releases page above; it is signed with the A.R.J Android release key. There is no Web/PWA release.

### Verify before installing

- Download only from the official GitHub Releases page above.
- Verify the SHA-256 checksum of every downloaded asset against `SHA256SUMS` published with this release before installing or running it; checksum verification does not replace code signing.
- No Pro checkout, sponsor link, crypto gateway, or wallet address is configured in this release, and no payment is taken in the app. The free version is complete.
- See [CHANGELOG.md](CHANGELOG.md) for version history and update notes. Back up or export your data before updating when the app provides an export option.
<!-- download-status:end -->

## Back button and exiting

Back inside ARJO Gallery works immediately: it closes the open panel, sheet, or view and returns to the previous screen. Back on the main (root) screen does not exit silently; it asks **Stay** or **Exit** first. If unsaved changes or a running operation would be lost, the prompt says so clearly, and unsaved edits ask **Discard** or **Keep editing** instead of being lost silently.

## Complete local gallery

ARJO Gallery now includes an offline Library with multi-photo/camera import, drag-and-drop, search, albums, favorites, archive, trash, sorting, selection, and batch clean export/share/Vault copy. Studio adds Undo/Redo, straighten, crop positioning, captions, privacy blur areas, WebP, export sizing, Save to Library, and Share clean copy. Vault encrypts photos, thumbnails, names, favorites, albums, and tags; it supports search/sort/filter, viewer navigation, and explicit encrypted backup/restore. Privacy inspects multiple files and detects common JPEG/PNG/WebP/HEIC metadata containers before re-encoded clean exports.

See the complete guide in `GUIDE.md` or select **Guide** inside the app. Research and platform limits are recorded in `docs/RESEARCH.md`.


<p align="center">
  <img src="https://img.shields.io/badge/license-A.R.J%20Proprietary-D90429.svg" alt="License: A.R.J Proprietary" />
  <img src="https://img.shields.io/badge/dependencies-0-D4AF37.svg" alt="Zero runtime dependencies" />
  <img src="https://img.shields.io/badge/data-local--first-0B0B0F.svg" alt="Local-first" />
  <img src="https://img.shields.io/badge/watermark-none-D90429.svg" alt="No watermark" />
</p>

**ARJO Gallery** is an offline photo studio with Original plus **15 creative presets**, an **AES-GCM encrypted PIN vault**, and **metadata-clean re-encoded exports**. No account, cloud service, subscription, analytics, or watermark.

**Web app: [arj-codex.github.io/arjo-gallery](https://arj-codex.github.io/arjo-gallery)** · **Source: [github.com/ARJ-CODEX/arjo-gallery](https://github.com/ARJ-CODEX/arjo-gallery)** · **More by A.R.J: [github.com/ARJ-CODEX](https://github.com/ARJ-CODEX)**

## Highlights

- 🎨 **Original + 15 presets** — Cinema, Noir, Moody, Retro 70s, Neon Night, and more
- 🎚 **Fine tune** — brightness, contrast, saturation, warmth, fade, vignette, and film grain
- 🧲 **Frame tools** — rotation, flips, and center crops (1:1, 4:5, 16:9)
- ⬇ **Metadata-clean exports** — Studio, Privacy, and Vault exports decode the pixels and encode a new JPEG or PNG; the original file is never downloaded as a “clean” copy
- 🔍 **JPEG EXIF inspector** — shows readable GPS, device, timestamp, and camera-setting tags when present
- 🔐 **Encrypted vault** — photos, thumbnails, and names are encrypted at rest with AES-GCM; the key is derived from the PIN with PBKDF2 and kept only in memory while unlocked. Separate index/thumbnail stores keep large vaults responsive: the grid never loads every photo ciphertext, and names/thumbnails decrypt with bounded parallelism
- 🕶️ **Launcher disguise + break-in report (free)** — switch the Android home-screen icon **and name** to another A.R.J app (CalcForge Lite, NoteForge, TaskForge, ARJO Music, HealthForge) from Settings; failed vault PIN attempts are timestamped on-device and reported after unlock. Features competitors charge for, included free; see `docs/COMPETITOR_DISSECTION.md`
- 🧭 **Clear navigation** — main menu tabs, Back/Close controls, Escape handling, browser-history support, and native Android back handling when the Capacitor App plugin is available
- **Honest storage states** — full or blocked storage is reported as such (never as an empty library, PIN setup, or a successful save), and one corrupt record cannot break the Library or Vault grid
- **Smooth interaction** — glossy red-led ARJO identity, transform/opacity transitions with entrance motion capped to the first screenful of grid cells, cached Library/Vault grid rendering, display-resolution Studio preview with `requestAnimationFrame` throttling, and complete `prefers-reduced-motion` support (animation and transform states off)
- 📱 **PWA** — installable, with a network-first service worker, offline cache fallback, and a red-dominant icon set (192/512, maskable, Apple touch, ICO, and SVG) framed for phone launcher masks
- 🌑 **Dark glossy theme** — glossy red is dominant, supported by glossy black and shiny gold

## Privacy and security model

- Photos are processed locally. The app itself makes no analytics or cloud calls.
- Vault records use a fresh random 12-byte AES-GCM IV for every encrypted photo, thumbnail, and name. Record IDs are authenticated as additional data.
- The PIN is not stored. A salted PBKDF2 verifier checks the PIN, while a separate salt derives the vault encryption key. Repeated wrong PIN attempts are throttled.
- Older plaintext vault records are migrated after a successful unlock. The encryption salt is persisted before migration, and a record that fails migration is left untouched so a later unlock can retry.
- Locking clears the in-memory key, decrypted vault index, vault grid, viewer image, search text, object URLs, and any decrypted Vault photo open in Studio — in every open tab, not just the tab that locked. PIN change and backup restore lock other tabs, cross-tab changes stay in sync, and stale tabs cannot resurrect deleted photos. Auto-lock warns first when Studio edits are unsaved, and manual lock asks before discarding them.
- PIN change and backup restore run through a crash-safe journal (database v4 staging store): an interrupted change rolls back to the old PIN or finishes with the new PIN on next launch, never a half-converted vault. PIN entry uses secure password dialogs, never plain text prompts.
- Vault dates, sizes, and types live inside encrypted metadata; stored records and the index carry no plaintext date/size/type, and legacy records are migrated and stripped on unlock. The Library lists/searches from a lightweight index and loads thumbnails per page, so large collections do not hold every original in memory.
- Privacy blur areas are pixelated first and blurred second, so private detail is destroyed even on browsers without canvas filter support. The vault also locks when the app goes to the background and after the configured inactivity period.
- A short numeric PIN has limited entropy. Encryption protects stored vault data, but it cannot protect photos while the vault is unlocked or against malicious code already running in the app origin. Use a longer PIN where possible.
- If the PIN is forgotten, encrypted vault photos cannot be recovered.

## Metadata inspection limits

The inspector reads selected **JPEG EXIF** tags. It does not parse every metadata container, including PNG/WebP metadata, XMP, IPTC, JPEG comments, TIFF, or HEIC metadata. “No readable JPEG EXIF found” therefore does not prove that a file contains no metadata.

Exports are re-encoded from decoded pixels, so ordinary embedded metadata is not copied. Very large exports are capped at **4096 px** on the longest side to reduce mobile memory failures; the interface shows the capped export size before download. Animated images export as a still image.

## Pro and support

The free version is complete (Library, Studio, encrypted Vault, Privacy). A paid Pro tier is planned: **Settings → ARJO Gallery Pro & Support** contains the entitlement status and a license-key form (format/checksum validated locally only; activation is closed until a verifier is configured, nothing is stored, and a valid format grants nothing). No payment is taken in this version, and sponsor/crypto gateways are placeholders that stay disabled until real public payment details are supplied — no invented wallet addresses or fake checkout.

## Getting started

No build step or runtime dependency is required:

```bash
git clone https://github.com/ARJ-CODEX/arjo-gallery.git
cd arjo-gallery
npx serve .
```

Open the local URL printed by the server. Web Crypto and service workers require HTTPS or localhost.

## Tests

The heavy regression suite uses Node's built-in test runner and adds no runtime dependency:

```bash
node --check app.js
node --check sw.js
node --test tests/*.test.mjs
```

Tests cover vault cryptography, plaintext migration safety, metadata-export boundaries, XSS-safe rendering patterns, navigation/accessibility structure, service-worker update behavior, brand/license compliance, and performance-oriented rendering safeguards.

## Android

The GitHub Actions workflow builds a Capacitor APK and attaches `ArjoGallery-android.apk` to version-tag releases.

Important limitations:

- The repository CI workflow produces a **debug-signed APK** because no release signing secret is configured in this repository; the official GitHub Release APK is signed with the A.R.J Android release key. A future release-signed build may not install over the debug-signed build; export important vault photos before changing signing keys.
- The generated Capacitor Android project may include the default Internet permission even though ARJO Gallery does not use the network for photos. Do not treat the current APK as a zero-permission build until the generated manifest is explicitly hardened and verified.
- Native Android save/share plugins are not bundled. Exports use the WebView download path, which can vary by Android version and WebView implementation. There is no Web/PWA release; install the signed Android APK from the official GitHub Releases page.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `1` | Library |
| `2` | Studio |
| `3` | Vault |
| `4` | Privacy |
| `←` / `→` | Move between menu tabs when a tab is focused |
| `Esc` | Close the current modal/viewer or go back |

## Project structure

```text
arjo-gallery/
├── index.html              # Accessible app shell and navigation
├── style.css               # Glossy red ARJO identity and motion system
├── app.js                  # Studio, encrypted vault, EXIF inspector
├── manifest.json           # PWA manifest
├── sw.js                   # Network-first offline service worker
├── icon-512.png                # Brand icon
├── tests/                  # Node regression tests
├── docs/LESSONS_LEARNED.md # Reusable audit and engineering lessons
├── CHANGELOG.md            # Release history
└── mobile/                 # Capacitor configuration
```

## Roadmap

- Release-signed Android builds with verified manifest permissions
- Native Android Filesystem and Share integration with device tests
- Broader metadata-container inspection
- Free-form crop positioning and straightening
- Vault backup/export-all with encrypted archive support

## Trademark and branding

**ARJO Gallery™** and its logo are the exclusive brand of **A.R.J**. The ARJO name and logo may be used only to refer to this original project. They may not be used to rebrand, redistribute, or present another product as an official ARJO release.

## Bug reports and contributor credit

A person who submits a valid bug report that A.R.J verifies may opt in to public credit as a development contributor. With explicit consent, the contributor's chosen display name and GitHub profile may be listed in `CONTRIBUTORS.md` and linked from the README or guide.

Credit is never added without both verification and consent. Reporters may remain anonymous or use a pseudonym. Do not include passwords, API keys, private files, personal data, or unredacted security details in a public report. Duplicate, spam, self-promotional, abusive, or unverifiable reports are not eligible for credit.

Contributor credit is recognition only. It does not transfer ownership, copyright, licensing rights, payment rights, or project decision authority. A.R.J remains the owner of this app. A credited contributor may request correction or removal of their public credit. See `CONTRIBUTING.md` for the reporting and opt-in process.

## License

Copyright (c) A.R.J. All rights reserved.

Released under the **[A.R.J Proprietary License](LICENSE)**. No use, copying, modification, publication, distribution, sublicensing, or sale is permitted without prior written permission from A.R.J.

The application icon is transparent outside its brand frame, with glossy black only inside the frame.

**Topics:** `photo-editor`, `private-vault`, `metadata-cleaner`, `privacy`, `offline`, `android`, `pwa`
## Verified limitations

- Service-worker installation no longer fails if optional binary icons are absent from a text-only repository snapshot; core text assets are required and icons are cached opportunistically. Proper PNG/ICO files should still be uploaded for install prompts and launchers.
- Vault storage uses separate IndexedDB stores: full encrypted records, a lightweight encrypted index (name/organization metadata and sizes only), and encrypted thumbnails. Grid rendering reads the index, decrypts names/metadata with bounded parallelism (8 at a time), and fetches/decrypts only the visible page of thumbnails; a photo's ciphertext is loaded only when that photo is opened, exported, or re-encrypted. Pre-v3 vaults are backfilled one record at a time on unlock, and plaintext legacy records still migrate retry-safely. Search/sort still decrypts every name/metadata entry while unlocked (small), and the Library (not encrypted) still loads its local records for organization.
- New PINs require 6–12 digits. PIN verifier and encryption key derivation use 600,000 PBKDF2-SHA256 iterations; older verifiers upgrade after successful unlock. Local lockout counters can be tampered with by someone who can edit the device database, so they are a delay, not a security boundary.
- Vault added dates move into encrypted metadata for new/changed records; ciphertext sizes and record counts remain visible to someone with database access.
- Images over 100 MB or 80 megapixels are rejected before Studio/Library/Vault processing to reduce memory failure. Browser decoders may still use substantial memory below those limits.
- Android MediaStore saving, native share targets, FLAG_SECURE screenshots/recents protection, generated permissions, and release signing require native project/device verification and owner signing material. The web app cannot honestly claim those protections.

