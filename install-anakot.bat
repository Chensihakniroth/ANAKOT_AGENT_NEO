@echo off
REM ============================================================================
REM  Anakot Agent - ONE-CLICK setup from THIS local tree.
REM
REM  Runs the repository's own dev-environment entry point, setup-anakot.ps1,
REM  which provisions everything from the files sitting next to this script:
REM  it stages the pinned uv (sha256-verified from pm/lock.json), installs the
REM  bootstrap Python, and hands the rest to pm. No git clone, no GitHub, no
REM  credentials - so it works on a VM with nothing preinstalled but Windows.
REM
REM  Usage:
REM    install-anakot.bat                 runtime only (CLI, TUI, gateway)
REM    install-anakot.bat --desktop       also build the Electron desktop app
REM    install-anakot.bat --migrate       seed .env + config.yaml from an
REM                                       existing Anakot home
REM    install-anakot.bat --check         preflight only, change nothing
REM
REM  Flags may be combined and given in any order.
REM
REM  Run it with a NON-elevated PowerShell/cmd. It never writes to Program Files.
REM
REM  WHY THE HOME MUST BE EXPORTED (do not remove this):
REM  Desktop launched from a shell shortcut inherits no ANAKOT_HOME, so the
REM  published launcher falls back to the DEFAULT home and finds no committed
REM  dependency environment - the app then dies on `No module named 'ruamel'`.
REM  Provisioning an isolated home is only half the job; it must also be
REM  recorded at User scope so a shortcut process can see it.
REM ============================================================================
setlocal EnableExtensions
cd /d "%~dp0"

set "CHECKONLY="
set "WITH_DESKTOP="
set "MIGRATE="

:parse
if "%~1"=="" goto :parsed
if /i "%~1"=="--check"   set "CHECKONLY=1"
if /i "%~1"=="--desktop" set "WITH_DESKTOP=1"
if /i "%~1"=="--migrate" set "MIGRATE=1"
shift
goto :parse
:parsed

echo.
echo  ============================================================
echo   Anakot Agent - one-click setup from this local tree
echo  ============================================================
echo.

REM --- isolate user data so a VM test cannot adopt a real profile -------------
if not defined ANAKOT_HOME set "ANAKOT_HOME=%LOCALAPPDATA%\anakot-regen"
echo  ANAKOT_HOME = %ANAKOT_HOME%
echo  tree        = %~dp0
if defined WITH_DESKTOP echo  desktop     = yes (Electron app will be built)
if defined MIGRATE     echo  migrate     = yes (seed config/.env from an existing home)
echo.

REM --- preflight: PowerShell present ------------------------------------------
where powershell.exe >nul 2>nul
if errorlevel 1 (
  echo  [X] PowerShell was not found on PATH.
  echo      Windows 10/11 ships it. Run this from a normal PowerShell window:
  echo        cd "%~dp0"
  echo        .\setup-anakot.ps1 -RuntimeOnly
  echo.
  goto :fail
)

REM --- preflight: the entry point sits beside us -------------------------------
if not exist "%~dp0setup-anakot.ps1" (
  echo  [X] setup-anakot.ps1 is not next to this script.
  echo      Keep install-anakot.bat in the ROOT of the tree it should install.
  echo.
  goto :fail
)

REM --- preflight: pm/lock.json drives the pins ---------------------------------
if not exist "%~dp0pm\lock.json" (
  echo  [X] pm\lock.json is missing - setup cannot resolve the uv/python pins.
  echo      The tree looks incomplete. Re-copy it in full.
  echo.
  goto :fail
)

REM --- preflight: the desktop build stage needs install.ps1 --------------------
if defined WITH_DESKTOP if not exist "%~dp0scripts\install.ps1" (
  echo  [X] --desktop given but scripts\install.ps1 is missing.
  echo      The tree looks incomplete. Re-copy it in full.
  echo.
  goto :fail
)

REM --- preflight: --migrate needs its helper -----------------------------------
if defined MIGRATE if not exist "%~dp0migrate-anakot-home.ps1" (
  echo  [X] --migrate given but migrate-anakot-home.ps1 is missing.
  echo      The tree looks incomplete. Re-copy it in full.
  echo.
  goto :fail
)

REM --- sanity: refuse to install onto a directory junction ---------------------
REM  %LOCALAPPDATA%\anakot\anakot-agent is often a junction into a live dev
REM  checkout, and an install there is git surgery on that checkout.
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$p = Join-Path $env:LOCALAPPDATA 'anakot\anakot-agent'; if (Test-Path -LiteralPath $p) { $i = Get-Item -LiteralPath $p -Force; if ($i.LinkType) { Write-Host ('  [!] ' + $p + ' is a ' + $i.LinkType + ' -> ' + $i.Target); Write-Host '  [!] A real install would operate on that target. This script does NOT clone, so it will not touch it - but be aware.'; exit 1 } }"
if errorlevel 1 (
  echo.
  echo  Continuing anyway - this script only provisions in the tree above.
  echo.
)

