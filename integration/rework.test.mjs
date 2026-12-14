import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {copyFile,readFile,writeFile,unlink} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {command} from '../contracts/c1.mjs'
import {mediaName} from '../contracts/g3.mjs'
import {setup,evidence} from './local-testkit.mjs'
import {verifyKit} from '../core/local-video.mjs'

const scope=x=>x.batches.at(-1).scopes[0]
const work=x=>scope(x).works[0]
const jobs=(x,v=2)=>x.budget.jobs.filter(j=>j.revision===v&&j.work_id===work(x).work_id)
const video=x=>jobs(x).find(j=>j.agent==='video')
const run=x=>scope(x).local.runs.at(-1)
const ff=(...args)=>execFileSync(process.env.FFMPEG_PATH||'ffmpeg',['-nostdin','-v','error',...args],{windowsHide:true})
const refresh=(h,scenario)=>h.studio('models',{action:'refresh',scenario})
const digest=async f=>createHash('sha256').update(await readFile(f)).digest('hex')
async function intention(h,op,extra){
  const x=await h.state()
  return command(op,x.batches.at(-1),scope(x),{work_id:work(x).work_id,revision:2,confirm:true,...extra})
}
async function returned(t,kit,at_ms){
  const h=await setup(t)
  if(kit==='pair'){
    await copyFile(join(h.root,'product.png'),join(h.root,'actor.png'))
    ff('-f','lavfi','-i','testsrc2=size=180x320:rate=25:duration=10','-f','lavfi','-i','sine=frequency=440:duration=9.1',
      '-c:a','aac','-c:v','libx264','-preset','ultrafast',join(h.root,'dialogue.mp4'))
    h.make('show',11)
    ff('-f','lavfi','-i','testsrc2=size=180x320:rate=25:duration=11','-vf','hflip','-c:v','libx264','-preset','ultrafast',join(h.root,'show2.mp4'))
  }else h.make('product',11)
  await h.approve(await h.kit(kit))
  assert.equal((await h.order('LocalSample')).status,'accepted')
  const first=await h.until(s=>s.works[0].status==='wait',{waitForMedia:true})
  assert.equal(first.balance.simulated_minor,kit==='pair'?228:138)
  assert.equal((await h.order('ReviewDecided',{decision:'return',round:1,cut_asset_id:work(first).cut_asset_id,at_ms,feedback:'调整这一段构图'})).status,'accepted')
  const start=await h.state()
  assert.equal(work(start).revision,2)
  assert.equal(scope(start).local.runs.length,1)
  assert.equal(run(start).status,'returned')
  return {h,start}
}
async function verifyReview(h,start,n,cost){
  const done=await h.until(s=>s.works[0].status==='wait',{waitForMedia:true})
  assert.equal(work(done).revision,2)
  assert.equal(scope(done).local.runs.length,2)
  assert.deepEqual(scope(done).local.runs[0],run(start))
  assert.deepEqual(jobs(done,1),jobs(start,1))
  assert.deepEqual(scope(done).story,scope(start).story)
  assert.equal(done.balance.simulated_minor,start.balance.simulated_minor+cost)
  assert.equal(done.balance.paid_minor,0)
  assert.equal(done.balance.reserved_minor,0)
  assert.deepEqual(jobs(done).toSorted((a,b)=>b.segment_no-a.segment_no).map(j=>[j.segment_no,j.status]),[[n,'settled'],[0,'settled']])
  assert.equal(new Set(jobs(done).map(j=>j.receipt_id)).size,2)
  assert.equal(done.events.filter(e=>e.event_type==='CallUpdated'&&e.work_id===work(done).work_id&&e.revision===2).length,2)
  for(const a of run(start).raw){
    const b=run(done).raw.find(x=>x.segment_no===a.segment_no)
    assert.equal(b.asset_id===a.asset_id,n!==a.segment_no)
    assert.equal(b.sha256===a.sha256,n!==a.segment_no)
    assert.equal(await digest(join(h.dir,mediaName(a))),a.sha256)
  }
  assert.equal(await digest(join(h.dir,mediaName(run(start).cut))),run(start).cut.sha256)
  assert.notEqual(run(done).cut.asset_id,run(start).cut.asset_id)
  assert.equal((await h.order('ReviewDecided',{decision:'approve',round:2,cut_asset_id:run(done).cut.asset_id})).status,'accepted')
  assert.equal(work(await h.state()).status,'done')
  return done
}
for(const [kit,at,n] of [['pair',2100,1],['pair',12100,2],['single',2100,1]]){
  test('二版核价 · '+kit+' 在 '+at+'ms 退回后才涨价，未建单也可审批，预算和重放受保护',async t=>{
    const {h,start}=await returned(t,kit,at)
    await refresh(h,'price')
    for(const amount_minor of [94,124])assert.equal((await h.order('LocalSample',{amount_minor})).code,'PRICE_CHANGED')
    const priced=await h.order('Requote')
    assert.equal(priced.status,'accepted','Requote '+(priced.code??'OK')+' · 未派发的返工应能先报价')
    const pending=await h.state(),p=scope(pending).local.rework_proposal
    assert.deepEqual(jobs(pending),[])
    assert.deepEqual(scope(pending).local.runs,scope(start).local.runs)
    assert.equal(pending.balance.reserved_minor,0)
    assert.equal(p.amount_minor,124)
    assert.deepEqual(p.entries.map(c=>[c.segment_no??0,c.amount_minor]),[[n,120],[0,4]])
    const approve=amount_minor=>h.order('ApproveRemainder',{proposal_id:p.id,amount_minor})
    assert.equal((await approve(94)).code,'PRICE_CHANGED')
    await refresh(h,'base')
    assert.equal((await approve(124)).code,'PRICE_CHANGED')
    await refresh(h,'price')
    assert.equal((await h.order('Limit',{limit_minor:start.balance.simulated_minor+123})).status,'accepted')
    assert.equal((await approve(124)).code,'BUDGET_EXCEEDED')
    const refused=await h.state()
    assert.deepEqual(jobs(refused),[])
    assert.equal(refused.balance.reserved_minor,0)
    assert.equal((await h.order('Limit',{limit_minor:10000})).status,'accepted')
    await h.restart()
    const c=await intention(h,'ApproveRemainder',{proposal_id:p.id,amount_minor:124})
    const [a,b]=await Promise.all([h.send(c),h.send(c)])
    assert.equal(a.status,'accepted',a.message)
    assert.deepEqual(a,b)
    const done=await verifyReview(h,start,n,124)
    assert.deepEqual(await h.send(c),a)
    assert.equal(run(done).approvals[0].approved_by,c.command_id)
    assert.equal(run(done).approved_quote.segments[n-1].amount_minor,120)
    const j=video(done)
    assert.equal(j.local_processing.kind,n===2?'copy':'reframe')
    if(n===2){
      // Before this repair a copy only had the result digest. It must stay usable.
      const old=structuredClone(j)
      delete old.local_processing
      const legacy=verifyKit({job:old,kit,shot:scope(done).story.plan.segments[n-1]},h.root)
      assert.equal(legacy.kind,'copy')
      assert.equal(legacy.source_sha256,run(done).raw.find(a=>a.segment_no===n).sha256)
    }
    await evidence('v2-quote-'+kit+'-'+n,{at_ms:at,segment_no:n,entries:p.entries,before:start.balance.simulated_minor,
      proposal_hold:pending.balance.reserved_minor,refused_jobs:jobs(refused).length,after:done.balance.simulated_minor,paid:done.balance.paid_minor})
  })
}
async function interrupted(t,kit){
  const {h,start}=await returned(t,kit,2100)
  assert.equal((await h.order('LocalSample',{amount_minor:94})).status,'accepted')
  const snap=await h.state()
  assert.equal(video(snap).status,'submitted')
  assert.equal(run(snap).raw.some(a=>a.segment_no===1),false)
  const base=await h.fork()
  const initial=await base.state()
  assert.equal(scope(initial).paused,true)
  assert.equal(video(initial).status,'unknown')
  assert.equal(initial.balance.reserved_minor,94)
  assert.equal(initial.balance.paid_minor,0)
  const name=kit==='single'?'product.mp4':'dialogue.mp4'
  const source=join(h.root,name)
  const restore=copy=>copyFile(source,join(copy.root,name))
  await restore(base)
  return {h,start,base,initial,source,restore,name}
}
const ids=j=>({request_id:j.request_id,task_id:j.task_id})
async function pending(h,op='Reconcile'){
  const out=await h.order(op)
  assert.equal(out.status,'accepted',out.message)
  const state=await h.until(s=>['unknown','review'].includes(s.local.runs.at(-1).status))
  assert.equal(run(state).status,'unknown')
  assert.equal(state.balance.reserved_minor,94)
  assert.equal(state.balance.paid_minor,0)
  assert.equal(jobs(state).length,2)
  return run(state).error
}
for(const kit of ['pair','single']){
  test('二版恢复 · '+kit+' 默认重构图提交后中断，两次查询不自动生成，明确授权后同单继续',async t=>{
    const {base,start,initial,source}=await interrupted(t,kit)
    await pending(base,'Resume')
    await pending(base)
    const err=await pending(base)
    assert.equal(err.can_resume_local,true,'核对两次后仍预留 94 分，必须提供可验证的本机恢复入口')
    const j=video(initial)
    assert.equal(j.local_processing.source_sha256,await digest(source))
    assert.equal(j.local_processing.kind,'reframe')
    assert.equal((await base.order('ResumeLocal',{...ids(j),task_id:'OTHER'})).status,'rejected')
    const c=await intention(base,'ResumeLocal',ids(j))
    const [a,b]=await Promise.all([base.send(c),base.send(c)])
    assert.equal(a.status,'accepted',a.message)
    assert.deepEqual(a,b)
    const done=await verifyReview(base,start,1,94)
    assert.deepEqual(ids(video(done)),ids(j))
    assert.deepEqual(await base.send(c),a)
    assert.equal((await base.order('ResumeLocal',ids(j))).status,'rejected')
    await base.restart()
    assert.deepEqual(jobs(await base.state()),jobs(done))
    await evidence('v2-resume-'+kit,{kind:j.local_processing.kind,hold:initial.balance.reserved_minor,
      before:ids(j),after:ids(video(done)),source_sha256:j.local_processing.source_sha256,
      output_sha256:run(done).raw.find(x=>x.segment_no===1).sha256,requests:jobs(done).length,
      settled:done.balance.simulated_minor,paid:done.balance.paid_minor,remaining:done.balance.reserved_minor})
  })
}

