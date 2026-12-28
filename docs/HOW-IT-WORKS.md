# How BoostDeck works

## 1. Big picture

```mermaid
flowchart LR
  UI[Renderer: React UI] -->|typed IPC via preload| Main[Main process]
  Main --> Ops[Ops layer]
  Ops --> Exec[exec.ts: only place that runs commands]
  Ops --> Journal[(journal.json)]
  Exec --> Win[reg.exe / powercfg / PowerShell]
  Ops --> FS[(Allowlisted folders)]
```

- The UI never touches the registry or disk. It can only call the small, typed API the preload script exposes.
- All commands go through `exec.ts` (argument arrays, timeouts, dry-run mode).
- Privileged rollback state (`journal.json`, `boost-session.json`) lives under `%PROGRAMDATA%/BoostDeck/` (admin-only write ACL when elevated); preferences and profiles live in `%APPDATA%/BoostDeck/` as JSON.

## 2. Boost and restore

```mermaid
sequenceDiagram
  participant U as User
  participant UI as UI
  participant O as Ops layer
  participant J as Journal
  U->>UI: Press Boost
  UI->>O: apply(selected tweaks)
  loop each tweak
    O->>O: detect() current value
    O->>J: save previous value
    O->>O: apply()
  end
  O-->>UI: results + before/after RAM
  U->>UI: Press Restore
  UI->>O: revertAll()
  O->>J: read entries (newest first)
  O->>O: revert() each, mark done
```

Key points:

- The previous value is written to the journal **before** a change is made, so a crash mid-boost is still recoverable. On startup the app checks the journal and offers to restore.
- Each tweak is one file implementing `detect`, `apply`, `revert`, plus metadata (name, description, risk, needs reboot, needs admin).
- Closing background apps uses a user-managed list and a hard blocklist of system and security processes.
- Auto-boost (optional) polls the process list for known games. It never attaches to or hooks a game.

## 3. Clean

1. **Scan**: for each group in `cleaners.json`, check the folder exists and total its size.
2. **Preview**: list files/folders per ticked group.
3. **Clean**: permanently deletes eligible files (caches are rebuilt automatically). Checks running-app guards and a 7-day triple-timestamp age rule for Windows temp and crash dumps. Before every deletion, the real path is resolved and must sit inside an allowlisted root, pass `privacyGuard.ts`, and not be a symlink, junction, or hardlink; otherwise it is refused.
4. Show reclaimed space. Nothing runs without the preview step.

## 4. Library and per-game priority

- Detectors read launcher data: Steam (`libraryfolders.vdf`, `appmanifest_*.acf`), Epic (manifest `.item` files), Xbox/Microsoft Store (`XboxGames` folders or game-marked manifests), EA App, Ubisoft Connect, Roblox, and GOG Galaxy, plus manual `.exe` add.
- Each game has a profile: priority, launch options, and pin/hide state. Launch-with-priority starts games at standard user level (via launcher URI or Explorer route, never elevated, never Realtime).
- Permanent priority writes `CpuPriorityClass` under the game's `PerfOptions` registry key (Image File Execution Options). The exe name is validated first, only `PerfOptions` is ever written, and a "Saved priorities" list lets you remove entries.
- "Verify files" for Steam games opens `steam://validate/<appid>`.

## 5. Tweaks

A catalogue rendered from the tweak metadata. Risky tweaks (reboot, HKLM, network stack) show a confirm dialog saying exactly what changes. Unsupported tweaks (for example GPU scheduling on unsupported hardware) are hidden, not greyed out.

## 6. Diagnose

- Live stats via the `systeminformation` package; missing sensors show "not available".
- Network check pings user-editable hosts for ping, jitter and loss.
- Fixers: DNS flush, Winsock reset (confirm + reboot), runtime checks, helpful links.

## 7. Vault

Backs up a game's save/config folders as plain copied folders plus a per-file SHA-256 `manifest.json` (no ZIP) strictly inside a `BoostDeck Backups` subfolder in a destination you choose. Restore requires picking/confirming the target folder (never trusting the manifest's source path), shows an overwrite preview, verifies checksums, blocks symlink/junction escapes, and creates a pre-restore safety copy by default.

## 8. Arcade

Local-only idle game. Using the app (boost, clean, daily goals) earns points; points buy rig parts that change an illustration. No network, no leaderboard in v1.

## 9. Elevation

`BoostDeck.exe` ships with an `asInvoker` manifest so Chromium's sandbox broker can spawn restricted renderer processes even when the main process runs elevated. On interactive startup, BoostDeck asks for Administrator permission once via UAC (`ShellExecute` `"runas"`). If you decline, it continues in limited Standard-user mode and labels actions that need Administrator rights instead of failing silently. The per-machine NSIS installer and uninstaller run elevated; the uninstaller launches `BoostDeck.exe --restore-and-quit`, which inherits that elevated token and skips self-elevation.

## 10. Release flow

```mermaid
flowchart LR
  A[Merge to main] --> B[Tag vX.Y.Z]
  B --> C[GitHub Actions on Windows runner]
  C --> D[electron-builder NSIS installer]
  D --> E[GitHub Release with installer, SHA256SUMS and attestation]
  E --> F[Releases page on GitHub - 0.x marked pre-release]
```

## 11. Background Manager rules

```mermaid
flowchart TD
  A[Game starts or user presses Boost] --> B[Load rules.json]
  B --> C{For each running app}
  C -->|Locked: system, security, driver, anti-cheat, the game| D[Skip]
  C -->|Leave alone| D
  C -->|Lower priority| E[Set below-normal priority, remember old value]
  C -->|Close while gaming| F[Ask app to close, remember path]
  E --> G[Session journal]
  F --> G
  H[Game exits or Restore] --> I[Restore priorities, reopen closed apps]
  G --> H
```

Startup apps are switched on or off with the same per-user "StartupApproved" setting Windows Task Manager uses, so the change shows up in Windows too and can be flipped back.

## 12. Privacy guard

Every file read, copy, move or delete goes through `privacyGuard.ts`, which resolves the real path (including symlinks) and refuses anything under personal folders, browser data or cloud-sync folders. Cleaners also require the path to be inside an allowlisted root. Both checks must pass.

## 13. Game Fixer

A fix recipe is a small JSON file limited strictly to four allowed actions: journaled HKCU compatibility flags (`DISABLEDXMAXIMIZEDWINDOWEDMODE`, `HIGHDPIAWARE` — never `RUNASADMIN`), journaled HKCU GPU preference, clearing that game's own cache folders through Clean's guarded deleter (with preview and confirmation), and opening documented `ms-settings:` links. The runner logs each step and offers to revert journaled changes.
