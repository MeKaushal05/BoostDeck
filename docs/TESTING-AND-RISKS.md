# Safety notes and known limitations

Read these notes before changing Windows settings with BoostDeck.

## Create a restore point first

Although BoostDeck journals reversible changes so **Restore everything** can undo them, creating a Windows restore point before trying system tweaks gives you an extra safety net.

## Known limitations and risks

- **Closing apps can lose unsaved work:** If you assign a "Close & reopen" rule to an app, BoostDeck warns in the preview and sends a graceful close request first. Force-closing only happens if you explicitly enable it for that app.
- **SmartScreen and antivirus warnings:** Early releases will be unsigned, and Windows tools that edit registry or power settings commonly trigger SmartScreen warnings. Always download from the official GitHub Releases page and verify the SHA-256 checksum listed in the release notes.
- **IFEO priority key safety:** Windows security tools monitor Image File Execution Options (IFEO). BoostDeck only ever writes `CpuPriorityClass` under `PerfOptions` and never sets any debugger value.
- **Modest real-world gains:** Performance gains from closing idle background apps are often small and mainly help PCs under heavy RAM or background CPU load. BoostDeck shows measurable RAM and process counts rather than promising FPS increases.
- **Windows and hardware differences:** Laptops with Modern Standby may not expose a High performance power plan, and some systems do not support hardware-accelerated GPU scheduling. BoostDeck checks system support before offering those options.
- **Irreversible actions:** Actions that cannot be undone automatically (such as a Winsock network reset) are clearly labeled, require a confirmation dialog, and explain when a PC restart is required.
- **Standard-user mode:** BoostDeck asks for Administrator permission once via UAC at startup (keeping Chromium's sandbox enabled). If you decline, per-user features keep working while `HKLM` tweaks, IFEO priority writes, DNS flush, Winsock reset, and restore points show as needing Administrator rights.
- **Uninstall data safety:** Silent and update runs skip prompts and keep all data. In interactive uninstalls, roaming `%APPDATA%\BoostDeck` is deleted only if you choose **Yes** (default **No**), `%PROGRAMDATA%\BoostDeck` (journal and session state) is removed only if **Restore everything** just succeeded with zero pending entries (otherwise it is kept), and external Vault `BoostDeck Backups` folders are never deleted.
