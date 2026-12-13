import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {createStudio} from '../core/server.mjs'
import {catalog,command,counts,checkEdit,unit_minor} from '../contracts/c1.mjs'

test('A05–08 两款各十条，重复通过、退回重审、重启、模拟交付与撤回',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'zg-g1-'))
  const dbPath=join(dir,'run.sqlite')
  let app,cookie
  t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true})})
  async function open(){
    app=await createStudio({dbPath,port:0})
    const r=await fetch(app.url)
    assert.equal(r.status,200)
    cookie=r.headers.get('set-cookie').split(';')[0]
    assert.match(await r.text(),/织光 Studio/)
  }
  const get=async(path='/api/state')=>fetch(app.url+path,{headers:{cookie}})
  const read=async()=> (await get()).json()
  async function post(c){
    const res=await fetch(app.url+'/api/command',{method:'POST',
      headers:{cookie,Origin:app.url,'Content-Type':'application/json'},body:JSON.stringify(c)})
    const out=await res.json()
    assert.equal(out.status,res.ok?'accepted':'rejected')
    assert.notEqual(res.status,500)
    return out
  }
  const track=[]
  let b,a,z,state
  async function refresh(stage) {
    state=await read()
    b=state.batches.at(-1)
    ;[a,z]=b.scopes
    if(stage) track.push({stage,event_seq:state.event_seq,A:counts([a]),B:counts([z])})
  }
  async function run(op,s,extra,stage) {
    const r=await post(command(op,b,s,extra))
    assert.equal(r.status,'accepted',JSON.stringify(r))
    await refresh(stage)
    return r
  }
  await open()
  assert.equal((await fetch(app.url+'/api/state')).status,401)
  const items=catalog.slice(0,2).map(p=>({sku_id:p.sku_id,target:10}))
  await run('PlanProposed',null,{items,brief:'模拟演练 · 每款十条'},'等待确认')
  assert.deepEqual([a.works.length,z.works.length],[0,0])
  assert.equal(b.amount_minor,4560)
  assert.equal((await post(command('Generate',b,a))).code,'PLAN_REQUIRED')
  await run('PlanApproved',null,{amount_minor:b.amount_minor},'确认后每款一条')
  assert.deepEqual(Object.values(counts(b.scopes)),[0,2,0,18])
  await run('Generate',a)
  await run('Generate',z,null,'两款待审')
  const yes=command('ReviewDecided',b,a,{decision:'approve'})
  const stale=command('ReviewDecided',b,z,{decision:'approve'})
  const redo=command('ReviewDecided',b,z,{decision:'return',feedback:'领口颜色不符',at_ms:10300})
  const [r1,r2,r3]=await Promise.all([post(yes),post({...yes,command_id:crypto.randomUUID()}),post(redo)])
  const accepted=r1.status==='accepted'?r1:r2
  const winner={...yes,command_id:accepted.command_id}
  assert.equal(accepted.released,9)
  assert.equal((accepted===r1?r2:r1).code,'STALE_VERSION')
  assert.equal(r3.released,0)
  assert.deepEqual(await post(winner),accepted)
  assert.equal((await post({...winner,decision:'return'})).code,'COMMAND_CONFLICT')
  await refresh('甲通过，乙退回，甲重复批准')
  assert.equal(a.decisions.length,1)
  assert.equal(a.works.filter(w=>w.released && w.status==='queue').length,9)
  assert.equal(z.works.filter(w=>w.released).length,1)
  assert.deepEqual(Object.values(counts([z])),[0,1,0,9])
  const rework=state.events.find(e=>e.scope_id===z.scope_id && e.event_type==='ReworkRequested')
  assert.deepEqual([rework.to_role,rework.payload.feedback,rework.payload.at_ms],['director','领口颜色不符',10300])
  const claimed=(await run('Claim',a,{count:9},'仅甲续做')).claimed
  assert.deepEqual(claimed,a.works.slice(1).map(w=>w.work_id))
  await run('Generate',z,null,'乙第二版待审')
  assert.notEqual(stale.cut_asset_id,z.works[0].cut_asset_id)
  assert.equal(stale.work_id,z.works[0].work_id)
  assert.equal((await post(stale)).code,'STALE_VERSION')
  assert.equal((await post({...stale,command_id:crypto.randomUUID(),expected_version:z.version})).code,'STALE_CUT')
  assert.equal((await post(command('Claim',b,z,{count:1}))).code,'NOT_RELEASED')
  assert.equal((await get('/api/state?after='+state.event_seq)).status,204)
  const before=state
  await app.close()
  await open()
  await refresh('重启恢复')
  assert.deepEqual(state,before)
  assert.deepEqual(await post(winner),accepted)
  assert.equal(z.works[0].status,'wait')
  await run('Finish',a)
  const left=(await run('Export',a,null,'甲交付，不依赖乙重审')).manifest
  await run('ReviewDecided',z,{decision:'approve'},'乙重审通过')
  await run('Claim',z,{count:9})
  await run('Finish',z)
  const right=(await run('Export',z,null,'两款均已导出')).manifest
  assert.deepEqual([left.estimate_minor,right.estimate_minor],[unit_minor*10,unit_minor*11])
  for(const m of [left,right]){
    assert.equal(m.items.length,10)
    assert.equal(new Set(m.items.map(w=>w.work_id)).size,10)
    assert.ok(m.items.every(w=>w.cut_asset_id.startsWith('MOCK-') && w.segments.length===2))
    assert.deepEqual([m.simulated,m.charged_minor,m.published],[true,0,false])
  }
  assert.equal(right.items[0].revision,2)
  const original=a.decisions[0]
  const change=await run('Withdraw',a,null,'撤回登记变更，原批准保留')
  assert.deepEqual(a.decisions[0],original)
  assert.equal(a.changes[0].change_id,change.change_id)
  assert.ok(a.frozen && !z.frozen)
  assert.equal((await post(command('Export',b,a))).code,'FROZEN')
  const events=state.events.filter(e=>e.batch_id===b.batch_id)
  events.filter(e=>e.event_type==='EditReady').forEach(checkEdit)
  assert.ok(events.every(e=>e.payload.charged_minor===0 && e.plan_version===1))
  for(const s of [a,z]) assert.equal(events.filter(e=>e.event_type==='BatchReleased' && e.scope_id===s.scope_id).length,1)
  const db=new DatabaseSync(dbPath,{readOnly:true})
  try {
    assert.equal(db.prepare('SELECT count(*) n FROM events').get().n,state.event_seq)
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
  } finally {db.close()}
  if(process.env.ZG_EVIDENCE==='1') {
    const trace={track,approval:accepted,claimed,retry:'replayed',duplicate:'STALE_VERSION',
      reused_id:'COMMAND_CONFLICT',director:rework,versions:z.decisions,change:a.changes[0],
      release:events.filter(e=>e.event_type==='BatchReleased'),manifests:[left,right]}
    await writeFile(new URL('scenario.json',import.meta.url),JSON.stringify(trace,null,2)+'\n')
  }
})
