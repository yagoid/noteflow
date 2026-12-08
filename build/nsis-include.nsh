; NoteFlow NSIS customization — adds/removes the CLI from the user PATH, registers NoteFlow as an
; app that can open .md / .markdown / .txt ("Open with NoteFlow"), and on an update rewrites the
; existing shortcuts (noteflowRefreshShortcut) and starts the new version itself
; (noteflowRelaunchAfterUpdate).
!include "WordFunc.nsh"

; ── "Open with NoteFlow" ────────────────────────────────────────────────────
; Written by hand instead of with build.fileAssociations: electron-builder's stock macro
; (APP_ASSOCIATE) sets the DEFAULT value of Software\Classes\.<ext>, which makes NoteFlow the
; default app for .txt / .md wherever the user never picked one (no UserChoice) — and its
; uninstall leaves that value pointing at a deleted ProgID. Here NoteFlow is only OFFERED:
;   - ProgIDs NoteFlow.md / NoteFlow.txt (icon = the app's, open → NoteFlow.exe "%1");
;   - .<ext>\OpenWithProgids → listed in Explorer's "Open with";
;   - Applications\NoteFlow.exe (+ SupportedTypes) → in "Choose another app";
;   - Capabilities + RegisteredApplications → in Settings > Apps > Default apps.
; The .<ext> default value is never written: Windows (UserChoice) and the user decide.
; SHELL_CONTEXT = HKCU for the per-user install (HKLM if per-machine). See release.md.
!macro noteflowRegisterFileTypes
  WriteRegStr SHELL_CONTEXT "Software\Classes\NoteFlow.md" "" "Markdown document"
  WriteRegStr SHELL_CONTEXT "Software\Classes\NoteFlow.md\DefaultIcon" "" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\NoteFlow.md\shell\open\command" "" '"$appExe" "%1"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\NoteFlow.txt" "" "Text document"
  WriteRegStr SHELL_CONTEXT "Software\Classes\NoteFlow.txt\DefaultIcon" "" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\NoteFlow.txt\shell\open\command" "" '"$appExe" "%1"'

  WriteRegNone SHELL_CONTEXT "Software\Classes\.md\OpenWithProgids" "NoteFlow.md"
  WriteRegNone SHELL_CONTEXT "Software\Classes\.markdown\OpenWithProgids" "NoteFlow.md"
  WriteRegNone SHELL_CONTEXT "Software\Classes\.txt\OpenWithProgids" "NoteFlow.txt"

  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}" "FriendlyAppName" "${PRODUCT_NAME}"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\DefaultIcon" "" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".md" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".markdown" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".txt" ""

  WriteRegStr SHELL_CONTEXT "Software\NoteFlow\Capabilities" "ApplicationName" "${PRODUCT_NAME}"
  WriteRegStr SHELL_CONTEXT "Software\NoteFlow\Capabilities" "ApplicationDescription" "Fast notes for software engineers"
  WriteRegStr SHELL_CONTEXT "Software\NoteFlow\Capabilities\FileAssociations" ".md" "NoteFlow.md"
  WriteRegStr SHELL_CONTEXT "Software\NoteFlow\Capabilities\FileAssociations" ".markdown" "NoteFlow.md"
  WriteRegStr SHELL_CONTEXT "Software\NoteFlow\Capabilities\FileAssociations" ".txt" "NoteFlow.txt"
  WriteRegStr SHELL_CONTEXT "Software\RegisteredApplications" "${PRODUCT_NAME}" "Software\NoteFlow\Capabilities"

  ; Tell Explorer the associations changed (SHCNE_ASSOCCHANGED).
  System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
!macroend

; Removes exactly what noteflowRegisterFileTypes wrote (never another app's ProgID nor the
; .<ext> default value). Skipped on an update: the new version writes it again, and a user who
; made NoteFlow the default keeps a UserChoice pointing at a ProgID that never disappears.
!macro noteflowUnregisterFileTypes
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.md\OpenWithProgids" "NoteFlow.md"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.markdown\OpenWithProgids" "NoteFlow.md"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.txt\OpenWithProgids" "NoteFlow.txt"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\NoteFlow.md"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\NoteFlow.txt"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
  DeleteRegValue SHELL_CONTEXT "Software\RegisteredApplications" "${PRODUCT_NAME}"
  DeleteRegKey SHELL_CONTEXT "Software\NoteFlow\Capabilities"
  DeleteRegKey /ifempty SHELL_CONTEXT "Software\NoteFlow"
  System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
