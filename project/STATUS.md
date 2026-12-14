# 织光 Studio · 进度与接手

[首页](../README.md) · [任务](tasks.tsv) · [验收](acceptance.tsv) · [交接](HANDOFF.md)

## ZG-DEV-019 · G3 返工旧片校验 · 修复分支已保存，补测待完成

2026-12-14 北京时间。ZG-03-F04 由集成负责人接手，范围为同一作品返工、费用、审片与直接依赖。主线 [5e86225](https://github.com/niloningbest-alt/zhiguang-studio/commit/5e8622523cab403acacbca9df8917d032d350820) 保持不动。[fix/g3-recovery-review](https://github.com/niloningbest-alt/zhiguang-studio/tree/fix/g3-recovery-review) 从 [a7776d4](https://github.com/niloningbest-alt/zhiguang-studio/commit/a7776d4d976ea86eb783d2418f6fd571f9445da1) 继续。先提交[三个复现用例](https://github.com/niloningbest-alt/zhiguang-studio/commit/95e3d0b7ecff5b448767d57e8af3368c8da1c9fa)，运行代码 [df55e18](https://github.com/niloningbest-alt/zhiguang-studio/commit/df55e18121d16ef50fabb3f262a89e5f7d25ee83)，最终同版复测候选 [6c9df6d](https://github.com/niloningbest-alt/zhiguang-studio/commit/6c9df6def8ec9c50662ee21d7915ebcb7b4b9d59)。后续提交仅含记录与脱敏证据。**未合并，D14 未开始。**

- 手动上传、正常生成、失败重试、原单核对以及剪辑交付共用同一作品的退回记录。旧片不能绕过审核。双段只替换问题段，内置展示镜头用完会提示补充新片。
- 三个复现用例修复后均无新增送审、结算或实扣。回执有疑问的原单保留 94 分模拟额度，待同号有效结果。退回后调价的 124 分审批与本机中断恢复继续通过。
- [复现对照、完整测试和浏览器验证](../integration/G3-RETURNED.md) · [测试过程](../evidence/D13/returned/6c9df6d/runs.json) · [交付单](receipts/D13/交付记录.md)。仅用于 Windows 本机模拟验收。旧启动包未重建。补充浏览器检查未通过。390 像素下已显示素材耗尽提示，但脚本统计了全工作台送审事件，实得 7、预期 2。待按本作品限定范围核对并补齐 390、1440 两档。未重试，不能据此判断本作品多送审。 暂不合并，不启动第四轮。

## ZG-DEV-018 · G3 返工回执复核 · 修复分支已交付

2026-12-14 北京时间 · ZG-03-F03 · 集成负责人。主线 [5e86225](https://github.com/niloningbest-alt/zhiguang-studio/commit/5e8622523cab403acacbca9df8917d032d350820) 保持不动。[fix/g3-recovery-review](https://github.com/niloningbest-alt/zhiguang-studio/tree/fix/g3-recovery-review) 从 [ece6e48](https://github.com/niloningbest-alt/zhiguang-studio/commit/ece6e484e075528c85d8ae33a7c308e835f75516) 接手，先补[回归断言](https://github.com/niloningbest-alt/zhiguang-studio/commit/a19ac4da3736e92d66eec4b096f3945cda614d2f)，程序候选 [3e99d19](https://github.com/niloningbest-alt/zhiguang-studio/commit/3e99d19d0bfb247178f42689cab329760cb52d39)。归档上次交接后，在 [14ea8fd](https://github.com/niloningbest-alt/zhiguang-studio/commit/14ea8fd055dc4d1adba9e6fb8224958a3dd6d747) 统一两处测试等待视频的方式，并在这个候选上重新运行全套及三组浏览器验证。后续只有交接与测试证据。**未合并，D14 未开始。**

- 退回后调价和确认恢复本机任务的入口在接手版已有，按原有审批规则复核通过。补上 11 秒旧成片误收的校验。无效结果不登记、不剪辑、不结算，保留原预留。有效回执到达后才按原请求继续。
- Windows 本机返工专项 9/9。Node 26.13.1 搭配 FFmpeg 9.1、Node 24.22.3 搭配 FFmpeg 7.1.1 分别通过全套 92/92。390 和 1440 像素的返工、恢复、账本和下载见[验收详情](../integration/G3-RECOVERY.md)。Linux 仿真只跑两条专项。首轮单核未完成首版剪辑，四核还暴露一处测试轮询超时。四核最终候选两条均通过。真实平台、真实扣费与手机真机未测。旧包不含本次改动。
- 本次还整理了上一窗口留下的 ZG-DEV-017 草稿和分环境记录。旧版 83、91 项结果分开保留。接手时没有开放的合并请求。下一步由集成负责人按授权处理分支，继续保留主线、旧版本和配对数据。

## ZG-DEV-017 · 二版返工修复 · 已推送，未合并

2026-12-13 北京时间 · 集成负责人 · ZG-03-F02。核实主线 [5e86225](https://github.com/niloningbest-alt/zhiguang-studio/commit/5e8622523cab403acacbca9df8917d032d350820) 和原分支 [ee4d013](https://github.com/niloningbest-alt/zhiguang-studio/commit/ee4d013ae5ce94efee1fdd36dbb4243b661f48c5)，接手时没有开放合并请求。沿用 [fix/g3-recovery-review](https://github.com/niloningbest-alt/zhiguang-studio/tree/fix/g3-recovery-review)，先补[复现用例](https://github.com/niloningbest-alt/zhiguang-studio/commit/3dfd4f20c6a90626f9bf980ce17c3b2d479211f1)，再验证[运行代码 5e6df21](https://github.com/niloningbest-alt/zhiguang-studio/commit/5e6df21d6a1a440734b23d9f23e9b06254a57bb7)。本次在 G3 范围内结束，未开始 D14。

- 退回后目录调价，制作中心可以在建单前核价。只计算对应视频段和剪辑。批准前不预留，再调价或额度不足时整单不派发。
- 中断后先核对原编号。确认属于同一笔纯本机演练，且原件和处理参数匹配时，才可确认恢复重新构图。缺少证据的旧单或外部任务继续保留预留。无自动补发，实扣为零。
- [最终测试候选 ece6e48](https://github.com/niloningbest-alt/zhiguang-studio/commit/ece6e484e075528c85d8ae33a7c308e835f75516) 只补充慢速环境下的进度查询，程序不变。Windows 随包环境 91 项通过，原 83 项保留。合成文件、本机浏览器、未覆盖的手机真机及平台分别见[二版返工验证](../integration/G3-REWORK.md)。[本次差异](https://github.com/niloningbest-alt/zhiguang-studio/compare/ee4d013ae5ce94efee1fdd36dbb4243b661f48c5...fix/g3-recovery-review) · [交付记录](receipts/D13/交付记录.md)。下一步按授权复核本分支，保留旧版和配对数据。

## ZG-DEV-016 · D10–D13 复查修复 · 仅在独立分支

2026-12-13 · 负责人为集成负责人，修复单 ZG-03-F01。主线 [5e86225](https://github.com/niloningbest-alt/zhiguang-studio/commit/5e8622523cab403acacbca9df8917d032d350820) 保持 ZG-DEV-015。在 [fix/g3-recovery-review](https://github.com/niloningbest-alt/zhiguang-studio/tree/fix/g3-recovery-review) 推送了七项修复和回归。采用 [b60a03e](https://github.com/niloningbest-alt/zhiguang-studio/commit/b60a03ede6965e7309f42db2278485916a47d622) 验证程序，后续记录不改变运行代码。**未合入 main，未开始 D14。**

- 从已提交快照核对原任务，保留无法核实的预留。支持相同目录续做、有效变化后重新核价与撤销未派发项。返工、上传重放、跨目录启动和工具自修复已覆盖。
- Windows 两套版本分别 83/83。Linux 7.1.5 剪辑 4/4。390 和 1440 像素各验证四份 MP4、退回重审、两种账本，并覆盖三种人工恢复路径。实机手机、真人实物与真实平台均未验收。
- [同版结果、初次失败与边界](../integration/G3-REPAIR.md) · [变更差异](https://github.com/niloningbest-alt/zhiguang-studio/compare/5e8622523cab403acacbca9df8917d032d350820...fix/g3-recovery-review) · [交付记录](receipts/D13/交付记录.md)。后续复核请先确认分支，再按授权处理。旧版、数据库与媒体均应成套保留。

## ZG-DEV-015 · D13 轻量启动包

上次主线 [929e28a](https://github.com/niloningbest-alt/zhiguang-studio/commit/929e28a885984643ff045ca118424dc81de0317b) 已读回，146 个文件的树摘要一致，15 个关键文件单独核对，干净副本复跑 73 项通过。由于完整包在线传输超时，补充 [QuickStart 启动包](../integration/quick/README.md) 及单独复测记录。程序仍为 [5a2d7b2](https://github.com/niloningbest-alt/zhiguang-studio/commit/5a2d7b2ab6578bbf5f62e91e8f09f42ebaa25ff7)，同版服务与界面。仅首启下载通用工具，凭据、模型与发布均关闭。D10–13 已完成本机联调，真实平台与业务效果未验证。未开始 D14。

## ZG-DEV-014 · D10–D13 交付

2026-12-13 北京时间 · **D00–D13 已合入 main，G3 本机联调通过，平台与业务验收待核实。** [程序 5a2d7b2](https://github.com/niloningbest-alt/zhiguang-studio/commit/5a2d7b2ab6578bbf5f62e91e8f09f42ebaa25ff7) · [证据 5115697](https://github.com/niloningbest-alt/zhiguang-studio/commit/5115697d00490f2a72819362e58c0e9d9b4c1afb) · [试用与测试](../integration/G3-REPORT.md)

- 三方先跑 [0a5d378](https://github.com/niloningbest-alt/zhiguang-studio/commit/0a5d3782c022bc6d1354dbe381c371360262f655) 同一正反样例，再分别在 dev-d10、dev-d11、dev-d12 开发。合流到 dev-d13，由集成负责人统一复测。四项均已交回，无在途开发。保留分支和 G2 恢复点 b2c6e07。
- 基线 42 项通过。候选 73 项全部通过。A01–14 回归，A15–20、A30 逐项留证。按交接手册 G3 关口标“仅模拟通过”。另已实测本机真实文件、两档宽度播放与下载、退回重审、并发预算、丢回执与暂停恢复。21 秒、11 秒、18 秒及 21 秒修订均可解码。独立 HTML 仅演练。
- 实扣 0。真实接口、账单、价格、真人连续性、口型与手机真机未验证。本次未取得 V1.3 原件，依最新指令与仓库记录执行。未开展 D14 及以后任务。下一步为用户试用与业务复核。未来实际调用需另列范围与费用后获授权。

## 历史记录 ZG-DEV-013 · D13 集成中

D10–D12 已依次合入 dev-d13，三分支合流点 ecc6cb6。负责人接入服务、创作台、全景及审片，初轮浏览器已实际下载合成样片。尚未合入 main。以任务表和后续同版记录为准，付费、真实平台及发布仍关闭。

## ZG-DEV-012 · G3 本机联调开工

2026-12-13。以主线 b2c6e07 为恢复点。核对 dev-d00 至 dev-d09 均无领先提交，无开放 PR。独立副本 98 文件 Git 树 2125ae9e1503449868b18aea013ae8b5cb34db06 与远端一致。42 项及 G2 浏览器演练通过。

集成负责人管理 dev-d13、共享文件及所有合并。[ZG-03-C1](../contracts/G3.md) 起点 0a5d378，三方各自确认 A14 正例、错款和缺本机登记的拒收样例后，在 dev-d10、dev-d11、dev-d12 按任务表分别开发。D13 待三方交回再做同版验证。真实调用、付费及发布关闭。旧目录和用户资料不参与测试。

## 上轮交付

2026-12-13（北京时间） · ZG-DEV-011 · 前序 ZG-DEV-010

**D00–D09 已合入 main。G0 通过，G1、G2 离线模拟通过。** [程序 2e82bf3](https://github.com/niloningbest-alt/zhiguang-studio/commit/2e82bf3c6ba41c0abc1eab12e53a19158b6854fc) · [证据 0da9e09](https://github.com/niloningbest-alt/zhiguang-studio/commit/0da9e09f0ab080581905d204e075f52ba4eef9a9) · [试用与测试报告](../integration/G2-REPORT.md)

- A01–04 通过。A05–14 仅模拟通过。A15–30 尚未执行。业务效果待用户验收。42 项自动测试、六档宽度、双页同步、SQLite 升级和重启、单文件、启动与复用均通过。
- D06 商品与素材、D07 平台适配、D08 内容流程、D09 集成负责人均已交回。dev-d06 至 dev-d09 保留回溯，交付已合并。本轮核对无开放 PR。下次重新查询远端分支及未合入变化。
- 本轮无真实外部请求、费用、发布或待恢复订单。工作台里的创作、审片与清单是模拟记录。独立网页与 SQLite 分开保存。个人资料、原稿和图像未进入仓库。
- 下一轮等待新授权。建议集成负责人先核定本机预算队列、媒体登记与剪辑接口，分别由本地服务、生成适配和剪辑负责人接 D10、D11、D12，再由 D13 同版联调。D10–21 未认领。
- 回退参照 G1 结束点 591dddf，停止服务，先冷备，配对还原到新目录。当前交付继续沿用 V1.2 的设计和全景。

## 历史快照 · 以下为 G1 交付时的记录

2026-12-13（北京时间） · ZG-DEV-007 · 前序 ZG-DEV-006

**D00–D05 已合入 main，G0 通过，G1 离线联调通过。** [已验证的程序 1700281](https://github.com/niloningbest-alt/zhiguang-studio/commit/1700281565e578a40b93014846ef610a3e53476f) · [运行步骤](../integration/README.md) · [实测报告](../integration/REPORT.md) · [C1](../contracts/README.md)

- A01–04 通过，A05–09 仅模拟通过，A10–30 未执行。19 项测试全部通过，另复核 6 档宽度、双页面同步、独立网页和接班重放。业务验收待用户确认。
- D00 集成、D01 接口、D02 本地服务、D03 界面、D04 模拟、D05 集成全部交回。本轮无未合并模块。各 dev-d00 至 dev-d05 分支留作回溯，实际分支状态每次重新检查。没有待处理的真实订单或审批。个人演练库不在 Git 内。
- 交付边界包括模拟分镜、手动推进、实际 SQLite 存储和模拟 JSON 导出。未测试手机真机。独立 HTML 使用本地浏览器存储，和数据库版分别保存。首次跨沙盒连接超时，同机启动与复用已验证。变更单只能登记和冻结。
- **下一轮建议** 在新的授权范围内从 D06 商品事实与模板保护开始，D07 模型目录与配置校验可并行，再由 D08 组织创意分镜、D09 联调。当前 D06–D21 均未认领。

## G1 当时的边界

用户授权集成负责人在私有仓库开发、测试、提交和合并 D00–D05。只做单账号本机离线模拟，禁止付费、账号操作、发布、上传原稿及凭据。已核对 PLAN-013 本机原件，建仓及开工状态以新授权和 GitHub 为准。D06–D21 仍待后续安排。没有生产批次、真实扣费或发布记录需要恢复。

开发前回退点 [b325268](https://github.com/niloningbest-alt/zhiguang-studio/commit/b32526895cae1b4911344d980a0f9bb2bf3a4e05) 仅含规范与展示版。通过新分支恢复，保留历史，禁止强推。接班先核对实际 main、分支、开放 PR、任务交接序号和证据。

## 交付顺序

| 关口 | 任务号 | 通过前应能证明 |
| --- | --- | --- |
| G0　接手与分工 | D00–D01 | 能查同一版本、任务所有者、回退点及接口样例，冲突可识别。 |
| G1　离线流程 | D02–D05 | 两款独立审批、重复操作、重启恢复和模拟导出可复现。 |
| G2　商品与内容 | D06–D09 | 换款、替换剧情、锁定与模型限制都能追溯到证据。 |
| G3　原片到样片 | D10–D13 | 原片按顺序直接交剪辑，能追查预算和断网恢复，实测与模拟分开。 |
| G4　首期交付 | D14–D17 | 经审核的整批视频及发布资料可下载，能在干净环境复现。团队自行发布。 |
| G5　后续扩展 | D18–D21 | 按实际权限分别验证选品、数据、多账号、手机和外部接口。 |

## 版本和交接记录

- 2026-12-13 · `PLAN-013` 是建仓前的离线快照。旧稿中的“尚未建仓”已过时。业务需求、演示版本和代码提交号分别管理。
- 2026-12-13 · `ZG-DOC-001` 初始化管理文档。任务和用例沿用原编号，私人模板以匿名测试情景代替。原件、内部演示、提示词和完整压缩包均保留在仓库外。需要原件时先核实能否在授权范围内读取，不要求用户重新访谈。
- 2026-12-13 · `ZG-DOC-002` 完成仓库读回检查。下方记录保留本次核验的版本和边界。
- 2026-12-13 · `ZG-DOC-003` 在 [上次文档版本](https://github.com/niloningbest-alt/zhiguang-studio/commit/b6beb01c932337d0c59659f5761b49340a406c72) 基础上加入 V1.2 设计归档、前端规范和接手规则。开发任务、负责人和正式验收状态没有变化。

## V1.2 展示版归档检查

- [设计目录](../design/README.md)收录一份离线 HTML、四张高清截图、31 秒手机操作视频、18 页图册，附[原件校验值](../design/v1.2/SHA256SUMS.txt)。展示版保留示例文案，排除内部版网页、私人提示词、内部压缩包和凭据。
- 从展示版归档副本在 Chromium 离线复核 320、390、768、1024、1280、1440 px 窗口宽度。检查首页、全景九个节点、角色切换及活动面板。390 和 1440 px 下分别通过与退回样片，完成、制作、待审、排队四项合计均保持 40。还检查了浅色外观及费用面板。
- 接手 D03 前先读[设计规范](../design/v1.2/README.md)。实际系统要区分放行与领取，按 [C1 草案](ARCHITECTURE.md)及后续决定处理。上述复核仅覆盖原型，未开始 D03，也不计为 D05 联调、手机真机测试或正式业务验收。

## 历史跨窗口读取检查 · ZG-DOC-002

核验对象为 `main` 上的管理文档提交 [8b1295b](https://github.com/niloningbest-alt/zhiguang-studio/commit/8b1295bb25d7f4c1cb03a00dffce40cf1ef81051)，对应 `ZG-DOC-001`。该次只补记检查结果，任务分配和验收状态未变。

- 从 GitHub 重新读取七份文件，内容与提交前逐份一致。重新下载该版本后核对了内部链接、任务依赖、全部用例引用及两份示例的数据结构。
- 一名没有原聊天记录的助手通过同一授权连接独立读取上述版本全部七份文件，正确给出记录号、核对码、任务状态、开发授权边界、D00 至 D05 的分工和重复审批规则。
- 核对时远端仅有 `main`，没有待合并的请求。未来窗口需有仓库访问权限，并在接手时重新获取最新版本。此检查不覆盖其他设备的未提交修改、真实代码合并或程序运行，不计入 A01 至 A30。

后续更新由集成负责人对照实际提交，按[交接表单](HANDOFF.md)留下新记录。保留上次有效证据和恢复位置。状态卡、任务表与验收表在同一批变更中更新。外部导出文件及对话不会跟随自动更新。
