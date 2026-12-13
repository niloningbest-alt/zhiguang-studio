# C1 · 2026-12-13 · 本机离线版

只在 127.0.0.1 运行。Node 24.13+（实测版本见证据）内置 HTTP 与 SQLite，原生 ES 模块复用 V1.2 布局、图标、字体、图片和动效。原模拟路径不需要额外运行依赖。单机信任当前 Windows 用户，服务签发本地会话，验证 Host、Origin 和会话；不提供远程登录。仅本地工作台为权威，界面只提交意图。数据库、会话和用户输入不得入库到 Git。

## G3 本机扩展

见[请求、队列与本机媒体](G3.md)、[脱敏交接样例](../evidence/D13/A15/5a2d7b2/handoff.json)、[同版联调](../integration/G3-REPORT.md)。本机 MP4 流程使用 Node.js 内置 HTTP 与 SQLite，额外调用本机 FFmpeg 与 ffprobe。独立网页不包含服务、凭据、媒体库或剪辑。下列 Generate 与 Export 继续仅用于旧模拟任务。本机任务走 LocalSample、CutReady 和受会话保护的文件下载。

## 请求

GET /api/state → 完整快照。支持 ?after=事件序号，无变化 204，有变化返回完整快照。POST /api/command（同源 JSON）→ {status:'accepted',command_id,batch_id,scope_id?,event_seq, ...}，之后重新读快照。拒收 → 4xx {status:'rejected',code,message,object_id,hint,retryable,current_version?}。相同编号和内容返回原响应，改内容冲突。见 c1.mjs 的 command、checkCommand 与 examples.json。批次确认检查批次 version，款级只检查对应范围 version，互不阻塞。

- PlanProposed 无 batch 或 scope，extra={items:[{sku_id,target}],brief?}，仅保存方案。PlanApproved 带 batch，extra={amount_minor:batch.amount_minor}，各款只让首条进入制作。
- Generate 带 batch、scope，模拟首条或退回后的送审。ReviewDecided 带两者及 {decision:'approve'} 或 {decision:'return',feedback,at_ms}。由 command 自动携带待审作品、版本、轮次及样片。退回立即升版回到 run，重新 Generate，必须再次人工审批。Withdraw 带原作品信息，保留已批准记录并冻结范围，另立变更单。
- Claim 带 {count}，只领取已放行的 queue。Finish 结清已领取的批量 run。Pause / Resume 控制新派发。Export 仅对已完成范围返回 manifest 对象，界面下载 JSON。以上均需 batch 和 scope。各步可手动推进，状态不依赖浏览器钟表。模拟单价按每条 228 分估算，返工按次单列，实际扣费恒为 0。

## 快照

state = {contract_version:'C1',account_id:'AC-01',event_seq,batches:[batch],events:[event]}。按创建时间升序，首批为 40 条演练，后续可切换。batch = {batch_id,plan_version:1,version,brief,amount_minor,approved:boolean,scopes:[scope],created_at}。scope = {scope_id,sku_id,target,version,paused:boolean,frozen:boolean,works:[],decisions:[],changes:[],exported:boolean}。用 catalog 按 sku_id 取名称与 image（原展示版产品下标）。审批前 works 为空。work = {work_id,slot_no,revision,status:'queue'|'run'|'wait'|'done',released:boolean,cut_asset_id:string|null,sample:boolean}。退回留档 decisions 含命令、审批编号、时间。事件按 event_seq 升序追加，含架构草案通用字段和作品关联字段，payload 至少含 message，费用与处理时间使用 amount_minor、duration_ms，归于 from_role，真实扣费 0。使用 roles 下标依次表示总控、编剧、导演、资产、生成、剪辑、审核、数据、人工。完整快照替代增量合并，断线或缺口后整表重读。

## 实现边界

- core/server.mjs 导出 createStudio({dbPath,port}) 异步返回 {url,close}，close 可 await，port=0 随机端口。GET / 返回 ui/page.mjs 的 page() 同步拼装字符串，静态文件只开放 ui、contracts 所需 .mjs/.css。服务端读写 SQLite 事务，导入 core/engine.mjs 的 initialState() 和 apply(state,command)。后者同步修改事务私有快照并返回 accepted 响应，失败抛带 code 和 message 的 Error，回滚。命令去重在事务内先于版本校验，服务端可持久化整个快照并分表保存事件、操作及命令回执。
- fixtures/mock.mjs 导出 simulate({account_id,batch_id,scope_id,sku_id,work_id,revision,plan_version},feedback='')，同步确定性返回 {cut_asset_id,segments,steps:[{event_type,from_role,to_role,payload}]}。每步由引擎补全事件头。EditReady 交付已排序模拟编号，禁止当作真实本地视频。fixtures 提供乱序、重复、错误绑定验证。引擎及接口负责人验证退回、领取顺序、重复批准与旧版冲突。
- ui/page.mjs 复用原型但不修改 design。只使用服务快照和纯函数，通过同一套 C1 命令操作。模拟角色节点与活动面板按事件和状态显示，估算与实际扣费分开。审批按钮必须绑定打开时的版本。

