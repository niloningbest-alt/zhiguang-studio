@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0app\tools" || goto error
if not exist "node.exe" goto install
if not exist "ffmpeg.exe" goto install
if not exist "ffprobe.exe" goto install
goto check

:install
echo 首次启动只从 nodejs.org 和 www.gyan.dev 下载本机工具，约 220 MB。
echo 不上传资料，不连接模型。下载后核对 SHA-256。请保持窗口开启。
if exist "node.exe" goto video
curl.exe --fail --show-error --progress-bar --retry 2 --max-time 600 --proto "=https" --output node.part "https://nodejs.org/dist/v26.13.1/win-x64/node.exe"
if errorlevel 1 goto error
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; function Get-StudioDigest($name){$stream=[IO.File]::OpenRead($name);try{return [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($stream)).Replace('-','')}finally{$stream.Dispose()}}; if((Get-StudioDigest 'node.part') -ne 'F5109DC868EC38703AD8F305E0ACEECE717CB60D4889873F434017AF4E96CCCB'){exit 1}; [IO.File]::Move('node.part','node.exe')"
if errorlevel 1 goto error
:video
if exist "ffmpeg.exe" if exist "ffprobe.exe" goto check
curl.exe --fail --show-error --progress-bar --retry 2 --max-time 600 --proto "=https" --output ffmpeg.part "https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-9.1-essentials_build.zip"
if errorlevel 1 goto error
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; function Get-StudioDigest($name){$stream=[IO.File]::OpenRead($name);try{return [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($stream)).Replace('-','')}finally{$stream.Dispose()}}; if((Get-StudioDigest 'ffmpeg.part') -ne 'B9BBBB3ACECE000CBEEC994F856649354E52C773807841E78908374B24D658FD'){exit 1}; [void][Reflection.Assembly]::LoadWithPartialName('System.IO.Compression.FileSystem'); $zip=[IO.Compression.ZipFile]::OpenRead([IO.Path]::GetFullPath('ffmpeg.part')); try {foreach($name in 'ffmpeg.exe','ffprobe.exe'){if(![IO.File]::Exists($name)){[IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry('ffmpeg-9.1-essentials_build/bin/'+$name),[IO.Path]::GetFullPath($name))}}} finally {$zip.Dispose()}; [IO.File]::Delete('ffmpeg.part')"
if errorlevel 1 goto error
:check
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; function Get-StudioDigest($name){$stream=[IO.File]::OpenRead($name);try{return [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($stream)).Replace('-','')}finally{$stream.Dispose()}}; $sha=@{'node.exe'='F5109DC868EC38703AD8F305E0ACEECE717CB60D4889873F434017AF4E96CCCB';'ffmpeg.exe'='ED8F66CB877087A96F5BBB40A2944F0E764F2AD8870D5CB647360D912E62BC07';'ffprobe.exe'='DF0199F606FAA88E9AD192732A7C3987ACFB647663534C297772E17730611A08'}; foreach($file in $sha.Keys){if((Get-StudioDigest $file) -ne $sha[$file]){exit 1}}"
if errorlevel 1 goto error
cd /d "%~dp0app" || goto error
call Start.cmd %*
exit /b %errorlevel%
:error
echo 工具下载或校验失败。请检查网络、磁盘空间和解压目录，或改用完整离线包。
pause
exit /b 1
