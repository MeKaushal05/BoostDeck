!macro customUnInit
  ; Skip both prompts during app updates and in silent mode (/S).
  ; Silent uninstall always keeps user data in %APPDATA%\BoostDeck.
  ${if} ${isUpdated}
    Goto _boostdeck_uninit_done
  ${endif}
  IfSilent _boostdeck_uninit_done

  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON1 \
    "Restore all pending BoostDeck journal changes (tweaks, power plan, startup toggles, IFEO priorities) before uninstalling?" \
    /SD IDNO IDNO _boostdeck_skip_restore
  IfFileExists "$INSTDIR\BoostDeck.exe" 0 _boostdeck_skip_restore
  ExecWait '"$INSTDIR\BoostDeck.exe" --restore-and-quit'

_boostdeck_skip_restore:
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 \
    "Remove BoostDeck logs, settings, and change journal from %APPDATA%\BoostDeck?$\r$\n$\r$\nExternal Vault 'BoostDeck Backups' folders are never deleted." \
    /SD IDNO IDYES _boostdeck_delete_appdata IDNO _boostdeck_uninit_done

_boostdeck_delete_appdata:
  RMDir /r "$APPDATA\BoostDeck"

_boostdeck_uninit_done:
!macroend
