import { requireC1 } from '../../contracts/c1.mjs'

// The role links are the original C1 panorama nodes. A video is billed by
// segment. Services outside this simulated route have no fabricated usage.
const duties = [
  ['control','总控','control','text'],
  ['selection','选品','control','vision','image',false],
  ['research','市场调研','data','vision','video',false],
  ['writer','编剧','writer','text'],
  ['script_review','剧本评审','writer','text'],
  ['director','导演','director','text'],
  ['prompt','提示词','director','text'],
  ['media','资产与生图','media','image',null,false],
  ['vision','视觉审核','quality','vision','image'],
  ['video','视频生成','video','video'],
  ['editing','剪辑','editing','text'],
  ['quality','成片审核','quality','vision','video'],
  ['publisher','发布运营','data','text',null,false],
  ['data','数据分析','data','text']
].map(([id,label,role,kind,input,active=true])=>({id,label,role,kind,input:input??null,active}))

const labels = {base:'标准目录',removed:'标准版下架',price:'标准版调价'}
const record = x => !!x && typeof x==='object' && !Array.isArray(x)
const only = (obj,keys) => record(obj) && Object.keys(obj).every(k=>keys.includes(k))
const priced = n => Number.isSafeInteger(n) && n>0 && n<=1_000_000
const lookup = (models,id) => models.items.find(m=>m.model_id===id)
const defaults = {
  video:{ratio:'9:16',resolution:'720p'}, image:{ratio:'9:16',resolution:'720p'},
  text:{temperature:0.7}, vision:{detail:'standard'}
}

// Synthetic provider response, never a claim about the upstream API. No
// remote client, token or account is used. Adapter output always uses ms/fen.
function mockTianyue(scenario) {
  return [
    {id:'ty-standard',title:'天悦 · 标准',type:'video',fen:scenario==='price'?120:90,
      enabled:scenario!=='removed',seconds:[5,15],refs:6,voice:true,hd:30},
    {id:'ty-fast',title:'天悦 · 轻量',type:'video',fen:55,seconds:[3,8],refs:2,voice:false},
    {id:'ty-pro',title:'天悦 · 专业',type:'video',fen:165,seconds:[5,20],refs:10,voice:true,hd:45},
    {id:'ty-pending',title:'天悦 · 体验',type:'video',fen:null,seconds:[5,15],refs:5,voice:true,hd:30},
    {id:'ty-image',title:'天悦 · 图绘',type:'image',fen:18,hd:6},
    {id:'ty-image-plus',title:'天悦 · 图绘 Pro',type:'image',fen:28,hd:8}
  ]
}

function adaptTianyue(rows) {
  return rows.filter(row=>row.enabled!==false).map(row=>{
    const capabilities={
      ratios:row.id==='ty-fast'?['9:16']:['9:16','16:9'],
      resolutions:row.hd?['720p','1080p']:['720p'],
      hd_minor:row.hd??null
    }
    if(row.type==='video') Object.assign(capabilities,{
      min_ms:row.seconds[0]*1000,max_ms:row.seconds[1]*1000,max_refs:row.refs,
      audio:row.voice?['mute','dialogue']:['mute']
    })
    return {model_id:row.id,name:row.title,kind:row.type,provider:'天悦模拟目录',
      amount_minor:priced(row.fen)?row.fen:null,capabilities}
  })
}

function directory(scenario) {
  const external=[
    ['text-lite','简言','文字中转模拟','text',4,{min_temperature:0,max_temperature:1}],
    ['text-plus','简言 Pro','文字中转模拟','text',8,{min_temperature:0,max_temperature:1.5}],
    ['vision-base','明察','视觉中转模拟','vision',10,{inputs:['image','video'],fine_minor:4}],
    ['vision-still','明察 · 静帧','视觉中转模拟','vision',5,{inputs:['image'],fine_minor:2}],
    ['vision-plus','明察 Pro','视觉中转模拟','vision',16,{inputs:['image','video'],fine_minor:6}]
  ].map(([model_id,name,provider,kind,amount_minor,capabilities])=>
    ({model_id,name,provider,kind,amount_minor,capabilities}))
  return [...adaptTianyue(mockTianyue(scenario)),...external]
    .map(m=>({...m,simulated:true,currency:'CNY',unit:m.kind==='video'?'段':'次'}))
}

