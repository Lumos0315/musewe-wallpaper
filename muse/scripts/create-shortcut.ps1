$ErrorActionPreference = "Stop"
$MuseRoot = Split-Path $PSScriptRoot -Parent
$LaunchVbs = Join-Path $MuseRoot "scripts\launch-hidden.vbs"
$Desktop = [Environment]::GetFolderPath("Desktop")
$LinkPath = Join-Path $Desktop "Muse (壁纸模式).lnk"
$LocalIcon = Join-Path $MuseRoot "muse.ico"

$sourceIcon = $null
try {
  $pkg = Get-AppxPackage -Name "Facebook.Muse" -ErrorAction SilentlyContinue | Sort-Object Version -Descending | Select-Object -First 1
  if ($pkg -and $pkg.InstallLocation) {
    foreach ($rel in @("Assets\muse.ico", "Muse.Root.exe")) {
      $cand = Join-Path $pkg.InstallLocation $rel
      if (Test-Path -LiteralPath $cand -PathType Leaf) { $sourceIcon = $cand; break }
    }
  }
} catch {}

if (-not $sourceIcon) {
  $proc = Get-Process -Name "Muse.Root" -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($proc) {
    try {
      $dir = Split-Path $proc.Path -Parent
      foreach ($rel in @("Assets\muse.ico", "Muse.Root.exe")) {
        $cand = Join-Path $dir $rel
        if (Test-Path -LiteralPath $cand -PathType Leaf) { $sourceIcon = $cand; break }
      }
    } catch {}
  }
}

$iconPath = $null
if ($sourceIcon -and $sourceIcon -like "*.ico") {
  Copy-Item -LiteralPath $sourceIcon -Destination $LocalIcon -Force
  $iconPath = $LocalIcon
} elseif (Test-Path -LiteralPath $LocalIcon -PathType Leaf) {
  $iconPath = $LocalIcon
} elseif ($sourceIcon) {
  $iconPath = $sourceIcon
}

$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut($LinkPath)
$sc.TargetPath = Join-Path $env:WINDIR "System32\wscript.exe"
$sc.Arguments = "//B //Nologo `"$LaunchVbs`""
$sc.WorkingDirectory = $MuseRoot
$sc.Description = "启动 Meta Muse 并挂载 MuseWE 透明壁纸与挂件（独立于 Codex 版）"
if ($iconPath) { $sc.IconLocation = "$iconPath,0" }
$sc.Save()

Write-Host "[musewe] 已在桌面创建壁纸快捷方式：$LinkPath" -ForegroundColor Green
