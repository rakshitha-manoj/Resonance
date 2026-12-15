@echo off
rem Hardware dashboard: double-click to open the live status screen for the Resonance boards.
rem It opens dashboard\status\status.html in Chrome or Edge (the browsers that can read a USB serial port).
rem If Python is installed it serves the page on http://127.0.0.1:8765 so every feature works; otherwise it opens the file.
title Hardware dashboard
setlocal
set "HERE=%~dp0"
set "PAGE_DIR=%HERE%dashboard\status"
set "PORT=8765"

if not exist "%PAGE_DIR%\status.html" (
    echo Cannot find dashboard\status\status.html next to this file.
    echo Keep "Hardware dashboard.bat" in the Resonance project folder.
    pause
    exit /b 1
)

rem ---- pick a browser that supports Web Serial: Chrome first, then Edge ----
set "BROWSER="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" set "BROWSER=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not defined BROWSER if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"

rem ---- serve the page if Python is available ----
set "URL="
set "PY="
where python >nul 2>nul && set "PY=python"
if not defined PY where py >nul 2>nul && set "PY=py"
if defined PY (
    rem a server from an earlier launch may still be running; start one only if the port is free
    netstat -ano | findstr /r /c:"127.0.0.1:%PORT% .*LISTENING" >nul
    if errorlevel 1 (
        start "Hardware dashboard server (close this window to stop it)" /min /d "%PAGE_DIR%" %PY% -m http.server %PORT% --bind 127.0.0.1
        timeout /t 2 /nobreak >nul
    )
    set "URL=http://127.0.0.1:%PORT%/status.html"
) else (
    set "URL=file:///%PAGE_DIR:\=/%/status.html"
)

echo.
echo  Resonance - Hardware dashboard
echo  ------------------------------
echo  Page: %URL%
echo.
echo  1. Plug the MASTER board into this computer with a USB data cable.
echo  2. Close any PlatformIO / Arduino serial monitor (only one program can use the port).
echo  3. In the page, click "Connect master (USB)" and pick the master's COM port.
echo.

if defined BROWSER (
    start "" "%BROWSER%" --new-window "%URL%"
) else (
    echo Chrome or Edge was not found. Opening the default browser instead:
    echo the USB connection needs Chrome or Edge, but Replay and Demo work anywhere.
    start "" "%URL%"
)
timeout /t 6 >nul
endlocal
