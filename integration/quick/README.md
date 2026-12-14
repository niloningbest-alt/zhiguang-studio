# G3 轻量启动包

> 此处记录历史包。它不包含 [ZG-DEV-019 返工校验](../G3-RETURNED.md)，请保留原目录及数据。

Windows x64 · 2026-12-13 · 离线工作台的第二种包装方式

完整解压 **Zhiguang-Studio-G3-QuickStart.zip**，双击最外层 **Start.cmd**，保持窗口开启。首启需要能访问 nodejs.org 和 www.gyan.dev，下载总计约 220 MB。之后在原目录直接启动。脚本不上传素材、提示词、密钥或数据库，不会打开模型接口。若网络不通，请使用已准备好工具的完整版。旧目录和数据需单独保留。

本目录 Start.cmd 是发行包最外层的脚本，运行时要求旁边存在 app 目录。直接从源码启动用仓库根目录的 Start.cmd。两份脚本用途不同。轻量脚本使用 Windows 10/11 的 curl.exe、Windows PowerShell 和 .NET。工具写入发行目录内的 app/tools，不改系统 PATH 或注册表。只校验和安装下列锁定版本。

| 工具 | 地址及校验 |
| --- | --- |
| Node.js 26.13.1 | [Windows x64](https://nodejs.org/dist/v26.13.1/win-x64/node.exe)，校验可执行文件 SHA-256 |
| FFmpeg 9.1 essentials | [压缩包](https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-9.1-essentials_build.zip)，先校验 ZIP，再提取 ffmpeg.exe 和 ffprobe.exe。启动前复核三个程序的摘要 |

指纹见 [Start.cmd](Start.cmd)。若下载失效或校验不符，请停止并核对上游版本。脚本会报告错误，不自动切换来源。

## 维护者重新打包

1. 使用 [完整包脚本](../package.ps1) 在新的独立目录生成未运行过的发行包。以其中的静态文件作为白名单。不要从已使用的运行目录取文件。
2. 建立新发行目录，保留 app 下的运行代码、参考 PNG 和许可说明，略过三个 exe 与五个 MP4。外层使用本目录的 Start.cmd，按 CRLF 保存。使用说明开头说明首次联网和压缩素材。
3. 将原五个合成视频分别以同名压缩到新包 app/fixtures/kit。命令模板为 `ffmpeg -nostdin -v error -i INPUT.mp4 -map 0:v:0 -map "0:a?" -vf "hqdn3d=2.8:2.0:5:4" -threads 4 -preset medium -crf 22 -c:v libx264 -pix_fmt yuv420p -c:a copy -movflags +faststart OUTPUT.mp4`。只对演练素材做此操作。
4. 单独压缩发行目录，解压到另一新目录。执行两遍 `Start.cmd --check` 检查首次安装及依赖复用。按 [复测说明](../README.md) 在解压副本的 app 中运行 G3 浏览器脚本，脚本使用包内工具路径，测试文件不进包。轻量素材重新编码后衍生 MP4 的字节摘要与完整版不同。

[主版本报告](../G3-REPORT.md) · [工作台与回退](../README.md)

## 修复分支 · 启动中断后

若第一次启动被打断，请在同一解压目录重新双击最外层 **Start.cmd**。脚本先核对三个启动程序的 SHA-256。只为缺失或损坏的工具检查下载缓存，缓存不合格时重新下载。压缩包校验通过后，只解出指定条目至同目录临时文件。核对临时文件指纹后再替换损坏的程序，最后复核三份程序。下载失败或指纹不对时停止启动。正常的程序不重写。此过程只处理 app/tools 下的启动工具，原数据库与媒体不参与修复。

另一个目录占用端口时，先关闭对应服务窗口，再启动当前目录。相同位置的重复启动可复用已运行的工作台。若需要回退，请关闭修复版，回原目录打开旧版。不要将两套库或原件混用。

Windows 离线回归使用 `node integration/quick-check.mjs 工具目录 FFmpeg压缩包`，工具目录提供表中的三份合格程序。脚本在独立临时目录给外层启动器设置 ZG_TOOLS_OFFLINE=1，禁用下载，模拟坏缓存及中断后残留的半份程序。正式试用无需设置此项。详见[同版记录](../G3-REPAIR.md)。

## 当前分支 · ZG-DEV-018

本轮仅更新分支源码。下列历史包不含旧成片拒收修复。验证当前版本请按[独立复测步骤](../G3-RECOVERY.md)使用本次程序与配套测试素材。

## 二版返工 · ZG-DEV-017

使用本分支的 [发行白名单](../package.ps1)，保留新增的 core/local-video.mjs。试用包 Zhiguang-Studio-G3-Rework-5e6df21.zip 使用原轻量包的合成动画、测试参考图、工具版本和指纹。解压到全新目录，先关闭旧服务，双击最外层 Start.cmd。不要覆盖或迁移旧数据库。[二版操作和同版验证](../G3-REWORK.md)。
