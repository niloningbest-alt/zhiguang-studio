import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,copyFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {cut} from '../editing/index.mjs'
import {setup,evidence} from './local-testkit.mjs'
import {scope,work,run,raw,jobs,video,pathOf,bytes,hash,reviews,intent,accepted,review,back,
  stopped,manual,upload,clip,pair,intact} from './returned-testkit.mjs'

const trace=x=>({revision:work(x).revision,status:run(x)?.status,simulated:x.balance.simulated_minor,
  reserved:x.balance.reserved_minor,paid:x.balance.paid_minor,reviews:reviews(x),
  jobs:jobs(x).map(j=>({id:j.request_id,task:j.task_id,status:j.status,receipt:j.receipt_id})),
  raw:run(x)?.raw.map(a=>[a.segment_no,a.sha256]),cut:run(x)?.cut?.sha256})
const recheck=async h=>{
  const s=await h.state()
  accepted(await h.order(scope(s).paused?'Resume':'Reconcile'))
  return stopped(h)
}
function pending(x,cost=138,hold=94,count=1){
  assert.equal(run(x).status,'unknown')
  assert.equal(reviews(x),count)
  assert.equal(x.balance.simulated_minor,cost)
  assert.equal(x.balance.reserved_minor,hold)
  assert.equal(x.balance.paid_minor,0)
}
function finished(x,cost,count){
  assert.equal(run(x).status,'review',run(x).error?.message)
  assert.equal(reviews(x),count)
  assert.equal(x.balance.reserved_minor,0)
  assert.equal(x.balance.simulated_minor,cost)
  assert.equal(x.balance.paid_minor,0)
}

test('历史文件 · 旧上传记录及登记后换回旧片都不能剪，新原片重放幂等，其他作品可用相同文件',async t=>{
  const h=await setup(t)
  await manual(h)
  h.make('first',11)
  const first=await readFile(join(h.root,'first.mp4'))
  accepted(await upload(h,first))
  const one=await review(h,0),start=await back(h,one)
  const old=await bytes(h,run(one).cut)
  const rejected=intent(start,'ImportRaw',{segment_no:1})
  const reply=await h.send(rejected,'raw',first)
  assert.equal(reply.code,'RETURNED_MEDIA')
  await h.restart()
  assert.deepEqual(await h.send(rejected,'raw',first),reply)
  const fresh=await readFile(clip(h,'second','hflip'))
  const order=intent(await h.state(),'ImportRaw',{segment_no:1})
  const pair=await Promise.all([h.send(order,'raw',fresh),h.send(order,'raw',fresh)])
  accepted(pair[0])
  assert.deepEqual(pair[0],pair[1])
  const current=await h.state(),imports=scope(current).local.imports.filter(a=>a.revision===2)
  assert.equal(imports.length,1)
  const legacy=await h.fork({},x=>Object.assign(scope(x).local.imports.at(-1),{...raw(run(one)),revision:2}))
  const switched=await h.fork()
  await writeFile(pathOf(switched,imports[0]),old)
  for(const copy of [legacy,switched]){
    assert.equal((await copy.order('LocalSample',{amount_minor:0})).code,'RETURNED_MEDIA')
    const z=await copy.state()
    assert.equal(reviews(z),1)
    assert.deepEqual(jobs(z),[])
    await intact(copy,start,z)
  }
  await h.restart()
  assert.deepEqual(await h.send(order,'raw',fresh),pair[0])
  const two=await review(h,0)
  finished(two,0,2)
  assert.equal(raw(run(two)).sha256,hash(fresh))
  await intact(h,start,two)
  await manual(h)
  accepted(await upload(h,old))
  const other=await review(h,0)
  assert.notEqual(work(other).work_id,work(one).work_id)
  assert.equal(raw(run(other)).sha256,run(one).cut.sha256)
  finished(other,0,1)
  await evidence('paths-import',{rejection:reply.code,second:trace(two),other:trace(other)})
})

