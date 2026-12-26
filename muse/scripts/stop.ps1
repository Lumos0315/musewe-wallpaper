param([int]$DaemonPort = 43328)
$ErrorActionPreference = "SilentlyContinue"

# Cancel any pending restart even if the daemon is currently offline.
$dataDir = $env:MUSEWE_DATA_DIR
if (-not $dataDir) { $dataDir = Join-Path $env:APPDATA "MuseWE" }
if (Test-Path -LiteralPath $dataDir -PathType Container) {
  [IO.File]::WriteAllText((Join-Path $dataDir "muse-stop.token"), [Guid]::NewGuid().ToString(), [Text.Encoding]::ASCII)
}

try {
  $r = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$DaemonPort/stop" -TimeoutSec 2
  if ($r.StatusCode -eq 200) {
    Write-Host "[musewe] 已停止 MuseWE 守护并移除壁纸覆盖层（Meta Muse 进程不受影响）。" -ForegroundColor Green
    exit 0
  }
} catch {}

Write-Host "[musewe] 未收到守护响应，已取消等待中的重试。可用 status.cmd 查看状态。" -ForegroundColor DarkGray
