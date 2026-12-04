# ==========================================================
#  Zero-dependency static server (PowerShell fallback)
#  ----------------------------------------------------------
#  Used when neither Node.js nor Python is available on the
#  machine. Windows always ships PowerShell, so this runs
#  everywhere. Same job as serve.js: serve this folder over
#  http so ES modules are not blocked by the file:// origin.
#
#  Usage:
#    powershell -NoProfile -ExecutionPolicy Bypass -File serve.ps1
#    powershell -NoProfile -ExecutionPolicy Bypass -File serve.ps1 -Port 8124
# ==========================================================
param(
  [int]$Port = 8123,
  [string]$Root,
  [string]$Bind = '127.0.0.1'
)

$ErrorActionPreference = 'Stop'

if (-not $Root) { $Root = Split-Path -Parent $MyInvocation.MyCommand.Path }
$Root = (Resolve-Path -LiteralPath $Root).Path.TrimEnd('\')

$mime = @{
  '.html' = 'text/html; charset=utf-8'
  '.htm'  = 'text/html; charset=utf-8'
  '.js'   = 'text/javascript; charset=utf-8'
  '.mjs'  = 'text/javascript; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.map'  = 'application/json; charset=utf-8'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.gif'  = 'image/gif'
  '.webp' = 'image/webp'
  '.svg'  = 'image/svg+xml'
  '.ico'  = 'image/x-icon'
  '.woff' = 'font/woff'
  '.woff2' = 'font/woff2'
  '.glb'  = 'model/gltf-binary'
  '.gltf' = 'model/gltf+json'
  '.wasm' = 'application/wasm'
  '.mp3'  = 'audio/mpeg'
  '.ogg'  = 'audio/ogg'
  '.txt'  = 'text/plain; charset=utf-8'
  '.md'   = 'text/plain; charset=utf-8'
}

function Send-Body {
  param($Stream, [int]$Code, [string]$Type, [byte[]]$Body)
  if ($null -eq $Body) { $Body = [byte[]]@() }
  $name = [System.Net.HttpStatusCode]$Code
  $head = "HTTP/1.1 $Code $name`r`nContent-Type: $Type`r`nContent-Length: $($Body.Length)`r`nCache-Control: no-store`r`nConnection: close`r`n`r`n"
  $hb = [System.Text.Encoding]::ASCII.GetBytes($head)
  $Stream.Write($hb, 0, $hb.Length)
  if ($Body.Length -gt 0) { $Stream.Write($Body, 0, $Body.Length) }
  $Stream.Flush()
}

function Send-Text {
  param($Stream, [int]$Code, [string]$Text)
  Send-Body $Stream $Code 'text/plain; charset=utf-8' ([System.Text.Encoding]::UTF8.GetBytes($Text))
}

$ip = if ($Bind -eq '0.0.0.0') { [System.Net.IPAddress]::Any } else { [System.Net.IPAddress]::Loopback }
$listener = New-Object System.Net.Sockets.TcpListener($ip, $Port)
try {
  $listener.Start()
} catch {
  Write-Host ""
  Write-Host "  [ERROR] Cannot listen on port $Port -- it may already be in use."
  Write-Host "  Try another port:  powershell -File serve.ps1 -Port $($Port + 1)"
  Write-Host ""
  exit 1
}

$shown = if ($Bind -eq '0.0.0.0') { 'localhost' } else { $Bind }
Write-Host ""
Write-Host "  Arathi Basin (3D) is running:"
Write-Host "    http://${shown}:$Port/"
Write-Host "  Serving: $Root"
Write-Host "  Press Ctrl+C to stop."
Write-Host ""

while ($true) {
  $client = $null
  try {
    $client = $listener.AcceptTcpClient()
    $client.ReceiveTimeout = 5000
    $client.SendTimeout = 10000
    $stream = $client.GetStream()

    $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::ASCII, $false, 8192, $true)
    $requestLine = $reader.ReadLine()
    if ([string]::IsNullOrWhiteSpace($requestLine)) { $client.Close(); continue }
    # drain headers
    while ($true) {
      $line = $reader.ReadLine()
      if ($null -eq $line -or $line -eq '') { break }
    }

    $bits = $requestLine.Split(' ')
    if ($bits.Length -lt 2) { Send-Text $stream 400 'Bad Request'; $client.Close(); continue }
    $method = $bits[0]
    $rawTarget = $bits[1]

    if ($method -ne 'GET' -and $method -ne 'HEAD') {
      Send-Text $stream 405 'Method Not Allowed'; $client.Close(); continue
    }

    $rel = $rawTarget.Split('?')[0]
    try { $rel = [System.Uri]::UnescapeDataString($rel) } catch { }
    $rel = $rel -replace '\\', '/'
    if ($rel.EndsWith('/')) { $rel += 'index.html' }
    $rel = $rel.TrimStart('/')

    $full = [System.IO.Path]::GetFullPath((Join-Path $Root $rel))
    # block path traversal: keep everything inside $Root
    if (-not ($full -eq $Root -or $full.StartsWith($Root + '\', [StringComparison]::OrdinalIgnoreCase))) {
      Send-Text $stream 403 'Forbidden'
      $client.Close()
      continue
    }

    if (-not (Test-Path -LiteralPath $full -PathType Leaf)) {
      Send-Text $stream 404 ("Not Found: /" + $rel)
      $client.Close()
      continue
    }

    $ext = [System.IO.Path]::GetExtension($full).ToLowerInvariant()
    $type = $mime[$ext]
    if (-not $type) { $type = 'application/octet-stream' }
    $bytes = [System.IO.File]::ReadAllBytes($full)
    Send-Body $stream 200 $type $bytes
    $client.Close()
  } catch {
    # a single broken connection must never kill the server
    if ($client) { try { $client.Close() } catch { } }
  }
}
