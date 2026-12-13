import {copyFile} from 'node:fs/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {join} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {requireC1 as guard} from '../contracts/c1.mjs'
import {sameBinding} from '../contracts/g3.mjs'
import {apply,emit} from './engine.mjs'
import {context,installImages,presets,verifyOriginals} from './originals.mjs'
import * as q from './queue/index.mjs'
import {generateOffline,editReady} from '../adapters/media/index.mjs'
const cut=async input=>(await import('../editing/index.mjs')).cut(input)

const now=()=>new Date().toISOString()
const current=s=>s.local?.runs.find(r=>r.revision===s.works[0].revision)
const running=r=>['queued','rendering','cutting'].includes(r?.status)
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
  guard(w.status==='run'&&w.released&&!s.paused,'PAUSED','仅允许正在制作且未暂停的首条样片')
  return {b,s,w,ctx,plan:s.story.plan}
}
function affected(s){
  const w=s.works[0]
  return w.revision>1?s.decisions.findLast(d=>d.revision===w.revision-1&&d.work_id===w.work_id)?.analysis?.segment_no:null
}
function localOrder(state,c,dir,trusted){
  const {b,s,w,ctx,plan}=selected(state,c)
  const l=state.budget??=q.createLedger(10000)
  const mode=s.story.kit?'kit':'import'
  const local=s.local??={mode,runs:[],imports:[]}
  const r=current(s)
  const log=(msg,extra)=>report(state,b,s,'LocalOrder','human','control',msg,{...extra,command_id:c.command_id})
  if(c.operation==='Limit'){
    q.adjustLimit(l,c.limit_minor,c.command_id)
    log('本机模拟总额度已确认',{limit_minor:l.limit_minor})
  }else{
    verifyOriginals(dir,state,b,s)
    guard(!running(r),'ALREADY_CLAIMED','已领取本次制作，请查看进度')
    guard(!jobs(l,ctx).some(j=>j.status==='unknown'),'UNKNOWN','回执待核对，已停止重发')
    const redo=affected(s), prior=local.runs.find(x=>x.revision===w.revision-1)
    guard(w.revision===1||prior?.cut&&redo,'STALE_VERSION','旧任务没有可复用原片，请在创作台新建分镜')
    if(c.operation==='ImportRaw'){
      guard(mode==='import'&&trusted?.raw,'ASSET_NOT_LOCAL','请在本机选择已授权的 MP4 原片')
      const a=trusted.raw
      sameBinding(a,ctx,c.segment_no)
      guard((!redo||redo===a.segment_no)&&a.segment_no===c.segment_no&&a.kind==='raw'&&
        isDeepStrictEqual(plan.segments[c.segment_no-1]?.asset_ids,a.asset_ids),'SCOPE_MISMATCH','只能替换本修订涉及的片段')
      local.imports=local.imports.filter(x=>x.revision!==a.revision||x.segment_no!==a.segment_no)
      local.imports.push(a)
      if(r) r.raw=r.raw.filter(x=>x.segment_no!==a.segment_no).concat(a)
      log('第 '+a.segment_no+' 段本机原片已校验并绑定',{asset_id:a.asset_id,segment_no:a.segment_no})
    }else if(r){
      guard(r.status==='error'&&c.amount_minor===(r.retry_minor??0),'JOB_STATE','请核对原任务与增量报价')
      for(const j of l.jobs.filter(j=>j.work_id===ctx.work_id&&j.revision===ctx.revision&&j.status==='failed'&&!j.retried_by)){
        const id=j.request_id+'-r'+l.jobs.length
        const retry=q.retry(l,j.request_id,id,c.command_id)
        if(j.config)retry.config=j.config
        j.retried_by=id
      }
      r.status='queued'
      delete r.retry_minor
      delete r.error
      log('人工继续本次任务，复用已完成片段',{kept:r.raw.map(a=>a.asset_id)})
    }else{
      const charges=mode==='import'?[{agent:'editing',role:'editing',model_id:'local-ffmpeg',amount_minor:0}]:
        plan.quote.charges.filter(x=>!redo||x.segment_no===redo||x.agent==='editing')
      const total=charges.reduce((n,x)=>n+x.amount_minor,0)
      guard(c.amount_minor===total,'PRICE_CHANGED','本次增量报价有变，请核对后再制作')
      const raw=local.imports.filter(a=>a.revision===ctx.revision)
      if(prior)for(const a of prior.raw.filter(a=>a.segment_no!==redo)){
        sameBinding(a,prior,a.segment_no)
        raw.push({...a,...ctx,reused_from_revision:a.revision,reuse_approval:c.command_id})
      }
      if(mode==='import')for(const shot of plan.segments){
        guard(raw.some(a=>a.segment_no===shot.segment_no),'SEGMENT_SET_INVALID','请先导入第 '+shot.segment_no+' 段合格原片')
      }
      for(const row of charges){
        const n=row.segment_no??0,shot=plan.segments[n-1]
        const job=q.enqueue(l,{...ctx,...row,simulated:true,segment_no:n,asset_ids:shot?.asset_ids??[],
          request_id:ctx.work_id+'-V'+ctx.revision+'-'+row.agent+'-'+n})
        job.approval_id=c.command_id
        if(shot) job.config=structuredClone(plan.quote.segments[n-1])
      }
      local.runs.push({...ctx,raw,approval_id:c.command_id,amount_minor:total,status:'queued',started_at:now()})
      log('本次费用已预留，等待领取',{reserved_minor:total,kept:raw.map(a=>a.asset_id),affected:redo})
    }
  }
  s.version++
  update(state,s)
  return {status:'accepted',command_id:c.command_id,batch_id:b.batch_id,scope_id:s.scope_id,event_seq:state.event_seq}
}
export function applyLocal(dir,state,c,trusted){
  if(c.operation==='Studio'&&['kit','original'].includes(c.area))return installImages(state,c,trusted?.images)
  if(['LocalSample','ImportRaw','Limit'].includes(c.operation))return localOrder(state,c,dir,trusted)
  const result=apply(state,c)
  const b=state.batches.find(x=>x.batch_id===c.batch_id),s=b?.scopes.find(x=>x.scope_id===c.scope_id)
  if(s?.local){
    if(['Pause','Resume'].includes(c.operation)) q.pause(state.budget,s.scope_id,s.paused)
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
function next(state,b,s,dir){
  const r=current(s),l=state.budget,plan=s.story.plan
  if(!running(r)||s.paused||s.frozen) return null
  verifyOriginals(dir,state,b,s)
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
    take(l,job)
    r.status='rendering'
    report(state,b,s,'SegmentReady','media','video','已领取第 '+n+' 段 · '+job.model_id,{
      request_id:job.request_id,task_id:job.task_id,segment_no:n,reference_asset_ids:shot.asset_ids,model_id:shot.model_id,params:job.config.params})
    update(state,s)
    return {job,shot,ctx:context(b,s),kit:s.story.kit}
  }
  const editor=pending.find(j=>j.agent==='editing')
  guard(editor,'JOB_STATE','未找到可领取的剪辑任务')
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
function accept(state,b,s,t,result){
  const r=current(s),j=jobs(state.budget,r).find(j=>j.request_id===t.job.request_id)
  sameBinding(r,t.ctx)
  guard(j?.status==='submitted','JOB_STATE','回执不属于当前任务')
  if(t.shot){
    sameBinding(result,t.ctx,j.segment_no)
    r.raw.push(result)
    complete(state,b,s,j,'第 '+j.segment_no+' 段已入库 · 本机合成测试',{asset_id:result.asset_id})
    r.status='queued'
  }else{
    const {asset,payload}=result
    sameBinding(asset,t.ctx)
    guard(payload.cut_asset_id===asset.asset_id&&payload.duration_ms===asset.duration_ms,'ASSET_INVALID','成片登记不一致')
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
async function fromKit(t,kitDir,file){
  const n=t.shot.segment_no,key=presets[t.kit].files[n-1]
  if(t.ctx.revision===1||key==='show'){
    const alternate=key==='show' && t.ctx.revision%2===0
    return copyFile(join(kitDir,(alternate?'show2':key)+'.mp4'),file)
  }
  // A second framing for the offline example only. Match the original at each end of the shot.
  const frames=t.shot.duration_ms/40
  const scale=t.ctx.revision%2===0?'0.075':'0.035'
  const crop='scale=w=trunc(360*(1+'+scale+'*sin(PI*n/'+frames+')))*2:h=-2:eval=frame,crop=720:1280,setsar=1'
  await promisify(execFile)(process.env.FFMPEG_PATH||'ffmpeg',['-nostdin','-v','error','-protocol_whitelist','file',
    '-f','mov','-enable_drefs','0','-use_absolute_path','0','-i',join(kitDir,key+'.mp4'),'-map','0:v:0','-map','0:a?',
    '-vf',crop,'-c:v','libx264','-preset','veryfast','-crf','17','-pix_fmt','yuv420p','-c:a','copy','-f','mp4',file],
    {windowsHide:true,timeout:120000})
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
      const j=t&&jobs(l,r).find(x=>x.request_id===t.job.request_id)
      if(j&&['RECEIPT_UNKNOWN','ETIMEDOUT','TIMEOUT','MEDIA_PENDING','DOWNLOAD_FAILED'].includes(error.code)){
        q.reconcile(l,j.request_id,{source:'unavailable'})
        r.status='unknown'
        r.error={code:'RECONCILE',segment_no:j.segment_no,message:'任务回执不明，已保留预留，等待核对原任务或账单。不会自动重发。'}
        report(state,b,s,'CallUnknown','video','control',r.error.message,{...r.error,request_id:j.request_id})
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
  async function run(id){
    while(!closing){
      let t
      try{
        t=transaction(id,(state,b,s)=>next(state,b,s,dir))
        if(!t)return
        const result=t.shot?await generateOffline({...t,dir,render:render??(({file})=>fromKit(t,kitDir,file))}):await editor({...t,dir})
        transaction(id,(state,b,s)=>accept(state,b,s,t,result))
      }catch(e){
        if(t?.shot && lookup && ['RECEIPT_UNKNOWN','ETIMEDOUT','TIMEOUT'].includes(e.code)){
          const proof=await Promise.resolve().then(()=>lookup(t.job)).catch(()=>null)
          if(proof?.task_id===t.job.task_id&&proof?.request_id===t.job.request_id&&proof?.file){
            try{
              const raw=await generateOffline({...t,dir,render:({file})=>copyFile(proof.file,file)})
              transaction(id,(state,b,s)=>{
                q.reconcile(state.budget,t.job.request_id,{source:'platform',task_id:proof.task_id})
                accept(state,b,s,t,raw)
              })
              continue
            }catch{}
          }
        }
        reject(id,e,t);return
      }
    }
  }
  function wake(id){
    if(!id||closing||workers.has(id))return
    const task=Promise.resolve().then(()=>run(id)).finally(()=>workers.delete(id))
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
      for(const j of jobs(l,r).filter(j=>['sending','submitted'].includes(j.status))){
        q.reconcile(l,j.request_id,{source:'unavailable'})
        r.status='unknown'
        r.error={code:'RECONCILE',message:'上次中断，未找到完成回执。保留预留，待核对，不重发。'}
      }
      report(state,b,s,'Paused','control','human',r.error?.message??'重启后暂停，等待人工恢复')
      update(state,s)
      s.version++
    }
  })
  return {wake,close:async()=>{closing=true;await Promise.allSettled([...workers.values()])}}
}
