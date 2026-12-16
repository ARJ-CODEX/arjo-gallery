# Changelog

All notable changes to ARJO Gallery are documented here.

## Unreleased

### Security and privacy

- Encrypted vault photos, thumbnails, and names at rest with AES-GCM.
- Derived the vault key from the PIN with PBKDF2-HMAC-SHA-256 and a separate random salt.
- Added retry-safe migration for legacy plaintext vault records without deleting records that fail migration.
- Added failed-PIN throttling with exponential lockout.
- Locked the vault on backgrounding and cleared the in-memory key, vault DOM, viewer image, and object URLs on lock.
- Re-encoded Studio, Privacy, and Vault exports from decoded pixels; the stored original is never downloaded as a clean copy.
- Removed untrusted-data `innerHTML` rendering and added a restrictive Content Security Policy.
- Corrected the inverted metadata-inspector clean state and documented JPEG EXIF inspection limits.

### Experience and performance

- Fixed Studio/Vault/Privacy view switching.
- Added a clear main menu, Back/Close controls, browser-history navigation, Escape handling, modal focus trapping, and native Android back handling when available.
- Converted preset and vault items to real keyboard-operable buttons with pressed/selected states and visible focus.
- Applied the ARJO glossy identity: red dominant, black supporting, gold accents.
- Added polished transform/opacity transitions for views, panels, menus, modals, lists, buttons, loading, success, and error states.
- Throttled preview rendering with `requestAnimationFrame`, cached transformed preview work, and deferred preset-thumbnail refreshes.
- Respected `prefers-reduced-motion`.
- Replaced the icon with a distinct red-dominant glossy AG aperture set: favicon ICO/SVG, PWA 192/512, maskable 512 with safe-zone padding, and Apple touch 180; verified circle, squircle, rounded-square, and small-size framing.

### Reliability and documentation

- Capped large exports at 4096 px, surfaced the capped size, handled encoder failure, filled transparency for JPEG output, and corrected export extensions.
- Changed the PWA service worker to network-first with successful-response-only caching and offline fallback.
- Replaced the former brand license with the proprietary A.R.J License.
- Corrected README claims about presets, themes, encryption, metadata inspection, Android signing, permissions, and native save/share limitations.
- Added a heavy Node regression suite covering cryptography, migration, export boundaries, XSS regressions, navigation, accessibility, branding, service-worker behavior, and repeated encryption workloads.
- Icons are transparent outside the brand frame, with glossy black only inside the frame.
## Unreleased

- Added complete offline Library organization, batch actions, archive/trash, albums, favorites, search, and sorting.
- Added Studio Undo/Redo, straighten, crop positioning, captions, privacy blur, WebP/resize export, Save to Library, and Share clean copy.
- Added encrypted Vault organization metadata, search/sort/filter, unified viewer navigation, and encrypted backup/restore.
- Added multi-file metadata container inspection and batch clean exports.
- Fixed icon declarations, offline guide caching, and CSP-safe in-app guide styling.

