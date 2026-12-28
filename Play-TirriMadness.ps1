<#
.SYNOPSIS
  One-click launcher for Tirri Madness.

.DESCRIPTION
  Serves the tirri-madness folder on a free 127.0.0.1 port and opens the game
  in a chromeless, fullscreen Edge/Chrome window (app mode). The local server
  stops automatically when the game window is closed.

  Normal use: double-click "Play Tirri Madness.cmd" (runs this script hidden).

.PARAMETER Kiosk
  Use locked-down kiosk mode (Alt+F4 to exit) instead of app-mode fullscreen.

.NOTES
  Server candidates, in order:
    1. tools\TirriServer.exe      (bundled; may be blocked by Windows app-control policy)
    2. python.exe / py.exe        (python -m http.server)
    3. node.exe                   (tools\static-server.mjs)
    4. Built-in PowerShell host   (compiles tools\TirriServer.cs with Add-Type)
#>
[CmdletBinding()]
param(
  [switch]$Kiosk
)

$ErrorActionPreference = 'Stop'
$script:Server = $null

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

function Show-ErrorBox {
  param([string]$Message)
  try {
    Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
    [System.Windows.Forms.MessageBox]::Show(
      $Message, 'Tirri Madness',
      [System.Windows.Forms.MessageBoxButtons]::OK,
      [System.Windows.Forms.MessageBoxIcon]::Error
    ) | Out-Null
  } catch {
    try { Write-Error $Message } catch { }
  }
}

function Get-FreePort {
  $listener = $null
  try {
    $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 0)
    $listener.Start()
    return ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port
  } finally {
    if ($listener) { $listener.Stop() }
  }
}

function Test-HttpReady {
  param([int]$Port)
  $client = $null
  try {
    $client = New-Object System.Net.Sockets.TcpClient
    $ar = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
    if (-not $ar.AsyncWaitHandle.WaitOne(400)) { return $false }
    $client.EndConnect($ar)
    $client.ReceiveTimeout = 800
    $client.SendTimeout = 800
    $stream = $client.GetStream()
    $req = [System.Text.Encoding]::ASCII.GetBytes("GET /index.html HTTP/1.1`r`nHost: 127.0.0.1`r`nConnection: close`r`n`r`n")
    $stream.Write($req, 0, $req.Length)
    $buf = New-Object byte[] 32
    $n = $stream.Read($buf, 0, $buf.Length)
    if ($n -le 0) { return $false }
    $line = [System.Text.Encoding]::ASCII.GetString($buf, 0, $n)
    return ($line.StartsWith('HTTP/1.1 200') -or $line.StartsWith('HTTP/1.0 200'))
  } catch {
    return $false
  } finally {
    if ($client) { $client.Close() }
  }
}

function Wait-ForServer {
  param([int]$Port, $Server, [int]$TimeoutMs = 7000)
  $deadline = [DateTime]::UtcNow.AddMilliseconds($TimeoutMs)
  while ([DateTime]::UtcNow -lt $deadline) {
    if ($Server.Kind -eq 'process') {
      if ($Server.Process.HasExited) { return $false }
    } elseif ($Server.Kind -eq 'runspace') {
      $state = $Server.PowerShell.InvocationStateInfo.State
      if ($state -eq 'Failed' -or $state -eq 'Completed' -or $state -eq 'Stopped') { return $false }
    }
    if (Test-HttpReady -Port $Port) { return $true }
    Start-Sleep -Milliseconds 80
  }
  return $false
}

function Stop-WebServer {
  param($Server)
  if (-not $Server) { return }
  try {
    if ($Server.Kind -eq 'process') {
      $proc = $Server.Process
      if ($proc -and -not $proc.HasExited) {
        # /T also kills child processes (for example py.exe -> python.exe).
        & taskkill.exe /PID $proc.Id /T /F 2>$null | Out-Null
        if (-not $proc.HasExited) {
          Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
        }
      }
    } elseif ($Server.Kind -eq 'runspace') {
      try { [TirriMadness.Program]::RequestStop() } catch { }
      Start-Sleep -Milliseconds 200
      try { $Server.PowerShell.Stop() } catch { }
      try { $Server.PowerShell.Dispose() } catch { }
      try { $Server.Runspace.Close() } catch { }
    }
  } catch { }
}

