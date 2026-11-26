; Custom pages and steps for the LLM Gateway Switcher installer (included by electron-builder).
;
; Installer pages:  License (I accept checkbox) -> Installation type (Express / Custom + folder) -> Install -> Finish (Run app)
; Uninstaller:      stops the bundled llmgw server, removes files, shortcuts and the Apps & features entry,
;                   then asks whether to delete ~/.llmgw (profiles and encrypted API keys). /S keeps it; /PURGE deletes it.

!include LogicLib.nsh
!include nsDialogs.nsh
!include FileFunc.nsh

!define PUBLISHER_NAME "A.I. MACHINE CO., LTD."
!define PUBLISHER_EMAIL "sale@aimachine.biz"
!define PUBLISHER_PHONE "095-361-4264, 086-260-7999"

; Stop an llmgw server started from this installation, so its files are not locked.
!macro stopBundledServer
  nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "Get-Process llmgw -ErrorAction SilentlyContinue | Where-Object { $$_.Path -like '$INSTDIR\*' } | Stop-Process -Force"`
  Pop $0
!macroend

!ifndef BUILD_UNINSTALLER
  Var TypeDialog
  Var ExpressRadio
  Var CustomRadio
  Var DirInput
  Var BrowseButton
  Var DefaultDir
  Var UseCustom
  Var ChosenDir

  !macro customInit
    StrCpy $DefaultDir $INSTDIR
    StrCpy $UseCustom "0"
    StrCpy $ChosenDir $INSTDIR
  !macroend

  ; Always per-user (no admin prompt), so the stock "all users / only me" page is skipped.
  !macro customInstallMode
    StrCpy $isForceCurrentInstall "1"
  !macroend

  ; electron-builder's install-mode step runs after our page and resets $INSTDIR to the default per-user
  ; folder, so the chosen folder is applied again here, right before files are copied. The page never shows.
  !macro customPageAfterChangeDir
    Page custom ApplyChosenDir
    Function ApplyChosenDir
      StrCpy $INSTDIR $ChosenDir
      Abort
    FunctionEnd
  !macroend

  !macro customWelcomePage
    ; Step 1: consent. (Not named license*/eula*: electron-builder would add its own second license page.) Next stays disabled until "I accept" is ticked.
    !define MUI_LICENSEPAGE_CHECKBOX
    !define MUI_LICENSEPAGE_CHECKBOX_TEXT "I &accept the terms of the License Agreement"
    !insertmacro MUI_PAGE_LICENSE "${BUILD_RESOURCES_DIR}\terms.txt"
    ; Step 2: Express or Custom.
    Page custom InstallTypeCreate InstallTypeLeave
    ; Defined here, not at include time, because the plugins these functions use are registered later.
    !insertmacro installTypeFunctions
  !macroend

  !macro installTypeFunctions
  Function InstallTypeSync
    ${NSD_GetState} $CustomRadio $0
    ${If} $0 == ${BST_CHECKED}
      EnableWindow $DirInput 1
      EnableWindow $BrowseButton 1
    ${Else}
      EnableWindow $DirInput 0
      EnableWindow $BrowseButton 0
    ${EndIf}
  FunctionEnd

  Function InstallTypeOnClick
    Pop $0
    Call InstallTypeSync
  FunctionEnd

  Function InstallTypeBrowse
    Pop $0
    ${NSD_GetText} $DirInput $1
    nsDialogs::SelectFolderDialog "Choose the folder to install LLM Gateway Switcher in" "$1"
    Pop $1
    ${If} $1 != "error"
      ${NSD_SetText} $DirInput "$1\${PRODUCT_FILENAME}"
    ${EndIf}
  FunctionEnd

  Function InstallTypeCreate
    ${If} ${isUpdated}
      Abort
    ${EndIf}
    !insertmacro MUI_HEADER_TEXT "Installation Type" "Choose how to install LLM Gateway Switcher."
    nsDialogs::Create 1018
    Pop $TypeDialog
    ${If} $TypeDialog == error
      Abort
    ${EndIf}
    ; This is the last page before copying files, so its Next button reads "Install".
    GetDlgItem $0 $HWNDPARENT 1
    SendMessage $0 ${WM_SETTEXT} 0 "STR:$(^InstallBtn)"

    ${NSD_CreateRadioButton} 0 0 100% 12u "&Express install (recommended)"
    Pop $ExpressRadio
    ${NSD_CreateLabel} 14u 13u -14u 26u "Installs for your Windows account with the default options, into:$\r$\n$DefaultDir"
    Pop $0

    ${NSD_CreateRadioButton} 0 46u 100% 12u "&Custom install (choose the folder)"
    Pop $CustomRadio
    ${NSD_CreateDirRequest} 14u 62u -70u 13u "$INSTDIR"
    Pop $DirInput
    ${NSD_CreateBrowseButton} -52u 61u 52u 15u "B&rowse..."
    Pop $BrowseButton

    ${NSD_CreateLabel} 0 92u 100% 24u "No administrator rights are needed. API keys you save in the app are encrypted for your Windows account."
    Pop $0

    ${NSD_OnClick} $ExpressRadio InstallTypeOnClick
    ${NSD_OnClick} $CustomRadio InstallTypeOnClick
    ${NSD_OnClick} $BrowseButton InstallTypeBrowse

    ${If} $UseCustom == "1"
      ${NSD_Check} $CustomRadio
    ${Else}
      ${NSD_Check} $ExpressRadio
    ${EndIf}
    Call InstallTypeSync
    nsDialogs::Show
  FunctionEnd

  Function InstallTypeLeave
    ${NSD_GetState} $CustomRadio $0
    ${If} $0 != ${BST_CHECKED}
      StrCpy $UseCustom "0"
      StrCpy $INSTDIR $DefaultDir
      StrCpy $ChosenDir $DefaultDir
      Return
    ${EndIf}
    StrCpy $UseCustom "1"
    ${NSD_GetText} $DirInput $1
    ${If} $1 == ""
      MessageBox MB_ICONEXCLAMATION|MB_OK "Choose a folder for the custom install."
      Abort
    ${EndIf}
    ; Always install into a folder of our own, so uninstalling never removes anything else in the chosen folder.
    ${GetFileName} $1 $2
    ${If} $2 != "${PRODUCT_FILENAME}"
      StrCpy $1 "$1\${PRODUCT_FILENAME}"
    ${EndIf}
    StrCpy $INSTDIR $1
    StrCpy $ChosenDir $1
  FunctionEnd
  !macroend


  !macro customInstall
    !insertmacro stopBundledServer
    ; Extra details for Settings > Apps > Installed apps (the whole key is deleted on uninstall).
    WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "Publisher" "${PUBLISHER_NAME}"
    WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "Contact" "${PUBLISHER_EMAIL}"
    WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "HelpTelephone" "${PUBLISHER_PHONE}"
    WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "HelpLink" "mailto:${PUBLISHER_EMAIL}"
    WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "InstallLocation" "$INSTDIR"
    WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "Comments" "Switch Claude Code between LLM gateways"
  !macroend
!else
  !macro customUnInit
    !insertmacro stopBundledServer
  !macroend

  !macro customUnInstall
    !insertmacro stopBundledServer
    ${IfNot} ${isUpdated}
      ${GetParameters} $R0
      ClearErrors
      ${GetOptions} $R0 "/PURGE" $R1
      ${IfNot} ${Errors}
        RMDir /r "$PROFILE\.llmgw"
      ${ElseIfNot} ${Silent}
        MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also delete your saved profiles, project list and API keys?$\r$\n$\r$\n$PROFILE\.llmgw$\r$\n$\r$\nChoose No to keep them for a later reinstall." IDNO keepUserData
        RMDir /r "$PROFILE\.llmgw"
        keepUserData:
      ${EndIf}
    ${EndIf}
  !macroend
!endif
