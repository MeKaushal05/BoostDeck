# Changelog

All notable user-facing changes to BoostDeck will be documented here.

## Unreleased

### Added

- Safety core: safe command runner (`execFile` with executable allowlist and dry-run mode), typed registry and power plan wrappers, atomic change journal (`%APPDATA%/BoostDeck/journal.json`) with corruption recovery, Windows restore point helper, and elevated account-mismatch protection
- Code-level privacy guard blocking personal folders, cloud-sync roots, browser data, messaging apps, credentials, password managers, alternate data streams, 8.3 short paths, and junctions/symlinks
- Two reversible Windows tweaks: **Windows Game Mode** and **Enhance pointer precision off** (with live `SystemParametersInfo` refresh, conflict warning on external edits, and startup recovery banner)
- Desktop app shell with frameless window, custom title bar, and sidebar navigation
- Dark and light themes with high-contrast text, chips, and dropdowns (`>= 4.5:1` WCAG AA)
- `Ctrl+K` command palette to jump between screens and switch themes
- Boost screen preview featuring the press-and-hold session ring, checklist, balanced stat tiles, and interactive Before/After memory comparison bar (sample data)
- Background Manager preview featuring a searchable, sortable process table with hover tooltips, rule dropdowns, Undo toast, startup apps tab, and view-only services tab (sample data)
- Settings screen showing live app version, runtime details, and Administrator / Standard user privilege detection
- Placeholder views for upcoming features (Library, Clean, Game Fixer, Tweaks, Diagnose, Vault, Storage, Arcade, and opt-in Discover)
- Documentation for privacy and trust boundaries, safety notes, roadmap, contributing, and security reporting