function Start-WebServer {
  param([int]$Port, [string]$GameDir, [string]$Root)
  $attempts = New-Object System.Collections.Generic.List[string]
  $toolsDir = Join-Path $Root 'tools'

  # 1) Bundled native server. Fast and dependency-free, but unsigned exes can
  #    be blocked on PCs with Windows app-control / Smart App Control enabled.
  $exe = Join-Path $toolsDir 'TirriServer.exe'
  if (Test-Path -LiteralPath $exe) {
    $srv = $null
    try {
      $p = Start-Process -FilePath $exe -ArgumentList @("$Port", "`"$GameDir`"") `
        -WorkingDirectory $GameDir -PassThru -WindowStyle Hidden -ErrorAction Stop
      $srv = @{ Kind = 'process'; Process = $p; Label = 'TirriServer.exe' }
      if (Wait-ForServer -Port $Port -Server $srv) { return $srv }
      $attempts.Add('TirriServer.exe did not answer on the port')
    } catch {
      $attempts.Add("TirriServer.exe: $($_.Exception.Message)")
    }
    if ($srv) { Stop-WebServer $srv }
  }

  # 2) Python (python.exe, then the py.exe launcher).
  foreach ($py in @(
    @{ Exe = 'python.exe'; Pre = @() },
    @{ Exe = 'py.exe'; Pre = @('-3') }
  )) {
    $cmd = Get-Command $py.Exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $cmd) { continue }
    $srv = $null
    try {
      $argList = @($py.Pre) + @('-m', 'http.server', "$Port", '--bind', '127.0.0.1', '--directory', "`"$GameDir`"")
      $p = Start-Process -FilePath $cmd.Source -ArgumentList $argList `
        -WorkingDirectory $GameDir -PassThru -WindowStyle Hidden -ErrorAction Stop
      $srv = @{ Kind = 'process'; Process = $p; Label = $py.Exe }
      if (Wait-ForServer -Port $Port -Server $srv) { return $srv }
      $attempts.Add("$($py.Exe) did not answer on the port")
    } catch {
      $attempts.Add("$($py.Exe): $($_.Exception.Message)")
    }
    if ($srv) { Stop-WebServer $srv }
  }

  # 3) Node fallback (tools\static-server.mjs).
  $nodeScript = Join-Path $toolsDir 'static-server.mjs'
  $node = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($node -and (Test-Path -LiteralPath $nodeScript)) {
    $srv = $null
    try {
      $p = Start-Process -FilePath $node.Source -ArgumentList @("`"$nodeScript`"", "$Port", "`"$GameDir`"") `
        -WorkingDirectory $GameDir -PassThru -WindowStyle Hidden -ErrorAction Stop
      $srv = @{ Kind = 'process'; Process = $p; Label = 'node.exe' }
      if (Wait-ForServer -Port $Port -Server $srv) { return $srv }
      $attempts.Add('node.exe did not answer on the port')
    } catch {
      $attempts.Add("node.exe: $($_.Exception.Message)")
    }
    if ($srv) { Stop-WebServer $srv }
  }

  # 4) Zero-dependency fallback: compile tools\TirriServer.cs in memory with
  #    Add-Type and run it on a background runspace inside this PowerShell.
  $cs = Join-Path $toolsDir 'TirriServer.cs'
  if (Test-Path -LiteralPath $cs) {
    $srv = $null
    try {
      Add-Type -Path $cs -ErrorAction Stop
      $runspace = [runspacefactory]::CreateRunspace()
      $runspace.Open()
      $ps = [powershell]::Create()
      $ps.Runspace = $runspace
      [void]$ps.AddScript({
        param($p, $r)
        [TirriMadness.Program]::Run($p, $r)
      }).AddArgument($Port).AddArgument($GameDir)
      $handle = $ps.BeginInvoke()
      $srv = @{ Kind = 'runspace'; PowerShell = $ps; Runspace = $runspace; Handle = $handle; Label = 'embedded PowerShell server' }
      if (Wait-ForServer -Port $Port -Server $srv) { return $srv }
      $attempts.Add('embedded PowerShell server did not answer on the port')
    } catch {
      $attempts.Add("embedded server: $($_.Exception.Message)")
    }
    if ($srv) { Stop-WebServer $srv }
  }

  throw ("Could not start the local game server.`n`nTried:`n - " + (($attempts | Select-Object -Unique) -join "`n - ") + "`n`nCheck that the tools folder is intact and try again.")
}

function Find-Browser {
  $candidates = New-Object System.Collections.Generic.List[string]
  foreach ($base in @(${env:ProgramFiles(x86)}, $env:ProgramFiles, $env:LOCALAPPDATA)) {
    if (-not $base) { continue }
    $candidates.Add((Join-Path $base 'Microsoft\Edge\Application\msedge.exe'))
    $candidates.Add((Join-Path $base 'Google\Chrome\Application\chrome.exe'))
    $candidates.Add((Join-Path $base 'Chromium\Application\chrome.exe'))
  }
  foreach ($candidate in $candidates) {
    if (Test-Path -LiteralPath $candidate) { return $candidate }
  }

  $regKeys = @(
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe',
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe',
    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe',
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe',
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe',
    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe'
  )
  foreach ($key in $regKeys) {
    try {
      $value = (Get-ItemProperty -LiteralPath $key -ErrorAction Stop).'(default)'
      if ($value) {
        $value = $value.Trim('"')
        if (Test-Path -LiteralPath $value) { return $value }
      }
    } catch { }
  }
  return $null
}

function Get-ProfileBrowserProcesses {
  param([string]$ProfileDir)
  $needle = $ProfileDir.ToLowerInvariant()
  try {
    $all = Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe'" -ErrorAction Stop
    return @($all | Where-Object { $_.CommandLine -and $_.CommandLine.ToLowerInvariant().Contains($needle) })
  } catch {
    return @()
  }
}

function Start-GameBrowser {
  param([string]$BrowserExe, [string]$Url, [switch]$KioskMode)

  # A dedicated, persistent browser profile keeps best score and settings
  # between launches and leaves the user's normal browser profile alone.
  # TIRRI_BROWSER_PROFILE overrides it (useful for testing / portable setups).
  $profileDir = $env:TIRRI_BROWSER_PROFILE
  if (-not $profileDir) { $profileDir = Join-Path $env:LOCALAPPDATA 'TirriMadness\browser-profile' }
  if (-not (Test-Path -LiteralPath $profileDir)) {
    New-Item -ItemType Directory -Path $profileDir -Force | Out-Null
  }

  $argList = New-Object System.Collections.Generic.List[string]
  if ($KioskMode) {
    $argList.Add('--kiosk')
    $argList.Add($Url)
  } else {
    # App mode: no tabs, no address bar, no browser chrome — looks like a native game window.
    $argList.Add("--app=$Url")
    $argList.Add('--start-fullscreen')
    $argList.Add('--window-size=1600,900')
  }
  $argList.Add("--user-data-dir=`"$profileDir`"")
  $argList.Add('--no-first-run')
  $argList.Add('--no-default-browser-check')
  $argList.Add('--disable-features=Translate,msEdgeFirstRunExperience')
  $argList.Add('--disable-sync')
  $argList.Add('--disable-extensions')
  $argList.Add('--disable-background-networking')

  $launched = Start-Process -FilePath $BrowserExe -ArgumentList $argList.ToArray() -PassThru

  # If Edge/Chrome was already running for this game profile, the new process
  # hands off to it and exits; either way, wait for profile processes to appear.
  $deadline = [DateTime]::UtcNow.AddSeconds(12)
  $procs = @()
  while ([DateTime]::UtcNow -lt $deadline) {
    Start-Sleep -Milliseconds 250
    $procs = @(Get-ProfileBrowserProcesses -ProfileDir $profileDir)
    if ($procs.Count -gt 0) { break }
    if ($launched.HasExited) { break }
  }
  if ($procs.Count -eq 0) {
    throw "The browser window did not open.`n`nRun Play Tirri Madness.cmd again, or open this address manually in Edge/Chrome:`n$Url"
  }

  # Keep the local server alive until every window of the game profile closes.
  while ($true) {
    Start-Sleep -Milliseconds 900
    $procs = @(Get-ProfileBrowserProcesses -ProfileDir $profileDir)
    if ($procs.Count -eq 0) { break }
  }
}

# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

$exitCode = 0
try {
  $root = $PSScriptRoot
  $gameDir = Join-Path $root 'tirri-madness'
  if (-not (Test-Path -LiteralPath (Join-Path $gameDir 'index.html'))) {
    throw "Could not find the game folder:`n$gameDir`n`nKeep Play-TirriMadness.ps1, the tools folder and the tirri-madness folder together."
  }

  $port = Get-FreePort
  $script:Server = Start-WebServer -Port $port -GameDir $gameDir -Root $root
  $url = "http://127.0.0.1:$port/"

  $browserExe = Find-Browser
  if ($browserExe) {
    Start-GameBrowser -BrowserExe $browserExe -Url $url -KioskMode:$Kiosk
  } else {
    # No Edge/Chrome found: fall back to the default browser and keep the
    # server up until the player dismisses the message.
    Start-Process $url
    Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
    [System.Windows.Forms.MessageBox]::Show(
      "Tirri Madness is running in your default browser.`n`nClick OK here when you are done playing to stop the local server.",
      'Tirri Madness',
      [System.Windows.Forms.MessageBoxButtons]::OK,
      [System.Windows.Forms.MessageBoxIcon]::Information
    ) | Out-Null
  }
} catch {
  $exitCode = 1
  Show-ErrorBox $_.Exception.Message
} finally {
  Stop-WebServer $script:Server
}
exit $exitCode