## 变化与回退

将架构中的 PlanProposed、PlanApproved、ReviewDecided、EditReady 等冻结为 G1 子集，新增本地推进命令。真实媒体、预算、平台与多人授权仍用后续任务设计。C1 可增可选字段；改名、删字段、改单位或语义须提 C2，列生产端、消费端、转换及失败样例，先兼容读后迁移写。旧协议直接拒绝，旧基线另开分支重测。回退前停止服务，冷备数据库及关联文件，使用对应版本副本恢复，禁止用旧数据覆盖现用库。

## C1 可选扩展 · G2 · 2e82bf3

变更号 ZG-02-C1。原 G1 命令和计价保持兼容。仓库外的工作数据包括模板原文、缩略图和本机草稿。不要把它们用于测试提交。演练使用[合成输入与拒绝路径](../integration/g2.test.mjs)。

### 请求与版本

- `GET /api/state` 增加 `studio={version,resources,library,models,drafts}`。旧 SQLite 快照在同一事务补上该字段，保留表、批次、事件和审批。在浏览器版使用 G2 独立存储。
- `POST /api/studio` 用相同账号、同源会话、审计、命令号与回执。仅接受 Studio 操作，UTF-8 JSON 不超过 256 KiB。`/api/command` 保持原 32 KiB 限制。每次成功写入都增加工作台版本与事件序号。输入以 `command('Studio',null,null,{area,expected_version:state.studio.version,input})` 构造。
- `area=library` 调用 catalog/index.mjs。action 可为 saveProduct、saveTemplate、restoreTemplate、favorite、saveFact、addAsset、reviewAsset。模板不可覆盖旧版本。原文最多 32,000 字。图片在浏览器缩略，后端只接收数据 URI 或索引，实物证据核对账号、款式、细节类别及审核，不接受生成图作证。
- `area=models` 调用 adapters/catalog/index.mjs。refresh 选择 base、removed、price 三种本机情景，configure 设置角色、型号及参数。单独保存目录修订号、每段能力与报价快照。报价为整数分，未知为 null。报价明细映射到原全景节点，历史批次不依赖实时目录。
- `area=draft` 的 plan 接受下面的创作参数。使用服务器保存的模板、资料和目录重新计算，不接收调用方自报的审核结论。结果保存在 drafts，返回 draft_id。锁定冲突保留说明，独立提交 `{action:'allow',draft_id}` 仅给该草稿一次例外，生成新的草稿编号。不能同时附加另一份要求。
- `area=submit` 的 `{draft_id,target}` 把已通过且未使用的草稿变成待确认批次。收到 batch_id 后按 G1 的 PlanApproved 等操作继续。素材、模板或模型变化会使旧草稿和未确认的报价过期，收藏除外。已确认任务按原配置模拟，生成、领取、完成前仍检查参考图未被退回。不得借 G1 的快速演练修改 G2 快照。

```json
{
  "action": "plan",
  "request": {
    "sku_id": "VEST-GRAY",
    "opening_id": "OPEN-1",
    "display_id": "SHOW-1",
    "mode": "silent",
    "durations": [7000, 11000],
    "models": [{"model_id": "ty-fast"}, {"model_id": "ty-pro"}],
    "refs": [["EX-VEST-GRAY"], ["EX-VEST-GRAY"]],
    "threshold": 75,
    "max_rounds": 2,
    "auto_revise": false
  }
}
```

### 交付与拒绝

planning/index.mjs 读取换品副本和模型适配器。mode 可为 template、silent、ai、custom、display。单段 display 只传一组时长、参考图和模型。省略 refs 允许按审核状态匹配，手选空列表意味着缺图。每段按实际顺序给出段号、起止毫秒、声音、提示词、模型、证据和各自独立的图片槽位。

- 草稿可能创建成功但 plan.ready 为 false。查看 issues 和 review.rounds 可知原因。典型情形包括 LOCK_CONFLICT、SCRIPT_REVIEW、ASSET_UNREVIEWED、SKU_MISMATCH、MODEL_DURATION、MODEL_UNAVAILABLE、UNPRICED。相关参考图或模型问题必须修正后再评审。
- 工作台拒绝 STALE_VERSION、STALE_PLAN、LOCK_SCOPE、STORY_BLOCKED、STORY_USED、ASSET_WITHDRAWN 等。拒收不推进事件序号。修改内容应使用新操作号。数据库事务保证同号同内容只执行一次。
- scope.story 保存本批草稿副本。按段发 PromptsReady 对应的索引和 SegmentReady 引用，EditReady 按段序输出模拟编号。退回时间必须在本次总时长以内。下载清单附模板版本、证据号、引用号及模型编号，不包含原文、提示词或缩略图。
- 仅工作台资料变动产生的 StudioChanged 事件不关联订单，batch_id、plan_version 为 null。批次页面只消费当前批次事件。引擎、存储、独立版、协作图和费用显示在本版一起升级。停止服务、冷备整个数据目录后，用 G1 和原配备份在另一目录回退。
