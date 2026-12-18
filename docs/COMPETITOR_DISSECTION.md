# Competitor dissection — private gallery / vault apps

Clean-room notes by A.R.J (2026-12-18). Feature *ideas* observed in the
category were re-implemented from scratch; no competitor code, text, icons,
or design assets were copied. Disguise icons and names are A.R.J's own apps.

## What competitors charge for

| Paid feature in vault/gallery competitors | ARJO Gallery |
| --- | --- |
| Disguise launcher icon (calculator/notes look) | **Free** — Settings → Launcher disguise; icon **and** name switch to another A.R.J app (CalcForge Lite, NoteForge, TaskForge, ARJO Music, HealthForge) |
| Break-in / intruder alerts | **Free** — failed PIN attempts are timestamped on-device, shown after unlock and in Settings → Break-in report (no photo is taken; no PIN is stored) |
| Unlimited vault size / albums | **Free** — no count limits in Library or Vault |
| Encrypted backup & restore | **Free** — explicit encrypted backup/restore already included |
| Metadata-clean sharing | **Free** — re-encoded clean exports in Studio, Privacy, and Vault |
| Ad-free, no watermark | **Free** — no ads, analytics, account, or watermark |

## Honest limits

- The disguise changes the launcher entry only. Android Settings → Apps
  still lists the real package, and a determined person with the unlocked
  phone can find it. It is privacy from casual glances, not invisibility.
- Break-in report records times only. It deliberately takes no intruder
  photo (camera permission and covert capture are a privacy risk of their
  own) and never stores the typed PIN.
- Some launchers cache icons/labels and refresh after a few seconds or a
  restart; the enabled alias is the source of truth.
- Decoy/fake-vault PINs were evaluated and **not** shipped in 1.0.5:
  bolting a second key namespace onto the journaled vault without a full
  adversarial test pass would risk the real vault. It stays a candidate
  only with dedicated tests.
