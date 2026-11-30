param(
  [switch]$NoLaunch
)

$ErrorActionPreference = 'Stop'
$AppRoot = Split-Path -Parent $PSScriptRoot
$VbsPath = Join-Path $AppRoot 'WISE-Desktop.vbs'

Write-Host "=== Installation locale de WISE (Application Bureau Windows) ===" -ForegroundColor Cyan

# 1. Vérification Node.js
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Error "Node.js 22+ est requis pour exécuter WISE en local. Installe Node.js puis relance ce programme."
}
$nodeVer = & node --use-system-ca -v
Write-Host "[OK] Runtime Node détecté : $nodeVer" -ForegroundColor Green

# 2. Vérification moteur serveur
if (-not (Test-Path (Join-Path $AppRoot 'backend\server.mjs'))) {
  Write-Error "Fichier backend\server.mjs introuvable dans $AppRoot"
}
& node --use-system-ca --check (Join-Path $AppRoot 'backend\server.mjs')
Write-Host "[OK] Intégrité syntaxique serveur vérifiée." -ForegroundColor Green

# 3. Création d'un raccourci Bureau & Menu Démarrer Windows (.lnk) sans terminal noir
$wsh = New-Object -ComObject WScript.Shell
$desktopDir = [Environment]::GetFolderPath('Desktop')
$startMenuDir = Join-Path ([Environment]::GetFolderPath('Programs')) 'WISE'
if (-not (Test-Path $startMenuDir)) {
  New-Item -ItemType Directory -Path $startMenuDir -Force | Out-Null
}

$targets = @(
  (Join-Path $desktopDir 'WISE.lnk'),
  (Join-Path $startMenuDir 'WISE.lnk')
)

$wiseIco = Join-Path $AppRoot 'frontend\wise-icon.ico'
$edgeExe = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$chromeExe = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$iconFile = if (Test-Path $wiseIco) { "$wiseIco,0" } elseif (Test-Path $edgeExe) { "$edgeExe,0" } elseif (Test-Path $chromeExe) { "$chromeExe,0" } else { "$env:SystemRoot\System32\shell32.dll,21" }

foreach ($lnkPath in $targets) {
  $shortcut = $wsh.CreateShortcut($lnkPath)
  $shortcut.TargetPath = "$env:SystemRoot\System32\wscript.exe"
  $shortcut.Arguments = "`"$VbsPath`""
  $shortcut.WorkingDirectory = $AppRoot
  $shortcut.Description = "WISE — Application d'étude et tuteur IA"
  $shortcut.IconLocation = $iconFile
  $shortcut.Save()
  Write-Host "[OK] Raccourci créé : $lnkPath" -ForegroundColor Green
}

if (-not $NoLaunch) {
  Write-Host "[LANCEMENT] Ouverture de WISE avec l'assistant de configuration (5 étapes)..." -ForegroundColor Yellow
  Start-Process -FilePath "$env:SystemRoot\System32\wscript.exe" -ArgumentList "`"$VbsPath`" --onboarding" -WorkingDirectory $AppRoot
}
