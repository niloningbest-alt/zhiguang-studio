// C1 additive extension. Paths, download URLs and tokens never travel with an event.
import {checkEdit,requireC1 as check} from './c1.mjs'
export const fields=['account_id','batch_id','scope_id','sku_id','plan_version','work_id','revision','story_id']
export const binding=x=>Object.fromEntries(fields.map(k=>[k,x[k]]))
export function sameBinding(actual,expected,no) {
  const detail=no?'第 '+no+' 段':'本次任务'
  for(const k of fields){
    const stale=['plan_version','revision','story_id'].includes(k)
    check(expected?.[k]!=null && actual?.[k]===expected[k],stale?'STALE_VERSION':'SCOPE_MISMATCH',
      detail+'的'+({sku_id:'款式',work_id:'作品',scope_id:'审批范围',account_id:'账号',batch_id:'批次',revision:'修订',story_id:'分镜',plan_version:'方案版本'})[k]+'不符，请重新核对')
  }
}
export function validateEdit(e,ctx,plan,assets) {
  sameBinding(e,ctx)
  const p=e.payload, seg=p?.segments
  check(Array.isArray(seg),'SEGMENT_SET_INVALID','缺少片段清单')
  for(const [i,s] of plan.segments.entries()){
    const n=i+1
    check(seg[i]?.segment_no===n && s.segment_no===n,'SEGMENT_SET_INVALID','请核对第 '+n+' 段，缺片、重号或乱序')
    const r=seg[i],a=assets.find(x=>x.asset_id===r.asset_id)
    check(a&&a.kind==='raw'&&a.asset_id&&a.sha256&&a.bytes>0,'ASSET_NOT_LOCAL','第 '+n+' 段必须先登记本机原片，链接或模拟编号无效')
    sameBinding(a,ctx,n)
    check(a.segment_no===n,'SCOPE_MISMATCH','第 '+n+' 段绑定不符')
    check(r.audio===s.audio && r.duration_ms===a.duration_ms && r.music===false && r.captions===false,
      'ASSET_INVALID','第 '+n+' 段音画要求或时长不符')
  }
  check(p.shot_plan_version===ctx.plan_version,'STALE_VERSION','分镜已过期')
  check(seg.length===plan.segments.length,'SEGMENT_SET_INVALID','片段数与分镜不符')
  return checkEdit(e)
}
export const mediaName=a=>{check(/^[A-Za-z0-9_-]{1,90}$/.test(a.asset_id)&&['raw','cut','image'].includes(a.kind),'ASSET_NOT_LOCAL','请登记有效的本机文件');return a.asset_id+(a.kind==='image'?'.png':'.mp4')}
