Option Explicit

' The installer pins the actual Node runtime in run-daemon.vbs. The source launcher
' can also supply an explicit Node path without installing a startup entry.
Const pinnedNode = "node.exe"

Function CommitFreeMiB()
  On Error Resume Next
  Dim memory, counters, available
  CommitFreeMiB = -1
  Set counters = GetObject("winmgmts:root\cimv2").ExecQuery( _
    "SELECT CommitLimit, CommittedBytes FROM Win32_PerfRawData_PerfOS_Memory")
  For Each memory In counters
    available = Fix((CDbl(memory.CommitLimit) - CDbl(memory.CommittedBytes)) / 1048576)
    If Err.Number = 0 And available >= 0 Then CommitFreeMiB = available
  Next
End Function

Dim shell, files, folder, daemon, node, dataDir, stopFile, initialToken
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
node = pinnedNode
If WScript.Arguments.Count > 0 Then
  If WScript.Arguments(0) = "--headroom" Then
    WScript.Echo CommitFreeMiB()
    WScript.Quit 0
  End If
  node = WScript.Arguments(0)
End If
folder = files.GetParentFolderName(files.GetParentFolderName(WScript.ScriptFullName))
shell.CurrentDirectory = folder
daemon = files.BuildPath(folder, "daemon.mjs")
dataDir = shell.Environment("Process")("MUSEWE_DATA_DIR")
If dataDir = "" Then dataDir = shell.ExpandEnvironmentStrings("%APPDATA%\MuseWE")
stopFile = files.BuildPath(dataDir, "muse-stop.token")

Function StopToken()
  On Error Resume Next
  Dim file
  StopToken = ""
  If Not files.FileExists(stopFile) Then Exit Function
  Set file = files.OpenTextFile(stopFile, 1)
  StopToken = file.ReadAll
  file.Close
End Function

Sub LogFailure(message)
  On Error Resume Next
  Dim file
  If Not files.FolderExists(dataDir) Then files.CreateFolder(dataDir)
  Set file = files.OpenTextFile(files.BuildPath(dataDir, "launcher.log"), 8, True)
  file.WriteLine "[" & Now & "] " & message
  file.Close
End Sub

Function RunDaemon()
  On Error Resume Next
  Dim code
  code = shell.Run("""" & node & """ """ & daemon & """", 0, True)
  If Err.Number <> 0 Then code = Err.Number
  RunDaemon = code
End Function

Dim delays, attempt, started, code, seconds, free
delays = Array(5, 15, 45, 120)
attempt = 0
initialToken = StopToken()
Do While files.FileExists(daemon) And StopToken() = initialToken
  started = Now
  code = RunDaemon()
  If code = 0 Or StopToken() <> initialToken Then WScript.Quit 0
  If DateDiff("s", started, Now) >= 600 Then attempt = 0
  Do
    If attempt > UBound(delays) Then
      LogFailure "daemon exit=" & code & " retry limit reached"
      WScript.Quit 1
    End If
    LogFailure "daemon exit=" & code & " retry in " & delays(attempt) & "s"
    For seconds = 1 To delays(attempt)
      WScript.Sleep 1000
      If StopToken() <> initialToken Or Not files.FileExists(daemon) Then WScript.Quit 0
    Next
    attempt = attempt + 1
    free = CommitFreeMiB()
    If free < 0 Or free >= 256 Then Exit Do
    LogFailure "low commit headroom=" & free & "MiB"
  Loop
Loop
