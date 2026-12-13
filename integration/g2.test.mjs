import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,unlinkSync,rmdirSync,existsSync,mkdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {createStudio} from '../core/server.mjs'
import {initialState} from '../core/engine.mjs'
import {openStore} from '../core/store.mjs'
import {command,counts} from '../contracts/c1.mjs'

const sku_id='VEST-GRAY', exterior='EX-'+sku_id
const output=new URL('../test-results/g2/',import.meta.url)
function evidence(id,data) {
  if(process.env.ZG_EVIDENCE!=='1') return
  mkdirSync(output,{recursive:true})
  writeFileSync(new URL(id+'.json',output),JSON.stringify({simulated:true,charged_minor:0,...data},null,2)+'\n')
}

// A real file-backed SQLite database and same-origin HTTP service per test.
async function run(t,legacy=false) {
  const dir=mkdtempSync(join(tmpdir(),'zg-g2-')), dbPath=join(dir,'test.sqlite')
  let server,cookie,state
  t.after(async()=>{
    await server?.close()
    for(const file of [dbPath,dbPath+'-wal',dbPath+'-shm']) if(existsSync(file)) unlinkSync(file)
    rmdirSync(dir)
  })
  if(legacy) {
    const store=openStore(dbPath,{initialState(){const s=initialState();delete s.studio;return s}})
    store.close()
  }
  const get=async()=>{
    const res=await fetch(server.url+'/api/state',{headers:{cookie}})
    assert.equal(res.status,200)
    return state=await res.json()
  }
  const start=async()=>{
    server=await createStudio({dbPath,port:0})
    const home=await fetch(server.url)
    cookie=home.headers.get('set-cookie').split(';')[0]
    await home.body.cancel()
    return get()
  }
  const send=async(c,code)=>{
    const res=await fetch(server.url+(c.operation==='Studio'?'/api/studio':'/api/command'),{
      method:'POST',headers:{'Content-Type':'application/json',origin:server.url,cookie},body:JSON.stringify(c)})
    const body=await res.json(), seq=state.event_seq
    await get()
    if(code) {
      assert.equal(body.code,code,JSON.stringify(body))
      assert.equal(state.event_seq,seq)
    } else {
      assert.equal(body.status,'accepted',JSON.stringify(body))
      assert.equal(body.charged_minor,0)
    }
    return body
  }
  const edit=(area,input)=>command('Studio',null,null,{area,expected_version:state.studio.version,input})
  const act=(area,input,code)=>send(edit(area,input),code)
  const draft=async(request={})=>{
    await act('draft',{action:'plan',request:{sku_id,mode:'silent',...request}})
    return state.studio.drafts.at(-1)
  }
  const workflow=(op,extra={},code)=>{
    const batch=state.batches.at(-1)
    return send(command(op,batch,op==='PlanApproved'?null:batch.scopes[0],extra),code)
  }
  await start()
  return {send,edit,act,draft,workflow,get state(){return state},
    library:(action,extra)=>act('library',{action,...extra}),
    submit:(draft_id,target=1,code)=>act('submit',{draft_id,target},code),
    restart:async()=>{await server.close();return start()},
    integrity:()=>{const db=new DatabaseSync(dbPath,{readOnly:true})
      try{return db.prepare('PRAGMA integrity_check').get().integrity_check}finally{db.close()}}}
}

test('D09 · A10–11 合成双模板从导入、换品到复用同款展示，原稿可查',async t=>{
  const x=await run(t)
  const a='人物：两人\r\n台词：试试红色长袖上衣？\r\n动作：卷袖口\r\n'
  const b='镜头：展示内里和腹部贴片，保持静音。'
  const {template_id:opening_id}=await x.library('saveTemplate',{name:'合成 A',kind:'opening',text:a})
  const {template_id:display_id}=await x.library('saveTemplate',{name:'合成 B',kind:'display',text:b})
  const template={opening_id,display_id}
  const first=await x.draft({...template,mode:'template'})
  assert.ok(first.plan.issues.some(i=>i.code==='PERSON_MISSING'))
  assert.doesNotMatch(JSON.stringify(first.plan.segments),/红色|长袖|袖口|内里|贴片/)
  assert.match(first.plan.segments[0].outfit,/灰色无袖背心/)
  assert.deepEqual(first.plan.evidence_ids,[exterior])
  assert.ok(first.plan.gaps.some(s=>s.includes('贴片')))
  await x.submit(first.id,1,'STORY_BLOCKED')
  const second=await x.draft(template)
  assert.equal(second.plan.ready,true)
  assert.deepEqual(first.plan.segments[1],second.plan.segments[1])
  assert.ok(second.plan.segments.every(s=>!s.person&&s.audio==='mute'))
  assert.deepEqual(second.plan.segments.map(s=>s.references[0].slot),['A1','B1'])
  const lib=x.state.studio.library
  assert.equal(lib.assets.filter(a=>a.kind==='person').length,0)
  assert.deepEqual(lib.templates.slice(-2).map(t=>t.versions[0].text),[a,b])
  evidence('A10',{templates:lib.templates.slice(-2),evidence:lib.assets[0],changes:first.plan.changes,
    segments:first.plan.segments,gaps:first.plan.gaps})
  evidence('A11',{person_count:0,before:first.plan.segments,after:second.plan.segments})
})

