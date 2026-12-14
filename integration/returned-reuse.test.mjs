import test from 'node:test'
import assert from 'node:assert/strict'
import {copyFile,readFile,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {setup,evidence} from './local-testkit.mjs'
import {scope,work,run,jobs,video,raw,pathOf,bytes,hash,reviews,stopped,review,back,manual,upload,pair,accepted,intact} from './returned-testkit.mjs'

async function record(name,h,start,reply,attempt){
  const end=await h.state(),r=run(end)
  const history=scope(start).local.runs.map(v=>({revision:v.revision,cut:v.cut.sha256,
    raw:v.raw.toSorted((a,b)=>a.segment_no-b.segment_no).map(a=>a.sha256)}))
  await evidence('returned-'+name,{history,revision:work(end).revision,attempt_sha256:hash(attempt),
    response:reply.code??reply.status,result:r?.status??'not_started',error:r?.error?.message,
    new_raw:r?.raw.map(a=>a.sha256)??[],new_cut:r?.cut?.sha256??null,
    reviews_before:reviews(start),reviews_after:reviews(end),new_reviews:reviews(end)-reviews(start),
    before:start.balance.simulated_minor,after:end.balance.simulated_minor,
    simulated_delta:end.balance.simulated_minor-start.balance.simulated_minor,
    reserved:end.balance.reserved_minor,paid:end.balance.paid_minor,
    video_requests:jobs(end).filter(j=>j.agent==='video').length,receipts:jobs(end).filter(j=>j.receipt_id).length})
  await intact(h,start,end)
  assert.equal(end.balance.paid_minor,0)
  assert.equal(reviews(end),reviews(start),'退回旧片不得再次送审')
  assert.equal(end.balance.simulated_minor,start.balance.simulated_minor)
  return end
}

test('历史文件 · 手动上传已退回的 11 秒成片，禁止当作二版原片',async t=>{
  const h=await setup(t)
  await manual(h)
  h.make('mine',11)
  accepted(await upload(h,await readFile(join(h.root,'mine.mp4'))))
  const one=await review(h,0),start=await back(h,one),old=await bytes(h,run(one).cut)
  assert.notEqual(hash(old),raw(run(one)).sha256)
  const files=await readdir(h.dir)
  const reply=await upload(h,old)
  if(reply.status==='accepted')await review(h,0)
  const end=await record('import',h,start,reply,old)
  assert.equal(reply.code,'RETURNED_MEDIA')
  assert.match(reply.message,/退回/)
  assert.deepEqual(await readdir(h.dir),files)
  assert.equal(scope(end).local.imports.some(a=>a.revision===2),false)
  assert.equal(end.balance.reserved_minor,0)
})

test('历史文件 · 正常生成直接返回首版成片，未经过中断或查询也须拦截',async t=>{
  let file,calls=0
  const h=await setup(t,{render:async out=>{calls++;await copyFile(file,out.file)}})
  h.make('product',11)
  file=join(h.root,'product.mp4')
  await h.approve(await h.kit('single'))
  const one=await review(h),start=await back(h,one),files=await readdir(h.dir)
  file=pathOf(h,run(one).cut)
  const reply=await h.order('LocalSample',{amount_minor:94})
  accepted(reply)
  await stopped(h)
  const end=await record('render',h,start,reply,await readFile(file))
  assert.equal(calls,2)
  assert.equal(video(end).status,'unknown')
  assert.equal(run(end).raw.length,0)
  assert.match(run(end).error.message,/退回/)
  assert.equal(end.balance.reserved_minor,94)
  assert.deepEqual(await readdir(h.dir),files)
})

test('历史文件 · 默认双段两次退回展示段，第三版不能绕回第一版',async t=>{
  const h=await setup(t)
  await pair(h)
  const one=await review(h)
  await back(h,one,12100)
  const two=await review(h,94)
  assert.equal(two.balance.simulated_minor,322)
  assert.equal(raw(run(two)).asset_id,raw(run(one)).asset_id)
  assert.notEqual(raw(run(two),2).sha256,raw(run(one),2).sha256)
  const start=await back(h,two,12100)
  const reply=await h.order('LocalSample',{amount_minor:94})
  if(reply.status==='accepted')await stopped(h)
  const end=await record('pair',h,start,reply,await bytes(h,raw(run(one),2)))
  assert.equal(reply.code,'KIT_EXHAUSTED')
  assert.match(reply.message,/新素材|新原片/)
  assert.deepEqual(jobs(end),[])
  assert.equal(end.balance.reserved_minor,0)
})