export function initialModels() {
  const items=directory('base')
  const agents=Object.fromEntries(duties.map(d=>{
    const model_id=items.find(m=>m.kind===d.kind).model_id
    return [d.id,{...d,model_id,params:{...defaults[d.kind]}}]
  }))
  return {revision:1,scenario:'base',scenario_label:labels.base,items,agents,changes:[]}
}

// Configuration and per-job estimates share the same validation and pricing.
export function inspectModel(models,agent,model_id,params,shot) {
  const item=lookup(models,model_id)
  const issues=[]
  const issue=(code,text)=>issues.push({code,message:(shot?'第 '+shot.segment_no+' 段':agent.label)+' · '+text,
    ...(shot?{segment_no:shot.segment_no}:{agent:agent.id})})
  if(!item) issue('MODEL_UNAVAILABLE','型号已下架或不可用，请手动选用当前目录中的型号。')
  else if(item.kind!==agent.kind) issue('MODEL_CAPABILITY','模型类型不符，请改选能执行这项工作的型号。')
  else {
    const cap=item.capabilities
    if(!priced(item.amount_minor)) issue('UNPRICED','报价待核实，请更换已标价型号或等待目录更新。')
    if(!only(params,Object.keys(defaults[agent.kind]))) issue('MODEL_PARAMS','参数不受支持，请按目录重新设置。')
    else if(item.kind==='text') {
      if(!Number.isFinite(params.temperature)||params.temperature<cap.min_temperature||params.temperature>cap.max_temperature)
        issue('MODEL_PARAMS','创意温度需在 '+cap.min_temperature+' 到 '+cap.max_temperature+' 之间。')
    } else if(item.kind==='vision') {
      if(!cap.inputs.includes(agent.input)) issue('MODEL_CAPABILITY','该型号仅支持图片，请选择可审视频的型号。')
      if(!['standard','fine'].includes(params.detail)) issue('MODEL_PARAMS','请选标准或精细分析。')
    } else {
      if(!cap.ratios.includes(params.ratio)) issue('MODEL_RATIO','画幅不匹配，请改为 '+cap.ratios.join(' 或 ')+' 或更换型号。')
      if(!cap.resolutions.includes(params.resolution)) issue('MODEL_RESOLUTION','分辨率不匹配，请改为 '+cap.resolutions.join(' 或 ')+' 或更换型号。')
    }
    if(shot && item.kind==='video') {
      if(!Number.isSafeInteger(shot.duration_ms)||shot.duration_ms<cap.min_ms||shot.duration_ms>cap.max_ms)
        issue('MODEL_DURATION','请将本段调整为 '+cap.min_ms/1000+'–'+cap.max_ms/1000+' 秒，或改选支持当前时长的型号。')
      if(!cap.audio.includes(shot.audio)) issue('MODEL_AUDIO','声音要求不兼容，请调整声音或改选支持对白的型号。')
      if(!Array.isArray(shot.asset_ids)||shot.asset_ids.length>cap.max_refs)
        issue('MODEL_REFS','参考图清单无效或超限，请保留至多 '+cap.max_refs+' 张或改选支持更多图片的型号。')
    }
  }
  let amount_minor=null
  if(!issues.length) {
    const extra=params.resolution==='1080p'?item.capabilities.hd_minor:
      params.detail==='fine'?item.capabilities.fine_minor:0
    if(!Number.isSafeInteger(extra)||extra<0||!priced(item.amount_minor+extra))
      issue('UNPRICED','所选参数缺少有效报价，请改用已标价配置。')
    else amount_minor=item.amount_minor+extra
  }
  return {issues,amount_minor}
}

