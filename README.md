# BoostDeck

[![CI](https://github.com/MeKaushal05/BoostDeck/actions/workflows/ci.yml/badge.svg)](https://github.com/MeKaushal05/BoostDeck/actions/workflows/ci.yml)

A free, open-source, gaming-focused Windows 10/11 utility that lets you see what runs in the background and choose what stays on, what slows down while you play, and what stays off.

## Screenshots

![Boost screen in dark theme](docs/images/boost-dark.png)

![Background Manager in dark theme](docs/images/background-dark.png)

![Boost screen in light theme](docs/images/boost-light.png)

_Boost screenshots show live system data. The Background Manager screenshot shows representative sample rows._

## Features

| Feature                      | What it does for you                                                                                                                                                                                 | Status                                 |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Desktop app & navigation     | Frameless window, dark and light themes, `Ctrl+K` command palette, system tray controls, runtime info, and Administrator / Standard user indicator                                                   | Available                              |
| Boost                        | Toggle power plan, Windows Game Mode, notification pause, ticked memory trim, and background rules with before/after RAM and app counts, auto-boost polling, Smart suggestions, and Restore          | Available                              |
| Background Manager           | Lists running apps, startup items (`StartupApproved`), and view-only Windows services so you control per-app rules while system, security, driver, anti-cheat, and active game processes stay locked | Available                              |
| Safety core & privacy guard  | Change journal for undo, registry and power wrappers, safe command runner, and a code-level path denylist                                                                                            | Available                              |
| Clean                        | Scans Windows, GPU shader (NVIDIA, AMD, Intel), and launcher caches with a full preview before anything is deleted                                                                                   | Planned                                |
| Game Library & High Priority | Detects games across Steam, Epic, Xbox app, EA App, Ubisoft Connect, Roblox, GOG Galaxy, and manual `.exe` entries, with per-game profiles and persistent `PerfOptions` priority                     | Planned                                |
| Game Fixer                   | Readable JSON troubleshooting recipes for shader caches, backed-up config resets, file verification, and runtime or firewall checks                                                                  | Planned                                |
| Tweaks                       | Reversible Windows gaming settings with risk labels and confirmation dialogs for medium- or high-risk changes                                                                                        | Available (Game Mode, Pointer, Toasts) |
| Diagnose                     | PC health check, live sensor sparklines, ping/jitter/loss checks, DNS flush, Winsock reset (with confirmation), and local-only active game connections                                               | Planned                                |
| Vault                        | Timestamped zip backups and overwrite-preview restores for game save and config folders you explicitly select                                                                                        | Planned                                |
| Game Storage                 | Disk usage inside installed game folders and uninstall handoff to each launcher                                                                                                                      | Planned                                |
| Arcade                       | Original local-only idle mini game                                                                                                                                                                   | Planned                                |
| Discover                     | Optional, off-by-default feed of new and upcoming games                                                                                                                                              | Planned                                |

_Key Windows terms used above:_

- **StartupApproved:** The built-in Windows per-user setting Task Manager uses to turn startup apps off and back on reversibly, so changes appear in Task Manager too.
- **IFEO PerfOptions:** A Windows registry setting (`Image File Execution Options\...\PerfOptions`) that tells Windows what CPU priority to give a game when it starts; BoostDeck writes only `CpuPriorityClass` and never any debugger entry.

## Download

First release coming soon. When published, installers and SHA-256 checksums will appear on the [GitHub Releases page](https://github.com/MeKaushal05/BoostDeck/releases).

## System requirements

- **OS:** Windows 10 or Windows 11 (64-bit)
- **Privileges:** Administrator rights are required for Windows power plans, `HKLM` settings, and per-game priority keys (`PerfOptions`). If opened as a standard user, BoostDeck detects and displays `Standard user` instead of failing silently.
- **No account, no subscription, no ads, no bundled extras.**

## How to install and uninstall

- **Install:** Download the Windows installer from the [Releases page](https://github.com/MeKaushal05/BoostDeck/releases) once available, verify its SHA-256 checksum against the release notes, and run the installer.
- **Uninstall:** Remove BoostDeck through **Windows Settings → Apps → Installed apps**. The uninstaller will offer to restore journaled changes first.

## Safety and privacy summary

- **Personal files are off-limits:** BoostDeck never reads, lists, uploads, or deletes Documents, Desktop, Pictures, Videos, Music, Downloads, OneDrive or other cloud-sync folders, browser profiles/caches/passwords, messaging apps, or email. The only exception is **Vault**, which copies (never deletes) save or config folders you explicitly pick for a game.
- **No game or anti-cheat interference:** Never injects into, hooks, attaches to, or reads memory of any game or anti-cheat process.
- **No telemetry:** Settings, rules, profiles, and the change journal stay locally in `%APPDATA%/BoostDeck/`. Network features (update check, ping tests, optional Discover) are opt-in.
- **No destructive scope creep:** Never runs registry "cleaning", driver updaters, Windows Defender/Update disablers, debloat scripts, or overclocking.

Read [`docs/PRIVACY-AND-TRUST.md`](docs/PRIVACY-AND-TRUST.md) and [`docs/TESTING-AND-RISKS.md`](docs/TESTING-AND-RISKS.md) for full details.

## FAQ

**Why did Windows SmartScreen warn me when opening the installer?**
Early releases will be unsigned, and apps that modify Windows settings commonly trigger SmartScreen warnings. Before running an unsigned release, download it only from the official [GitHub Releases page](https://github.com/MeKaushal05/BoostDeck/releases) and verify its SHA-256 hash matches the release notes (`Get-FileHash <installer.exe> -Algorithm SHA256`).

**How do I undo changes BoostDeck makes?**
Every reversible tweak writes its previous value to `%APPDATA%/BoostDeck/journal.json` before changing anything. Use **Restore everything** inside BoostDeck to revert the journal. Explicitly labeled actions that cannot be undone automatically (such as Winsock reset) require a confirmation dialog first. Creating a Windows restore point before editing system settings is still recommended.

**Will BoostDeck give me a large FPS boost?**
Often no. Gains depend on how much RAM pressure and background CPU load your PC has. BoostDeck reports only what it can measure (free RAM, background app count, applied settings) and does not promise FPS increases.

## Contributing, roadmap & security

- [`CONTRIBUTING.md`](CONTRIBUTING.md) — local setup, checks, and how to submit a pull request
- [`SECURITY.md`](SECURITY.md) — private vulnerability reporting and data boundaries
- [`docs/ROADMAP.md`](docs/ROADMAP.md) — planned features (`Next` and `Later`)
- [`docs/HOW-IT-WORKS.md`](docs/HOW-IT-WORKS.md) — architecture overview
- [`CHANGELOG.md`](CHANGELOG.md) — user-facing changes

## License

MIT. See [`LICENSE`](LICENSE).

---

_All product and company names mentioned (such as Steam, Epic Games, Xbox) are trademarks of their respective owners and are used only to describe compatibility. BoostDeck is not affiliated with or endorsed by them._
