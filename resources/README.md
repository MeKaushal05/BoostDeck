# Resources

Static bundled assets and data manifests used by BoostDeck (zero CDN calls).

- `fonts/` — Reserved if manual font overrides are needed. Currently bundled locally via `@fontsource/barlow-semi-condensed`, `@fontsource/ibm-plex-sans`, and `@fontsource/jetbrains-mono` inside `out/renderer/assets/`.
- `icons/` — Application icon assets (`.ico`, `.png`) added before packaging in Phase 8.
- `known-apps.json` — Added in Phase 2 (plain-English descriptions & categories for Background Manager).
- `cleaners.json` — Added in Phase 4 (allowlisted cache paths verified on Windows).
- `fixes/*.json` — Added in Phase 5 (declarative Game Fixer recipes).
