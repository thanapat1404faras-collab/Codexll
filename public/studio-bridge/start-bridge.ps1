$ErrorActionPreference = "Stop"
$prefix = "http://127.0.0.1:4848/"
$token = -join ((48..57 + 97..102) | Get-Random -Count 16 | ForEach-Object { [char]$_ })
if ($env:SYNC_TOKEN) { $token = $env:SYNC_TOKEN }
Set-Content -Path (Join-Path $PSScriptRoot "studio-flow-token.txt") -Value $token -Encoding UTF8

$pending = $null
$lastAck = $null
$lastPluginPoll = [datetime]::MinValue

$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add($prefix)
$listener.Start()
Write-Host ""
Write-Host "Roblox AI Studio Flow bridge (PowerShell)"
Write-Host "Listening on http://127.0.0.1:4848"
Write-Host "Sync Token: $token"
Write-Host "Paste this token into the web app and the Studio plugin."
Write-Host "Keep this window open while syncing."
Write-Host ""

function Write-Json($ctx, $status, $obj) {
  $json = $obj | ConvertTo-Json -Depth 30 -Compress
  $bytes = [Text.Encoding]::UTF8.GetBytes($json)
  $origin = $ctx.Request.Headers["Origin"]
  if ($origin) { $ctx.Response.Headers["Access-Control-Allow-Origin"] = $origin }
  $ctx.Response.Headers["Access-Control-Allow-Methods"] = "GET,POST,OPTIONS"
  $ctx.Response.Headers["Access-Control-Allow-Headers"] = "Content-Type, X-Studio-Flow-Token"
  $ctx.Response.Headers["Access-Control-Allow-Private-Network"] = "true"
  $ctx.Response.StatusCode = $status
  $ctx.Response.ContentType = "application/json; charset=utf-8"
  $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
  $ctx.Response.Close()
}

function Read-Body($req) {
  $reader = New-Object IO.StreamReader($req.InputStream, $req.ContentEncoding)
  $text = $reader.ReadToEnd()
  if ([string]::IsNullOrWhiteSpace($text)) { return $null }
  return $text | ConvertFrom-Json
}

function Test-Token($req) {
  $header = $req.Headers["X-Studio-Flow-Token"]
  $query = $req.QueryString["token"]
  return ($header -eq $token) -or ($query -eq $token)
}

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  $req = $ctx.Request
  $path = $req.Url.AbsolutePath
  try {
    if ($req.HttpMethod -eq "OPTIONS") {
      Write-Json $ctx 204 @{ ok = $true }
      continue
    }
    if ($req.HttpMethod -eq "GET" -and $path -eq "/health") {
      $age = if ($lastPluginPoll -eq [datetime]::MinValue) { -1 } else { [int]((Get-Date) - $lastPluginPoll).TotalMilliseconds }
      Write-Json $ctx 200 @{
        ok = $true
        studioConnected = ($age -ge 0 -and $age -lt 8000)
        lastPluginPollMs = $age
        pending = [bool]$pending
        lastAck = $lastAck
      }
      continue
    }
    if (-not (Test-Token $req)) {
      Write-Json $ctx 401 @{ ok = $false; error = "bad_token" }
      continue
    }
    if ($req.HttpMethod -eq "POST" -and $path -eq "/push") {
      $body = Read-Body $req
      if (-not $body -or -not $body.mapName) {
        Write-Json $ctx 400 @{ ok = $false; error = "invalid_bundle" }
        continue
      }
      $pending = $body
      $lastAck = $null
      Write-Json $ctx 200 @{ ok = $true; id = $body.id }
      continue
    }
    if ($req.HttpMethod -eq "GET" -and $path -eq "/poll") {
      $lastPluginPoll = Get-Date
      if (-not $pending) {
        Write-Json $ctx 200 @{ ok = $true; bundle = $null }
        continue
      }
      $bundle = $pending
      $pending = $null
      Write-Json $ctx 200 @{ ok = $true; bundle = $bundle }
      continue
    }
    if ($req.HttpMethod -eq "POST" -and $path -eq "/ack") {
      $body = Read-Body $req
      $lastAck = @{
        id = [string]$body.id
        ok = [bool]$body.ok
        parts = [int]$body.parts
        scripts = [int]$body.scripts
        vfx = [int]$body.vfx
        error = [string]$body.error
      }
      Write-Json $ctx 200 @{ ok = $true }
      continue
    }
    if ($req.HttpMethod -eq "GET" -and $path -eq "/status") {
      Write-Json $ctx 200 @{ ok = $true; pending = [bool]$pending; lastAck = $lastAck }
      continue
    }
    Write-Json $ctx 404 @{ ok = $false; error = "not_found" }
  } catch {
    Write-Json $ctx 500 @{ ok = $false; error = $_.Exception.Message }
  }
}