test('D09 · A12 冲突不派单，单次例外绑定不可篡改的草稿，拒绝再次创建批次',async t=>{
  const x=await run(t)
  await x.library('saveTemplate',{template_id:'OPEN-1',locks:['opening']})
  const locked=x.state.studio.library.templates[0]
  const first=await x.draft({override:true})
  assert.equal(first.request.override,false)
  assert.ok(first.plan.conflicts.length)
  await x.submit(first.id,2,'STORY_BLOCKED')
  assert.equal(x.state.batches.length,1)
  const input={draft_id:first.id,action:'allow'}
  await x.act('draft',{...input,request:{sku_id:'TOP-BEIGE'}},'LOCK_SCOPE')
  const grant=x.edit('draft',input)
  const ok=await x.send(grant)
  assert.deepEqual(await x.send(grant),ok)
  const next=x.state.studio.drafts.at(-1)
  assert.ok(next.plan.ready)
  assert.deepEqual(next.approval.conflicts,first.plan.conflicts)
  await x.act('draft',input,'LOCK_SCOPE')
  await x.submit(next.id,2)
  await x.submit(next.id,2,'STORY_USED')
  assert.equal(x.state.batches.at(-1).scopes[0].works.length,0)
  const again=await x.draft()
  assert.ok(again.plan.conflicts.length)
  assert.deepEqual(x.state.studio.library.templates[0],locked)
  evidence('A12',{before:first.plan.conflicts,after:next.plan.exceptions,approval:next.approval,
    original_versions:locked.versions,next_conflict:again.plan.conflicts,batches_created:1,works_before_approval:0})
})

test('D09 · A13 低分停审、单次改稿、未审异款、人物连续与批准后素材退回',async t=>{
  const x=await run(t)
  const {asset_id:face}=await x.library('addAsset',{kind:'person',label:'测试人物组',source:'演练授权'})
  await x.library('reviewAsset',{asset_id:face,approved:true})
  const {asset_id:other}=await x.library('addAsset',{kind:'product',label:'另一款',source:'演练图',sku_id:'TOP-BEIGE'})
  const req={mode:'template',person_in_display:true}
  const low=await x.draft({...req,script:'全网第一，保证有效，快买！',max_rounds:1,auto_revise:true})
  assert.equal(low.plan.review.status,'limit')
  const issue=low.plan.review.rounds[0].issues[0]
  assert.ok(issue.quote && issue.suggestion)
  await x.submit(low.id,1,'STORY_BLOCKED')
  const wrong=await x.draft({...req,refs:[[exterior,face],[other,face]]})
  assert.ok(wrong.plan.review.passed)
  for(const code of ['SKU_MISMATCH','ASSET_UNREVIEWED']) assert.ok(wrong.plan.issues.some(i=>i.code===code&&i.segment_no===2))
  await x.submit(wrong.id,1,'STORY_BLOCKED')
  const valid=await x.draft(req)
  assert.ok(valid.plan.segments.every(s=>s.asset_ids.includes(face)))
  await x.submit(valid.id)
  await x.workflow('PlanApproved',{amount_minor:valid.plan.quote.amount_minor})
  await x.library('reviewAsset',{asset_id:face,approved:false})
  await x.workflow('Generate',{},'ASSET_WITHDRAWN')
  await x.library('reviewAsset',{asset_id:face,approved:true})
  await x.workflow('Generate')
  assert.equal(x.state.batches.at(-1).scopes[0].works[0].status,'wait')
  evidence('A13',{low:low.plan.review,wrong:wrong.plan.issues,revised:valid.plan.review,
    references:valid.plan.segments.map(s=>s.references),after_withdrawal:'ASSET_WITHDRAWN'})
})

