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
- Use **Blur area** and drag across faces, license plates, documents, addresses, or other private details. Clear blur areas if needed.
- Undo and Redo cover presets, adjustments, framing, caption, and blur areas. Hold Compare to see the unedited framing.
- Save the edited result to Library, share a metadata-clean copy, copy it into Vault, or export JPEG, PNG, or WebP. Choose a maximum export size and filename. Large exports are capped at 4096 px for device safety.
- Back and Close return from the editor. Browser/Android back and Escape are supported where the platform allows them.

## Privacy and metadata

- Open one or more photos in Privacy. ARJO Gallery reads selected JPEG EXIF tags such as GPS, device, time, and camera settings, and detects common JPEG, PNG, WebP, and HEIC/HEIF metadata containers.
- Detection is not a complete forensic metadata audit. A result with no readable tags does not prove that every possible metadata container is absent.
- Clean export decodes the pixels and encodes a new file. The original file is never downloaded as the clean copy, so ordinary embedded metadata is not copied.
- Animated images export as a still image. Transparency becomes a light background for JPEG/WebP and remains available in PNG.

## Private Vault

- Create a 6–12 digit PIN. Use the longest practical PIN. Change PIN re-encrypts every Vault record. The PIN is never stored; it derives the AES-GCM key with PBKDF2.
- Vault photos, thumbnails, names, favorites, albums, and tags are encrypted at rest. A fresh IV is used for each encrypted field.
- Search and sort decrypted names/albums only while unlocked. Locking or backgrounding clears the key, decrypted grid, viewer, and object URLs.
- Repeated wrong PIN attempts are throttled. If the PIN is forgotten, encrypted photos cannot be recovered.
- **Encrypted backup** exports encrypted records and PIN derivation material. Anyone with that file can attempt PINs offline, so store it securely. Restore replaces the current vault after confirmation; unlock with the backup PIN afterward.
- A short numeric PIN has limited entropy. Encryption does not protect photos while unlocked or against malicious code already running in the app origin.

## Settings and navigation

- Settings controls vault auto-lock, default export quality, Library grid density, and default sort. Unsaved settings ask before discarding.
- Main menu: Library, Studio, Vault, Privacy. Keyboard shortcuts 1–4 switch views when not typing. Arrow keys move between focused tabs. Escape closes the current viewer/modal or goes back.
- The in-app **Guide** button opens this complete guide offline.

## Data safety and platform notes

- Clearing browser/app data can remove Library and Vault records. Export important photos and encrypted Vault backups before changing devices, browsers, signing keys, or app profiles.
- Web Crypto and service workers require HTTPS or localhost. Install the PWA for offline use after the first successful load.
- Android release signing, native save/share behavior, and generated manifest permissions require device verification. The current workflow is debug-signed unless owner signing secrets are configured.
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
- Vault grid rendering is paginated and page thumbnails decrypt in parallel, but search/sort currently decrypts names and organization metadata for the collection and IndexedDB records still contain photo ciphertext beside thumbnail ciphertext. A separate thumbnail/index store is a future migration, not claimed as done.
- New PINs require 6–12 digits. PIN verifier and encryption key derivation use 600,000 PBKDF2-SHA256 iterations; older verifiers upgrade after successful unlock. Local lockout counters can be tampered with by someone who can edit the device database, so they are a delay, not a security boundary.
- Vault added dates move into encrypted metadata for new/changed records; ciphertext sizes and record counts remain visible to someone with database access.
- Images over 100 MB or 80 megapixels are rejected before Studio/Library/Vault processing to reduce memory failure. Browser decoders may still use substantial memory below those limits.
- Android MediaStore saving, native share targets, FLAG_SECURE screenshots/recents protection, generated permissions, and release signing require native project/device verification and owner signing material. The web app cannot honestly claim those protections.