test('历史文件 · 明确失败后重试收到旧原片，重启保留原号，正确结果迟到仅结算一次',async t=>{
  let source,proof,sends=0
  const h=await setup(t,{render:async({file})=>{
    if(++sends===2)throw Error('本机演练失败')
    await copyFile(source,file)
  },lookup:async j=>proof&&({request_id:j.request_id,task_id:j.task_id,file:proof})})
  h.make('product',11)
  source=join(h.root,'product.mp4')
  await h.approve(await h.kit('single'))
  const one=await review(h),start=await back(h,one)
  accepted(await h.order('LocalSample',{amount_minor:94}))
  const fail=await stopped(h)
  assert.equal(run(fail).status,'error')
  assert.equal(run(fail).retry_minor,90)
  const retry=intent(fail,'LocalSample',{amount_minor:90})
  const ack=await h.send(retry)
  accepted(ack)
  const bad=await stopped(h)
  pending(bad)
  const j=jobs(bad).find(a=>a.status==='unknown')
  assert.equal(j.retry_of,video(fail).request_id)
  assert.equal(j.receipt_id,undefined)
  await h.restart()
  assert.deepEqual(await h.send(retry),ack)
  proof=pathOf(h,run(one).cut)
  pending(await recheck(h))
  proof=clip(h,'late','vflip')
  const c=intent(await h.state(),'Reconcile')
  const [a,b]=await Promise.all([h.send(c),h.send(c)])
  accepted(a)
  assert.deepEqual(a,b)
  const good=await stopped(h)
  finished(good,232,2)
  assert.equal(sends,3)
  assert.equal(raw(run(good)).sha256,hash(await readFile(proof)))
  assert.equal(jobs(good).find(a=>a.request_id===j.request_id).task_id,j.task_id)
  assert.equal(jobs(good).filter(a=>a.receipt_id).length,2)
  await h.restart()
  assert.deepEqual(await h.send(c),a)
  assert.deepEqual(jobs(await h.state()),jobs(good))
  await intact(h,start,good)
  await evidence('paths-retry',{sends,blocked:trace(bad),done:trace(good)})
})

test('历史文件 · 连退展示后拒收隔版原片与成片，新展示可过且开头保持原编号',async t=>{
  const h=await setup(t)
  await pair(h)
  const one=await review(h)
  await back(h,one,12100)
  const two=await review(h,94),start=await back(h,two,12100)
  const old=raw(run(one),2)
  let proof,calls=0
  const copy=await h.fork({render:async({file})=>{calls++;await copyFile(pathOf(h,old),file)},
    lookup:async j=>({request_id:j.request_id,task_id:j.task_id,file:proof})})
  accepted(await copy.order('LocalSample',{amount_minor:94}))
  const bad=await stopped(copy)
  pending(bad,322,94,2)
  assert.equal(raw(run(bad),2),undefined)
  proof=pathOf(h,old)
  pending(await recheck(copy),322,94,2)
  assert.match(run(await copy.state()).error.message,/退回/)
  await copyFile(pathOf(h,old),join(h.root,'show3.mp4'))
  assert.equal((await h.order('LocalSample',{amount_minor:94})).code,'KIT_EXHAUSTED')
  assert.deepEqual(jobs(await h.state()),[])
  const fresh=clip(h,'alternate','vflip')
  await copyFile(fresh,join(h.root,'show3.mp4'))
  proof=fresh
  const next=await recheck(copy)
  const done=await review(h,94)
  for(const x of [done,next]){
    finished(x,416,3)
    assert.equal(raw(run(x)).asset_id,raw(run(one)).asset_id)
    assert.equal(raw(run(x)).sha256,raw(run(one)).sha256)
    assert.equal(raw(run(x),2).sha256,hash(await readFile(fresh)))
    assert.equal(video(x).segment_no,2)
    assert.equal(jobs(x).filter(j=>j.agent==='video').length,1)
    for(const v of [one,two])assert.notEqual(run(x).cut.sha256,run(v).cut.sha256)
  }
  assert.equal(calls,1)
  assert.equal(video(bad).request_id,video(next).request_id)
  await intact(h,start,done)
  await intact(copy,start,next)
  await evidence('paths-pair',{blocked:trace(bad),local:trace(done),late:trace(next)})
})

test('历史文件 · 送审前读实物，换成旧成片即使登记摘要不同也不能入账，原号重剪不再派视频',async t=>{
  let previous,replace=true,edits=0
  const h=await setup(t,{editor:async args=>{
    const result=await cut(args)
    if(args.ctx.revision===2){
      edits++
      if(replace)await copyFile(previous,pathOf(h,result.asset))
    }
    return result
  }})
  h.make('product',11)
  await h.approve(await h.kit('single'))
  const one=await review(h),start=await back(h,one)
  previous=pathOf(h,run(one).cut)
  accepted(await h.order('LocalSample',{amount_minor:94}))
  const bad=await stopped(h)
  pending(bad)
  assert.ok(raw(run(bad)))
  assert.equal(run(bad).cut,undefined)
  assert.match(run(bad).error.message,/退回/)
  assert.ok(jobs(bad).every(j=>!j.receipt_id))
  assert.equal(bad.events.some(e=>e.work_id===work(bad).work_id&&e.revision===2&&
    ['CutReady','ReviewRequested','CallUpdated'].includes(e.event_type)),false)
  await h.restart()
  pending(await recheck(h))
  replace=false
  const done=await recheck(h)
  finished(done,232,2)
  assert.equal(edits,3)
  assert.equal(run(done).edit_id,run(bad).edit_id)
  assert.equal(raw(run(done)).asset_id,raw(run(bad)).asset_id)
  assert.deepEqual(jobs(done).map(j=>j.request_id),jobs(bad).map(j=>j.request_id))
  assert.ok(jobs(done).every(j=>j.status==='settled'))
  await intact(h,start,done)
  await evidence('paths-cut',{blocked:trace(bad),done:trace(done)})
})
