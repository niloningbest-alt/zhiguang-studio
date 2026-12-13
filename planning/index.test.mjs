import test from 'node:test'
import assert from 'node:assert/strict'
import { initialLibrary, changeLibrary } from '../catalog/index.mjs'
import { initialModels, changeModels } from '../adapters/catalog/index.mjs'
import { planStory } from './index.mjs'

const sku_id='VEST-GRAY', exterior='EX-'+sku_id
function setup() {
  const library=initialLibrary(), models=initialModels()
  const edit=(action,value)=>changeLibrary(library,{action,...value})
  const add=(kind,extra={},approve=true)=>{
    const {asset_id}=edit('addAsset',{kind,label:'演练图',source:'试拍',...extra})
    if(approve) edit('reviewAsset',{asset_id,approved:true})
    return asset_id
  }
  const story=options=>planStory(library,models,{sku_id,mode:'silent',...options})
  return {library,models,edit,add,story}
}
function blocked(plan,code,segment_no) {
  assert.equal(plan.ready,false)
  assert.ok(plan.issues.some(i=>i.code===code&&(!segment_no||segment_no===i.segment_no)),
    '应拦截 '+code+'，实际 '+JSON.stringify(plan.issues))
}

test('A10–11 换品后重写开头与穿搭，缺事实改镜，空人物库切无人后原展示与引用不变',()=>{
  const {library,story}=setup()
  const before=structuredClone(library)
  const origin=story({mode:'template'})
  blocked(origin,'PERSON_MISSING',1)
  assert.match(origin.segments[0].outfit,/灰色无袖背心/)
  assert.doesNotMatch(JSON.stringify(origin.segments),/红色|长袖|贴片|内里/)
  const next=story()
  assert.ok(next.ready)
  assert.ok(next.gaps.some(g=>g.includes('贴片')))
  assert.deepEqual(next.segments[1],origin.segments[1])
  assert.doesNotMatch(JSON.stringify(next.segments),/夫妻|对白|丈夫|妻子/)
  assert.deepEqual(next.segments.map(s=>[s.start_ms,s.end_ms,s.references[0].slot]),[[0,10000,'A1'],[10000,21000,'B1']])
  assert.equal(next.quote.amount_minor,228)
  assert.deepEqual(next.evidence_ids,[exterior])
  assert.deepEqual(library,before)
  const only=story({mode:'display',durations:[8000]})
  assert.ok(only.ready)
  assert.equal(only.segments.length,1)
  assert.equal(only.segments[0].references[0].slot,'A1')
  assert.equal(only.duration_ms,8000)
  assert.equal(only.segments[0].audio,'mute')
  assert.equal(only.quote.amount_minor,138)
})

test('A12 锁定内容抵御文本绕过与自动改稿，临时授权只改副本且不能越过事实审核',()=>{
  const {library,edit,story}=setup()
  edit('saveTemplate',{template_id:'OPEN-1',text:'人物：无人\n镜头：阳光下拍摄商品全貌',locks:['opening']})
  const unchanged=structuredClone(library)
  const options={mode:'template',script:'在窗前展示完整商品'}
  const blockedPlan=story(options)
  blocked(blockedPlan,'LOCK_CONFLICT')
  const once=story({...options,override:true})
  assert.ok(once.ready)
  assert.deepEqual(once.exceptions,blockedPlan.conflicts)
  assert.equal(once.segments[0].text,options.script)
  blocked(story(options),'LOCK_CONFLICT')
  blocked(story({...options,script:'贴片完整特写',override:true}),'SCRIPT_REVIEW',1)
  assert.deepEqual(library,unchanged)
  edit('saveTemplate',{template_id:'OPEN-1',text:'人物：无人\n镜头：全网第一保证有效'})
  const auto=story({mode:'template',auto_revise:true})
  blocked(auto,'LOCK_CONFLICT')
  assert.equal(auto.review.rounds.length,1)
})

test('A13 分项权重、具体问题和改法，轮次限制，修订后复审，硬伤不靠调低门槛放行',()=>{
  const {story}=setup()
  const script='全网第一，保证有效，快买！'
  const bad=story({script,max_rounds:1,auto_revise:true})
  blocked(bad,'SCRIPT_REVIEW',1)
  assert.equal(bad.review.status,'limit')
  assert.equal(bad.review.rounds.length,1)
  const first=bad.review.rounds[0]
  assert.equal(first.criteria.length,7)
  assert.ok(first.score<75)
  assert.equal(first.issues[0].quote,script)
  assert.match(first.issues[0].suggestion,/灰色无袖背心/)
  const revised=story({script,auto_revise:true,max_rounds:2})
  assert.ok(revised.ready)
  assert.equal(revised.review.rounds.length,2)
  assert.deepEqual(revised.review.rounds[0],first)
  assert.ok(revised.review.score>first.score)
  assert.doesNotMatch(revised.segments[0].prompt,/保证|第一/)
  const low=story({script,threshold:0,weights:[0,0,0,100,0,0,0]})
  blocked(low,'SCRIPT_REVIEW')
  assert.equal(low.review.score,0)
  for(const script of ['推近腹部贴片','拍清红色长袖','夫妻对白：今天就穿这件','快买'])
    blocked(story({script}),'SCRIPT_REVIEW',1)
  assert.throws(()=>story({max_rounds:0}),{code:'BAD_STORY'})
  assert.throws(()=>story({weights:Array(7).fill(0)}),{code:'BAD_STORY'})
})

