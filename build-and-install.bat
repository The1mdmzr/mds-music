@echo off
title Building Md's Music
cd /d "%~dp0"
echo Building Md's Music, this takes a minute...
cargo tauri build
if errorlevel 1 (
  echo.
  echo Build failed. Send a screenshot of the red error above to Claude.
  pause
  exit /b 1
)
for %%f in ("src-tauri\target\release\bundle\nsis\*-setup.exe") do (
  echo Opening installer: %%~nxf
  start "" "%%f"
)
