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

