# Lessons Learned

Reusable engineering lessons from the ARJO Gallery audit and upgrade. Apply these checks to future ARJO and FORGE applications before calling a feature complete.

## Security boundaries must be explicit

- A PIN screen is not encryption. If an app claims a private vault, encrypt the stored payload and thumbnails, keep keys only in memory while unlocked, use a fresh AES-GCM IV per field, and authenticate record context as additional data.
- Persist key-derivation salt before migrating records. Migration must be retry-safe: replace a record only after its encrypted replacement is complete, and leave failures untouched.
- A short PIN has limited entropy even with PBKDF2. Add throttling, explain recovery limits, and never overstate protection while unlocked.
- Locking must clear secrets and rendered private content, including DOM nodes and object URLs. Backgrounding is a lock event for sensitive apps.

## Metadata claims need a data-flow proof

- Never download an original file and label it clean. A clean export must decode pixels and encode a new file.
- Test the actual export path, extension, encoder failure, transparency handling, and size cap.
- An inspector that reads one format must say so. “No readable JPEG EXIF” is not the same as “this file has no metadata.”
- File-derived strings are untrusted. Render them with `textContent`, not `innerHTML`, and use CSP as defense in depth.

## Navigation is part of correctness

- Every subview, modal, viewer, and settings screen needs an obvious Back or Close path.
- Browser history, Escape, Android back, focus trapping, focus return, and tab keyboard patterns should agree with each other.
- Clickable cards are buttons. They need keyboard operation, accessible names, pressed/selected state, visible focus, and touch targets of at least about 44 px.

## Smoothness is an engineering budget

- Animate transform and opacity, not layout properties.
- Throttle expensive canvas work with `requestAnimationFrame`; cache transformed preview work; defer thumbnail regeneration to idle time.
- Loading, success, and error feedback should be visible, animated, and announced without blocking the interface.
- Respect `prefers-reduced-motion` across views, panels, menus, modals, lists, and controls.

## Brand and license checks belong in tests

- ARJO is glossy-red dominant with glossy black and shiny gold. Other brand names must not leak into UI, code comments, workflows, package names, or documentation.
- Every repository uses the proprietary A.R.J License. Remove template instructions, mojibake, permissive grants, and contribution language that conflicts with the license.
- Documentation must distinguish implemented behavior from roadmap items, especially encryption, offline support, themes, permissions, signing, and native platform features.

## Release honesty

- Debug-signed Android builds are test builds, not a stable upgrade channel. Release signing, version codes, manifest permissions, and native save/share behavior require explicit configuration and device testing.
- Service workers should not serve stale code indefinitely. Prefer network-first or a deliberate update strategy, cache only successful same-origin responses, and test offline fallback.
- Heavy tests should include behavioral cryptography and migration tests, hostile-input regressions, export-boundary tests, accessibility/navigation structure, brand/license compliance, and repeated workloads—not only syntax checks.

## Icons are product surfaces

- Give every app a distinct, polished icon in the formats its platforms need: favicon, PWA 192/512, maskable, Apple touch, and Android/desktop where supported.
- Keep meaningful artwork inside the maskable safe zone. Test circle, squircle, and rounded-square launcher masks plus 32–96 px sizes; the home-screen icon must remain clear and complete, never cropped.
- Measure the brand color balance in the final raster. ARJO artwork should read red first, with black support and gold accents.
- Icons are transparent outside the brand frame, with glossy black only inside the frame.

## User guide and distinct experience

- Keep the complete guide both in GitHub (`GUIDE.md`) and inside the app.
- Give each app a distinct menu/animation character when needed so apps do not feel repetitive.
- Record approved rules and lessons learned, then reuse them in later apps.
## Complete gallery completion

- A photo studio plus vault is not a complete gallery; organization, batch work, archive/trash, and viewer navigation are core workflows.
- Organization metadata can reveal private context, so Vault favorites/albums/tags are encrypted with the same key boundary as names and thumbnails.
- Embedded base64 PNG-in-SVG is only a GitHub text fallback; manifests and HTML must still declare the real PNG/ICO files accurately.
- Inline guide styles violate a strict CSP. Guide styling belongs in the app stylesheet and the service worker must cache `guide.js`.
- Encrypted backups need explicit offline-guessing warnings and hostile-structure validation before restore.


