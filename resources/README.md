# Resources

Static bundled assets and data manifests used by BoostDeck (zero CDN calls).

- `fonts/` — Reserved if manual font overrides are needed. Currently bundled locally via `@fontsource/barlow-semi-condensed`, `@fontsource/ibm-plex-sans`, and `@fontsource/jetbrains-mono` inside `out/renderer/assets/`.
- `icons/` — Application icon assets (`.ico`, `.png`) added before installer packaging.
- `known-apps.json` — Planned plain-English descriptions and categories for Background Manager.
- `cleaners.json` — Planned allowlisted cache paths verified on Windows.
- `fixes/*.json` — Planned declarative Game Fixer recipes.
