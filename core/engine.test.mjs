import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, initialState } from './engine.mjs'
import { catalog, command, counts, unit_minor } from '../contracts/c1.mjs'

test('A09 放行不算领取，部分领取只改变相应位置',()=>{
  const state=initialState(),b=state.batches[0],s=b.scopes[0]
  const tally=()=>Object.values(counts(b.scopes))
  const run=(op,args)=>apply(state,command(op,b,s,args))
  assert.deepEqual(tally(),[24,4,3,9])
  assert.throws(()=>run('Claim',{count:1}),{code:'NOT_RELEASED'})
  assert.equal(run('ReviewDecided',{decision:'approve'}).released,9)
  assert.deepEqual(tally(),[25,4,2,9])
  assert.equal(run('Claim',{count:2}).claimed.length,2)
  assert.deepEqual(tally(),[25,6,2,7])
  assert.throws(()=>run('Claim',{count:8}),{code:'NOT_RELEASED'})
  run('Claim',{count:7})
  assert.deepEqual(tally(),[25,13,2,0])
  run('Finish')
  assert.deepEqual(tally(),[34,4,2,0])
  assert.equal(run('Export').manifest.items.length,10)
  assert.ok(state.events.every((e,i)=>e.event_seq===i+1 && e.payload.charged_minor===0))
})

test('暂停时可登记审批但不派发，恢复只放行一次',()=>{
  const state=initialState(),b=state.batches[0],s=b.scopes[0]
  const run=(op,args)=>apply(state,command(op,b,s,args))
  run('Pause')
  assert.equal(run('ReviewDecided',{decision:'approve'}).released,0)
  assert.throws(()=>run('Claim',{count:9}),{code:'PAUSED'})
  assert.equal(run('Resume').released,9)
  run('Pause')
  assert.equal(run('Resume').released,0)
  assert.equal(state.events.filter(e=>e.scope_id===s.scope_id && e.event_type==='BatchReleased').length,1)
})

test('抽审退回不混入批量完成，不覆盖通过的样片',()=>{
  const state=initialState(),b=state.batches[0],s=b.scopes[1]
  const run=(op,args)=>apply(state,command(op,b,s,args))
  const w=s.works.find(x=>x.status==='wait')
  run('ReviewDecided',{decision:'return',feedback:'领口颜色不符',at_ms:11200})
  assert.equal(w.revision,2)
  assert.equal(run('Finish').completed.length,2)
  assert.equal(w.status,'run')
  run('Generate')
  assert.throws(()=>run('Export'),{code:'INCOMPLETE'})
  assert.equal(run('ReviewDecided',{decision:'approve'}).released,0)
  const m=run('Export').manifest
  assert.equal(m.items.length,15)
  assert.equal(m.estimate_minor,16*unit_minor)
  assert.equal(m.items[12].revision,2)
})

test('单条目标无需补量，报价、范围和审批轮次严格校验',()=>{
  const state=initialState()
  apply(state,command('PlanProposed',null,null,{items:[{sku_id:catalog[0].sku_id,target:1}]}))
  const b=state.batches.at(-1),s=b.scopes[0]
  const run=(op,args)=>apply(state,command(op,b,s,args))
  assert.throws(()=>run('Generate'),{code:'PLAN_REQUIRED'})
  assert.throws(()=>apply(state,command('PlanApproved',b,null,{amount_minor:1})),{code:'PRICE_CHANGED'})
  assert.deepEqual(s.works,[])
  apply(state,command('PlanApproved',b,null,{amount_minor:b.amount_minor}))
  assert.throws(()=>run('Generate',{sku_id:catalog[1].sku_id}),{code:'SCOPE_MISMATCH'})
  assert.throws(()=>run('Generate',{plan_version:2}),{code:'STALE_PLAN'})
  run('Generate')
  for(const change of [{round:2},{cut_asset_id:'wrong'},{revision:2},{work_id:'wrong'}])
    assert.throws(()=>run('ReviewDecided',{decision:'approve',...change}),{code:'STALE_CUT'})
  assert.equal(run('ReviewDecided',{decision:'approve'}).released,0)
  assert.equal(run('Export').manifest.items.length,1)
})
