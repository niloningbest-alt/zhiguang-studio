import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import {cp,readdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {mkdtemp,rm,readFile,writeFile,mkdir,copyFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {createStudio} from '../core/server.mjs'
import {command} from '../contracts/c1.mjs'
import {editReady,registerRaw} from '../adapters/media/index.mjs'
import {mediaName} from '../contracts/g3.mjs'
import {cut} from '../editing/index.mjs'
import {sample} from '../contracts/g3-sample.mjs'
import {sameTerms} from '../core/originals.mjs'

async function evidence(name,data){
  if(process.env.ZG_EVIDENCE!=='1')return
  const folder=new URL('../test-results/g3/',import.meta.url)
  await mkdir(folder,{recursive:true})
  await writeFile(new URL(name+'.json',folder),JSON.stringify(data,null,2)+'\n')
}
// Decodable test signals for transport and error injection only. The browser exercise uses the animated originals.
async function setup(t,options={},snapshot){
  const root=await mkdtemp(join(tmpdir(),'zg-local-')),dir=join(root,'media')
  if(snapshot){
    const db=new DatabaseSync(join(snapshot,'test.sqlite'),{readOnly:true})
    try{ db.prepare('VACUUM INTO ?').run(join(root,'test.sqlite')) }finally{db.close()}
    await cp(join(snapshot,'media'),dir,{recursive:true,filter:path=>!/[\\/]\.[^\\/]+$/.test(path)})
  }
  let app,cookie
  const start=async()=>{
    app=await createStudio({dbPath:join(root,'test.sqlite'),port:0,mediaOptions:{kitDir:root,...options}})
    const res=await fetch(app.url)
    cookie=res.headers.get('set-cookie').split(';')[0]
    await res.arrayBuffer()
  }
  t.after(async()=>{await app?.close();await rm(root,{recursive:true,force:true,maxRetries:3})})
  const get=(path,headers={})=>fetch(app.url+'/api/'+path,{headers:{cookie,...headers}})
  const state=async()=>await (await get('state')).json()
  async function send(c,path='command',body){
    const headers={cookie,origin:app.url,'Content-Type':'application/json'}
    if(path!=='command'){
      headers['x-zg-command']=encodeURIComponent(JSON.stringify(c))
      headers['Content-Type']=path==='raw'?'video/mp4':'image/png'
    }else body=JSON.stringify(c)
    return await (await fetch(app.url+'/api/'+path,{method:'POST',headers,body})).json()
  }
  const studio=async(area,input,path,body)=>send(command('Studio',null,null,{expected_version:(await state()).studio.version,area,input}),path,body)
  const order=async(op,extra={},path,body)=>{
    const b=(await state()).batches.at(-1),s=b.scopes[0],w=s.works[0]
    return send(command(op,b,s,{work_id:w.work_id,revision:w.revision,confirm:true,amount_minor:s.story.plan.quote.amount_minor,...extra}),path,body)
  }
  const ff=(...args)=>execFileSync(process.env.FFMPEG_PATH||'ffmpeg',['-nostdin','-v','error','-f','lavfi',...args],{windowsHide:true})
  ff('-i','testsrc2=size=180x320','-frames:v','1',join(root,'product.png'))
  const make=(key,sec)=>ff('-i','testsrc2=size=180x320:rate=25','-t',String(sec),'-c:v','libx264','-preset','ultrafast',join(root,key+'.mp4'))
  const approve=async draft=>{
    assert.equal(draft.status,'accepted',draft.message)
    const r=await studio('submit',{draft_id:draft.draft_id,target:1})
    assert.equal(r.status,'accepted',r.message)
    const b=(await state()).batches.at(-1)
    assert.equal((await send(command('PlanApproved',b,null,{amount_minor:b.amount_minor}))).status,'accepted')
  }
  const kit=(preset='silent')=>studio('kit',{preset,confirm:true,sku_id:'VEST-GRAY'},'kit')
  const until=async fn=>{
    for(let i=0;i<500;i++){
      const snap=await state(),s=snap.batches.at(-1).scopes[0]
      if(fn(s))return snap
      if(s.local?.runs.at(-1)?.error)throw Error(JSON.stringify(s.local.runs.at(-1).error))
      await wait(60)
    }
    throw Error('等待本机任务超时')
  }
  await start()
  return {state,get,send,order,studio,make,approve,kit,until,root,dir,fork:opts=>setup(t,opts,root),restart:async()=>{await app.close();await start()}}
}
test('D13 · 单段只重做指定镜头，重审新文件，不补开场',async t=>{
  const h=await setup(t)
  h.make('product',11)
  await h.approve(await h.kit('single'))
  assert.equal((await h.order('LocalSample')).status,'accepted')
  const b=(await h.until(s=>s.works[0].status==='wait')).batches.at(-1)
  const w=b.scopes[0].works[0]
  assert.equal((await h.order('ReviewDecided',{decision:'return',at_ms:2100,feedback:'收紧镜头',round:1,cut_asset_id:w.cut_asset_id})).status,'accepted')
  const amount_minor=b.scopes[0].story.plan.quote.charges.filter(x=>x.segment_no===1||x.agent==='editing').reduce((n,x)=>n+x.amount_minor,0)
  assert.equal((await h.order('LocalSample',{amount_minor})).status,'accepted')
  const done=await h.until(s=>s.works[0].status==='wait')
  const s=done.batches.at(-1).scopes[0]
  assert.equal(s.works[0].revision,2)
  assert.equal(s.works[0].local_cut.timeline.length,1)
  assert.equal(s.works[0].local_cut.duration_ms,11000)
  assert.notEqual(s.local.runs[0].raw[0].sha256,s.local.runs[1].raw[0].sha256)
  assert.equal(done.balance.simulated_minor,b.amount_minor+amount_minor)
})
test('A19 · 已发请求超时先查原任务，能取回则继续，查不到保留预留，重启不重发',async t=>{
  const trace=[]
  let file
  const h=await setup(t,{render:async({shot})=>{
    trace.push('send-'+shot.segment_no)
    throw Object.assign(Error('回执未到'),{code:'RECEIPT_UNKNOWN'})
  },lookup:async({request_id,task_id,segment_no})=>{
    trace.push('lookup-'+segment_no)
    if(segment_no===2)return {request_id,task_id,file}
  }})
  file=join(h.root,'product.mp4')
  h.make('product',11)
  await h.approve(await h.kit())
  assert.equal((await h.order('LocalSample')).status,'accepted')
  const state=await h.until(s=>s.local.runs[0].status==='unknown')
  assert.equal(state.balance.reserved_minor,55+4)
  assert.equal(state.balance.simulated_minor,209)
  await h.restart()
  assert.equal((await h.order('LocalSample')).code,'UNKNOWN')
  assert.deepEqual(trace,['send-2','lookup-2','send-1','lookup-1'])
  assert.deepEqual((await h.state()).balance,state.balance)
  await evidence('lookup',{trace,balance:state.balance,checks:state.budget.jobs.filter(j=>j.segment_no).map(j=>({
    request_id:j.request_id,segment_no:j.segment_no,status:j.status,checks:j.checks}))})
})

test('A30 · 实际工作台剪辑拒收不新增视频请求，修好后只重新领取剪辑',async t=>{
  let inject=true
  const h=await setup(t,{editor:async args=>{
    if(inject){args.edit.payload.segments.pop();inject=false}
    return cut(args)
  }})
  h.make('silent',7)
  h.make('product',11)
  await h.approve(await h.kit())
  await h.order('LocalSample')
  const before=await h.until(s=>s.local.runs[0].status==='error')
  const r=before.batches.at(-1).scopes[0].local.runs[0]
  assert.equal(r.raw.length,2)
  assert.equal(r.error.code,'SEGMENT_SET_INVALID')
  assert.equal(r.retry_minor,4)
  assert.equal((await h.order('LocalSample',{amount_minor:r.retry_minor})).status,'accepted')
  const after=await h.until(s=>s.works[0].status==='wait')
  const lines=state=>state.budget.jobs.filter(j=>j.segment_no)
  assert.deepEqual(lines(before),lines(after))
  assert.equal(after.balance.simulated_minor-before.balance.simulated_minor,4)
  assert.equal(after.balance.paid_minor,0)
  await evidence('edit-retry',{reason:r.error,before:lines(before).map(j=>j.request_id),after:lines(after).map(j=>j.request_id),
    reused:r.raw.map(a=>a.asset_id),new_edit_jobs:after.budget.jobs.length-before.budget.jobs.length,
    real_delta_minor:after.balance.paid_minor-before.balance.paid_minor,simulation_delta_minor:after.balance.simulated_minor-before.balance.simulated_minor})
})

const request={sku_id:'VEST-GRAY',mode:'display',opening_id:'OPEN-1',display_id:'SHOW-1',durations:[11000]}
test('D13 · 只有缩略图、模拟编号、撤回审核、下架及报价变化均不能新发',async t=>{
  const h=await setup(t)
  await h.approve(await h.studio('draft',{action:'plan',request}))
  assert.equal((await h.order('LocalSample',{amount_minor:0})).code,'ASSET_NOT_LOCAL')
  await h.approve(await h.kit())
  assert.equal((await h.order('LocalSample',{amount_minor:0})).code,'PRICE_CHANGED')
  assert.equal((await h.order('LocalSample',{scope_id:'NOT-MINE'})).code,'PLAN_REQUIRED')
  await h.studio('models',{action:'refresh',scenario:'price'})
  assert.equal((await h.order('LocalSample')).code,'PRICE_CHANGED')
  await h.studio('models',{action:'refresh',scenario:'base'})
  await h.approve(await h.kit('single'))
  await h.studio('models',{action:'refresh',scenario:'removed'})
  assert.equal((await h.order('LocalSample')).code,'MODEL_UNAVAILABLE')
  const id=(await h.state()).batches.at(-1).scopes[0].story.plan.segments[0].asset_ids[0]
  await h.studio('library',{action:'reviewAsset',asset_id:id,approved:false})
  assert.equal((await h.order('LocalSample')).code,'ASSET_WITHDRAWN')
  assert.equal((await h.state()).budget,undefined)
})
test('D13 · 自选原图需审核，原片校验与 SQLite 重启、Range、下载及零模型费',async t=>{
  const h=await setup(t)
  h.make('in',11)
  const image=await readFile(join(h.root,'product.png')),mp4=await readFile(join(h.root,'in.mp4'))
  const a=await h.studio('original',{kind:'product',sku_id:request.sku_id,label:'合规测试外观'},'original',image)
  assert.equal(a.status,'accepted',a.message)
  const input={action:'plan',request:{...request,refs:[[a.asset_id]]}}
  await h.studio('draft',input)
  assert.equal((await h.state()).studio.drafts.at(-1).plan.ready,false)
  await h.studio('library',{action:'reviewAsset',asset_id:a.asset_id,approved:true})
  await h.approve(await h.studio('draft',input))
  assert.equal((await h.order('LocalSample',{amount_minor:0})).code,'SEGMENT_SET_INVALID')
  assert.equal((await h.order('ImportRaw',{segment_no:1},'raw',mp4.subarray(0,100))).code,'ASSET_INVALID')
  const r=await h.order('ImportRaw',{segment_no:1},'raw',mp4)
  assert.equal(r.status,'accepted',r.message)
  assert.equal((await h.order('LocalSample',{amount_minor:0})).status,'accepted')
  const end=await h.until(s=>s.works[0]?.status==='wait')
  const scope=end.batches.at(-1).scopes[0],w=scope.works[0]
  assert.equal(w.local_cut.timeline.length,1)
  assert.equal(scope.local.totals.simulated_minor,0)
  const id=w.cut_asset_id
  await h.restart()
  const url='media/'+id
  assert.equal((await h.get(url,{range:'bytes=999999999-'})).status,416)
  const part=await h.get(url,{range:'bytes=4-7'})
  assert.equal(part.status,206)
  assert.equal(await part.text(),'ftyp')
  const res=await h.get(url+'?download=1')
  assert.match(res.headers.get('Content-Disposition'),/attachment/)
  assert.equal((await res.arrayBuffer()).byteLength,scope.local.runs[0].cut.bytes)
  assert.notEqual((await h.get('media/MOCK-1')).status,200)
})
test('D13 · 第 2 段先回，暂停中仍接收，重启不发，第一段失败后保留第二段且只计一次',async t=>{
  const calls=[]
  let unblock
  const barrier=new Promise(resolve=>{unblock=resolve})
  const h=await setup(t,{render:async({file,shot})=>{
    calls.push(shot.segment_no)
    if(calls.length===1)await barrier
    if(calls.length===2)throw Object.assign(Error('注入第 1 段取片失败'),{code:'ASSET_INVALID'})
    await copyFile(join(h.root,shot.segment_no===1?'silent.mp4':'product.mp4'),file)
  }})
  h.make('silent',7)
  h.make('product',11)
  await h.approve(await h.kit())
  const initial=await h.state(),b=initial.batches.at(-1),s=b.scopes[0]
  const c=command('LocalSample',b,s,{confirm:true,work_id:s.works[0].work_id,revision:1,amount_minor:b.amount_minor})
  try{
    const a=await h.send(c)
    assert.equal(a.status,'accepted',a.message)
    assert.deepEqual(await h.send(c),a)
    assert.equal((await h.order('Pause')).status,'accepted')
  }finally{unblock()}
  const paused=await h.until(s=>s.paused&&s.local.runs[0].raw.length===1)
  await h.restart()
  const recovered=await h.state()
  assert.deepEqual(calls,[2])
  assert.equal(recovered.batches.at(-1).scopes[0].paused,true)
  assert.equal((await h.order('Resume')).status,'accepted')
  const failed=await h.until(s=>s.local.runs[0].status==='error')
  assert.deepEqual(calls,[2,1])
  assert.equal((await h.order('LocalSample',{amount_minor:0})).code,'JOB_STATE')
  const retry=await h.order('LocalSample',{amount_minor:55})
  assert.equal(retry.status,'accepted',retry.message)
  const done=await h.until(s=>s.works[0].status==='wait')
  assert.deepEqual(calls,[2,1,1])
  const end=done.batches.at(-1).scopes[0],timeline=end.works[0].local_cut.timeline
  assert.deepEqual(timeline.map(x=>x.segment_no),[1,2])
  assert.equal(end.local.runs[0].raw[0].asset_id,timeline[1].asset_id)
  assert.equal(done.balance.simulated_minor,b.amount_minor)
  assert.equal(done.balance.paid_minor+done.balance.reserved_minor,0)
  assert.equal(done.balance.by_role.video.simulated_minor,55+165)
  const summary=x=>({paused:x.batches.at(-1).scopes[0].paused,balance:x.balance,queue:x.budget.jobs.filter(j=>j.segment_no).map(
    ({request_id,segment_no,status,receipt_id,attempt})=>({request_id,segment_no,status,receipt_id,attempt}))})
  await evidence('recovery',{calls,timeline,paused:summary(paused),restart:summary(recovered),failed:summary(failed),finished:summary(done)})
})
test('D13 · A14 已审分镜经 D11 逆序登记，D12 对 A30 异常逐项拒收且无队列变化',async t=>{
  const h=await setup(t)
  const {ctx,plan}=sample()
  const assets=[]
  for(const shot of plan.segments.toReversed()){
    const key='seg'+shot.segment_no
    h.make(key,shot.duration_ms/1000)
    assets.push(await registerRaw({ctx,shot,dir:h.dir,file:join(h.root,key+'.mp4'),source:'offline'}))
  }
  const edit=editReady({ctx,plan,assets,event_seq:1})
  const failures=[]
  const file=join(h.dir,mediaName(assets[0])),original=await readFile(file)
  for(const [reason,code,change] of [
    ['缺段','SEGMENT_SET_INVALID',(_,s)=>s.pop()],
    ['错款','SCOPE_MISMATCH',a=>a[0].sku_id='TOP-BEIGE'],
    ['段号重复','SEGMENT_SET_INVALID',(_,s)=>s[1].segment_no=1],
    ['旧修订','STALE_VERSION',a=>a[0].revision++],
    ['只有链接','ASSET_NOT_LOCAL',(_,s)=>{delete s[1].asset_id;s[1].url='https://example.invalid/file'}],
    ['损坏文件','ASSET_INVALID',async()=>writeFile(file,original.subarray(0,120))]
  ]){
    const input=structuredClone({dir:h.dir,edit,ctx,plan,assets})
    await change(input.assets,input.edit.payload.segments)
    const before=await h.state()
    await assert.rejects(()=>cut(input),e=>{
      assert.equal(e.code,code,e.message)
      assert.match(e.message,/2|第二/)
      failures.push({reason,code,segments:input.edit.payload.segments,sku_id:input.assets[0].sku_id,revision:input.assets[0].revision,
        message:e.message,retained:assets[1].asset_id,job_delta:0,paid_delta:0})
      return true
    })
    assert.deepEqual((await h.state()).budget,before.budget)
  }
  await writeFile(file,original)
  const {asset,payload}=await cut({dir:h.dir,edit,ctx,plan,assets})
  assert.equal(asset.duration_ms,18000)
  assert.deepEqual(payload.timeline.map(s=>s.asset_id),assets.toReversed().map(a=>a.asset_id))
  await evidence('rejected',{ctx,edit,failures,repaired:payload.timeline,source:'本机技术测试信号，仅验证文件与顺序'})
})

// Hold a real worker after its send transaction. VACUUM INTO includes committed WAL frames.
const latest=x=>x.batches.at(-1).scopes[0]
async function suspended(t,editing=false,models){
  const trace=[],gate=Promise.withResolvers(),claimed=Promise.withResolvers()
  const render=async({shot,file})=>{
    trace.push(shot.segment_no)
    if(!editing&&shot.segment_no===2){claimed.resolve();await gate.promise}
    await copyFile(join(h.root,shot.segment_no===2?'product.mp4':'silent.mp4'),file)
  }
  const h=await setup(t,{render,editor:async args=>{
    if(editing){claimed.resolve();await gate.promise}
    return cut(args)
  }})
  h.make('product',11)
  h.make('silent',7)
  await h.approve(await h.studio('kit',{preset:'silent',confirm:true,sku_id:'VEST-GRAY',models},'kit'))
  assert.equal((await h.order('LocalSample')).status,'accepted')
  await claimed.promise
  return {h,trace,release:gate.resolve}
}
test('修复 1 · 已提交快照，恢复查原号且只结算一次，未登记前不能自动发单',async t=>{
  const {h,release}=await suspended(t),trace=[]
  let copy
  try{
    const before=await h.state()
    assert.equal(before.budget.jobs.find(j=>j.segment_no===2).status,'submitted')
    assert.equal(latest(before).local.runs[0].raw.length,0)
    copy=await h.fork({lookup:async j=>{
      trace.push('lookup-'+j.segment_no)
      return {...j,file:join(h.root,'product.mp4')}
    },render:async({file,shot})=>{
      trace.push('send-'+shot.segment_no)
      await copyFile(join(h.root,'silent.mp4'),file)
    }})
  }finally{release()}
  const start=await copy.state(),s=latest(start)
  assert.equal(s.paused,true)
  assert.equal(start.balance.reserved_minor,224)
  assert.deepEqual(trace,[])
  const c=command('Resume',start.batches.at(-1),s)
  const r=await copy.send(c)
  assert.equal(r.status,'accepted')
  assert.deepEqual(await copy.send(c),r)
  const done=await copy.until(s=>s.works[0].status==='wait')
  assert.deepEqual(trace,['lookup-2','send-1'])
  assert.equal(done.balance.reserved_minor,0)
  assert.equal(done.balance.simulated_minor,268)
  assert.equal(done.budget.jobs.filter(j=>j.segment_no===2).length,1)
  assert.equal(done.budget.jobs.find(j=>j.segment_no===2).status,'settled')
  await evidence('resume',{trace,held:start.balance.reserved_minor,after:done.balance})
})
test('修复 1 · 查不到、错号、错版、错款、文件损坏都需保留预留，允许再次明确核对',async t=>{
  const {h,release}=await suspended(t)
  let copy,count=0,sends=0
  const invalid=[null,{request_id:'other'},{task_id:'other'},{revision:2},{sku_id:'TOP'},{segment_no:1},{ctx:{revision:2}},{asset_ids:[]},{config:{}},{file:join(h.root,'product.png')},{sha256:'0'.repeat(64)}]
  try{
    copy=await h.fork({lookup:async j=>{
      const patch=count===invalid.length?(count++,{}):invalid[count++]
      return patch&&{...j,file:join(h.root,'product.mp4'),...patch}
    },render:async({file,shot})=>{sends++;assert.equal(shot.segment_no,1);await copyFile(join(h.root,'silent.mp4'),file)}})
  }finally{release()}
  for(let n=0;n<invalid.length;n++){
    const result=await copy.order(n?'Reconcile':'Resume')
    assert.equal(result.status,'accepted',result.message)
    const x=await copy.until(s=>s.local.runs[0].status==='unknown')
    assert.equal(count,n+1)
    assert.equal(x.balance.reserved_minor,224)
    assert.equal(x.balance.simulated_minor,44)
    assert.equal(x.events.filter(e=>e.batch_id===x.batches.at(-1).batch_id).reduce((n,e)=>n+e.payload.amount_minor,0),44)
    assert.equal(sends,0)
    assert.equal(latest(x).local.runs[0].raw.length,0)
    assert.equal((await copy.order('LocalSample')).code,'UNKNOWN')
    assert.equal((await copy.order('CancelPending')).code,'UNKNOWN')
  }
  await copy.restart()
  assert.equal(count,invalid.length)
  assert.equal((await copy.state()).balance.reserved_minor,224)
  assert.equal((await copy.order('Reconcile')).status,'accepted')
  const done=await copy.until(s=>s.works[0].status==='wait')
  assert.equal(count,invalid.length+1)
  assert.equal(sends,1)
  assert.equal(done.balance.simulated_minor,268)
  assert.equal(done.balance.reserved_minor,0)
  await evidence('lookup-retry',{rejected:invalid.length,held:224,sends,after:done.balance})
})
test('修复 1 · 本机剪辑中断仅恢复同一剪辑任务，不再生成片段',async t=>{
  const {h,release}=await suspended(t,true)
  let copy,edits=0
  try{
    copy=await h.fork({render:()=>assert.fail('不应重发视频'),editor:args=>{edits++;return cut(args)}})
  }finally{release()}
  const paused=await copy.state()
  assert.equal(paused.balance.reserved_minor,4)
  assert.equal(edits,0)
  assert.equal((await copy.order('Resume')).status,'accepted')
  const done=await copy.until(s=>s.works[0].status==='wait')
  assert.equal(edits,1)
  assert.equal(done.balance.simulated_minor,268)
  assert.equal(done.balance.reserved_minor,0)
  assert.equal(done.budget.jobs.length,paused.budget.jobs.length)
  assert.deepEqual(latest(paused).local.runs[0].raw,latest(done).local.runs[0].raw)
})
async function pauseWithResult(t,models){
  const {h,trace,release}=await suspended(t,false,models)
  try{assert.equal((await h.order('Pause')).status,'accepted')}finally{release()}
  await h.until(s=>s.local.runs[0].raw.length===1)
  return {h,trace}
}
test('修复 2 · 相同目录刷新后继续原审批，保留已结算的第二段',async t=>{
  const {h,trace}=await pauseWithResult(t)
  const before=await h.state()
  assert.equal(before.balance.reserved_minor,59)
  await h.studio('models',{action:'refresh',scenario:'base'})
  assert.deepEqual((await h.state()).studio.models.changes,[])
  assert.equal((await h.order('Resume')).status,'accepted')
  const done=await h.until(s=>s.works[0].status==='wait')
  assert.deepEqual(trace,[2,1])
  assert.equal(done.balance.reserved_minor,0)
  assert.deepEqual(latest(done).story,latest(before).story)
  assert.deepEqual(done.budget.jobs.find(j=>j.segment_no===2),before.budget.jobs.find(j=>j.segment_no===2))
})
test('修复 2 · 调价拦截，撤销只退未领取项，重新确认剩余报价，不改历史或重发第二段',async t=>{
  const {h,trace}=await pauseWithResult(t,['ty-standard','ty-pro'])
  const before=await h.state()
  await h.studio('models',{action:'refresh',scenario:'price'})
  await h.order('Resume')
  const blocked=await h.until(s=>s.local.runs[0].status==='error')
  assert.equal(latest(blocked).local.runs[0].error.code,'PRICE_CHANGED')
  assert.equal(blocked.balance.reserved_minor,94)
  assert.equal((await h.order('CancelPending')).status,'accepted')
  const cleared=await h.state()
  assert.equal(cleared.balance.reserved_minor,0)
  assert.equal(cleared.balance.simulated_minor,before.balance.simulated_minor)
  assert.equal((await h.order('Requote')).status,'accepted')
  const p=latest(await h.state()).local.runs[0].proposal
  assert.equal(p.amount_minor,124)
  assert.equal((await h.order('ApproveRemainder',{proposal_id:p.id,amount_minor:94})).code,'PRICE_CHANGED')
  await h.studio('models',{action:'refresh',scenario:'base'})
  assert.equal((await h.order('ApproveRemainder',{proposal_id:p.id,amount_minor:p.amount_minor})).code,'PRICE_CHANGED')
  await h.studio('models',{action:'refresh',scenario:'price'})
  assert.equal((await h.order('ApproveRemainder',{proposal_id:p.id,amount_minor:p.amount_minor})).status,'accepted')
  const done=await h.until(s=>s.works[0].status==='wait')
  assert.deepEqual(trace,[2,1])
  assert.deepEqual(latest(done).story,latest(before).story)
  assert.equal(done.balance.simulated_minor,before.balance.simulated_minor+124)
  assert.equal(done.balance.reserved_minor,0)
  assert.deepEqual(done.budget.jobs.find(j=>j.segment_no===2),before.budget.jobs.find(j=>j.segment_no===2))
  await evidence('reprice',{trace,before:before.balance,blocked:blocked.balance,cancelled:cleared.balance,after:done.balance})
  const work=latest(done).works[0]
  assert.equal((await h.order('ReviewDecided',{decision:'return',at_ms:2100,feedback:'收紧镜头',round:1,cut_asset_id:work.cut_asset_id})).status,'accepted')
  assert.equal((await h.order('LocalSample',{amount_minor:94})).code,'PRICE_CHANGED')
  assert.equal((await h.order('LocalSample',{amount_minor:124})).status,'accepted')
  const revised=await h.until(s=>s.works[0].status==='wait')
  assert.equal(revised.balance.simulated_minor,done.balance.simulated_minor+124)
  assert.deepEqual(trace,[2,1,1])
})

test('修复 5 · PNG 同号连续及并发重放只存一个原件，过期与冲突不留垃圾',async t=>{
  const h=await setup(t)
  const image=await readFile(join(h.root,'product.png'))
  const input={kind:'product',sku_id:request.sku_id,label:'单次登记'}
  const cmd=command('Studio',null,null,{area:'original',input,expected_version:(await h.state()).studio.version})
  const send=(c=cmd,bytes=image)=>h.send(c,'original',bytes)
  const receipts=await Promise.all([send(),send(),send()])
  assert.equal(receipts[0].status,'accepted')
  for(const receipt of receipts)assert.deepEqual(receipt,receipts[0])
  assert.deepEqual(await send(),receipts[0])
  const files=await readdir(h.dir)
  assert.equal(files.length,1)
  assert.equal((await send(cmd,image.subarray(0,40))).code,'COMMAND_CONFLICT')
  assert.equal((await send({...cmd,account_id:'OTHER'})).code,'SCOPE_MISMATCH')
  assert.equal((await send({...cmd,command_id:'OLD-IMAGE'})).code,'STALE_VERSION')
  assert.deepEqual(await readdir(h.dir),files)
  assert.deepEqual(await readFile(join(h.dir,files[0])),image)
  await h.restart()
  assert.deepEqual(await send(),receipts[0])
})
test('修复 5 · MP4 重放先验归属和摘要，并发只确认一份，旧版本失败保留已登记文件',async t=>{
  const h=await setup(t)
  h.make('one',11)
  h.make('two',10)
  const image=await readFile(join(h.root,'product.png')),one=await readFile(join(h.root,'one.mp4'))
  const a=await h.studio('original',{kind:'product',sku_id:request.sku_id,label:'外观'},'original',image)
  await h.studio('library',{action:'reviewAsset',asset_id:a.asset_id,approved:true})
  await h.approve(await h.studio('draft',{action:'plan',request:{...request,refs:[[a.asset_id]]}}))
  const b=(await h.state()).batches.at(-1),s=b.scopes[0],w=s.works[0]
  const c=command('ImportRaw',b,s,{segment_no:1,confirm:true,work_id:w.work_id,revision:1})
  const send=(cmd=c,bytes=one)=>h.send(cmd,'raw',bytes)
  const [r,x]=await Promise.all([send(),send()])
  assert.equal(r.status,'accepted')
  assert.deepEqual(x,r)
  assert.deepEqual(await send(),r)
  assert.equal((await send({...c,account_id:'OTHER'})).code,'SCOPE_MISMATCH')
  assert.equal((await send({...c,work_id:'OTHER'})).code,'COMMAND_CONFLICT')
  assert.equal((await send(c,await readFile(join(h.root,'two.mp4')))).code,'COMMAND_CONFLICT')
  assert.equal((await send({...c,command_id:'OLD-RAW'})).code,'STALE_VERSION')
  await h.restart()
  assert.deepEqual(await send(),r)
  const assets=latest(await h.state()).local.imports
  assert.equal(assets.length,1)
  assert.deepEqual(await readFile(join(h.dir,mediaName(assets[0]))),one)
  assert.equal((await readdir(h.dir)).length,2)
})

test('修复 2 · 只忽略目录修订号，价格、模型、参数及能力任一改变都不可沿用旧审批',async t=>{
  const h=await setup(t)
  await h.approve(await h.kit())
  const q=latest(await h.state()).story.plan.quote
  assert.equal(sameTerms({...q,revision:q.revision+1},q),true)
  for(const mutate of [
    x=>x.amount_minor++,x=>x.charges[0].amount_minor++,x=>x.segments[0].model_id='ty-pro',
    x=>x.segments[0].params.resolution='1080p',x=>x.segments[0].capabilities.max_refs--,
    x=>x.agents.writer.params.temperature=0.2
  ]){
    const changed=structuredClone(q)
    mutate(changed)
    assert.equal(sameTerms(changed,q),false)
  }
})
test('修复 5 · 相同命令并发提交不同原图只有一方生效，拒收、半套素材不留文件',async t=>{
  const h=await setup(t)
  const image=await readFile(join(h.root,'product.png'))
  const input={kind:'product',sku_id:request.sku_id,label:'并发外观'}
  const cmd=command('Studio',null,null,{area:'original',input,expected_version:(await h.state()).studio.version})
  assert.equal((await h.send(cmd,'original',image.subarray(0,40))).status,'rejected')
  assert.deepEqual(await readdir(h.dir),[])
  assert.equal((await h.kit('pair')).status,'rejected')
  assert.deepEqual(await readdir(h.dir),[])
  const alt=join(h.root,'alt.png')
  execFileSync(process.env.FFMPEG_PATH||'ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','testsrc2=size=200x340','-frames:v','1',alt],{windowsHide:true})
  const files=[image,await readFile(alt)]
  const results=await Promise.all(files.map(file=>h.send(cmd,'original',file)))
  const win=results.findIndex(x=>x.status==='accepted')
  assert.notEqual(win,-1)
  assert.equal(results[1-win].code,'COMMAND_CONFLICT')
  const stored=await readdir(h.dir)
  assert.equal(stored.length,1)
  assert.deepEqual(await readFile(join(h.dir,stored[0])),files[win])
})
