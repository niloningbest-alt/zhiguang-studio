import test from 'node:test'
import assert from 'node:assert/strict'
import {checkCommand, checkEdit, roles, unit_minor} from '../contracts/c1.mjs'
import examples from '../contracts/examples.json' with {type:'json'}
import {assembleSegments, simulate} from './mock.mjs'

const input = {...examples.edit,work_id:'W-1001-01-003'}
const step = (result,type) => result.steps.find(s => s.event_type === type)
const arrivals = result => result.steps.filter(s => s.event_type === 'CallUpdated').map(s => s.payload.receipt)
const cost = result => result.steps.reduce((sum,s) => sum + s.payload.amount_minor,0)

test('A05 原样回放同一批次与作品，模拟费用逐角色合计 228 分，实扣为零', () => {
  const result = simulate(input)
  const replay = simulate(JSON.parse(JSON.stringify(input)))
  assert.deepEqual(replay,result)
  assert.match(result.cut_asset_id,/^MOCK-CUT-W-1001-01-003-R1-/)
  const team = new Set()
  const byRole = {}
  for (const {from_role,to_role,payload:p} of result.steps) {
    team.add(from_role)
    team.add(to_role)
    assert.ok(p.message.trim() && p.simulated)
    assert.equal(p.currency,'CNY')
    assert.equal(p.charged_minor,0)
    assert.ok(Number.isSafeInteger(p.amount_minor) && p.amount_minor >= 0)
    assert.ok(Number.isSafeInteger(p.duration_ms) && p.duration_ms > 0)
    byRole[from_role] = (byRole[from_role] ?? 0) + p.amount_minor
  }
  assert.deepEqual(team,new Set(roles))
  assert.deepEqual(byRole,{control:0,writer:6,director:8,media:12,video:180,editing:14,quality:8,data:0})
  assert.equal(cost(result),unit_minor)
  assert.equal(cost(result),228)
  replay.segments[0].duration_ms = 0
  step(replay,'ShotPlanReady').payload.shots[0].duration_ms = 0
  assert.deepEqual(simulate(input),result)
})

test('A05 先到第 2 段，剪辑按 1、2 排序。C1 样例补头可直收，时间线合计 21 秒', () => {
  const result = simulate(input)
  const edit = checkEdit({...input,...step(result,'EditReady')})
  assert.equal(edit.from_role,'media')
  assert.equal(edit.to_role,'editing')
  assert.deepEqual(arrivals(result).map(r => r.segment.segment_no),[2,1])
  assert.deepEqual(edit.payload.segments,result.segments)
  const shooting = segments => segments.map(({asset_id,...shot}) => shot)
  assert.deepEqual(shooting(result.segments),shooting(examples.edit.payload.segments))
  const cut = step(result,'CutReady').payload
  assert.equal(cut.cut_asset_id,result.cut_asset_id)
  assert.equal(cut.cut_duration_ms,21000)
  assert.deepEqual(cut.timeline.map(t => t.asset_id),result.segments.map(s => s.asset_id))
  assert.deepEqual(cut.timeline.map(t => [t.start_ms,t.end_ms]),[[0,10000],[10000,21000]])
  const [one,two] = result.segments
  for (const segments of [[one],[one,one],[two,one]]) {
    assert.throws(() => checkEdit({...edit,payload:{...edit.payload,segments}}),{code:'SEGMENT_SET_INVALID'})
  }
})

test('A05 相同回执重发只占一段，缺段与冲突回执拒收，补齐后可恢复', () => {
  const result = simulate(input)
  const [two,one] = arrivals(result)
  const replay = structuredClone(two)
  assert.deepEqual(assembleSegments(input,[two,replay,one]),result.segments)
  assert.deepEqual(assembleSegments(input,[one,two]),result.segments)
  for (const batch of [[],[two],[two,replay],[two,one,{...two,receipt_id:'another'}]]) {
    assert.throws(() => assembleSegments(input,batch),{code:'SEGMENT_SET_INVALID'})
  }
  for (const [patch,code] of [
    [{duration_ms:400},'ASSET_INVALID'],[{audio:'dialogue'},'ASSET_INVALID'],
    [{asset_id:'https://example.invalid/clip'},'ASSET_NOT_LOCAL'],[{segment_no:3},'SEGMENT_SET_INVALID']
  ]) {
    const conflict = {...two,segment:{...two.segment,...patch}}
    assert.throws(() => assembleSegments(input,[two,one,conflict]),{code})
  }
  assert.deepEqual(assembleSegments(input,[two,one]),result.segments)
})

test('A05 账号、批次、范围、款式、作品及版本绑定均不可混用', () => {
  const result = simulate(input)
  const [two,one] = arrivals(result)
  for (const patch of [{account_id:'AC-02'},{batch_id:'B-2'},{scope_id:'S-B'},{sku_id:'TOP-BEIGE'},{work_id:'W-2'}]) {
    assert.throws(() => assembleSegments(input,[{...two,...patch},one]),{code:'SCOPE_MISMATCH'})
  }
  for (const patch of [{revision:2},{plan_version:2}]) {
    assert.throws(() => assembleSegments({...input,...patch},[two,one]),{code:'STALE_VERSION'})
  }
  const other = simulate({...input,sku_id:'TOP-BEIGE'})
  assert.notEqual(result.cut_asset_id,other.cut_asset_id)
  assert.throws(() => assembleSegments(input,[{...two,segment:other.segments[1]},one]),{code:'ASSET_INVALID'})
  assert.throws(() => simulate({...input,account_id:'AC-02'}),{code:'SCOPE_MISMATCH'})
  assert.throws(() => simulate({...input,revision:0}),{code:'INVALID'})
})

test('A08 退回原话交给导演，修订保留作品号、更换素材、重新估价，不自动审批', () => {
  const first = simulate(input)
  const feedback = ' 领口颜色不符，\n请按样图调整。 '
  const next = {...input,revision:2}
  const revised = simulate(next,feedback)
  const script = step(revised,'ScriptReady')
  assert.equal(script.to_role,'director')
  assert.equal(script.payload.feedback,feedback)
  assert.equal(step(first,'ScriptReady').payload.feedback,undefined)
  assert.equal(step(revised,'ShotPlanReady').payload.shot_plan_version,2)
  assert.equal(checkEdit({...next,...step(revised,'EditReady')}).payload.shot_plan_version,2)
  assert.notEqual(first.cut_asset_id,revised.cut_asset_id)
  assert.match(revised.cut_asset_id,/^MOCK-CUT-W-1001-01-003-R2-/)
  assert.ok(revised.segments.every(s => first.segments.every(f => f.asset_id !== s.asset_id)))
  assert.equal(cost(revised),unit_minor)
  assert.equal(revised.steps.at(-1).to_role,'human')
  assert.ok(!revised.steps.some(s => ['ReviewDecided','BatchReleased'].includes(s.event_type)))
  assert.deepEqual(simulate(input),first)
})

test('C1 最长作品号和版本号仍可用于剪辑及审批', () => {
  const work = {...input,work_id:'W'.repeat(90),revision:Number.MAX_SAFE_INTEGER}
  const result = simulate(work)
  const ids = [result.cut_asset_id,...result.segments.map(s => s.asset_id),...arrivals(result).map(r => r.receipt_id)]
  assert.ok(ids.every(id => /^[A-Za-z0-9_-]{1,89}$/.test(id)))
  checkEdit({...work,...step(result,'EditReady')})
  checkCommand({...examples.approval,work_id:work.work_id,revision:work.revision,
    round:work.revision,cut_asset_id:result.cut_asset_id})
})
