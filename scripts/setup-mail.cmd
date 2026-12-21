@echo off
rem Double-click launcher for scripts\setup-mail.ps1 (the Windows twin of
rem setup-mail.sh). Keeps the window open when launched from Explorer, and
rem forwards -User / -Password / -SmtpHost / -Port / -Tls unchanged:
rem
rem   scripts\setup-mail.cmd
rem   scripts\setup-mail.cmd -User you@gmail.com -Password "abcd efgh ijkl mnop"
rem   scripts\setup-mail.cmd -SmtpHost 127.0.0.1 -Port 1025 -Tls none
setlocal

set "DOUBLE_CLICKED="
echo %cmdcmdline% | find /i "%~f0" >nul 2>&1 && set "DOUBLE_CLICKED=1"

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-mail.ps1" %*
set "CODE=%ERRORLEVEL%"

if "%CODE%"=="0" goto :end

echo.
if defined DOUBLE_CLICKED (
    echo setup-mail failed with exit code %CODE%.
    pause
) else (
    echo setup-mail failed with exit code %CODE%.
)

:end
exit /b %CODE%
