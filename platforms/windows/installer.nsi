Unicode true
RequestExecutionLevel user
ManifestDPIAware true
SetCompressor /SOLID lzma
SetCompressorDictSize 32
CRCCheck force
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
!include "WinVer.nsh"

!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\BaseGravity"
!define WEBVIEW_KEY "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
Name "BaseGravity Desktop ${VERSION}"
OutFile "BaseGravity-Desktop-${VERSION}-Windows-x64-Setup.exe"
InstallDir "$LocalAppData\Programs\BaseGravity"
BrandingText "BaseGravity Desktop  ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "BaseGravity Desktop"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "BaseGravity Desktop Installer (x64)"
VIAddVersionKey "LegalCopyright" "BaseGravity contributors"
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "BaseGravity Desktop  ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "$(Welcome)"
!define MUI_FINISHPAGE_RUN "$INSTDIR\BaseGravity.exe"
!define MUI_FINISHPAGE_RUN_TEXT "$(Launch)"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"

LangString Welcome ${LANG_SIMPCHINESE} "安装到当前用户的应用目录，并在开始菜单中创建快捷方式。覆盖安装前请先关闭 BaseGravity。$\r$\n$\r$\n如缺少 Microsoft Edge WebView2 运行时，安装程序将联网从微软获取。$\r$\n$\r$\n首次使用请点击场景，按 Q 导入自己的模型。"
LangString Welcome ${LANG_ENGLISH} "Installs for the current user and adds a Start menu shortcut. Please close BaseGravity before updating.$\r$\n$\r$\nIf Microsoft Edge WebView2 Runtime is missing, Setup will download it from Microsoft.$\r$\n$\r$\nClick the viewport and press Q to import your own model."
LangString Launch ${LANG_SIMPCHINESE} "启动 BaseGravity"
LangString Launch ${LANG_ENGLISH} "Launch BaseGravity"
LangString OSRequired ${LANG_SIMPCHINESE} "需要 64 位 Windows 10 或更高版本。"
LangString OSRequired ${LANG_ENGLISH} "64-bit Windows 10 or later is required."
LangString WebError ${LANG_SIMPCHINESE} "未能安装 WebView2 运行时。请检查网络，或从微软官网安装后重试。"
LangString WebError ${LANG_ENGLISH} "WebView2 could not be installed. Check your connection or install the runtime from Microsoft and retry."

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP|MB_OK "$(OSRequired)" /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

Function DetectWebView
  SetRegView 32
  ReadRegStr $0 HKLM "${WEBVIEW_KEY}" "pv"
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    ReadRegStr $0 HKCU "${WEBVIEW_KEY}" "pv"
  ${EndIf}
  SetRegView 64
FunctionEnd

Section "BaseGravity"
  Call DetectWebView
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    DetailPrint "Microsoft Edge WebView2 Runtime"
    InitPluginsDir
    File /oname=$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe "MicrosoftEdgeWebview2Setup.exe"
    ExecWait '"$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe" /silent /install' $1
    Call DetectWebView
    ${If} $0 == ""
    ${OrIf} $0 == "0.0.0.0"
      MessageBox MB_ICONSTOP|MB_OK "$(WebError)" /SD IDOK
      Abort
    ${EndIf}
  ${EndIf}

  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File "BaseGravity.exe"
  !if /FileExists "WebView2Loader.dll"
    File "WebView2Loader.dll"
  !endif
  File "使用说明.txt"
  SetOutPath "$INSTDIR\licenses"
  File "licenses\*"
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\BaseGravity.lnk" "$INSTDIR\BaseGravity.exe"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "BaseGravity Desktop"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\BaseGravity.exe"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINSTALL_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegStr HKCU "${UNINSTALL_KEY}" "URLInfoAbout" "https://github.com/billow-css/BaseGravity"
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  Delete "$SMPROGRAMS\BaseGravity.lnk"
  Delete "$INSTDIR\BaseGravity.exe"
  Delete "$INSTDIR\WebView2Loader.dll"
  Delete "$INSTDIR\使用说明.txt"
  !include "remove-notices.nsh"
  RMDir "$INSTDIR\licenses"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
SectionEnd
