@echo off
setlocal
cd /d "%~dp0"
set "ZG_NODE=node.exe"
if exist "%LOCALAPPDATA%\nodejs\node.exe" set "ZG_NODE=%LOCALAPPDATA%\nodejs\node.exe"
"%ZG_NODE%" launch.mjs
if errorlevel 1 (
  echo Zhiguang Studio needs Node.js 24.13+ and a writable data folder.
  pause
)
