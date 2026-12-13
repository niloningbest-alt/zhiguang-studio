import {randomUUID} from 'node:crypto'
import {version} from '../../contracts/c1.mjs'
import {binding,validateEdit} from '../../contracts/g3.mjs'
import {produce} from './files.mjs'
import {check,checkBinding,checkMedia,id,positive,shotBinding} from './validation.mjs'

export {registerImage,registerRaw} from './files.mjs'

export async function generateOffline({dir,ctx,shot,kind='video',render}) {
  check(typeof render==='function','MEDIA_RENDER_MISSING','请指定本机演练素材生成方法',shot?.segment_no)
  const input=structuredClone({ctx,shot,kind})
  return produce({dir,...input,source:'offline'},file=>render({file,...structuredClone(input)}))
}

// Input is the selected set of raw assets for one revision. D13 persists the
// registry. D12 will re-open each file and verify it again before cutting.
export function editReady({ctx,plan,assets,event_seq}) {
  check(plan?.ready===true && plan.review?.passed===true && !plan.issues?.length,
    'STORY_BLOCKED','请先通过分镜和素材评审')
  check(plan.product?.sku_id===ctx?.sku_id && plan.product?.account_id===ctx?.account_id,
    'SCOPE_MISMATCH','请核对本次分镜的账号和款式')
  check(Array.isArray(plan.segments) && plan.segments.length && Array.isArray(assets),
    'SEGMENT_SET_INVALID','请提供分镜及逐段原片登记清单')
  const slots=new Map(), used=new Set()
  for(const a of assets) {
    const n=a?.segment_no
    check(positive(n) && n<=plan.segments.length && !slots.has(n),
      'SEGMENT_SET_INVALID','段号无效或重复，请核对分镜',n)
    check(a.kind==='raw' && id(a.asset_id) && !a.asset_id.startsWith('MOCK-') &&
      positive(a.bytes) && typeof a.sha256==='string' && /^[a-f0-9]{64}$/.test(a.sha256),
      'ASSET_NOT_LOCAL','请先取回并登记本机原片，链接和模拟编号无效',n)
    checkBinding(a,ctx,n)
    check(!used.has(a.asset_id),'SEGMENT_SET_INVALID','原片编号重复，请核对段号',n)
    slots.set(n,a)
    used.add(a.asset_id)
  }
  const segments=plan.segments.map((s,i)=>{
    const n=i+1, a=slots.get(n)
    check(s?.segment_no===n && a,'SEGMENT_SET_INVALID','缺少原片或分镜顺序不符',n)
    const {asset_ids}=shotBinding(ctx,s)
    check(Array.isArray(a.asset_ids) && a.asset_ids.length===asset_ids.length &&
      asset_ids.every((v,i)=>v===a.asset_ids[i]),'SCOPE_MISMATCH','参考图与分镜不符，请核对引用顺序',n)
    checkMedia(a,s)
    return {segment_no:n,asset_id:a.asset_id,duration_ms:a.duration_ms,audio:s.audio,captions:false,music:false}
  })
  const payload={shot_plan_version:ctx.plan_version,segment_count:segments.length,segments,
    message:segments.length+' 段本机原片已按分镜顺序交给剪辑'}
  return validateEdit({...binding(ctx),event_id:'EDIT-'+randomUUID(),event_seq,contract_version:version,
    event_type:'EditReady',occurred_at:new Date().toISOString(),from_role:'media',to_role:'editing',payload},
    ctx,plan,assets)
}
