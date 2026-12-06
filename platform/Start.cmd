@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "work="
set "cache=%LOCALAPPDATA%\WiseLink Studio\components"
set "name=node-v24.22.3-win-x64"
set "node=%cache%\%name%\node.exe"
if /i "%PROCESSOR_ARCHITECTURE%"=="AMD64" goto archok
if /i "%PROCESSOR_ARCHITEW6432%"=="AMD64" goto archok
echo This edition requires Windows x64.
goto fail
:archok
if exist "%node%" goto run
echo WiseLink Studio - downloading desktop components for first launch...
if not exist "%cache%" mkdir "%cache%" || goto fail
set "work=%cache%\install-%RANDOM%-%RANDOM%-%RANDOM%"
mkdir "%work%" || goto fail
set "base=https://nodejs.org/dist/v24.22.3"
curl.exe -fsSL --retry 2 "%base%/%name%.zip" -o "%work%\node.zip" || goto fail
curl.exe -fsSL --retry 2 "%base%/SHASUMS256.txt" -o "%work%\sums.txt" || goto fail
set "expected="
for /f "usebackq tokens=1,2" %%A in ("%work%\sums.txt") do if "%%B"=="%name%.zip" set "expected=%%A"
if not defined expected goto fail
certutil.exe -hashfile "%work%\node.zip" SHA256 > "%work%\hash.txt" || goto fail
findstr.exe /i /x /c:"%expected%" "%work%\hash.txt" >nul || goto fail
tar.exe -xf "%work%\node.zip" -C "%work%" || goto fail
if not exist "%node%" move "%work%\%name%" "%cache%\" >nul
if not exist "%node%" goto fail
rd /s /q "%work%"
:run
"%node%" "%~dp0app\boot.cjs" "%cache%" %*
if errorlevel 1 goto fail
exit /b 0
:fail
echo WiseLink Studio could not start. Review the message above and check your connection.
if defined work if exist "%work%" rd /s /q "%work%"
pause
exit /b 1
