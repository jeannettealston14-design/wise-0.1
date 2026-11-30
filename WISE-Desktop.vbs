Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
appDir = fso.GetParentFolderName(WScript.ScriptFullName)
WshShell.CurrentDirectory = appDir

launchUrl = "http://localhost:3000/?wise_app=1"
If WScript.Arguments.Count > 0 Then
  If WScript.Arguments(0) = "--onboarding" Then
    launchUrl = "http://localhost:3000/?wise_app=1&onboarding=1"
  End If
End If

Function IsWiseUp()
  On Error Resume Next
  Set http = CreateObject("MSXML2.XMLHTTP")
  http.Open "GET", "http://localhost:3000/api/sante", False
  http.Send
  If Err.Number = 0 And http.Status = 200 Then
    IsWiseUp = True
  Else
    IsWiseUp = False
  End If
  On Error GoTo 0
End Function

If Not IsWiseUp() Then
  WshShell.Run "node --use-system-ca """ & appDir & "\backend\server.mjs""", 0, False
  For i = 1 To 30
    WScript.Sleep 250
    If IsWiseUp() Then Exit For
  Next
End If

edgePath = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
chromePath = "C:\Program Files\Google\Chrome\Application\chrome.exe"

If fso.FileExists(edgePath) Then
  WshShell.Run """" & edgePath & """ --app=""" & launchUrl & """ --new-window", 1, False
ElseIf fso.FileExists(chromePath) Then
  WshShell.Run """" & chromePath & """ --app=""" & launchUrl & """ --new-window", 1, False
Else
  WshShell.Run launchUrl, 1, False
End If
