param([switch]$Offline)
$ErrorActionPreference = 'Stop'
$bin = Join-Path $PSScriptRoot 'bin'
$cache = Join-Path $PSScriptRoot '.build'
$hostDir = Join-Path $PSScriptRoot 'host'
$sdkVersion = '1.0.3405.78'
$sdkSha512 = 'Li1SDl68kXdf+TMX3yRxtxizNhuoRlhQ6zcAP8Q+kh2KLeDnQ8hPIyglzvK1Ymy+pgATEJHkuyjWepT7IrmXXw=='
$nuget = Join-Path $cache 'webview2.nupkg'
$fx = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$csc = Join-Path $fx 'csc.exe'
if (-not (Test-Path -LiteralPath $csc)) { throw '需要 Windows x64 的 .NET Framework 4.8。' }
foreach ($dir in @($cache, $bin)) { [void][IO.Directory]::CreateDirectory($dir) }
if (-not (Test-Path -LiteralPath $nuget)) {
  if ($Offline) { throw "离线编译缺少 $nuget" }
  $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$sdkVersion/microsoft.web.webview2.$sdkVersion.nupkg"
  Write-Host "正在下载 Microsoft.Web.WebView2 $sdkVersion SDK …"
  Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $nuget -TimeoutSec 90
}
$sha = [Security.Cryptography.SHA512]::Create()
try { $digest = [Convert]::ToBase64String($sha.ComputeHash([IO.File]::ReadAllBytes($nuget))) }
finally { $sha.Dispose() }
if ($digest -cne $sdkSha512) { throw "WebView2 SDK 校验失败，请检查 $nuget。" }

Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::OpenRead($nuget)
try {
  foreach ($entry in @('lib/net462/Microsoft.Web.WebView2.Core.dll', 'lib/net462/Microsoft.Web.WebView2.Wpf.dll',
                       'build/native/x64/WebView2Loader.dll', 'LICENSE.txt', 'NOTICE.txt')) {
    $name = [IO.Path]::GetFileName($entry)
    if ($name -like '*.txt') { $name = 'WebView2-' + $name }
    [IO.Compression.ZipFileExtensions]::ExtractToFile($archive.GetEntry($entry), (Join-Path $bin $name), $true)
  }
} finally { $archive.Dispose() }
$refs = @('System.dll','System.Core.dll','System.Web.Extensions.dll','System.Drawing.dll','System.Xaml.dll','System.Windows.Forms.dll',
  "$fx\WPF\WindowsBase.dll", "$fx\WPF\PresentationCore.dll","$fx\WPF\PresentationFramework.dll",
  "$bin\Microsoft.Web.WebView2.Core.dll", "$bin\Microsoft.Web.WebView2.Wpf.dll")
$sources = Get-ChildItem -LiteralPath $hostDir -Filter '*.cs' | ForEach-Object FullName
& $csc /nologo /target:winexe /optimize+ /platform:x64 /codepage:65001 "/win32manifest:$hostDir\app.manifest" "/out:$bin\MuseWE.exe" ($refs | ForEach-Object { "/r:$_" }) $sources
if ($LASTEXITCODE -ne 0) { throw 'MuseWE 编译失败。' }
Copy-Item -LiteralPath "$hostDir\MuseWE.exe.config" -Destination $bin -Force
& node.exe (Join-Path $PSScriptRoot 'bundle.mjs')
if ($LASTEXITCODE -ne 0) { throw '壁纸引擎打包失败。' }
Write-Host "MuseWE 构建完成  $bin"
