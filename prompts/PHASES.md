# Build phases (Antigravity prompts)

Run one phase per Antigravity task, in order, in **Planning mode**. Read the plan the agent writes and approve it only if it matches `SPEC.md`. After each phase: run the app, click through it, run the manual checks in `docs/TESTING-AND-RISKS.md`, then commit and push.

Before testing system tweaks on a real PC, create a Windows restore point or use a VM.

Every prompt begins with the same line: **"Read SPEC.md and docs/PRIVACY-AND-TRUST.md first. Do only this phase."**
UI work in every phase must follow section 6 (art direction, interactivity, and the design review gate). It must not look AI-generated.

## Phase 0 - Scaffold

```
Read SPEC.md and docs/PRIVACY-AND-TRUST.md first. Do only Phase 0.
Scaffold Electron + Vite + React + TypeScript + Tailwind as SPEC.md sections 3 and 7 describe, with the security settings from rule 9.
FIRST create a style tile (palette, type, icons, buttons, toggles, table row, toast) and the Boost and Background screens with realistic sample data, screenshot them in dark and light, and wait for my approval of the look before building the rest. Then build the shell: frameless window with custom title bar, sidebar with all routes plus Settings and an Admin badge, design tokens and bundled fonts, empty placeholder pages. Add the typed IPC skeleton with one working call (app version). Set up ESLint, Prettier, Vitest, git with a Windows-appropriate .gitignore.
Write an implementation plan first and wait for my approval. When done run npm run dev, take a screenshot and report.
```

## Phase 1 - Safety core and privacy guard

```
Read SPEC.md and docs/PRIVACY-AND-TRUST.md first. Do only Phase 1.
Implement exec.ts (execFile only, dry-run, timeouts), privacyGuard.ts (denylist for personal folders, browser data, cloud-sync folders; resolves real paths and symlinks), registry.ts, power.ts, journal.ts (record previous values, revert one or all, survives restart), restorePoint.ts, and the Tweak interface (detect/apply/revert). Implement Windows Game Mode and pointer precision tweaks end to end.
Write Vitest tests for apply, revert, journal persistence, and privacyGuard (including path traversal, symlinks, case differences, and cloud folders). Verify both tweaks on the real machine with reg query and show the output.
```

## Phase 2 - Background Manager

```
Read SPEC.md section 5.2 and rules 4 and 5. Do only Phase 2.
Build the Background Manager (search, filters, sortable table, inline expand, bulk select, Undo toasts per section 6.4): Running now table (name, publisher, memory, CPU, description from resources/known-apps.json, category chip), per-app rule dropdown (Leave alone, Lower priority while gaming, Close while gaming and reopen, Keep off at startup), Startup apps tab (Run keys, Startup folders, logon scheduled tasks) using the StartupApproved mechanism, and a view-only Windows services list. Implement the locked list (system, security, drivers, anti-cheat, the running game and its launcher) with reasons shown. Save rules to rules.json and show a "What will happen" preview.
Closing must be graceful first; force only if the user ticked it for that app. Add tests that locked items can never be selected or acted on. Run the app and show the screens.
```

## Phase 3 - Boost

```
Read SPEC.md section 5.1. Do only Phase 3.
Build the Boost page (press-and-hold ring, animated numbers, before/after slider per section 6.4): BOOST button with its three states, the checklist (power plan detected from powercfg, Game Mode, pause notifications, free memory for ticked apps, apply my background rules), before/after panel, Restore everything, tray icon, optional auto-boost watcher (process-list polling only), and optional Smart suggestions that only notify. Reopen apps closed by Boost when the session ends if the rule says so.
Test Boost and Restore on the real machine and confirm the system returns to its original state.
```

## Phase 4 - Clean

```
Read SPEC.md section 5.5 and rules 3 and 4. Do only Phase 4.
Build cleaners.json (launcher caches, DirectX shader cache, NVIDIA DirectX/OpenGL/shader, AMD shader, Intel shader, Windows temp, gaming-related app caches), the scanner, dry-run preview, and cleaner with the allowlisted-root check and privacyGuard enforced in code. Build the Clean page. Tests must prove deletion outside an allowlisted root, and anything inside the privacy denylist, is refused.
List in your summary every path you could not verify on this machine.
```

## Phase 5 - Library, High Priority Mode, Game Fixer

```
Read SPEC.md sections 5.3, 5.4 and 5.6. Do only Phase 5.
Implement detectors for Steam, Epic, Xbox, EA App, Ubisoft Connect, Roblox, GOG, plus manual add. Build the Library page and per-game profiles. Implement launch-with-priority, permanent priority via IFEO PerfOptions (exe validation, journal, Saved priorities list), and optional Smart Balance. Implement the Game Fixer with JSON recipes (resources/fixes/*.json), backups before any change, and an "Attempt all fixes" log.
Test with whatever games are installed and report which launchers had nothing to test.
```

## Phase 6 - Tweaks and Diagnose

```
Read SPEC.md sections 5.7 and 5.8. Do only Phase 6.
Build the Tweaks catalogue and Diagnose: PC Health check, live stats with sparklines, network check with editable hosts, game server list with official status links, active connections view for a selected running game (local only), and the fixers (flush DNS, Winsock reset with confirm). Handle missing sensors gracefully.
```

## Phase 7 - Vault, Game Storage, Settings, Arcade, Discover

```
Read SPEC.md sections 5.9 to 5.13. Do only Phase 7.
Build Vault (browse locations, backup, restore with overwrite preview), Game Storage (sizes, last played, uninstall via launcher), Settings (including the "What BoostDeck never touches" page and restore point button), the Arcade mini game with original art and names, and Discover as an opt-in, off-by-default screen.
```

## Phase 8 - Polish, package, release, trust

```
Read SPEC.md and docs/PRIVACY-AND-TRUST.md. Do only Phase 8.
Polish empty states, errors, keyboard navigation and copy so nothing over-promises. Package with electron-builder (NSIS, requireAdministrator, uninstaller that offers to Restore everything first). Add a GitHub Actions workflow that builds on a Windows runner from a version tag, attaches the installer, and publishes SHA-256 checksums in the release notes. Add npm audit to CI. Write README (features, honest limitations, SmartScreen note, how to verify checksums), SECURITY.md, and a docs/ landing page for GitHub Pages that links to the latest Release.
```
