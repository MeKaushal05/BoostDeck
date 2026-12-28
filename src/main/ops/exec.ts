import { execFile } from 'node:child_process';
import path from 'node:path';

/**
 * Byte-for-byte constant PowerShell scripts permitted through `exec.ts`.
 * Callers never supply arbitrary script text; variable values travel strictly
 * via allowlisted environment variables.
 */
export const INTERNAL_POWERSHELL_SCRIPTS = {
  checkElevation:
    '[bool]([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)',
  getAccountContext: [
    '$current = [Security.Principal.WindowsIdentity]::GetCurrent()',
    '$currentSid = $current.User.Value',
    '$currentUser = $current.Name',
    '$sessionId = (Get-Process -Id $PID).SessionId',
    '$explorers = @(Get-CimInstance Win32_Process -Filter "Name=\'explorer.exe\'" -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $sessionId })',
    '$interactiveSids = @()',
    '$interactiveUsers = @()',
    'foreach ($proc in $explorers) {',
    '  $sidRes = Invoke-CimMethod -InputObject $proc -MethodName GetOwnerSid -ErrorAction SilentlyContinue',
    '  if ($sidRes -and $sidRes.ReturnValue -eq 0 -and $sidRes.Sid) { $interactiveSids += $sidRes.Sid }',
    '  $ownRes = Invoke-CimMethod -InputObject $proc -MethodName GetOwner -ErrorAction SilentlyContinue',
    '  if ($ownRes -and $ownRes.ReturnValue -eq 0 -and $ownRes.User) {',
    '    $label = if ($ownRes.Domain) { "$($ownRes.Domain)\\$($ownRes.User)" } else { $ownRes.User }',
    '    $interactiveUsers += $label',
    '  }',
    '}',
    '$uniqueSids = @($interactiveSids | Select-Object -Unique)',
    '$uniqueUsers = @($interactiveUsers | Select-Object -Unique)',
    '$mismatch = ($uniqueSids.Count -gt 0) -and ($uniqueSids -notcontains $currentSid)',
    '[PSCustomObject]@{ currentUser = $currentUser; currentSid = $currentSid; interactiveUsers = $uniqueUsers; interactiveSids = $uniqueSids; mismatch = $mismatch } | ConvertTo-Json -Compress',
  ].join('; '),
  applyMouseSettings: [
    '$ErrorActionPreference = "Stop"',
    '$props = Get-ItemProperty -Path "HKCU:\\Control Panel\\Mouse"',
    '$t1 = [int]$props.MouseThreshold1',
    '$t2 = [int]$props.MouseThreshold2',
    '$spd = [int]$props.MouseSpeed',
    'Add-Type -Namespace BoostDeck -Name MouseNative -MemberDefinition @"\n[System.Runtime.InteropServices.DllImport("user32.dll", SetLastError = true)]\npublic static extern bool SystemParametersInfo(uint uiAction, uint uiParam, int[] pvParam, uint fWinIni);\n"@',
    '$params = [int[]]@($t1, $t2, $spd)',
    '$ok = [BoostDeck.MouseNative]::SystemParametersInfo(0x0004, 0, $params, 0x0002)',
    'if (-not $ok) { throw "SystemParametersInfo(SPI_SETMOUSE) returned false." }',
    'Write-Output "SPI_SETMOUSE_OK"',
  ].join('\n'),
  createRestorePoint: [
    '$ErrorActionPreference = "Stop"',
    '$desc = $env:BOOSTDECK_RP_DESC',
    'if ([string]::IsNullOrWhiteSpace($desc)) { $desc = "BoostDeck Backup" }',
    'Checkpoint-Computer -Description $desc -RestorePointType "MODIFY_SETTINGS"',
    'Write-Output "RESTORE_POINT_OK"',
  ].join('\n'),
  listStartupItems: [
    '$ErrorActionPreference = "SilentlyContinue"',
    'function Get-ApprovedHex($hivePath, $name) {',
    '  if (-not (Test-Path $hivePath)) { return $null }',
    '  $item = Get-ItemProperty -Path $hivePath -Name $name -ErrorAction SilentlyContinue',
    '  if ($null -eq $item) { return $null }',
    '  $bytes = $item.$name',
    '  if ($bytes -is [byte[]]) { return ([System.BitConverter]::ToString($bytes) -replace "-", "").ToLower() }',
    '  return $null',
    '}',
    '$results = @()',
    '$runDefs = @(',
    '  @{ Hive="HKCU"; Sub="Software\\Microsoft\\Windows\\CurrentVersion\\Run"; AppSub="Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run"; Label="HKCU Run" },',
    '  @{ Hive="HKCU"; Sub="Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce"; AppSub="Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run"; Label="HKCU RunOnce" },',
    '  @{ Hive="HKLM"; Sub="Software\\Microsoft\\Windows\\CurrentVersion\\Run"; AppSub="Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run"; Label="HKLM Run" },',
    '  @{ Hive="HKLM"; Sub="Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce"; AppSub="Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run"; Label="HKLM RunOnce" },',
    '  @{ Hive="HKLM"; Sub="Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run"; AppSub="Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run32"; Label="HKLM Run (32-bit)" }',
    ')',
    'foreach ($def in $runDefs) {',
    '  $psPath = "$($def.Hive):\\$($def.Sub)"',
    '  $appPsPath = "$($def.Hive):\\$($def.AppSub)"',
    '  if (Test-Path $psPath) {',
    '    $props = Get-ItemProperty -Path $psPath',
    '    foreach ($prop in $props.PSObject.Properties) {',
    '      if ($prop.Name -like "PS*") { continue }',
    '      $cmd = [string]$prop.Value',
    '      $hex = Get-ApprovedHex $appPsPath $prop.Name',
    '      $enabled = $true',
    '      if ($hex -and $hex.Length -ge 2) { $b0 = [Convert]::ToByte($hex.Substring(0,2), 16); $enabled = (($b0 -band 1) -eq 0) }',
    '      $results += [PSCustomObject]@{ kind="registry"; hive=[string]$def.Hive; subKey=[string]$def.Sub; approvedSubKey=[string]$def.AppSub; valueName=[string]$prop.Name; name=[string]$prop.Name; command=$cmd; source=[string]$def.Label; enabled=[bool]$enabled; approvedHex=$hex }',
    '    }',
    '  }',
    '}',
    '$folderDefs = @(',
    '  @{ Hive="HKCU"; Dir=[Environment]::GetFolderPath("Startup"); AppSub="Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder"; Label="User Startup Folder" },',
    '  @{ Hive="HKLM"; Dir=[Environment]::GetFolderPath("CommonStartup"); AppSub="Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder"; Label="All Users Startup Folder" }',
    ')',
    'foreach ($fdef in $folderDefs) {',
    '  if ($fdef.Dir -and (Test-Path $fdef.Dir)) {',
    '    $appPsPath = "$($fdef.Hive):\\$($fdef.AppSub)"',
    '    Get-ChildItem -Path $fdef.Dir -File | Where-Object { $_.Name -ne "desktop.ini" } | ForEach-Object {',
    '      $hex = Get-ApprovedHex $appPsPath $_.Name',
    '      $enabled = $true',
    '      if ($hex -and $hex.Length -ge 2) { $b0 = [Convert]::ToByte($hex.Substring(0,2), 16); $enabled = (($b0 -band 1) -eq 0) }',
    '      $results += [PSCustomObject]@{ kind="folder"; hive=[string]$fdef.Hive; subKey=[string]$fdef.Dir; approvedSubKey=[string]$fdef.AppSub; valueName=[string]$_.Name; name=[string]([IO.Path]::GetFileNameWithoutExtension($_.Name)); command=[string]$_.FullName; source=[string]$fdef.Label; enabled=[bool]$enabled; approvedHex=$hex }',
    '    }',
    '  }',
    '}',
    'Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object { $_.TaskPath -notlike "\\Microsoft\\Windows\\*" -and ($_.Triggers | Where-Object { $_.CimClass.CimClassName -eq "MSFT_TaskLogonTrigger" }) } | ForEach-Object {',
    '  $enabled = ([string]$_.State -ne "Disabled")',
    '  $actionText = if ($_.Actions -and $_.Actions.Count -gt 0) { [string]$_.Actions[0].Execute } else { "" }',
    '  $results += [PSCustomObject]@{ kind="task"; hive="TASK"; subKey=[string]$_.TaskPath; approvedSubKey=""; valueName=[string]$_.TaskName; name=[string]$_.TaskName; publisher=[string]$_.Author; command=$actionText; source="Logon Task"; enabled=[bool]$enabled; approvedHex=$null }',
    '}',
    'ConvertTo-Json -InputObject @($results) -Compress -Depth 4',
  ].join('\n'),
  setScheduledTaskEnabled: [
    '$ErrorActionPreference = "Stop"',
    '$taskPath = $env:BOOSTDECK_TASK_PATH',
    '$taskName = $env:BOOSTDECK_TASK_NAME',
    '$enable = ($env:BOOSTDECK_TASK_ENABLED -eq "1")',
    'if ([string]::IsNullOrWhiteSpace($taskName) -or [string]::IsNullOrWhiteSpace($taskPath)) { throw "Task path and name are required." }',
    'if (-not $taskPath.StartsWith("\\") -or -not $taskPath.EndsWith("\\") -or $taskPath.Contains("..") -or $taskPath.ToLower().StartsWith("\\microsoft\\windows\\")) { throw "Protected or invalid scheduled task path." }',
    'if ($taskName -match "(?i)(defender|msmpeng|securityhealth|smartscreen|windowsupdate|vanguard|battleye|easyanticheat|anticheat)") { throw "Protected scheduled task name." }',
    'if ($enable) { Enable-ScheduledTask -TaskPath $taskPath -TaskName $taskName | Out-Null } else { Disable-ScheduledTask -TaskPath $taskPath -TaskName $taskName | Out-Null }',
    'Write-Output "TASK_OK"',
  ].join('\n'),
  listWindowsServices: [
    '$ErrorActionPreference = "SilentlyContinue"',
    '@(Get-CimInstance Win32_Service | Sort-Object DisplayName | Select-Object Name, DisplayName, State, StartMode, Description) | ConvertTo-Json -Compress -Depth 3',
  ].join('\n'),
  listProcessMeta: [
    '$ErrorActionPreference = "SilentlyContinue"',
    '@(Get-Process | ForEach-Object {',
    '  $prio = $null; try { $prio = [string]$_.PriorityClass } catch {}',
    '  $hasWin = $false; try { $hasWin = ($_.MainWindowHandle -ne [IntPtr]::Zero) } catch {}',
    '  $exePath = $null; try { $exePath = [string]$_.Path } catch {}',
    '  $startTicks = $null; try { $startTicks = $_.StartTime.ToUniversalTime().Ticks.ToString() } catch {}',
    '  [PSCustomObject]@{ pid=$_.Id; exe=($_.ProcessName + ".exe").ToLower(); path=$exePath; priorityClass=$prio; hasWindow=$hasWin; startTimeTicks=$startTicks }',
    '}) | ConvertTo-Json -Compress -Depth 3',
  ].join('\n'),
  setProcessPriority: [
    '$ErrorActionPreference = "Stop"',
    '$targetPid = [int]$env:BOOSTDECK_TARGET_PID',
    '$targetClass = $env:BOOSTDECK_PRIORITY_CLASS',
    '$expectedExe = $env:BOOSTDECK_EXPECTED_EXE',
    '$expectedPath = $env:BOOSTDECK_EXPECTED_PATH',
    '$expectedTicks = $env:BOOSTDECK_EXPECTED_START_TICKS',
    'if ($targetClass -notin @("BelowNormal", "Normal")) { throw "Unsupported priority class." }',
    '$proc = Get-Process -Id $targetPid -ErrorAction Stop',
    '$actualExe = ($proc.ProcessName + ".exe").ToLower()',
    '$actualPath = $null; try { $actualPath = [string]$proc.Path } catch {}',
    '$actualTicks = $null; try { $actualTicks = $proc.StartTime.ToUniversalTime().Ticks.ToString() } catch {}',
    'if ($expectedExe -and $actualExe -ne $expectedExe.ToLower()) { [PSCustomObject]@{ ok=$false; skipped=$true; reason="PID identity mismatch (executable name changed)" } | ConvertTo-Json -Compress; exit 0 }',
    'if ($expectedPath -and (-not $actualPath -or $actualPath.ToLower() -ne $expectedPath.ToLower())) { [PSCustomObject]@{ ok=$false; skipped=$true; reason="PID identity mismatch (executable path changed)" } | ConvertTo-Json -Compress; exit 0 }',
    'if ($expectedTicks -and $actualTicks -ne $expectedTicks) { [PSCustomObject]@{ ok=$false; skipped=$true; reason="PID identity mismatch (start time changed)" } | ConvertTo-Json -Compress; exit 0 }',
    '$prev = [string]$proc.PriorityClass',
    '$proc.PriorityClass = [System.Diagnostics.ProcessPriorityClass]::$targetClass',
    '[PSCustomObject]@{ ok=$true; skipped=$false; pid=$targetPid; previous=$prev; applied=$targetClass; executablePath=$actualPath; startTimeTicks=$actualTicks } | ConvertTo-Json -Compress',
  ].join('\n'),
  closeProcessGraceful: [
    '$ErrorActionPreference = "Stop"',
    '$targetPid = [int]$env:BOOSTDECK_TARGET_PID',
    '$waitMs = [int]$env:BOOSTDECK_WAIT_MS',
    '$expectedExe = $env:BOOSTDECK_EXPECTED_EXE',
    '$expectedPath = $env:BOOSTDECK_EXPECTED_PATH',
    '$expectedTicks = $env:BOOSTDECK_EXPECTED_START_TICKS',
    'if ($waitMs -lt 200 -or $waitMs -gt 10000) { $waitMs = 2500 }',
    '$proc = Get-Process -Id $targetPid -ErrorAction Stop',
    '$actualExe = ($proc.ProcessName + ".exe").ToLower()',
    '$exePath = $null; try { $exePath = [string]$proc.Path } catch {}',
    '$actualTicks = $null; try { $actualTicks = $proc.StartTime.ToUniversalTime().Ticks.ToString() } catch {}',
    'if ($expectedExe -and $actualExe -ne $expectedExe.ToLower()) { [PSCustomObject]@{ exited=$false; skipped=$true; reason="PID identity mismatch (executable name changed)" } | ConvertTo-Json -Compress; exit 0 }',
    'if ($expectedPath -and (-not $exePath -or $exePath.ToLower() -ne $expectedPath.ToLower())) { [PSCustomObject]@{ exited=$false; skipped=$true; reason="PID identity mismatch (executable path changed)" } | ConvertTo-Json -Compress; exit 0 }',
    'if ($expectedTicks -and $actualTicks -ne $expectedTicks) { [PSCustomObject]@{ exited=$false; skipped=$true; reason="PID identity mismatch (start time changed)" } | ConvertTo-Json -Compress; exit 0 }',
    '$prevPrio = $null; try { $prevPrio = [string]$proc.PriorityClass } catch {}',
    '$sent = $false; try { $sent = [bool]$proc.CloseMainWindow() } catch {}',
    '$exited = $false',
    'if ($sent) { $exited = [bool]$proc.WaitForExit($waitMs) }',
    '[PSCustomObject]@{ exited=$exited; skipped=$false; hadWindow=$sent; previousPriority=$prevPrio; executablePath=$exePath; startTimeTicks=$actualTicks } | ConvertTo-Json -Compress',
  ].join('\n'),
  forceCloseProcess: [
    '$ErrorActionPreference = "Stop"',
    '$targetPid = [int]$env:BOOSTDECK_TARGET_PID',
    '$expectedExe = $env:BOOSTDECK_EXPECTED_EXE',
    '$expectedPath = $env:BOOSTDECK_EXPECTED_PATH',
    '$expectedTicks = $env:BOOSTDECK_EXPECTED_START_TICKS',
    '$proc = Get-Process -Id $targetPid -ErrorAction Stop',
    '$actualExe = ($proc.ProcessName + ".exe").ToLower()',
    '$exePath = $null; try { $exePath = [string]$proc.Path } catch {}',
    '$actualTicks = $null; try { $actualTicks = $proc.StartTime.ToUniversalTime().Ticks.ToString() } catch {}',
    'if ($expectedExe -and $actualExe -ne $expectedExe.ToLower()) { [PSCustomObject]@{ exited=$false; skipped=$true; reason="PID identity mismatch (executable name changed)" } | ConvertTo-Json -Compress; exit 0 }',
    'if ($expectedPath -and (-not $exePath -or $exePath.ToLower() -ne $expectedPath.ToLower())) { [PSCustomObject]@{ exited=$false; skipped=$true; reason="PID identity mismatch (executable path changed)" } | ConvertTo-Json -Compress; exit 0 }',
    'if ($expectedTicks -and $actualTicks -ne $expectedTicks) { [PSCustomObject]@{ exited=$false; skipped=$true; reason="PID identity mismatch (start time changed)" } | ConvertTo-Json -Compress; exit 0 }',
    '$prevPrio = $null; try { $prevPrio = [string]$proc.PriorityClass } catch {}',
    'Stop-Process -Id $targetPid -Force -ErrorAction Stop',
    '[PSCustomObject]@{ exited=$true; skipped=$false; previousPriority=$prevPrio; executablePath=$exePath; startTimeTicks=$actualTicks } | ConvertTo-Json -Compress',
  ].join('\n'),
  relaunchApp: [
    '$ErrorActionPreference = "Stop"',
    '$exe = $env:BOOSTDECK_RELAUNCH_EXE',
    'if ([string]::IsNullOrWhiteSpace($exe) -or -not $exe.ToLower().EndsWith(".exe")) { throw "Invalid executable path." }',
    'if ($exe -match \'["\\r\\n\\0]\' -or $exe.Contains("..")) { throw "Executable path contains disallowed characters." }',
    'if (-not [IO.File]::Exists($exe)) { throw "Executable no longer exists." }',
    '$item = Get-Item -LiteralPath $exe -ErrorAction Stop',
    'if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Refusing to launch symbolic link or reparse point." }',
    '$dir = Split-Path -Parent $exe',
    '$isElevated = [bool]([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)',
    'if ($isElevated) {',
    '  $launched = $false',
    '  try {',
    '    $shellApp = New-Object -ComObject Shell.Application',
    '    $desktop = $shellApp.Windows().FindWindowSW(0, 0, 8, [ref]0, 1)',
    '    if ($desktop -and $desktop.Document -and $desktop.Document.Application) {',
    '      $desktop.Document.Application.ShellExecute($exe, "", $dir, "open", 1)',
    '      $launched = $true',
    '    }',
    '  } catch {}',
    '  if (-not $launched) {',
    '    $explorer = Join-Path $env:WINDIR "explorer.exe"',
    "    Start-Process -FilePath $explorer -ArgumentList ('\"' + $exe + '\"') | Out-Null",
    '  }',
    '  Write-Output "RELAUNCH_STANDARD_EXPLORER_OK"',
    '} else {',
    '  Start-Process -FilePath $exe -WorkingDirectory $dir | Out-Null',
    '  Write-Output "RELAUNCH_STANDARD_DIRECT_OK"',
    '}',
  ].join('\n'),
  trimProcessWorkingSet: [
    '$ErrorActionPreference = "Stop"',
    '$targetPid = [int]$env:BOOSTDECK_TARGET_PID',
    '$expectedExe = $env:BOOSTDECK_EXPECTED_EXE',
    '$expectedPath = $env:BOOSTDECK_EXPECTED_PATH',
    '$expectedTicks = $env:BOOSTDECK_EXPECTED_START_TICKS',
    '$proc = Get-Process -Id $targetPid -ErrorAction Stop',
    '$actualExe = ($proc.ProcessName + ".exe").ToLower()',
    '$actualPath = $null; try { $actualPath = [string]$proc.Path } catch {}',
    '$actualTicks = $null; try { $actualTicks = $proc.StartTime.ToUniversalTime().Ticks.ToString() } catch {}',
    'if ($expectedExe -and $actualExe -ne $expectedExe.ToLower()) { [PSCustomObject]@{ ok=$false; skipped=$true; reason="PID identity mismatch (executable name changed)" } | ConvertTo-Json -Compress; exit 0 }',
    'if ($expectedPath -and (-not $actualPath -or $actualPath.ToLower() -ne $expectedPath.ToLower())) { [PSCustomObject]@{ ok=$false; skipped=$true; reason="PID identity mismatch (executable path changed)" } | ConvertTo-Json -Compress; exit 0 }',
    'if ($expectedTicks -and $actualTicks -ne $expectedTicks) { [PSCustomObject]@{ ok=$false; skipped=$true; reason="PID identity mismatch (start time changed)" } | ConvertTo-Json -Compress; exit 0 }',
    'Add-Type -Namespace BoostDeck -Name MemNative -MemberDefinition @"\n[System.Runtime.InteropServices.DllImport("psapi.dll", SetLastError = true)]\npublic static extern bool EmptyWorkingSet(System.IntPtr hProcess);\n"@',
    '$before = [long]$proc.WorkingSet64',
    '$ok = [BoostDeck.MemNative]::EmptyWorkingSet($proc.Handle)',
    '$proc.Refresh()',
    '$after = [long]$proc.WorkingSet64',
    '[PSCustomObject]@{ ok=[bool]$ok; skipped=$false; pid=$targetPid; beforeBytes=$before; afterBytes=$after } | ConvertTo-Json -Compress',
  ].join('\n'),
  listXboxPackages: [
    '$ErrorActionPreference = "SilentlyContinue"',
    '$pkgs = @(Get-AppxPackage -PackageTypeFilter Main | Where-Object { $_.InstallLocation -and (($_.InstallLocation -match "(?i)\\\\XboxGames\\\\") -or ($_.SignatureKind -eq "Store")) } | ForEach-Object {',
    '  $isXboxDir = ($_.InstallLocation -match "(?i)\\\\XboxGames\\\\")',
    '  [PSCustomObject]@{ name=[string]$_.Name; packageFamilyName=[string]$_.PackageFamilyName; packageFullName=[string]$_.PackageFullName; installLocation=[string]$_.InstallLocation; publisher=[string]$_.Publisher; isXboxFolder=[bool]$isXboxDir }',
    '})',
    'ConvertTo-Json -InputObject @($pkgs) -Compress -Depth 3',
  ].join('\n'),
  launchStandardExe: [
    '$ErrorActionPreference = "Stop"',
    '$exe = $env:BOOSTDECK_LAUNCH_EXE',
    '$dir = $env:BOOSTDECK_LAUNCH_DIR',
    '$argText = $env:BOOSTDECK_LAUNCH_ARGS',
    'if ([string]::IsNullOrWhiteSpace($exe) -or -not $exe.ToLower().EndsWith(".exe")) { throw "Invalid executable path." }',
    'if ($exe -match \'["\\r\\n\\0]\') { throw "Executable path contains disallowed characters." }',
    'if (-not [IO.File]::Exists($exe)) { throw "Executable not found." }',
    'if ([string]::IsNullOrWhiteSpace($dir) -or -not [IO.Directory]::Exists($dir)) { $dir = Split-Path -Parent $exe }',
    'if ($argText -and $argText -match \'[;&|`$<>\\r\\n\\0]\') { throw "Launch arguments contain disallowed characters." }',
    '$isElevated = [bool]([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)',
    'if ($isElevated) {',
    '  $launched = $false',
    '  try {',
    '    $shellApp = New-Object -ComObject Shell.Application',
    '    $desktop = $shellApp.Windows().FindWindowSW(0, 0, 8, [ref]0, 1)',
    '    if ($desktop -and $desktop.Document -and $desktop.Document.Application) {',
    '      $desktop.Document.Application.ShellExecute($exe, [string]$argText, $dir, "open", 1)',
    '      $launched = $true',
    '    }',
    '  } catch {}',
    '  if (-not $launched) {',
    '    if (-not [string]::IsNullOrWhiteSpace($argText)) { throw "Cannot safely pass launch arguments through explorer.exe fallback when elevated." }',
    '    $explorer = Join-Path $env:WINDIR "explorer.exe"',
    "    Start-Process -FilePath $explorer -ArgumentList ('\"' + $exe + '\"') | Out-Null",
    '  }',
    '  Write-Output "LAUNCH_STANDARD_EXPLORER_OK"',
    '} else {',
    '  if (-not [string]::IsNullOrWhiteSpace($argText)) {',
    '    Start-Process -FilePath $exe -WorkingDirectory $dir -ArgumentList $argText | Out-Null',
    '  } else {',
    '    Start-Process -FilePath $exe -WorkingDirectory $dir | Out-Null',
    '  }',
    '  Write-Output "LAUNCH_STANDARD_DIRECT_OK"',
    '}',
  ].join('\n'),
  setGameProcessPriority: [
    '$ErrorActionPreference = "Stop"',
    '$targetPid = [int]$env:BOOSTDECK_TARGET_PID',
    '$targetClass = $env:BOOSTDECK_PRIORITY_CLASS',
    '$expectedExe = $env:BOOSTDECK_EXPECTED_EXE',
    '$expectedPath = $env:BOOSTDECK_EXPECTED_PATH',
    '$expectedTicks = $env:BOOSTDECK_EXPECTED_START_TICKS',
    'if ($targetClass -notin @("Normal", "AboveNormal", "High")) { throw "Unsupported game priority class (Realtime is forbidden)." }',
    '$proc = Get-Process -Id $targetPid -ErrorAction Stop',
    '$actualExe = ($proc.ProcessName + ".exe").ToLower()',
    '$actualPath = $null; try { $actualPath = [string]$proc.Path } catch {}',
    '$actualTicks = $null; try { $actualTicks = $proc.StartTime.ToUniversalTime().Ticks.ToString() } catch {}',
    'if ($expectedExe -and $actualExe -ne $expectedExe.ToLower()) { [PSCustomObject]@{ ok=$false; skipped=$true; reason="PID identity mismatch (executable name changed)" } | ConvertTo-Json -Compress; exit 0 }',
    'if ($expectedPath -and (-not $actualPath -or $actualPath.ToLower() -ne $expectedPath.ToLower())) { [PSCustomObject]@{ ok=$false; skipped=$true; reason="PID identity mismatch (executable path changed)" } | ConvertTo-Json -Compress; exit 0 }',
    'if ($expectedTicks -and $actualTicks -ne $expectedTicks) { [PSCustomObject]@{ ok=$false; skipped=$true; reason="PID identity mismatch (start time changed)" } | ConvertTo-Json -Compress; exit 0 }',
    '$prev = [string]$proc.PriorityClass',
    '$proc.PriorityClass = [System.Diagnostics.ProcessPriorityClass]::$targetClass',
    '[PSCustomObject]@{ ok=$true; skipped=$false; pid=$targetPid; previous=$prev; applied=$targetClass; executablePath=$actualPath; startTimeTicks=$actualTicks } | ConvertTo-Json -Compress',
  ].join('\n'),
  listIfeoPerfOptions: [
    '$ErrorActionPreference = "SilentlyContinue"',
    '$base = "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options"',
    '$wowBase = "HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options"',
    '$results = @()',
    'if (Test-Path $base) {',
    '  Get-ChildItem -Path $base -ErrorAction SilentlyContinue | ForEach-Object {',
    '    $exe = $_.PSChildName',
    '    $perfPath = Join-Path $_.PSPath "PerfOptions"',
    '    if (Test-Path $perfPath) {',
    '      $perf = Get-ItemProperty -Path $perfPath -Name "CpuPriorityClass" -ErrorAction SilentlyContinue',
    '      if ($null -ne $perf -and $null -ne $perf.CpuPriorityClass) {',
    '        $parentProps = Get-ItemProperty -Path $_.PSPath -ErrorAction SilentlyContinue',
    '        $hasDbg = ($null -ne $parentProps -and $null -ne $parentProps.Debugger)',
    '        if (-not $hasDbg) {',
    '          $wowParent = Join-Path $wowBase $exe',
    '          if (Test-Path $wowParent) {',
    '            $wp = Get-ItemProperty -Path $wowParent -ErrorAction SilentlyContinue',
    '            if ($null -ne $wp -and $null -ne $wp.Debugger) { $hasDbg = $true }',
    '          }',
    '        }',
    '        $results += [PSCustomObject]@{ exeName=[string]$exe; cpuPriorityClass=[int]$perf.CpuPriorityClass; hasDebugger=[bool]$hasDbg }',
    '      }',
    '    }',
    '  }',
    '}',
    'ConvertTo-Json -InputObject @($results) -Compress -Depth 3',
  ].join('\n'),
  checkIfeoKeyState: [
    '$ErrorActionPreference = "SilentlyContinue"',
    '$exe = $env:BOOSTDECK_IFEO_EXE',
    'if ([string]::IsNullOrWhiteSpace($exe) -or $exe -notmatch "^[A-Za-z0-9][A-Za-z0-9._ -]{0,63}\\.exe$" -or $exe.Contains("..")) { throw "Invalid exe name." }',
    '$exeKey = "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\$exe"',
    '$wowKey = "HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\$exe"',
    '$perfKey = "$exeKey\\PerfOptions"',
    '$parentExists = Test-Path $exeKey',
    '$perfExists = Test-Path $perfKey',
    '$hasDbg = $false',
    'if ($parentExists) {',
    '  $p = Get-ItemProperty -Path $exeKey -Name "Debugger" -ErrorAction SilentlyContinue',
    '  if ($null -ne $p -and $null -ne $p.Debugger) { $hasDbg = $true }',
    '}',
    'if (-not $hasDbg -and (Test-Path $wowKey)) {',
    '  $wp = Get-ItemProperty -Path $wowKey -Name "Debugger" -ErrorAction SilentlyContinue',
    '  if ($null -ne $wp -and $null -ne $wp.Debugger) { $hasDbg = $true }',
    '}',
    '$perfVal = $null',
    'if ($perfExists) {',
    '  $pv = Get-ItemProperty -Path $perfKey -Name "CpuPriorityClass" -ErrorAction SilentlyContinue',
    '  if ($null -ne $pv -and $null -ne $pv.CpuPriorityClass) { $perfVal = [int]$pv.CpuPriorityClass }',
    '}',
    '[PSCustomObject]@{ parentExists=[bool]$parentExists; perfExists=[bool]$perfExists; hasDebugger=[bool]$hasDbg; cpuPriorityClass=$perfVal } | ConvertTo-Json -Compress',
  ].join('\n'),
  pruneEmptyIfeoKeys: [
    '$ErrorActionPreference = "Stop"',
    '$exe = $env:BOOSTDECK_IFEO_EXE',
    '$allowParentDelete = ($env:BOOSTDECK_DELETE_PARENT_IF_EMPTY -eq "1")',
    'if ([string]::IsNullOrWhiteSpace($exe) -or $exe -notmatch "^[A-Za-z0-9][A-Za-z0-9._ -]{0,63}\\.exe$" -or $exe.Contains("..")) { throw "Invalid exe name." }',
    '$exeKey = "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\$exe"',
    '$perfKey = "$exeKey\\PerfOptions"',
    '$deletedPerf = $false',
    '$deletedParent = $false',
    'if (Test-Path $perfKey) {',
    '  $k = Get-Item -LiteralPath $perfKey',
    '  if ($k.ValueCount -eq 0 -and $k.SubKeyCount -eq 0) { Remove-Item -LiteralPath $perfKey -ErrorAction Stop; $deletedPerf = $true }',
    '}',
    'if ($allowParentDelete -and (Test-Path $exeKey)) {',
    '  $pk = Get-Item -LiteralPath $exeKey',
    '  if ($pk.ValueCount -eq 0 -and $pk.SubKeyCount -eq 0) { Remove-Item -LiteralPath $exeKey -ErrorAction Stop; $deletedParent = $true }',
    '}',
    '[PSCustomObject]@{ deletedPerf=$deletedPerf; deletedParent=$deletedParent } | ConvertTo-Json -Compress',
  ].join('\n'),
  getActiveTcpConnections: [
    '$ErrorActionPreference = "SilentlyContinue"',
    '$targetPid = [int]$env:BOOSTDECK_TARGET_PID',
    'if ($targetPid -le 0) { "[]"; exit 0 }',
    '$conns = @(Get-NetTCPConnection -OwningProcess $targetPid -State Established,Listen -ErrorAction SilentlyContinue | ForEach-Object {',
    '  [PSCustomObject]@{ localAddress=[string]$_.LocalAddress; localPort=[int]$_.LocalPort; remoteAddress=[string]$_.RemoteAddress; remotePort=[int]$_.RemotePort; state=[string]$_.State }',
    '})',
    'ConvertTo-Json -InputObject @($conns) -Compress -Depth 3',
  ].join('\n'),
  getHealthTelemetry: [
    '$ErrorActionPreference = "SilentlyContinue"',
    '$gpus = @(Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | ForEach-Object {',
    '  $dateStr = $null; if ($_.DriverDate) { try { $dateStr = $_.DriverDate.ToUniversalTime().ToString("o") } catch {} }',
    '  [PSCustomObject]@{ name=[string]$_.Name; driverVersion=[string]$_.DriverVersion; driverDateIso=$dateStr }',
    '})',
    '$tempC = $null',
    'try {',
    '  $tz = Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop | Select-Object -First 1',
    '  if ($tz -and $tz.CurrentTemperature -gt 2000) { $tempC = [math]::Round(($tz.CurrentTemperature / 10.0) - 273.15, 1) }',
    '} catch { $tempC = $null }',
    '[PSCustomObject]@{ gpus=$gpus; thermalTempC=$tempC } | ConvertTo-Json -Compress -Depth 4',
  ].join('\n'),
  ensureAdminStateDirAcl: [
    '$ErrorActionPreference = "Stop"',
    '$dir = Join-Path $env:ProgramData "BoostDeck"',
    'if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }',
    '$item = Get-Item -LiteralPath $dir -ErrorAction Stop',
    'if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Privileged state directory must not be a reparse point." }',
    '$acl = Get-Acl -LiteralPath $dir',
    '$acl.SetAccessRuleProtection($true, $false)',
    '$acl.Access | ForEach-Object { [void]$acl.RemoveAccessRule($_) }',
    '$inherit = [System.Security.AccessControl.InheritanceFlags]"ContainerInherit,ObjectInherit"',
    '$prop = [System.Security.AccessControl.PropagationFlags]::None',
    '$sysSid = New-Object System.Security.Principal.SecurityIdentifier("S-1-5-18")',
    '$admSid = New-Object System.Security.Principal.SecurityIdentifier("S-1-5-32-544")',
    '$usrSid = New-Object System.Security.Principal.SecurityIdentifier("S-1-5-32-545")',
    '$acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($sysSid, "FullControl", $inherit, $prop, "Allow")))',
    '$acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($admSid, "FullControl", $inherit, $prop, "Allow")))',
    '$acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($usrSid, "ReadAndExecute", $inherit, $prop, "Allow")))',
    'Set-Acl -LiteralPath $dir -AclObject $acl',
    'Write-Output "ACL_OK"',
  ].join('\n'),
  relaunchSelfElevated: [
    '$ErrorActionPreference = "Stop"',
    '$exe = $env:BOOSTDECK_SELF_EXE',
    'if ([string]::IsNullOrWhiteSpace($exe) -or -not $exe.ToLower().EndsWith(".exe")) { throw "Invalid executable path." }',
    'if ($exe -match \'["\\r\\n\\0]\' -or $exe.Contains("..")) { throw "Executable path contains disallowed characters." }',
    'if (-not [IO.File]::Exists($exe)) { throw "Executable not found." }',
    '$resolved = [IO.Path]::GetFullPath($exe)',
    '$tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd("\\") + "\\"',
    'if ($resolved.StartsWith($tempRoot, [StringComparison]::OrdinalIgnoreCase)) { throw "Refusing to elevate an executable inside the temp directory." }',
    '$item = Get-Item -LiteralPath $resolved -ErrorAction Stop',
    'if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Refusing to elevate a symbolic link or reparse point." }',
    'Start-Process -FilePath $resolved -ArgumentList "--elevated-attempted" -Verb RunAs | Out-Null',
    'Write-Output "ELEVATE_OK"',
  ].join('\n'),
} as const;

