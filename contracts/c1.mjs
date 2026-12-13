// Shared C1 wire types. Use from Node and the browser. Amounts are integer fen.
export const ACCOUNT = 'AC-01'
export const catalog = [
  {sku_id:'VEST-GRAY',name:'加绒保暖背心',variant:'灰色',image:0},
  {sku_id:'TOP-BEIGE',name:'米杏色保暖衣',variant:'米杏',image:1},
  {sku_id:'SOCK-WHITE',name:'罗纹中筒袜',variant:'米白',image:2}
]
export const roles = ['control','writer','director','media','video','editing','quality','data','human']
export const unit_minor = 228
export const version = 'C1'
export function requireC1(ok, code='INVALID', message='操作缺少有效参数') {
  if (!ok) throw Object.assign(new Error(message), {code})
}
const id = x => typeof x === 'string' && /^[a-zA-Z0-9_-]{1,90}$/.test(x)
const positive = x => Number.isSafeInteger(x) && x > 0
export function checkCommand(c) {
  requireC1(c && c.contract_version === version, 'CONTRACT_VERSION','请使用 C1 版本')
  requireC1(c.account_id === ACCOUNT,'SCOPE_MISMATCH','账号不符')
  requireC1(id(c.command_id))
  const op = c.operation
  if(op==='Studio') {
    requireC1(positive(c.expected_version) && ['library','models','draft','submit','kit','original'].includes(c.area))
    requireC1(c.input && typeof c.input==='object' && !Array.isArray(c.input))
    return c
  }
  requireC1(['PlanProposed','PlanApproved','Generate','ReviewDecided','Claim','Finish','Export','Pause','Resume','Withdraw','LocalSample','ImportRaw','Limit','Reconcile','ResumeLocal','Requote','ApproveRemainder','CancelPending'].includes(op))
  if (op === 'PlanProposed') {
    requireC1(Array.isArray(c.items) && c.items.length > 0 && c.items.length <= catalog.length)
    requireC1(c.items.every(x => x && catalog.some(p=>p.sku_id===x.sku_id) && positive(x.target) && x.target<=100))
    requireC1(new Set(c.items.map(x=>x.sku_id)).size===c.items.length)
    requireC1(c.brief === undefined || (typeof c.brief === 'string' && c.brief.length<=400))
    return c
  }
  requireC1(id(c.batch_id) && positive(c.plan_version) && positive(c.expected_version))
  if (op === 'PlanApproved') {
    requireC1(positive(c.amount_minor),'UNPRICED','请核对报价')
    return c
  }
  requireC1(id(c.scope_id) && id(c.sku_id))
  if (['LocalSample','ImportRaw','Limit','Reconcile','ResumeLocal','Requote','ApproveRemainder','CancelPending'].includes(op)) {
    if(['Reconcile','ResumeLocal','Requote','CancelPending','ApproveRemainder'].includes(op))requireC1(c.confirm===true,'APPROVAL_REQUIRED','请先确认本次操作')
    if(op==='ResumeLocal')requireC1(id(c.request_id)&&id(c.task_id),'JOB_STATE','请按原请求和任务编号确认恢复')
    if(op==='ApproveRemainder')requireC1(id(c.proposal_id)&&Number.isSafeInteger(c.amount_minor)&&c.amount_minor>=0,'UNPRICED','请核对剩余报价')
    requireC1(id(c.story_id) && id(c.work_id) && positive(c.revision),'STORY_MISSING','请先从创作台确认分镜与费用')
    if(op==='Limit') requireC1(positive(c.limit_minor)&&c.confirm===true,'INVALID_BUDGET','请明确确认新的模拟硬上限')
    if(op==='ImportRaw') requireC1(positive(c.segment_no)&&c.confirm===true,'SEGMENT_SET_INVALID','请确认该段原片和使用权限')
    if(op==='LocalSample') requireC1(Number.isSafeInteger(c.amount_minor)&&c.amount_minor>=0&&c.confirm===true,'UNPRICED','请确认本次费用')
  }
  if (op==='ReviewDecided'||op==='Withdraw') {
    requireC1(id(c.work_id) && positive(c.revision) && id(c.cut_asset_id) && positive(c.round))
    if (op==='ReviewDecided') {
      requireC1(['approve','return'].includes(c.decision))
      if(c.decision==='return') {
        requireC1(Number.isSafeInteger(c.at_ms) && c.at_ms>=0 && c.at_ms<(c.story_id?40500:21000) &&
          typeof c.feedback==='string' && c.feedback.trim() && c.feedback.length<=500,'FEEDBACK','请填写原话和片内时间点')
      }
    }
  }
  if (op==='Claim') requireC1(positive(c.count) && c.count<=100)
  return c
}
export function checkEdit(e) {
  requireC1(e?.contract_version===version,'CONTRACT_VERSION')
  requireC1(e.event_type==='EditReady' && id(e.event_id) && positive(e.event_seq) &&
    id(e.account_id) && id(e.batch_id) && id(e.scope_id) && id(e.sku_id) && id(e.work_id) &&
    positive(e.revision) && positive(e.plan_version) && id(e.from_role) && id(e.to_role) &&
    Number.isFinite(Date.parse(e.occurred_at)) && /(?:Z|[+-]\d\d:\d\d)$/.test(e.occurred_at))
  const p=e.payload, a=p?.segments
  requireC1(positive(p?.shot_plan_version) && Array.isArray(a) && a.length>0 && a.length===p.segment_count &&
    a.every((s,i)=>s?.segment_no===i+1 && positive(s.duration_ms) && ['mute','dialogue'].includes(s.audio)),
    'SEGMENT_SET_INVALID','片段不完整或顺序不符')
  requireC1(a.every(s=>id(s.asset_id)),'ASSET_NOT_LOCAL','请先登记素材')
  return e
}
export function command(operation, batch, scope, extra={}) {
  const work=scope?.works.find(w=>w.status==='wait') ?? scope?.works[0]
  return {contract_version:version,account_id:ACCOUNT,operation,command_id:crypto.randomUUID(),
    ...(batch && {batch_id:batch.batch_id,plan_version:batch.plan_version,expected_version:(scope??batch).version}),
    ...(scope && {scope_id:scope.scope_id,sku_id:scope.sku_id}),
    ...(scope?.story && {story_id:scope.story.id}),
    ...(['ReviewDecided','Withdraw'].includes(operation) && work && {work_id:work.work_id,
      revision:work.revision,cut_asset_id:work.cut_asset_id,round:work.revision}),...extra}
}
export function counts(scopes) {
  const r={done:0,run:0,wait:0,queue:0}
  for(const s of scopes) for(const w of s.works) r[w.status]++
  return r
}
