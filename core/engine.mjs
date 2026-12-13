import { ACCOUNT, version, catalog, checkCommand, checkEdit, command, requireC1 as guard, unit_minor } from '../contracts/c1.mjs'
import { simulate } from '../fixtures/mock.mjs'
import { ensureStudio, editStudio, checkResources, checkBindings, diagnose } from './studio.mjs'

export function upgradeState(state) {
  ensureStudio(state)
}

const pad = (n, size=2) => String(n).padStart(size,'0')
const now = () => new Date().toISOString()
const identity = (batch, scope, work) => ({
  account_id:ACCOUNT, batch_id:batch?.batch_id??null, plan_version:batch?.plan_version??null,
  scope_id:scope?.scope_id ?? null, sku_id:scope?.sku_id ?? null,
  ...(work && {work_id:work.work_id, revision:work.revision})
})
export function emit(state, batch, scope, work, {event_type,from_role,to_role,payload}) {
  const event_seq = ++state.event_seq
  const event = {
    ...identity(batch,scope,work), contract_version:version, event_seq, event_id:'E-'+event_seq,
    occurred_at:now(), event_type, from_role, to_role,
    payload:{currency:'CNY',amount_minor:0,duration_ms:0,...payload,simulated:true,charged_minor:0}
  }
  if(event_type==='EditReady') checkEdit(event)
  state.events.push(event)
  return event
}

function propose(state,c,story=null) {
  const number=1001+state.batches.length
  const batch={
    batch_id:'B-'+number, plan_version:1, version:1, created_at:now(), brief:c.brief ?? '',
    amount_minor:c.items.reduce((sum,i)=>sum+i.target*(story?.plan.quote.amount_minor??unit_minor),0),
    approved:false, currency:'CNY', simulated:true,
    scopes:c.items.map(({sku_id,target},i)=>({
      scope_id:'S-'+number+'-'+pad(i+1), sku_id, target, version:1,
      ...(story && {story:structuredClone(story)}),
      paused:false, frozen:false, works:[], decisions:[], changes:[], exported:false
    }))
  }
  state.batches.push(batch)
  if(story) {
    story.batch_id=batch.batch_id
    const s=batch.scopes[0]
    const log=(event_type,from_role,to_role,message,details)=>emit(state,batch,s,null,{event_type,from_role,to_role,
      payload:{command_id:c.command_id,story_id:story.id,message,...details}})
    log('ScriptReviewed','writer','director','剧本已通过评审，交导演规划分镜',{rounds:story.plan.review.rounds.length})
    log('ReferencesChecked','director','media','分镜与参考图已核对，等待方案确认',{evidence_ids:story.plan.evidence_ids})
  }
  emit(state,batch,null,null,{event_type:'PlanProposed',from_role:'control',to_role:'human',
    payload:{command_id:c.command_id,message:'已汇总选款和模拟报价，等待确认',quote_minor:batch.amount_minor}})
  return batch
}

function approvePlan(state,batch,c) {
  guard(!batch.approved,'PLAN_APPROVED','该方案已确认')
  for(const s of batch.scopes) if(s.story) checkResources(state.studio,s.story)
  guard(c.amount_minor===batch.amount_minor,'PRICE_CHANGED','报价不匹配，请重新核对')
  batch.approved=true
  batch.version++
  batch.approval={command_id:c.command_id,approved_at:now(),amount_minor:c.amount_minor}
  for(const s of batch.scopes) {
    s.version++
    s.works=Array.from({length:s.target},(_,i)=>({
      work_id:'W-'+s.scope_id.slice(2)+'-'+pad(i+1,3), slot_no:i+1, revision:1,
      sample:i===0, status:i===0?'run':'queue', released:i===0, cut_asset_id:null
    }))
    emit(state,batch,s,s.works[0],{event_type:'PlanApproved',from_role:'human',to_role:'control',
      payload:{command_id:c.command_id,message:'方案已确认，首条样片开始制作',target:s.target}})
  }
}

