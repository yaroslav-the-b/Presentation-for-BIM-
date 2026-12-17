# Простой HTTP-сервер на встроенном PowerShell (если на компьютере нет Python).
# Запускается из "Открыть презентацию.bat". Служит папку, в которой лежит сам.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$port = 8777
$url  = "http://127.0.0.1:$port/"

$types = @{
  '.html' = 'text/html; charset=utf-8'
  '.htm'  = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'text/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.bin'  = 'application/octet-stream'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.png'  = 'image/png'
  '.svg'  = 'image/svg+xml'
  '.mp4'  = 'video/mp4'
  '.webm' = 'video/webm'
  '.md'   = 'text/plain; charset=utf-8'
  '.woff2'= 'font/woff2'
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($url)
try { $listener.Start() } catch {
  Write-Host ''
  Write-Host "  Не удалось занять порт $port. Возможно, презентация уже открыта."
  Write-Host "  Откройте в браузере: $url"
  Write-Host ''
  Read-Host '  Enter — закрыть'
  exit
}

Write-Host ''
Write-Host '  Башня "Торнадо" — интерактивная презентация'
Write-Host "  Сервер: $url"
Write-Host '  Не закрывайте это окно во время показа. Ctrl+C — остановить.'
Write-Host ''

Start-Process $url

while ($listener.IsListening) {
  try {
    $ctx = $listener.GetContext()
    $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
    $rel = $rel.TrimStart('/')
    if ([string]::IsNullOrWhiteSpace($rel)) { $rel = 'index.html' }
    $path = Join-Path $root $rel
    $full = [System.IO.Path]::GetFullPath($path)

    if ($full.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -and (Test-Path $full -PathType Leaf)) {
      $isHead = ($ctx.Request.HttpMethod -eq 'HEAD')
      $ext = [System.IO.Path]::GetExtension($full).ToLower()
      $ct = $types[$ext]
      if (-not $ct) { $ct = 'application/octet-stream' }
      $ctx.Response.ContentType = $ct
      $ctx.Response.Headers.Add('Cache-Control', 'no-cache')
      $ctx.Response.Headers.Add('Accept-Ranges', 'bytes')

      # Range: нужен для перемотки видео и для чтения moov в конце mp4
      $range = $ctx.Request.Headers['Range']
      $size = (Get-Item $full).Length
      $handled = $false
      if ($range -and $range -match 'bytes=(\d*)-(\d*)$') {
        $s = $matches[1]; $e = $matches[2]
        if ([string]::IsNullOrEmpty($s)) {
          $len = [int64]$e; if ($len -le 0) { $len = 1 }
          $start = [Math]::Max(0, $size - $len); $end = $size - 1
        } else {
          $start = [int64]$s
          if ([string]::IsNullOrEmpty($e)) { $end = $size - 1 } else { $end = [int64]$e }
        }
        if ($end -gt ($size - 1)) { $end = $size - 1 }
        if ($start -le $end -and $start -lt $size) {
          $len = $end - $start + 1
          $fs = [System.IO.File]::OpenRead($full)
          $null = $fs.Seek($start, 'Begin')
          $ctx.Response.StatusCode = 206
          $ctx.Response.Headers.Add('Content-Range', "bytes $start-$end/$size")
          $ctx.Response.ContentLength64 = $len
          $chunk = New-Object byte[] 262144
          $left = $len
          try {
            while ($left -gt 0) {
              $ask = [int][Math]::Min([int64]$chunk.Length, $left)
              $n = $fs.Read($chunk, 0, $ask)
              if ($n -le 0) { break }
              if (-not $isHead) { $ctx.Response.OutputStream.Write($chunk, 0, $n) }
              $left -= $n
            }
          } finally { $fs.Close() }
          $handled = $true
        }
      }
      if (-not $handled) {
        $bytes = [System.IO.File]::ReadAllBytes($full)
        $ctx.Response.ContentLength64 = $bytes.Length
        if (-not $isHead) { $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length) }
      }
    } else {
      $ctx.Response.StatusCode = 404
      $msg = [Text.Encoding]::UTF8.GetBytes('404 Not Found')
      $ctx.Response.ContentType = 'text/plain; charset=utf-8'
      $ctx.Response.OutputStream.Write($msg, 0, $msg.Length)
    }
    $ctx.Response.OutputStream.Close()
  } catch {
    # закрытие окна / обрыв соединения — не считаем ошибкой
  }
}
