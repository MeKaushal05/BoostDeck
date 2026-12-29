# BoostDeck

[![CI](https://github.com/MeKaushal05/BoostDeck/actions/workflows/ci.yml/badge.svg)](https://github.com/MeKaushal05/BoostDeck/actions/workflows/ci.yml)

A free, open-source, gaming-focused Windows 10/11 utility that lets you see what runs in the background and choose what stays on, what slows down while you play, and what stays off.

## Screenshots

![Boost screen in dark theme](docs/images/boost-dark.png)

![Background Manager in dark theme](docs/images/background-dark.png)

![Boost screen in light theme](docs/images/boost-light.png)

_Earlier UI preview screenshots using the built-in sample dataset._

## Features

| Feature                      | What it does for you                                                                                                                                                                                     | Status               |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| Desktop app & navigation     | Frameless window, dark and light themes, `Ctrl+K` command palette, system tray controls, runtime info, and Administrator / Standard user indicator                                                       | Available            |
| Boost                        | Toggle power plan, Windows Game Mode, notification pause, ticked memory trim, and background rules with before/after RAM and app counts, auto-boost polling, Smart suggestions, and Restore              | Available            |
| Background Manager           | Lists running apps, startup items (`StartupApproved`), and view-only Windows services so you control per-app rules while system, security, driver, anti-cheat, and active game processes stay locked     | Available            |
| Safety core & privacy guard  | Change journal for undo, registry and power wrappers, safe command runner, and a code-level path denylist                                                                                                | Available            |
| Clean                        | Scans Windows temp (> 7 days), GPU shader (DirectX, NVIDIA, AMD, Intel), and explicit launcher/gaming-app leaf caches with preview, running-app guards, and confirmation before permanent deletion       | Available            |
| Game Library & High Priority | Detects games across Steam, Epic, Xbox app, EA App, Ubisoft Connect, Roblox, GOG Galaxy, and manual `.exe` entries, with per-game profiles, non-elevated launches, and persistent `PerfOptions` priority | Available            |
| Game Fixer                   | Readable JSON troubleshooting recipes limited to HKCU compatibility/GPU hints, guarded cache cleanup, and official Windows settings links                                                                | Available            |
| Tweaks                       | Reversible Windows gaming settings with risk labels and confirmation dialogs for medium- or high-risk changes                                                                                            | Available (7 tweaks) |
| Diagnose                     | PC health check, live sensor sparklines, ping/jitter/loss checks, official server status links, DNS flush, Winsock reset (confirm + restart), and local-only active game connections                     | Available            |
| Vault                        | Plain-folder copy-only backups with per-file SHA-256 manifests inside `BoostDeck Backups`, overwrite-preview restores to a user-picked target, and pre-restore safety copies                             | Available            |
| Game Storage                 | Disk usage measured strictly inside installed game folders with last-played dates where known and uninstall handoff to Steam or Windows Installed apps                                                   | Available            |
| Arcade                       | Original local-only idle mini game (_Clockwork Bench_) saved in `%APPDATA%/BoostDeck/arcade.json`                                                                                                        | Available            |
| Discover                     | Optional, off-by-default static HTTPS JSON feed (`docs/discover-feed.json`, currently empty) shown before any request                                                                                    | Available            |

_Key Windows terms used above:_

- **StartupApproved:** The built-in Windows per-user setting Task Manager uses to turn startup apps off and back on reversibly, so changes appear in Task Manager too.
- **IFEO PerfOptions:** A Windows registry setting (`Image File Execution Options\...\PerfOptions`) that tells Windows what CPU priority to give a game when it starts; BoostDeck writes only `CpuPriorityClass` and never any debugger entry.

## Download

Download the latest pre-release on the [BoostDeck v0.1.0 release page](https://github.com/MeKaushal05/BoostDeck/releases/tag/v0.1.0):

- Installer: [`BoostDeck-Setup-0.1.0.exe`](https://github.com/MeKaushal05/BoostDeck/releases/download/v0.1.0/BoostDeck-Setup-0.1.0.exe) (Windows 10/11 64-bit, unsigned pre-release)
- Checksum file: [`SHA256SUMS.txt`](https://github.com/MeKaushal05/BoostDeck/releases/download/v0.1.0/SHA256SUMS.txt)
- SHA-256: `02c9ab0958f73c57ea3219237b5501e693b281d92814ba8f86d604c0f3591893`

## System requirements

- **OS:** Windows 10 or Windows 11 (64-bit)
- **Privileges:** BoostDeck uses an `asInvoker` manifest (so Chromium's renderer sandbox stays enabled) and asks for Administrator permission once via UAC when it starts. Administrator rights are required for Windows power plans, `HKLM` settings, per-game priority keys (`PerfOptions`), `ipconfig /flushdns`, Winsock reset, and restore points. If you decline UAC, BoostDeck continues in limited **Standard user** mode and displays `Standard user` instead of failing silently.
- **No account, no subscription, no ads, no bundled extras.**

## How to install and uninstall

- **Install:** Download [`BoostDeck-Setup-0.1.0.exe`](https://github.com/MeKaushal05/BoostDeck/releases/download/v0.1.0/BoostDeck-Setup-0.1.0.exe) from the [v0.1.0 release page](https://github.com/MeKaushal05/BoostDeck/releases/tag/v0.1.0). Before running it, verify its SHA-256 hash matches `SHA256SUMS.txt`:
  ```powershell
  Get-FileHash .\BoostDeck-Setup-0.1.0.exe -Algorithm SHA256
  ```
  Expected hash for `v0.1.0`: `02c9ab0958f73c57ea3219237b5501e693b281d92814ba8f86d604c0f3591893`.
  See **Windows protection prompts** below before running an unsigned installer.
- **Uninstall:** Remove BoostDeck through **Windows Settings → Apps → Installed apps**. The interactive uninstaller offers **Restore everything** first, then asks (default **No**) whether to remove your roaming `%APPDATA%\BoostDeck` settings and saved data. `%PROGRAMDATA%\BoostDeck` (change journal and session state) is removed only if **Restore everything** just succeeded with no pending entries; otherwise it is kept and BoostDeck tells you why. Silent and update runs skip prompts and keep all data, and external Vault `BoostDeck Backups` folders are never deleted.

## Windows protection prompts

The `v0.1.0` installer is **not code-signed yet**. Free open-source code signing (via SignPath Foundation) is being applied for. No release date for signed builds is promised.

- **Microsoft Defender SmartScreen:** Windows may warn when opening an unsigned or newly released installer. Only after downloading from the official GitHub Releases page and confirming the SHA-256 hash matches `SHA256SUMS.txt` (and optionally running `gh attestation verify .\BoostDeck-Setup-0.1.0.exe --repo MeKaushal05/BoostDeck`), click **More info → Run anyway**.
- **Smart App Control (Windows 11):** When Smart App Control is **On**, Windows blocks unsigned installers and unsigned files inside them, with **no bypass** (the file Properties **Unblock** checkbox does not bypass Smart App Control). **We do not recommend turning Smart App Control off to install BoostDeck.**

See [`CODE-SIGNING-POLICY.md`](CODE-SIGNING-POLICY.md) for the signing scope, team roles, and privacy statement.

## Safety and privacy summary

- **Personal files are off-limits:** BoostDeck never reads, lists, uploads, or deletes Documents, Desktop, Pictures, Videos, Music, Downloads, OneDrive or other cloud-sync folders, browser profiles/caches/passwords, messaging apps, or email. The only narrow exception is **Vault**, which copies (never deletes) save or config folders you explicitly pick, writes backups solely inside a `BoostDeck Backups` subfolder, and still permanently blocks `.ssh`, credentials, password managers, browser profiles, and other users' profiles.
- **No game or anti-cheat interference:** Never injects into, hooks, attaches to, or reads memory of any game or anti-cheat process.
- **No telemetry:** Privileged rollback state (`journal.json`, `boost-session.json`) stays locally under `%PROGRAMDATA%/BoostDeck/` (admin-only write ACL when elevated), and user preferences stay under `%APPDATA%/BoostDeck/`. Network features (ping tests, optional Discover static feed) are strictly opt-in.
- **No destructive scope creep:** Never runs registry "cleaning", driver updaters, Windows Defender/Update disablers, debloat scripts, or overclocking.

### Honest limitations

- FPS gains are often modest or zero; BoostDeck helps most with background clutter, convenience, cleanup, and quick diagnostics.
- CPU temperature sensors may show `"Not available on this PC"` on laptops/boards without accessible WMI/vendor telemetry.
- Registry-level IFEO `PerfOptions` priorities can trigger anti-cheat warnings on some games — prefer non-elevated **Launch with priority** for anti-cheat titles.
- **Winsock reset** (`netsh winsock reset`) cannot be undone by BoostDeck, can break VPN/proxy adapters, and requires a Windows restart.
- `ipconfig /flushdns`, `HKLM` tweaks, IFEO priority writes, and restore points require Administrator rights.

Read [`docs/PRIVACY-AND-TRUST.md`](docs/PRIVACY-AND-TRUST.md) and [`docs/TESTING-AND-RISKS.md`](docs/TESTING-AND-RISKS.md) for full details.

## FAQ

**Why did Windows SmartScreen warn me when opening the installer?**
The `v0.1.0` installer is not code-signed yet, and apps that modify Windows settings commonly trigger SmartScreen warnings. See **Windows protection prompts** above: verify `SHA256SUMS.txt` first (and optionally `gh attestation verify`), and note that when Smart App Control is **On** it blocks unsigned installers with no bypass. We do not recommend turning Smart App Control off to install BoostDeck.

**How do I undo changes BoostDeck makes?**
Every reversible tweak writes its previous value to `%PROGRAMDATA%/BoostDeck/journal.json` (admin-only write ACL when elevated; older `%APPDATA%/BoostDeck/journal.json` files are migrated automatically with strict validation) before changing anything. Use **Restore everything** inside BoostDeck to revert the journal. Explicitly labeled actions that cannot be undone automatically (such as Winsock reset) require a confirmation dialog first. Creating a Windows restore point before editing system settings is still recommended.

**Will BoostDeck give me a large FPS boost?**
Often no. Gains depend on how much RAM pressure and background CPU load your PC has. BoostDeck reports only what it can measure (free RAM, background app count, applied settings) and does not promise FPS increases.

## Contributing, roadmap & security

- [`CONTRIBUTING.md`](CONTRIBUTING.md) — local setup, checks, and how to submit a pull request
- [`SECURITY.md`](SECURITY.md) — private vulnerability reporting and data boundaries
- [`CODE-SIGNING-POLICY.md`](CODE-SIGNING-POLICY.md) — code signing scope, team roles, and privacy statement
- [`docs/ROADMAP.md`](docs/ROADMAP.md) — planned features (`Next` and `Later`)
- [`docs/HOW-IT-WORKS.md`](docs/HOW-IT-WORKS.md) — architecture overview
- [`CHANGELOG.md`](CHANGELOG.md) — user-facing changes

## License

MIT. See [`LICENSE`](LICENSE).

---

_All product and company names mentioned (such as Steam, Epic Games, Xbox) are trademarks of their respective owners and are used only to describe compatibility. BoostDeck is not affiliated with or endorsed by them._
