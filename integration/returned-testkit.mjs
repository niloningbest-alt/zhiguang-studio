import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {copyFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {command} from '../contracts/c1.mjs'
import {mediaName} from '../contracts/g3.mjs'

export const scope=x=>x.batches.at(-1).scopes[0]
export const work=x=>scope(x).works[0]
export const run=x=>scope(x).local?.runs.find(r=>r.revision===work(x).revision)
export const jobs=x=>x.budget?.jobs.filter(j=>j.work_id===work(x).work_id&&j.revision===work(x).revision)??[]
export const video=x=>jobs(x).find(j=>j.agent==='video')
export const raw=(r,n=1)=>r?.raw.find(a=>a.segment_no===n)
export const pathOf=(h,a)=>join(h.dir,mediaName(a))
export const bytes=(h,a)=>readFile(pathOf(h,a))
export const hash=buf=>createHash('sha256').update(buf).digest('hex')
export const intent=(x,op,extra={})=>command(op,x.batches.at(-1),scope(x),{
  work_id:work(x).work_id,revision:work(x).revision,confirm:true,...extra})
export const reviews=x=>x.events.filter(e=>e.work_id===work(x).work_id&&e.event_type==='ReviewRequested').length
export const stopped=h=>h.until(s=>['review','error','unknown'].includes(s.local.runs.at(-1).status),{waitForMedia:true})
export function accepted(result){
  assert.equal(result.status,'accepted',result.code+' '+result.message)
}
export async function review(h,amount_minor){
  accepted(await h.order('LocalSample',amount_minor===undefined?{}:{amount_minor}))
  const x=await stopped(h)
  assert.equal(run(x).status,'review',run(x).error?.message)
  return x
}
export async function back(h,x,at_ms=2100){
  accepted(await h.order('ReviewDecided',{decision:'return',round:work(x).revision,
    cut_asset_id:work(x).cut_asset_id,at_ms,feedback:'请更换这一段画面'}))
  const next=await h.state()
  assert.equal(work(next).revision,work(x).revision+1)
  assert.equal(scope(next).local.runs.at(-1).status,'returned')
  return next
}
export async function manual(h){
  const sku_id='VEST-GRAY'
  const a=await h.studio('original',{kind:'product',sku_id,label:'测试商品'},'original',await readFile(join(h.root,'product.png')))
  accepted(a)
  accepted(await h.studio('library',{action:'reviewAsset',asset_id:a.asset_id,approved:true}))
  await h.approve(await h.studio('draft',{action:'plan',request:{sku_id,mode:'display',
    opening_id:'OPEN-1',display_id:'SHOW-1',durations:[11000],refs:[[a.asset_id]]}}))
}
export const upload=(h,data)=>h.order('ImportRaw',{segment_no:1},'raw',data)
export function clip(h,key,filter){
  const file=join(h.root,key+'.mp4')
  execFileSync(process.env.FFMPEG_PATH||'ffmpeg',['-nostdin','-v','error','-f','lavfi','-i',
    'testsrc2=size=180x320:rate=25:duration=11','-vf',filter,'-c:v','libx264','-preset','ultrafast',file],{windowsHide:true})
  return file
}
export async function pair(h){
  await copyFile(join(h.root,'product.png'),join(h.root,'actor.png'))
  execFileSync(process.env.FFMPEG_PATH||'ffmpeg',['-nostdin','-v','error','-f','lavfi','-i',
    'testsrc2=size=180x320:rate=25:duration=10','-f','lavfi','-i','sine=frequency=440:duration=9.1',
    '-c:a','aac','-c:v','libx264','-preset','ultrafast',join(h.root,'dialogue.mp4')],{windowsHide:true})
  h.make('show',11)
  clip(h,'show2','hflip')
  await h.approve(await h.kit('pair'))
}
export async function intact(h,x,y){
  for(const r of scope(x).local.runs){
    assert.deepEqual(scope(y).local.runs.find(z=>z.revision===r.revision),r)
    for(const a of [...r.raw,r.cut])assert.equal(hash(await bytes(h,a)),a.sha256)
  }
  for(const j of x.budget.jobs)assert.deepEqual(y.budget.jobs.find(k=>k.request_id===j.request_id),j)
}
