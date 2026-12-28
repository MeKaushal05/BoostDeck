# Security Policy

## Reporting a vulnerability

Please **do not** report security vulnerabilities in public GitHub issues or discussions.

Report them privately through GitHub Security Advisories:

- Open a private advisory at `https://github.com/MeKaushal05/BoostDeck/security/advisories/new` _(if private vulnerability reporting is not yet enabled on the repository, check the repository's Security tab)_

Include:

- A clear description of the issue and potential impact
- Steps to reproduce (and your Windows version, app version, or commit hash)
- Any proof-of-concept or relevant logs (remove personal paths or sensitive details first)

## Supported versions

BoostDeck is currently preparing its first pre-release (`0.1.0`; no installer published yet). Security fixes target the latest commit on `main`.

## What BoostDeck never touches

By design:

- **Personal folders:** Documents, Desktop, Pictures, Videos, Music, Downloads, OneDrive, and other cloud-sync folders
- **Browser data:** profiles, history, cookies, saved passwords, and caches
- **Communication apps:** messaging, email, and social clients and their local data
- **Games and anti-cheat:** never injects into, hooks, attaches to, or reads memory of any game or anti-cheat process
- **Windows protections:** never disables Windows Defender or Windows Update, never performs registry "cleaning", never installs unsigned drivers or bundled software

The only narrow exception to folder blocking is **Vault**, which copies—never deletes—save/config folders explicitly picked by the user, writes backups strictly inside a `BoostDeck Backups` subfolder, never trusts a manifest's source path on restore, and keeps `.ssh`, `.gnupg`, `.1password`, Windows credentials, password managers, `*.kdbx`, browser profiles, messaging apps, and other users' profiles permanently blocked.

## Security architecture

- Electron renderer runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and strict Content-Security-Policy headers.
- `BoostDeck.exe` uses an `asInvoker` PE manifest so Chromium's sandbox broker can spawn restricted renderer processes even when running elevated. On interactive startup, BoostDeck asks for Administrator permission once via UAC (`ShellExecute` `"runas"`); if declined, it continues in limited Standard-user mode.
- Privileged actions live in the main process behind a typed `contextBridge` API with trusted-sender validation.
- External commands run via `child_process.execFile` with argument arrays (never shell string interpolation) and a strict executable/argument allowlist.
- Privileged rollback state (`journal.json`, `boost-session.json`) stays locally under `%PROGRAMDATA%/BoostDeck/` (admin-only write ACL when elevated); preferences stay in `%APPDATA%/BoostDeck/`. No accounts, analytics, or telemetry.
- CI runs a packaged startup self-test (`npm run verify:packaged`) confirming Electron fuses, the `asInvoker` manifest, sandboxed preload loading, and IPC with the Chromium sandbox enabled.

See [`docs/PRIVACY-AND-TRUST.md`](docs/PRIVACY-AND-TRUST.md) for full details.
