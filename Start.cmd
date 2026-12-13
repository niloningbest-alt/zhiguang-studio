@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "ZG_NODE=node.exe"
if exist "%LOCALAPPDATA%\nodejs\node.exe" set "ZG_NODE=%LOCALAPPDATA%\nodejs\node.exe"
if exist "%~dp0tools\node.exe" set "ZG_NODE=%~dp0tools\node.exe"
"%ZG_NODE%" -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(+(a<24||(a===24&&b<13)))" >nul 2>&1
if errorlevel 1 (
  echo 未找到合适的 Node.js。请完整解压 Windows 启动包，或安装 Node.js 24.13 及以上版本。
  pause
  exit /b 1
)
"%ZG_NODE%" launch.mjs %*
if errorlevel 1 (
  echo 请检查端口、程序文件和数据目录权限。
  pause
  exit /b 1
)
