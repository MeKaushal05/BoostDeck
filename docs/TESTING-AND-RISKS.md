# Testing and known risks

## Manual test checklist (after each phase)

- [ ] Created a restore point (or using a VM / spare PC).
- [ ] Applied every new tweak, confirmed the change with `reg query` / `powercfg /getactivescheme`, then reverted and confirmed the original value is back.
- [ ] Closed the app mid-boost and reopened it: the journal still lets you restore.
- [ ] Ran Clean in preview mode first; spot-checked three listed paths in File Explorer.
- [ ] Launched a game from the Library, and confirmed anti-cheat games still start normally.
- [ ] Ran the app as a standard user once to confirm it shows a clear "needs admin" message instead of failing silently.
- [ ] Checked the installer on a clean Windows install or VM.

- [ ] Tried to point a cleaner or Vault at Documents, Desktop and a browser profile folder: all refused.
- [ ] Confirmed locked items (security software, drivers, the running game) cannot be given a rule.
- [ ] Boosted, then restored: closed apps reopened and priorities returned to normal.
- [ ] Checked the startup list matches Task Manager's Startup tab before and after.
- [ ] Watched network traffic during use: nothing is sent unless an opt-in feature is on.

## Known risks

- **Closing apps can lose unsaved work:** the preview must warn, graceful close first, and apps with unsaved windows should be skipped or flagged.
- **SmartScreen / antivirus warnings:** unsigned apps that edit the registry commonly trigger warnings. A code-signing certificate fixes this but costs money. For a personal or portfolio project, document it in the README. Security tools also watch the IFEO key, which is why the spec only ever writes `PerfOptions` and never any debugger value.
- **Gains are small:** boosters mostly help on low-RAM PCs with lots of background apps. The app is designed to show real before/after numbers rather than promise FPS.
- **Windows differences:** laptops with Modern Standby may not expose the High performance power plan; some PCs do not support hardware-accelerated GPU scheduling. The agent must detect before offering.