## Vault scalability and first-run clarity

- Never `getAll()` a store that contains originals to render a list. Separate index and thumbnail stores, page the visible items, bound decrypt parallelism, and load one original on demand. Migration/backfill must stream by key, one record at a time.
- `event.currentTarget` is null after an async handler awaits. Capture the button synchronously or busy-state cleanup silently does nothing and the control stays disabled forever — test lock/unlock twice, not once.
- Locking must clear decrypted index data, search text, and viewer state, and in-flight renders need a generation guard so they cannot repaint private content after lock.
- Verify-before-rewrite for PIN change; validate-and-decode-before-mutate for backup restore. Hostile backups (duplicate IDs, bad PIN material, non-base64 payloads) must be rejected before any store changes.
- Immediately usable means: empty states show one primary action, search/filter clutter appears only when there is something to search, every control label says what happens (Copy, not Move), icon-only essential controls get text labels, and Back buttons name their destination.

## Animation and rendering performance

- Audit motion by counting simultaneous animations, not by looking at one element: 120 grid cells plus every panel animating at once is a jank spike even when each animation is transform-only. Cap entrance motion to the first screenful, stagger briefly, and let one view transition carry tab switches.
- `background-attachment: fixed` and `backdrop-filter` over a scrolling grid repaint the viewport on every scroll frame, especially on phones. If the bar background is near-opaque, the blur buys nothing.
- A list render must never re-read the store it just rendered. Cache records (Library) and decrypted index/thumbnails (Vault) with explicit invalidation on every write and total clearing on lock; selection and other per-item state toggles update in place.
- Build lists into a document fragment and swap once; share `Intl.DateTimeFormat` instances; do not rebuild `<select>` options or set body data attributes when nothing changed.
- Render previews at display resolution (CSS size x DPR, capped), transform a downscaled source for slider-rate work, draw thumbnails into canvases instead of encoding data URLs, and never resize a canvas backing store when dimensions are unchanged.
- Reduced motion means off: `animation: none`, `transition: none`, and no hover/active transform states — a 0.01 ms duration still flashes transforms. Hover lifts belong inside `@media (hover: hover)`.
- Measure before and after with the same seeded workload (scroll frame deltas, slider drag, search, tab switch, long tasks) in a real browser engine; report the environment, since shared-CPU numbers are comparative, not device truth.

## Crash-safe replacement, metadata leakage, and grid geometry

- Replacing every record in a store is never atomic at scale. Journal it: stage the replacement set with the live data untouched, flip one journal record to "ready", then commit idempotently (copy deletes its staging entry in the same transaction; credential swap and journal clear share one transaction). Recovery must need no secret, run before unlock, and be tested by simulating both crash points.
- Verify-before-rewrite is necessary but not sufficient for PIN change: interruption during the rewrite itself is the data-loss case. The same applies to backup restore.
- Encrypted payloads still leak through plaintext companions: `added`, `type`, and `size` beside ciphertext, and index entries repeating them. Put every descriptive field inside the encrypted metadata, strip payloads to `{iv, ciphertext}`, migrate legacy records on unlock, and assert absence in tests.
- Locking must clear every decrypted surface, including an editor opened from the vault. Track the source of the open photo and dirty state; warn before auto-lock discards unsaved work, ask on manual lock, clear unconditionally on background lock.
- `prompt()` shows PINs in plain text and cannot be styled or trapped. Secure entry means password fields in a real dialog with Back/Close and inline errors.
- Grid cells need an owner for their aspect ratio. Width/height attributes plus `content-visibility` intrinsic sizing stretched cells into tall strips; the cell now owns `aspect-ratio: 1` and the image fills it. Assert cell geometry in a browser, not just DOM counts.
- Redaction must destroy detail without optional APIs: pixelate from a region snapshot first, blur second. Drawing a canvas onto itself is not a reliable blur. Measure gradient-energy collapse, not color counts.
- Large-font support means rem typography and rem breakpoints: pixel breakpoints cannot see a 200% font setting. Test 320 px with a doubled root font size for overflow, tab reachability, modal fit, and guide/toast overlap.
- A list cache that holds every original blob is a memory bug with good search speed. Split index/thumbnail/original stores for the Library too, page thumbnails, and reuse object URLs by id with an LRU cap.

