import {binding, fields} from '../../contracts/g3.mjs'

// The caller reads and commits this JSON snapshot inside one BEGIN IMMEDIATE.
// Only an explicit claim creates a send intent. No transition calls a provider.
const timestamp = () => new Date().toISOString()
const money = x => Number.isSafeInteger(x) && x >= 0
const validId = x => typeof x === 'string' && /^[A-Za-z0-9_.:-]{1,256}$/.test(x)
function check(ok, code, message, job, details = {}) {
  if (ok) return
  const n = job?.segment_no
  throw Object.assign(new Error((n > 0 ? '第 ' + n + ' 段' : '') + message), {code,
    ...(n > 0 && {segment_no:n}), ...(job?.request_id && {object_id:job.request_id}), ...details})
}
function find(ledger, id) {
  const job = ledger.jobs.find(j => j.request_id === id)
  check(job, 'JOB_NOT_FOUND', '未找到请求，请核对请求编号')
  return job
}
function active(ledger, job) {
  check(!ledger.paused.includes(job.scope_id), 'PAUSED', '本款已暂停，请先恢复', job)
}
function allowed(job, ...states) {
  check(states.includes(job.status), 'JOB_STATE', '当前状态不允许此操作，请检查原请求和账单', job)
}
function booked(job) {
  if (job.status === 'failed') return 0
  return job.status === 'settled' ? job.settled_minor : job.amount_minor
}
function budget(ledger, amount, job, releasing = 0) {
  const available = ledger.limit_minor - ledger.jobs.reduce((n, j) => n + booked(j), 0) + releasing
  check(money(available), 'INVALID_BUDGET', '请核对额度与未结算记录', job)
  const gap = amount - available
  check(gap <= 0, 'BUDGET_EXCEEDED', '额度不足，还差 ' + gap + ' 分，请先申请调整额度', job,
    {shortfall_minor:gap, available_minor:available})
}
export function createLedger(limit_minor) {
  check(money(limit_minor), 'INVALID_BUDGET', '请以整数分填写预算上限')
  return {currency:'CNY', limit_minor, jobs:[], paused:[], adjustments:[]}
}

// Approval IDs must come from a decision verified by the owning service.
export function adjustLimit(ledger, limit_minor, approval_id) {
  check(validId(approval_id), 'APPROVAL_REQUIRED', '调整额度前请先取得批准')
  check(money(limit_minor), 'INVALID_BUDGET', '请以整数分填写预算上限')
  const prior = ledger.adjustments.find(a => a.approval_id === approval_id)
  if (prior) {
    check(prior.limit_minor === limit_minor, 'APPROVAL_CONFLICT', '原批准记录与新额度不符')
    return ledger
  }
  check(limit_minor >= ledger.jobs.reduce((n, j) => n + booked(j), 0), 'BUDGET_EXCEEDED',
    '新额度不能低于已用和预留的合计')
  ledger.adjustments.push({approval_id, previous_minor:ledger.limit_minor, limit_minor, at:timestamp()})
  ledger.limit_minor = limit_minor
  return ledger
}

