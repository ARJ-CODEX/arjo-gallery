# Changelog

Official downloads: https://github.com/ARJ-CODEX/arjo-gallery/releases

All notable changes to ARJO Gallery are documented here.

## [1.0.10] - 2026-12-27
- Interface cleanup: the redundant author label was removed from the app interface. The © A.R.J line and the GitHub, apps home, and coffee donate icons remain in place.
- Service worker cache bumped to `arjogallery-v15`.

## [1.0.9] - 2026-12-26
- A.R.J link icons updated: the GitHub, apps home (`arj-home.webp`), and coffee donate (`arj-donate.webp`) icons in the menu and footer use the current A.R.J artwork.
- Service worker cache bumped to `arjogallery-v14`.

## [1.0.8] - 2026-12-19
- Vault hardening: native Vault share no longer locks the vault mid-chooser, PIN change decrypts with the captured old key and fails closed, large encrypted backups round-trip, and backup export verifies every payload before writing.
- Photo viewer opens reliably in Library and Vault; Hold-to-Compare keeps blur redactions covered.
- Restore requires the backup PIN and verifies all payloads before replacing the current vault; viewer, batch, album, tag, import, and export edge cases report honestly.
- Native save/share are serialized, share success waits for the chooser, and the main activity is no longer exported outside the launcher aliases.

## [1.0.7] - 2026-12-19
- Vault journal recovery is serialized with PIN change/restore and a damaged or incomplete journal stops before changing anything, so a second tab can no longer roll back a live re-encryption and strand photos under the old key.
- Encrypted backup export holds the vault lock for a consistent snapshot and streams large backups, restores, and shares instead of holding them whole in memory.
- Blur areas are stored in photo coordinates and follow rotate, flip, crop, and straighten instead of shifting onto a different region.
- Confirm dialogs trap focus, settings discard asks once, library thumbnails stay visible past 300 photos, batch and import results report partial failures and skipped files, and the exit warning covers unsaved settings and running vault operations.
- Native share copies are unique, pruned, and cleared on vault lock; native save success is reported only after the file is actually saved.
- CI no longer attaches a debug APK to tagged releases and includes every web asset.

## [1.0.6] - 2026-12-19
- In-app confirm dialogs (Android WebView confirm was unreliable), native save to Pictures/Downloads and native share, FLAG_SECURE, allowBackup disabled.
- Plaintext legacy vault records are included in PIN change and migrated before backup export instead of being lost/skipped.

## [1.0.5] - 2026-12-18

- Launcher disguise (free): Settings can switch the Android home-screen icon **and name** to another A.R.J app — CalcForge Lite, NoteForge, TaskForge, ARJO Music, or HealthForge — via activity-alias components; exactly one launcher entry is enabled at a time and switching never kills the running app or touches photos/vault/PIN.
- Break-in report (free): failed vault PIN attempts are timestamped on-device (capped at 20), shown after unlock and in Settings with a clear action; no PIN is stored and no photo is taken.
- Competitor dissection recorded in `docs/COMPETITOR_DISSECTION.md` (clean-room; paid vault features made free, honest limits stated).

## [1.0.4] - 2026-12-18

- Qwen review fixes: edit canvas allows page scroll unless Blur is active; grid entrance animation only for new cells; cross-tab sync messages handled once; density applied at startup; stronger tab/primary contrast.

## [1.0.3] - 2026-12-17

- Back law: Back on the main screen and closing the desktop window now ask Stay or Exit first, with a clear warning when unsaved work or a running operation would be lost. Internal Back stays immediate unless a form has unsaved changes.

## [1.0.2] - 2026-12-16


### Cross-tab, storage-honesty, and corrupt-record fixes