## Contributor credit policy

- Verified bug reporters may opt in to public credit by chosen display name and GitHub profile.
- Never publish contributor credit without both verification and explicit consent; anonymous and pseudonymous reporting must remain available.
- Keep private data, secrets, and sensitive security details out of public reports and contributor entries.
- Credit is recognition only and does not change A.R.J ownership, copyright, licensing, payment, or decision authority.

## Cross-tab state is part of the security boundary

- Tabs share one origin database: locking, PIN changes, deletes, and settings in one tab must reach every other tab, or decrypted material and stale writes survive where the user cannot see them. Broadcast lock/replacement/change events, clear decrypted surfaces on receipt, and make writes conditional on the record still existing so a stale tab cannot resurrect a delete.
- Serialize credential administration across tabs (Web Locks) and keep mutations out of whole-vault replacement; add an epoch check so a mutation queued during replacement fails instead of writing under the old key or being deleted by the commit. Re-check existence inside the lock before creating credentials.
- A failed storage read is not empty data: never show setup/empty states or claim a save when storage is blocked or full, and report partial imports with real counts. Wrap `localStorage` so blocked storage cannot break startup or auto-lock.
- Corrupt-record isolation means placeholders and clear stops, not silent skips: a skipped record in a replacement commit is a deleted record.
- Service workers share an origin too: clean up only your own cache prefix, cache only your own assets, require core assets, tolerate optional binaries, and never let cache-write failure break a network response.

## Back law (2026-12-17)

- Root-exit prompt was missing: Android Back / desktop close exited silently. The shipped Android shell is the manual WebView shell in `native-build/build-android-shells.py`, not Capacitor, so Capacitor `backButton` listeners never fire in the APK; the shell now delegates Back to `window.__arjBack()` and the web layer asks Stay/Exit at root, with stronger wording for unsaved data or running operations. Desktop close asks through `window.__arjRequestExit()`.
- Lesson: verify which native shell actually ships before trusting framework back handlers; test root Back, dirty-form Back, and window close on a real device/desktop before release.

## Permanent-test audit 2026-12-17 (group A, Android early)

- Evidence grading is mandatory: mock/unit = E1, real Chromium/dex/APK
  tools = E2, packaged artifact = E3, real phone/hardware = E4. This audit
  reached E2 (real Chromium overflow/CSP/focus/Back checks, real
  aapt2/dexdump on the staged APK); real-phone install/launch/Back/icon
  framing is still E4-untested and must be stated upfront.
- Added `tests/permanent-tests.test.mjs` (10 tests): strict CSP with no
  `unsafe-inline`, no inline style attributes or injected `<style>`
  (dynamic widths via CSSOM only — the GameBoostForge 100%-bar trap),
  root Back Stay/Exit + Escape + single-dialog guard + focus restore,
  maskable icon opaque full-bleed verified from real PNG pixels,
  overflow guards, timer cleanup (no `unref`), service-worker precache
  completeness, corrupt-data/busy guards, hostile core inputs.
- Android shell: added adaptive-icon layers (foreground artwork fitted
  inside the 66/108 safe circle), round icons for every density, and
  `android:roundIcon`; removed the unused INTERNET permission (the app
  makes no network requests; external links open in the browser).
  Dex completeness re-verified: 7 classes including anonymous `$1`-`$4`
  and `ArjBridge` (the HabitForge crash lesson).
- Fixed: vault auto-lock `setInterval` was never cleared (zombie timer on pagehide/bfcache). It now clears on `pagehide` and restarts on `pageshow`, so auto-lock survives bfcache restore. Maskable icon was transparent; rebuilt opaque full-bleed inside the safe circle. SW cache bumped.
