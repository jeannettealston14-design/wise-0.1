@echo off
cd /d "%~dp0"
echo Installation et configuration de l'application bureau WISE...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\Installer-WISE.ps1"
if errorlevel 1 (
  echo Echec de l'installation locale de WISE.
  pause
  exit /b 1
)
echo Installation terminee. Vous pouvez ouvrir WISE depuis l'icone Bureau "WISE".
