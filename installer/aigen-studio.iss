; Aigen Studio - Inno Setup installer
; Builds AigenStudio-Setup.exe. Dependencies are fetched at install time
; via installer\install-deps.bat (winget) to keep the setup file small.

#define MyAppName "Aigen Studio"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "PCTechGuy Online"
#define MyAppExeName "aigen-launch.bat"
#define MyAppIcon "aigen.ico"

[Setup]
AppId={{6C4B2E1A-9D3F-4A7B-8E5C-2F0A6D3B9C81}}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={localappdata}\Programs\Aigen Studio
DefaultGroupName=Aigen Studio
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=output
OutputBaseFilename=AigenStudio-Setup
SetupIconFile={#MyAppIcon}
UninstallDisplayIcon={app}\{#MyAppIcon}
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
UninstallDisplayName={#MyAppName}
CloseApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "..\release\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs
Source: "{#MyAppIcon}"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\{#MyAppIcon}"
Name: "{group}\Uninstall {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\{#MyAppIcon}"; Tasks: desktopicon

[Run]
Filename: "{cmd}"; Parameters: "/c ""{app}\installer\install-deps.bat"""; WorkingDir: "{app}"; Flags: nowait skipifsilent; Description: "Install dependencies (Node.js, Ollama, Python, ComfyUI)"
Filename: "{cmd}"; Parameters: "/c ""{app}\{#MyAppExeName}"""; WorkingDir: "{app}"; Flags: nowait skipifsilent; Description: "Launch {#MyAppName}"

[UninstallDelete]
Type: filesandordirs; Name: "{app}\.next"
Type: filesandordirs; Name: "{app}\node_modules"
