import {createHash} from 'node:crypto'
import {readFileSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {ACCOUNT,requireC1 as guard} from '../contracts/c1.mjs'
import {mediaName,binding} from '../contracts/g3.mjs'
import {changeLibrary} from '../catalog/index.mjs'
import {quoteModels} from '../adapters/catalog/index.mjs'
import {checkBindings,assertReady} from './studio.mjs'
import {apply,emit} from './engine.mjs'

export const presets={
  pair:{mode:'template',durations:[10000,11000],files:['dialogue','show'],models:['ty-standard','ty-standard']},
  silent:{mode:'silent',durations:[7000,11000],files:['silent','product'],models:['ty-fast','ty-pro']},
  single:{mode:'display',durations:[11000],files:['product'],models:['ty-standard']}
}
const lines='这件深灰色背心，你会怎么搭？我喜欢配一条米白色的长裤。再戴一对小金耳环，就可以出门啦。'
export function installImages(state,c,assets){
  const {studio}=state,lib=studio.library
  guard(c.expected_version===studio.version,'STALE_VERSION','资料已变更，请刷新核对')
  guard(assets?.length && assets.every(a=>a.kind==='image'&&a.account_id===ACCOUNT),'ASSET_NOT_LOCAL','缺少本机原图')
  if(c.area==='original'){
    const {kind,label,sku_id,aspect}=c.input
    const info=changeLibrary(lib,{action:'addAsset',kind,label,sku_id,aspect,source:'本机导入 · 待核对原件'})
    const ref=lib.assets.at(-1)
    guard(assets[0].sku_id===ref.sku_id,'SCOPE_MISMATCH','原图款式不符')
    ref.original=assets[0]
    studio.version++
    studio.resources++
    emit(state,null,null,null,{event_type:'StudioChanged',from_role:'human',to_role:'media',
      payload:{command_id:c.command_id,message:'原图已登记，请到参考图中审核',asset_id:ref.asset_id}})
    return {...info,status:'accepted',command_id:c.command_id,event_seq:state.event_seq}
  }
  const {preset,confirm,sku_id}=c.input, pair=preset==='pair'
  const spec=Object.hasOwn(presets,preset)&&presets[preset]
  guard(confirm===true && spec && sku_id==='VEST-GRAY' && assets.length===(pair?2:1),
    'BAD_STORY','请确认本机测试款式、参考图和使用范围')
  const product=lib.products.find(p=>p.sku_id===sku_id)
  guard(product?.version===1&&product.name==='灰色无袖背心','SCOPE_MISMATCH','示例款式已修改，请使用匹配本款的原图与原片')
  guard(['OPEN-1','SHOW-1'].every(id=>lib.templates.find(t=>t.id===id)?.versions.length===1),
    'STALE_PLAN','示例模板已经更新，请使用自选素材与原片')
  const ids=assets.map((a,i)=>{
    const info=changeLibrary(lib,{action:'addAsset',kind:i?'person':'product',sku_id:i?null:sku_id,
      label:i?'动画模特 · 窗边':'灰色无袖背心 · 合成样品',generated:true,source:'本机动画测试 · 非实物证据'})
    const ref=lib.assets.at(-1)
    Object.assign(ref,{original:a,test_only:true,approved:true,status:'approved',review_id:c.command_id})
    return info.asset_id
  })
  // A synthetic catalogue for the test plan only. Never mark a drawing as product evidence in the owner library.
  const mock=structuredClone(lib)
  mock.assets=mock.assets.filter(a=>ids.includes(a.asset_id)).map(a=>({...a,test_only:false,generated:false}))
  mock.facts=[]
  const choices=c.input.models??['','']
  guard(Array.isArray(choices)&&choices.length===2&&choices.every(m=>typeof m==='string'&&m.length<=90),
    'BAD_MODEL','请核对开场和展示型号')
  const request={sku_id,mode:spec.mode,opening_id:'OPEN-1',display_id:'SHOW-1',durations:spec.durations,
    models:spec.models.map((base,n)=>({model_id:choices[spec.mode==='display'?1:n]||base,params:{ratio:'9:16',resolution:'720p'}})),
    refs:spec.files.map(()=>ids),person_in_display:pair,script:pair?lines:''}
  studio.library=mock
  const r=apply(state,{...c,area:'draft',input:{action:'plan',request}})
  studio.library=lib
  const draft=studio.drafts.at(-1)
  draft.kit=preset
  draft.test_approval=c.command_id
  draft.plan.changes.push('本机动画测试，人物和款式图仅供核对合成片，不作商品证据。')
  return r
}

export function context(b,s,w=s.works[0]){
  return binding({account_id:ACCOUNT,batch_id:b.batch_id,scope_id:s.scope_id,sku_id:s.sku_id,
    plan_version:b.plan_version,work_id:w.work_id,revision:w.revision,story_id:s.story.id})
}

// The revision is a refresh counter. Keep all prices, configurations and capabilities in the comparison.
export function sameTerms({revision:ignored,...live},{revision:previous,...approved}){
  return isDeepStrictEqual(live,approved)
}
export function verifyOriginals(dir,state,b,s,approved=s.story?.plan.quote){
  const story=s.story, plan=story?.plan
  guard(story&&b.approved&&b.approval?.amount_minor===b.amount_minor&&story.account_id===state.account_id&&
    plan.product.sku_id===s.sku_id&&plan.product.account_id===ACCOUNT&&b.amount_minor===plan.quote.amount_minor*s.target,
    'PLAN_REQUIRED','请重新核对方案、款式和审批范围')
  const record=state.studio.drafts.find(d=>d.id===story.id&&d.batch_id===b.batch_id)
  guard(record && isDeepStrictEqual(record.plan,plan)&&record.kit===story.kit,'STALE_PLAN','分镜与原批准记录不符')
  assertReady(plan)
  checkBindings(state.studio,story)
  const current=quoteModels(state.studio.models,plan.segments,plan.quote.segments.map(({model_id,params})=>({model_id,params})))
  guard(!current.issues.length,'MODEL_UNAVAILABLE','模型已下架或参数不兼容，请改选后重新核价')
  if(approved)guard(sameTerms(current,approved),'PRICE_CHANGED','模型目录或报价已变更，请重新评审并核价')
  for(const shot of plan.segments)for(const id of shot.asset_ids){
    const ref=state.studio.library.assets.find(a=>a.asset_id===id),a=ref?.original
    let valid=false
    if(a?.kind==='image'&&a.account_id===ACCOUNT&&a.sku_id===ref.sku_id&&!!story.kit===!!ref.test_only){
      const file=join(dir,mediaName(a))
      try{valid=statSync(file).size===a.bytes&&createHash('sha256').update(readFileSync(file)).digest('hex')===a.sha256}catch{}
    }
    guard(valid,'ASSET_NOT_LOCAL','第 '+shot.segment_no+' 段 '+id+' 缺合格原件。缩略图或模拟编号不能送剪，请登记原图并重新审核分镜')
  }
  return current
}
