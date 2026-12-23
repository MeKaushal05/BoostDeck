# Research notes

Sources are public web pages read in December 2026. We could not install or inspect the commercial products, so details come from their own pages, reviews and changelogs. We take ideas and feature categories only; all code, UI, art and text are original.

## Easy Gamer Utility (EGU) by ComputerSluggish

Free tier: basic Game Boost controls, cache cleaning for Steam, Epic, Ubisoft Connect, EA App and Battle.net (analysis before cleaning), a launcher/library for Steam, EA App, Xbox App, Ubisoft and Roblox, basic game fixing and troubleshooting, PC Health, Network and Diagnose sections, a Discover Games tab, and a mini game.
Pro: advanced Game Booster options, High Priority Gaming Mode (also permanent), game save and config backups, extra tweaks and fixes, deeper game fixing, app cleaning, emulator fixes, game server status and connection-quality checks, a beta list of active game server connections. Priced as a one-time lifetime licence or a monthly subscription.
Also cleans NVIDIA (DirectX, OpenGL, shader), AMD and Intel shader caches. Lets the user pick which optimizations to apply rather than applying hidden tweaks. Warns that it permanently deletes cache files and recommends a restore point.

**Strengths:** small, simple, user chooses optimizations, game-specific fixes, save/config shortcuts.
**Weaknesses (for us):** key features locked behind payment, closed source, unsigned-app trust questions common to the category.

## Microsoft PC Manager

Home page with one-click Boost, Health check, Process management, Startup apps, Deep cleanup (storage), manage large files and unused apps, pop-up management, Windows Update check, restore default apps. A smart boost can trigger when RAM is high or temp files exceed 1 GB. The process list is a simplified Task Manager with an End button; startup list lets you disable apps.
Reviewers note most features already exist in Windows, and that boost mostly clears temp files and frees memory Windows would reclaim anyway.

**Take:** friendly layout, clear process and startup lists, health check, gentle smart suggestions.
**Avoid:** vague "boost" with unclear effect, non-gaming scope (pop-ups, default apps, antivirus).

## Razer Cortex

Free game launcher, Game Booster that temporarily shuts down unnecessary processes and restores them after play, system booster, deals, game clips. Installer offers extra Razer tools. Some users report reliability problems; roundups warn Auto-Boost can interfere with Discord or video playback.

**Take:** boost then restore after the session, one library.
**Avoid:** bundled extras, ads and deals, heavy install, silent closing of apps people still need.

## Process Lasso (Bitsum)

ProBalance temporarily lowers priority of background hogs, persistent priorities and CPU affinities, Gaming/Performance mode, registry-enforced priorities that survive without the app running. Does not touch the foreground process by default and makes no direct access to process memory. Cannot make a game render faster, but can reduce stutter from background competition.

**Take:** persistent priority via registry, "never touch the foreground game", lower priority instead of killing.

## Wise Game Booster and similar

Simple game list plus process and startup management. Reviews describe modest, legacy-style cleanup and note old release dates for some tools.

## Trust and safety in the category

- Early independent benchmarks of several boosters showed near-identical 3DMark scores with and without them.
- Reviews of "optimizer" apps warn about registry cleaners and aggressive tuning; Microsoft community guidance advises against registry cleaning.
- A fake "Game Booster" has been used to distribute an information-stealing trojan, so unofficial copies are a real risk. This is why the repo publishes checksums and only distributes through its own GitHub Releases.

## Feature parity matrix

| EGU feature                              | BoostDeck              | Notes                                               |
| ---------------------------------------- | ---------------------- | --------------------------------------------------- |
| Game Boost (basic and advanced)          | Boost 5.1              | Free, user-chosen, with restore                     |
| High Priority Gaming Mode, permanent     | 5.4                    | Registry `PerfOptions`, plus optional Smart Balance |
| Launcher cache cleaning                  | Clean 5.5              | Same launchers, plus graphics caches                |
| Graphics caches (NVIDIA, AMD, Intel)     | Clean 5.5              | Verify paths on real hardware                       |
| App cleaning                             | Clean 5.5              | Limited to gaming-related app caches                |
| Game library and launcher                | Library 5.3            | Plus GOG                                            |
| Game fixing, emulators, custom exe       | Game Fixer 5.6         | Readable JSON recipes                               |
| Config and save locations                | Vault 5.9              | Browse and open                                     |
| Save/config backups (Pro)                | Vault 5.9              | Free                                                |
| PC Health, Network, Diagnose             | Diagnose 5.8           | Plus PC Manager-style health check                  |
| Server status and quality (Pro)          | Diagnose 5.8           | User-maintained list plus official links            |
| Active server connections (Pro beta)     | Diagnose 5.8           | Local view only                                     |
| Extra tweaks (Pro)                       | Tweaks 5.7             | Free, journaled                                     |
| Discover games                           | Discover 5.11          | Optional, opt-in                                    |
| Mini game                                | Arcade 5.12            | Original design                                     |
| (not in EGU) process and startup control | Background Manager 5.2 | PC Manager-inspired                                 |
| (not in EGU) storage overview            | Game Storage 5.10      | Game folders only                                   |

## Unverified items to confirm during build

- Exact behavior of EGU's "launch games with Windows" Pro option (we have not copied it; decide if it is wanted).
- Exact default cache paths for each launcher and GPU vendor on current versions.
- Whether specific third-party games' fix recipes still apply to their latest versions.
