# Changelog

All notable user-facing changes to BoostDeck will be documented here.

## Unreleased

### Added

- Windows NSIS packaging (`electron-builder.yml`, `build/installer.nsh`) requesting Administrator rights, with an interactive uninstaller that skips prompts during updates/silent runs, keeps user data in silent mode, offers **Restore everything** first, defaults to keeping `%APPDATA%/BoostDeck`, and never deletes external Vault `BoostDeck Backups` folders
- GitHub Actions release workflow (`.github/workflows/release.yml`) validating version tag matches `package.json`, running `npm audit`, generating `SHA256SUMS.txt`, attaching build provenance (`actions/attest-build-provenance@v4`), and publishing release notes with checksums and unsigned-SmartScreen instructions
- Standalone GitHub Pages landing page (`docs/index.html`) and updated `README.md` / `SECURITY.md` with honest limitations, SmartScreen guidance, and SHA-256 verification steps
- Vault save/config backup tool using copy-only plain folders plus per-file SHA-256 `manifest.json` (no ZIP), strictly scoped inside a `BoostDeck Backups` subfolder, hard-blocking credentials/keys/browsers/messaging apps, requiring a user-picked restore target (never trusting the manifest's source path), showing an overwrite preview, and creating a pre-restore safety copy by default
- Game Storage screen measuring disk usage strictly inside detected install folders (plus Steam last-played dates where available) and delegating uninstalls to Steam (`steam://uninstall/<appid>`) or Windows Installed apps
- Expanded Settings screen with **Create restore point now** (reporting real Windows outcomes), persisted minimize-to-tray, auto-boost, Smart suggestions, and opt-in Discover toggles, full change journal viewer with **Restore everything**, and expanded **What BoostDeck never touches** summary
- **Clockwork Bench** (Arcade): original local-only idle rig builder with original SVG art, parts rack, daily goal, and achievements saved in `%APPDATA%/BoostDeck/arcade.json`
- Opt-in Discover tab (off by default) showing the exact static HTTPS feed URL before any request, enforcing 128 KB max size, 8 s timeout, strict JSON schema, plain-text rendering, and HTTPS-only external links; ships with an empty valid feed (`docs/discover-feed.json`)
- Four additional reversible Windows tweaks (7 total): **Hardware-accelerated GPU scheduling** (with reboot and Administrator notice), **Turn off background game recording (GameDVR)**, **Disable controller Game Bar shortcut**, and **High / Ultimate Performance power plan** (fixed Microsoft GUIDs only), plus confirmation dialogs for medium- or high-risk tweaks and a Game Fixer link for per-game fullscreen optimizations
- Diagnose screen with **PC Health** (drive free space with game-drive badges, RAM/CPU load sparklines respecting `prefers-reduced-motion`, GPU driver version/age, power plan, Game Mode, startup count, and graceful `"Not available on this PC"` sensor handling), **Network & Servers** (editable ping hosts with latency/jitter/packet loss and HTTPS-only official status links), **Active Connections** (local numeric TCP sockets for one selected running process), and **Network Fixers** (Flush DNS and Winsock reset with explicit confirmation warning about VPN/proxy adapters, irreversibility, and restart)
- Game Library with read-only detectors for Steam, Epic Games, Xbox / Microsoft Store (strictly XboxGames folders or game-marked manifests), EA App, Ubisoft Connect, Roblox, and GOG Galaxy, honest zero-game launcher reporting, manual `.exe` additions, per-game profiles, pin/reorder, hide/unhide, Steam file verification, and standard-user priority launches (launcher URIs or Explorer route, never elevated, never Realtime)
- High Priority Mode with journaled HKLM IFEO `PerfOptions\CpuPriorityClass` (`Normal = 2`, `High = 3`, `Above normal = 6`), anti-cheat warnings, locked-list and `Debugger` refusal, surgical empty-key cleanup on remove, and opt-in Smart Balance background throttling
- Game Fixer with validated JSON recipes (`resources/fixes/*.json`) limited strictly to journaled HKCU compatibility flags (`DISABLEDXMAXIMIZEDWINDOWEDMODE`, `HIGHDPIAWARE`), HKCU GPU preferences, Clean's guarded cache deleter (with preview and confirmation), and official `ms-settings:` links, plus step-by-step fix logs and revert buttons
- Cache Clean screen with preview-first scanning (`resources/cleaners.json`), default-unchecked checkboxes, running-app and active-game guards, explicit leaf-cache allowlisting (never touches logins, cookies, sessions, or `Local Storage`), 7-day triple-timestamp age rule (`mtime`, `ctime`, `birthtime`) for Windows temp and crash dumps, permanent-delete confirmation dialog, local-only last-run clean log (`%APPDATA%/BoostDeck/clean-log.json`), and strict `privacyGuard` + symlink/junction enforcement
- Live Boost screen with press-and-hold session ring, animated metrics, Before/After memory breakdown bar, live CPU/RAM sparklines, and persisted session recovery if closed mid-boost
- Boost checklist covering detected Windows power plans (`powercfg /list`), Game Mode, pausing toast notifications, working-set trim for user-ticked unlocked apps, and saved background rules with automatic reopen on restore
- Optional auto-boost game detector (process-list polling only) and optional Smart suggestions (notification only, never acts silently)
- System tray icon with quick Boost, Restore, Show, and Quit controls
- Live Background Manager replacing sample data: searchable, sortable Running now table with grouped apps, descriptions from `resources/known-apps.json`, category filters, per-app rules saved to `rules.json`, bulk select, Undo toasts, `"What will happen"` preview, Startup apps tab (`StartupApproved` and logon tasks), and read-only Windows services tab
- Hard lock protection for system, security, driver, anti-cheat, active game, and launcher processes enforced both in the UI and in main-process IPC handlers
- Third reversible tweak: **Pause toast notifications**
- Safety core: safe command runner (`execFile` with executable allowlist and dry-run mode), typed registry and power plan wrappers, atomic change journal (`%APPDATA%/BoostDeck/journal.json`) with corruption recovery, Windows restore point helper, and elevated account-mismatch protection
- Code-level privacy guard blocking personal folders, cloud-sync roots, browser data, messaging apps, credentials, password managers, alternate data streams, 8.3 short paths, and junctions/symlinks
- Two reversible Windows tweaks: **Windows Game Mode** and **Enhance pointer precision off** (with live `SystemParametersInfo` refresh, conflict warning on external edits, and startup recovery banner)
- Desktop app shell with frameless window, custom title bar, and sidebar navigation
- Dark and light themes with high-contrast text, chips, and dropdowns (`>= 4.5:1` WCAG AA)
- `Ctrl+K` command palette to jump between screens and switch themes
- Settings screen showing live app version, runtime details, and Administrator / Standard user privilege detection
- Documentation for privacy and trust boundaries, safety notes, roadmap, contributing, and security reporting
