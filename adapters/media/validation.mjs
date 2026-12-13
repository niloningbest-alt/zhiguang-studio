import {binding, fields, sameBinding} from '../../contracts/g3.mjs'

export const id = x => typeof x==='string' && /^[a-zA-Z0-9_-]{1,90}$/.test(x)
export const positive = x => Number.isSafeInteger(x) && x>0
export class MediaError extends Error {}

export function check(ok,code,message,n) {
  if(ok) return
  if(positive(n)) throw Object.assign(new MediaError('第 '+n+' 段'+message),{code,segment_no:n})
  throw Object.assign(new MediaError(message),{code})
}

export function imageOwner(ctx,n) {
  // G2 people and scenes are account-scoped and deliberately have no SKU.
  check(id(ctx?.account_id) && (ctx.sku_id===null || id(ctx.sku_id)),'SCOPE_MISMATCH','请核对素材的账号和款式',n)
  return {account_id:ctx.account_id,sku_id:ctx.sku_id}
}

export function checkBinding(actual,ctx,n) {
  try { sameBinding(actual,ctx,n) }
  catch(error) { throw Object.assign(error,{segment_no:n}) }
}

export function shotBinding(ctx,s) {
  const n=s?.segment_no
  check(positive(n),'SEGMENT_SET_INVALID','请核对分镜段号')
  check(fields.every(k=>['revision','plan_version'].includes(k)?positive(ctx?.[k]):id(ctx?.[k])),
    'SCOPE_MISMATCH','的审批信息不完整，请核对作品和版本',n)
  check(positive(s.duration_ms) && ['mute','dialogue'].includes(s.audio) && !s.music && !s.captions,
    'ASSET_INVALID','请核对分镜时长与音画要求',n)
  const ids=s.asset_ids, refs=s.references
  check(Array.isArray(ids) && ids.length && ids.every(id) && new Set(ids).size===ids.length &&
    Array.isArray(refs) && refs.length===ids.length,'ASSET_MISSING','请补齐该款审核通过的参考图，移除重复图',n)
  for(const [i,r] of refs.entries()) {
    check(r?.asset_id===ids[i] && r.approved===true,'ASSET_UNREVIEWED','请按分镜顺序核对参考图及审核结果',n)
    const shared=['scene','person'].includes(r.kind)
    check((r.account_id===undefined || r.account_id===ctx.account_id) &&
      (shared ? r.sku_id===null : ['product','detail'].includes(r.kind) && r.sku_id===ctx.sku_id),
      'SCOPE_MISMATCH','参考图与本次账号或款式不符',n)
  }
  check(refs.some(r=>r.kind==='product' && r.generated===false),
    'ASSET_MISSING','缺少本款已审核实物外观图，请补图',n)
  check(Boolean(s.person)===refs.some(r=>r.kind==='person'),'ASSET_MISSING','请核对出镜人物和已审核人物图',n)
  return {...binding(ctx),segment_no:n,asset_ids:[...ids]}
}

export function checkMedia(media,shot) {
  const n=shot?.segment_no
  check(positive(media.width) && positive(media.height) && media.width*media.height<=16777216,
    'ASSET_INVALID','图像尺寸无效或超出本机解码范围',n)
  if(!shot) return
  check(positive(media.duration_ms) && Math.abs(media.duration_ms-shot.duration_ms)<=100,
    'ASSET_INVALID','视频轨时长与分镜相差超过 100 毫秒，请核对原片',n)
  check(typeof media.has_audio==='boolean' && (shot.audio!=='dialogue' || media.has_audio),
    'ASSET_INVALID','请核对音轨，带对白的原片必须有声音',n)
}
