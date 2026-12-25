function safeRelayOrigin(relayUrl: string) {
  const parsed = new URL(relayUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("invalid_relay");
  }
  return parsed.origin;
}

export function buildPcLinkBat(relayUrl: string, deviceToken: string) {
  const relay = safeRelayOrigin(relayUrl);
  const token = deviceToken.replace(/[^a-f0-9]/gi, "");
  if (!/^[a-f0-9]{64}$/i.test(token)) throw new Error("invalid_token");
  return `@echo off
setlocal EnableExtensions
set "NOVA_PS1=%TEMP%\\nova-pc-link.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$raw = Get-Content -LiteralPath '%~f0' -Raw; $mark = '### NOVA_PC_LINK_PS ###'; $i = $raw.LastIndexOf($mark); if ($i -lt 0) { throw 'NOVA PC Link script missing' }; $utf8 = New-Object System.Text.UTF8Encoding $true; [IO.File]::WriteAllText($env:NOVA_PS1, $raw.Substring($i), $utf8)"
if errorlevel 1 (
  echo Could not prepare NOVA PC Link.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%NOVA_PS1%"
set "ERR=%ERRORLEVEL%"
del "%NOVA_PS1%" >nul 2>&1
exit /b %ERR%

### NOVA_PC_LINK_PS ###
$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Relay = "${relay}"
$Token = "${token}"
$Protected = @("explorer","csrss","wininit","lsass","svchost","dwm","system","smss","services","winlogon","fontdrvhost","registry")
$Aliases = @{
  "calculator" = "Calculator"
  "calc" = "Calculator"
  "เครื่องคิดเลข" = "Calculator"
  "notepad" = "Notepad"
  "โน้ตแพด" = "Notepad"
  "chrome" = "Google Chrome"
  "google chrome" = "Google Chrome"
  "โครม" = "Google Chrome"
  "edge" = "Microsoft Edge"
  "microsoft edge" = "Microsoft Edge"
  "เอดจ์" = "Microsoft Edge"
  "blender" = "Blender"
  "blender 5.3" = "Blender"
  "เบลนเดอร์" = "Blender"
  "discord" = "Discord"
  "ดิสคอร์ด" = "Discord"
  "vscode" = "Visual Studio Code"
  "vs code" = "Visual Studio Code"
  "visual studio code" = "Visual Studio Code"
  "roblox studio" = "Roblox Studio"
  "roblox" = "Roblox Player"
  "spotify" = "Spotify"
  "line" = "LINE"
  "ไลน์" = "LINE"
  "steam" = "Steam"
  "สตีม" = "Steam"
  "paint" = "Paint"
  "tiktok live studio" = "TikTok LIVE Studio"
  "antigravity" = "Antigravity"
  "grok bot" = "Grok Bot"
}

function Convert-NovaJson($Body) {
  Add-Type -AssemblyName System.Web.Extensions
  $serializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
  $serializer.MaxJsonLength = 8MB
  return $serializer.Serialize($Body)
}

function Invoke-Relay([string]$Path, [string]$Method, $Body) {
  $uri = "$Relay$Path"
  $headers = @{
    Authorization = "Bearer $Token"
    "x-pc-link-token" = $Token
  }
  if ($null -eq $Body) {
    return Invoke-RestMethod -Uri $uri -Method $Method -Headers $headers -TimeoutSec 20
  }
  $json = Convert-NovaJson $Body
  return Invoke-RestMethod -Uri $uri -Method $Method -Headers $headers -ContentType "application/json; charset=utf-8" -Body $json -TimeoutSec 20
}

function Get-ShortcutTarget([string]$Path) {
  try {
    $shell = New-Object -ComObject WScript.Shell
    return [string]$shell.CreateShortcut($Path).TargetPath
  } catch {
    return ""
  }
}

function Add-App($Apps, $Seen, [string]$Name, [string]$Path) {
  if (-not $Name -or -not $Path) { return }
  $key = $Name.ToLowerInvariant()
  if ($Seen.ContainsKey($key)) { return }
  if (-not (Test-Path -LiteralPath $Path)) { return }
  $Seen[$key] = $true
  $Apps.Add([pscustomobject]@{ name = $Name; path = $Path })
}

function Find-FirstFile([string]$Root, [string]$Filter) {
  if (-not (Test-Path -LiteralPath $Root)) { return "" }
  $hit = Get-ChildItem -LiteralPath $Root -Recurse -File -Filter $Filter -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($hit) { return [string]$hit.FullName }
  return ""
}

function Get-InstalledApps {
  $roots = @(
    "$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs",
    "$env:AppData\\Microsoft\\Windows\\Start Menu\\Programs",
    "$env:UserProfile\\Desktop",
    "$env:Public\\Desktop"
  )
  $apps = New-Object System.Collections.Generic.List[object]
  $seen = @{}
  foreach ($root in $roots) {
    if (-not (Test-Path -LiteralPath $root)) { continue }
    Get-ChildItem -LiteralPath $root -Recurse -File -ErrorAction SilentlyContinue |
      Where-Object { $_.Extension -in ".lnk", ".exe" } |
      ForEach-Object {
        $name = [IO.Path]::GetFileNameWithoutExtension($_.Name)
        $target = $_.FullName
        if ($_.Extension -eq ".lnk") {
          $resolved = Get-ShortcutTarget $_.FullName
          if ($resolved) { $target = $resolved }
        }
        if ($target -and ((Test-Path -LiteralPath $target -PathType Leaf) -or $_.Extension -eq ".lnk")) {
          Add-App $apps $seen $name $target
        }
      }
  }
  Add-App $apps $seen "Notepad" "$env:SystemRoot\\System32\\notepad.exe"
  Add-App $apps $seen "Calculator" "$env:SystemRoot\\System32\\calc.exe"
  Add-App $apps $seen "Paint" "$env:SystemRoot\\System32\\mspaint.exe"
  Add-App $apps $seen "Google Chrome" "$env:ProgramFiles\\Google\\Chrome\\Application\\chrome.exe"
  Add-App $apps $seen "Google Chrome" "$env:ProgramFiles(x86)\\Google\\Chrome\\Application\\chrome.exe"
  Add-App $apps $seen "Microsoft Edge" "$env:ProgramFiles(x86)\\Microsoft\\Edge\\Application\\msedge.exe"
  Add-App $apps $seen "Microsoft Edge" "$env:ProgramFiles\\Microsoft\\Edge\\Application\\msedge.exe"
  Add-App $apps $seen "Steam" "$env:ProgramFiles(x86)\\Steam\\steam.exe"
  Add-App $apps $seen "Visual Studio Code" "$env:LocalAppData\\Programs\\Microsoft VS Code\\Code.exe"
  Add-App $apps $seen "Spotify" "$env:AppData\\Spotify\\Spotify.exe"
  Add-App $apps $seen "LINE" "$env:LocalAppData\\LINE\\bin\\LineLauncher.exe"
  $studio = Find-FirstFile "$env:LocalAppData\\Roblox\\Versions" "RobloxStudioBeta.exe"
  if ($studio) { Add-App $apps $seen "Roblox Studio" $studio }
  $player = Find-FirstFile "$env:LocalAppData\\Roblox\\Versions" "RobloxPlayerBeta.exe"
  if ($player) { Add-App $apps $seen "Roblox Player" $player }
  $blender = Find-FirstFile "$env:ProgramFiles\\Blender Foundation" "blender.exe"
  if ($blender) { Add-App $apps $seen "Blender" $blender }
  $discord = Find-FirstFile "$env:LocalAppData\\Discord" "Discord.exe"
  if ($discord) { Add-App $apps $seen "Discord" $discord }
  return $apps
}

function Get-RunningApps {
  $apps = New-Object System.Collections.Generic.List[object]
  Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } | ForEach-Object {
    $apps.Add([pscustomobject]@{
      name = $_.ProcessName
      processName = $_.ProcessName
      title = $_.MainWindowTitle
    })
  }
  return $apps
}

function Resolve-AppName([string]$AppName) {
  $needle = $AppName.Trim().ToLowerInvariant()
  if ($Aliases.ContainsKey($needle)) { return [string]$Aliases[$needle] }
  return $AppName.Trim()
}

function Find-Installed([string]$AppName, $Installed) {
  $resolved = Resolve-AppName $AppName
  $needle = $resolved.ToLowerInvariant()
  $exact = $Installed | Where-Object { $_.name.ToLowerInvariant() -eq $needle } | Select-Object -First 1
  if ($exact) { return $exact }
  return $Installed | Where-Object {
    $_.name.ToLowerInvariant().Contains($needle) -or $needle.Contains($_.name.ToLowerInvariant())
  } | Select-Object -First 1
}

function Find-Running([string]$AppName, $Running) {
  $resolved = Resolve-AppName $AppName
  $needle = $resolved.ToLowerInvariant()
  $raw = $AppName.ToLowerInvariant()
  return $Running | Where-Object {
    $_.processName.ToLowerInvariant() -eq $needle -or
    $_.processName.ToLowerInvariant() -eq $raw -or
    $_.processName.ToLowerInvariant().Contains($needle) -or
    $_.processName.ToLowerInvariant().Contains($raw) -or
    $_.name.ToLowerInvariant().Contains($needle) -or
    $_.title.ToLowerInvariant().Contains($needle) -or
    $_.title.ToLowerInvariant().Contains($raw)
  }
}

function Test-Protected([string]$Name) {
  $value = ($Name -replace '\\.exe$','').Trim().ToLowerInvariant()
  return $Protected -contains $value
}

function Test-LaunchPath([string]$Path) {
  if (-not $Path) { return $false }
  if (-not (Test-Path -LiteralPath $Path)) { return $false }
  $ext = [IO.Path]::GetExtension($Path).ToLowerInvariant()
  return $ext -in ".exe", ".lnk", ".bat", ".cmd"
}

function Set-PcVolume([object]$Command) {
  if (-not ([System.Management.Automation.PSTypeName]"NovaVolume").Type) {
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int RegisterControlChangeNotify(IntPtr p);
  int UnregisterControlChangeNotify(IntPtr p);
  int GetChannelCount(out uint c);
  int SetMasterVolumeLevel(float l, Guid g);
  int SetMasterVolumeLevelScalar(float l, Guid g);
  int GetMasterVolumeLevel(out float l);
  int GetMasterVolumeLevelScalar(out float l);
  int SetChannelVolumeLevel(uint n, float l, Guid g);
  int SetChannelVolumeLevelScalar(uint n, float l, Guid g);
  int GetChannelVolumeLevel(uint n, out float l);
  int GetChannelVolumeLevelScalar(uint n, out float l);
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, Guid g);
  int GetMute(out bool m);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int clsCtx, IntPtr act, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int NotImpl1(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}
public class NovaVolume {
  static IAudioEndpointVolume Endpoint() {
    var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
    IMMDevice device;
    Marshal.ThrowExceptionForHR(enumerator.GetDefaultAudioEndpoint(0, 1, out device));
    Guid iid = typeof(IAudioEndpointVolume).GUID;
    object obj;
    Marshal.ThrowExceptionForHR(device.Activate(ref iid, 23, IntPtr.Zero, out obj));
    return (IAudioEndpointVolume)obj;
  }
  public static void SetMute(bool mute) { Marshal.ThrowExceptionForHR(Endpoint().SetMute(mute, Guid.Empty)); }
  public static void SetLevel(float level) { Marshal.ThrowExceptionForHR(Endpoint().SetMasterVolumeLevelScalar(level, Guid.Empty)); }
}
"@
  }
  if ($null -ne $Command.mute) { [NovaVolume]::SetMute([bool]$Command.mute) }
  if ($null -ne $Command.level) { [NovaVolume]::SetLevel(([double]$Command.level) / 100.0) }
}

function Invoke-PcCommand($Command, $Installed) {
  $running = @(Get-RunningApps)
  switch ($Command.action) {
    "open_app" {
      $match = Find-Installed $Command.appName $Installed
      if (-not $match) { return @{ ok = $false; message = "ไม่พบแอป $($Command.appName) บนคอม" } }
      if (-not (Test-LaunchPath $match.path)) { return @{ ok = $false; message = "เปิดแอปนี้ไม่ได้" } }
      Start-Process -FilePath $match.path | Out-Null
      return @{ ok = $true; message = "เปิด $($match.name) บนคอมให้แล้ว" }
    }
    "close_app" {
      $matches = @(Find-Running $Command.appName $running)
      if (-not $matches.Count) { return @{ ok = $false; message = "ไม่พบ $($Command.appName) ที่กำลังเปิดอยู่" } }
      foreach ($item in $matches) {
        if (Test-Protected $item.processName) { return @{ ok = $false; message = "ปิดโปรเซสระบบไม่ได้" } }
        $proc = Get-Process -Name $item.processName -ErrorAction SilentlyContinue
        foreach ($one in @($proc)) {
          if ($one.MainWindowHandle -ne 0) { [void]$one.CloseMainWindow() }
        }
      }
      Start-Sleep -Milliseconds 1200
      foreach ($item in $matches) {
        if (Test-Protected $item.processName) { continue }
        Get-Process -Name $item.processName -ErrorAction SilentlyContinue |
          Where-Object { $_.MainWindowHandle -ne 0 } |
          Stop-Process -ErrorAction SilentlyContinue
      }
      return @{ ok = $true; message = "ปิด $($Command.appName) บนคอมให้แล้ว" }
    }
    "open_url" {
      if ($Command.url -notmatch '^https?://') { return @{ ok = $false; message = "เปิดได้เฉพาะลิงก์เว็บ" } }
      Start-Process $Command.url | Out-Null
      return @{ ok = $true; message = "เปิดลิงก์บนคอมให้แล้ว" }
    }
    "list_running_apps" {
      $names = @($running | ForEach-Object { if ($_.title) { $_.title } else { $_.processName } } | Select-Object -Unique)
      $text = if ($names.Count) { "ตอนนี้คอมเปิดอยู่: " + ($names -join ", ") } else { "ตอนนี้ยังไม่มีแอปหน้าต่างเปิดอยู่" }
      return @{ ok = $true; message = $text }
    }
    "set_volume" {
      Set-PcVolume $Command
      if ($Command.mute -eq $true) { return @{ ok = $true; message = "ปิดเสียงคอมให้แล้ว" } }
      if ($Command.mute -eq $false) { return @{ ok = $true; message = "เปิดเสียงคอมให้แล้ว" } }
      return @{ ok = $true; message = "ตั้งเสียงคอมเป็น $($Command.level) ให้แล้ว" }
    }
    "lock_screen" {
      Start-Process -FilePath "rundll32.exe" -ArgumentList "user32.dll,LockWorkStation" | Out-Null
      return @{ ok = $true; message = "ล็อกหน้าจอคอมให้แล้ว" }
    }
    default { return @{ ok = $false; message = "คำสั่งนี้ไม่อยู่ในรายการที่อนุญาต" } }
  }
}

function Get-SafeNumber($Value) {
  try {
    if ($null -eq $Value -or $Value -eq "") { return $null }
    $num = [double]$Value
    if ([double]::IsNaN($num) -or [double]::IsInfinity($num)) { return $null }
    return $num
  } catch {
    return $null
  }
}

$script:PrevNet = $null
$script:LastPingMs = $null
$script:LastPingAt = [datetime]::MinValue

function Get-PcTelemetry {
  $cpu = $null
  $gpuPct = $null
  $gpuTemp = $null
  $vramUsed = $null
  $vramTotal = $null
  $gpuName = ""
  $ramUsed = $null
  $ramTotal = $null
  $ramPct = $null
  $diskUsed = $null
  $diskFree = $null
  $down = $null
  $up = $null
  $uptime = $null
  $battery = $null
  $charging = $null

  try {
    $cpuSample = Get-CimInstance -ClassName Win32_Processor -ErrorAction Stop | Measure-Object -Property LoadPercentage -Average
    $cpu = Get-SafeNumber $cpuSample.Average
  } catch {}

  try {
    $smi = & nvidia-smi --query-gpu=utilization.gpu,temperature.gpu,memory.used,memory.total,name --format=csv,noheader,nounits 2>$null
    if ($smi) {
      $parts = ([string]($smi | Select-Object -First 1)).Split(",") | ForEach-Object { $_.Trim() }
      $gpuPct = Get-SafeNumber $parts[0]
      $gpuTemp = Get-SafeNumber $parts[1]
      $vramUsed = Get-SafeNumber $parts[2]
      $vramTotal = Get-SafeNumber $parts[3]
      if ($parts.Count -ge 5) { $gpuName = [string]$parts[4] }
    }
  } catch {}

  if (-not $gpuName) {
    try {
      $adapter = Get-CimInstance -ClassName Win32_VideoController -ErrorAction Stop | Select-Object -First 1
      if ($adapter -and $adapter.Name) { $gpuName = [string]$adapter.Name }
      if ($null -eq $vramTotal -and $adapter.AdapterRAM) {
        $vramTotal = [math]::Round(([double]$adapter.AdapterRAM) / 1MB, 0)
      }
    } catch {}
  }

  if ($null -eq $gpuPct) {
    try {
      $gpuCounter = Get-Counter '\GPU Engine(*)\Utilization Percentage' -ErrorAction Stop
      $vals = @($gpuCounter.CounterSamples | Where-Object { $_.CookedValue -ge 0 } | ForEach-Object { $_.CookedValue })
      if ($vals.Count) { $gpuPct = [math]::Round((($vals | Measure-Object -Maximum).Maximum), 1) }
    } catch {}
  }

  try {
    $os = Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction Stop
    $totalKb = [double]$os.TotalVisibleMemorySize
    $freeKb = [double]$os.FreePhysicalMemory
    if ($totalKb -gt 0) {
      $ramTotal = [math]::Round($totalKb / 1MB, 1)
      $ramUsed = [math]::Round(($totalKb - $freeKb) / 1MB, 1)
      $ramPct = [math]::Round((($totalKb - $freeKb) / $totalKb) * 100, 1)
    }
    if ($os.LastBootUpTime) {
      $uptime = [math]::Max(0, [int]((Get-Date) - [datetime]$os.LastBootUpTime).TotalSeconds)
    }
  } catch {}

  try {
    $disk = Get-CimInstance -ClassName Win32_LogicalDisk -Filter "DeviceID='C:'" -ErrorAction Stop
    if ($disk -and $disk.Size -gt 0) {
      $diskFree = [math]::Round(([double]$disk.FreeSpace) / 1GB, 1)
      $diskUsed = [math]::Round((1 - ([double]$disk.FreeSpace / [double]$disk.Size)) * 100, 1)
    }
  } catch {}

  try {
    $rx = [int64]0
    $tx = [int64]0
    Get-CimInstance -ClassName Win32_PerfRawData_Tcpip_NetworkInterface -ErrorAction Stop | ForEach-Object {
      $rx += [int64]$_.BytesReceivedPersec
      $tx += [int64]$_.BytesSentPersec
    }
    $now = Get-Date
    if ($script:PrevNet) {
      $dt = ($now - $script:PrevNet.at).TotalSeconds
      if ($dt -gt 0.4) {
        $down = [math]::Max(0, [math]::Round((($rx - $script:PrevNet.rx) * 8) / 1MB / $dt, 2))
        $up = [math]::Max(0, [math]::Round((($tx - $script:PrevNet.tx) * 8) / 1MB / $dt, 2))
      }
    }
    $script:PrevNet = @{ rx = $rx; tx = $tx; at = $now }
  } catch {}

  try {
    if (((Get-Date) - $script:LastPingAt).TotalSeconds -ge 5) {
      $ping = New-Object System.Net.NetworkInformation.Ping
      $reply = $ping.Send("1.1.1.1", 800)
      if ($reply -and $reply.Status -eq "Success") { $script:LastPingMs = [int]$reply.RoundtripTime }
      $script:LastPingAt = Get-Date
    }
  } catch {}

  try {
    $bat = Get-CimInstance -ClassName Win32_Battery -ErrorAction Stop | Select-Object -First 1
    if ($bat) {
      $battery = Get-SafeNumber $bat.EstimatedChargeRemaining
      $charging = [bool]($bat.BatteryStatus -eq 2 -or $bat.BatteryStatus -eq 6 -or $bat.BatteryStatus -eq 7 -or $bat.BatteryStatus -eq 8 -or $bat.BatteryStatus -eq 9)
    }
  } catch {}

  return @{
    cpuPct = $cpu
    gpuPct = $gpuPct
    gpuTempC = $gpuTemp
    gpuVramUsedMb = $vramUsed
    gpuVramTotalMb = $vramTotal
    gpuName = $gpuName
    ramUsedGb = $ramUsed
    ramTotalGb = $ramTotal
    ramPct = $ramPct
    diskUsedPct = $diskUsed
    diskFreeGb = $diskFree
    netDownMbps = $down
    netUpMbps = $up
    pingMs = $script:LastPingMs
    uptimeSec = $uptime
    batteryPct = $battery
    batteryCharging = $charging
  }
}

$installed = @(Get-InstalledApps)
$discoveredAt = Get-Date
Write-Host "NOVA PC Link is running. Leave this window open."
Write-Host "Relay: $Relay"
while ($true) {
  try {
    if (((Get-Date) - $discoveredAt).TotalSeconds -gt 30) {
      $installed = @(Get-InstalledApps)
      $discoveredAt = Get-Date
    }
    $running = @(Get-RunningApps)
    $telemetry = Get-PcTelemetry
    Invoke-Relay "/api/pc-link/heartbeat" "POST" @{
      token = $Token
      pcName = $env:COMPUTERNAME
      runningApps = @($running)
      installedApps = @($installed | ForEach-Object { @{ name = $_.name; path = $_.path } })
      telemetry = $telemetry
    } | Out-Null
    $poll = Invoke-Relay "/api/pc-link/poll" "GET" $null
    if ($poll.command) {
      $outcome = Invoke-PcCommand $poll.command $installed
      $after = @(Get-RunningApps)
      Invoke-Relay "/api/pc-link/result" "POST" @{
        token = $Token
        commandId = $poll.command.id
        ok = [bool]$outcome.ok
        message = [string]$outcome.message
        runningApps = @($after)
      } | Out-Null
    } else {
      Start-Sleep -Milliseconds 300
    }
  } catch {
    Write-Host ("NOVA PC Link retry: " + $_.Exception.Message)
    Start-Sleep -Seconds 2
  }
}
`;
}

export function downloadPcLinkBat(relayUrl: string, deviceToken: string) {
  const blob = new Blob([buildPcLinkBat(relayUrl, deviceToken)], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "NOVA-PC-Link.bat";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
