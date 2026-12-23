# BoostDeck - Product Spec

The single source of truth. Agents and humans must read this before changing anything.

## 1. Goal

BoostDeck is a **free, open-source, gaming-focused** Windows 10/11 utility. Every feature is free forever: no paid tier, no subscription, no account, no ads, no bundled software.

Players can see what runs in the background and decide what stays on, what is slowed while they play, and what stays off. Across one desktop app, BoostDeck provides:

- **Session Boost & Background Control**: one-click reversible boost sessions, a readable list of running processes and startup apps with per-app rules, and locked protections for system, security, driver, anti-cheat, and active game processes.
- **Game Library & Priority**: unified library detection across launchers, per-game profiles, persistent Windows process priorities, and safe JSON-based troubleshooting recipes.
- **Cleanup, Diagnostics & Backups**: allowlisted launcher/GPU shader cache cleaning with mandatory previews, gaming-focused PC health and network checks, local save/config zip backups, storage overview, and an optional local-only mini game.

Scope is **gaming performance only**. It never works on your personal files, browser data or accounts (see rule 4).

## 2. Hard rules (never break these)

1. **No game interference.** Never inject into, hook, attach to, or read the memory of any game or anti-cheat process. Only OS-level settings, process priority, and cache cleanup.
2. **Every change is reversible, except explicitly labeled actions (like Winsock reset) which need a confirm dialog and say they cannot be undone.** Each tweak implements `detect()`, `apply()` and `revert()`. The previous value is written to the journal (`%APPDATA%/BoostDeck/journal.json`) before anything changes. "Restore everything" reverts the whole journal.
3. **Scan before delete.** Cleaning always shows a dry-run list with sizes first. Deletions only happen inside allowlisted roots from `cleaners.json`. Anything outside is refused in code, not just in the UI. Offer the Recycle Bin where possible.
4. **Personal-data firewall.** The app must never read, list, copy, upload or delete personal data: Documents, Desktop, Pictures, Videos, Music, Downloads, OneDrive and other cloud-sync folders, browser profiles/caches/passwords, messaging apps, email. A code-level denylist (`privacyGuard.ts`) blocks these paths for every file operation, even if a config file lists them by mistake. The only exception is the Vault, which **copies** (never deletes) save/config folders the user explicitly picks for a specific game. Full rules: `docs/PRIVACY-AND-TRUST.md`.
5. **The user decides what runs.** Nothing is closed, paused, slowed or disabled unless the user chose it (a saved rule, or ticked in a preview). Defaults leave every app alone. The app can suggest; it never acts silently. System, security, driver, anti-cheat and the game/launcher itself are **locked** and cannot be selected.
6. **No shell string building.** Run commands with `child_process.execFile` and argument arrays. Never concatenate user input or game names into a command. Validate any exe name against `^[A-Za-z0-9._ -]{1,64}\.exe$` before using it in a registry path.
7. **Honest claims.** No "+X% FPS" marketing. Show only what the app can measure (free RAM, background app count, applied tweaks). Say plainly that gains are often small.
8. **No telemetry, no accounts, no ads, no bundled software.** Network is used only by opt-in features: update check, ping/server tests, Discover. No data is stored about what you play.
9. **Electron security.** `contextIsolation: true`, `nodeIntegration: false`, typed `contextBridge` API, strict Content-Security-Policy, no remote content in the window.
10. **Confirm risky things.** Anything marked `risk: "medium"` or `"high"` (reboot, HKLM, network stack) shows a dialog that states exactly what will change.
11. **Things BoostDeck will never do:** registry "cleaning", driver updating, disabling Windows Defender or Windows Update, "debloat" scripts, overclocking, or running processes the user did not ask for.

## 3. Tech stack

- Electron (latest stable) + Vite + React + TypeScript + Tailwind CSS. State: Zustand. Routing: React Router (hash).
- `systeminformation` for CPU, RAM, GPU, disk, temperatures, process list, network connections.
- Windows built-ins (`reg.exe`, `powercfg`, `taskkill`, PowerShell) called only from `ops/exec.ts`.
- Storage: JSON in `%APPDATA%/BoostDeck/` (settings, journal, rules, per-game profiles, arcade progress).
- Tests: Vitest with a mocked `exec`. Lint/format: ESLint + Prettier.
- Packaging: electron-builder (NSIS), `requestedExecutionLevel: requireAdministrator`.

## 4. Architecture

```
renderer (React UI)  --typed IPC via preload-->  main process
                                                   |
                                          ops layer (privileged)
                                           |- exec.ts          only place that spawns processes
                                           |- privacyGuard.ts  allow/deny for every file path
                                           |- registry.ts, power.ts, journal.ts, restorePoint.ts
                                           |- background/      processes, startup, rules engine
                                           |- tweaks/*.ts      one file per tweak
                                           |- cleaners/*.ts    one file per cache group
                                           |- games/*.ts       launcher detectors, profiles, fixer
                                           |- diagnose/*.ts    health, network, server status, connections
                                           |- vault.ts         save/config backups
```