function intent(input) {
  const {request_id, segment_no, role, agent = role, amount_minor, simulated, model_id,
    asset_ids = [], currency = 'CNY'} = input ?? {}
  check(money(amount_minor) && currency === 'CNY', 'UNPRICED', '请核实人民币报价，未知费用不能按零元处理', input)
  check([request_id, role, agent, model_id].every(validId) && typeof simulated === 'boolean' &&
    fields.every(k => ['plan_version','revision'].includes(k)
      ? Number.isSafeInteger(input[k]) && input[k] > 0 : validId(input[k])),
    'INVALID_REQUEST', '请核对请求编号、审批范围、版本、模型和计费方式', input)
  check(Number.isSafeInteger(segment_no) && segment_no >= (role === 'video' ? 1 : 0),
    'SEGMENT_SET_INVALID', '视频段号从 1 开始，整条任务段号为 0', input)
  check(Array.isArray(asset_ids) && [...asset_ids].every(validId), 'ASSET_INVALID', '请核对引用的素材编号', input)
  return {...binding(input), request_id, segment_no, role, agent, amount_minor, simulated, model_id,
    asset_ids:[...asset_ids]}
}
export function enqueue(ledger, input) {
  const data = intent(input)
  const prior = ledger.jobs.find(j => j.request_id === data.request_id)
  if (prior) {
    check(JSON.stringify(intent(prior)) === JSON.stringify(data), 'REQUEST_CONFLICT',
      '同一请求编号的任务、模型、引用或报价已改变', data)
    return prior
  }
  check(!ledger.jobs.length || data.account_id === ledger.jobs[0].account_id,
    'SCOPE_MISMATCH', '同一账本不能跨账号使用', data)
  const scope = ledger.jobs.find(j => j.scope_id === data.scope_id)
  check(!scope || (scope.batch_id === data.batch_id && scope.sku_id === data.sku_id),
    'SCOPE_MISMATCH', '同一审批范围的批次或款式已改变', data)
  const work = ledger.jobs.find(j => j.work_id === data.work_id && j.revision === data.revision)
  check(!work || fields.every(k => work[k] === data[k]),
    'SCOPE_MISMATCH', '同一作品修订的审批范围或分镜不一致', data)
  active(ledger, data)
  budget(ledger, data.amount_minor, data)
  const job = {...data, status:'queued', attempt:1, queued_at:timestamp(), checks:[]}
  ledger.jobs.push(job)
  return job
}
export function pause(ledger, scope_id, paused) {
  check(validId(scope_id) && typeof paused === 'boolean', 'INVALID_REQUEST', '请指定暂停范围及状态')
  const index = ledger.paused.indexOf(scope_id)
  if (paused && index < 0) ledger.paused.push(scope_id)
  if (!paused && index >= 0) ledger.paused.splice(index, 1)
  return paused
}
export function claim(ledger, id) {
  const job = find(ledger, id)
  active(ledger, job)
  allowed(job, 'queued')
  return Object.assign(job, {status:'sending', started_at:timestamp()})
}

function checkTask(ledger, job, task_id) {
  check(validId(task_id) && (!job.task_id || job.task_id === task_id) &&
    !ledger.jobs.some(j => j !== job && j.task_id === task_id),
    'TASK_CONFLICT', '平台任务编号无效或已绑定其他请求', job)
}
// A provider may return additional identifying fields. Never discard a mismatch.
function checkEvidence(ledger, job, evidence) {
  const keys = [...fields, 'request_id', 'segment_no', 'role', 'agent', 'model_id', 'simulated']
  check(keys.every(k => evidence?.[k] === undefined || evidence[k] === job[k]),
    'EVIDENCE_MISMATCH', '回执或核对记录与原请求不符', job)
  if (evidence?.task_id != null) checkTask(ledger, job, evidence.task_id)
}
export function submitted(ledger, id, task_id) {
  const job = find(ledger, id)
  checkTask(ledger, job, task_id)
  if (['submitted','settled'].includes(job.status) && job.task_id === task_id) return job
  allowed(job, 'sending')
  return Object.assign(job, {status:'submitted', task_id, submitted_at:timestamp()})
}
export function unknown(ledger, id) {
  const job = find(ledger, id)
  if (job.status === 'unknown') return job
  allowed(job, 'sending', 'submitted')
  return Object.assign(job, {status:'unknown', unknown_at:timestamp()})
}

function post(ledger, job, {receipt_id, amount_minor, currency = 'CNY'} = {}) {
  check(money(amount_minor) && currency === 'CNY', 'UNPRICED', '结算金额不明，请核对原账单', job)
  check(validId(receipt_id) && !ledger.jobs.some(j => j !== job && j.receipt_id === receipt_id),
    'RECEIPT_CONFLICT', '结算编号无效或已用于其他请求', job)
  if (job.status === 'settled') {
    check(job.receipt_id === receipt_id && job.settled_minor === amount_minor,
      'RECEIPT_CONFLICT', '该请求已结算，编号或金额与原账单不符', job)
    return job
  }
  // Release only this request's hold. A smaller final charge returns the difference.
  budget(ledger, amount_minor, job, job.amount_minor)
  return Object.assign(job, {status:'settled', receipt_id, settled_minor:amount_minor, finished_at:timestamp()})
}
export function settle(ledger, id, receipt) {
  const job = find(ledger, id)
  allowed(job, 'submitted', 'settled')
  checkEvidence(ledger, job, receipt)
  return post(ledger, job, receipt ?? {})
}

