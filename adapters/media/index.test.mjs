import test from 'node:test'
import assert from 'node:assert/strict'
import {readdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {fixture,render} from './fixtures.mjs'
import {mediaName,validateEdit} from '../../contracts/g3.mjs'
import {editReady,generateOffline,registerImage,registerRaw} from './index.mjs'

test('A15 · 第二段先到，按分镜排序，已登记的原片能独立核对',async t=>{
  const {dir,ctx,plan}=await fixture(t)
  plan.segments[0].audio='dialogue'
  const assets=[]
  for(const shot of [...plan.segments].reverse()) {
    const asset=await generateOffline({dir,ctx,shot,render})
    const bytes=await readFile(join(dir,mediaName(asset)))
    assert.equal(bytes.length,asset.bytes)
    assert.equal(createHash('sha256').update(bytes).digest('hex'),asset.sha256)
    assert.deepEqual([asset.width,asset.height,asset.duration_ms,asset.has_audio],
      [90,160,shot.duration_ms,shot.audio==='dialogue'])
    assert.deepEqual(asset.asset_ids,shot.asset_ids)
    assert.equal(asset.source,'offline')
    assert.equal(JSON.stringify(asset).includes('prompt'),false)
    assets.push(asset)
  }
  const send=(records=assets)=>editReady({ctx,plan,assets:records,event_seq:3})
  const event=send()
  assert.equal(validateEdit(event,ctx,plan,assets),event)
  assert.deepEqual(event.payload.segments.map(s=>s.asset_id),[assets[1].asset_id,assets[0].asset_id])
  assert.deepEqual(assets.map(a=>a.segment_no),[2,1])
  assert.deepEqual((await readdir(dir)).sort(),assets.map(mediaName).sort())
  const reject=(change,code,n=2)=>{
    const records=structuredClone(assets)
    change(records)
    assert.throws(()=>send(records),{code,segment_no:n,message:new RegExp('第 '+n+' 段')})
  }
  reject(r=>r.shift(),'SEGMENT_SET_INVALID')
  reject(r=>r.push(r[0]),'SEGMENT_SET_INVALID')
  reject(r=>r[0]={segment_no:2,url:'https://example.com/2.mp4'},'ASSET_NOT_LOCAL')
  reject(r=>r[0].asset_id=r[1].asset_id,'SEGMENT_SET_INVALID',1)
  for(const k of ['sku_id','account_id','scope_id','batch_id','work_id'])
    reject(r=>r[0][k]='OTHER','SCOPE_MISMATCH')
  for(const k of ['revision','plan_version','story_id'])
    reject(r=>r[0][k]='OTHER','STALE_VERSION')
  reject(r=>r[0].asset_ids=['OTHER'],'SCOPE_MISMATCH')
  reject(r=>r[0].duration_ms+=500,'ASSET_INVALID')
  reject(r=>r[1].has_audio=false,'ASSET_INVALID',1)
  assert.equal(send().payload.segment_count,2)
})

test('A15 · PNG 先验证再登记，默认待审，私有路径与错误不外泄',async t=>{
  const {dir,ctx}=await fixture(t)
  const asset=await generateOffline({kind:'image',dir,ctx,render})
  assert.deepEqual([asset.kind,asset.generated,asset.approved,asset.width,asset.height],['image',true,false,90,160])
  const file=join(dir,mediaName(asset))
  const imported=await registerImage({dir,file,...ctx})
  assert.equal(imported.sha256,asset.sha256)
  assert.equal(imported.generated,false)
  assert.equal(imported.approved,false)
  const bad=join(dir,'bad.png')
  await writeFile(bad,(await readFile(file)).subarray(0,-1))
  await assert.rejects(registerImage({dir,file:bad,...ctx}),{code:'ASSET_INVALID'})
  await assert.rejects(registerImage({dir,file,source:'https://example.com/private',...ctx}),{code:'ASSET_INVALID'})
  assert.deepEqual((await readdir(dir)).sort(),[mediaName(asset),mediaName(imported),'bad.png'].sort())
})

test('A15 · 人物和场景图可在账号内共用，原片必须有款式',async t=>{
  const {dir,ctx,plan}=await fixture(t)
  const owner={account_id:ctx.account_id,sku_id:null}
  const asset=await generateOffline({kind:'image',dir,ctx:owner,render})
  const file=join(dir,mediaName(asset))
  const ref=await registerImage({dir,file,...owner})
  assert.equal(asset.sku_id,null)
  assert.equal(ref.sku_id,null)
  assert.equal(ref.account_id,ctx.account_id)
  await assert.rejects(registerImage({dir,file,account_id:ctx.account_id}),{code:'SCOPE_MISMATCH'})
  await assert.rejects(registerRaw({dir,file,ctx:{...ctx,sku_id:null},shot:plan.segments[0]}),
    {code:'SCOPE_MISMATCH',segment_no:1})
})

test('A15 · 仅链接、错格式、损坏、时长有误或无对白音轨均不登记',async t=>{
  const {dir,ctx,plan}=await fixture(t)
  const shot=plan.segments[1], input={dir,ctx,shot}
  const file=join(dir,'original.mp4')
  await render({file,shot})
  const before=await readFile(file)
  const asset=await registerRaw({...input,file,source:'import'})
  assert.deepEqual(await readFile(file),before)
  assert.equal(asset.source,'import')
  for(const path of ['https://example.com/clip.mp4','//example.com/clip.mp4',join(dir,'absent.mp4')])
    await assert.rejects(registerRaw({...input,file:path}),{code:'ASSET_NOT_LOCAL',segment_no:2})
  for(const change of [{duration_ms:5000},{audio:'dialogue'}])
    await assert.rejects(registerRaw({...input,file,shot:{...shot,...change}}),{code:'ASSET_INVALID',segment_no:2})
  for(const bytes of [Buffer.from('<html>not a movie</html>'),before.subarray(0,-100)]) {
    await writeFile(file,bytes)
    await assert.rejects(registerRaw({...input,file}),{code:'ASSET_INVALID',segment_no:2})
  }
  assert.deepEqual((await readdir(dir)).sort(),['original.mp4',mediaName(asset)].sort())
  assert.deepEqual(await readFile(join(dir,mediaName(asset))),before)
})

test('A15 · 缺图、异款图、未审图在本机渲染前拦截',async t=>{
  const {dir,ctx,plan}=await fixture(t)
  let calls=0
  const fail=async (change,code)=>{
    const shot=structuredClone(plan.segments[0])
    change(shot)
    await assert.rejects(generateOffline({dir,ctx,shot,render:()=>calls++}),{code,segment_no:1})
  }
  await fail(s=>s.asset_ids=[],'ASSET_MISSING')
  await fail(s=>s.references[0].approved=false,'ASSET_UNREVIEWED')
  await fail(s=>s.references[0].sku_id='OTHER','SCOPE_MISMATCH')
  await fail(s=>s.references[0].generated=true,'ASSET_MISSING')
  assert.equal(calls,0)
  assert.deepEqual(await readdir(dir),[])
})
