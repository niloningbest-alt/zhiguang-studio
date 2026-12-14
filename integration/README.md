# G3 本机演练与复测

[当前返工验收及回退](G3-RETURNED.md) · [原任务回执复验](G3-RECOVERY.md) · [二版返工复测与回退](G3-REWORK.md) · [前七项修复复测](G3-REPAIR.md) · [原版试用步骤与证据](G3-REPORT.md) · [交接](../project/HANDOFF.md) · [C1](../contracts/G3.md)

### Windows 历史启动包

本轮修复请按下方源码步骤验证。已有包不含 ZG-DEV-018 和 ZG-DEV-019 的旧片拦截。此前提供过 [QuickStart 轻量包](quick/README.md) 或完整离线包。轻量包首次需要联网下载约 220 MB 的固定版本工具并在本机校验，再次打开只在本机复核摘要。完整解压本轮启动包，双击外层 **Start.cmd**。程序只监听本机 127.0.0.1 的 47831 端口。随包 x64 工具在 app/tools 下，应用启动会检查版本和剪辑工具。**Start.cmd --check** 以临时库和随机端口检查首页后退出。缺少工具时按窗口中文提示补齐。若端口被其他版本占用，先关闭旧窗口。保留启动窗口，停服按 Ctrl+C。双击独立网页只能体验旧模拟流程。

试剪自带样片无需安装、填密钥或另找原片。自有款请使用完整 PNG（上限 32 MiB）和逐段 MP4（每段上限 512 MiB），优先 9∶16。对白须有声，时长与已审分镜各段相差不得超过 100 毫秒。参考图待审或已撤销时先核对素材。导入前确认文件使用权，最终画面、人物、动作、实物和对白由审片人把关。

### 开发者从源码复测

