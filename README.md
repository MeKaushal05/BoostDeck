# BoostDeck

A free, open-source, gaming-focused utility for Windows 10 and 11.

> **Status:** In active development (Phase 1 of 8: safety core). No installer has been released yet.

## Overview

BoostDeck is a free, open-source, gaming-focused Windows 10/11 utility that lets players see what runs in the background and decide what stays on, what is slowed while they play, and what stays off.

Every feature is free under the MIT license—no paid tier, no subscription, no account, no ads, no telemetry, and no bundled software. Scope is limited to gaming performance and maintenance; BoostDeck never accesses personal documents, browser profiles, messaging data, or game memory.

## Features

Only features wired to real code today are marked **Available**. Boost and Background Manager currently render static sample data for UI review until their backend phases land.

| Feature                      | What it does                                                                                                                                                                       | Status    |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| Desktop shell & navigation   | Frameless window, custom title bar, dark and light themes, `Ctrl+K` command palette, typed IPC (`app.getVersion()`), and real Administrator / Standard user detection              | Available |
| Safety core & privacy guard  | Command runner (`execFile` only), path denylist, registry/power wrappers, change journal, restore point helper                                                                     | Planned   |
| Boost                        | One-button boost session (power plan, Game Mode, notifications, ticked memory trim, saved background rules) with before/after numbers, Restore, tray icon, and optional auto-boost | Planned   |
| Background Manager           | Running process table with per-app rules, locked system/security/driver/anti-cheat rows, Startup apps via `StartupApproved`, and view-only Windows services                        | Planned   |
| Clean                        | Allowlisted Windows, GPU shader (NVIDIA, AMD, Intel), and launcher cache cleanup with mandatory dry-run preview before deletion                                                    | Planned   |
| Game Library & High Priority | Detects games from Steam, Epic, Xbox app, EA App, Ubisoft Connect, Roblox, GOG Galaxy, and manual `.exe` entries; per-game profiles and IFEO `PerfOptions` priority                | Planned   |
| Game Fixer                   | Declarative JSON repair recipes (shader cache clear, backed-up config reset, file verification, runtime and firewall checks)                                                       | Planned   |
| Tweaks                       | Journaled, reversible Windows gaming tweaks with risk chips and confirmation dialogs for medium/high-risk changes                                                                  | Planned   |
| Diagnose                     | Gaming-focused PC health check, live sensor sparklines, ping/jitter/loss tests, DNS flush, Winsock reset (with confirm + reboot notice), and local-only active game connections    | Planned   |
| Vault                        | Timestamped zip backups and overwrite-preview restores for game save/config folders explicitly picked by the user                                                                  | Planned   |
| Game Storage                 | Disk size of installed game folders, last-played date where known, and uninstall handoff via launcher                                                                              | Planned   |
| Arcade                       | Local-only original idle mini game                                                                                                                                                 | Planned   |
| Discover                     | Optional, off-by-default new and upcoming games feed (the only non-diagnostic network feature)                                                                                     | Planned   |

## Principles

- **User control.** Nothing is closed, slowed, or disabled unless you choose it. Defaults leave every app alone. System, security, driver, anti-cheat, and active game/launcher processes are locked.
- **Reversible changes.** Every tweak writes its previous value to a local journal before changing anything, and "Restore everything" reverts the journal. Explicitly labeled actions that cannot be undone automatically (such as Winsock reset) require a confirmation dialog and state that clearly.
- **Privacy.** Personal folders, cloud-sync folders, browser profiles/caches/passwords, messaging apps, and email are blocked by a code-level denylist. All app state stays locally in `%APPDATA%/BoostDeck/`. See [`docs/PRIVACY-AND-TRUST.md`](docs/PRIVACY-AND-TRUST.md).
- **Honest results.** BoostDeck measures free RAM, background app counts, and applied tweaks. Gains vary by system and are often small; the app does not promise FPS increases.

## Screenshots

<!-- Screenshots will be added here once live features are wired up. -->

## Tech stack

- **Desktop:** Electron, `electron-vite`, Vite, Node.js (TypeScript)
- **UI:** React, TypeScript, Tailwind CSS, Zustand, React Router (hash routing), Lucide icons
- **Fonts:** Bundled locally via `@fontsource` (Barlow Semi Condensed, IBM Plex Sans, JetBrains Mono) with zero CDN requests
- **Quality:** Vitest, ESLint, Prettier

## Getting started for developers

Requires **Node.js LTS** and **Git** on Windows 10 or 11. On Windows PowerShell setups where script execution policy blocks `npm.ps1`, use `npm.cmd`.

```powershell
git clone https://github.com/MeKaushal05/BoostDeck.git
cd BoostDeck
npm.cmd install
npm.cmd run dev
```

Useful scripts:

```powershell
npm.cmd run typecheck     # Type-check main, preload, tests, and renderer
npm.cmd run lint          # Run ESLint
npm.cmd run format:check  # Check Prettier formatting
npm.cmd test              # Run Vitest unit tests
npm.cmd run build         # Build production bundles into out/
```

## Project structure

```text
BoostDeck/
  src/
    main/          Electron main process, IPC handlers, window setup, elevation check
    preload/       Typed contextBridge API (contextIsolation: true, sandbox: true)
    renderer/      React UI, design tokens, shared layout, pages, Zustand store
    shared/        Shared IPC channel names and TypeScript DTOs
  resources/       Static assets and future JSON manifests (apps, cleaners, fix recipes)
  tests/           Vitest unit tests (IPC contract, elevation check, WCAG contrast)
  docs/            Architecture, privacy/trust, roadmap, testing checklist
  prompts/         Phase-by-phase build prompts
  SPEC.md          Product specification and hard rules
  CONTRIBUTING.md  Development workflow and contribution rules
  SECURITY.md      Private vulnerability reporting and data boundaries
```

## Roadmap

See [`docs/ROADMAP.md`](docs/ROADMAP.md) for the eight-phase build plan and milestones (`v0.1`, `v0.5`, `v1.0`). Architecture diagrams are in [`docs/HOW-IT-WORKS.md`](docs/HOW-IT-WORKS.md) and the manual verification checklist is in [`docs/TESTING-AND-RISKS.md`](docs/TESTING-AND-RISKS.md).

## Contributing

Contributions are welcome. Read [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`SPEC.md`](SPEC.md) before opening a pull request.

## Security

Please report security issues privately rather than in public issues. See [`SECURITY.md`](SECURITY.md) and [`docs/PRIVACY-AND-TRUST.md`](docs/PRIVACY-AND-TRUST.md).

## License

MIT. See [`LICENSE`](LICENSE).

## Disclaimer

BoostDeck edits Windows settings. Create a Windows restore point (or test in a VM) before using system tweaks. No installer has been released yet; early releases will be unsigned, so Windows SmartScreen may show a warning on first run. Each release will publish SHA-256 checksums on the release page so you can verify the download.

All product and company names mentioned (such as Steam, Epic Games, Xbox) are trademarks of their respective owners and are used only to describe compatibility. BoostDeck is not affiliated with or endorsed by them.
