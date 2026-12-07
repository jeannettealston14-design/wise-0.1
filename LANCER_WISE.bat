@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\launch_wise.ps1"
if errorlevel 1 (
  echo.
  echo [ERREUR] Impossible de demarrer WISE. Consultez les logs dans le dossier data\.
)
echo.
pause