- Locking the Vault in one tab now locks every open tab and clears decrypted grid, viewer, Studio photo, and key there too (BroadcastChannel with a storage-event fallback). PIN create/change and backup restore lock other tabs; Library/Vault/settings changes sync across tabs; conditional writes stop a stale tab resurrecting a deleted photo; Web Locks serialize PIN administration and keep vault mutations out of a PIN change/restore, with an epoch check so a queued old-key write fails instead of stranding a photo. A second tab still showing PIN setup can no longer overwrite the PIN another tab created.
- Blocked/full storage is honest: storage reads/writes never throw through startup, auto-lock, or settings; a failed storage read never shows PIN setup or an empty library; partial imports report how many photos actually saved; settings/Pro activation only claim success when saved.
- One corrupt record cannot break the Library or Vault: corrupt dates render as "Unknown date", a corrupt Vault thumbnail shows a labeled placeholder cell that can still be opened or deleted, backup/PIN change stop with a clear message instead of skipping (and deleting) a corrupt record.
- Guide and dialogs agree on Back/Escape/history/focus: the guide traps focus, closes on browser/Android back, and shortcuts no longer switch views behind the guide or a modal; Escape/browser back run the same unsaved-settings, album-entry, and PIN-clearing guards as Back/Close. Studio Escape asks before discarding unsaved edits.
- Service worker v7 only cleans up its own caches, only caches this app's assets, requires core text assets at install while tolerating missing binary icons, and a full/blocked cache can no longer break a network-served page. Android staging copies `guide.js`, `sw.js`, `GUIDE.md`, and icons when present, warning instead of failing when binary icons are absent.
- Readable text floor (nothing below 0.75rem, 1rem inputs) and 44px touch targets for segmented buttons, sliders, and footer links.

- Added a prominent Download section near the top of the README and guide with version 1.0.2, honest platform availability, official GitHub Releases link, install steps, checksum guidance, signing status, and changelog link.


- Added an opt-in contributor-credit policy for verified bug reporters, with consent, privacy, and anti-spam safeguards.
### Crash-safe vault, grid, and layout fixes

- PIN change and encrypted-backup restore are now journaled two-phase operations (database v4 `vaultStaging` store): records stage one at a time with the live vault untouched, a single journal flip marks the replacement ready, and recovery at startup/before unlock either rolls staging back or finishes the commit — including the PIN swap in the same transaction that clears the journal. An interrupted change can no longer leave records split between old and new keys.
- PIN change uses a secure password dialog (current/new/repeat, Back/Close, inline errors); album names use a proper in-app dialog. No `prompt()` remains anywhere.
- Locking now clears a decrypted Vault photo open in Studio (bitmap, preview/preset canvases, caption, history), not just the viewer and grid. Studio tracks unsaved edits: Back/Close/Replace and manual lock ask before discarding, auto-lock warns a minute ahead, and editing a Vault photo counts as Vault activity.
- Vault dates, sizes, and types moved fully inside encrypted metadata; index entries and stored payloads carry no plaintext date/size/type, legacy records are migrated and stripped on unlock, and new backups omit them too.
- Library storage split into full-record, index, and thumbnail stores: listing/searching reads only the index, thumbnails load per visible page with an LRU object-URL cache reused across searches, and originals load on demand for viewer/batch work. Existing libraries backfill one record at a time.
- Fixed photo-grid cells stretching into tall strips: cells own a square aspect ratio, images fill the cell, and `content-visibility` row sizing is disabled for grid items.
- Privacy blur pixelates before blurring (with a region snapshot instead of self-draw), so redaction destroys detail even without `ctx.filter` support.
- Typography is rem-based with rem breakpoints, two-by-two tabs when rem width is tight, wrapping toolbars/modals, and the toast sits above the floating Guide button: 320 px at 200% font has no horizontal overflow and every control stays reachable. The in-app guide renders formatted headings/lists instead of raw markdown.
- Service worker v6 installs per-asset tolerantly (one missing binary icon cannot kill offline install); Android staging now ships `guide.js`, `sw.js`, and `GUIDE.md` with a glossy-black adaptive-icon background.

### Animation and rendering performance

