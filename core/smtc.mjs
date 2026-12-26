import { execFile } from "node:child_process";

const QUERY_SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
  function Await($WinRtTask, $ResultType) {
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($WinRtTask))
    $netTask.Wait(-1) | Out-Null
    return $netTask.Result
  }
  [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null
  $mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
  $sess = $mgr.GetCurrentSession()
  if (-not $sess) { Write-Output '{"active":false}'; exit 0 }
  $info = $sess.GetPlaybackInfo()
  $tl = $sess.GetTimelineProperties()
  $props = Await ($sess.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
  $out = @{
    active = $true
    title = [string]$props.Title
    artist = [string]$props.Artist
    album = [string]$props.AlbumTitle
    playing = ($info.PlaybackStatus.ToString() -eq 'Playing')
    position = [math]::Round($tl.Position.TotalSeconds, 1)
    duration = [math]::Round($tl.EndTime.TotalSeconds, 1)
  }
  $out | ConvertTo-Json -Compress
} catch {
  Write-Output '{"active":false}'
}
`;

const CONTROL_SCRIPT = (action) => `
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
  function Await($WinRtTask, $ResultType) {
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($WinRtTask))
    $netTask.Wait(-1) | Out-Null
    return $netTask.Result
  }
  [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null
  $mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
  $sess = $mgr.GetCurrentSession()
  if (-not $sess) { exit 1 }
  switch ('${action}') {
    'toggle' { [void](Await ($sess.TryTogglePlayPauseAsync()) ([bool])) }
    'next'   { [void](Await ($sess.TrySkipNextAsync()) ([bool])) }
    'prev'   { [void](Await ($sess.TrySkipPreviousAsync()) ([bool])) }
  }
  exit 0
} catch { exit 1 }
`;

export class SmtcService {
  constructor() {
    this._cached = { active: false };
    this._checkedAt = 0;
    this._inflight = null;
  }

  async getNowPlaying() {
    if (process.platform !== "win32") return { active: false };
    if (Date.now() - this._checkedAt < 2500) return this._cached;
    if (this._inflight) return this._inflight;
    this._inflight = new Promise((resolve) => {
      execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", QUERY_SCRIPT], { windowsHide: true, timeout: 4000, encoding: "utf8" }, (err, stdout) => {
        this._checkedAt = Date.now();
        if (!err && stdout) {
          try { this._cached = JSON.parse(String(stdout).trim()); } catch { this._cached = { active: false }; }
        } else {
          this._cached = { active: false };
        }
        resolve(this._cached);
      });
    }).finally(() => { this._inflight = null; });
    return this._inflight;
  }

  async control(action) {
    if (process.platform !== "win32") return false;
    if (!["toggle", "next", "prev"].includes(action)) return false;
    return new Promise((resolve) => {
      execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", CONTROL_SCRIPT(action)], { windowsHide: true, timeout: 4000 }, (err) => {
        this._checkedAt = 0;
        resolve(!err);
      });
    });
  }
}
