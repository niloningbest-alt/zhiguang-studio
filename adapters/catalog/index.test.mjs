import test from 'node:test'
import assert from 'node:assert/strict'
import { roles } from '../../contracts/c1.mjs'
import { initialModels, changeModels, quoteModels } from './index.mjs'

const shots=[
  {segment_no:1,duration_ms:10000,audio:'dialogue',asset_ids:['A1','A2']},
  {segment_no:2,duration_ms:11000,audio:'mute',asset_ids:['B1']}
]
const refresh=(m,scenario)=>changeModels(m,{action:'refresh',scenario})
const configure=(m,role,model_id,params)=>changeModels(m,{action:'configure',role,model_id,params})

test('D07 · 14 位角色单独保存参数，按 G1 节点合并模拟费用',()=>{
  const m=initialModels()
  const before=structuredClone(m.agents)
  assert.equal(Object.keys(before).length,14)
  const original=quoteModels(m,shots)
  assert.deepEqual(original.issues,[])
  assert.equal(original.amount_minor,228)
  assert.equal(original.charges.length,11)
  assert.ok(original.charges.every(c=>roles.includes(c.role)&&c.role!=='human'&&c.amount_minor>0))
  assert.equal(original.charges.reduce((s,c)=>s+c.amount_minor,0),228)
  configure(m,'writer','text-plus',{temperature:1.2})
  for(const [id,agent] of Object.entries(m.agents)) if(id!=='writer') assert.deepEqual(agent,before[id])
  assert.equal(original.agents.writer.params.temperature,0.7)
  assert.equal(original.agents.writer.model_id,'text-lite')
  assert.equal(quoteModels(m,shots).amount_minor,232)
  configure(m,'selection','vision-still',{detail:'fine'})
  configure(m,'vision','vision-still',{detail:'fine'})
  configure(m,'media','ty-image-plus',{resolution:'1080p'})
  const next=quoteModels(m,shots)
  assert.equal(next.amount_minor,229)
  assert.equal(next.agents.media.amount_minor,36)
  assert.ok(!next.charges.some(c=>['media','selection'].includes(c.agent)))
  assert.equal(next.agents.writer.params.temperature,1.2)
})

test('A14 · 下架保留历史快照，禁止自动替换。超时先改段或由人选型号',()=>{
  const m=initialModels()
  const original=quoteModels(m,shots)
  const history=structuredClone(original)
  refresh(m,'removed')
  assert.equal(m.revision,2)
  assert.ok(m.changes[0].includes('下架'))
  assert.ok(!m.items.some(i=>i.model_id==='ty-standard'))
  assert.equal(m.agents.video.model_id,'ty-standard')
  const absent=quoteModels(m,shots)
  assert.deepEqual(absent.issues.map(x=>x.code),['MODEL_UNAVAILABLE','MODEL_UNAVAILABLE'])
  assert.equal(absent.amount_minor,null)
  assert.deepEqual(absent.charges,[])
  const byShot=[{model_id:'ty-pro'},{model_id:'ty-fast'}]
  const short=quoteModels(m,shots,byShot)
  assert.equal(short.issues.length,1)
  assert.equal(short.issues[0].code,'MODEL_DURATION')
  assert.equal(short.issues[0].segment_no,2)
  assert.match(short.issues[0].message,/3–8 秒.*改选/)
  assert.equal(short.amount_minor,null)
  assert.equal(short.segments[1].model_id,'ty-fast')
  const fixed=quoteModels(m,[shots[0],{...shots[1],duration_ms:8000}],byShot)
  assert.deepEqual(fixed.issues,[])
  assert.equal(fixed.amount_minor,268)
  assert.equal(m.agents.video.model_id,'ty-standard')
  refresh(m,'price')
  assert.equal(quoteModels(m,shots).amount_minor,288)
  refresh(m,'base')
  assert.deepEqual(original,history)
  assert.equal(original.segments[1].amount_minor,90)
  assert.equal(original.agents.video.capabilities.max_ms,15000)
  assert.notEqual(original.agents.video.capabilities,m.items[0].capabilities)
})

test('A14 · 时长、声音、参考图、画幅、分辨率和未知价格逐项阻止提交',()=>{
  const m=initialModels()
  const fast=[{model_id:'ty-fast',params:{ratio:'16:9',resolution:'1080p'}}]
  const incompatible=quoteModels(m,[{...shots[0],asset_ids:['a','b','c']}],fast)
  assert.deepEqual(incompatible.issues.map(c=>c.code).sort(),
    ['MODEL_AUDIO','MODEL_DURATION','MODEL_RATIO','MODEL_REFS','MODEL_RESOLUTION'])
  assert.ok(incompatible.issues.every(c=>c.segment_no===1))
  for(const [model_id,code] of [['ty-pending','UNPRICED'],['text-plus','MODEL_CAPABILITY'],['other','MODEL_UNAVAILABLE']]) {
    const q=quoteModels(m,[shots[0]],[{model_id}])
    assert.equal(q.amount_minor,null)
    assert.equal(q.issues[0].code,code)
  }
  const q=quoteModels(m,[shots[0]],[{model_id:'ty-pro',params:{resolution:'1080p'}}])
  assert.equal(q.amount_minor,258)
  assert.equal(q.segments[0].amount_minor,210)
  assert.equal(q.segments[0].params.ratio,'9:16')
  assert.equal(m.agents.video.params.resolution,'720p')
  m.items.find(it=>it.model_id==='ty-standard').amount_minor=1.2
  assert.equal(quoteModels(m,shots).issues[0].code,'UNPRICED')
})

test('D07 · 能力不符、非目录输入和越权价格不能覆盖已保存偏好',()=>{
  const m=initialModels()
  const before=structuredClone(m)
  for(const [id,model,params,code] of [
    ['quality','vision-still',{},'MODEL_CAPABILITY'],
    ['writer','text-lite',{temperature:1.2},'MODEL_PARAMS'],
    ['writer','text-lite',{temperature:'0.5'},'MODEL_PARAMS'],
    ['video','ty-standard',{amount_minor:0},'MODEL_PARAMS'],
    ['video','ty-pending',{},'UNPRICED'],
    ['writer','ty-pro',{},'MODEL_CAPABILITY'],
    ['human','text-plus',{},'MODEL_ROLE']
  ]) assert.throws(()=>configure(m,id,model,params),{code})
  assert.throws(()=>refresh(m,'mock-url'),{code:'MODEL_SOURCE'})
  assert.throws(()=>changeModels(m,{action:'refresh',items:[]}),{code:'MODEL_SOURCE'})
  assert.throws(()=>quoteModels(m,[shots[1]]),{code:'SEGMENT_SET_INVALID'})
  for(const bad of [[{model_id:'ty-fast',amount_minor:1}],[{params:{price:1}}],[null],[{}, {}, {}]])
    assert.throws(()=>quoteModels(m,shots,bad),{code:'MODEL_PARAMS'})
  assert.deepEqual(m,before)
})
