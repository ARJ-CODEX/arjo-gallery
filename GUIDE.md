# ARJO Gallery User Guide

ARJO Gallery is an offline photo library, photo studio, privacy tool, and encrypted private vault by A.R.J. Photos are processed on this device. There is no account, cloud upload, analytics, or watermark.

<!-- download-status:start -->
## Download

**Current version:** 1.0.10 (2026-12-27)

**Official downloads:** [GitHub Releases](https://github.com/ARJ-CODEX/arjo-gallery/releases) (tag `v1.0.10`)

Version 1.0.10 is a native Android release by A.R.J. Download `ARJO-Gallery-1.0.10-android.apk` from the official GitHub Releases page above; it is signed with the A.R.J Android release key. There is no Web/PWA release.

### Verify before installing

- Download only from the official GitHub Releases page above.
- Verify the SHA-256 checksum of every downloaded asset against `SHA256SUMS` published with this release before installing or running it; checksum verification does not replace code signing.
- No Pro checkout is configured in this release and no payment is taken in the app. To support A.R.J voluntarily, use the coffee icon in the app or the official donate page: https://arj-donate.pages.dev. The free version is complete.
- See [CHANGELOG.md](CHANGELOG.md) for version history and update notes. Back up or export your data before updating when the app provides an export option.
<!-- download-status:end -->

## Library

- Select **Add photos** to import one or many images, use **Camera** on supported phones, or drag image files into the Library panel.
- Search by name, album, or tag. Filter by all photos, favorites, archive, trash, or a specific album. Sort by date, name, or size.
- Select **Select** for batch actions: favorite, add to an album, archive, metadata-clean export, share, copy into the encrypted Vault, move to trash/restore, or delete forever.
- Archive hides a photo from the main collection without deleting it. Trash is a holding area; delete forever is permanent.
- Open a photo to use Previous/Next, Favorite, Edit, Share clean, Export clean, or Delete.
- Library copies are stored locally in the app/browser profile. They are not encrypted. Use Vault for private encrypted copies and keep separate backups of important originals.

## Studio

- Open or replace a photo. Apply Original or one of 15 presets, then fine-tune brightness, contrast, saturation, warmth, fade, vignette, and grain.
- Rotate, flip, straighten, choose a crop ratio, and position the crop with Crop X/Y.
- Add an optional caption and choose its position and size.
- Use **Blur area** and drag across faces, license plates, documents, addresses, or other private details. Blur areas are pixelated first and blurred second, so private detail is destroyed even on browsers without canvas filter support. Clear blur areas if needed.
- Undo and Redo cover presets, adjustments, framing, caption, and blur areas. Hold Compare to see the unedited framing.
- Save the edited result to Library, share a metadata-clean copy, copy it into Vault, or export JPEG, PNG, or WebP. Choose a maximum export size and filename. Large exports are capped at 4096 px for device safety.
- Back and Close return from the editor and ask before discarding unsaved edits. Browser/Android back and Escape are supported where the platform allows them.

## Privacy and metadata

- Open one or more photos in Privacy. ARJO Gallery reads selected JPEG EXIF tags such as GPS, device, time, and camera settings, and detects common JPEG, PNG, WebP, and HEIC/HEIF metadata containers.
- Detection is not a complete forensic metadata audit. A result with no readable tags does not prove that every possible metadata container is absent.
- Clean export decodes the pixels and encodes a new file. The original file is never downloaded as the clean copy, so ordinary embedded metadata is not copied.
- Animated images export as a still image. Transparency becomes a light background for JPEG/WebP and remains available in PNG.

## Private Vault

- Create a 6–12 digit PIN. Use the longest practical PIN. Change PIN (in a secure password dialog, never a plain text prompt) re-encrypts every Vault record through a crash-safe journal: if the app closes or crashes midway, the next launch either rolls back to the old PIN or finishes with the new PIN — the vault is never left half-converted. The PIN is never stored; it derives the AES-GCM key with PBKDF2.
- Vault photos, thumbnails, names, favorites, albums, and tags are encrypted at rest. A fresh IV is used for each encrypted field.
- Search and sort decrypted names/albums only while unlocked. Locking or backgrounding clears the key, decrypted grid, viewer, object URLs, and any decrypted Vault photo open in Studio (with a warning before auto-lock if Studio edits are unsaved). Locking in one browser tab also locks every other open tab and clears its decrypted grid, viewer, and Studio photo; changing the PIN or restoring a backup in one tab locks the others. Library and Vault changes made in one tab appear in the others, and a photo deleted in one tab is not brought back by a stale tab.
- Repeated wrong PIN attempts are throttled. If the PIN is forgotten, encrypted photos cannot be recovered.
- **Encrypted backup** exports encrypted records and PIN derivation material. Anyone with that file can attempt PINs offline, so store it securely. Restore replaces the current vault after confirmation through the same crash-safe journal, so an interrupted restore cannot half-replace the vault; unlock with the backup PIN afterward. A backup file is roughly one third larger than the encrypted photos it contains; very large vaults need enough free space for the download and for restore.
- **Export clean** downloads a re-encoded copy without ordinary embedded metadata. **Export original** (in the photo viewer) downloads the exact stored file after a warning — it may contain GPS and device metadata, so share it only deliberately.
- The vault locks automatically after the inactivity time in Settings, and immediately when the app goes to the background. Locking clears the key, decrypted names, grid, viewer, and search text.
- Large vaults stay responsive: the grid reads a small encrypted index and decrypts only the visible page of thumbnails. Changing the PIN verifies every photo first, then re-encrypts one photo at a time; keep the tab open and export an encrypted backup first for large vaults.
- A short numeric PIN has limited entropy. Encryption does not protect photos while unlocked or against malicious code already running in the app origin.

## Settings and navigation

- Settings controls vault auto-lock, default export quality, Library grid density, and default sort. Unsaved settings ask before discarding.
- **Launcher disguise (Android app):** Settings → Launcher disguise changes the home-screen icon **and name** to another A.R.J app — CalcForge Lite, NoteForge, TaskForge, ARJO Music, or HealthForge — so the private gallery does not announce itself. Photos, vault, and PIN are untouched, and switching back to ARJO Gallery is one tap. Some launchers refresh the icon after a few seconds. Android Settings → Apps still lists the real package; the disguise protects against casual glances, not a determined search of the unlocked phone.
- **Break-in report:** failed vault PIN attempts are timestamped on this device and shown after the next successful unlock and in Settings, where the report can be cleared. Only times are stored — never the typed PIN, and no photo is taken.
- Main menu: Library, Studio, Vault, Privacy. Keyboard shortcuts 1–4 switch views when not typing. Arrow keys move between focused tabs. Escape closes the current viewer/modal or goes back. If your system requests reduced motion, ARJO Gallery turns off animation and movement effects.
- The in-app **Guide** button opens this complete guide offline. Back, Close, Escape, and browser/Android back close the guide and return focus to where you were; keyboard shortcuts do not switch views behind the guide or an open dialog.

## Pro and support

- The free version is complete for everyday use: Library, Studio, encrypted Vault, and Privacy tools are not locked or watermarked.
- **Settings → ARJO Gallery Pro & Support** shows your status. License activation is not available yet because no license verifier is configured. The form only checks key format/checksum locally, stores nothing, and grants nothing; the plan remains Free.
- No payment is taken inside this version and Pro cannot be bought yet. To support A.R.J voluntarily, tap the coffee icon in Settings or the footer — it opens the official donate page (arj-donate.pages.dev). Never send payment to any other page or address claiming to represent ARJO Gallery or A.R.J.

## Data safety and platform notes

- Clearing browser/app data can remove Library and Vault records. Export important photos and encrypted Vault backups before changing devices, browsers, signing keys, or app profiles.
- Web Crypto and service workers require HTTPS or localhost. The signed Android APK is the release; there is no Web/PWA release.
- Android release signing, native save/share behavior, and generated manifest permissions require device verification. The repository CI workflow is debug-signed unless owner signing secrets are configured; the official GitHub Release APK is signed with the A.R.J Android release key. The shipped manual Android shell provides FLAG_SECURE, MediaStore saving, and native share targets.
- Sharing uses the operating system share sheet when file sharing is supported; otherwise ARJO Gallery downloads a clean copy.

## Troubleshooting

- Import fails: try JPEG, PNG, or WebP; check free storage; import fewer very large files at once. If storage is full or blocked, the app says so and reports how many photos were actually saved; it never shows an empty library or PIN setup just because storage could not be read.
- Export fails: choose a smaller maximum size or PNG.
- Vault will not unlock: wait for throttling to expire and check the PIN. There is no recovery path.
- A photo looks cropped: change crop ratio or Crop X/Y, or return to Free.
- Blur is too weak or misplaced: clear blur areas and draw a larger area.
- Library appears empty after changing browser/profile: local data is profile-specific; import your backup/originals again.

## Bug reports and contributor credit

A person who submits a valid bug report that A.R.J verifies may opt in to public credit as a development contributor. With explicit consent, the contributor's chosen display name and GitHub profile may be listed in `CONTRIBUTORS.md` and linked from the README or guide.

Credit is never added without both verification and consent. Reporters may remain anonymous or use a pseudonym. Do not include passwords, API keys, private files, personal data, or unredacted security details in a public report. Duplicate, spam, self-promotional, abusive, or unverifiable reports are not eligible for credit.

Contributor credit is recognition only. It does not transfer ownership, copyright, licensing rights, payment rights, or project decision authority. A.R.J remains the owner of this app. A credited contributor may request correction or removal of their public credit. See `CONTRIBUTING.md` for the reporting and opt-in process.

## License

Proprietary A.R.J License. All rights reserved. See `LICENSE`.

A.R.J

## Back button and exiting

Back inside the app returns to the previous screen or closes the open dialog immediately. If a form has unsaved changes, or an operation is running, Back first asks whether to discard or keep editing. On the main (root) screen, the Android Back button and closing the desktop window ask Stay or Exit before the app closes, with a clear warning when unsaved work or a running operation would be lost.