The renderer never touches the file system or registry directly. `BOOSTDECK_DRY_RUN=1` makes `exec.ts` log commands instead of running them.

## 5. Features (all free)

### 5.1 Boost (home screen)

- One BOOST button: Idle, Applying, Active (green ring, session timer, Restore).
- Checklist the user can toggle: best available power plan (detect with `powercfg /list`, never hard-code GUIDs), Windows Game Mode, pause notifications, free memory from apps the user ticked (labelled honestly: Windows may page it back), and **apply my background rules** (5.2).
- Before/after panel: free RAM and background app count.
- Optional auto-boost when a library game starts (polls the process list, no hooks) and restore when it closes.
- Optional **Smart suggestions**: a gentle notification such as "RAM is 90% used while gaming, review background apps?" It only suggests, never acts.
- Tray icon: Boost / Restore / Quit.

### 5.2 Background Manager (see and choose what runs)

Two tabs plus a read-only view:

- **Running now**: table of apps and processes with name, publisher, memory, CPU, a short plain-English description, and a category chip (Game, Launcher, Overlay, Browser, Chat, Cloud sync, Updater, Other). Sorted by memory. The user sets one rule per app:
  - Leave alone (default)
  - Lower priority while gaming (nothing is closed)
  - Close while gaming, reopen afterwards (optional)
  - Keep off at startup (links to the Startup tab)
- **Startup apps**: everything that starts with Windows (Run keys, Startup folders, logon scheduled tasks), with an on/off switch using the same "StartupApproved" mechanism Task Manager uses, so changes are reversible and visible in Windows too.
- **Windows services**: view only in v1, with explanations. No stopping or disabling of services in v1.
- Locked items show a padlock and a reason ("Security software", "Audio driver", "Anti-cheat", "The game you are playing").
- Rules are saved in `rules.json` and used by Boost. A "What will happen" preview is shown before any rule runs.
- Closing is graceful first (ask the app to close); force-kill only if the user ticked "force" for that app.

### 5.3 Game Library and profiles

- Detects games from Steam, Epic, Xbox app, EA App, Ubisoft Connect, Roblox, GOG Galaxy, plus "add any .exe".
- Card grid with Launch, open install folder, open config/save folder where known.
- Per-game profile: priority, boost-on-launch, background rules profile, launch options.
- Steam: read local `userdata` folder names to locate saves/configs (stays on the PC), "Verify files" via `steam://validate/<appid>`.

### 5.4 High Priority Gaming Mode

- Launch a game with High (or Above normal) priority from BoostDeck.
- **Permanent** priority per game saved to the Windows registry (Image File Execution Options `PerfOptions`, `CpuPriorityClass`: Above normal = 6, High = 3, Normal = 2). It keeps working even when BoostDeck is closed. Only `PerfOptions` is ever written. A "Saved priorities" list shows and removes entries.
- Optional **Smart Balance** (opt-in): while a game runs, temporarily lower the priority of background apps the user flagged or that spike CPU. Never touches the foreground game, restores on exit.

### 5.5 Clean

- Groups: Windows temp, DirectX shader cache, NVIDIA (DirectX, OpenGL, shader), AMD shader, Intel shader; Steam, Epic, Ubisoft Connect, EA App, Battle.net; gaming-related app caches (for example overlay and capture tools).
- **Never** cleans browsers, documents or anything in the privacy denylist.
- Paths live in `cleaners.json` as candidates; the agent must verify each on a real machine.
- Flow: Scan (sizes) -> tick groups -> Preview -> Clean -> reclaimed total.

### 5.6 Game Fixer

- Built-in fix recipes for supported games, launchers and emulators, plus "custom fix" for any game .exe.
- Recipes are small, readable JSON steps: clear that game's shader cache, back up then reset its config, verify files, run-as-admin flag, disable fullscreen optimizations, check Visual C++ / DirectX runtimes, check firewall rule exists.
- "Attempt all fixes" runs safe steps in order with a log, backing up anything it changes first.

### 5.7 Tweaks

Catalogue with description, risk chip, reboot flag, toggle: Game Mode, hardware GPU scheduling (if supported, reboot), pointer precision, Xbox Game Bar/background capture, fullscreen optimizations per game, power plan. All journaled and reversible.

### 5.8 Diagnose

- **PC Health** (gaming focused): free space on game drives, RAM and temps, power plan, Game Mode state, startup app count, GPU driver version shown (no updating), pending Windows updates shown (no changing).
- **Network**: ping, jitter, packet loss to editable hosts; flush DNS; Winsock reset (confirm + reboot).
- **Game server status and quality**: user-maintained list of game servers/regions to test, plus links to official status pages.
- **Active connections**: pick a running game and see its current server connections (local view only, never saved or sent).

### 5.9 Vault

Browse where a game keeps saves and configs. Back up and restore them as timestamped zips to a folder the user picks. Restore shows exactly which files will be overwritten.

### 5.10 Game Storage

Size of each installed game, last played date where known, and an "Uninstall via launcher" button. Only looks inside game install folders.