// Pass the result of a lookup, never an instruction to send. Missing information
// retains the whole hold, including an interrupted send with no platform ID.
export function reconcile(ledger, id, evidence = {}) {
  const job = find(ledger, id)
  allowed(job, 'sending', 'submitted', 'unknown', 'settled')
  const {source = 'unavailable', task_id, receipt_id, amount_minor} = evidence ?? {}
  check(['platform','bill','unavailable'].includes(source) &&
    (source !== 'unavailable' || (!task_id && !receipt_id)),
    'EVIDENCE_MISMATCH', '请核对查询来源和原请求编号', job)
  checkEvidence(ledger, job, evidence)
  const fullReceipt = receipt_id != null && amount_minor != null
  if (job.status === 'settled') return fullReceipt ? post(ledger, job, evidence) : job
  if (fullReceipt) {
    post(ledger, job, evidence)
    if (task_id != null) job.task_id = task_id
  } else if (source === 'platform' && task_id != null && receipt_id == null) {
    Object.assign(job, {status:'submitted', task_id, submitted_at:job.submitted_at ?? timestamp()})
  } else {
    unknown(ledger, id)
  }
  job.checks.push({at:timestamp(), source, outcome:job.status})
  return job
}
// A local result is not a platform receipt. Called inside the same transaction as registration and settlement.
export function confirmLocalResult(ledger,id,{task_id,sha256,confirmation_id}){
  const job=find(ledger,id)
  allowed(job,'unknown')
  const p=job.local_processing
  const valid=p?.kind==='reframe'
    ?p.processor==='studio-kit'&&p.version===1&&p.request_id===id&&p.task_id===task_id&&validId(confirmation_id)&&sha256!==p.source_sha256
    :job.local_sha256===sha256
  check(job.simulated&&job.agent==='video'&&job.task_id===task_id&&task_id==='OFFLINE-'+id&&
    /^[a-f0-9]{64}$/.test(sha256)&&valid,'EVIDENCE_MISMATCH','本机处理结果不符合原请求',job)
  job.status='submitted'
  job.checks.push({at:timestamp(),source:'local',outcome:'submitted',sha256,confirmation_id})
}
export function fail(ledger, id, evidence = {}) {
  const job = find(ledger, id)
  if (job.status === 'failed') return job
  allowed(job, 'queued', 'sending', 'submitted', 'unknown')
  if (job.status !== 'queued') {
    const {source, confirmed_no_charge, evidence_id, receipt_id, amount_minor} = evidence ?? {}
    checkEvidence(ledger, job, evidence)
    check(confirmed_no_charge === true && validId(evidence_id) && ['platform','bill'].includes(source) &&
      receipt_id == null && (amount_minor == null || amount_minor === 0),
      'PROOF_REQUIRED', '请求可能已受理，须先确认失败且未扣费', job)
    job.checks.push({at:timestamp(), source, outcome:'confirmed_no_charge', evidence_id})
  }
  return Object.assign(job, {status:'failed', finished_at:timestamp()})
}
export function retry(ledger, id, request_id, approval_id) {
  const old = find(ledger, id)
  allowed(old, 'failed')
  check(validId(approval_id), 'APPROVAL_REQUIRED', '请核对本次重试许可', old)
  const prior = ledger.jobs.find(j => j.retry_of === id)
  if (prior) {
    check(prior.request_id === request_id && prior.approval_id === approval_id,
      'REQUEST_CONFLICT', '已为原请求安排重试，请检查现有进度', old)
    return prior
  }
  check(!ledger.jobs.some(j => j.request_id === request_id), 'REQUEST_CONFLICT', '请为重试提供新请求编号', old)
  const next = enqueue(ledger, {...intent(old), request_id})
  return Object.assign(next, {retry_of:id, attempt:old.attempt + 1, approval_id})
}

const totals = () => ({paid_minor:0, reserved_minor:0, simulated_minor:0})
function group(map, key) {
  if (!map.has(key)) map.set(key, totals())
  return map.get(key)
}
export function summary(ledger) {
  const all = totals(), roles = new Map(), skus = new Map()
  let first = Infinity, last = 0, processing_ms = 0
  const now = Date.now()
  for (const j of ledger.jobs) {
    const column = j.status === 'settled'
      ? (j.simulated ? 'simulated_minor' : 'paid_minor') : 'reserved_minor'
    for (const row of [all, group(roles,j.role), group(skus,j.sku_id)]) row[column] += booked(j)
    if (!j.started_at) continue
    const start = Date.parse(j.started_at)
    const end = Math.max(start, j.finished_at ? Date.parse(j.finished_at) : now)
    first = Math.min(first, start)
    last = Math.max(last, end)
    processing_ms += end - start
  }
  return {...all, by_role:Object.fromEntries(roles), by_sku:Object.fromEntries(skus),
    processing_ms, elapsed_ms:first === Infinity ? 0 : last - first}
}