test('D09 · A14 下架、价格、版本、真实持久层重启，双模型生成返工导出与历史冻结',async t=>{
  const x=await run(t)
  await x.act('models',{action:'configure',role:'writer',model_id:'text-plus',params:{temperature:1}})
  const original=await x.draft({durations:[7000,11000],models:[{model_id:'ty-fast'},{}]})
  assert.equal(original.plan.quote.amount_minor,197)
  await x.submit(original.id,2)
  await x.workflow('PlanApproved',{amount_minor:394})
  const snapshot=x.state.batches.at(-1).scopes[0].story
  await x.act('models',{action:'refresh',scenario:'removed'})
  const invalid=await x.draft({models:[{model_id:'ty-fast'},{}]})
  for(const code of ['MODEL_DURATION','MODEL_UNAVAILABLE']) assert.ok(invalid.plan.issues.some(i=>i.code===code))
  assert.equal(invalid.plan.quote.amount_minor,null)
  assert.equal(invalid.plan.segments[1].model_id,'ty-standard')
  await x.submit(invalid.id,1,'STORY_BLOCKED')
  const fixed=await x.draft({durations:[7000,11000],models:[{model_id:'ty-fast'},{model_id:'ty-pro'}]})
  assert.equal(fixed.plan.quote.amount_minor,272)
  const oldState=x.state
  assert.deepEqual(await x.restart(),oldState)
  assert.deepEqual(x.state.batches.at(-1).scopes[0].story,snapshot)
  await x.workflow('Generate')
  await x.workflow('ReviewDecided',{decision:'return',feedback:'颜色不一致',at_ms:18000},'FEEDBACK')
  await x.workflow('ReviewDecided',{decision:'return',feedback:'颜色不一致',at_ms:7000})
  const record=x.state.batches.at(-1).scopes[0].decisions[0]
  assert.equal(record.analysis.segment_no,2)
  await x.workflow('Generate')
  const approval=await x.workflow('ReviewDecided',{decision:'approve'})
  assert.equal(approval.released,1)
  await x.workflow('Claim',{count:1})
  await x.workflow('Finish')
  const {manifest}=await x.workflow('Export')
  assert.equal(manifest.estimate_minor,591)
  assert.equal(manifest.charged_minor,0)
  assert.deepEqual(manifest.items.map(w=>w.revision),[2,1])
  assert.deepEqual(manifest.references.map(s=>s.model_id),['ty-fast','ty-standard'])
  assert.deepEqual(manifest.items[0].segments.map(s=>s.duration_ms),[7000,11000])
  assert.ok(!JSON.stringify(manifest).includes('prompt'))
  const events=x.state.events.filter(e=>e.batch_id===manifest.batch_id)
  assert.ok(events.every(e=>e.payload.charged_minor===0))
  assert.equal(events.filter(e=>e.event_type==='PromptsReady').length,3)
  assert.ok(events.filter(e=>e.event_type==='SegmentReady').every(e=>e.payload.reference_asset_ids[0]===exterior))
  assert.equal(x.integrity(),'ok')
  evidence('A14',{historical:snapshot.plan.quote,removed:x.state.studio.models.items.map(m=>m.model_id),
    blocked:invalid.plan.issues,manual_replacement:fixed.plan.quote,approved_story:snapshot.plan,
    handoffs:events.filter(e=>['SegmentReady','EditReady','ReviewDecided'].includes(e.event_type)),manifest})
})

test('D09 · 旧库升级不改变 G1，长文本导入与并发保护，旧报价失效，单段自建款式贯通',async t=>{
  const x=await run(t,true)
  assert.deepEqual(Object.values(counts(x.state.batches[0].scopes)),[24,4,3,9])
  const old=x.state.batches[0]
  const stale=x.edit('models',{action:'refresh',scenario:'removed'})
  const text='试'.repeat(12000)
  await x.library('saveTemplate',{kind:'opening',name:'长文本',text})
  assert.equal(x.state.studio.library.templates.at(-1).versions[0].text,text)
  await x.send(stale,'STALE_VERSION')
  const product={sku_id:'CUSTOM-7',name:'旅行布袋',variant:'蓝色',source:'模拟测试'}
  await x.library('saveProduct',product)
  let plan=await x.draft({mode:'display',sku_id:product.sku_id})
  assert.ok(!plan.plan.ready)
  const {asset_id}=await x.library('addAsset',{kind:'product',sku_id:product.sku_id,label:'同款外观',source:'试拍'})
  await x.library('reviewAsset',{asset_id,approved:true})
  const req={mode:'display',sku_id:product.sku_id,durations:[8000]}
  plan=await x.draft(req)
  await x.submit(plan.id)
  await x.act('models',{action:'refresh',scenario:'price'})
  await x.workflow('PlanApproved',{amount_minor:138},'STALE_PLAN')
  plan=await x.draft(req)
  await x.submit(plan.id)
  await x.workflow('PlanApproved',{amount_minor:168})
  await x.workflow('Generate')
  await x.workflow('ReviewDecided',{decision:'approve'})
  const {manifest}=await x.workflow('Export')
  assert.equal(manifest.product,product.name)
  assert.equal(manifest.items[0].segments.length,1)
  assert.equal(manifest.items[0].segments[0].duration_ms,8000)
  assert.deepEqual(old,x.state.batches[0])
})