function render(state,batch,s,w,humanReview) {
  const prior=s.decisions.find(d=>d.work_id===w.work_id && d.revision===w.revision-1)
  const job=simulate(identity(batch,s,w),prior?.feedback,s.story)
  guard(job.steps.reduce((n,e)=>n+e.payload.amount_minor,0)===(s.story?.plan.quote.amount_minor??unit_minor),'UNPRICED','模拟金额与报价不一致')
  for (const step of job.steps) {
    emit(state,batch,s,w,step)
  }
  w.cut_asset_id=job.cut_asset_id
  w.status=humanReview?'wait':'done'
  emit(state,batch,s,w,{event_type:humanReview?'ReviewRequested':'MockCheckPassed',
    from_role:'quality',to_role:humanReview?'human':'data',payload:{
      message:humanReview?'模拟样片已就绪，等你确认':'模拟批量检查完成，计入交付',
      cut_asset_id:w.cut_asset_id,round:w.revision
    }})
}

function release(s,log) {
  if(s.paused || s.frozen || s.works[0].status!=='done') return 0
  const remaining=s.works.filter(w=>!w.released && w.status==='queue')
  if(remaining.length) {
    remaining.forEach(w=>{w.released=true})
    log('BatchReleased','control','video','余下 '+remaining.length+' 条已放行，等待领取',null,{
      decision_id:s.decisions.find(d=>d.work_id===s.works[0].work_id && d.decision==='approve').decision_id,
      work_ids:remaining.map(w=>w.work_id)
    })
  }
  return remaining.length
}

function review(s,c,log,result) {
  const w=s.works.find(w=>w.work_id===c.work_id)
  guard(w && w.revision===c.revision && w.cut_asset_id===c.cut_asset_id && c.round===w.revision,
    'STALE_CUT','样片或轮次已变更，请重开审片室')
  if(c.operation==='Withdraw') {
    const prior=s.decisions.find(d=>d.work_id===w.work_id && d.revision===w.revision && d.decision==='approve')
    guard(w.status==='done' && prior,'NO_APPROVAL','未找到该版已通过的决定')
    s.frozen=true
    const change={change_id:'CH-'+c.command_id,decision_id:prior.decision_id,work_id:w.work_id,
      created_at:now(),status:'pending',affected:s.works.filter(x=>x.status!=='done').map(x=>x.work_id)}
    s.changes.push(change)
    result.change_id=change.change_id
    log('ChangeRequested','human','control','已登记撤回变更，保留原决定并冻结本款',w,change)
    return
  }
  guard(w.status==='wait','NOT_PENDING','此版本已处理或尚未送审')
  const passed=c.decision==='approve'
  if(!passed) guard(c.at_ms < (w.local_cut?.duration_ms??s.story?.plan.segments.at(-1).end_ms??21000),'FEEDBACK','退回位置超出样片时长')
  const decision={
    command_id:c.command_id,decision_id:'D-'+c.command_id,work_id:w.work_id,revision:w.revision,
    cut_asset_id:w.cut_asset_id,round:c.round,decision:c.decision,decided_at:now(),
    ...(!passed && {feedback:c.feedback,at_ms:c.at_ms})
  }
  if(!passed && s.story) {
    const segments=w.local_cut?.timeline
    const mapped=segments?.find(t=>decision.at_ms>=t.start_ms&&decision.at_ms<t.end_ms)
    if(segments) guard(mapped,'FEEDBACK','问题时间点不在已剪片段内')
    decision.analysis=diagnose(s.story,decision,mapped?.segment_no)
    if(mapped) decision.analysis.source_asset_id=mapped.asset_id
  }
  s.decisions.push(decision)
  result.decision_id=decision.decision_id
  log('ReviewDecided','human','control',passed?'人工通过，计入本款目标':'人工退回，原版留档',w,decision)
  if(passed) {
    w.status='done'
    result.released=release(s,log)
  } else {
    log('ReworkRequested','control','director','导演收到返工要求，保留原话与时间位置',w,{
      ...decision, next_revision:w.revision+1, extra_estimate_minor:w.local_cut?reworkCost(s.story.plan,decision.analysis.segment_no,s.local.mode,s.local.runs.at(-1)?.approved_quote):s.story?.plan.quote.amount_minor??unit_minor,
      hypothesis:decision.analysis?.hypothesis??'由导演复核对应分镜、参考图与生成结果', evidence:w.cut_asset_id
    })
    delete w.local_cut
    w.revision++
    w.cut_asset_id=null
    w.status='run'
    result.released=0
  }
}
export function reworkCost(plan,no,mode,quote=plan.quote) {
  return mode==='import'?0:quote.charges.filter(x=>x.segment_no===no||x.agent==='editing').reduce((sum,c)=>sum+c.amount_minor,0)
}
function manifest(state,batch,s) {
  const product=s.story?.plan.product??catalog.find(p=>p.sku_id===s.sku_id)
  const events=state.events.filter(e=>e.scope_id===s.scope_id)
  const cuts=new Map(events.filter(e=>e.event_type==='EditReady').map(e=>[e.work_id+'-'+e.revision,e.payload.segments]))
  return {
    ...identity(batch,s), contract_version:version, product:product.name, variant:product.variant,
    simulated:true, published:false, currency:'CNY', charged_minor:0,
    estimate_minor:events.reduce((sum,e)=>sum+e.payload.amount_minor,0),
    ...(s.story && {story_id:s.story.id,models_revision:s.story.plan.quote.revision,
      template_versions:s.story.plan.template_versions,evidence_ids:s.story.plan.evidence_ids,
      references:s.story.plan.segments.map(({segment_no,model_id,asset_ids})=>({segment_no,model_id,asset_ids}))}),
    note:'离线模拟交付清单。编号均指向模拟记录，无视频文件，未发布，未扣费。',
    items:s.works.map(w=>({
      work_id:w.work_id,slot_no:w.slot_no,revision:w.revision,cut_asset_id:w.cut_asset_id,
      segments:cuts.get(w.work_id+'-'+w.revision), simulated:true,
      decision_id:s.decisions.find(d=>d.work_id===w.work_id && d.revision===w.revision)?.decision_id ?? null
    }))
  }
}