!macroend

; ── Shortcut icon after an update ───────────────────────────────────────────
; On an update electron-builder KEEPS the existing shortcuts ($keepShortcuts) instead of writing
; them again, so the .lnk still carries the exe data of the very first install. The shell caches a
; shortcut's icon under a key derived from that frozen data, and once that entry goes blank (e.g.
; refreshed while NoteFlow.exe didn't exist: the old version is uninstalled before the new files
; land) Start and the taskbar show a generic page for good. Rewriting the shortcut here, with the
; new exe in place, gives the shell a fresh key. Only shortcuts that still exist (a user who
; deleted one doesn't get it back); same target, icon, description and AUMID as electron-builder's.
!macro noteflowRefreshShortcut LINK
  ${if} ${FileExists} "${LINK}"
    CreateShortCut "${LINK}" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
    ClearErrors
    WinShell::SetLnkAUMI "${LINK}" "${APP_ID}"
  ${endIf}
!macroend

!macro customInstall
  ${if} $keepShortcuts == "true"
    !insertmacro noteflowRefreshShortcut "$newStartMenuLink"
    !insertmacro noteflowRefreshShortcut "$newDesktopLink"
  ${endIf}

  ; Add resources\cli to user PATH so 'noteflow' works in any terminal
  ReadRegStr $0 HKCU "Environment" "PATH"
  StrCpy $1 "$INSTDIR\resources\cli"
  ${If} $0 != ""
    WriteRegExpandStr HKCU "Environment" "PATH" "$1;$0"
  ${Else}
    WriteRegExpandStr HKCU "Environment" "PATH" "$1"
  ${EndIf}
  ; Notify open shells that the environment changed
  SendMessage ${HWND_BROADCAST} ${WM_SETTINGCHANGE} 0 "STR:Environment" /TIMEOUT=5000

  !insertmacro noteflowRegisterFileTypes

  ; Last: everything above must be in place before the new version starts.
  !insertmacro noteflowRelaunchAfterUpdate
!macroend

; ── Relaunch after an in-app update ─────────────────────────────────────────
; The in-app updater runs this installer with --updated --force-run and quits. electron-builder's
; own relaunch (StartApp, after customInstall) doesn't start NoteFlow itself: it hands the Start
; menu shortcut to Explorer (StdUtils ExecShellAsUser → IShellDispatch2, ShellExecute as fallback;
; it can also give up on a timeout) and the installer exits right after, without waiting. When that
; hand-off is lost (Explorer busy — perhaps with the association/environment broadcasts just above —
; or a ShellExecute cut short by our exit) the update installs and nothing comes back: the "it
; closed and didn't reopen" reports, intermittent and machine-dependent. So start the
; new version here with a plain CreateProcess, done before this installer can exit. StartApp still
; runs: of the two launches, whichever arrives second loses the single-instance lock and only brings
; the window to the front. Unlike StartApp's (Explorer's environment), this one inherits the
; installer's environment, i.e. the OLD app's (e.g. its PATH as captured when it started) until the
; next restart. Same condition as StartApp's (an update that should run after finish), and
; never from an elevated installer (a per-machine install): the app would run elevated — that case
; keeps StartApp only, which starts it as the unelevated user. --updated, like StartApp: the app
; brings its window to the front when launched with it (main.ts).
!macro noteflowRelaunchAfterUpdate
  ${if} ${isUpdated}
    ${ifNot} ${Silent}
    ${orIf} ${isForceRun}
      System::Call 'shell32::IsUserAnAdmin() i .r0'
      ${if} $0 == 0
        Exec '"$appExe" --updated'
      ${endIf}
    ${endIf}
  ${endIf}
!macroend

!macro customUnInstall
  ; Remove resources\cli from user PATH on uninstall
  ReadRegStr $0 HKCU "Environment" "PATH"
  StrCpy $1 "$INSTDIR\resources\cli;"
  ${WordReplace} $0 "$1" "" "+" $0
  StrCpy $1 ";$INSTDIR\resources\cli"
  ${WordReplace} $0 "$1" "" "+" $0
  WriteRegExpandStr HKCU "Environment" "PATH" "$0"
  SendMessage ${HWND_BROADCAST} ${WM_SETTINGCHANGE} 0 "STR:Environment" /TIMEOUT=5000

  ${ifNot} ${isUpdated}
    !insertmacro noteflowUnregisterFileTypes
  ${endIf}
!macroend
