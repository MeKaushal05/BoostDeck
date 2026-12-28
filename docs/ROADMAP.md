# Roadmap

Current capabilities and planned improvements. BoostDeck stays free and open source under the MIT license.

## Available

- **App shell & navigation:** frameless desktop window, dark and light themes, `Ctrl+K` command palette, system tray controls, runtime info, `asInvoker` manifest with one-time UAC self-elevation, and Standard-user fallback
- **Safety core & privacy guard:** allowlisted `execFile` runner, typed registry and power wrappers, `%PROGRAMDATA%/BoostDeck/journal.json` change journal (with legacy migration), restore point helper, account-mismatch check, and code-level personal-data denylist
- **Boost & Background Manager:** press-and-hold Boost session ring, checklist, before/after RAM bar, auto-boost watcher, Smart suggestions, live running-app rules, locked system/security/driver/anti-cheat protections, `StartupApproved` toggles, and view-only Windows services
- **Clean:** allowlisted Windows temp (> 7 days), GPU shader, and launcher leaf-cache cleaner with mandatory preview, running-app guards, and local clean log
- **Game Library, High Priority & Game Fixer:** read-only detectors for 7 launchers plus manual `.exe` entries, non-elevated priority launches, surgical IFEO `PerfOptions` priority with anti-cheat warnings, and validated HKCU fix recipes
- **Tweaks & Diagnose:** 7 reversible Windows gaming tweaks, PC health check, live sensor sparklines, editable ping hosts, official server status links, local-only active game connections, DNS flush, and confirmation-gated Winsock reset
- **Vault & Game Storage:** copy-only plain-folder save backups with per-file SHA-256 manifests inside `BoostDeck Backups`, overwrite-preview restores to a user-picked target, installed game disk usage, and launcher uninstall handoff
- **Arcade & Discover:** local-only _Clockwork Bench_ mini game and an optional, off-by-default static HTTPS feed (currently empty)
- **Windows packaging & checks:** per-machine NSIS installer, elevated uninstaller offering **Restore everything** first, Electron fuses, SHA-256 checksums, build provenance attestation, CodeQL, and automated packaged startup self-test

## Next

- First public `0.1.0` pre-release installer on GitHub Releases
- Refresh public screenshots to reflect every currently available sidebar page
- Move renderer loading from `file://` to a custom `app://` protocol so `grantFileProtocolExtraPrivileges` can be disabled
- Stream large Vault backup files instead of buffering whole files in memory
- Add real curated entries to the opt-in Discover feed (keeping zero telemetry and no tracking)

## Later

- Code signing for Windows installers (to remove unsigned SmartScreen warnings)
- Automated release SBOM attachments
- Handheld/controller navigation and translations
- Carefully vetted opt-in service pause lists (always reversible, never touching security or core Windows services)