test('A13 异款、待审核、跨账号、无实物、缺图均不能进入模拟生成',()=>{
  const {library,story,add}=setup()
  const foreign=add('product',{sku_id:'TOP-BEIGE'},false)
  const attempt=ids=>story({refs:[[exterior],ids]})
  const bad=attempt([foreign])
  assert.ok(bad.review.passed)
  blocked(bad,'SKU_MISMATCH',2)
  blocked(bad,'ASSET_UNREVIEWED',2)
  assert.deepEqual(bad.segments[1].references,[])
  assert.equal(bad.segments[1].prompt,'')
  const generated=add('product',{sku_id,generated:true})
  blocked(attempt([generated]),'EXTERIOR_MISSING',2)
  blocked(attempt([]),'EXTERIOR_MISSING',2)
  blocked(attempt([exterior,exterior]),'ASSET_DUPLICATE',2)
  library.assets.at(-1).account_id='AC-02'
  blocked(attempt([generated]),'ASSET_MISSING',2)
})

test('A13 同人同景复用，拒绝同账号的另一组人物或场景，不复制图片数据',()=>{
  const {add,story}=setup()
  const person=add('person',{data_url:'data:image/jpeg;base64,/9j/QUJD'})
  const input={mode:'template',person_in_display:true}
  const good=story(input)
  assert.ok(good.ready)
  assert.doesNotMatch(JSON.stringify(good),/data:image/)
  assert.ok(good.segments.every(s=>s.asset_ids.includes(person)))
  assert.equal(good.segments[0].outfit,good.segments[1].outfit)
  assert.deepEqual(good.segments.map(s=>s.audio),['dialogue','mute'])
  const other=add('person'),scene=add('scene')
  const bad=story({...input,refs:[[exterior,person,scene],[exterior,other]]})
  blocked(bad,'PERSON_MISMATCH',2)
  blocked(bad,'SCENE_MISMATCH',2)
  blocked(story({refs:[[exterior,person],[exterior]]}),'PERSON_UNEXPECTED',1)
  const fixed=story({...input,refs:[[exterior,person,scene],[exterior,person,scene]]})
  assert.ok(fixed.ready)
  assert.equal(fixed.segments[1].references[1].slot,'B2')
})

test('A13 手动改写要求细节时，证据必须在使用该细节的镜头中，撤回审核后不能再用',()=>{
  const {add,edit,story}=setup()
  const asset_id=add('detail',{sku_id,aspect:'patch'})
  const script='镜头停在贴片位置'
  const both=[exterior,asset_id]
  blocked(story({script,refs:[both,both]}),'SCRIPT_REVIEW',1)
  edit('saveFact',{sku_id,aspect:'patch',text:'贴片位置',evidence_id:asset_id})
  blocked(story({script,refs:[[exterior],both]}),'SCRIPT_REVIEW',1)
  const approved=story({script,refs:[both,[exterior]]})
  assert.ok(approved.ready)
  assert.ok(approved.segments[0].evidence_ids.includes(asset_id))
  assert.ok(!approved.segments[1].evidence_ids.includes(asset_id))
  edit('reviewAsset',{asset_id,approved:false})
  blocked(story({script,refs:[both,[exterior]]}),'ASSET_UNREVIEWED',1)
  assert.ok(approved.ready)
})

test('A14 创意方向与模型提示词，按段计价，旧配置与新目录隔离',()=>{
  const {models,story,add}=setup()
  add('person')
  const options={mode:'ai',idea:'周末出行',durations:[10000,8000],models:[
    {model_id:'ty-pro',params:{resolution:'1080p'}},{model_id:'ty-fast'}]}
  const variants=[0,1,2].map(variation=>story({...options,variation}))
  assert.ok(variants.every(p=>p.ready))
  assert.equal(new Set(variants.map(p=>p.segments[0].text)).size,3)
  const [first]=variants
  assert.match(first.segments[0].prompt,/专业.*1080p/)
  assert.match(first.segments[1].prompt,/单镜头/)
  assert.equal(first.quote.amount_minor,48+165+45+55)
  const original=story()
  const old=structuredClone(original)
  changeModels(models,{action:'refresh',scenario:'removed'})
  blocked(story(),'MODEL_UNAVAILABLE',1)
  blocked(story({...options,durations:[10000,11000]}),'MODEL_DURATION',2)
  assert.deepEqual(original,old)
  assert.ok(story(options).ready)
  blocked(story({mode:'display',models:[{model_id:'ty-pending'}]}),'UNPRICED',1)
})
