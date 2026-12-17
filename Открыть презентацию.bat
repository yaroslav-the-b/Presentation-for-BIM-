@echo off
chcp 866 >nul
setlocal
title Bashnya "Tornado" - interaktivnaya prezentaciya
cd /d "%~dp0"

echo.
echo   Bashnya "Tornado" - interaktivnaya prezentaciya
echo   Server: http://127.0.0.1:8777
echo   Ne zakryvayte eto okno vo vremya pokaza. Ctrl+C - ostanovit.
echo.

if exist "%~dp0server.ps1" goto powershell
if exist "%~dp0server.py" goto python
goto plain

:powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
goto end

:python
python "%~dp0server.py"
goto end

:plain
echo   Ne nayden server.ps1 - probuem obychnyy server Python.
python -m http.server 8777 --bind 127.0.0.1
goto end

:end
echo.
echo   Server ostanovlen.
pause
