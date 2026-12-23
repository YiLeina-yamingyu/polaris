Option Explicit
' Hidden-console launcher for the desktop shortcut.
Dim sh
Dim fso
Dim baseDir
Dim nodeExe
Dim cmdLine
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
baseDir = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
nodeExe = sh.ExpandEnvironmentStrings("%USERPROFILE%") & "\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
sh.CurrentDirectory = baseDir
If fso.FileExists(nodeExe) Then
  cmdLine = Chr(34) & nodeExe & Chr(34) & " " & Chr(34) & baseDir & "\scripts\launch.js" & Chr(34)
Else
  cmdLine = "node " & Chr(34) & baseDir & "\scripts\launch.js" & Chr(34)
End If
sh.Run cmdLine, 0, False