export type InternalPowerShellScriptKey = keyof typeof INTERNAL_POWERSHELL_SCRIPTS;

const ALLOWED_EXES = new Set([
  'reg.exe',
  'powercfg.exe',
  'net.exe',
  'powershell.exe',
  'ping.exe',
  'ipconfig.exe',
  'netsh.exe',
]);
const SAFE_HOST_RE =
  /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*|[0-9a-fA-F:]{2,45})$/;
const ALLOWED_PS_SCRIPTS = new Set<string>(Object.values(INTERNAL_POWERSHELL_SCRIPTS));
const SHELL_META_RE = /[;&|><`$\n\r\0]/;
const ALLOWED_ENV_KEYS = new Set([
  'BOOSTDECK_RP_DESC',
  'BOOSTDECK_TASK_PATH',
  'BOOSTDECK_TASK_NAME',
  'BOOSTDECK_TASK_ENABLED',
  'BOOSTDECK_TARGET_PID',
  'BOOSTDECK_PRIORITY_CLASS',
  'BOOSTDECK_WAIT_MS',
  'BOOSTDECK_RELAUNCH_EXE',
  'BOOSTDECK_EXPECTED_EXE',
  'BOOSTDECK_EXPECTED_PATH',
  'BOOSTDECK_EXPECTED_START_TICKS',
  'BOOSTDECK_LAUNCH_EXE',
  'BOOSTDECK_LAUNCH_DIR',
  'BOOSTDECK_LAUNCH_ARGS',
  'BOOSTDECK_IFEO_EXE',
  'BOOSTDECK_DELETE_PARENT_IF_EMPTY',
  'BOOSTDECK_SELF_EXE',
]);

const REG_RESERVED_DEVICE_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

function isCleanRegKeyPath(hiveKey: string): boolean {
  if (!hiveKey || hiveKey.includes('/') || /[\r\n\0]/.test(hiveKey)) return false;
  if (/\\$/.test(hiveKey) || hiveKey !== hiveKey.trim()) return false;
  const segments = hiveKey.split('\\');
  if (
    segments.some(
      (seg) =>
        seg.length === 0 || seg === '.' || seg === '..' || seg !== seg.trim() || seg.endsWith('.'),
    )
  ) {
    return false;
  }
  return /^HK(?:CU|LM)$/i.test(segments[0]);
}

function isSafeRegValueName(valueName: string): boolean {
  if (!valueName || /[\r\n\0]/.test(valueName)) return false;
  if (valueName.startsWith('/') || valueName.startsWith('-')) return false;
  return true;
}

function isValidRegWriteOperation(
  op: 'add' | 'delete',
  hiveKey: string,
  valueName: string,
  regType?: string,
  regData?: string,
): boolean {
  if (!isCleanRegKeyPath(hiveKey) || !isSafeRegValueName(valueName)) return false;
  const lowerKey = hiveKey.toLowerCase();
  const lowerVal = valueName.toLowerCase();
  const upperType = regType?.toUpperCase();

  const matchDwordRange = (allowed: readonly string[]): boolean => {
    if (op === 'delete') return true;
    return upperType === 'REG_DWORD' && regData !== undefined && allowed.includes(regData);
  };

  if (lowerKey === 'hkcu\\software\\microsoft\\gamebar') {
    if (lowerVal === 'autogamemodeenabled' || lowerVal === 'usenexusforgamebarenabled') {
      return matchDwordRange(['0', '1']);
    }
    return false;
  }
  if (lowerKey === 'hkcu\\control panel\\mouse') {
    if (lowerVal === 'mousespeed') {
      if (op === 'delete') return true;
      return upperType === 'REG_SZ' && (regData === '0' || regData === '1' || regData === '2');
    }
    if (lowerVal === 'mousethreshold1' || lowerVal === 'mousethreshold2') {
      if (op === 'delete') return true;
      return (
        upperType === 'REG_SZ' &&
        regData !== undefined &&
        /^\d{1,3}$/.test(regData) &&
        Number(regData) >= 0 &&
        Number(regData) <= 100
      );
    }
    return false;
  }
  if (lowerKey === 'hkcu\\software\\microsoft\\windows\\currentversion\\notifications\\settings') {
    return lowerVal === 'noc_global_setting_toasts_enabled' && matchDwordRange(['0', '1']);
  }
  if (lowerKey === 'hkcu\\system\\gameconfigstore') {
    return lowerVal === 'gamedvr_enabled' && matchDwordRange(['0', '1']);
  }
  if (lowerKey === 'hkcu\\software\\microsoft\\windows\\currentversion\\gamedvr') {
    return lowerVal === 'appcaptureenabled' && matchDwordRange(['0', '1']);
  }
  if (lowerKey === 'hklm\\system\\currentcontrolset\\control\\graphicsdrivers') {
    return lowerVal === 'hwschmode' && matchDwordRange(['1', '2']);
  }
  if (
    lowerKey ===
      'hkcu\\software\\microsoft\\windows\\currentversion\\explorer\\startupapproved\\run' ||
    lowerKey ===
      'hkcu\\software\\microsoft\\windows\\currentversion\\explorer\\startupapproved\\run32' ||
    lowerKey ===
      'hkcu\\software\\microsoft\\windows\\currentversion\\explorer\\startupapproved\\startupfolder' ||
    lowerKey ===
      'hklm\\software\\microsoft\\windows\\currentversion\\explorer\\startupapproved\\run' ||
    lowerKey ===
      'hklm\\software\\microsoft\\windows\\currentversion\\explorer\\startupapproved\\run32' ||
    lowerKey ===
      'hklm\\software\\microsoft\\windows\\currentversion\\explorer\\startupapproved\\startupfolder'
  ) {
    if (op === 'delete') return true;
    return (
      upperType === 'REG_BINARY' &&
      regData !== undefined &&
      regData.length >= 2 &&
      regData.length <= 64 &&
      regData.length % 2 === 0 &&
      /^[0-9a-f]+$/i.test(regData)
    );
  }
  const ifeoPrefix =
    'hklm\\software\\microsoft\\windows nt\\currentversion\\image file execution options\\';
  if (lowerKey.startsWith(ifeoPrefix) && lowerKey.endsWith('\\perfoptions')) {
    const exeName = lowerKey.slice(ifeoPrefix.length, -'\\perfoptions'.length);
    if (
      exeName.includes('\\') ||
      !/^[a-z0-9][a-z0-9._ -]{0,63}\.exe$/.test(exeName) ||
      exeName.includes('..') ||
      REG_RESERVED_DEVICE_RE.test(exeName)
    ) {
      return false;
    }
    return lowerVal === 'cpupriorityclass' && matchDwordRange(['2', '3', '6']);
  }
  if (
    lowerKey === 'hkcu\\software\\microsoft\\windows nt\\currentversion\\appcompatflags\\layers'
  ) {
    if (!lowerVal.endsWith('.exe')) return false;
    if (op === 'delete') return true;
    return (
      upperType === 'REG_SZ' && regData !== undefined && /^[~ A-Za-z0-9_.-]{1,256}$/.test(regData)
    );
  }
  if (lowerKey === 'hkcu\\software\\microsoft\\directx\\usergpupreferences') {
    if (!lowerVal.endsWith('.exe')) return false;
    if (op === 'delete') return true;
    return (
      upperType === 'REG_SZ' && regData !== undefined && /^[A-Za-z0-9_=;.: -]{1,256}$/.test(regData)
    );
  }
  return false;
}

export class ExecSecurityError extends Error {
  readonly command: string;

  constructor(message: string, command: string) {
    super(message);
    this.name = 'ExecSecurityError';
    this.command = command;
  }
}

export class ExecCommandError extends Error {
  readonly command: string;
  readonly args: readonly string[];
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;

  constructor(
    message: string,
    info: {
      command: string;
      args: readonly string[];
      exitCode: number | null;
      stdout: string;
      stderr: string;
      timedOut: boolean;
    },
  ) {
    super(message);
    this.name = 'ExecCommandError';
    this.command = info.command;
    this.args = info.args;
    this.exitCode = info.exitCode;
    this.stdout = info.stdout;
    this.stderr = info.stderr;
    this.timedOut = info.timedOut;
  }
}

export interface ExecOptions {
  timeoutMs?: number;
  windowsHide?: boolean;
  cwd?: string;
  maxBufferBytes?: number;
  allowNonZeroExit?: boolean;
  dryRun?: boolean;
  /** Restricted extra environment variables passed to constant internal scripts. */
  env?: Record<string, string>;
}

export interface ExecResult {
  command: string;
  args: readonly string[];
  stdout: string;
  stderr: string;
  exitCode: number;
  dryRun: boolean;
  durationMs: number;
}

export interface DryRunEntry {
  timestamp: string;
  command: string;
  args: readonly string[];
}

export type ExecRunner = (
  command: string,
  args: readonly string[],
  options?: ExecOptions,
) => Promise<ExecResult>;

const dryRunLog: DryRunEntry[] = [];

export function isDryRun(): boolean {
  return process.env.BOOSTDECK_DRY_RUN === '1';
}

export function getDryRunLog(): readonly DryRunEntry[] {
  return [...dryRunLog];
}

export function clearDryRunLog(): void {
  dryRunLog.length = 0;
}

function validateInvocation(command: string, args: readonly string[]): string {
  if (typeof command !== 'string' || command.length === 0) {
    throw new ExecSecurityError('Command must be a non-empty string.', String(command));
  }
  if (/\s/.test(command) || SHELL_META_RE.test(command)) {
    throw new ExecSecurityError(
      `Command contains disallowed whitespace or shell characters: ${command}`,
      command,
    );
  }
  // Reject directory paths or path traversal; require exact bare executable name.
  if (command.includes('/') || command.includes('\\') || path.basename(command) !== command) {
    throw new ExecSecurityError(
      `Only bare allowlisted executable names are permitted: ${command}`,
      command,
    );
  }

  const normalizedExe = command.toLowerCase();
  if (!ALLOWED_EXES.has(normalizedExe)) {
    throw new ExecSecurityError(`Executable is not allowlisted: ${command}`, command);
  }

  if (!Array.isArray(args)) {
    throw new ExecSecurityError('Command arguments must be passed as an array.', command);
  }
  for (const arg of args) {
    if (typeof arg !== 'string') {
      throw new ExecSecurityError('Every command argument must be a string.', command);
    }
    if (arg.includes('\0')) {
      throw new ExecSecurityError('Command arguments must not contain NUL bytes.', command);
    }
  }

  if (normalizedExe === 'powershell.exe') {
    const isFixedCall =
      args.length === 4 &&
      args[0] === '-NoProfile' &&
      args[1] === '-NonInteractive' &&
      args[2] === '-Command' &&
      ALLOWED_PS_SCRIPTS.has(args[3]);
    if (!isFixedCall) {
      throw new ExecSecurityError(
        'powershell.exe may only run registered constant internal scripts.',
        command,
      );
    }
  }

  if (normalizedExe === 'ping.exe') {
    const countOk = args.length === 5 && args[0] === '-n' && /^([1-9]|10)$/.test(args[1]);
    const timeoutOk =
      args.length === 5 &&
      args[2] === '-w' &&
      /^\d{3,4}$/.test(args[3]) &&
      Number(args[3]) >= 200 &&
      Number(args[3]) <= 5000;
    const host = args[4] ?? '';
    const hostOk =
      host.length > 0 &&
      host.length <= 253 &&
      !host.startsWith('-') &&
      !SHELL_META_RE.test(host) &&
      SAFE_HOST_RE.test(host);
    if (!countOk || !timeoutOk || !hostOk) {
      throw new ExecSecurityError(
        'ping.exe only permits fixed arguments: -n <1..10> -w <200..5000> <host>.',
        command,
      );
    }
  }

  if (normalizedExe === 'ipconfig.exe') {
    if (args.length !== 1 || args[0] !== '/flushdns') {
      throw new ExecSecurityError('ipconfig.exe only permits /flushdns.', command);
    }
  }

  if (normalizedExe === 'netsh.exe') {
    if (args.length !== 2 || args[0] !== 'winsock' || args[1] !== 'reset') {
      throw new ExecSecurityError('netsh.exe only permits "winsock reset".', command);
    }
  }

  if (normalizedExe === 'net.exe') {
    if (args.length !== 1 || args[0] !== 'session') {
      throw new ExecSecurityError('net.exe only permits "session".', command);
    }
  }

  if (normalizedExe === 'powercfg.exe') {
    const isList = args.length === 1 && args[0] === '/list';
    const isSetActive =
      args.length === 2 &&
      args[0] === '/setactive' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(args[1]);
    if (!isList && !isSetActive) {
      throw new ExecSecurityError(
        'powercfg.exe only permits "/list" or "/setactive <GUID>".',
        command,
      );
    }
  }

  if (normalizedExe === 'reg.exe') {
    const op = args[0];
    const hiveKey = args[1] ?? '';
    const cleanKey = isCleanRegKeyPath(hiveKey);
    const isQuery =
      cleanKey &&
      op === 'query' &&
      (args.length === 2 ||
        (args.length === 3 && args[2] === '/s') ||
        (args.length === 4 &&
          args[2] === '/v' &&
          isSafeRegValueName(args[3]) &&
          !/\s\/[a-z]/i.test(args[3])));
    const isDelete =
      cleanKey &&
      op === 'delete' &&
      args.length === 5 &&
      args[2] === '/v' &&
      args[4] === '/f' &&
      isValidRegWriteOperation('delete', hiveKey, args[3]);
    const isAdd =
      cleanKey &&
      op === 'add' &&
      args.length === 9 &&
      args[2] === '/v' &&
      args[4] === '/t' &&
      /^REG_(?:SZ|EXPAND_SZ|DWORD|QWORD|BINARY)$/i.test(args[5]) &&
      args[6] === '/d' &&
      args[8] === '/f' &&
      isValidRegWriteOperation('add', hiveKey, args[3], args[5], args[7]);
    if (!isQuery && !isDelete && !isAdd) {
      throw new ExecSecurityError('reg.exe arguments do not match allowlisted shape.', command);
    }
  }

  return normalizedExe;
}

function buildSafeEnv(extra?: Record<string, string>): NodeJS.ProcessEnv | undefined {
  if (!extra) return undefined;
  const merged: NodeJS.ProcessEnv = { ...process.env };
  for (const [key, value] of Object.entries(extra)) {
    if (!ALLOWED_ENV_KEYS.has(key)) {
      throw new ExecSecurityError(`Disallowed environment variable override: ${key}`, key);
    }
    if (typeof value !== 'string' || value.includes('\0')) {
      throw new ExecSecurityError(`Invalid value for environment variable: ${key}`, key);
    }
    merged[key] = value;
  }
  return merged;
}

export async function runExec(
  command: string,
  args: readonly string[],
  options: ExecOptions = {},
): Promise<ExecResult> {
  const normalizedExe = validateInvocation(command, args);
  const safeEnv = buildSafeEnv(options.env);
  const dryRun = options.dryRun ?? isDryRun();
  const startedAt = Date.now();

  if (dryRun) {
    dryRunLog.push({
      timestamp: new Date().toISOString(),
      command: normalizedExe,
      args: [...args],
    });
    return {
      command: normalizedExe,
      args: [...args],
      stdout: '',
      stderr: '',
      exitCode: 0,
      dryRun: true,
      durationMs: Date.now() - startedAt,
    };
  }

  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxBufferBytes = options.maxBufferBytes ?? 2 * 1024 * 1024;

  return new Promise<ExecResult>((resolve, reject) => {
    execFile(
      normalizedExe,
      [...args],
      {
        shell: false,
        windowsHide: options.windowsHide ?? true,
        timeout: timeoutMs,
        maxBuffer: maxBufferBytes,
        cwd: options.cwd,
        env: safeEnv,
        encoding: 'utf8',
      },
      (error, stdout, stderr) => {
        const durationMs = Date.now() - startedAt;
        const outStr = typeof stdout === 'string' ? stdout : String(stdout ?? '');
        const errStr = typeof stderr === 'string' ? stderr : String(stderr ?? '');

        if (!error) {
          resolve({
            command: normalizedExe,
            args: [...args],
            stdout: outStr,
            stderr: errStr,
            exitCode: 0,
            dryRun: false,
            durationMs,
          });
          return;
        }

        const errWithMeta = error as NodeJS.ErrnoException & {
          code?: number | string;
          killed?: boolean;
          signal?: NodeJS.Signals | null;
        };
        const exitCode = typeof errWithMeta.code === 'number' ? errWithMeta.code : 1;
        const timedOut = Boolean(errWithMeta.killed && errWithMeta.signal === 'SIGTERM');

        if (options.allowNonZeroExit && !timedOut && typeof errWithMeta.code === 'number') {
          resolve({
            command: normalizedExe,
            args: [...args],
            stdout: outStr,
            stderr: errStr,
            exitCode,
            dryRun: false,
            durationMs,
          });
          return;
        }

        reject(
          new ExecCommandError(
            timedOut
              ? `Command timed out after ${timeoutMs} ms: ${normalizedExe}`
              : errWithMeta.message ||
                  `Command failed with exit code ${exitCode}: ${normalizedExe}`,
            {
              command: normalizedExe,
              args: [...args],
              exitCode: typeof errWithMeta.code === 'number' ? errWithMeta.code : null,
              stdout: outStr,
              stderr: errStr,
              timedOut,
            },
          ),
        );
      },
    );
  });
}

export function runInternalPowerShell(
  scriptKey: InternalPowerShellScriptKey,
  options: ExecOptions = {},
  runner: ExecRunner = runExec,
): Promise<ExecResult> {
  return runner(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', INTERNAL_POWERSHELL_SCRIPTS[scriptKey]],
    options,
  );
}
