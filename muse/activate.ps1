param([switch]$Launch)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

$family = 'Facebook.Muse_8xx8rvfyw5nnt'
$appId = "$family!App"
$sessionId = [Diagnostics.Process]::GetCurrentProcess().SessionId
$pkg = $null
try {
  $pkg = Get-AppxPackage -Name 'Facebook.Muse' | Where-Object PackageFamilyName -eq $family |
    Sort-Object Version -Descending | Select-Object -First 1
} catch {
  $pkg = $null
}

$exe = $null
$version = ''
if ($pkg) {
  $app = (Get-AppxPackageManifest $pkg).Package.Applications.Application | Where-Object Id -eq 'App'
  if ($app.Executable -ne 'Muse.Root.exe' -or $app.EntryPoint -ne 'Windows.FullTrustApplication') {
    throw 'Muse 的应用清单已变更，无法确认桌面入口。'
  }
  $exe = Join-Path $pkg.InstallLocation $app.Executable
  $version = $pkg.Version.ToString()
} else {
  $fallback = @(Get-Process -Name 'Muse.Root' -ErrorAction SilentlyContinue | Where-Object {
    $_.SessionId -eq $sessionId -and $(try { $_.Path -match '\\WindowsApps\\Facebook\.Muse_([0-9.]+)_x64__8xx8rvfyw5nnt\\Muse\.Root\.exe$' } catch { $false })
  })
  if ($fallback.Count -gt 0) {
    $exe = $fallback[0].Path
    if ($exe -match 'Facebook\.Muse_([0-9.]+)_') { $version = $Matches[1] }
  } else {
    throw '未找到 Microsoft Store 版 Meta Muse（Facebook.Muse）。'
  }
}

$running = @(Get-Process -Name 'Muse.Root' -ErrorAction SilentlyContinue | Where-Object {
  $_.SessionId -eq $sessionId -and $(try { $_.Path -eq $exe } catch { $false })
})
if ($running.Count -gt 1) {
  $withWindow = @($running | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero })
  if ($withWindow.Count -eq 1) { $running = $withWindow }
}
$launched = $false
if ($Launch -and -not $running.Count) {
  if (-not $pkg) { throw '当前环境无法访问 Store 应用清单以启动 Meta Muse，请先手动打开 Meta Muse。' }
  # Launch the normal Store entry. The wallpaper is an independent window.
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace MuseWe {
    public static class Activation {
        [ComImport, Guid("2E941141-7F97-4756-BA1D-9DECDE894A3D"),
         InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IApplicationActivationManager {
            uint ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string appId,
                [MarshalAs(UnmanagedType.LPWStr)] string arguments, uint options);
        }
        [DllImport("ole32.dll", ExactSpelling = true, PreserveSig = false)]
        static extern void CoCreateInstance(ref Guid clsid, IntPtr outer, uint context,
            ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IApplicationActivationManager result);

        public static uint Start(string appId) {
            Guid clsid = new Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C");
            Guid iid = typeof(IApplicationActivationManager).GUID;
            IApplicationActivationManager manager;
            CoCreateInstance(ref clsid, IntPtr.Zero, 4, ref iid, out manager);
            return manager.ActivateApplication(appId, "", 2);
        }
    }
}
'@
  $mainId = [MuseWe.Activation]::Start($appId)
  $launched = $true
} elseif ($running.Count -eq 1) {
  $mainId = $running[0].Id
} elseif ($running.Count -gt 1) {
  throw '检测到多个 Muse 实例，已保留所有窗口。请先完全退出 Muse。'
} else {
  $mainId = 0
}

[pscustomobject]@{
  appId = $appId
  version = $version
  executable = $exe
  pid = $mainId
  launched = $launched
} | ConvertTo-Json -Compress