- Removed the two scroll-repaint traps: the fixed-attachment page gradient and the backdrop blur on the sticky tab bar (its background was already near-opaque). Measured on a seeded 240-photo library in mobile Chromium, median scroll frame time fell from about 67 ms to about 17 ms.
- Grid entrance motion is capped to the first 24 cells with a short stagger instead of animating all 120 cells of a page at once; panels and insight items no longer re-animate on every tab switch (the view transition covers it). Off-screen cells originally used `content-visibility`; that later caused tall-strip cells and was removed (see crash-safe vault fixes).
- Library records are cached after first load: search, filter, sort, "Show more", and selection no longer re-read every photo blob from IndexedDB or rebuild the grid per tap. Selection toggles in place. Both grids build into a document fragment and swap once, share one date formatter, and only rebuild the album menu when albums change. A render-generation guard stops stale Library renders repainting.
- The decrypted Vault index and thumbnail object URLs are cached while unlocked, so Vault search/filter/sort no longer re-decrypt every name and thumbnail per keystroke. Any vault write invalidates the cache; locking revokes every cached URL and clears the cache, and a render superseded mid-decrypt discards its thumbnails.
- Studio preview now renders at display resolution (stage width x device pixel ratio, capped) instead of a fixed 1500 px, transforms a downscaled preview source so straighten/crop sliders do not re-scale a multi-megapixel bitmap every frame (median straighten frame about 60 ms to about 5 ms in the same test), draws preset thumbnails straight into canvases instead of 16 synchronous `toDataURL` JPEG encodes per refresh, and no longer reallocates the edit canvas backing store when its size is unchanged. Pending preview frames/timers are cancelled when the photo closes; resizing re-renders at the new display size.
- Transitions animate transform/opacity/colour only, never paint-heavy `box-shadow`; hover lifts apply only on devices that can really hover. `prefers-reduced-motion` now removes animation and transitions entirely (not 0.01 ms) and disables hover/active/selected transform states.


### Vault scalability and usability re-check

- Split vault storage into full-record, encrypted index, and encrypted thumbnail IndexedDB stores (database v3). The grid reads only the index, decrypts names/metadata and the visible thumbnail page with bounded parallelism (8), and loads a photo ciphertext only on open/export. Existing vaults backfill one record at a time on unlock; plaintext migration remains retry-safe.
- PIN change now verifies every record decrypts before rewriting anything, then re-encrypts one record at a time with bounded memory and preserves added dates. Encrypted backup streams records into the download; restore validates and decodes the whole backup before replacing anything, and rejects duplicate/hostile records.
- Fixed PIN create/unlock (and Save to Library / Share) buttons staying disabled after first use: async handlers now capture their button before awaiting, because `event.currentTarget` is null after dispatch.
- Locking also clears decrypted vault names/metadata, viewer state, and search text, and a render-generation guard prevents a stale render from repainting after lock.
- Oversized images are rejected from container headers (PNG/JPEG/GIF/WebP) before bitmap allocation where the header is parseable; the 100 MB / 80 megapixel limits remain.
- Added a clear Pro & Support section in Settings: free version stays complete, license-key activation with local format/checksum validation (hash-only storage), entitlement/feature-flag architecture, and disabled sponsor/crypto placeholders with no invented wallet or checkout.
- First-run simplification: empty Library/Vault show one clear primary action and hide search/filter clutter until photos exist; no-results states explain how to recover; Settings has a visible label; PIN fields say exactly what to type; viewer Back names its destination; "Copy to Vault" no longer says "Move".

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
### Additional changes in 1.0.2


- Added complete offline Library organization, batch actions, archive/trash, albums, favorites, search, and sorting.
- Added Studio Undo/Redo, straighten, crop positioning, captions, privacy blur, WebP/resize export, Save to Library, and Share clean copy.
- Added encrypted Vault organization metadata, search/sort/filter, unified viewer navigation, and encrypted backup/restore.
- Added multi-file metadata container inspection and batch clean exports.
- Fixed icon declarations, offline guide caching, and CSP-safe in-app guide styling.

