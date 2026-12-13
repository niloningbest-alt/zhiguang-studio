import test from 'node:test'
import assert from 'node:assert/strict'
import { initialLibrary, adaptTemplates, changeLibrary } from './index.mjs'

const sku_id='VEST-GRAY'
const prepare=()=>{
  const lib=initialLibrary()
  const update=(action,input)=>changeLibrary(lib,{action,...input})
  const plan=opts=>adaptTemplates(lib,{sku_id,...opts})
  return {lib,update,plan}
}

test('A10 导入两份合成 TXT，仅按外观换品，资料不够时改镜头，保留换行与原稿',()=>{
  const {lib,update,plan}=prepare()
  const a='  人物：夫妻\r\n台词：要穿红色长袖套装吗？\r\n穿搭：红色长袖\r\n动作：抬起袖口\r\n'
  const b='图 1，推近内里和贴片。'
  const opening_id=update('saveTemplate',{kind:'opening',name:'合成 A',text:a}).template_id
  const display_id=update('saveTemplate',{kind:'display',name:'合成 B',text:b}).template_id
  const snapshot=structuredClone(lib)
  const draft=plan({opening_id,display_id})
  assert.doesNotMatch(JSON.stringify(draft.segments),/红色|长袖|袖口|贴片|内里|套装/)
  assert.match(draft.segments[0].outfit,/灰色无袖背心/)
  assert.match(draft.segments[0].text,/灰色无袖背心/)
  assert.match(draft.gaps.join(),/内里.*贴片/)
  assert.deepEqual(draft.evidence_ids,['EX-VEST-GRAY'])
  assert.deepEqual(draft.segments.map(s=>s.asset_ids),[['EX-VEST-GRAY'],['EX-VEST-GRAY']])
  assert.deepEqual(lib.templates.slice(-2).map(t=>t.versions[0].text),[a,b])
  assert.deepEqual(lib,snapshot)
})

test('A10 待核实卖点不入稿，审核同款实物后可写，撤销审核即停用，生成图不能反证',()=>{
  const {update,plan}=prepare()
  const input={sku_id,kind:'detail',aspect:'patch',label:'局部',source:'商家实拍'}
  const evidence_id=update('addAsset',input).asset_id
  const fact={sku_id,text:'外侧贴片',aspect:'patch'}
  const {fact_id}=update('saveFact',fact)
  const save=()=>update('saveFact',{...fact,fact_id,evidence_id})
  assert.throws(save,{code:'EVIDENCE_MISMATCH'})
  update('reviewAsset',{asset_id:evidence_id,approved:true})
  assert.throws(()=>update('saveFact',{...fact,sku_id:'TOP-BEIGE',evidence_id}),{code:'EVIDENCE_MISMATCH'})
  assert.throws(()=>update('saveFact',{...fact,text:'贴片加绒',evidence_id}),{code:'EVIDENCE_MISMATCH'})
  save()
  const show=()=>plan({mode:'display'}).segments[0]
  assert.equal(show().selling_points[0].evidence_id,evidence_id)
  assert.ok(show().asset_ids.includes(evidence_id))
  update('reviewAsset',{asset_id:evidence_id,approved:false})
  assert.deepEqual(show().selling_points,[])
  const generated=update('addAsset',{...input,generated:true}).asset_id
  update('reviewAsset',{asset_id:generated,approved:true})
  assert.throws(()=>update('saveFact',{...fact,evidence_id:generated}),{code:'EVIDENCE_MISMATCH'})
})

test('A11 空人物库可改无人开头，复用同款展示与素材；单段重新编号',()=>{
  const {lib,plan}=prepare()
  const before=plan({mode:'template'}), after=plan({mode:'silent'})
  assert.ok(before.segments[0].person)
  assert.deepEqual(before.segments[1],after.segments[1])
  assert.ok(after.segments.every(s=>!s.person&&s.audio==='mute'&&!s.captions&&!s.music))
  assert.doesNotMatch(JSON.stringify(after.segments),/夫妻|对白|丈夫|妻子/)
  assert.equal(lib.assets.filter(a=>a.kind==='person').length,0)
  const one=plan({mode:'display',durations:[6000]}).segments
  assert.deepEqual(one,[{...before.segments[1],segment_no:1,duration_ms:6000}])
  const swap=plan({mode:'silent',sku_id:'SOCK-WHITE'})
  assert.ok(swap.segments.every(s=>s.asset_ids.join()==='EX-SOCK-WHITE'))
  assert.doesNotMatch(JSON.stringify(swap.segments),/背心/)
})

