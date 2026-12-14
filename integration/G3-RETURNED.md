# 织光 Studio · G3 返工旧片校验

**ZG-DEV-019 · ZG-03-F04 · 集成负责人 · 2026-12-14 北京时间**

[fix/g3-recovery-review](https://github.com/niloningbest-alt/zhiguang-studio/tree/fix/g3-recovery-review) 从 [a7776d4](https://github.com/niloningbest-alt/zhiguang-studio/commit/a7776d4d976ea86eb783d2418f6fd571f9445da1) 接手。主线 [5e86225](https://github.com/niloningbest-alt/zhiguang-studio/commit/5e8622523cab403acacbca9df8917d032d350820) 未变。先加测试 [95e3d0b](https://github.com/niloningbest-alt/zhiguang-studio/commit/95e3d0b7ecff5b448767d57e8af3368c8da1c9fa)，修复代码 [df55e18](https://github.com/niloningbest-alt/zhiguang-studio/commit/df55e18121d16ef50fabb3f262a89e5f7d25ee83)，扩展用例 [750dbcf](https://github.com/niloningbest-alt/zhiguang-studio/commit/750dbcf94b931a79770837a1c8d2f7b47c5b1a4e)，最终复验候选 [6c9df6d](https://github.com/niloningbest-alt/zhiguang-studio/commit/6c9df6def8ec9c50662ee21d7915ebcb7b4b9d59)。交接提交只更新资料和脱敏证据。第三轮本机专项、全套与三组既有浏览器测试通过，补充检查未完成，暂不合并，D14 尚未开始。

## 三个问题的前后对照

在独立目录自行补写 [3 个复现用例](returned-reuse.test.mjs)，在旧运行程序上三次均因旧片被再次送审而失败。相同脚本在最终候选全部通过。[完整 SHA-256 和账目](../evidence/D13/returned/6c9df6d/comparison.json) · [阶段记录](../evidence/D13/returned/6c9df6d/runs.json) · [首次失败摘录](../evidence/D13/returned/6c9df6d/failed-stages.txt)

均为本机合成测试信号。下表的送审次数为该作品累计 ReviewRequested 数，费用为该作品的模拟分。预留只代表待核对的额度。每行的实扣均为 0。

| 场景 | 版本 | 输入或历史 SHA-256 前 12 位 | 新成片 SHA-256 前 12 位 | 送审次数 | 模拟累计与增量 | 预留 | 实扣 |
|---|---|---|---|---|---|---:|---:|
| 上传首版成片 | 修复前 | d2b2c3acc0da | 434b9d2fd72c | 1 → 2 | 0 → 0，+0 | 0 | 0 |
| 上传首版成片 | 修复后 | d2b2c3acc0da | 未登记 | 1 → 1 | 0 → 0，+0 | 0 | 0 |
| 普通生成回传首版成片 | 修复前 | d2b2c3acc0da | 434b9d2fd72c | 1 → 2 | 138 → 232，+94 | 0 | 0 |
| 普通生成回传首版成片 | 修复后 | d2b2c3acc0da | 待原号核对 | 1 → 1 | 138 → 138，+0 | 94 | 0 |
| 展示段连续退回 | 修复前 | ac7c4c89e665 | 2bd14e95b486，与首版完全相同 | 2 → 3 | 322 → 416，+94 | 0 | 0 |
| 展示段连续退回 | 修复后 | ac7c4c89e665 | 缺新素材，未开单 | 2 → 2 | 322 → 322，+0 | 0 | 0 |

前两例的首版成片被直接当成第二版原片，再剪辑后输出摘要不同，仅查成片会漏掉这两例。第三例保留的开头摘要为 dcd9db13a72f。第二次退回展示后，旧程序会绕回第一版。新程序立即提示缺少新素材。表中最后一行记录旧程序会选中的历史文件，新程序在预留和派单前已停止。

## 拒收后怎么继续

- 自选原片在退回的镜头导入确实不同的合格新片。已退回成片和本镜头曾因问题退回的原片均被拒收。改文件名、路径、编号或登记摘要无法绕过实际文件检查。
- 双段演练默认有两份展示素材。用尽后先补充满足该镜头要求的新测试源，例如独立演练目录中的第三份 11 秒展示 show3.mp4，或在创作台另建自选原片方案。再次复制旧片无效。开头等镜头有两次实际重新构图的机会。取材随该镜头的退回次数变化。
- 已发单而结果被拒时保留请求号、任务号和模拟预留。取回原任务有效回执后按原号核对。只有经服务器证明的纯本机处理才有确认恢复入口。未确认外部结果不重发、不结算、不退款。
- 原片合格后如剪辑交回旧成片，保留该原片并核对原剪辑，不再派视频。已经入账的旧版结果不回写。缺失关联证明时先保留原件和旧账，恢复同一套记录后核对。

## 正常返工与历史兼容

[4 项交叉回归](returned-paths.test.mjs) 与 3 个复现用例均已纳入全套。检查限定在同一作品内的精确字节摘要，不判断视觉相似度。

| 核对内容 | 结果 | 证据 |
|---|---|---|
| 上传、重复提交、重启 | 历史错误上传与登记后被换回的文件均不能剪辑。换新片只登记一次，相同文件在另一作品可以使用 | [导入](../evidence/D13/returned/6c9df6d/paths-import.json) |
| 确认失败后重试、迟到回执 | 拒收旧原片及旧成片，先保留 94 分。有效结果按原号结算，累计 232 分。重复核对无新增视频或回执 | [原号核对](../evidence/D13/returned/6c9df6d/paths-retry.json) |
| 连退第二段 | 拷贝首版展示到新路径仍被拒。真实新画面经默认生成及迟到回执两条路径均可重审，开头编号和摘要不变 | [问题段](../evidence/D13/returned/6c9df6d/paths-pair.json) |
| 两段交替退回并重启 | 首次退回后涨价，按开头、展示、开头顺序三次各批准 124 分。每次只换问题段，累计从 228 分到 600 分。第五版再退展示时没有新来源，送审仍为 4 次，预留和实扣为零 | [交替退回](../evidence/D13/returned/6c9df6d/mixed.json) |
| 剪辑输出被替换 | 登记摘要与实物不同仍识别旧成片。保持 138 分已结算和 94 分预留。重启后原剪辑交回有效新片才结算 | [送审前检查](../evidence/D13/returned/6c9df6d/paths-cut.json) |
| 升级途中正在剪辑 | 以 [95e3d0b](https://github.com/niloningbest-alt/zhiguang-studio/commit/95e3d0b7ecff5b448767d57e8af3368c8da1c9fa) 的实际旧程序在二版剪辑中取 SQLite 一致快照和媒体，交给 [750dbcf](https://github.com/niloningbest-alt/zhiguang-studio/commit/750dbcf94b931a79770837a1c8d2f7b47c5b1a4e)。旧片停在 228 分已结算、4 分预留。有效原片继续至 232 分、预留归零。两例保留旧账和原请求 | [快照对照](../evidence/D13/returned/6c9df6d/upgrade.json) |
| 11 秒旧片独立重放 | 首版原片和改名后的首版成片均不能顶替二版原片。有效迟到结果按原任务继续 | [中断重放](../evidence/D13/returned/6c9df6d/old-cut.json) · [专项](../evidence/D13/returned/6c9df6d/v2-returned-cut.json) |

## 同一候选上的验证

- 环境为 Windows x64。Node 26.13.1、FFmpeg 9.1 运行[返工专项 9/9](../evidence/D13/returned/6c9df6d/windows-rework.txt)、[全套 99/99](../evidence/D13/returned/6c9df6d/windows-all.txt) 和[三项复现 3/3](../evidence/D13/returned/6c9df6d/windows-reuse.txt)。独立目录 Node 24.22.3、FFmpeg 7.1.1 [全套 99/99](../evidence/D13/returned/6c9df6d/windows-24.txt)。均未跳过测试。两套软件使用同一候选文件树 4875bfeae75d22d6923181330dae6ad627ebed8f。
- Chrome 158.0.8127.108、Playwright 1.62.1，视口 390 × 844 和 1440 × 1000。浏览器使用配套动画、语音与测试商品，摘要可与自动测试信号不同。均在本机离线环境中验证。
- 返工脚本两档共 10 例，播放与下载 20 次。21 秒片分别在 2.1 秒、12.1 秒退回，11 秒片在 2.1 秒退回。审批前不预留，只有明确批准 120 分视频和 4 分剪辑才派发。再次变价、预算只有 123 分、旧报价和重复提交均有断言。中断后反复核对保留 94 分，确认后原请求只结算一次。[返工](../evidence/D13/returned/6c9df6d/v2-browser.json) · [逐项账本](../evidence/D13/returned/6c9df6d/ledger.json)
- 调价返工按款及角色累计均为双段 352 分、单段 262 分。原价中断恢复分别为 322 分、232 分。成功后预留、实扣为零。G3 脚本两档 8 份下载逐份复核字节、SHA-256、帧数、音轨和完整解码。双段前 10 秒有音频信号，后 11 秒静音。单段和 18 秒静音样片无音轨。[下载复核](../evidence/D13/returned/6c9df6d/download-checks.json)
- 既有恢复和核价脚本两档共 6 例。按款、按角色一致。补充浏览器检查未通过。390 像素下已显示素材耗尽提示，但脚本统计了全工作台送审事件，实得 7、预期 2。待按本作品限定范围核对并补齐 390、1440 两档。未重试，不能据此判断本作品多送审。[恢复与核价](../evidence/D13/returned/6c9df6d/repair-browser.json) · [补测失败摘要](../evidence/D13/returned/6c9df6d/refusal-browser.json) · [运行摘要](../evidence/D13/returned/6c9df6d/browser-log.txt)

### 本轮保留的失败记录

1. 接手 [a7776d4](https://github.com/niloningbest-alt/zhiguang-studio/commit/a7776d4d976ea86eb783d2418f6fd571f9445da1) 时专项 9/9。全套首次 91/92，回环请求报 fetch failed / bad port。未改程序重跑 92/92。独立 11 秒重放首次缺少配套合成视频，补齐后重跑 1/1。未收到另附的复现脚本 ZIP，使用自建用例和已有的独立本机重放脚本。
2. [95e3d0b](https://github.com/niloningbest-alt/zhiguang-studio/commit/95e3d0b7ecff5b448767d57e8af3368c8da1c9fa) 三项均按预期复现误收。修复后 [df55e18](https://github.com/niloningbest-alt/zhiguang-studio/commit/df55e18121d16ef50fabb3f262a89e5f7d25ee83) 同一脚本 3/3，旧中断脚本 1/1。
3. [750dbcf](https://github.com/niloningbest-alt/zhiguang-studio/commit/750dbcf94b931a79770837a1c8d2f7b47c5b1a4e) 在两套 Windows 环境各 98/99。调价测试收到收紧镜头的反馈后仍复制原开头，程序正确拒收。[6c9df6d](https://github.com/niloningbest-alt/zhiguang-studio/commit/6c9df6def8ec9c50662ee21d7915ebcb7b4b9d59) 只改该测试的回调，对画面做实质裁切，保留全部原断言，并检查新旧原片和成片、合格段复用审批、预留与实扣。三种旧片误收继续由独立负例覆盖。

## 独立复测与回退

按[本机准备说明](README.md)在独立目录配置合成素材和工具，保留原数据库、媒体与程序。每阶段单独保存日志和测试输出。命令按仓库根目录执行。

```sh
node --test integration/rework.test.mjs
node --test
node integration/rework-browser.mjs
node integration/g3-browser.mjs
node integration/repair-browser.mjs
node --test integration/returned-reuse.test.mjs
node --test integration/returned-paths.test.mjs
```

本轮未重建或安装旧启动包，未在 Linux、手机真机或真实平台复测。没有使用业务账号、密钥、付费接口、真实订单或素材，未发布作品。合并决定留待补测完成后再作评估。回退用新目录和升级前同版冷备，保留原任务、数据库、媒体和配套演练原件。旧版本缺少本轮保护，不能借回退重新送审可疑结果。
