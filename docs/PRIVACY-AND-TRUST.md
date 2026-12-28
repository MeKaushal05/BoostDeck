# Privacy and trust

Game boosters have a mixed reputation, and fake "game booster" programs have been used to spread malware. BoostDeck earns trust by being open, narrow and reversible.

## What BoostDeck never touches

- Personal folders: Documents, Desktop, Pictures, Videos, Music, Downloads, OneDrive and other cloud-sync folders.
- Browser profiles, history, cookies, passwords, caches.
- Messaging, email and social apps and their data.
- Game processes' memory or anti-cheat components.
- The Windows registry beyond BoostDeck's documented gaming and priority keys. No registry "cleaning".

Enforced in code by `privacyGuard.ts`: a denylist checked before every file read, copy, move or delete. A unit test fails the build if any `cleaners.json` path or fix recipe resolves into the denylist.

Only exception: the Vault copies save/config folders for a game the user explicitly selected. It never deletes from the source.

## What data the app keeps

Privileged rollback state (`journal.json`, `boost-session.json`) is stored under `%PROGRAMDATA%/BoostDeck/` (admin-only write ACL when elevated); user preferences stay in `%APPDATA%/BoostDeck/`. No account, no sign-in, no analytics, no ads.

Network use is opt-in and limited to: user-initiated ping and server status links, and the opt-in Discover feed (off by default). Process names, game names and playtime are never sent anywhere.

## Control and transparency

- Nothing is closed, slowed or disabled unless the user chose it. Defaults leave everything alone.
- `BoostDeck.exe` ships with an `asInvoker` manifest so Chromium's renderer sandbox stays enabled. It asks for Administrator permission once via UAC when it starts; if you decline, it continues in limited Standard-user mode.
- Locked items (system, security, drivers, anti-cheat, the running game) cannot be selected.
- Every reversible change is journaled (except explicitly labeled confirmation-gated actions such as Winsock reset); "Restore everything" undoes it. The uninstaller offers to restore first.
- Every action has a preview that says exactly what will happen.

## How releases earn trust

- 100% open source (MIT), readable code, no obfuscation.
- Built by GitHub Actions from tagged commits on `main`; release page lists SHA-256 checksums and build provenance attestation for each installer.
- Dependencies locked via `package-lock.json`; `npm audit` (production `high+`) and CodeQL run in CI.
- Installer is unsigned at first; the README explains the SmartScreen warning and how to verify the checksum. Signing and automated release SBOM/VirusTotal notes can be added later.
- `SECURITY.md` explains how to report problems.
- No bundled extras, no toolbars, no "recommended" software at install.

## Honest about results

Independent tests of game boosters have shown little or no change in benchmark scores, and some tools can make things worse. BoostDeck shows measurable before/after numbers (free RAM, background apps) and states that FPS gains are often small. Its value is control, cleanup, convenience and fixing problems, not magic.
