!macro customUnInit
  ; Skip both prompts during app updates and in silent mode (/S).
  ; Silent uninstall always keeps user data in %APPDATA%\BoostDeck.
  ${if} ${isUpdated}
    Goto _boostdeck_uninit_done
  ${endif}
  IfSilent _boostdeck_uninit_done

  ; The per-machine NSIS uninstaller elevates in initMultiUser (setInstallModePerAllUsers)
  ; before customUnInit runs, so --restore-and-quit inherits the elevated token and skips
  ; app-level self-elevation.
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON1 \
    "Restore all pending BoostDeck journal changes (tweaks, power plan, startup toggles, IFEO priorities) before uninstalling?" \
    /SD IDNO IDNO _boostdeck_skip_restore
  IfFileExists "$INSTDIR\BoostDeck.exe" 0 _boostdeck_skip_restore
  ExecWait '"$INSTDIR\BoostDeck.exe" --restore-and-quit'

_boostdeck_skip_restore:
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 \
    "Remove BoostDeck logs, settings, and saved data from %APPDATA%\BoostDeck?$\r$\n$\r$\nExternal Vault 'BoostDeck Backups' folders are never deleted." \
    /SD IDNO IDYES _boostdeck_delete_appdata IDNO _boostdeck_uninit_done

_boostdeck_delete_appdata:
  ; Refuse recursive deletion if %APPDATA%\BoostDeck was replaced with a symlink/junction (0x400).
  System::Call 'kernel32::GetFileAttributesW(w "$APPDATA\BoostDeck") i .r0'
  ${if} $0 != -1
    IntOp $1 $0 & 0x400
    ${if} $1 == 0
      RMDir /r "$APPDATA\BoostDeck"
    ${endif}
  ${endif}

_boostdeck_uninit_done:
!macroend