export function changeModels(models,input) {
  if(input?.action==='refresh') {
    const scenario=input.scenario??models.scenario
    requireC1(only(input,['action','scenario'])&&typeof scenario==='string'&&Object.hasOwn(labels,scenario),
      'MODEL_SOURCE','请选择本地模拟目录。')
    const items=directory(scenario)
    const changes=[]
    for(const old of models.items) {
      const current=items.find(m=>m.model_id===old.model_id)
      if(!current) changes.push(old.name+' 已下架。原配置保留，新任务请手动更换。')
      else if(old.amount_minor!==current.amount_minor)
        changes.push(old.name+' 每段从 '+old.amount_minor+' 分调至 '+current.amount_minor+' 分。新任务请重新核价。')
    }
    for(const item of items) if(!lookup(models,item.model_id)) changes.push(item.name+' 已上架。')
    Object.assign(models,{items,changes,scenario,scenario_label:labels[scenario],revision:models.revision+1})
    return {message:'已刷新模拟目录 · 第 '+models.revision+' 版',revision:models.revision}
  }
  requireC1(input?.action==='configure'&&only(input,['action','role','model_id','params']),
    'MODEL_ACTION','请检查模型设置。')
  const agent=duties.find(d=>d.id===input.role)
  requireC1(agent,'MODEL_ROLE','请选择有效的 AI 角色。')
  requireC1(input.params===undefined||record(input.params),'MODEL_PARAMS','请按目录填写参数。')
  const params={...models.agents[agent.id].params,...input.params}
  const {issues}=inspectModel(models,agent,input.model_id,params)
  if(issues.length) requireC1(false,issues[0].code,issues[0].message)
  models.agents[agent.id]={...agent,model_id:input.model_id,params}
  models.revision++
  return {message:agent.label+' 的新配置已保存，仅用于后续任务。',revision:models.revision}
}

// Detached snapshots only. Never mutate a historical proposal during refresh.
export function quoteModels(models,segments,overrides=[]) {
  requireC1(Array.isArray(segments)&&segments.length>0&&segments.length<=100&&
    segments.every((s,i)=>s?.segment_no===i+1),'SEGMENT_SET_INVALID','请按分镜顺序提供连续的分段。')
  requireC1(Array.isArray(overrides)&&overrides.length<=segments.length&&
    overrides.every(o=>only(o,['model_id','params'])&&
      (o.model_id===undefined||typeof o.model_id==='string'&&/^[\w-]{1,80}$/.test(o.model_id))&&
      (o.params===undefined||only(o.params,['ratio','resolution'])&&
        Object.values(o.params).every(v=>typeof v==='string'&&v.length<=16))),
    'MODEL_PARAMS','分段模型或参数格式不正确，请重新选择。')
  const agents={},charges=[],issues=[],shots=[]
  function snapshot(config,shot,override={}) {
    const model_id=override.model_id??config.model_id
    const params={...config.params,...override.params}
    const model=lookup(models,model_id)
    const checked=inspectModel(models,config,model_id,params,shot)
    const active=config.active&&(config.kind!=='video'||!!shot)
    if(active) {
      issues.push(...checked.issues)
      if(!checked.issues.length) charges.push({role:config.role,agent:config.id,model_id,
        amount_minor:checked.amount_minor,...(shot&&{segment_no:shot.segment_no})})
    }
    return {...model,model_id,name:model?.name??model_id,params,
      available:!!model,base_minor:model?.amount_minor??null,amount_minor:checked.amount_minor}
  }
  for(const d of duties) agents[d.id]={...d,...snapshot(models.agents[d.id])}
  for(const [index,shot] of segments.entries()) {
    shots.push({segment_no:shot.segment_no,...snapshot(models.agents.video,shot,overrides[index])})
  }
  const amount_minor=issues.length?null:charges.reduce((sum,x)=>sum+x.amount_minor,0)
  return structuredClone({revision:models.revision,scenario:models.scenario,simulated:true,
    currency:'CNY',amount_minor,issues,charges:issues.length?[]:charges,agents,segments:shots})
}
