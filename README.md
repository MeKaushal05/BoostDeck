# BoostDeck

> **Status: planning.** No app code yet. This repo holds the full plan; the app is built phase by phase with Google Antigravity.

BoostDeck (working name) is a **free, open-source, gaming-only** Windows 10/11 utility. Every feature is free forever: no Pro tier, no subscription, no account, no ads, no bundled software.

It combines three ideas:

- **Game utility tools** (boost, cache cleaning, one library, game fixing, diagnostics, backups, a mini game),
- **Microsoft PC Manager-style simplicity** (one-click boost, clear process and startup lists, health check),
- **Process Lasso-style priority control** (persistent per-game priority, background apps handled without touching the game).

You always see what is running in the background and choose what stays on, what is slowed while you play, and what stays off. Nothing happens unless you chose it.

## Principles

- **You decide.** Defaults leave every app alone. System, security, driver and anti-cheat items are locked.
- **Reversible.** Every change is journaled; Restore everything undoes it.
- **Private.** Never touches personal files, browsers or accounts. No telemetry. See [`docs/PRIVACY-AND-TRUST.md`](docs/PRIVACY-AND-TRUST.md).
- **Honest.** Shows real before/after numbers and says gains are often small.

## Screens

Boost, Background (running apps and startup), Library, Clean, Fix, Tweaks, Diagnose, Vault, Arcade (mini game), Settings. Details in [`SPEC.md`](SPEC.md).

## Repo guide

- [`SPEC.md`](SPEC.md) - product spec, hard rules, design system
- [`docs/RESEARCH.md`](docs/RESEARCH.md) - research on other tools and the feature parity table
- [`docs/PRIVACY-AND-TRUST.md`](docs/PRIVACY-AND-TRUST.md) - what we never touch and how releases earn trust
- [`docs/HOW-IT-WORKS.md`](docs/HOW-IT-WORKS.md) - how each part works, with diagrams
- [`docs/ROADMAP.md`](docs/ROADMAP.md) - phases and milestones
- [`docs/TESTING-AND-RISKS.md`](docs/TESTING-AND-RISKS.md) - test checklist and known risks
- [`prompts/PHASES.md`](prompts/PHASES.md) - the Antigravity prompts, one per phase

## Building it

1. Clone this repo and open the folder in Antigravity.
2. Switch to Planning mode and run the prompts in `prompts/PHASES.md` in order, one per task.
3. Test each phase by hand before moving on.

## Disclaimer

BoostDeck edits Windows settings. Create a restore point before first use. Releases will be unsigned at first, so Windows SmartScreen may warn on first run; verify the SHA-256 checksum on the release page. Not affiliated with any product mentioned in the research notes; all code, art and text are original.

## License

MIT. See [`LICENSE`](LICENSE).