test('二版恢复 · 缺原件、原件变化、处理信息或身份不匹配均不执行，恢复原文件后方可授权',async t=>{
  const {base,name,restore,initial}=await interrupted(t,'single')
  const j=video(initial)
  const file=join(base.root,name)
  await unlink(file)
  const missing=await pending(base,'Resume')
  assert.match(missing.message,/原件|原素材/)
  assert.ok(!missing.can_resume_local)
  await writeFile(file,'not the recorded source')
  assert.ok(!(await pending(base)).can_resume_local)
  assert.equal((await base.order('ResumeLocal',ids(j))).status,'rejected')
  await restore(base)
  assert.equal((await pending(base)).can_resume_local,true)
  await writeFile(file,'replaced after check')
  const result=await base.order('ResumeLocal',ids(j))
  if(result.status==='accepted')await base.until(s=>s.local.runs.at(-1).status==='unknown')
  assert.equal((await base.state()).balance.reserved_minor,94)
  await restore(base)
  for(const change of [x=>x.scale='0.5',x=>x.task_id='OTHER',x=>x.kind='copy',x=>x.source_sha256='0'.repeat(64)]){
    const h=await base.fork({},state=>change(video(state).local_processing))
    await restore(h)
    const error=await pending(h)
    assert.ok(!error.can_resume_local)
    assert.equal((await h.order('ResumeLocal',ids(j))).status,'rejected')
    assert.equal(run(await h.state()).raw.length,0)
  }
})
test('二版恢复 · 无本机证明的旧任务继续预留，迟到的原结果按原号结算，上版文件不可顶替',async t=>{
  const {base,h,start,restore,initial}=await interrupted(t,'single')
  const j=video(initial)
  let file
  const copy=await base.fork({lookup:async()=>file&&{...ids(j),file}},state=>delete video(state).local_processing)
  await restore(copy)
  const error=await pending(copy,'Resume')
  assert.ok(!error.can_resume_local)
  assert.equal((await copy.order('ResumeLocal',ids(j))).status,'rejected')
  file=join(h.dir,mediaName(run(start).raw[0]))
  await pending(copy)
  file=join(h.dir,mediaName(run(start).cut))
  await pending(copy)
  const original=await h.until(s=>s.works[0].status==='wait',{waitForMedia:true})
  file=join(h.dir,mediaName(run(original).raw[0]))
  assert.equal((await copy.order('Reconcile')).status,'accepted')
  const done=await verifyReview(copy,start,1,94)
  assert.equal(run(done).raw[0].sha256,run(original).raw[0].sha256)
  assert.deepEqual(ids(video(done)),ids(j))
})
test('二版恢复 · 11 秒退回成片不能当原片，保留预留直至同号有效结果到达',async t=>{
  const {base,h,start,restore,initial}=await interrupted(t,'single')
  const j=video(initial),old=run(start).cut
  assert.equal(old.duration_ms,11000)
  assert.notEqual(old.sha256,run(start).raw[0].sha256)
  let proof
  const copy=await base.fork({lookup:async()=>proof})
  await restore(copy)
  assert.equal((await pending(copy,'Resume')).can_resume_local,true)
  // A single-shot cut also passes duration and codec checks, even under a new filename.
  const file=join(copy.root,'late.mp4')
  await copyFile(join(h.dir,mediaName(old)),file)
  proof={...ids(j),file,sha256:old.sha256,bytes:old.bytes}
  const c=await intention(copy,'ResumeLocal',ids(j))
  const ack=await copy.send(c)
  assert.equal(ack.status,'accepted')
  const blocked=await copy.until(s=>['unknown','review'].includes(s.local.runs.at(-1).status),{waitForMedia:true})
  const observed={status:run(blocked).status,raw:run(blocked).raw.length,hold:blocked.balance.reserved_minor,
    cost:blocked.balance.simulated_minor,paid:blocked.balance.paid_minor,
    receipts:jobs(blocked).filter(x=>x.receipt_id).length,
    reviews:blocked.events.filter(e=>e.work_id===j.work_id&&e.revision===2&&e.event_type==='ReviewRequested').length}
  assert.deepEqual(observed,{status:'unknown',raw:0,hold:94,cost:138,paid:0,receipts:0,reviews:0})
  assert.equal(video(blocked).status,'unknown')
  assert.equal(await digest(file),old.sha256)
  assert.deepEqual(await copy.send(c),ack)
  await copy.restart()
  await pending(copy)
  const original=await h.until(s=>s.works[0].status==='wait',{waitForMedia:true})
  const valid=run(original).raw[0]
  proof={...ids(j),file:join(h.dir,mediaName(valid)),sha256:valid.sha256,bytes:valid.bytes}
  assert.equal((await copy.order('Reconcile')).status,'accepted')
  const done=await verifyReview(copy,start,1,94)
  assert.equal(run(done).raw[0].sha256,valid.sha256)
  assert.notEqual(valid.sha256,old.sha256)
  assert.deepEqual(ids(video(done)),ids(j))
  await evidence('v2-returned-cut',{blocked:observed,old_cut_sha256:old.sha256,accepted_sha256:valid.sha256,
    before:ids(j),after:ids(video(done)),settled:done.balance.simulated_minor,remaining:done.balance.reserved_minor})
})
test('二版恢复 · 点本机恢复时先重查原结果，迟到结果优先，不启动其他生成器',async t=>{
  const {base,h,start,restore,initial}=await interrupted(t,'single')
  const j=video(initial)
  let file,reads=0,sends=0
  const copy=await base.fork({lookup:async()=>{reads++;return file&&{...ids(j),file}},
    render:()=>{sends++;throw Error('不允许新派发')}})
  await restore(copy)
  assert.equal((await pending(copy,'Resume')).can_resume_local,true)
  const original=await h.until(s=>s.works[0].status==='wait',{waitForMedia:true})
  file=join(h.dir,mediaName(run(original).raw[0]))
  assert.equal((await copy.order('ResumeLocal',ids(j))).status,'accepted')
  const done=await verifyReview(copy,start,1,94)
  assert.equal(reads,2)
  assert.equal(sends,0)
  assert.equal(run(done).raw[0].sha256,run(original).raw[0].sha256)
  assert.equal(video(done).checks.at(-1).source,'platform')
})
