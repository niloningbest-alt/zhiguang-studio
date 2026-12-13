# G3 七项复查与修复 · ZG-DEV-016

2026-12-13 北京时间 · 集成负责人 · ZG-03-F01 · [独立分支](https://github.com/niloningbest-alt/zhiguang-studio/tree/fix/g3-recovery-review) · [程序差异](https://github.com/niloningbest-alt/zhiguang-studio/compare/5e8622523cab403acacbca9df8917d032d350820...b60a03ede6965e7309f42db2278485916a47d622)

本轮从 [5e86225](https://github.com/niloningbest-alt/zhiguang-studio/commit/5e8622523cab403acacbca9df8917d032d350820) 接手 ZG-DEV-015。核对 main 和 dev-d00 至 dev-d13，原交付均保留。接手时没有开放合并请求，未发现同范围在途任务。由集成负责人在独立工作区修复 D10–D13 和直接依赖。[第一处保存点](https://github.com/niloningbest-alt/zhiguang-studio/commit/6259524d4580b29b8647abc5ea0da23bc9cf3c7e) 之后补充启动修复、调价后的返工、待核对费用和双宽度回归。运行代码为 [b60a03e](https://github.com/niloningbest-alt/zhiguang-studio/commit/b60a03ede6965e7309f42db2278485916a47d622)，树 `18287090915a13d74dc4d84d31bf60ef6527c65e`。本轮只推修复分支，无合并、发布或 D14 工作。

## 先看试用效果

关闭运行中的旧服务，把 **Zhiguang-Studio-G3-Repair-b60a03e.zip** 完整解压至新目录，双击最外层 **Start.cmd**。首次需要下载约 220 MB 的固定版本启动工具，成功后可离线使用。创作台选灰色背心，核对分镜和模拟费用，确认制作。样片就绪后可去审片，播放中退回，直接保留自动时间、填写意见提交。在制作中心确认重做问题段，重审后可下载新版。

| 验证环境 | 修复前 | 同一候选代码 | 证据 |
| --- | --- | --- | --- |
| Windows x64 10.0.26300，Node 24.22.3，FFmpeg 与 ffprobe 7.1.1 essentials | 66/73，七项在剪辑及其下游失败 | 83/83，无跳过 | [全套](../evidence/D13/repair/b60a03e/windows-7.txt) |
| 同一台 Windows，轻量包 Node 26.13.1、FFmpeg 与 ffprobe 9.1 essentials | 73/73 | 首跑 82/83，复跑 83/83，无跳过 | [初次异常及基线](../evidence/D13/repair/b60a03e/baseline.txt) · [全套](../evidence/D13/repair/b60a03e/windows-9.txt) |
| 隔离 Linux x86_64，Debian 6.12.117，Node 24.22.3，FFmpeg 与 ffprobe 7.1.5-0+deb13u1 | 用户全套记录 66/73。本次另测 A16 两例均复现 | D12 原样执行 4/4。另测 A16 对照 2/2 | [剪辑完整日志](../evidence/D13/repair/b60a03e/linux-7.txt) · [时长对照](../evidence/D13/repair/b60a03e/linux-compare.txt) |
| Chrome 158.0.8127.108，Playwright 1.62.1，临时 SQLite | 手填 10.3 秒漏测自动时间。2.123456 秒触发输入步长错误 | 390×844 和 1440×1000，8 次下载、6 条恢复与核价路径 | [播放与退回](../evidence/D13/repair/b60a03e/browser.json) · [恢复与账本](../evidence/D13/repair/b60a03e/repair-browser.json) |

两套 Windows 的全套均由原有 73 项和新增 10 项组成，浏览器和启动脚本另计。9.1 首次并行测试中 core/server.test.mjs 的旧协议拒收用例连接 127.0.0.1 报 ETIMEDOUT，未得到业务响应。未调整断言、超时或程序，单独复测 4/4，随后重跑全套 83/83。没有确认底层偶发超时原因。

Linux 使用本地 QEMU 11.1.4 的软件模拟，禁用外部网卡。最初的临时系统缺 libOpenCL.so.1，FFmpeg 无法启动。补齐 Debian 运行库后重新执行。Linux 仅验证剪辑路径，未把 Windows 全套成绩算作 Linux 全套。手机为浏览器视口，未在实体手机安装或联网。

## 七项复查

1. **中断核对**。用无人双段方案，在第 2 段 submitted 且 raw 为空时用 SQLite VACUUM INTO 创建副本，配对复制媒体。旧版恢复查原单 0 次、保留 224 分。新版重开后不领取，明确恢复查询原单，成功后仅派第 1 段，合计模拟 268 分，预留清零。查不到、错任务号、错请求号、错款、错修订、错段、配置或原件冲突等 11 次拒收均维持预留，已模拟结算仍为 44 分，后来提供合格结果才继续。重复核对提示不计费用。剪辑中断保留 4 分，沿用同一剪辑请求和两份原片完成，未重发视频。[原单](../evidence/D13/repair/b60a03e/resume.json) · [失败后再核对](../evidence/D13/repair/b60a03e/lookup-retry.json)
2. **暂停与报价**。第 2 段已领取时暂停，允许该段回库。刷新相同 base 目录时 changes 为空，原版误报 PRICE_CHANGED，55 分和 4 分无法释放。新版仅忽略目录修订号。模型、参数、价格和能力变化仍拦截。调价例改用标准开头和专业展示，先保留已结算 209 分，可撤销未派发的 94 分，重新核价并明确批准 124 分后完成，合计 333 分。伪造旧金额、审批时再次调价均拒绝。再退回第 1 段时沿用新批准报价，第 2 段账和原件保持不变。[费用变化](../evidence/D13/repair/b60a03e/reprice.json)
3. **最后一帧**。在 Linux 7.1.5 上，525 帧原标 20.96 秒，275 帧原标 10.96 秒。仅在最终 MP4 输出指定 `-r:v 25 -fps_mode:v cfr` 后为 21.00 和 11.00 秒。新增平均帧率及逐帧时间断言，继续严格检查帧数、视频、音频、切点和原件。对照探针原样转发 FFmpeg 参数，临时文件清理前读 ffprobe 的视频流，未修改复核条件。
4. **播放中退回**。输入前换算为整数毫秒并限制在 0 至实测片长减 1 毫秒。两端检查 0、2.123456、9.9994、10、10.0006、20.9998、21 秒。播放时提交未手改的 10.273 和 10.267 秒，分别定位到展示段，下一版仅换该段，旧版可追溯。
5. **上传重放**。原 MP4 第二次为 STALE_VERSION，PNG 重试增加副本。现在先验证会话、来源、账号及命令，再按服务端摘要匹配旧回执。SQLite 写事务内二次查重，失败和并发落后者只清理本次未登记文件。同号同文件重试或重启后重放均返回原回执。不同文件沿用命令号、改归属、旧版新命令以及半套演练素材分别验证拒收与文件数。
6. **目录与端口**。用两个独立临时安装目录，把测试端口设为 A 实际分配的随机端口。旧版 B 错报成功。新版先占端口再开库，重复启动核对安装和数据位置指纹。同一目录可重复启动，另一个目录退出码 1、不输出 A 的打开地址、不创建 B 的数据目录。A 仍返回 HTTP 200。
7. **Windows 工具修复**。旧版留下残缺程序后即使缓存合格仍拒绝启动。新版先验缓存、临时解压再核验 SHA-256，合格才替换。Windows 实际执行外层脚本，坏缓存停止、残缺三程序修复、健康工具修改时间不变、无关文件与模拟数据标记不变。另将试用 ZIP 解压至新目录，逐字节核对 39 个运行文件与随包素材，放置三份残缺工具和可信缓存，执行两遍 Start.cmd --check，均为 HTTP 200，未写业务库。本轮未重新从公网完整下载这两份安装文件。[启动与浏览器日志](../evidence/D13/repair/b60a03e/browser-and-start.txt)

## 验证层次

- **合成信号**。测试脚本用图案、纯色和正弦波检查编解码、时长、尾音、静音和异常回收。缺段、重复、错款、错版、损坏和仅链接均应拒绝。合格片段仍保留。[拒收与队列](../evidence/D13/repair/b60a03e/rejected.json) · [仅恢复剪辑](../evidence/D13/repair/b60a03e/edit-retry.json)
- **随包合成样片**。本机 FFmpeg 生成 720×1280 H.264 MP4。每种宽度下载双段两版、单段和无人双段各一次。逐份复核字节数和 SHA-256，全部 3,550 个视频包按时间排序后逐一检查时间戳和 40 毫秒间隔。对白段源及成片最后信号均在 8,616 毫秒，10 秒之后解码峰值为零。单段和无人双段均无音轨。双段播放进度拖动至约 15.9 秒，分段定位到 10 秒。16 个页面检查没有横向溢出。[下载文件探针](../evidence/D13/repair/b60a03e/packets.json)
- **模拟费用**。双段首版 228 分，返工 94 分，按商品与按角色各 322 分。两种宽度下原号恢复、刷新不调价、调价审批三条路径的两种汇总分别为 268、268、333 分。并发上限 100 元，已用 80 元、预留 10 元，两笔 8 元仅放行一笔。所有平台行为使用本机模拟服务或注入回执。没有实际支付。
- **未验证**。真实平台、真实价格、真人连续性、实物一致性与商业审片未验收。未读取业务密钥、登录、发送模型任务或发布作品。G1、G2 和独立网页均另行回归，独立网页继续使用单独的浏览器存储。

## 复测与回退

1. 在干净副本准备 Node、FFmpeg、ffprobe 和[合成素材](README.md)。用 `node --test` 运行全套。Linux 剪辑专项为 `node --test editing/index.test.mjs`。同一环境分别执行旧版和候选的 A16 可比较末帧。
2. 浏览器依赖见[集成说明](README.md)。运行 `node integration/g3-browser.mjs` 和 `node integration/repair-browser.mjs`。设置 ZG_EVIDENCE=1 可将本次合成证据写到 test-results/g3。旧路径用 integration/browser.mjs、integration/g2-browser.mjs 和 integration/portable-check.mjs，独立网页输出到仓库上级，使用空目录。
3. Windows 工具恢复按[轻量包复测说明](quick/README.md)执行。交付压缩包为 24,521,672 字节，SHA-256 为 `d015c73e7a97f4f7972f33331609bbc28434f183d539838e52d42e2afb2735f6`。源代码、日志和合成样片分开保管，Git 不含原片、数据库或安装包。
4. 未升级主线。停止修复版后可回旧目录运行原版。若需要从备份恢复，先停止服务，在空目录配对恢复 5e86225 和同一时点的整套 zhiguang-data，保留新版目录供核对。不要覆盖原件、拆开数据库与媒体或将未决请求当作失败补发。
