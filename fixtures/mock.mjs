import {createHash} from 'node:crypto'
import {ACCOUNT, catalog, requireC1} from '../contracts/c1.mjs'

// G1 only. These are synthetic identifiers, never paths or registered media.
const defaultShots = [
  {segment_no:1, duration_ms:10000, audio:'dialogue'},
  {segment_no:2, duration_ms:11000, audio:'mute', captions:false, music:false}
]
const scopeKeys = ['account_id','batch_id','scope_id','sku_id','work_id']
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,90}$/.test(value)
const positive = value => Number.isSafeInteger(value) && value > 0

function binding(input,story) {
  requireC1(input?.account_id === ACCOUNT && (story ?
    story.account_id===ACCOUNT && story.plan.ready && story.plan.product.sku_id===input.sku_id :
    catalog.some(p => p.sku_id === input.sku_id)),
    'SCOPE_MISMATCH','模拟账号或款式不符')
  requireC1(scopeKeys.every(k => validId(input[k])) && positive(input.revision) && positive(input.plan_version))
  // Use a fixed field order and exclude unrelated inputs, including user feedback.
  return Object.fromEntries([...scopeKeys,'revision','plan_version'].map(k => [k,input[k]]))
}

function assetKey(bound) {
  const tag = createHash('sha256').update(JSON.stringify(bound)).digest('hex').slice(0,24)
  return `${bound.work_id.slice(0,24)}-R${bound.revision}-${tag}`
}

// Arrivals may be reordered or redelivered. Only an identical receipt can be
// replayed. A second receipt for an occupied slot must never replace the first.
function shotList(story) {
  return story ? story.plan.segments.map(({segment_no,duration_ms,audio,captions,music})=>
    ({segment_no,duration_ms,audio,captions,music})) : defaultShots
}

export function assembleSegments(input, receipts, story) {
  const bound = binding(input,story)
  const shots=shotList(story)
  const key = assetKey(bound)
  const slots = new Map()
  requireC1(Array.isArray(receipts),'SEGMENT_SET_INVALID','缺少模拟回执')
  for (const r of receipts) {
    requireC1(scopeKeys.every(k => r?.[k] === bound[k]),'SCOPE_MISMATCH','回执与当前作品不符')
    requireC1(r.revision === bound.revision && r.plan_version === bound.plan_version,
      'STALE_VERSION','回执属于其他版本')
    const s = r.segment
    const n = s?.segment_no
    requireC1(positive(n) && n <= shots.length && validId(r.receipt_id),
      'SEGMENT_SET_INVALID','模拟回执段号或编号无效')
    requireC1(validId(s.asset_id),'ASSET_NOT_LOCAL','缺少模拟素材编号')
    const shot = shots[n-1]
    requireC1(s.asset_id === `MOCK-RAW-${key}-${n}` && s.duration_ms === shot.duration_ms &&
      s.audio === shot.audio && s.captions === shot.captions && s.music === shot.music,
      'ASSET_INVALID','模拟素材与分镜不符')
    requireC1(r.receipt_id === `MOCK-RCPT-${key}-${n}`,
      'SEGMENT_SET_INVALID','回执编号与片段不符')
    if (!slots.has(n)) slots.set(n,{...shot,asset_id:s.asset_id})
  }
  requireC1(slots.size === shots.length,'SEGMENT_SET_INVALID','片段不完整')
  return shots.map(shot => slots.get(shot.segment_no))
}

