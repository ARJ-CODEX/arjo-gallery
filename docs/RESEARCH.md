# ARJO Gallery Research and Decisions

## Sources checked

- W3C Web Share API: file sharing requires a secure context and user activation; `canShare()` should gate file payloads, with download fallback.
- File System Access guidance: pickers are Chromium-focused and need secure context/user activation, so ARJO Gallery keeps standard file inputs and drag-and-drop as the universal path.
- WCAG 2.2 target-size guidance: primary controls remain at least 44 px, with visible focus and keyboard navigation.
- Current gallery products organize around a chronological/searchable library, albums, favorites, archive, trash, batch selection, and a locked private area. ARJO Gallery implements those patterns locally without cloud recognition or tracking.
- Capacitor Android guidance: keep plugin versions aligned, request minimal permissions, handle Android back/lifecycle, and verify generated native configuration and signing on a real device.

## Decisions

- Library is the home view because a gallery needs organization before editing.
- Library records are local but not encrypted; Vault remains the encrypted boundary and now encrypts organization metadata too.
- Metadata cleaning always re-encodes decoded pixels. Container detection is reported separately from detailed JPEG EXIF parsing to avoid false clean claims.
- Batch export/share prepares clean copies only. Originals are never silently shared as clean files.
- Encrypted Vault backup is explicit and warned because backup files permit offline PIN guessing.
- No framework, CDN, analytics, remote font, worker, or network dependency was added. Rendering is paginated and search is debounced.

## Vault scalability decisions

- IndexedDB `getAll()` on a store containing photo ciphertext forces every original into memory for a grid render. ARJO Gallery therefore keeps three stores (full records, encrypted index, encrypted thumbnails), lists by index, pages thumbnails, and loads one photo ciphertext on demand. Key-only scans (`getAllKeys`) drive migration, PIN change, backup, and restore so those flows hold one record at a time.
- WebCrypto operations are parallelized with a fixed bound (8) rather than `Promise.all` over a whole page/collection, capping plaintext buffers and object URLs on low-memory phones.
- PIN change is two-phase (verify-all, then rewrite one by one, PIN record last). It is still not crash-atomic across records; the guide tells users to export an encrypted backup first and keep the tab open. A wrapped-data-key design would make PIN change O(1) and is the honest future step, not claimed as done.
- Header-first dimension checks (PNG IHDR, JPEG SOF, GIF, WebP VP8/VP8L/VP8X) reject >80 MP rasters before decoder allocation when parseable; unparseable headers still go through the decoder check.

## Limits

- No cloud backup, face recognition, semantic search, RAW development, video editing, or full language-independent metadata parser.
- Browser storage quotas and Android WebView download/share behavior vary by device.
- Release-signed Android and physical-device lifecycle verification remain owner/device tasks.
## Verified limitations

- Service-worker installation no longer fails if optional binary icons are absent from a text-only repository snapshot; core text assets are required and icons are cached opportunistically. Proper PNG/ICO files should still be uploaded for install prompts and launchers.
- Vault storage uses separate IndexedDB stores: full encrypted records, a lightweight encrypted index (name/organization metadata and sizes only), and encrypted thumbnails. Grid rendering reads the index, decrypts names/metadata with bounded parallelism (8 at a time), and fetches/decrypts only the visible page of thumbnails; a photo's ciphertext is loaded only when that photo is opened, exported, or re-encrypted. Pre-v3 vaults are backfilled one record at a time on unlock, and plaintext legacy records still migrate retry-safely. Search/sort still decrypts every name/metadata entry while unlocked (small), and the Library (not encrypted) still loads its local records for organization.
- New PINs require 6–12 digits. PIN verifier and encryption key derivation use 600,000 PBKDF2-SHA256 iterations; older verifiers upgrade after successful unlock. Local lockout counters can be tampered with by someone who can edit the device database, so they are a delay, not a security boundary.
- Vault added dates move into encrypted metadata for new/changed records; ciphertext sizes and record counts remain visible to someone with database access.
- Images over 100 MB or 80 megapixels are rejected before Studio/Library/Vault processing to reduce memory failure. Browser decoders may still use substantial memory below those limits.
- Android MediaStore saving, native share targets, FLAG_SECURE screenshots/recents protection, generated permissions, and release signing require native project/device verification and owner signing material. The web app cannot honestly claim those protections.

