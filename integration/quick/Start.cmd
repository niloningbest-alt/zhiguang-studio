@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0app\tools" || goto error
echo 正在校验启动工具。首次安装或修复仅从 nodejs.org 和 www.gyan.dev 下载，最多约 220 MB。
echo 不上传资料，不连接模型。请保持窗口开启。
powershell.exe -NoProfile -NonInteractive -Command ^
  "$ErrorActionPreference='Stop';" ^
  "$sha=@{'node.exe'='F5109DC868EC38703AD8F305E0ACEECE717CB60D4889873F434017AF4E96CCCB';" ^
  "'ffmpeg.exe'='ED8F66CB877087A96F5BBB40A2944F0E764F2AD8870D5CB647360D912E62BC07';" ^
  "'ffprobe.exe'='DF0199F606FAA88E9AD192732A7C3987ACFB647663534C297772E17730611A08'};" ^
  "$zipSha='B9BBBB3ACECE000CBEEC994F856649354E52C773807841E78908374B24D658FD';" ^
  "function Test-StudioTool($name,$hash){" ^
  "  if(![IO.File]::Exists($name)){return $false};" ^
  "  $f=[IO.File]::OpenRead($name); $h=[Security.Cryptography.SHA256]::Create();" ^
  "  try{return [BitConverter]::ToString($h.ComputeHash($f)).Replace('-','') -eq $hash}finally{$f.Dispose();$h.Dispose()}" ^
  "};" ^
  "function Install-StudioFile($temp,$name,$hash){" ^
  "  if(!(Test-StudioTool $temp $hash)){throw ('校验失败 '+$name)};" ^
  "  if([IO.File]::Exists($name)){" ^
  "    $backup=[IO.Path]::GetFullPath($temp+'.bak'); [IO.File]::Replace($temp,$name,$backup); [IO.File]::Delete($backup)" ^
  "  }else{[IO.File]::Move($temp,$name)}" ^
  "};" ^
  "function Get-StudioTool($cache,$url,$hash){" ^
  "  if(Test-StudioTool $cache $hash){return};" ^
  "  if($env:ZG_TOOLS_OFFLINE -eq '1'){throw '离线校验未通过'};" ^
  "  $temp=$cache+'.'+[guid]::NewGuid()+'.tmp';" ^
  "  try{" ^
  "    curl.exe --fail --show-error --progress-bar --retry 2 --max-time 600 --proto '=https' --output $temp $url;" ^
  "    if($LASTEXITCODE -ne 0){throw '下载失败'}; Install-StudioFile $temp $cache $hash" ^
  "  }finally{[IO.File]::Delete($temp)}" ^
  "};" ^
  "if(!(Test-StudioTool 'node.exe' $sha['node.exe'])){" ^
  "  Get-StudioTool 'node.part' 'https://nodejs.org/dist/v26.13.1/win-x64/node.exe' $sha['node.exe'];" ^
  "  Install-StudioFile 'node.part' 'node.exe' $sha['node.exe']" ^
  "};" ^
  "$needed=foreach($name in 'ffmpeg.exe','ffprobe.exe'){if(!(Test-StudioTool $name $sha[$name])){$name}};" ^
  "if($needed){" ^
  "  Get-StudioTool 'ffmpeg.part' 'https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-9.1-essentials_build.zip' $zipSha;" ^
  "  [void][Reflection.Assembly]::LoadWithPartialName('System.IO.Compression.FileSystem');" ^
  "  $zip=[IO.Compression.ZipFile]::OpenRead([IO.Path]::GetFullPath('ffmpeg.part'));" ^
  "  try{foreach($name in $needed){" ^
  "    $temp=[IO.Path]::GetFullPath($name+'.'+[guid]::NewGuid()+'.tmp');" ^
  "    try{" ^
  "      [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry('ffmpeg-9.1-essentials_build/bin/'+$name),$temp);" ^
  "      Install-StudioFile $temp $name $sha[$name]" ^
  "    }finally{[IO.File]::Delete($temp)}" ^
  "  }}finally{$zip.Dispose()}; [IO.File]::Delete('ffmpeg.part')" ^
  "};" ^
  "foreach($name in $sha.Keys){if(!(Test-StudioTool $name $sha[$name])){throw ('启动校验失败 '+$name)}}"
if errorlevel 1 goto error
cd /d "%~dp0app" || goto error
call Start.cmd %*
exit /b %errorlevel%

:error
echo 工具下载或校验失败。请检查网络、磁盘空间和解压目录，关闭正在使用这些工具的窗口，再双击重试。
if not "%ZG_TOOLS_OFFLINE%"=="1" pause
exit /b 1