test('A12 临时改写先报冲突，覆盖只影响副本；版本恢复追加新稿',()=>{
  const {lib,update,plan}=prepare()
  const t=lib.templates[0]
  const original=structuredClone(t.versions[0])
  update('saveTemplate',{template_id:t.id,locks:['opening','duration','scene']})
  const snapshot=structuredClone(lib)
  const input={mode:'custom',idea:'周末出行怎么搭？',scene:'玄关',durations:[8000,11000]}
  const blocked=plan(input), allowed=plan({...input,override:true})
  assert.equal(blocked.conflicts.length,3)
  assert.deepEqual(allowed.exceptions,blocked.conflicts)
  assert.deepEqual(allowed.conflicts,[])
  assert.equal(allowed.segments[0].text,input.idea)
  assert.equal(allowed.segments[0].scene,input.scene)
  assert.deepEqual(lib,snapshot)
  assert.ok(plan({mode:'display'}).conflicts.length)
  update('saveTemplate',{template_id:t.id,text:'新的情节'})
  update('restoreTemplate',{template_id:t.id,version:1})
  assert.deepEqual(t.versions[0],original)
  assert.deepEqual(t.versions[3],{...original,version:4})
  assert.equal(t.versions[2].text,'新的情节')
})

test('A12 已锁定但与实物相容的展示不阻止换开头，锁定项遇无证据细节要拦截',()=>{
  const {update,plan}=prepare()
  update('saveTemplate',{template_id:'SHOW-1',locks:['display']})
  assert.ok(plan({mode:'silent'}).conflicts.length)
  update('saveTemplate',{template_id:'SHOW-1',text:'镜头：拍摄完整轮廓'})
  assert.deepEqual(plan({mode:'silent'}).conflicts,[])
})

test('A13 只有已审核人物自动跨段复用。保留手动错图供审核拦截',()=>{
  const {update,plan}=prepare()
  const {asset_id}=update('addAsset',{kind:'person',source:'试拍',label:'人物一'})
  const input={mode:'template',person_in_display:true}
  assert.ok(plan(input).segments.every(s=>!s.asset_ids.includes(asset_id)))
  update('reviewAsset',{asset_id,approved:true})
  assert.ok(plan(input).segments.every(s=>s.asset_ids.includes(asset_id)))
  const refs=[[],['EX-SOCK-WHITE']]
  assert.deepEqual(plan({...input,refs}).segments.map(s=>s.asset_ids),refs)
})

test('同商品不同款分别建档，不接受跨账号、伪证据与错误模板字段',()=>{
  const {lib,update,plan}=prepare()
  const p={sku_id:'C1',name:'外套',variant:'灰色',source:'手动',product_id:'L1'}
  update('saveProduct',p)
  update('saveProduct',{...p,sku_id:'C2',variant:'黑色'})
  assert.throws(()=>update('saveProduct',{...p,variant:'粉色'}))
  assert.deepEqual(plan({sku_id:p.sku_id,mode:'silent'}).segments[0].asset_ids,[])
  assert.throws(()=>update('addAsset',{kind:'product',sku_id,label:'伪造',source:'未知',data_url:'data:text/html;base64,test'}))
  assert.throws(()=>update('saveTemplate',{template_id:'OPEN-1',locks:['__proto__']}))
  assert.throws(()=>update('saveTemplate',{template_id:'OPEN-1',text:'   '}))
  lib.products[0].account_id='OTHER'
  assert.throws(()=>plan({}),{code:'SCOPE_MISMATCH'})
})
