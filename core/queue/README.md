# D10 本地队列

适用于 [ZG-03-C1](../../contracts/G3.md) 的单账号、人民币账本。所有金额用整数分。同步函数只读写传入的 JSON 快照，无定时器、外部调用或独立数据库。

## 接入顺序

1. 本地服务验证审批、账号和报价，在 SQLite 的 `BEGIN IMMEDIATE` 内读取最新快照。首次使用 `createLedger(limit_minor)`，随快照一起保存。所有队列变化与本次操作、事件、回执同事务提交。拒绝时丢弃本次快照。授权由服务验证。
2. `enqueue(ledger, input)` 按冻结的 `quote.charges` 逐行预留。传 G3 的八个绑定字段与请求号、段号、角色、助手、模型、素材编号、报价和模拟标志。整条收费的段号填 0。每行有独立的 `request_id`，同一意图重放沿用原号。已批准复用的原片由主服务绑定原素材、引用原请求，跳过对应生成行。修改版本后只为重做行建新号。
3. `claim(ledger, request_id)` 只领取一次。先提交含 `sending` 的快照，随后才由服务在事务外执行。受理时调用 `submitted(ledger, id, task_id)`，结算用 `settle(ledger, id, {receipt_id, amount_minor})`。同一账单号只登记一次。结算超出硬限须核对并取得调整许可，原预留依然有效。
4. `pause(ledger, scope_id, true)` 暂停该范围的新建、领取和重试，继续接收已发出的任务结果。传入 `false` 解除暂停，仍需明确领取。重启仅恢复快照。

## 回执不明时

发送超时用 `unknown(ledger, id)` 保留原预留。重启后遇到 `sending`、`submitted` 或 `unknown`，先由适配层按原请求或任务编号查平台、查账单。把查询结果交给 `reconcile(ledger, id, evidence)`，保留查询时间、来源和结果。

| 查询结果 | evidence | 后续 |
| --- | --- | --- |
| 已受理 | `{source:'platform', task_id}` | 使用原任务取回结果 |
| 账单已确认 | `{source:'bill', receipt_id, amount_minor}` | 结算一次 |
| 未查到或无查询条件 | `{source:'platform'}`、`{source:'bill'}` 或空对象 | 持续待核对，禁止直接重发 |

取消未领取的请求可用 `fail(ledger, id)`。已发意图须核实失败且未扣费，再用 `fail(ledger, id, {source:'platform', confirmed_no_charge:true, evidence_id})` 释放，可用账单核实并指定来源为 `bill`。重试经授权后用 `retry(ledger, failedId, newRequestId, approvalId)`，保留原尝试。额度变更用 `adjustLimit(ledger, newLimitMinor, approvalId)`。批准号由上层提供，函数仅登记和校验一致性。

## 费用与时间

`summary(ledger)` 的已付、预留、模拟三列共同占用上限。模拟请求结算只计入 `simulated_minor`。按角色和按款式汇总分别与总账相等。`processing_ms` 是每次领取到结束的时间之和，包含等待回执的时间。`elapsed_ms` 从首次领取算到最后结束，包含间隔，并行部分只算一次。在途任务算到读取时。两者都不含首次领取前的排队时间。

在仓库根目录运行 `node --test contracts/g3.test.mjs core/queue/queue.test.mjs`。A17 的 80 元是隔离库里合成的历史账单，用于测试实付列和并发预留。全部测试不产生真实支出。测试驱动仅用于临时库，不能挂到服务入口。回退前先停止服务，配对恢复代码、数据库和媒体的冷备到另一目录。
