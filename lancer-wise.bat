@echo off
cd /d "%~dp0"
echo Demarrage de WISE / Agent Pedagogue sur http://localhost:3000 ...
start "" http://localhost:3000
node --use-system-ca backend/server.mjs
pause