### 5.11 Discover (optional, opt-in, off by default)

New releases and upcoming games from a public source. The only network feature that is not diagnostic. Must be easy to hide completely.

### 5.12 Arcade (original mini game)

Idle "build your dream rig" game: Performance Points from using the app, daily goals, achievements, shop. Local only. No leaderboard in v1. All art and names original.

### 5.13 Settings

Theme accent, minimize to tray, "Create restore point now" (admin + System Protection; show the real Windows error if it declines), export/import settings and rules, "What BoostDeck never touches" page, About with version and checksums.

## 6. Design system and UI quality bar

The UI must feel hand-designed by a product designer, not generated. Look polished, distinctive and alive.

### 6.1 Art direction

Think "precision instrument panel for a gaming PC": confident, dense but readable, tactile. Calm when idle, energetic when boosting. Original branding only.

### 6.2 Things that make a UI look AI-generated (do NOT do these)

- Purple-to-blue gradients, glowing neon borders, glassmorphism on every card, blurred blobs.
- Emoji as icons, mixed icon styles, or default sparkle/rocket icons.
- A wall of identical rounded cards with the same padding and a big heading on each.
- Centered hero text with a gradient headline, generic "Welcome back" greetings, filler marketing copy.
- Everything the same size and weight; no clear hierarchy or focal point.
- Placeholder-looking data (round numbers like 50%, 100, "Item 1"), lorem ipsum, fake testimonials.
- Over-animation: bouncing, constant pulsing, spinners everywhere.

### 6.3 Visual language

- Palette (graphite + one signal color): background #0F1113, surface #16191C, raised #1C2024, line #272C31, text #E8EAEC, muted #8A9299, signal "volt" #C6F432 (the only accent, used sparingly for the active/boosted state and the primary action), info #5AA9FF, warning #FFB020, danger #FF4D4D. Provide a light theme with the same structure.
- Typography (bundled locally, no CDN): Barlow Semi Condensed for titles and labels, IBM Plex Sans for body, JetBrains Mono for numbers. Big numbers use tabular figures so they do not jitter.
- Shape: mostly 6 px corners, 1 px hairlines, flat surfaces. Use depth only where it means something (menus, dialogs). No decorative gradients or glows; the signal color may glow softly only on the active Boost ring.
- Icons: one consistent outline icon set (for example Lucide), 1.5 px stroke, 16-20 px. No emoji.
- Layout: asymmetric and purposeful. One focal element per screen (Boost ring on Boost, the process table on Background). Tables are real tables with sticky headers, aligned numbers and row hover; avoid card-for-everything.
- Copy: short, plain, specific, written like a tool, not a pitch. Real numbers from the user's PC. Helpful empty states that say what to do next.
- Window: frameless, custom title bar, 1100x720 default, 960x620 minimum, 200 px sidebar with a thin active indicator.

### 6.4 Interactivity (make it feel alive)

- Boost: press-and-hold to confirm with a ring that fills; on success the ring settles to the signal color and the RAM number counts down to its new value. A before/after slider shows the difference.
- Live data: stat tiles and sparklines update every second; numbers tween smoothly; the process table re-sorts with animated row movement.
- Background Manager: search, filter chips by category, sortable columns, inline expand to see details, a one-click rule dropdown per row, bulk select, and an Undo toast after every change.
- Command palette (Ctrl+K) to jump to any screen or action; keyboard shortcuts shown in tooltips.
- Drag to reorder library cards and pin favorites; hover reveals quick actions (Play, folder, priority).
- Skeleton loaders while scanning; progress with real counts ("Scanning Steam cache, 14 of 31").
- Tray flyout: a small mini panel with Boost, current session, Restore.
- Micro-interactions: 120-200 ms ease-out transitions, subtle press states, animated toggles, toast with an Undo action. Respect prefers-reduced-motion by switching to instant changes.
- Accessibility: visible focus rings, full keyboard use, text contrast at least 4.5:1.

### 6.5 Design review gate (every phase that touches UI)

Before finishing, the agent must: take screenshots at 1100x720 and 960x620 in dark and light themes; check the list in 6.2 and fix anything that matches; confirm there is one clear focal point per screen, consistent spacing (4 px grid), and no text smaller than 12 px; click through every new control to confirm hover, focus, pressed and empty states exist. Report what it changed.

## 7. Folder structure

```
BoostDeck/
  SPEC.md README.md package.json electron-builder.yml
  src/main/  src/preload/  src/renderer/  src/shared/
  resources/ (icons, fonts, cleaners.json, fixes/*.json, known-apps.json)
  tests/  docs/  prompts/  .github/workflows/
```

## 8. Definition of done (every phase)

- `npm run dev` runs; `npm run build` and `npm test` pass.
- Everything the phase added is reachable in the UI and was clicked through in a real run.
- Every tweak is shown to apply, change the real setting (verify with `reg query` / `powercfg`), and revert cleanly.
- Privacy tests pass: file operations on denylisted paths are refused.
- The agent ends with a short summary: what works, what it could not verify, what to test by hand.