export function simulate(input, feedback='', story) {
  const bound = binding(input,story)
  const shots=shotList(story)
  requireC1(typeof feedback === 'string' && feedback.length <= 500,'FEEDBACK','请传入退回原话')
  const key = assetKey(bound)
  const cut_asset_id = `MOCK-CUT-${key}`
  const shot_plan_version = bound.revision
  const steps = []
  // Step duration is simulated processing time. Media lengths live inside
  // shots, segments and the cut timeline, separately from processing time.
  function send(event_type, from_role, to_role, message, amount_minor, duration_ms, extra={}) {
    // Each simulated model charge is assigned to exactly one handoff.
    if(story) {
      const agentByStep={ScriptRequested:['control'],ScriptReady:['writer','script_review'],
        ShotPlanReady:['director'],PromptsReady:['prompt'],CallUpdated:['video'],CutReady:['editing'],
        QualityChecked:['vision','quality'],SummaryReady:['data']}
      const charges=story.plan.quote.charges.filter(c=>agentByStep[event_type]?.includes(c.agent) &&
        c.role===from_role && (!c.segment_no || c.segment_no===extra.segment_no))
      amount_minor=charges.reduce((sum,c)=>sum+c.amount_minor,0)
      extra={...extra,story_id:story.id,models_revision:story.plan.quote.revision,charges}
    }
    const payload = {message, amount_minor, duration_ms, currency:'CNY', simulated:true, charged_minor:0, ...extra}
    steps.push({event_type,from_role,to_role,payload})
  }
  send('ScriptRequested','control','writer','按已确认方案准备模拟脚本',0,250)
  send('ScriptReady','writer','director',feedback ? '修订脚本和退回原话已交导演' : '脚本已交导演拆分镜头',
    6,1800,feedback ? {feedback} : {})
  send('ShotPlanReady','director','media',`第 ${shot_plan_version} 版分镜已就绪，共 ${shots.length} 段`,
    8,2400,{shot_plan_version,shots:shots.map(s => ({...s}))})
  if(story) send('PromptsReady','director','video','已按所选模型适配 '+shots.length+' 段提示词',0,300,
    {shot_plan_version,prompt_refs:shots.map(s=>story.id+'-'+s.segment_no)})
  const receipts = []
  for (const shot of shots) {
    const n = shot.segment_no
    const actual=story?.plan.segments[n-1]
    send('SegmentReady','media','video',`第 ${n} 段参考素材已核对`+(actual?' · '+actual.model_id:''),6,600,
      {shot_plan_version,segment_no:n,reference_asset_id:actual?.asset_ids[0]??`MOCK-REF-${key}-${n}`,
        ...(actual && {reference_asset_ids:actual.asset_ids,model_id:actual.model_id,
          params:story.plan.quote.segments[n-1].params,prompt_ref:story.id+'-'+n})})
    receipts.push({...bound,receipt_id:`MOCK-RCPT-${key}-${n}`,segment:{...shot,asset_id:`MOCK-RAW-${key}-${n}`}})
  }
  // Deliver the second segment first so the ordinary workflow tests ordering.
  receipts.reverse()
  for (const receipt of receipts) {
    const n = receipt.segment.segment_no
    send('CallUpdated','video','media',`收到第 ${n} 段模拟回执`,90,n === 2 ? 15000 : 16000,
      {segment_no:n,receipt,status:'simulated'})
  }
  const segments = assembleSegments(bound,receipts,story)
  send('EditReady','media','editing',segments.length+' 段素材已按分镜顺序交给剪辑',0,450,
    {shot_plan_version,segment_count:segments.length,segments})
  let cut_duration_ms = 0
  const timeline = segments.map(({segment_no,asset_id,duration_ms}) => {
    const start_ms = cut_duration_ms
    cut_duration_ms += duration_ms
    return {segment_no,asset_id,start_ms,end_ms:cut_duration_ms}
  })
  send('CutReady','editing','quality','模拟剪辑完成，'+cut_duration_ms/1000+' 秒时间线已交审核',14,3400,
    {cut_asset_id,cut_duration_ms,timeline})
  send('QualityChecked','quality','data','已核对模拟片段顺序、声音要求和时长',8,2200,{cut_asset_id})
  send('SummaryReady','data','human','模拟制作记录已汇总，实际扣费为零',0,150,{cut_asset_id})
  return {cut_asset_id,segments,steps}
}
