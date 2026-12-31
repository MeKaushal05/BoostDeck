!macro customInstall
  ; Defense in depth: BoostDeck does not use electron-builder's elevate.exe helper.
  Delete "$INSTDIR\resources\elevate.exe"
!macroend

!macro customUnInit
  ; Skip all prompts during app updates and in silent mode (/S).
  ; Silent uninstall and updates always keep user data and ProgramData rollback state.
  ${if} ${isUpdated}
    Goto _boostdeck_uninit_done
  ${endif}
  IfSilent _boostdeck_uninit_done

  Var /GLOBAL boostdeckRestoreClean
  StrCpy $boostdeckRestoreClean "0"

  ; The per-machine NSIS uninstaller elevates in initMultiUser (setInstallModePerAllUsers)
  ; before customUnInit runs, so --restore-and-quit inherits the elevated token and skips
  ; app-level self-elevation. Exit code 0 means Restore everything succeeded with zero
  ; conflicts, zero failures, and zero pending journal entries remaining.
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON1 \
    "Restore all pending BoostDeck journal changes (tweaks, power plan, startup toggles, IFEO priorities) before uninstalling?" \
    /SD IDNO IDNO _boostdeck_ask_remove_data
  IfFileExists "$INSTDIR\BoostDeck.exe" 0 _boostdeck_ask_remove_data
  ExecWait '"$INSTDIR\BoostDeck.exe" --restore-and-quit' $R0
  ${if} $R0 == 0
    StrCpy $boostdeckRestoreClean "1"
  ${endif}

_boostdeck_ask_remove_data:
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 \
    "Remove BoostDeck settings and saved data?$\r$\n$\r$\nExternal Vault 'BoostDeck Backups' folders are never deleted." \
    /SD IDNO IDYES _boostdeck_delete_data IDNO _boostdeck_uninit_done

_boostdeck_delete_data:
  ; Under per-machine installs (setInstallModePerAllUsers), NSIS sets SetShellVarContext all,
  ; which maps $APPDATA to C:\ProgramData instead of the user's roaming %APPDATA%.
  ; Switch to the current user's shell context only while removing %APPDATA%\BoostDeck,
  ; then immediately restore SetShellVarContext all for the rest of the uninstall.
  SetShellVarContext current
  ; Refuse recursive deletion if %APPDATA%\BoostDeck was replaced with a symlink/junction (0x400).
  System::Call 'kernel32::GetFileAttributesW(w "$APPDATA\BoostDeck") i .r0'
  ${if} $0 != -1
    IntOp $1 $0 & 0x400
    ${if} $1 == 0
      RMDir /r "$APPDATA\BoostDeck"
    ${endif}
  ${endif}
  SetShellVarContext all

  ; Only remove %PROGRAMDATA%\BoostDeck (journal and session state) if Restore everything
  ; just ran and exited 0 with no pending entries remaining. Otherwise keep it and tell the user.
  ReadEnvStr $R1 "ProgramData"
  ${if} $R1 == ""
    StrCpy $R1 "$APPDATA"
  ${endif}
  System::Call 'kernel32::GetFileAttributesW(w "$R1\BoostDeck") i .r0'
  ${if} $0 != -1
    ${if} $boostdeckRestoreClean == "1"
      IntOp $1 $0 & 0x400
      ${if} $1 == 0
        RMDir /r "$R1\BoostDeck"
      ${else}
        MessageBox MB_OK|MB_ICONINFORMATION \
          "Kept $R1\BoostDeck because it is a symbolic link or junction."
      ${endif}
    ${else}
      MessageBox MB_OK|MB_ICONINFORMATION \
        "Kept $R1\BoostDeck (change journal and session state) because Restore everything did not run or pending entries remain."
    ${endif}
  ${endif}

_boostdeck_uninit_done:
!macroend
