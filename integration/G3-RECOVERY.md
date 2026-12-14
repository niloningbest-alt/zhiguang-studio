# 织光 Studio · 二版返工与原任务恢复

> 本页保留原任务恢复专项记录。新增入口的拦截与当前验收结果见 [ZG-DEV-019](G3-RETURNED.md)。

**ZG-DEV-018 · ZG-03-F03 · 2026-12-14 北京时间 · 集成负责人**

[fix/g3-recovery-review](https://github.com/niloningbest-alt/zhiguang-studio/tree/fix/g3-recovery-review) 的运行程序为 [3e99d19](https://github.com/niloningbest-alt/zhiguang-studio/commit/3e99d19d0bfb247178f42689cab329760cb52d39)，最终联调候选为 [14ea8fd](https://github.com/niloningbest-alt/zhiguang-studio/commit/14ea8fd055dc4d1adba9e6fb8224958a3dd6d747)。Windows 两套工具链的全套测试均通过，验收范围为合成素材和模拟额度。主线 [5e86225](https://github.com/niloningbest-alt/zhiguang-studio/commit/5e8622523cab403acacbca9df8917d032d350820) 未合并此分支。D14 未开始。后续提交只整理交接与证据。**此前的启动包没有本次旧成片拦截修复。**

[工作进度](../project/STATUS.md) · [任务](../project/tasks.tsv) · [验收](../project/acceptance.tsv) · [交接](../project/HANDOFF.md) · [核对约定](../contracts/G3.md) · [候选证据](../evidence/D13/recovery/14ea8fd/) · [首次验证与独立复查](../evidence/D13/recovery/3e99d19/)

## 从哪个版本接手

- 复查点 `ee4d013` 对应 ZG-DEV-016，运行程序为 `b60a03e`。用户提供的 Linux 基线是 83/83。此前 Windows [原套件与复现记录](../evidence/D13/rework/5e6df21/before.txt) 也显示原套件 83/83，先加的 8 项返工测试在旧程序上均失败。
- 接手时实际分支已到 [ece6e48](https://github.com/niloningbest-alt/zhiguang-studio/commit/ece6e484e075528c85d8ae33a7c308e835f75516)。上轮已在 `3dfd4f2` 加测试，`5e6df21` 修复核价和本机恢复，`ece6e48` 调整测试等待成片的轮询。此处先在该版本复跑原返工专项，8/8 通过。保留[上轮的实现与记录](G3-REWORK.md)。未改报价逻辑、媒体入口、审批流程或数据库结构。
- 本轮复查还发现，11 秒单段的第一版成片和原片时长相同、文件摘要不同。即使拦住第一版原片，只要给出二版请求号与任务号，旧成片仍可能通过回执核对。先在 [a19ac4d](https://github.com/niloningbest-alt/zhiguang-studio/commit/a19ac4da3736e92d66eec4b096f3945cda614d2f) 扩充旧任务测试并新增本机确认时原结果到达的测试，两项均失败。然后在 [3e99d19](https://github.com/niloningbest-alt/zhiguang-studio/commit/3e99d19d0bfb247178f42689cab329760cb52d39) 只修改 [core/production.mjs](../core/production.mjs)。[复现与断言](../evidence/D13/recovery/3e99d19/reproduction.txt) · [独立复查前后对比](../evidence/D13/recovery/3e99d19/replay-before-after.json)
- 恢复时核对上版问题段与成片的归属，比较实际登记副本的 SHA-256，排除上版问题段原片和同一作品此前已退回的成片。写入事务内再次核对绑定、处理身份和摘要。冲突时只清理本次临时副本，保留原文件、预留和旧账。检查针对已知文件内容，不能识别任意重新编码或修改过的画面。

## 为什么又调整了两处测试

在程序修复版上，两套 Windows 环境各通过 92 项。[Linux 首次记录](../evidence/D13/recovery/3e99d19/linux-focus.txt) 保留了两种仿真条件下的失败。单核在首版剪辑阶段两次报 `CUT_FAILED`，未执行到二版。四核能完成该阶段，新增的旧成片拦截用例通过。旧任务用例在等待原任务生成有效文件时用完了 500 次短间隔轮询，报错位于当时的 `integration/rework.test.mjs` 第 213 行。

最终候选 [14ea8fd](https://github.com/niloningbest-alt/zhiguang-studio/commit/14ea8fd055dc4d1adba9e6fb8224958a3dd6d747) 只让这里和另一个同类等待点使用已有的 `waitForMedia` 选项。等候时间会随轮询次数增加而延长，检查间隔上限为 1 秒。次数仍为 500 次，处理错误立即报错。应用的编码超时、确认步骤、派发次数与测试断言未改。以下 Windows 全套、三组浏览器和 Linux 专项均使用这份候选。其他单独复验按运行程序提交列明。

## 退回后才调价

双段使用 10 秒对白和 11 秒展示，均选标准模型。把第一版在 2.1 秒或 12.1 秒退回，另测 11 秒单段在 2.1 秒退回。此时作品已到二版，运行记录只有第一版 `returned`。在确认制作前将目录从 `base` 刷新到 `price`。

1. 旧版直接提交 94 或 124 分都报 `PRICE_CHANGED`，重新核价又报 `JOB_STATE`。当前版本依旧拒绝跳过审批的两种直接提交。点「重新核价剩余项」可见问题段视频 120 分、剪辑 4 分，合计 **124 分**。提案未获批准时没有新任务、预留或派发。
2. 批准时重新核价。用 94 分批准、审批前再次改价均被拒绝。只剩 123 分时整笔回滚，预留为零。足额并明确批准后只换问题段。并发提交同一个确认、重启及重放都不会重复结算。
3. 第一版原片、成片和旧费用保留。另一段的文件摘要与素材编号不变。二版成片重新进入人工审片。下面全部为本地模拟分，实扣为零。

| 场景 | 首版累计 | 二版增量 | 重审时累计 | 结余预留 |
| --- | ---: | ---: | ---: | ---: |
| [开头调价](../evidence/D13/recovery/14ea8fd/v2-quote-pair-1.json) 或 [展示调价](../evidence/D13/recovery/14ea8fd/v2-quote-pair-2.json) | 228 | 124 | 352 | 0 |
| [单段调价](../evidence/D13/recovery/14ea8fd/v2-quote-single-1.json) | 138 | 124 | 262 | 0 |
| [开头原价恢复](../evidence/D13/recovery/14ea8fd/v2-resume-pair.json) | 228 | 94 | 322 | 0 |
| [单段原价恢复](../evidence/D13/recovery/14ea8fd/v2-resume-single.json) | 138 | 94 | 232 | 0 |

## 处理中断后怎么继续

使用默认本机生成器。二版视频请求已提交且尚无问题段原片时，使用 SQLite `VACUUM INTO` 获取一致副本，在隔离目录配齐媒体与同版演练素材并重启。

- 按「核对原任务并恢复」，再两次「按原编号核对并继续」。无结果时状态仍为 `unknown`，保留 94 分，不自动加工或补发。旧实现到这里无法继续。
- 本机直接复制按已记录的文件摘要核对。重新构图另外核对本机处理版本、原件摘要、原请求号与任务号、模型配置、审批、段号和处理参数。只有核对成功才允许「确认恢复本机重新构图」。确认瞬间再查原结果，有有效结果就接收，否则按同一编号继续本机处理。视频与剪辑各结算一次。专项记录的 `requests` 合计两项，浏览器记录只计视频一项。
- 缺少或更换原件时，先补回同版的原始演练文件再查原编号。任务身份、处理参数或来源不匹配时不能主动重做。旧版缺证明的任务和未确认的外部回执继续保留预留，等待可核验的原文件或查原单与账单。不得虚构回执、换号补发或直接退款。
- [单段旧成片](../evidence/D13/recovery/14ea8fd/v2-returned-cut.json) 即使改名、编号和文件摘要都随回执提供，仍被拦截。修复前误入待审，累计模拟费用从 138 分增至 232 分。修复后保留 94 分，累计仍是 138 分，二版原片、回执和送审事件均为 0。正确文件晚到时才沿用原编号登记并送审，累计 232 分。
- 在运行程序 3e99d19 的[双段组合复验](../evidence/D13/recovery/3e99d19/pair-combined.json) 叠加调价、中断、缺原件、原片及旧成片回传，再提交原任务正确结果。全程没有第二笔视频请求，合格展示段不变。最终累计 352 分，预留为 0。

## 同一候选的验证范围

| 环境 | 结果与证据 |
| --- | --- |
| Windows x64，Node 26.13.1，FFmpeg / ffprobe 9.1 | [完整套件](../evidence/D13/recovery/14ea8fd/windows-all.txt) 92/92，零跳过。其中[返工专项](../evidence/D13/recovery/14ea8fd/windows-rework.txt) 9/9，已计入全套。 |
| Windows x64，Node 24.22.3，FFmpeg / ffprobe 7.1.1 | [完整套件](../evidence/D13/recovery/14ea8fd/windows-24.txt) 92/92，零跳过。两套结果分别计数。 |
| Windows Chrome 158.0.8127.108，Playwright 1.62.1 | 390 × 844 和 1440 × 1000。[返工 10 组](../evidence/D13/recovery/14ea8fd/v2-browser.json) 各播放、定位、下载第一和第二版，共 20 份，对照摘要与字节数。核对审批、恢复、段号、重审和[两种费用汇总](../evidence/D13/recovery/14ea8fd/ledger.json)。[恢复与费用回归](../evidence/D13/recovery/14ea8fd/repair-browser.json) 另有 6 组。 |
| 同一 Chrome 的常规审片 | [另外 8 份下载](../evidence/D13/recovery/14ea8fd/download-checks.json) 逐份完整解码，720 × 1280、25 帧/秒。21 秒为 525 帧，前 10 秒有声、后 11 秒静音。11 秒和 18 秒各 275 和 450 帧，无音轨。[三组脚本输出](../evidence/D13/recovery/14ea8fd/browser.txt) |
| Linux x86_64，Node 24.22.3，FFmpeg / ffprobe 7.1.5 | QEMU 离线仿真只覆盖旧任务核对和确认恢复两条。[四核最终候选 2/2](../evidence/D13/recovery/14ea8fd/linux-focus.txt)。[首轮与中间失败](../evidence/D13/recovery/3e99d19/linux-focus.txt) 另记。未在原生 Linux 做全套验证。 |
| 素材与边界 | 测试使用临时数据库、FFmpeg 测试信号和已核对的合成动画与语音。无真实商品或人物连续性结论。390 像素是浏览器视口，未在手机真机上测试。平台回执由本机测试提供，未调付费接口，未核验平台真实账单，未动业务数据或发布作品。 |

另在运行程序 3e99d19 做[两档宽度的旧成片回传检查](../evidence/D13/recovery/3e99d19/receipt-browser.json)。使用独立的浏览器脚本，沿用本机生成器，仅在重开的副本中为查询函数提供本地回执。首次脚本读取原任务过早，未到回执环节，改为确认原任务已产出文件后再取样。两档均显示取回原任务有效结果的提示及原编号，旧成片未结算。再按原编号取回正确文件，只有一笔视频请求，账本两种汇总均为 232 分。此补测的 4 次下载独立计数。

## 复测与回退

[执行信息和素材摘要](../evidence/D13/recovery/14ea8fd/runs.json) 记录候选提交与目录树。工程复核在独立目录使用该候选，按[源码说明](README.md) 配置工具。全套测试自行生成测试信号。浏览器脚本需准备独立的 `fixtures/kit` 合成素材，设置 `ZG_EVIDENCE=1`、本机 Chrome 位置及 Playwright。

```powershell
node --test
node integration/rework-browser.mjs
node integration/g3-browser.mjs
node integration/repair-browser.mjs
```

Windows 可另行执行 `node --test integration/rework.test.mjs` 单独复测返工专项。Linux 只选取以下两条回归。核对用例名及数量，不能只看退出码。

```sh
node --test --test-reporter=spec --test-name-pattern="退回成片|无本机证明" integration/rework.test.mjs
```

如需回退，停止隔离实例，保留新库及对应媒体，在另一个空目录使用 [ece6e48](https://github.com/niloningbest-alt/zhiguang-studio/commit/ece6e484e075528c85d8ae33a7c308e835f75516) 和升级前同版冷备。不要覆盖原数据、跨版本混用在途任务或强推分支。回退会失去旧成片拦截，未决结果须人工核实。
