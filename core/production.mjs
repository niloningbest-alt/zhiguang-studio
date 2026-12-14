import {unlink} from 'node:fs/promises'
import {pinKit,verifyKit,fromKit,checkKit} from './local-video.mjs'
import {history,checkFile} from './returned-media.mjs'
import {join} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {requireC1 as guard} from '../contracts/c1.mjs'
import {sameBinding,mediaName,fields} from '../contracts/g3.mjs'
import {apply,emit} from './engine.mjs'
import {context,installImages,verifyOriginals,sameTerms} from './originals.mjs'
import * as q from './queue/index.mjs'
import {generateOffline,registerRaw,editReady} from '../adapters/media/index.mjs'
const cut=async input=>(await import('../editing/index.mjs')).cut(input)

const now=()=>new Date().toISOString()
const current=s=>s.local?.runs.find(r=>r.revision===s.works[0].revision)
const running=r=>['queued','rendering','cutting','checking'].includes(r?.status)
const jobs=(l,r)=>l.jobs.filter(j=>j.work_id===r.work_id&&j.revision===r.revision&&j.status!=='failed')
function update(state,s){
  const l=state.budget
  s.local.totals=q.summary({...l,jobs:l.jobs.filter(j=>j.scope_id===s.scope_id)})
  state.balance={...q.summary(l),limit_minor:l.limit_minor}
}
function report(state,b,s,type,from,to,message,fields={}){
  const event=emit(state,b,s,s.works[0],{event_type:type,from_role:from,to_role:to,
    payload:{story_id:s.story.id,local:true,message,...fields}})
  event.story_id=s.story.id
  return event
}
export function selected(state,c){
  const b=state.batches.find(b=>b.batch_id===c.batch_id)
  const s=b?.scopes.find(s=>s.scope_id===c.scope_id && s.sku_id===c.sku_id)
  guard(b?.approved && s?.story && s.works[0]?.sample && !s.frozen,'PLAN_REQUIRED','请先确认创作台方案，核对款式与审批范围')
  const w=s.works[0],ctx=context(b,s)
  sameBinding(c,ctx)
  guard(s.version===c.expected_version,'STALE_VERSION','进度已变，请刷新')
  guard(w.status==='run'&&w.released&&(!s.paused||c.operation==='CancelPending'),'PAUSED','仅允许正在制作且未暂停的首条样片')
  return {b,s,w,ctx,plan:s.story.plan}
}
function affected(s){
  const w=s.works[0]
  return w.revision>1?s.decisions.findLast(d=>d.revision===w.revision-1&&d.work_id===w.work_id)?.analysis?.segment_no:null
}
function checkInputs(dir,s,ctx,assets){
  if(ctx.revision===1)return
  const n=affected(s)
  guard(n,'EVIDENCE_MISMATCH','缺少退回镜头的核对记录')
  checkFile(dir,s,ctx,assets.find(a=>a.segment_no===n),n)
}
function checkSource(kitDir,s,ctx){
  if(!kitDir||!s.story.kit||ctx.revision===1)return
  const n=affected(s)
  checkKit(kitDir,s.story.kit,n,history(s,ctx,n))
}
function approval(c,proposal,quote,entries){
  const amount=entries.reduce((n,x)=>n+x.amount_minor,0)
  guard(proposal&&proposal.id===c.proposal_id&&proposal.amount_minor===c.amount_minor&&amount===proposal.amount_minor&&
    sameTerms(quote,proposal.quote)&&isDeepStrictEqual(proposal.entries,entries),'PRICE_CHANGED','报价已变化，请重新核价')
  return {...proposal,approved_by:c.command_id,approved_at:now()}
}
// A return advances the work revision before there are any jobs. A price proposal is not a run.
function reworkQuote(state,b,s,c,dir,ctx){
  const prior=s.local.runs.find(x=>x.revision===ctx.revision-1)
  const segment_no=affected(s)
  guard(s.local.mode==='kit'&&prior?.status==='returned'&&prior.cut&&segment_no&&
    !state.budget.jobs.some(j=>j.work_id===ctx.work_id&&j.revision===ctx.revision),
    'JOB_STATE','只能对已退回、尚未派发的本机演练返工核价')
  sameBinding(prior,{...ctx,revision:ctx.revision-1})
  const quote=verifyOriginals(dir,state,b,s,null)
  const entries=quote.charges.filter(x=>x.segment_no===segment_no||x.agent==='editing')
    .sort((a,b)=>(b.segment_no??0)-(a.segment_no??0))
  guard(entries.length===2&&entries.some(x=>x.agent==='video')&&entries.some(x=>x.agent==='editing'),
    'UNPRICED','缺少本段或剪辑报价')
  const amount_minor=entries.reduce((n,x)=>n+x.amount_minor,0)
  if(c.operation==='Requote')return {...ctx,segment_no,id:c.command_id,quote,entries,amount_minor}
  const p=s.local.rework_proposal
  guard(p?.segment_no===segment_no,'PRICE_CHANGED','请重新核对本次返工报价')
  sameBinding(p,ctx)
  return approval(c,p,quote,entries)
}
// Price changes affect only unfinished operations. Never edit the original quote or settled rows.
function remainder(state,b,s,c,r,dir,log){
  const l=state.budget
  guard(r&&['error','cancelled'].includes(r.status)||r?.status==='queued'&&s.paused,'JOB_STATE','请先暂停或等待正在执行的任务完成')
  const rows=l.jobs.filter(j=>j.work_id===r.work_id&&j.revision===r.revision&&!j.retried_by&&!j.pending_raw&&j.status!=='settled')
  guard(rows.length&&rows.every(j=>['queued','failed'].includes(j.status)),'JOB_STATE','仍有任务待核对，不可调整预留')
  const release=()=>{
    for(const j of rows)if(j.status==='queued'){
      q.fail(l,j.request_id)
      j.cancelled_by=c.command_id
    }
  }
  if(c.operation==='CancelPending'){
    guard(rows.some(j=>j.status==='queued'),'JOB_STATE','没有可撤销的未派发项')
    release()
    r.status='cancelled'
    delete r.proposal
    delete r.error
    log('已撤销未派发项，保留成功片段与历史费用',{kept:r.raw.map(a=>a.asset_id)})
    return
  }
  const quote=verifyOriginals(dir,state,b,s,null)
  const entries=rows.map(j=>{
    const row=s.local.mode==='import'&&j.agent==='editing'
      ?{agent:'editing',role:'editing',amount_minor:0,model_id:'local-ffmpeg'}
      :quote.charges.find(x=>x.agent===j.agent&&(x.segment_no??0)===j.segment_no)
    guard(row&&!r.raw.some(a=>a.segment_no===j.segment_no),'JOB_STATE','剩余任务不匹配，请核对分镜')
    return {...row,prior:j.request_id}
  })
  const amount_minor=entries.reduce((n,x)=>n+x.amount_minor,0)
  if(c.operation==='Requote'){
    r.proposal={id:c.command_id,quote,entries,amount_minor}
    log('请核对剩余任务报价，确认后才会领取',{remaining_minor:amount_minor})
    return
  }
  const p=approval(c,r.proposal,quote,entries)
  // Releasing and reserving share the SQLite transaction. A budget refusal rolls back both.
  release()
  for(const [i,old] of rows.entries()){
    const row=entries[i],n=old.segment_no,shot=s.story.plan.segments[n-1]
    const j=q.enqueue(l,{...r,...row,segment_no:n,simulated:true,asset_ids:shot?.asset_ids??[],
      request_id:r.work_id+'-V'+r.revision+'-reprice-'+l.jobs.length})
    j.approval_id=c.command_id
    if(shot)j.config=structuredClone(quote.segments[n-1])
    j.replaces=old.request_id
    old.retried_by=j.request_id
  }
  ;(r.approvals??=[]).push(p)
  r.approved_quote=p.quote
  delete r.proposal
  delete r.retry_minor
  delete r.error
  r.status='queued'
  log('已批准剩余任务新报价，已结算项保持不变',{reserved_minor:amount_minor,proposal_id:p.id})
}
function checking(r){
  guard(r?.status==='unknown','JOB_STATE','当前没有待核对的任务')
  r.status='checking'
  delete r.error
}
function localOrder(state,c,dir,trusted,kitDir){
  const {b,s,w,ctx,plan}=selected(state,c)
  const l=state.budget??=q.createLedger(10000)
  const mode=s.story.kit?'kit':'import'
  const local=s.local??={mode,runs:[],imports:[]}
  const r=current(s)
  const log=(msg,extra)=>report(state,b,s,'LocalOrder','human','control',msg,{...extra,command_id:c.command_id})
  if(c.operation==='Limit'){
    q.adjustLimit(l,c.limit_minor,c.command_id)
    log('本机模拟总额度已确认',{limit_minor:l.limit_minor})
  }else if(c.operation==='ResumeLocal'){
    const j=jobs(l,ctx).find(j=>j.status==='unknown')
    guard(r?.error?.can_resume_local&&j?.local_processing?.kind==='reframe'&&j.task_id===c.task_id&&
      j.request_id===c.request_id&&j.revision>1&&mode==='kit','JOB_STATE','请先按原任务核对本机处理记录')
    checkOriginal(state,b,s,r,j)
    // This is the already submitted job. Check reference approvals without creating a new quote or request.
    verifyOriginals(dir,state,b,s,null)
    checking(r)
    log('已确认仅恢复本机重新构图，先核对原结果',{request_id:j.request_id,task_id:j.task_id})
  }else if(c.operation==='Reconcile'){
    checking(r)
    log('正在核对原任务，不重复派发',{})
  }else if(!r&&c.operation==='Requote'){
    const p=reworkQuote(state,b,s,c,dir,ctx)
    local.rework_proposal=p
    log('请核对返工视频和剪辑报价，尚未预留',{remaining_minor:p.amount_minor,segment_no:p.segment_no})
  }else if(c.operation==='CancelPending'||(r&&['Requote','ApproveRemainder'].includes(c.operation))){
    guard(!jobs(l,ctx).some(j=>j.status==='unknown'),'UNKNOWN','请先核对原任务')
    if(c.operation==='ApproveRemainder'&&r.proposal?.entries.some(x=>x.agent==='video'))checkSource(kitDir,s,ctx)
    remainder(state,b,s,c,r,dir,log)
  }else{
    guard(!running(r),'ALREADY_CLAIMED','已领取本次制作，请查看进度')
    guard(!jobs(l,ctx).some(j=>j.status==='unknown'),'UNKNOWN','回执待核对，已停止重发')
    const redo=affected(s), prior=local.runs.find(x=>x.revision===w.revision-1)
    const approvalRecord=c.operation==='ApproveRemainder'?reworkQuote(state,b,s,c,dir,ctx):null
    guard(!local.rework_proposal||approvalRecord,'PRICE_CHANGED','请先确认本次返工报价')
    const approved=approvalRecord?.quote??r?.approved_quote??prior?.approved_quote
    // reworkQuote has already verified the current originals, price and proposal in this transaction.
    if(!approvalRecord)verifyOriginals(dir,state,b,s,approved)
    guard(w.revision===1||prior?.cut&&redo,'STALE_VERSION','旧任务没有可复用原片，请在创作台新建分镜')
    if(c.operation==='ImportRaw'){
      guard(mode==='import'&&trusted?.raw,'ASSET_NOT_LOCAL','请在本机选择已授权的 MP4 原片')
      const a=trusted.raw
      sameBinding(a,ctx,c.segment_no)
      guard((!redo||redo===a.segment_no)&&a.segment_no===c.segment_no&&a.kind==='raw'&&
        isDeepStrictEqual(plan.segments[c.segment_no-1]?.asset_ids,a.asset_ids),'SCOPE_MISMATCH','只能替换本修订涉及的片段')
      checkFile(dir,s,ctx,a,c.segment_no)
      local.imports=local.imports.filter(x=>x.revision!==a.revision||x.segment_no!==a.segment_no)
      local.imports.push(a)
      if(r) r.raw=r.raw.filter(x=>x.segment_no!==a.segment_no).concat(a)
      log('第 '+a.segment_no+' 段本机原片已校验并绑定',{asset_id:a.asset_id,segment_no:a.segment_no})
    }else if(r){
      guard(r.status==='error'&&c.amount_minor===(r.retry_minor??0),'JOB_STATE','请核对原任务与增量报价')
      if(r.raw.some(a=>a.segment_no===redo))checkInputs(dir,s,ctx,r.raw)
      else checkSource(kitDir,s,ctx)
      for(const j of l.jobs.filter(j=>j.work_id===ctx.work_id&&j.revision===ctx.revision&&j.status==='failed'&&!j.retried_by)){
        const id=j.request_id+'-r'+l.jobs.length
        const retry=q.retry(l,j.request_id,id,c.command_id)
        if(j.config)retry.config=j.config
        j.retried_by=id
      }
      r.status='queued'
      delete r.proposal
      delete r.retry_minor
      delete r.error
      log('人工继续本次任务，复用已完成片段',{kept:r.raw.map(a=>a.asset_id)})
    }else{
      const charges=mode==='import'?[{agent:'editing',role:'editing',model_id:'local-ffmpeg',amount_minor:0}]:
        approvalRecord?.entries??(approved??plan.quote).charges.filter(x=>!redo||x.segment_no===redo||x.agent==='editing')
      const total=charges.reduce((n,x)=>n+x.amount_minor,0)
      guard(c.amount_minor===total,'PRICE_CHANGED','本次增量报价有变，请核对后再制作')
      checkSource(kitDir,s,ctx)
      const raw=local.imports.filter(a=>a.revision===ctx.revision)
      if(prior)for(const a of prior.raw.filter(a=>a.segment_no!==redo)){
        sameBinding(a,prior,a.segment_no)
        raw.push({...a,...ctx,reused_from_revision:a.revision,reuse_approval:c.command_id})
      }
      if(mode==='import')for(const shot of plan.segments){
        guard(raw.some(a=>a.segment_no===shot.segment_no),'SEGMENT_SET_INVALID','请先导入第 '+shot.segment_no+' 段合格原片')
      }
      if(mode==='import')checkInputs(dir,s,ctx,raw)
      for(const row of charges){
        const n=row.segment_no??0,shot=plan.segments[n-1]
        const job=q.enqueue(l,{...ctx,...row,simulated:true,segment_no:n,asset_ids:shot?.asset_ids??[],
          request_id:ctx.work_id+'-V'+ctx.revision+'-'+row.agent+'-'+n})
        job.approval_id=c.command_id
        if(shot) job.config=structuredClone((approved??plan.quote).segments[n-1])
      }
      local.runs.push({...ctx,raw,...(approved&&{approved_quote:approved}),...(approvalRecord&&{approvals:[approvalRecord]}),
        approval_id:c.command_id,amount_minor:total,status:'queued',started_at:now()})
      delete local.rework_proposal
      log('本次费用已预留，等待领取',{reserved_minor:total,kept:raw.map(a=>a.asset_id),affected:redo,proposal_id:approvalRecord?.id})
    }
  }
  s.version++
  update(state,s)
  return {status:'accepted',command_id:c.command_id,batch_id:b.batch_id,scope_id:s.scope_id,event_seq:state.event_seq}
}
export function applyLocal(dir,state,c,trusted,kitDir){
  if(c.operation==='Studio'&&['kit','original'].includes(c.area))return installImages(state,c,trusted?.images)
  if(['LocalSample','ImportRaw','Limit','Reconcile','ResumeLocal','Requote','CancelPending','ApproveRemainder'].includes(c.operation))return localOrder(state,c,dir,trusted,kitDir)
  const result=apply(state,c)
  const b=state.batches.find(x=>x.batch_id===c.batch_id),s=b?.scopes.find(x=>x.scope_id===c.scope_id)
  if(s?.local){
    if(['Pause','Resume'].includes(c.operation)) q.pause(state.budget,s.scope_id,s.paused)
    if(c.operation==='Resume'&&current(s)?.status==='unknown')checking(current(s))
    if(c.operation==='ReviewDecided')s.local.runs.at(-1).status=c.decision==='approve'?'approved':'returned'
  }
  return result
}
function take(l,j){
  q.claim(l,j.request_id)
  q.submitted(l,j.request_id,'OFFLINE-'+j.request_id)
}
function complete(state,b,s,j,message,extra={}){
  const l=state.budget
  q.settle(l,j.request_id,{receipt_id:'RECEIPT-'+j.request_id,amount_minor:j.amount_minor})
  report(state,b,s,'CallUpdated',j.role,j.role==='video'?'media':'control',message,{
    request_id:j.request_id,task_id:j.task_id,receipt_id:j.receipt_id,segment_no:j.segment_no,amount_minor:j.amount_minor,
    duration_ms:Date.parse(j.finished_at)-Date.parse(j.started_at),
    charges:[{agent:j.agent,model_id:j.model_id,amount_minor:j.amount_minor}],...extra})
}
function pendingMessage(j,reason){
  const name=j.segment_no?'第 '+j.segment_no+' 段':'本机剪辑'
  const tip={
    RETURNED_MEDIA:'已拒收本作品退回过的旧片。请取回原任务对应的有效结果后再核对。',
    MEDIA_CHANGED:'结果与登记摘要不符。请取回原任务对应的有效文件后再核对。',
    READY:'原结果尚未登记，已核对本机原件和处理记录。可确认按原编号恢复重新构图，不会另收费。',
    LOCAL_SOURCE:'本机演练原件缺失或已变化。请恢复同版启动包的演练原件，再按原编号核对。',
    LOCAL_TASK:'无法证明是同一笔本机处理。请保留原任务，恢复配对的演练素材和记录后再核对。',
    LOCAL_FAILED:'本机重新构图未完成。请检查原件、磁盘和 FFmpeg 后再按原编号核对。',
    MISMATCH:'返回的任务、文件或版本不符。请取回原任务对应的有效结果后再核对。',
    UNAVAILABLE:'尚未查到有效结果，缺少可验证的本机处理记录。请按原编号查任务或账单，结果可用后再核对。'
  }
  return {code:'RECONCILE',segment_no:j.segment_no,request_id:j.request_id,task_id:j.task_id,
    amount_minor:j.amount_minor,can_resume_local:reason==='READY',
    message:name+'已保留预留，不会自动重发。'+(tip[reason]??'请先按原编号核对任务。')}
}
function checkOriginal(state,b,s,r,j){
  const ctx=context(b,s),plan=s.story.plan
  sameBinding(r,ctx)
  sameBinding(j,ctx)
  guard(b.approved&&!s.frozen&&s.works[0].status==='run'&&j.simulated&&
    j.task_id&&j.request_id&&j.task_id==='OFFLINE-'+j.request_id,'EVIDENCE_MISMATCH','原任务或审批不符')
  if(j.agent==='editing'){
    const edit=state.events.find(e=>e.event_id===r.edit_id&&e.event_type==='EditReady')
    sameBinding(edit,ctx)
    return {job:j,ctx,edit,plan,assets:r.raw,checking:true}
  }
  const shot=plan.segments[j.segment_no-1]
  const config=(r.approved_quote??plan.quote).segments[j.segment_no-1]
  guard(j.agent==='video'&&shot?.segment_no===j.segment_no&&j.model_id===shot.model_id&&
    j.amount_minor===config.amount_minor&&isDeepStrictEqual(config,j.config)&&isDeepStrictEqual(shot.asset_ids,j.asset_ids)&&
    !r.raw.some(a=>a.segment_no===j.segment_no),'EVIDENCE_MISMATCH','已登记或分段配置不符')
  const {take}=history(s,ctx,j.segment_no)
  return {job:j,ctx,shot,kit:s.story.kit,checking:true,take}
}
function next(state,b,s,dir,kitDir){
  const r=current(s),l=state.budget,plan=s.story.plan
  if(!running(r)||s.paused||s.frozen) return null
  const unresolved=jobs(l,r).find(j=>j.status==='unknown')
  if(unresolved){
    guard(r.status==='checking','UNKNOWN','需要用户确认核对原任务')
    if(unresolved.agent==='editing')checkInputs(dir,s,r,r.raw)
    return checkOriginal(state,b,s,r,unresolved)
  }
  guard(r.status!=='checking','JOB_STATE','找不到待核对任务')
  verifyOriginals(dir,state,b,s,r.approved_quote)
  const pending=jobs(l,r).filter(j=>j.status==='queued')
  // Consume rule-based preparation charges once. Video and editing settle only with a registered result.
  for(const j of pending.filter(x=>!x.segment_no&&x.agent!=='editing')){
    take(l,j)
    complete(state,b,s,j,'本机规则模拟 · '+plan.quote.agents[j.agent].label)
  }
  const job=pending.findLast(j=>j.segment_no>0)
  if(job){
    const n=job.segment_no,shot=plan.segments[n-1]
    guard(!r.raw.some(a=>a.segment_no===n),'ALREADY_DONE','已有合格片段，不再派发')
    const task={job,shot,ctx:context(b,s),kit:s.story.kit,take:history(s,r,n).take}
    checkSource(kitDir,s,r)
    take(l,job)
    if(kitDir)pinKit(task,kitDir)
    r.status='rendering'
    report(state,b,s,'SegmentReady','media','video','已领取第 '+n+' 段 · '+job.model_id,{
      request_id:job.request_id,task_id:job.task_id,segment_no:n,reference_asset_ids:shot.asset_ids,model_id:shot.model_id,params:job.config.params})
    update(state,s)
    return task
  }
  const editor=pending.find(j=>j.agent==='editing')
  guard(editor,'JOB_STATE','未找到可领取的剪辑任务')
  checkInputs(dir,s,r,r.raw)
  const edit=editReady({ctx:r,plan,assets:r.raw,event_seq:state.event_seq+1})
  Object.assign(edit.payload,{amount_minor:0,duration_ms:0,local:true,simulated:s.local.mode==='kit',currency:'CNY',charged_minor:0})
  state.events.push(edit)
  state.event_seq=edit.event_seq
  r.edit_id=edit.event_id
  r.status='cutting'
  take(l,editor)
  report(state,b,s,'CutClaimed','editing','quality','剪辑已领取，正在解码并核对音画',{request_id:editor.request_id})
  update(state,s)
  return {job:editor,ctx:context(b,s),edit,plan,assets:r.raw}
}
function accept(dir,state,b,s,t,result){
  const r=current(s),j=jobs(state.budget,r).find(j=>j.request_id===t.job.request_id)
  sameBinding(r,t.ctx)
  sameBinding(context(b,s),t.ctx)
  if(t.checking&&t.edit&&j?.status==='unknown'){
    checkOriginal(state,b,s,r,j)
    q.reconcile(state.budget,j.request_id,{source:'platform',task_id:j.task_id})
  }
  guard(j?.status==='submitted','JOB_STATE','回执不属于当前任务')
  if(t.shot){
    sameBinding(result,t.ctx,j.segment_no)
    guard(result.segment_no===j.segment_no&&!r.raw.some(a=>a.segment_no===j.segment_no)&&
      isDeepStrictEqual(result.asset_ids,j.asset_ids),'SCOPE_MISMATCH','请核对回执段号和引用')
    checkFile(dir,s,t.ctx,result,j.segment_no)
    guard((!j.local_sha256||result.sha256===j.local_sha256)&&
      (j.local_processing?.kind!=='reframe'||result.sha256!==j.local_processing.source_sha256),
      'MEDIA_CHANGED','不可用未处理的原件替代返工结果')
    r.raw.push(result)
    // A rework stays reserved until the cut is also new. Its verified raw must
    // never be sent again, including after a pause, editor failure or restart.
    if(j.revision>1){
      j.pending_raw={asset_id:result.asset_id,sha256:result.sha256}
      report(state,b,s,'RawVerified','video','editing','返工原片已核验，待成片核对后结算',{
        request_id:j.request_id,asset_id:result.asset_id,segment_no:j.segment_no,amount_minor:0})
    }else complete(state,b,s,j,'第 '+j.segment_no+' 段已入库 · 本机合成测试',{asset_id:result.asset_id})
    r.status='queued'
  }else{
    const {asset,payload}=result
    sameBinding(asset,t.ctx)
    guard(payload.cut_asset_id===asset.asset_id&&payload.duration_ms===asset.duration_ms,'ASSET_INVALID','成片登记不一致')
    checkFile(dir,s,t.ctx,asset)
    checkInputs(dir,s,t.ctx,r.raw)
    for(const v of jobs(state.budget,r).filter(x=>x.pending_raw)){
      const a=r.raw.find(x=>x.segment_no===v.segment_no)
      guard(v.agent==='video'&&v.status==='submitted'&&a?.asset_id===v.pending_raw.asset_id&&
        a.sha256===v.pending_raw.sha256,'EVIDENCE_MISMATCH','返工原片与待结算任务不符')
      delete v.pending_raw
      complete(state,b,s,v,'第 '+v.segment_no+' 段已入库 · 本机合成测试',{asset_id:a.asset_id})
    }
    complete(state,b,s,j,'本机粗剪完成',{asset_id:asset.asset_id})
    r.cut=asset
    r.status='review'
    r.finished_at=now()
    const w=s.works[0]
    w.local_cut={...payload,source:s.local.mode}
    w.cut_asset_id=asset.asset_id
    w.status='wait'
    const ev=report(state,b,s,'CutReady','editing','quality','竖屏 MP4 已校验，时长 '+asset.duration_ms/1000+' 秒',
      {...payload,edit_id:r.edit_id})
    ev.payload.simulated=false
    report(state,b,s,'ReviewRequested','quality','human','请人工核对人物、款式、动作、声音与切点',{cut_asset_id:asset.asset_id})
    s.version++
  }
  update(state,s)
}
export function worker(store,{dir,kitDir,render,editor=cut,lookup}){
  const workers=new Map()
  let closing=false
  const transaction=(id,fn)=>store.mutate(state=>{
    const b=state.batches.find(x=>x.scopes.some(s=>s.scope_id===id)),s=b.scopes.find(x=>x.scope_id===id)
    return fn(state,b,s)
  })
  function reject(id,error,t){
    transaction(id,(state,b,s)=>{
      const r=current(s),l=state.budget
      if(!running(r))return
      const j=jobs(l,r).find(x=>t?x.request_id===t.job.request_id:x.status==='unknown')
      if(j&&(j.status==='unknown'||['RECEIPT_UNKNOWN','ETIMEDOUT','TIMEOUT','MEDIA_PENDING','DOWNLOAD_FAILED','RETURNED_MEDIA','MEDIA_CHANGED'].includes(error.code))){
        q.reconcile(l,j.request_id,{source:'unavailable'})
        r.status='unknown'
        r.error=pendingMessage(j,t?.reason??(error.code==='EVIDENCE_MISMATCH'?'MISMATCH':error.code))
        report(state,b,s,'CallUnknown',j.role,'control',r.error.message,{...r.error,reserved_minor:j.amount_minor,amount_minor:0})
        update(state,s)
        s.version++
        return
      }
      // Only a known local failure can release a hold.
      if(j?.status==='submitted')q.fail(l,j.request_id,{source:'platform',confirmed_no_charge:true,evidence_id:'LOCAL-'+j.task_id})
      const safe=/^[A-Z][A-Z_]+$/.test(error.code)&&!/^E(NOENT|ACCES|PERM|XIST|IO|PIPE)/.test(error.code)&&!error.code.startsWith('ERR_')
      r.status='error'
      r.retry_minor=l.jobs.filter(x=>x.work_id===r.work_id&&x.revision===r.revision&&x.status==='failed'&&!x.retried_by)
        .reduce((n,x)=>n+x.amount_minor,0)
      r.error={code:safe?error.code:'LOCAL_IO',segment_no:error.segment_no??j?.segment_no??null,
        message:safe?error.message:'本机读写或剪辑失败，请核对原片和 FFmpeg 后再继续'}
      report(state,b,s,'LocalRejected',t?.edit?'editing':'media','control',r.error.message,{...r.error,kept:r.raw.map(a=>a.asset_id)})
      update(state,s)
      s.version++
    })
  }
  async function recover(id,t,confirmationId){
    const j=t.job
    let raw,local=false
    try{
      // A later valid result always wins, including on the explicit local-resume click.
      t.reason='UNAVAILABLE'
      const proof=lookup?await lookup(structuredClone(j)):null
      if(proof!=null){
        t.reason='MISMATCH'
        guard(proof.request_id===j.request_id&&j.task_id&&proof.task_id===j.task_id&&proof.file&&
          [...fields,'segment_no','model_id','agent','role','amount_minor','simulated'].every(k=>proof[k]===undefined||proof[k]===j[k])&&
          (proof.config===undefined||isDeepStrictEqual(j.config,proof.config))&&
          (proof.ctx===undefined||fields.every(k=>proof.ctx?.[k]===j[k]))&&
          (proof.asset_ids===undefined||isDeepStrictEqual(j.asset_ids,proof.asset_ids)),'EVIDENCE_MISMATCH','原任务回执不匹配')
        raw=await registerRaw({dir,file:proof.file,source:'offline',ctx:t.ctx,shot:t.shot})
        guard((proof.sha256===undefined||raw.sha256===proof.sha256)&&
          (proof.bytes===undefined||raw.bytes===proof.bytes),'ASSET_INVALID','原片校验不符')
      }else{
        if(!t.checking)return false
        const plan=verifyKit(t,kitDir)
        if(!plan)return false
        local=true
        if(plan.kind==='reframe'){
          if(!confirmationId){t.reason='READY';return false}
          t.reason='LOCAL_FAILED'
          raw=await generateOffline({...t,dir,render:({file})=>fromKit(t,kitDir,file)})
        }else{
          t.reason='LOCAL_SOURCE'
          raw=await registerRaw({dir,file:plan.source,source:'offline',ctx:t.ctx,shot:t.shot})
        }
      }
      t.reason='MISMATCH'
      transaction(id,(state,b,s)=>{
        const job=jobs(state.budget,current(s)).find(x=>x.request_id===j.request_id)
        checkOriginal(state,b,s,current(s),job)
        guard(job.task_id===j.task_id&&['unknown','submitted'].includes(job.status)&&
          isDeepStrictEqual(job.local_processing,j.local_processing)&&job.local_sha256===j.local_sha256,
          'JOB_STATE','回执状态或处理身份已变更')
        if(local)q.confirmLocalResult(state.budget,j.request_id,{task_id:j.task_id,sha256:raw.sha256,confirmation_id:confirmationId})
        else q.reconcile(state.budget,j.request_id,{source:'platform',task_id:j.task_id})
        accept(dir,state,b,s,t,raw)
      })
      return true
    }catch(e){
      if(['LOCAL_TASK','LOCAL_SOURCE','RETURNED_MEDIA','MEDIA_CHANGED'].includes(e.code))t.reason=e.code
      // Never delete the returned original or a file from another attempt.
      if(raw)await unlink(join(dir,mediaName(raw))).catch(()=>{})
      return false
    }
  }
  async function run(id,confirmationId){
    while(!closing){
      let t
      try{
        t=transaction(id,(state,b,s)=>next(state,b,s,dir,render?null:kitDir))
        if(!t)return
        if(t.checking&&t.shot){
          if(await recover(id,t,confirmationId))continue
          reject(id,{code:'RECEIPT_UNKNOWN'},t)
          return
        }
        const result=t.shot?await generateOffline({...t,dir,render:render??(({file})=>fromKit(t,kitDir,file))}):await editor({...t,dir})
        try{
          transaction(id,(state,b,s)=>accept(dir,state,b,s,t,result))
        }catch(e){
          // Only the adapter and built-in editor guarantee fresh IDs.
          const owned=t.shot?result:editor===cut?result.asset:null
          if(owned)await unlink(join(dir,mediaName(owned))).catch(()=>{})
          throw e
        }
      }catch(e){
        if(t?.shot&&!t.checking&&lookup&&['RECEIPT_UNKNOWN','ETIMEDOUT','TIMEOUT'].includes(e.code)&&await recover(id,t))continue
        reject(id,e,t);return
      }
    }
  }
  function wake(id,confirmationId){
    if(!id||closing||workers.has(id))return
    const task=Promise.resolve().then(()=>run(id,confirmationId)).finally(()=>workers.delete(id))
    workers.set(id,task)
    task.catch(()=>console.error('本机队列已停止，请检查数据库并重新核对任务。'))
  }
  // A restart is never a dispatch signal. Only an explicit user operation can wake this scope.
  store.mutate(state=>{
    for(const b of state.batches)for(const s of b.scopes){
      const r=current(s)
      if(!running(r))continue
      const l=state.budget
      s.paused=true
      q.pause(l,s.scope_id,true)
      for(const j of jobs(l,r).filter(j=>!j.pending_raw&&['sending','submitted','unknown'].includes(j.status))){
        q.reconcile(l,j.request_id,{source:'unavailable'})
        r.status='unknown'
        r.error=pendingMessage(j)
      }
      report(state,b,s,'Paused','control','human',r.error?.message??'重启后暂停，等待人工恢复')
      update(state,s)
      s.version++
    }
  })
  return {wake,close:async()=>{closing=true;await Promise.allSettled([...workers.values()])}}
}
