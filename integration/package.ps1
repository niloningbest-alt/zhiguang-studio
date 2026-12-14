param(
  [Parameter(Mandatory=$true)][string] $OutputDirectory,
  [Parameter(Mandatory=$true)][string] $FFmpegRoot,
  [string] $NodeExe=(Get-Command node.exe).Source
)
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$dist=Join-Path $OutputDirectory 'Zhiguang-Studio-G3'
$archive=Join-Path $OutputDirectory 'Zhiguang-Studio-G3-Windows.zip'
if((Test-Path -LiteralPath $dist) -or (Test-Path -LiteralPath $archive)){throw '请使用空白输出目录，避免覆盖旧版。'}
$app=Join-Path $dist 'app'
New-Item -ItemType Directory -Path $app | Out-Null
# Distribution allowlist. Do not walk a data folder or copy an entire checkout.
function Copy-StudioRuntimeFile([string] $Source,[string] $Target){
  $to=Join-Path $app $Target
  [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($to)) | Out-Null
  Copy-Item -LiteralPath $Source -Destination $to
}
foreach($name in @('Start.cmd','launch.mjs','design/v1.2/index.html','contracts/c1.mjs','contracts/g3.mjs','fixtures/mock.mjs',
  'fixtures/kit/actor.png','fixtures/kit/product.png','fixtures/kit/product.mp4','fixtures/kit/silent.mp4',
  'fixtures/kit/show.mp4','fixtures/kit/show2.mp4','fixtures/kit/dialogue.mp4',
  'catalog/index.mjs','catalog/view.mjs','catalog/view.css','planning/index.mjs','editing/index.mjs',
  'core/server.mjs','core/store.mjs','core/studio.mjs','core/engine.mjs','core/media-http.mjs','core/originals.mjs',
  'core/production.mjs','core/local-video.mjs','core/returned-media.mjs','core/queue/index.mjs','adapters/catalog/index.mjs','adapters/catalog/view.mjs',
  'adapters/catalog/view.css','adapters/media/index.mjs','adapters/media/validation.mjs','adapters/media/files.mjs',
  'ui/app.mjs','ui/app.css','ui/creative.mjs','ui/creative.css','ui/media.mjs','ui/media.css','ui/page.mjs')){
  Copy-StudioRuntimeFile (Join-Path $root $name) $name
}
Copy-StudioRuntimeFile $NodeExe 'tools/node.exe'
Copy-StudioRuntimeFile (Join-Path (Split-Path $NodeExe) 'LICENSE') 'tools/node-LICENSE.txt'
foreach($name in @('ffmpeg.exe','ffprobe.exe')){
  Copy-StudioRuntimeFile (Join-Path $FFmpegRoot "bin/$name") "tools/$name"
}
Copy-StudioRuntimeFile (Join-Path $FFmpegRoot 'LICENSE') 'tools/ffmpeg-LICENSE.txt'
Copy-StudioRuntimeFile (Join-Path $FFmpegRoot 'README.txt') 'tools/ffmpeg-README.txt'
$inner=Join-Path $app 'Start.cmd'
[IO.File]::WriteAllText($inner,([IO.File]::ReadAllText($inner) -replace '\r?\n',[Environment]::NewLine),[Text.UTF8Encoding]::new($false))
$cmd="@echo off\r\ncd /d ""%~dp0app""\r\ncall Start.cmd %*\r\n".Replace('\r\n',[Environment]::NewLine)
[IO.File]::WriteAllText((Join-Path $dist 'Start.cmd'),$cmd,[Text.Encoding]::ASCII)
$readme=@'
织光 Studio G3   |   Windows 64 位 · 离线试用
请先完整解压到单独的新目录，再双击最外层 Start.cmd，保持窗口开启。
如浏览器未打开，请访问 http://127.0.0.1:47831/ 。如有旧版本运行，先关闭旧窗口。

1. 点右上角创作台，选灰色无袖背心的「对白 10 秒 + 展示 11 秒」。也可选单段或无人开场。
2. 核对分镜，送往制作中心核价，确认分镜与模拟报价，再点确认制作本机样片。
3. 制作完成后去审片，播放、拖动或点击第二段，下载 MP4。退回后在制作中心确认重做，再次送审。
4. 自己的款式请在创作台展开「使用自己的款式、原图与原片」。先登记完整 PNG 并审核，逐段绑定。确认报价后在制作中心分段选取合规 MP4，按本机原片免费送剪。

样片来自原创合成动画和电脑语音。示例的改版演示镜头构图变化。模型、经营数据和费用均为演练，真实平台关闭。不自动登录，不发布作品。
「新方案」和「生成模拟样片」保留旧演练流程，只能导出模拟清单。实际 MP4 使用创作台和本机剪辑。
使用 Ctrl+C 停止服务。关机前请等待当前文件核验结束。备份时关闭服务并复制整个 zhiguang-data 目录，数据库与媒体不可分开恢复。不要上传此目录。
此包独立保存数据。不要覆盖其他版本，不包含任何旧用户数据库。

依赖为 Node.js、FFmpeg、ffprobe。相应许可与构建信息在 app/tools 内。
Node.js https://nodejs.org/dist/
FFmpeg 构建与配套源代码 https://www.gyan.dev/ffmpeg/builds/ （具体源代码版本见 ffmpeg-README.txt）
'@
[IO.File]::WriteAllText((Join-Path $dist '使用说明.txt'),$readme,[Text.UTF8Encoding]::new($true))
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($dist,$archive,[IO.Compression.CompressionLevel]::Optimal,$true)
Get-FileHash -LiteralPath $archive -Algorithm SHA256
