# ARJO Gallery User Guide

ARJO Gallery is an offline photo library, photo studio, privacy tool, and encrypted private vault by A.R.J. Photos are processed on this device. There is no account, cloud upload, analytics, or watermark.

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
- Search and sort decrypted names/albums only while unlocked. Locking or backgrounding clears the key, decrypted grid, viewer, object URLs, and any decrypted Vault photo open in Studio (with a warning before auto-lock if Studio edits are unsaved).
- Repeated wrong PIN attempts are throttled. If the PIN is forgotten, encrypted photos cannot be recovered.
- **Encrypted backup** exports encrypted records and PIN derivation material. Anyone with that file can attempt PINs offline, so store it securely. Restore replaces the current vault after confirmation through the same crash-safe journal, so an interrupted restore cannot half-replace the vault; unlock with the backup PIN afterward. A backup file is roughly one third larger than the encrypted photos it contains; very large vaults need enough free space for the download and for restore.
- **Export clean** downloads a re-encoded copy without ordinary embedded metadata. **Export original** (in the photo viewer) downloads the exact stored file after a warning — it may contain GPS and device metadata, so share it only deliberately.
- The vault locks automatically after the inactivity time in Settings, and immediately when the app goes to the background. Locking clears the key, decrypted names, grid, viewer, and search text.
- Large vaults stay responsive: the grid reads a small encrypted index and decrypts only the visible page of thumbnails. Changing the PIN verifies every photo first, then re-encrypts one photo at a time; keep the tab open and export an encrypted backup first for large vaults.
- A short numeric PIN has limited entropy. Encryption does not protect photos while unlocked or against malicious code already running in the app origin.

## Settings and navigation

- Settings controls vault auto-lock, default export quality, Library grid density, and default sort. Unsaved settings ask before discarding.
- Main menu: Library, Studio, Vault, Privacy. Keyboard shortcuts 1–4 switch views when not typing. Arrow keys move between focused tabs. Escape closes the current viewer/modal or goes back. If your system requests reduced motion, ARJO Gallery turns off animation and movement effects.
- The in-app **Guide** button opens this complete guide offline.

## Pro and support

- The free version is complete for everyday use: Library, Studio, encrypted Vault, and Privacy tools are not locked or watermarked.
- **Settings → ARJO Gallery Pro & Support** shows your status. If you received a license key, enter it there to activate Pro on this device; only a hash of the key is stored, never the key itself. Remove key returns the device to Free.
- No payment is taken inside this version. Sponsor and crypto payment options will appear in that section only when they are really available — the app never shows invented wallet addresses or fake checkout.
- Follow releases and support A.R.J at github.com/ARJ-CODEX.

## Data safety and platform notes

- Clearing browser/app data can remove Library and Vault records. Export important photos and encrypted Vault backups before changing devices, browsers, signing keys, or app profiles.
- Web Crypto and service workers require HTTPS or localhost. Install the PWA for offline use after the first successful load.
- Android release signing, native save/share behavior, and generated manifest permissions require device verification. The current workflow is debug-signed unless owner signing secrets are configured. The web/PWA build cannot provide Android FLAG_SECURE screenshot/recents protection, MediaStore gallery saving, or native share targets; those require a native build verified on a real device, and are not claimed here.
- Sharing uses the operating system share sheet when file sharing is supported; otherwise ARJO Gallery downloads a clean copy.

## Troubleshooting

- Import fails: try JPEG, PNG, or WebP; check free storage; import fewer very large files at once.
- Export fails: choose a smaller maximum size or PNG.
- Vault will not unlock: wait for throttling to expire and check the PIN. There is no recovery path.
- A photo looks cropped: change crop ratio or Crop X/Y, or return to Free.
- Blur is too weak or misplaced: clear blur areas and draw a larger area.
- Library appears empty after changing browser/profile: local data is profile-specific; import your backup/originals again.

## License

Proprietary A.R.J License. All rights reserved. See `LICENSE`.

A.R.J
## Verified limitations

- Service-worker installation no longer fails if optional binary icons are absent from a text-only repository snapshot; core text assets are required and icons are cached opportunistically. Proper PNG/ICO files should still be uploaded for install prompts and launchers.
- Vault storage uses separate IndexedDB stores: full encrypted records, a lightweight encrypted index (encrypted name/organization metadata only — no plaintext dates, sizes, or types; those live inside the encrypted metadata), encrypted thumbnails, and a staging store used only by the crash-safe PIN-change/restore journal. The Library likewise lists and searches from a lightweight index and loads thumbnails per page, so large collections do not hold every original photo in memory. Grid rendering reads the index, decrypts names/metadata with bounded parallelism (8 at a time), and fetches/decrypts only the visible page of thumbnails; a photo's ciphertext is loaded only when that photo is opened, exported, or re-encrypted. Pre-v3 vaults are backfilled one record at a time on unlock, and plaintext legacy records still migrate retry-safely. Search/sort still decrypts every name/metadata entry while unlocked (small), and the Library (not encrypted) still loads its local records for organization.
- New PINs require 6–12 digits. PIN verifier and encryption key derivation use 600,000 PBKDF2-SHA256 iterations; older verifiers upgrade after successful unlock. Local lockout counters can be tampered with by someone who can edit the device database, so they are a delay, not a security boundary.
- Vault added dates, sizes, and types live inside encrypted metadata; older records are migrated and stripped of plaintext fields on unlock. Ciphertext sizes and record counts remain visible to someone with database access.
- Images over 100 MB or 80 megapixels are rejected before Studio/Library/Vault processing to reduce memory failure. Browser decoders may still use substantial memory below those limits.
- Android MediaStore saving, native share targets, FLAG_SECURE screenshots/recents protection, generated permissions, and release signing require native project/device verification and owner signing material. The web app cannot honestly claim those protections.

