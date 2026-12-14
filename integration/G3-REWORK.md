# 织光 Studio · 二版返工复测与回退

此页保留历史结果，当前版本见 [ZG-DEV-018 返工回执验证](G3-RECOVERY.md)。

**ZG-DEV-017 · ZG-03-F02 · 2026-12-13 · 集成负责人**。只在 [fix/g3-recovery-review](https://github.com/niloningbest-alt/zhiguang-studio/tree/fix/g3-recovery-review) 处理两项 G3 返工问题。主线 [5e86225](https://github.com/niloningbest-alt/zhiguang-studio/commit/5e8622523cab403acacbca9df8917d032d350820) 保持不动，未合并，未开展 D14。接手时修复分支 [ee4d013](https://github.com/niloningbest-alt/zhiguang-studio/commit/ee4d013ae5ce94efee1fdd36dbb4243b661f48c5) 已含 [ZG-DEV-016](G3-REPAIR.md)，无开放合并请求，工作区干净。先提交[八项复现用例](https://github.com/niloningbest-alt/zhiguang-studio/commit/3dfd4f20c6a90626f9bf980ce17c3b2d479211f1)，再提交[修复及浏览器用例](https://github.com/niloningbest-alt/zhiguang-studio/commit/5e6df21d6a1a440734b23d9f23e9b06254a57bb7)。运行程序为 `5e6df21`。随后 [ece6e48](https://github.com/niloningbest-alt/zhiguang-studio/commit/ece6e484e075528c85d8ae33a7c308e835f75516) 只调整返工测试等待成片时的轮询。以下保留两次历史记录，启动包仍对应 5e6df21。

[相对上次交接的程序差异](https://github.com/niloningbest-alt/zhiguang-studio/compare/ee4d013ae5ce94efee1fdd36dbb4243b661f48c5...5e6df21d6a1a440734b23d9f23e9b06254a57bb7) · [交接](../project/HANDOFF.md) · [C1 兼容说明](../contracts/G3.md) · [完整证据目录](../evidence/D13/rework/5e6df21/)

## 两个问题的复现和修复

[修复前摘要](../evidence/D13/rework/5e6df21/before.txt) 保留 Windows 随包环境的原套件 83/83，以及运行程序不变、加入回归后新用例 0/8 的结果。新增用例单独执行。旧版迟到结果用例在送入上版文件后等不到预期的待核对状态，因等待超时失败。修复时又补充了旧复制任务、旧文件拒收与重复确认的断言。[用例源码](rework.test.mjs) 与 [SQLite 测试辅助](local-testkit.mjs) 可供复查。

### 退回后才涨价

双段开头在 2.1 秒退回、展示在 12.1 秒退回，另测 11 秒单段在 2.1 秒退回。标准模拟模型由 90 分改为 120 分。退回将作品推进到第二版，此时运行记录只有第一版 returned。以前直接报 94 或 124 分都返回 PRICE_CHANGED，重新核价返回 JOB_STATE。原流程只处理已有运行的剩余项。

1. 现在回制作中心点「重新核价剩余项」，看到指定段视频 120 分、剪辑 4 分，合计 124 分。提案归属于这次退回。批准前没有二版运行、任务或预留。直接用普通制作命令提交两种金额仍被拦截。
2. 点击批准时重新核对原件、分镜、退回段、审批范围、目录能力、参数、金额和提案编号。旧金额、审批前再次改价均拒绝。只够 123 分时事务整体回滚，连首笔 120 分也不留。提案可跨重启，足额后显式批准，同一确认并发和事后重放仅有一份回执。
3. 二版只换问题段，复用合格段。原版分镜、原片、成片、运行记录和费用保留。新片送回审片室，需再次人工通过。详见[开头](../evidence/D13/rework/5e6df21/v2-quote-pair-1.json)、[展示](../evidence/D13/rework/5e6df21/v2-quote-pair-2.json)、[单段](../evidence/D13/rework/5e6df21/v2-quote-single-1.json)。

### 二版重新构图中断

原价退回双段开头或单段。以前直接复制有文件摘要，重新构图没有可验证的本机处理记录。首段已提交而结果尚未登记时，用 SQLite 的 `VACUUM INTO` 取一致副本，隔离媒体后重开。旧版恢复后再查两次仍为 unknown，预留 94 分，实扣 0，无法从界面继续。

- 新版默认本机生成器在提交时同时保存处理类型、输入摘要、任务与请求号、身份摘要、处理版本及参数。程序从内建规则推导处理方式。重启不自动派发。先点「核对原任务并恢复」，可以重复点「按原编号核对并继续」。这些查询都不重新构图。
- 只有原本机任务、原件、参数和版本可核实时才显示「确认恢复本机重新构图」。确认时再查原结果。有有效迟到结果就优先接收。否则按同一编号处理已校验的输入，复核成品后登记和结算。重复确认只结算一次。测试验证了上版原片、未经处理的输入及错号结果会被拒收。这一轮没有覆盖将已退回的整条成片当作新原片的情形。
- 丢失或更换原件时，恢复对应版本的演练素材后再核对。缺证明的旧重新构图任务或无法核对的外部回执保持预留，需等待与原编号匹配的有效结果或查原账单。旧版已固定摘要的直接复制仍可验证。没有自动补发或直接退款。模拟查询测试由用例注入，未接入真实平台。
- [双段恢复](../evidence/D13/rework/5e6df21/v2-resume-pair.json) 和 [单段恢复](../evidence/D13/rework/5e6df21/v2-resume-single.json) 的 requests 为视频和剪辑合计两笔。浏览器记录中的 requests 只计视频，共一笔。前后原请求与任务号一致，处理结果与原件摘要不同，结算后预留为 0。

## 当时的验证记录

| 环境 | 范围和结果 |
| --- | --- |
| Windows x64 10.0.26300，随包 Node 26.13.1，FFmpeg 和 ffprobe 9.1 | [完整套件](../evidence/D13/rework/5e6df21/windows-9.txt) 91/91，零跳过 |
| 同一台 Windows，Node 24.22.3，FFmpeg 和 ffprobe 7.1.1 | [完整套件](../evidence/D13/rework/5e6df21/windows-7.txt) 91/91，零跳过 |
| Chrome 158.0.8127.108，390 × 844 和 1440 × 1000 | [二版回归](../evidence/D13/rework/5e6df21/v2-browser.json) 10/10，首版、二版共 20 次播放、定位和下载。逐份比对登记的字节数及 SHA-256 |
| Linux x86_64，Debian 6.12.117，Node 24.22.3，FFmpeg 和 ffprobe 7.1.5 | 原 5e6df21 两次未通过，调整等待后的 ece6e48 两项通过。此处仅为单段补测 |

在隔离的 QEMU 软件模拟环境中禁用外部网卡，仅开本机回环。Linux 上使用指定版本执行 `node --test --test-reporter=spec --test-name-pattern=single integration/rework.test.mjs`，只选两条新增单段流程。[首轮](../evidence/D13/rework/5e6df21/linux-first.txt) 核价用例在等待二版重审时超时，恢复用例出现本机连接重置 ECONNRESET。使用同一候选和同一套 Linux 文件，在按指令计时的虚拟机重复测试。

[观察日志](../evidence/D13/rework/5e6df21/linux-observe.txt) 记录了单段编码和核对进展。[最终日志](../evidence/D13/rework/5e6df21/linux-ece6e48.txt) 中两项均通过，退出码为 0。Windows 全量日志和浏览器记录以 ece6e48 为准，5e6df21 的结果见[早期摘要](../evidence/D13/rework/5e6df21/before.txt)。目录名沿用程序提交号。

### 本机浏览器账本

以下 5 条在两档宽度分别操作。金额均为模拟分。首版双段 228 分、单段 138 分。每条都验证二版通过重审，按款和按角色累计相等，实扣和最终预留均为 0。

| 返工 | 退回位置 | 新报价批准前或恢复确认前的预留 | 二版增量 | 累计 | 两版实测时长 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 调价，双段第 1 段 | 2.1 秒 | 0 | 124 | 352 | 21 秒 |
| 调价，双段第 2 段 | 12.1 秒 | 0 | 124 | 352 | 21 秒 |
| 调价，单段 | 2.1 秒 | 0 | 124 | 262 | 11 秒 |
| 原价恢复，双段第 1 段 | 2.1 秒 | 94 | 94 | 322 | 21 秒 |
| 原价恢复，单段 | 2.1 秒 | 94 | 94 | 232 | 11 秒 |

[浏览器脚本](rework-browser.mjs) 使用标准模型、工作台默认本机生成器和独立临时库，直接提交审片自动填入的退回时间。快照副本只带登记过的媒体，使用相同版本的随包演练素材。[既有脚本记录](../evidence/D13/rework/5e6df21/browser.txt) 包括 G3 原双段、单段和 7 + 11 秒无人示例共 8 份下载，前次修复 6 条恢复与调价流程，以及 G2、G1 和独立预览回归。独立网页仅验证离线界面流程，不提供本机视频处理。

### 素材与交付边界

- 服务端自动测试使用本机构造的测试图、测试视频信号和正弦波，实际调用 FFmpeg、ffprobe 和 SQLite。浏览器使用随包合成动画、合成中文对白、静音展示和本地 MP4。两者均不代表真人、实物、自然对白或真实商品连续性通过验收。
- 手机宽度是 Windows Chrome 视口，未测手机真机。未连接业务账号、真实模型、平台任务或账单，未读取密钥，未付费或发布，未操作用户原有数据。模拟价目不代表平台报价。
- [Windows 启动包核对](../evidence/D13/rework/5e6df21/launch.json) 使用 `Zhiguang-Studio-G3-Rework-5e6df21.zip`，24,525,714 字节，SHA-256 为 `01ce0dccf57b1d4aafccdaec7e5533feeaff9fadddffea3ab82c28b61842417f`。核对解压后的 40 项白名单文件，包含新增的本机处理模块。使用合格缓存和三个故意截断的工具，离线两次运行 `Start.cmd --check` 均为 HTTP 200，未创建业务库。本次未重测联网首次下载。
- 额外用解压后的程序、工具和演练素材复跑 390 宽度的两条原价恢复，保留二版 [MP4 检测记录](../evidence/D13/rework/5e6df21/package-mp4.json)。输出与正式浏览器两档下载记录的大小和 SHA-256 均相同。完整解码，H.264 竖屏 720 × 1280、25 帧每秒。双段 525 帧，音频为 48 kHz AAC，在 10 至 21 秒逐样本核对静音。单段 275 帧，无音轨。

## 复测与回退

技术复测请在独立空目录检出上述候选，准备对应 Node、FFmpeg 和 ffprobe，执行 `node --test`。需要记录模拟证据时设置 `ZG_EVIDENCE=1`。准备同版演练素材至 `fixtures/kit/`、Playwright 与本机 Chrome 后依次运行 `node integration/rework-browser.mjs`、`node integration/g3-browser.mjs` 及 `node integration/repair-browser.mjs`。另在隔离目录运行 [G1](browser.mjs)、[G2](g2-browser.mjs) 和 [独立预览](portable-check.mjs)。不要提交媒体原件、数据库或工具缓存。

用户试用请关闭旧服务，完整解压至新目录，双击最外层 `Start.cmd`。首次启动需联网取回并校验启动工具。切回上一版时关闭新版服务，保留新目录，重开原目录和它原有的配套数据。不要交叉覆盖数据库、媒体或演练素材。源码恢复点为 [ee4d013](https://github.com/niloningbest-alt/zhiguang-studio/commit/ee4d013ae5ce94efee1fdd36dbb4243b661f48c5)，可以在单独目录检出，无需强制覆盖分支。
