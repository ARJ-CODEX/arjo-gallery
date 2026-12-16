# ARJO Gallery User Guide

ARJO Gallery is an offline photo studio and private vault by A.R.J.

## Studio
Open a photo, apply edits and presets, preview the result, and export a clean re-encoded copy. Exports never download the original file as the clean copy.

## Metadata and export
ARJO Gallery inspects supported JPEG EXIF metadata and warns about export size. Large exports are capped for reliability. Filenames are sanitized and extensions match the exported format.

## Private vault
- Set a PIN and add private photos to the vault.
- Vault photos, thumbnails, and names are encrypted at rest with AES-GCM using a PBKDF2-derived key.
- Failed PIN attempts are throttled.
- The vault locks on backgrounding or inactivity and clears decrypted views.
- A short numeric PIN has limited entropy; use the longest practical PIN and protect your device.

## Navigation
Use Studio, Vault, Privacy, menu, Back, and Close controls. ARJO Gallery asks before discarding unsaved settings.

## Data safety
Keep secure backups of important originals. Clearing app/browser data can remove local vault records. Test exports before deleting originals.

## Troubleshooting
- If export fails, try a smaller size or another format.
- If the vault locks, unlock it again with your PIN.
- If Android saving behaves differently, use the available download/share path and verify the saved file.

## License
Proprietary A.R.J License. All rights reserved. See `LICENSE`.

A.R.J