echo  [OK] Preflight passed.
echo.

if defined CHECKONLY (
  echo  --check given: nothing was changed. Re-run without --check to provision.
  echo.
  pause
  exit /b 0
)

echo  Provisioning (this is a long first run; it downloads uv + Python)...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-anakot.ps1" -RuntimeOnly
set "RC=%ERRORLEVEL%"
echo.
if not "%RC%"=="0" (
  echo  [X] setup-anakot.ps1 exited %RC%. The output above is the reason.
  goto :fail
)

REM --- record the home at USER scope so a shortcut launch resolves it -----------
REM  Also pins ANAKOT_RUNTIME_DIR: a shortcut process must find the SAME tool
REM  store the provisioner used, or it resolves a different interpreter.
echo.
echo  Recording the home for shortcut launches (User scope)...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$home_ = $env:ANAKOT_HOME; $rt = if ($env:ANAKOT_RUNTIME_DIR) { $env:ANAKOT_RUNTIME_DIR } else { Join-Path $env:LOCALAPPDATA 'anakot\tools' }; [Environment]::SetEnvironmentVariable('ANAKOT_HOME', $home_, 'User'); [Environment]::SetEnvironmentVariable('ANAKOT_RUNTIME_DIR', $rt, 'User'); Write-Host ('  ANAKOT_HOME        = ' + [Environment]::GetEnvironmentVariable('ANAKOT_HOME','User')); Write-Host ('  ANAKOT_RUNTIME_DIR = ' + [Environment]::GetEnvironmentVariable('ANAKOT_RUNTIME_DIR','User'))"
if errorlevel 1 echo  [!] Could not record the User-scope variables; a Desktop shortcut will not find this install.

REM --- optional: seed config + secrets from an existing home --------------------
if not defined MIGRATE goto :after_migrate
echo.
echo  ============================================================
echo   Migrating config + secrets from an existing Anakot home...
echo  ============================================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0migrate-anakot-home.ps1" -Destination "%ANAKOT_HOME%"
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" (
  echo.
  echo  [!] Migration exited %RC%. The fresh home is still usable - it will
  echo      just open the provider setup screen. Nothing was destroyed.
  echo.
)
:after_migrate

REM --- optional desktop build --------------------------------------------------
REM  The desktop is an install.ps1 STAGE, not a setup-anakot.ps1 flag: setup only
REM  provisions the runtime. -Stage desktop runs Invoke-SourceCompletion $true,
REM  which builds the Electron app from the source tree and needs no clone, so
REM  the 'repository' stage is never reached.
REM
REM  -InstallDir is REQUIRED here. install.ps1 defaults it to
REM  "$LOCALAPPDATA\anakot\anakot-agent" (or "$ANAKOT_HOME\anakot-agent" when
REM  ANAKOT_HOME is set) - so on any machine that already has an Anakot install,
REM  the desktop would be built from THAT older checkout instead of this tree.
REM  Point it at ourselves. %~dp0 carries a trailing backslash, which would make
REM  the last argument look escaped, so trim it.
REM  NB: goto below, not an if-block - a 'set' inside a parenthesised block is
REM  not visible to %RC% in that same block (cmd expands the block at parse time).
if not defined WITH_DESKTOP goto :done

echo  ============================================================
echo   Building the desktop app (pnpm + Electron)...
echo  ============================================================
echo.
set "SRCDIR=%~dp0"
set "SRCDIR=%SRCDIR:~0,-1%"
echo  building from: %SRCDIR%
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install.ps1" -Stage desktop -NonInteractive -InstallDir "%SRCDIR%"
set "RC=%ERRORLEVEL%"
echo.
if not "%RC%"=="0" (
  echo  [!] Desktop build stage exited %RC%.
  echo      The RUNTIME is provisioned and usable; only the desktop app failed.
  echo      Retry just this step with:
  echo        scripts\install.ps1 -Stage desktop -NonInteractive -InstallDir "%SRCDIR%"
  echo.
  goto :fail
)
echo  [OK] Desktop app built.
echo.

:done
echo  ============================================================
echo   [OK] Setup complete.
echo  ============================================================
echo.
echo  To use it, open PowerShell in this folder and run:
echo.
echo      .\activate.ps1
echo.
echo  That puts the pm environment on PATH for the session. Then start
echo  Anakot however you normally would.
echo.
pause
exit /b 0

:fail
echo  Setup did NOT complete. Nothing was left half-installed on purpose;
echo  re-running this script is safe and resumes.
echo.
pause
exit /b 1