// The caller owns an isolated SQLite transaction and discards the snapshot on failure.
export function apply(state,c) {
  checkCommand(c)
  const op=c.operation
  const result={status:'accepted',command_id:c.command_id,simulated:true,charged_minor:0}
  if(op==='Studio') {
    const {result:info,story}=editStudio(state,c)
    if(story) {
      const {batch_id}=propose(state,{command_id:c.command_id,brief:'分镜方案 '+story.id,
        items:[{sku_id:story.plan.product.sku_id,target:c.input.target}]},story)
      result.batch_id=batch_id
    } else {
      emit(state,null,null,null,{event_type:'StudioChanged',from_role:'human',to_role:'control',
        payload:{command_id:c.command_id,message:info.message??'本机资料已更新',area:c.area,draft_id:info.draft_id}})
    }
    return {...info,...result,event_seq:state.event_seq,studio_version:state.studio.version}
  }
  const batch=op==='PlanProposed'?propose(state,c):state.batches.find(b=>b.batch_id===c.batch_id)
  guard(batch && (op==='PlanProposed'||batch.plan_version===c.plan_version),'STALE_PLAN','方案不存在或版本已变更')
  result.batch_id=batch.batch_id
  if(op!=='PlanProposed') {
    const s=op==='PlanApproved'?null:batch.scopes.find(x=>x.scope_id===c.scope_id && x.sku_id===c.sku_id)
    guard(s!==undefined,'SCOPE_MISMATCH','款式和范围不匹配')
    const current_version=(s??batch).version
    if(current_version!==c.expected_version) {
      throw Object.assign(new Error('进度已变化，请核对最新版本'),{code:'STALE_VERSION',current_version})
    }
    if(!s) approvePlan(state,batch,c)
    else {
      result.scope_id=s.scope_id
      guard(batch.approved,'PLAN_REQUIRED','请先确认方案和模拟报价')
      guard(!s.frozen,'FROZEN','该款已冻结，变更单待核对')
      const log=(event_type,from_role,to_role,message,work=null,extra={})=>
        emit(state,batch,s,work,{event_type,from_role,to_role,payload:{...extra,command_id:c.command_id,message}})
      if(['Generate','Claim','Finish'].includes(op)) {
        guard(!s.paused,'PAUSED','本款已暂停，请先恢复')
        if(s.story) checkBindings(state.studio,s.story)
        guard(!(s.local || s.story?.kit),'LOCAL_REQUIRED','本批使用本机文件，请按分段送剪。批量流程不在本轮开放')
      }
      guard(!['LocalSample','ImportRaw','Limit','Reconcile','ResumeLocal','Requote','ApproveRemainder','CancelPending'].includes(op),'LOCAL_REQUIRED','请从本机服务操作')
      switch(op) {
        case 'Generate': {
          const w=s.works.find(w=>w.status==='run' && (w.sample||w.revision>1))
          guard(w,'NOT_RUNNING','当前没有待生成的样片')
          render(state,batch,s,w,true)
          result.work_id=w.work_id
          break
        }
        case 'ReviewDecided':
        case 'Withdraw':
          review(s,c,log,result)
          break
        case 'Claim': {
          const queue=s.works.filter(w=>w.status==='queue' && w.released)
          guard(queue.length>=c.count,'NOT_RELEASED','可领取的数量不足，请核对放行状态')
          const jobs=queue.slice(0,c.count)
          jobs.forEach(w=>{w.status='run'})
          result.claimed=jobs.map(w=>w.work_id)
          log('Claimed','control','video','执行器已领取 '+jobs.length+' 条',null,{work_ids:result.claimed})
          break
        }
        case 'Finish': {
          const jobs=s.works.filter(w=>w.status==='run' && !w.sample && w.revision===1)
          guard(jobs.length,'EMPTY','请先领取批量任务')
          for(const w of jobs) render(state,batch,s,w,false)
          result.completed=jobs.map(w=>w.work_id)
          log('BatchFinished','quality','control',jobs.length+' 条模拟作品已完成',null,{work_ids:result.completed})
          break
        }
        case 'Pause':
        case 'Resume':
          guard(s.paused===(op==='Resume'),'ALREADY_SET','当前状态已更新')
          s.paused=op==='Pause'
          log(s.paused?'Paused':'Resumed','human','control',s.paused?'暂停本款制作':'恢复本款制作')
          if(!s.paused) result.released=release(s,log)
          break
        case 'Export':
          guard(!s.local,'LOCAL_REQUIRED','请从审片室下载本机 MP4')
          guard(s.works.length===s.target && s.works.every(w=>w.status==='done'),'INCOMPLETE','本款尚未全部完成')
          result.manifest=manifest(state,batch,s)
          s.exported=true
          log('PackageReady','data','human','模拟交付清单已备好，未发布',null,{count:s.target})
          break
      }
      s.version++
    }
  }
  return {...result,event_seq:state.event_seq}
}

// Build the demo through the same commands as a new batch, with two extra spot checks.
export function initialState() {
  const state={contract_version:version,account_id:ACCOUNT,event_seq:0,batches:[],events:[]}
  upgradeState(state)
  apply(state,command('PlanProposed',null,null,{
    items:catalog.map(({sku_id},i)=>({sku_id,target:i?15:10})),brief:'今日演练 · 三款共 40 条'
  }))
  const b=state.batches[0]
  apply(state,command('PlanApproved',b,null,{amount_minor:b.amount_minor}))
  for (const s of b.scopes.slice(1)) {
    apply(state,command('Generate',b,s))
    apply(state,command('ReviewDecided',b,s,{decision:'approve'}))
    apply(state,command('Claim',b,s,{count:11}))
    apply(state,command('Finish',b,s))
    apply(state,command('Claim',b,s,{count:3}))
    render(state,b,s,s.works[12],true)
    s.version++
  }
  apply(state,command('Generate',b,b.scopes[0]))
  return state
}
