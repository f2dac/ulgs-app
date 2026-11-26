# Installer and uninstaller E2E for LLM Gateway Switcher (Windows, per-user NSIS installer).
# Drives the real wizard with UI Automation, checks the install, runs the app suite against it,
# uninstalls through the uninstaller UI and checks that nothing is left behind.
#
#   powershell -ExecutionPolicy Bypass -File e2e\installer\installer-e2e.ps1 [-Installer <exe>] [-SkipAppSuite]
#
# Results: e2e\results\installer\*.png and installer-report.json. Leaves an Express install in place at the end.
param(
  [string]$Installer = (Resolve-Path "$PSScriptRoot\..\..\packages\desktop\release\windows\LLM-Gateway-Switcher-*-win-x64.exe").Path,
  [string]$CustomDir = (Join-Path $env:LOCALAPPDATA 'llmgw-e2e-custom'),
  [switch]$SkipAppSuite
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Drawing, System.Windows.Forms
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class Win {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageW")] public static extern IntPtr SendText(IntPtr h, uint m, IntPtr w, string l);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr h);
}
"@

$App = 'LLM Gateway Switcher'
$Out = Join-Path $PSScriptRoot '..\results\installer'
New-Item -ItemType Directory -Force $Out | Out-Null
$UninstallRoot = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
$results = [ordered]@{}
$failures = New-Object System.Collections.Generic.List[string]

function Check([string]$name, [bool]$ok, [string]$detail = '') {
  $results[$name] = [ordered]@{ ok = $ok; detail = $detail }
  if ($ok) { Write-Host "  PASS  $name $detail" -ForegroundColor Green } else { Write-Host "  FAIL  $name $detail" -ForegroundColor Red; $failures.Add($name) }
}
$ui = [System.Windows.Automation.AutomationElement]
$tree = [System.Windows.Automation.TreeScope]
$ct = [System.Windows.Automation.ControlType]

function Wait-Window([int]$procId, [string]$titleLike, [int]$timeoutSec = 60) {
  $deadline = (Get-Date).AddSeconds($timeoutSec)
  while ((Get-Date) -lt $deadline) {
    $cond = New-Object System.Windows.Automation.PropertyCondition($ui::ProcessIdProperty, $procId)
    foreach ($w in $ui::RootElement.FindAll($tree::Children, $cond)) { if ($w.Current.Name -like $titleLike) { return $w } }
    Start-Sleep -Milliseconds 300
  }
  throw "No window like '$titleLike' for process $procId"
}
# NSIS pages are 32-bit Win32 dialogs: UI Automation reports their controls as plain panes, so controls are
# matched by name and window class and driven with window messages.
function Find-Control($win, [string]$class, [string]$nameLike, [int]$timeoutSec = 30) {
  $deadline = (Get-Date).AddSeconds($timeoutSec)
  while ((Get-Date) -lt $deadline) {
    foreach ($e in $win.FindAll($tree::Descendants, [System.Windows.Automation.Condition]::TrueCondition)) {
      if ($e.Current.ClassName -eq $class -and $e.Current.Name -like $nameLike -and $e.Current.IsOffscreen -eq $false) { return $e }
    }
    Start-Sleep -Milliseconds 300
  }
  throw "No $class like '$nameLike'"
}
function Get-Hwnd($el) { [IntPtr]$el.Current.NativeWindowHandle }
# Push buttons: send the dialog the same WM_COMMAND a real click sends (BM_CLICK needs the window to be active).
function Press($el) {
  $h = Get-Hwnd $el
  [Win]::PostMessage([Win]::GetParent($h), 0x0111, [IntPtr][Win]::GetDlgCtrlID($h), $h) | Out-Null
  Start-Sleep -Milliseconds 800
}
# Check boxes and radio buttons: BM_CLICK, so the control changes its own state.
function Click($el) { [Win]::PostMessage((Get-Hwnd $el), 0xF5, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null; Start-Sleep -Milliseconds 600 }
function Checked($el) { [int]([Win]::SendMessage((Get-Hwnd $el), 0xF0, [IntPtr]::Zero, [IntPtr]::Zero)) -eq 1 }
function Enabled($el) { [Win]::IsWindowEnabled((Get-Hwnd $el)) }
function Set-Text($el, [string]$text) { [Win]::SendText((Get-Hwnd $el), 0x000C, [IntPtr]::Zero, $text) | Out-Null }
function Shot($win, [string]$name) {
  [Win]::SetForegroundWindow([IntPtr]$win.Current.NativeWindowHandle) | Out-Null
  Start-Sleep -Milliseconds 500
  $r = $win.Current.BoundingRectangle
  $bmp = New-Object System.Drawing.Bitmap([int]$r.Width, [int]$r.Height)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen([int]$r.X, [int]$r.Y, 0, 0, $bmp.Size)
  $bmp.Save((Join-Path $Out "$name.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}
# Run a program as a normal desktop process. Started straight from a packaged (MSIX) host such as the
# Claude desktop app, an installer's registry and AppData writes would be virtualized into that package
# and never reach the real Settings > Apps list. Win32_Process.Create starts it outside the package.
function Start-Outside([string]$exe, [string]$arguments = '') {
  $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = "`"$exe`" $arguments" }
  if ($r.ReturnValue -ne 0) { throw "Could not start $exe ($($r.ReturnValue))" }
  [int]$r.ProcessId
}
function Wait-Outside([int]$procId, [int]$timeoutSec = 300) {
  $deadline = (Get-Date).AddSeconds($timeoutSec)
  while ((Get-Process -Id $procId -ErrorAction SilentlyContinue) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
}
# Apps & features entries for this user, read by a process outside the package (a packaged host only sees
# its own virtual copy of HKCU).
function Invoke-OutsideJson([string]$expression) {
  $f = Join-Path $env:TEMP "llmgw-outside-$PID.json"
  Remove-Item $f -ErrorAction SilentlyContinue
  $script = "$expression | ConvertTo-Json -Compress | Set-Content -Encoding utf8 '$f'"
  $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($script))
  Wait-Outside (Start-Outside (Join-Path $PSHOME 'powershell.exe') "-NoProfile -NonInteractive -EncodedCommand $enc") 60
  if (-not (Test-Path $f)) { return $null }
  $raw = Get-Content $f -Raw
  if (-not $raw -or -not $raw.Trim()) { return $null }
  $raw | ConvertFrom-Json
}
function Get-ArpEntry {
  Invoke-OutsideJson ("Get-ChildItem '$UninstallRoot' | Get-ItemProperty | Where-Object { `$_.DisplayName -like '$App*' } | " +
    "Select-Object PSChildName, DisplayName, Publisher, Contact, HelpTelephone, InstallLocation, DisplayIcon, QuietUninstallString, " +
    "@{n='Hive';e={ if (`$_.PSPath -like '*HKEY_CURRENT_USER*') { 'HKCU' } else { 'other' } }}")
}
function Test-RealKey([string]$key) { [bool](Invoke-OutsideJson "Test-Path '$key'") }
function Stop-App { Get-Process -Name $App, llmgw -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep 1 }

Write-Host "Installer: $Installer"

# ---------- 0. start clean ----------
Stop-App
$old = Get-ArpEntry
if ($old) {
  Write-Host 'Removing the existing install first (quiet, keeps ~/.llmgw)'
  $exe = ($old.QuietUninstallString -split '"')[1]
  Wait-Outside (Start-Outside $exe '/S /currentuser')
  Start-Sleep 2
}
for ($i = 0; $i -lt 10 -and (Test-Path $CustomDir); $i++) { Remove-Item $CustomDir -Recurse -Force -ErrorAction SilentlyContinue; Start-Sleep 1 }
$llmgwBefore = Test-Path "$env:USERPROFILE\.llmgw"

# ---------- 1. install wizard: license -> Custom folder -> Install -> Finish ----------
$procId = Start-Outside $Installer
$win = Wait-Window $procId "*$App*"
$accept = Find-Control $win 'Button' '*accept*'
$next = Find-Control $win 'Button' 'Next*'
Shot $win '1-license'
Check 'license: Next disabled until accepted' (-not (Enabled $next))
Click $accept
Check 'license: I accept ticked' (Checked $accept)
Check 'license: Next enabled after ticking I accept' (Enabled $next)
Press $next

$express = Find-Control $win 'Button' 'Express*'
$custom = Find-Control $win 'Button' 'Custom*'
$edit = Find-Control $win 'Edit' '*'
Check 'type page: Express selected by default' (Checked $express)
Check 'type page: folder box disabled for Express' (-not (Enabled $edit))
Shot $win '2-type-express'
Click $custom
Check 'type page: folder box enabled for Custom' (Enabled $edit)
Set-Text $edit $CustomDir
Shot $win '3-type-custom'
Press (Find-Control $win 'Button' 'Install*')

$finish = Find-Control $win 'Button' 'Finish*' 180
$run = Find-Control $win 'Button' 'Run*'
Check 'finish page: Run app checkbox ticked' (Checked $run) $run.Current.Name
Shot $win '4-finish'
Press $finish
Wait-Outside $procId 30

# ---------- 2. installed correctly ----------
$installDir = Join-Path $CustomDir $App
$appExe = Join-Path $installDir "$App.exe"
Check 'files: app installed in the custom folder' (Test-Path $appExe) $appExe
Check 'files: bundled llmgw server present' (Test-Path (Join-Path $installDir 'resources\bin\llmgw.exe'))
$arp = Get-ArpEntry
Check 'registry: one Apps & features entry' (@($arp).Count -eq 1)
$installKey = "HKCU:\Software\$($arp.PSChildName)"
Check 'registry: install key written' (Test-RealKey $installKey) $installKey
Check 'registry: DisplayName' ($arp.DisplayName -eq $App) $arp.DisplayName
Check 'registry: Publisher' ($arp.Publisher -eq 'A.I. MACHINE CO., LTD.') $arp.Publisher
Check 'registry: contact details' ($arp.Contact -eq 'sale@aimachine.biz' -and $arp.HelpTelephone -like '095-361-4264*')
Check 'registry: InstallLocation is the custom folder' ($arp.InstallLocation -eq $installDir) $arp.InstallLocation
Check 'registry: DisplayIcon inside the install folder' ($arp.DisplayIcon -like "$installDir*") $arp.DisplayIcon
Check 'registry: per-user (no admin)' ($arp.Hive -eq 'HKCU')
$desktopLnk = Join-Path ([Environment]::GetFolderPath('Desktop')) "$App.lnk"
$startLnk = Join-Path ([Environment]::GetFolderPath('Programs')) "$App.lnk"
Check 'shortcuts: desktop' (Test-Path $desktopLnk)
Check 'shortcuts: Start menu' (Test-Path $startLnk)
$ver = (Get-Item $appExe).VersionInfo
Check 'exe: company and product in version info' ($ver.CompanyName -eq 'A.I. MACHINE CO., LTD.' -and $ver.ProductName -eq $App) "$($ver.CompanyName) / $($ver.ProductName)"

# "Run" on the finish page started the app, and the app started its server.
$started = $false
for ($i = 0; $i -lt 40 -and -not $started; $i++) {
  try { $started = (Invoke-RestMethod http://127.0.0.1:3456/health -TimeoutSec 2).ok } catch { Start-Sleep -Milliseconds 500 }
}
$running = $null
for ($i = 0; $i -lt 40 -and -not $running; $i++) {
  $running = Get-Process -Name $App -ErrorAction SilentlyContinue | Where-Object { $_.Path -and ($_.Path -ieq $appExe) }
  if (-not $running) { Start-Sleep -Milliseconds 500 }
}
if (-not $running) { Get-Process -Name $App -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "    running: $($_.Path)" } }
Check 'finish: app launched from the custom folder' ([bool]$running)
Check 'app: llmgw server healthy on 127.0.0.1:3456' $started
Stop-App

# ---------- 3. app suite against the installed app ----------
if (-not $SkipAppSuite) {
  Push-Location (Join-Path $PSScriptRoot '..')
  $env:LLMGW_APP = $appExe
  npx.cmd playwright test --trace off --reporter=list
  $suiteOk = $LASTEXITCODE -eq 0
  Remove-Item Env:\LLMGW_APP
  Pop-Location
  Check 'app suite (Playwright) on the installed app' $suiteOk
  Stop-App
}

# ---------- 4. uninstall through the uninstaller UI ----------
$uninstaller = Join-Path $installDir "Uninstall $App.exe"
$uproc = Start-Outside $uninstaller
# NSIS copies the uninstaller to %TEMP% and re-runs it, so follow the window, not the first process.
$deadline = (Get-Date).AddSeconds(60); $uwin = $null
while (-not $uwin -and (Get-Date) -lt $deadline) {
  foreach ($w in $ui::RootElement.FindAll($tree::Children, [System.Windows.Automation.Condition]::TrueCondition)) {
    if ($w.Current.Name -like "*$App*Uninstall*" -or $w.Current.Name -like "$App Uninstall*") { $uwin = $w }
  }
  if (-not $uwin) { Start-Sleep -Milliseconds 300 }
}
if (-not $uwin) { throw 'Uninstaller window not found' }
Shot $uwin '5-uninstall-welcome'
# Welcome page -> Next starts uninstalling.
Press (Find-Control $uwin 'Button' 'Next*')
# The data question: keep ~/.llmgw.
$deadline = (Get-Date).AddSeconds(60); $box = $null
while (-not $box -and (Get-Date) -lt $deadline) {
  foreach ($w in $ui::RootElement.FindAll($tree::Children, [System.Windows.Automation.Condition]::TrueCondition)) {
    if ($w.Current.ClassName -ne '#32770') { continue }
    $no = $w.FindFirst($tree::Descendants, (New-Object System.Windows.Automation.PropertyCondition($ui::NameProperty, 'No')))
    $txt = $w.FindFirst($tree::Descendants, (New-Object System.Windows.Automation.PropertyCondition($ui::NameProperty, 'Yes')))
    if ($no -and $txt) { $box = $w; $noBtn = $no }
  }
  if (-not $box) { Start-Sleep -Milliseconds 300 }
}
Check 'uninstall: asks before deleting ~/.llmgw' ([bool]$box)
if ($box) { Shot $box '6-uninstall-keep-data'; Press $noBtn }
$ufinish = Find-Control $uwin 'Button' 'Finish*' 120
Shot $uwin '7-uninstall-finish'
Press $ufinish
Start-Sleep 3

# ---------- 5. clean uninstall ----------
Check 'clean: install folder removed' (-not (Test-Path $installDir)) $installDir
Check 'clean: Apps & features entry removed' (-not (Get-ArpEntry))
Check 'clean: install registry key removed' (-not (Test-RealKey $installKey)) $installKey
Check 'clean: desktop shortcut removed' (-not (Test-Path $desktopLnk))
Check 'clean: Start menu shortcut removed' (-not (Test-Path $startLnk))
Check 'clean: Electron app data removed' (-not (Test-Path (Join-Path $env:APPDATA $App)))
Check 'clean: no llmgw process left' (-not (Get-Process llmgw -ErrorAction SilentlyContinue))
Check 'kept: ~/.llmgw kept when answering No' ((Test-Path "$env:USERPROFILE\.llmgw") -eq $llmgwBefore)

# ---------- 6. put an Express install back (silent) ----------
Wait-Outside (Start-Outside $Installer '/S')
$back = Get-ArpEntry
Check 'silent Express reinstall' ([bool]$back -and $back.InstallLocation -eq (Join-Path $env:LOCALAPPDATA "Programs\$App")) $back.InstallLocation
Stop-App
if (Test-Path $CustomDir) { Remove-Item $CustomDir -Recurse -Force -ErrorAction SilentlyContinue }

$results | ConvertTo-Json -Depth 4 | Set-Content -Encoding utf8 (Join-Path $Out 'installer-report.json')
Write-Host ''
if ($failures.Count) { Write-Host "$($failures.Count) check(s) failed: $($failures -join '; ')" -ForegroundColor Red; exit 1 }
Write-Host "All $($results.Count) installer checks passed" -ForegroundColor Green
