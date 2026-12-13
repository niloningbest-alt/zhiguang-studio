import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {join} from 'node:path'
import {readFile,readdir} from 'node:fs/promises'
import {mediaName} from '../../contracts/g3.mjs'
import {editReady} from './index.mjs'
import {fixture,render} from './fixtures.mjs'
import {createTianyue,TIANYUE_API} from './tianyue.mjs'

// The HTTP peer sees only synthetic requests and sends synthetic media back.
// No credential, signed URL, prompt or platform response is saved as evidence.
async function peer(t,respond) {
  const calls=[], credential=randomUUID()
  const server=createServer(async(req,res)=>{
    const data=[]
    for await(const chunk of req) data.push(chunk)
    const call={path:req.url,method:req.method,body:data.length?JSON.parse(Buffer.concat(data).toString()):undefined,
      auth:req.headers.authorization==='Bearer '+credential,type:req.headers['content-type']}
    calls.push(call)
    const result=respond(call,res)
    if(result!==undefined) res.end(Buffer.isBuffer(result)?result:JSON.stringify(result))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(done=>{server.close(done); server.closeAllConnections()}))
  const options={mockOrigin:'http://127.0.0.1:'+server.address().port,getCredential:()=>credential}
  return {calls,options,api:createTianyue(options)}
}

function video(ctx,shot) {
  return {kind:'video',ctx,shot,request_id:'REQ-'+shot.segment_no,params:{resolution:'720p',ratio:'9:16'},
    images:shot.references.map(r=>({...r,account_id:ctx.account_id,url:'https://example.com/product.jpg'}))}
}

test('天悦异步图像 · 请求字段、查询状态、重启取回、审核隔离',async t=>{
  const {dir,ctx,plan}=await fixture(t)
  const file=join(dir,'mock.png')
  await render({kind:'image',file})
  const bytes=await readFile(file)
  let queried=0
  const {api,calls,options}=await peer(t,({method,path})=>{
    if(method==='POST') return {code:'success',data:{task_id:'IMG1'}}
    if(path==='/v1/videos/IMG1/content') return bytes
    return {code:'success',data:{id:37,task_id:'IMG1',status:++queried===1?'IN_PROGRESS':'SUCCESS',
      result_url:'/v1/videos/IMG1/content',data:{task_id:'UPSTREAM',content_url:'https://example.com/private.png'}}}
  })
  const images=video(ctx,plan.segments[0]).images
  const ticket=await api.submit({kind:'image',request_id:'I1',ctx,model_id:'gpt-image-2-yb',
    prompt:'合成样例',params:{resolution:'2K',ratio:'9:16'},images})
  assert.equal(ticket.status,'queued')
  assert.equal((await api.query(ticket)).status,'in_progress')
  await assert.rejects(api.collect({dir,ticket,ctx}),{code:'MEDIA_PENDING'})
  const restarted=createTianyue(options)
  const ready=await restarted.query(JSON.parse(JSON.stringify(ticket)))
  assert.equal(ready.status,'completed')
  assert.equal(ready.task_id,'IMG1')
  await assert.rejects(restarted.collect({dir,ticket:ready,ctx:{...ctx,sku_id:'OTHER'}}),{code:'SCOPE_MISMATCH'})
  const asset=await restarted.collect({dir,ticket:ready,ctx})
  assert.deepEqual(await readFile(join(dir,mediaName(asset))),bytes)
  assert.equal(asset.source,'tianyue-mock')
  assert.equal(asset.approved,false)
  assert.equal(asset.generated,true)
  assert.doesNotMatch(JSON.stringify([ready,asset]),/http|content|prompt|private|UPSTREAM|Bearer/)
  assert.deepEqual(calls.map(c=>[c.method,c.path,c.auth]),[
    ['POST','/v1/video/generations',true],['GET','/v1/video/generations/IMG1',true],
    ['GET','/v1/video/generations/IMG1',true],['GET','/v1/videos/IMG1/content',true]])
  assert.equal(calls[0].type,'application/json')
  assert.deepEqual(calls[0].body,{model:'gpt-image-2-yb',prompt:'合成样例',duration:1,
    aspect_ratio:'9:16',resolution:'2K',images:[images[0].url]})
})

test('A15/A18 · 天悦视频按次与按秒，乱序回收，重复回执不重发',async t=>{
  const {dir,ctx,plan}=await fixture(t)
  const inputs=plan.segments.map(s=>video(ctx,{...s,model_id:s.segment_no===1?'model_name':'model_name-se'}))
  // Protocol examples from the public documentation, not model catalogue entries.
  const files={}
  for(const {shot} of inputs) {
    const file=join(dir,'mock-'+shot.segment_no+'.mp4')
    await render({file,shot})
    files['/media/V'+shot.segment_no+'.mp4?signature=private']=await readFile(file)
  }
  const {api,calls}=await peer(t,({path,method,body})=>{
    if(method==='POST') return {status:'queued',task_id:body.duration===1?'V1':'V2',model:body.model}
    if(files[path]) return files[path]
    const task_id=path.split('/').at(-1)
    return {status:'completed',task_id,video_url:'/media/'+task_id+'.mp4?signature=private'}
  })
  const tickets=await Promise.all(inputs.map(i=>api.submit(i)))
  for(const [i,{shot}] of inputs.entries()) {
    const c=calls.find(c=>c.method==='POST' && c.body.model===shot.model_id)
    assert.equal(c.path,'/v1/videos')
    assert.equal(c.type,'application/json')
    assert.equal(c.auth,true)
    assert.deepEqual(c.body,{model:shot.model_id,prompt:shot.prompt,duration:i?11:1,video_duration:i?11:7,
      aspect_ratio:'9:16',resolution:'720p',image_urls:[inputs[i].images[0].url]})
    assert.deepEqual(await api.submit(inputs[i]),tickets[i])
  }
  const assets=[]
  for(const i of [1,0]) {
    const ticket=await api.query(tickets[i])
    assert.equal(ticket.status,'completed')
    const shot=inputs[i].shot
    await assert.rejects(api.collect({dir,ticket,ctx:{...ctx,revision:2},shot}),{code:'STALE_VERSION'})
    const [one,two]=await Promise.all([0,1].map(()=>api.collect({dir,ticket,ctx,shot})))
    assert.deepEqual(one,two)
    assets.push(one)
  }
  const edit=editReady({ctx,plan,assets,event_seq:5})
  assert.deepEqual(edit.payload.segments.map(s=>s.asset_id),[assets[1].asset_id,assets[0].asset_id])
  assert.doesNotMatch(JSON.stringify([tickets,assets,edit]),/signature|private|Bearer|prompt/)
  assert.equal(calls.length,6)
  assert.deepEqual(calls.slice(2).map(c=>[c.path.split('?')[0],c.auth]),[
    ['/v1/videos/V2',true],['/media/V2.mp4',false],['/v1/videos/V1',true],['/media/V1.mp4',false]])
})

test('A19 · 平台收单后中断，保留未知状态，同一请求不可盲重发或改内容',async t=>{
  const {ctx,plan}=await fixture(t)
  const {api,calls}=await peer(t,(_,res)=>{res.destroy()})
  const input=video(ctx,plan.segments[0])
  await assert.rejects(api.submit(input),{code:'RECEIPT_UNKNOWN',segment_no:1})
  await assert.rejects(api.submit(input),{code:'RECEIPT_UNKNOWN'})
  await assert.rejects(api.submit({...input,shot:{...input.shot,prompt:'改动'}}),{code:'REQUEST_CONFLICT'})
  assert.equal(calls.length,1)
})

test('A19 · 查询不到、回执错号、任务失败和外部链接均不得交片',async t=>{
  const {dir,ctx,plan}=await fixture(t)
  const shot=plan.segments[0]
  let step=0
  const {api,calls}=await peer(t,({method,path},res)=>{
    if(method==='POST') return {task_id:'T',status:'queued'}
    if(path==='/result') { res.writeHead(302,{Location:'/redirect'}); res.end(); return }
    switch(++step) {
      case 1:res.statusCode=404; return {error:'unknown'}
      case 2:return {task_id:'OTHER',status:'completed'}
      case 3:return {task_id:'T',status:'failed'}
      case 4:return {task_id:'T',status:'completed',video_url:'https://example.com/out.mp4'}
      default:return {task_id:'T',status:'completed',url:'/result'}
    }
  })
  const ticket=await api.submit(video(ctx,shot))
  for(let i=0;i<2;i++) await assert.rejects(api.query(ticket),{code:'RECEIPT_UNKNOWN'})
  for(const code of ['MEDIA_FAILED','DOWNLOAD_BLOCKED','DOWNLOAD_FAILED']) {
    await api.query(ticket)
    await assert.rejects(api.collect({dir,ticket,ctx,shot}),{code})
  }
  assert.equal(calls.filter(c=>c.method==='POST').length,1)
  assert.equal(calls.at(-1).path,'/result')
  assert.deepEqual(await readdir(dir),[])
})

test('天悦官方配置固定关闭，不能传参开通或触发取密',()=>{
  assert.equal(TIANYUE_API.origin,'https://api.tianyue.xyz')
  assert.equal(TIANYUE_API.enabled,false)
  assert.equal(Object.isFrozen(TIANYUE_API),true)
  assert.equal(Object.isFrozen(TIANYUE_API.paths),true)
  let reads=0
  assert.throws(()=>createTianyue({enabled:true,origin:TIANYUE_API.origin,getCredential:()=>reads++}),
    {code:'EXTERNAL_DISABLED'})
  assert.equal(reads,0)
})

test('天悦适配默认禁止真实端点、缺凭据、非整秒请求和未审参考图',async t=>{
  const {ctx,plan}=await fixture(t)
  for(const mockOrigin of [undefined,'https://api.tianyue.xyz','http://127.0.0.1:3333@invalid.example'])
    assert.throws(()=>createTianyue({mockOrigin}),{code:'EXTERNAL_DISABLED'})
  const {api,options,calls}=await peer(t,()=>({}))
  const input=video(ctx,plan.segments[0])
  await assert.rejects(createTianyue({...options,getCredential:()=>''}).submit(input),{code:'CREDENTIAL_MISSING'})
  await assert.rejects(api.submit({...input,images:[]}),{code:'ASSET_MISSING'})
  await assert.rejects(api.submit({...input,shot:{...input.shot,duration_ms:7100}}),{code:'MODEL_DURATION'})
  for(const url of ['data:image/png;base64,AA','http://127.0.0.1/x.png','http://localhost/a.png'])
    await assert.rejects(api.submit({...input,images:[{...input.images[0],url}]}),{code:'ASSET_MISSING'})
  input.images[0].approved=false
  await assert.rejects(api.submit(input),{code:'ASSET_UNREVIEWED'})
  assert.equal(calls.length,0)
})
