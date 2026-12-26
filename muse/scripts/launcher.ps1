param(
  [int]$DaemonPort = 43328,
  [switch]$NoLaunchMuse
)

$ErrorActionPreference = "Stop"
$MuseRoot = Split-Path $PSScriptRoot -Parent
$PinnedHost = Join-Path $PSScriptRoot "run-daemon.vbs"
$DaemonHost = Join-Path $PSScriptRoot "daemon-host.vbs"
$ExePath = Join-Path $MuseRoot "bin\MuseWE.exe"

function Write-LaunchLog {
  param([string]$Message)
  try {
    $dataDir = $env:MUSEWE_DATA_DIR
    if (-not $dataDir) { $dataDir = Join-Path $env:APPDATA "MuseWE" }
    if (-not (Test-Path -LiteralPath $dataDir -PathType Container)) {
      [void][IO.Directory]::CreateDirectory($dataDir)
    }
    $line = "[{0}] [launcher] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Message
    Add-Content -LiteralPath (Join-Path $dataDir "launcher.log") -Value $line -Encoding UTF8
  } catch {}
}

try {
  if (-not (Test-Path -LiteralPath $ExePath -PathType Leaf)) {
    throw "未找到 $ExePath，请先运行 build.cmd 编译 MuseWE。"
  }

  function Resolve-NodePath {
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd) {
      if ($cmd.Source) { return $cmd.Source }
      if ($cmd.Path) { return $cmd.Path }
    }
    return $null
  }

  function Get-DaemonStatus {
    try {
      return Invoke-RestMethod -Uri "http://127.0.0.1:$DaemonPort/status" -TimeoutSec 2
    } catch {
      return $null
    }
  }

  $status = Get-DaemonStatus
  if ($status -and $status.ok -and $status.app -eq "musewe") {
    if ($status.attached) {
      try {
        Invoke-RestMethod -Uri "http://127.0.0.1:$DaemonPort/command?action=open" -TimeoutSec 2 | Out-Null
        Write-Host "[musewe] 后台守护已连接 Muse，已打开壁纸设置面板。" -ForegroundColor Green
        exit 0
      } catch {}
    }
    if (-not $NoLaunchMuse) {
      Invoke-RestMethod -Uri "http://127.0.0.1:$DaemonPort/attach?launch=1" -TimeoutSec 5 | Out-Null
    } else {
      Invoke-RestMethod -Uri "http://127.0.0.1:$DaemonPort/attach" -TimeoutSec 3 | Out-Null
    }
    Write-Host "[musewe] 后台守护已在运行，正在连接 Meta Muse 窗口（点击顶部挂件或按 Ctrl+Alt+W 打开设置）。" -ForegroundColor Green
    exit 0
  }

  if (-not $NoLaunchMuse) {
    $activateScript = Join-Path $MuseRoot "activate.ps1"
    $json = & $activateScript -Launch
    $info = $json | ConvertFrom-Json
    if ($info.launched) {
      Write-Host "[musewe] 已通过官方应用入口启动 Meta Muse。" -ForegroundColor Cyan
    } elseif ($info.pid -gt 0) {
      Write-Host "[musewe] 检测到 Meta Muse 已在运行（PID $($info.pid)），将直接挂载透明壁纸窗口（无需重启 Muse）。" -ForegroundColor Cyan
    }
  }

  if (Test-Path -LiteralPath $PinnedHost -PathType Leaf) {
    Start-Process -FilePath "wscript.exe" -ArgumentList ('//B //Nologo "{0}"' -f $PinnedHost) -WorkingDirectory $MuseRoot -WindowStyle Hidden
  } else {
    $node = Resolve-NodePath
    if (-not $node) {
      throw "未找到 Node.js，请先安装 Node.js 22+。"
    }
    Start-Process -FilePath "wscript.exe" -ArgumentList ('//B //Nologo "{0}" "{1}"' -f $DaemonHost, $node) -WorkingDirectory $MuseRoot -WindowStyle Hidden
  }

  for ($i = 0; $i -lt 25; $i++) {
    Start-Sleep -Milliseconds 200
    $status = Get-DaemonStatus
    if ($status -and $status.ok) { break }
  }

  if (-not ($status -and $status.ok)) {
    throw "后台守护启动超时，请查看 %APPDATA%\MuseWE\daemon.log。"
  }

  Write-Host "[musewe] 启动完成！点击顶部挂件或按 Ctrl+Alt+W 打开壁纸设置，按 Ctrl+Alt+Q 快捷切换。" -ForegroundColor Green
} catch {
  $msg = $_.Exception.Message
  Write-LaunchLog $msg
  Write-Host "[musewe] $msg" -ForegroundColor Red
  exit 1
}
