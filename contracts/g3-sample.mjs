import {readFileSync} from 'node:fs'
import {binding} from './g3.mjs'
// A14 is a structural example. These IDs are not files or approvals.
export function sample(){
  const a=JSON.parse(readFileSync(new URL('../evidence/D09/A14/2e82bf3/A14.json',import.meta.url)))
  const plan=a.approved_story,ctx=binding({...a.handoffs[0],story_id:a.handoffs[0].payload.story_id})
  const assets=plan.segments.map(s=>({...ctx,kind:'raw',asset_id:'RAW-'+s.segment_no,segment_no:s.segment_no,
    duration_ms:s.duration_ms,has_audio:false,bytes:1234,sha256:'a'.repeat(64),source:'fixture'}))
  const edit={...ctx,event_id:'E-1',event_seq:1,contract_version:'C1',event_type:'EditReady',
    occurred_at:'2026-12-13T10:00:00Z',from_role:'media',to_role:'editing',
    payload:{segment_count:2,shot_plan_version:1,segments:assets.map(({segment_no,asset_id,duration_ms})=>({
      segment_no,asset_id,duration_ms,audio:'mute',captions:false,music:false}))}}
  const bad=structuredClone(assets)
  bad[1].sku_id='TOP-BEIGE'
  return {ctx,plan,assets,edit,bad}
}