1. 在空的独立工作目录使用 Node.js 24.13+、带 libx264 与 AAC 的 FFmpeg 和 ffprobe。加入 PATH 或配置 FFMPEG_PATH、FFPROBE_PATH。启动脚本也识别 tools 下的本机程序。执行 `node --test`。自动测试无需启动包，临时目录自建测试信号，生图、视频 HTTP 仅访问临时回环服务。
2. 生成可观看的测试素材需要 Windows 中文 SAPI 语音、FFmpeg、Node 和 @napi-rs/canvas 1.2.1。可在独立父目录安装该模块，在仓库内运行 `node fixtures/atelier/index.mjs fixtures/kit`。脚本只补缺失文件。更换版本先使用新目录，保留原件。两个 PNG 和五个视频不进 Git。语音引擎、字体与编解码器版本可能影响摘要。
3. 测试机安装 Playwright 和 Chrome。可设 NODE_PATH 和 ZG_CHROME。在 PowerShell 设 `$env:ZG_EVIDENCE='1'` 后依次运行 `node --test`、`node integration/browser.mjs`、`node integration/g2-browser.mjs`、`node integration/portable-check.mjs`、`node integration/g2-browser.mjs --portable`、`node integration/g3-browser.mjs`。最后一步需准备上述合成素材，输出在 test-results/g3。只归档已核对的脱敏文本与截图。
4. 用 `ffprobe -v error -show_streams test-results/g3/pair-1440-V1.mp4` 核对时长和轨道。用 `ffmpeg -v error -xerror -i test-results/g3/pair-1440-V1.mp4 -f null -` 完整解码。用 `ffmpeg -i test-results/g3/pair-1440-V1.mp4 -vn -af silencedetect=noise=-43dB:d=0.22 -f null -` 另核尾音。按 browser.json 对照原片 ID、切点、退回前后摘要和费用。
5. Windows 包从干净副本构建。用 PowerShell 7 执行 `./integration/package.ps1 -OutputDirectory ../release -FFmpegRoot ../ffmpeg-9.1-essentials_build`，参数指向含 bin、LICENSE 与 README.txt 的解压目录。默认使用 node.exe 所在目录的 LICENSE。仅打包列明的运行文件和合成样例，目标已存在时拒绝覆盖。复测使用签名有效的 Node.js 26.13.1，以及 [Gyan 构建](https://www.gyan.dev/ffmpeg/builds/) 的 FFmpeg 9.1 essentials，原 ZIP SHA-256 为 `B9BBBB3ACECE000CBEEC994F856649354E52C773807841E78908374B24D658FD`。

### 持久化与回退

仅在隔离目录测试。关闭服务再备份整个 zhiguang-data（含 studio.sqlite、相关日志和 media），该目录位于仓库或启动包 app 的上一层。升级测试将备份副本放在另一套代码旁。旧批次、历史审批及模拟编号保留。重启默认暂停在途任务，先查已有回执，未知时继续保留预留，不重复提交。回退时将 b2c6e07 和升级前冷备放进新的独立目录。不要把新库交给旧程序、把原库覆盖为演练数据或提交数据库与素材。独立网页 IndexedDB 不与服务互迁。

## G2 本机演练与复测

[完整体验步骤、截图及测试报告](G2-REPORT.md) · [项目状态](../project/STATUS.md)

从工作台点“创作台”体验第二轮。素材库和 AI 团队也有创作台入口。第一次可直接选无人开场，使用示例外观图。出镜剧情先到“素材库 → 参考图”登记人物并审核。选择一个已存的开头和展示模板，按段指定模型、参考图与时长。评审、导演和报价均由本机模拟，生成前仍须确认。切换到方案记录可回看版本与证据。旧方案过期时，打开记录，修改副本后重新核价。

### 维护者复现

使用独立目录和临时库。保持工作区不含私人资料，使用 Node 24.13+。测试机提供 Playwright 和 Chrome，可分别用 NODE_PATH 和 ZG_CHROME 配置。G2 模拟流程无第三方运行依赖。

1. 运行 node --test 进行 G1 与 G2 全量测试，或 node --test integration/g2.test.mjs 单独重放 G2。模拟中会临时创建 SQLite 并验证重启。
2. 运行 node integration/browser.mjs 复核 G1。运行 node integration/g2-browser.mjs 复核 G2 页面与操作。
3. 运行 node integration/portable-check.mjs 构建网页并重放原流程，再运行 node integration/g2-browser.mjs --portable 复核新流程。运行 node integration/portable.mjs 可单独构建仓库旁的 Zhiguang-Studio-G3.html（原 G2 版本输出名保留在旧提交）。
4. 需保存测试材料时，仅在测试进程设置 ZG_EVIDENCE=1。新用例和浏览器脚本把脱敏结果写入 test-results/g2/，G1 脚本仍写 integration/ 下的忽略路径。归档时先审查内容，按候选提交另存。禁止提交本机工作数据。

### 数据与回退

仅本机回环访问。启动前先关闭旧服务并冷备仓库旁 zhiguang-data 文件夹。旧版 SQLite 首次打开时只补充 studio 字段。升级不改变旧批次及原有审批。独立网页使用按文件路径隔离的 IndexedDB，刷新可恢复已保存操作，清理站点数据或更换路径可能看不到原记录。回退时用一份独立的旧代码与配套备份，不要覆盖现用数据库。

## G1 保留路径与第一轮复现说明

以下记录对应 G1 提交 1700281，生成 G1 单文件需切回该版本。先在 GitHub 核对 main、dev-d05、开放 PR 和 project/STATUS.md 的交接号。候选合入前，主线会落后于集成分支。任务表的交付提交对应各模块的独立分支，最终复核看验收表的候选提交。

## 使用者

安装了 Node 24.13 或更新版本的 Windows 电脑双击根目录 Start.cmd。保持窗口开启，访问 http://127.0.0.1:47831/ 。已有本机服务时会尝试复用。按 Ctrl+C 关闭。每次启动使用同一份本机数据库，数据位置是仓库同级的 zhiguang-data/studio.sqlite。仅供一台电脑上的本人使用。重启或会话超时后刷新。不要上传数据库。

1. 首页可直接点背心样片，或点新方案，选背心和保暖衣各 10 条，先核报价再确认。首批 40 条是独立示例。
2. 制作中心切换各款，生成模拟样片。审片室展示分镜示意，选时间并填写退回意见，交给导演。点重新生成，查看上一版意见。重审通过后，合格样片占用一个目标位置，余量等领取。
3. 领取部分或全部，再完成批量制作。每款做完单独下载模拟交付 JSON。原片、成片、投放与扣款都没有发生。通过后提出撤回会登记变更单并冻结本款，当前版本未开放解除冻结。继续演练可新建方案。
4. 切换协作全景看角色、交接消息、单款和明细。模拟累计处理时间不能用来推算实际等待时间。总控用关键词和条数起草提案，不接外部模型。经营数字均为示例。

## 接班者复测

- 在仓库根目录运行 **node --test**。无需安装依赖，测试会自己新建临时库，结束后清理。仅复测 A05–08 用 **node --test integration/workflow.test.mjs**。涵盖两个各十条的方案、人工退回、重审、两个会话并发、重启、交付与撤回。遇冲突刷新后核对事件与版本，不能复用旧决定放行。
- 界面复测运行 **node integration/browser.mjs**。仅此类脚本需测试机的 Playwright 与 Chrome。可用 NODE_PATH 指向包含 playwright 的 node_modules，ZG_CHROME 指向浏览器可执行文件。使用内存库、独立临时浏览器，不要在用户资料上测试。为本轮记录设置 ZG_EVIDENCE=1 才会写入本目录的模拟证据，日常复测无需设置。
- **node integration/portable.mjs** 会在仓库同级生成 Zhiguang-Studio-G1.html。单文件预览复用同一份界面、C1、模拟步骤和工作流引擎，IndexedDB 独立保存该浏览器该文件路径的模拟批次，素材用独立预览编号，不能与 SQLite 版混用。不含会话服务或完整审计。用 Chrome 或 Edge 本地打开。清理浏览器数据可能清空预览。**node integration/portable-check.mjs** 会再生成并独立实测预览。
- 数据升级前停止服务，冷备整个 zhiguang-data 文件夹。若需回退请在新目录中配对还原副本，切勿用旧版覆盖当前库。当前版本没有生产任务需要迁移。
