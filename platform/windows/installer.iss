#if VER < EncodeVer(7, 0, 0)
  #error Inno Setup 7 is required
#endif
#define Product "PiDash"
#define Marker ".wiselink-studio-install"
#define OldKey "Software\Microsoft\Windows\CurrentVersion\Uninstall\WiseLinkStudio"

[Setup]
AppId=WiseLinkStudio
AppName={#Product}
AppVersion={#AppVersion}
AppPublisher=WiseLink
VersionInfoVersion={#AppVersion}.0
VersionInfoDescription=PiDash {#Arch} 离线安装程序
DefaultDirName={localappdata}\Programs\{#Product}
PrivilegesRequired=lowest
#if Arch == "arm64"
ArchitecturesAllowed=arm64
#elif Arch == "x64"
ArchitecturesAllowed=x64os
#else
  #error Unsupported target
#endif
ArchitecturesInstallIn64BitMode=win64
SetupArchitecture=x64
OutputDir=.
OutputBaseFilename=PiDash-{#AppVersion}-Windows-{#Arch}-Setup
SetupIconFile=Studio.ico
UninstallDisplayIcon={app}\app\{#Product}.exe
WizardStyle=modern dynamic windows11
WizardImageFile=wizard.png
WizardImageFileDynamicDark=wizard.png
WizardImageBackColor=#F6F3F1
WizardImageBackColorDynamicDark=#302B29
WizardSmallImageFile=Studio.png
WizardSmallImageFileDynamicDark=Studio.png
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableWelcomePage=yes
DisableReadyPage=no
DisableFinishedPage=no
ShowLanguageDialog=no
AppMutex=cc.wiselinkstudio.desktop-sim
SetupMutex=Local\WiseLinkStudio-Setup
CloseApplications=no
ArchiveExtraction=full
Compression=none

[Languages]
Name: "zh"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"

[Messages]
ReadyLabel1=[name] {#AppVersion} · Windows {#Arch}
ReadyLabel2a=安装程序将检测 Microsoft Edge WebView2，缺少时自动离线安装。
ReadyLabel2b=安装程序将检测 Microsoft Edge WebView2，缺少时自动离线安装。
FinishedHeadingLabel=[name] 安装完成

[Files]
Source: "{#WebViewFile}"; Flags: dontcopy noencryption nocompression
Source: "studio.zip"; DestDir: "{tmp}"; Flags: ignoreversion deleteafterinstall nocompression
Source: "owned"; DestDir: "{app}\pending"; DestName: "{#Marker}"; Flags: ignoreversion uninsneveruninstall
Source: "{tmp}\studio.zip"; DestDir: "{app}\pending"; ExternalSize: {#PayloadBytes}; Flags: external extractarchive ignoreversion recursesubdirs createallsubdirs uninsneveruninstall
Source: "owned"; DestDir: "{app}\pending\PiDash"; DestName: "{#Marker}"; Flags: ignoreversion uninsneveruninstall; AfterInstall: ActivatePayload

[Icons]
Name: "{userprograms}\{#Product}"; Filename: "{app}\app\{#Product}.exe"; WorkingDir: "{app}\app"

[Run]
Filename: "{app}\app\{#Product}.exe"; Description: "打开 {#Product}"; Flags: nowait postinstall skipifsilent

[Code]
const
  WebViewKey = 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
var
  Activated, Completed: Boolean;

function PathFor(const Name: String): String;
begin
  Result := AddBackslash(ExpandConstant('{app}')) + Name;
end;

function Owned(const Dir: String): Boolean;
begin
  Result := FileExists(AddBackslash(Dir) + '{#Marker}');
end;

function ClearOwned(const Dir: String): Boolean;
begin
  if not DirExists(Dir) then begin
    Result := not FileExists(Dir);
    exit;
  end;
  Result := False;
  if not Owned(Dir) then exit;
  Result := DelTree(Dir, True, True, True);
  if not Result and DirExists(Dir) then
    SaveStringToFile(AddBackslash(Dir) + '{#Marker}', '', False);
end;

function HasRuntimeAt(Root: Integer): Boolean;
var
  PV: String;
  Version: Int64;
begin
  Result := RegQueryStringValue(Root, WebViewKey, 'pv', PV) and
    StrToVersion(PV, Version) and (Version <> 0);
end;

function HasWebView2: Boolean;
begin
  Result := HasRuntimeAt(HKLM32) or HasRuntimeAt(HKCU64);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  if DirExists(PathFor('previous')) and not DirExists(PathFor('app')) then
    if not Owned(PathFor('previous')) or not RenameFile(PathFor('previous'), PathFor('app')) then begin
      Result := '无法恢复上一次安装，请关闭占用程序文件的应用后重试。';
      exit;
    end;
  if (DirExists(PathFor('app')) and not Owned(PathFor('app'))) or
     not ClearOwned(PathFor('previous')) or not ClearOwned(PathFor('pending')) then begin
    Result := '安装目录含有其他文件或被占用，请检查安装位置后重试。';
    exit;
  end;
  if HasWebView2 then begin
    Log('WebView2 already installed; skipping offline prerequisite.');
    exit;
  end;
  WizardForm.PreparingLabel.Caption := '正在离线安装 Microsoft Edge WebView2…';
  Log('Installing bundled WebView2 runtime.');
  ExtractTemporaryFile('{#WebViewFile}');
  if not Exec(ExpandConstant('{tmp}\{#WebViewFile}'), '/silent /install', '',
              SW_HIDE, ewWaitUntilTerminated, Code) or not HasWebView2 then
    Result := Format('WebView2 离线安装后未检测到有效版本（返回码 %d）。请检查系统安装策略后重试。', [Code]);
end;

procedure ActivatePayload;
var
  App, Staged: String;
begin
  App := PathFor('app');
  Staged := PathFor('pending\PiDash');
  if not FileExists(Staged + '\PiDash.exe') then
    RaiseException('应用文件不完整。');
  if DirExists(App) then
    if not Owned(App) or not RenameFile(App, PathFor('previous')) then
      RaiseException('无法替换旧版，请退出 PiDash 后重试。');
  if not RenameFile(Staged, App) then begin
    if Owned(PathFor('previous')) then RenameFile(PathFor('previous'), App);
    RaiseException('无法启用新版本，请检查安装目录后重试。');
  end;
  Activated := True;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Location, Uninstall, OldShortcut: String;
  Shell, Link: Variant;
begin
  if CurStep <> ssPostInstall then exit;
  Completed := True;
  OldShortcut := ExpandConstant('{userprograms}\WiseLink Studio.lnk');
  if FileExists(OldShortcut) then begin
    try
      Shell := CreateOleObject('WScript.Shell');
      Link := Shell.CreateShortcut(OldShortcut);
      if CompareText(Link.TargetPath, PathFor('app\WiseLink Studio.exe')) = 0 then
        if not DeleteFile(OldShortcut) then Log('Could not remove previous Start menu shortcut.');
    except
      Log('Could not inspect previous Start menu shortcut.');
    end;
  end;
  { Remove only the matching NSIS registration after Inno has committed. }
  if RegQueryStringValue(HKCU64, '{#OldKey}', 'InstallLocation', Location) and
     (CompareText(RemoveBackslashUnlessRoot(Location), ExpandConstant('{app}')) = 0) and
     RegQueryStringValue(HKCU64, '{#OldKey}', 'UninstallString', Uninstall) and
     (CompareText(RemoveQuotes(Uninstall), PathFor('Uninstall.exe')) = 0) then begin
    if not FileExists(PathFor('Uninstall.exe')) or DeleteFile(PathFor('Uninstall.exe')) then
      RegDeleteKeyIncludingSubkeys(HKCU64, '{#OldKey}');
  end;
  ClearOwned(PathFor('previous'));
  ClearOwned(PathFor('pending'));
end;

procedure DeinitializeSetup;
begin
  if Activated and not Completed then begin
    if ClearOwned(PathFor('app')) and Owned(PathFor('previous')) then
      RenameFile(PathFor('previous'), PathFor('app'));
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then begin
    if not ClearOwned(PathFor('previous')) or not ClearOwned(PathFor('pending')) or
       not ClearOwned(PathFor('app')) then
      RaiseException('无法移除应用文件，请检查目录归属并关闭占用文件的程序后重试。');
  end;
end;
