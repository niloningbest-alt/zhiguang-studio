import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {existsSync, mkdtempSync, rmdirSync, unlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Worker} from 'node:worker_threads'
import {sample} from '../../contracts/g3-sample.mjs'
import {openFixture} from './store-fixture.mjs'
import {createLedger, adjustLimit, enqueue, claim, pause, submitted, settle, retry, fail, unknown,
  reconcile, summary} from './index.mjs'

const {ctx, plan} = sample()
const row = (request_id, amount_minor = 800, extra = {}) => ({...ctx, request_id, amount_minor,
  role:'video', agent:'video', model_id:'ty-fast', segment_no:1, simulated:true, asset_ids:['REF-1'], ...extra})
const receipt = (receipt_id, amount_minor) => ({receipt_id, amount_minor})
const proof = {source:'platform', confirmed_no_charge:true, evidence_id:'NO-CHARGE'}
const totals = (paid_minor, reserved_minor, simulated_minor) => ({paid_minor, reserved_minor, simulated_minor})
function verify(ledger, ...amounts) {
  const result = summary(ledger)
  for (const [column, value] of Object.entries(totals(...amounts))) {
    assert.equal(result[column], value)
    for (const table of [result.by_role, result.by_sku])
      assert.equal(Object.values(table).reduce((sum, r) => sum + r[column], 0), value)
  }
  assert.deepEqual(JSON.parse(JSON.stringify(ledger)), ledger)
  return result
}

function db(t) {
  const dir = mkdtempSync(join(tmpdir(), 'zg-d10-'))
  const path = join(dir, 'fixture.sqlite')
  let store = openFixture(path)
  t.after(() => {
    store.close()
    for (const name of [path, path + '-shm', path + '-wal']) if (existsSync(name)) unlinkSync(name)
    rmdirSync(dir)
  })
  return {
    path, read:() => store.read(),
    restart() {
      const before = store.read()
      store.close()
      store = openFixture(path)
      assert.deepEqual(store.read(), before)
    },
    ok(...args) { assert.equal(store.execute(...args).status, 'accepted') },
    denied(code, ...args) {
      const before = store.read()
      assert.equal(store.execute(...args).code, code)
      assert.deepEqual(store.read(), before)
    }
  }
}

// Two open connections start from a shared barrier, competing for the same last funds.
async function race(path, jobs) {
  const url = new URL('./store-fixture.mjs', import.meta.url)
  const barrier = new SharedArrayBuffer(4)
  const workers = jobs.map(job => new Worker(url, {workerData:{queueRace:true, path, barrier, job}}))
  try {
    await Promise.all(workers.map(async worker => assert.equal((await once(worker, 'message'))[0], 'ready')))
    const results = workers.map(async worker => {
      const [[body], [code]] = await Promise.all([once(worker, 'message'), once(worker, 'exit')])
      assert.equal(code, 0)
      return body
    })
    const gate = new Int32Array(barrier)
    Atomics.store(gate, 0, 1)
    Atomics.notify(gate, 0)
    return await Promise.all(results)
  } finally { await Promise.all(workers.map(w => w.terminate())) }
}

test('A17 · 预置账单 80 元、预留 10 元，SQLite 两线程各申请 8 元，仅一笔可入队', async t => {
  const d = db(t)
  // Historical paid-column fixture only. No simulated service call is booked as paid.
  d.ok('enqueue', row('past', 8000, {simulated:false}))
  d.ok('claim', 'past')
  d.ok('submitted', 'past', 'PAST')
  d.ok('settle', 'past', receipt('HISTORY', 8000))
  d.ok('enqueue', row('held', 1000))
  verify(d.read(), 8000, 1000, 0)
  const jobs = [row('race-a'), row('race-b', 800, {segment_no:2})]
  const out = await race(d.path, jobs)
  assert.equal(out.filter(x => x.status === 'accepted').length, 1)
  const loser = out.findIndex(x => x.code === 'BUDGET_EXCEEDED')
  assert.match(out[loser].message, /还差 600 分/)
  d.restart()
  assert.equal(d.read().jobs.length, 3)
  verify(d.read(), 8000, 1800, 0)
  d.denied('APPROVAL_REQUIRED', 'adjustLimit', 10600)
  d.denied('BUDGET_EXCEEDED', 'enqueue', jobs[loser])
  d.ok('adjustLimit', 10600, 'OK-6')
  d.denied('APPROVAL_CONFLICT', 'adjustLimit', 12000, 'OK-6')
  d.ok('enqueue', jobs[loser])
  verify(d.read(), 8000, 2600, 0)
  assert.equal(d.read().adjustments.length, 1)
})

test('A17 · 未知价、超大数、同号不同绑定被拒，模拟结算仍占额度', () => {
  const l = createLedger(800)
  for (const bad of [null, undefined, -1, 1.2, '800', Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => enqueue(l, {...row('A'), amount_minor:bad}), {code:'UNPRICED', segment_no:1})
    assert.throws(() => createLedger(bad), {code:'INVALID_BUDGET'})
  }
  assert.throws(() => enqueue(l, row('A', 800, {currency:'USD'})), {code:'UNPRICED'})
  assert.throws(() => enqueue(l, row('A', 800, {segment_no:0})), {code:'SEGMENT_SET_INVALID'})
  const input = row('A')
  const job = enqueue(l, input)
  input.asset_ids[0] = 'CHANGED'
  assert.deepEqual(job.asset_ids, ['REF-1'])
  assert.equal(enqueue(l, row('A')), job)
  for (const change of [{sku_id:'OTHER'}, {revision:2}, {simulated:false}, {model_id:'new'},
    {agent:'other'}, {amount_minor:1}, {asset_ids:['other']}, {segment_no:2}])
    assert.throws(() => enqueue(l, {...row('A'), ...change}), {code:'REQUEST_CONFLICT'})
  claim(l, 'A')
  submitted(l, 'A', 'TA')
  assert.throws(() => settle(l, 'A', receipt('BA', 801)), {code:'BUDGET_EXCEEDED', shortfall_minor:1})
  verify(l, 0, 800, 0)
  settle(l, 'A', receipt('BA', 799))
  assert.throws(() => enqueue(l, row('B', 2)), {code:'BUDGET_EXCEEDED', shortfall_minor:1})
  enqueue(l, row('B', 1))
  verify(l, 0, 1, 799)
})

test('A17 · 并发重放同一请求只冻结一次，同一范围不能换账号、换款或挪用审批', async t => {
  const d = db(t)
  const out = await race(d.path, [row('replay'), row('replay')])
  assert.deepEqual(out.map(r => r.status), ['accepted','accepted'])
  d.restart()
  const l = d.read()
  assert.equal(l.jobs.length, 1)
  assert.throws(() => adjustLimit(l, 799, 'LESS'), {code:'BUDGET_EXCEEDED'})
  for (const change of [{sku_id:'TOP'}, {account_id:'AC-02'}, {scope_id:'S-NEW'}, {story_id:'P-OTHER'}])
    assert.throws(() => enqueue(l, row('other', 10, change)), {code:'SCOPE_MISMATCH'})
  verify(l, 0, 800, 0)
})

test('A18 · 暂停后重启阻止领取和重试，仍可收回执，恢复不重发已成功段', t => {
  const d = db(t)
  d.ok('enqueue', row('A'))
  d.ok('claim', 'A')
  d.ok('submitted', 'A', 'TASK-A')
  d.ok('enqueue', row('B', 500, {segment_no:2}))
  d.ok('enqueue', row('image', 300, {role:'media', agent:'media', segment_no:0}))
  d.ok('claim', 'image')
  d.ok('fail', 'image', proof)
  d.ok('pause', ctx.scope_id, true)
  d.restart()
  d.denied('PAUSED', 'claim', 'B')
  d.denied('PAUSED', 'retry', 'image', 'image-2', 'APPROVED')
  d.denied('PAUSED', 'enqueue', row('C'))
  d.ok('settle', 'A', receipt('RA', 800))
  verify(d.read(), 0, 500, 800)
  d.ok('enqueue', row('unrelated', 30, {scope_id:'S-02', sku_id:'OTHER', work_id:'W-02'}))
  d.ok('claim', 'unrelated')
  d.restart()
  d.ok('pause', ctx.scope_id, false)
  d.denied('JOB_STATE', 'claim', 'A')
  d.ok('claim', 'B')
  d.denied('APPROVAL_REQUIRED', 'retry', 'image', 'image-2')
  d.ok('retry', 'image', 'image-2', 'APPROVED')
  d.ok('retry', 'image', 'image-2', 'APPROVED')
  d.denied('REQUEST_CONFLICT', 'retry', 'image', 'image-3', 'NEW')
  d.ok('claim', 'image-2')
  d.restart()
  assert.deepEqual(d.read().jobs.map(j => j.status), ['settled','sending','failed','sending','sending'])
  assert.equal(d.read().jobs.at(-1).attempt, 2)
  verify(d.read(), 0, 830, 800)
})

test('A19 · 发送意图写盘后掉线，已知任务取回原号，账单可单独恢复，无证据仍待核对', t => {
  const d = db(t)
  for (const id of ['platform','bill','unresolved']) {
    d.ok('enqueue', row(id))
    d.ok('claim', id)
  }
  d.restart()
  d.denied('JOB_STATE', 'claim', 'platform')
  d.ok('reconcile', 'platform', {source:'platform', task_id:'ORIGINAL'})
  assert.equal(d.read().jobs[0].task_id, 'ORIGINAL')
  d.ok('settle', 'platform', receipt('B1', 800))
  d.ok('unknown', 'bill')
  d.denied('JOB_STATE', 'settle', 'bill', receipt('B2', 800))
  d.denied('EVIDENCE_MISMATCH', 'reconcile', 'bill', {source:'platform', request_id:'other', task_id:'T'})
  d.ok('reconcile', 'bill', {source:'bill', ...receipt('B2', 800)})
  d.ok('reconcile', 'unresolved', {source:'platform'})
  d.ok('reconcile', 'unresolved', {source:'bill'})
  d.restart()
  d.denied('JOB_STATE', 'claim', 'unresolved')
  d.denied('PROOF_REQUIRED', 'fail', 'unresolved')
  d.denied('JOB_STATE', 'retry', 'unresolved', 'again', 'OK')
  assert.deepEqual(d.read().jobs.map(j => j.status), ['settled','settled','unknown'])
  assert.deepEqual(d.read().jobs[2].checks.map(c => c.source), ['platform','bill'])
  verify(d.read(), 0, 800, 1600)
  d.ok('fail', 'unresolved', proof)
  verify(d.read(), 0, 0, 1600)
})

test('A19 · 查不到完整账单继续预留，错款、错号、混合实付和模拟、矛盾凭证均拒绝', () => {
  const l = createLedger(800)
  enqueue(l, row('A'))
  claim(l, 'A')
  submitted(l, 'A', 'T')
  unknown(l, 'A')
  pause(l, ctx.scope_id, true)
  assert.equal(reconcile(l, 'A').status, 'unknown')
  assert.equal(reconcile(l, 'A', {source:'bill', receipt_id:'R', amount_minor:null}).status, 'unknown')
  const before = structuredClone(l)
  const bill = {source:'bill', ...receipt('R', 800)}
  for (const change of [{sku_id:'TOP'}, {request_id:'B'}, {revision:2}, {simulated:false}])
    assert.throws(() => reconcile(l, 'A', {...bill, ...change}), {code:'EVIDENCE_MISMATCH'})
  assert.throws(() => reconcile(l, 'A', {...bill, task_id:'OTHER'}), {code:'TASK_CONFLICT'})
  assert.throws(() => fail(l, 'A', {...proof, amount_minor:1}), {code:'PROOF_REQUIRED'})
  assert.throws(() => retry(l, 'A', 'A2', 'OK'), {code:'JOB_STATE'})
  assert.deepEqual(l, before)
  verify(l, 0, 800, 0)
  reconcile(l, 'A', bill)
  reconcile(l, 'A', bill)
  verify(l, 0, 0, 800)
})

test('A20 · 同号回执不重复入账，复用已结算请求不产生费用，生成与剪辑并行计时', t => {
  t.mock.timers.enable({apis:['Date'], now: Date.parse('2026-12-13T00:00:00Z')})
  const l = createLedger(10000)
  const video = row('video')
  enqueue(l, video)
  enqueue(l, row('cut', 100, {scope_id:'S-2', sku_id:'TOP', work_id:'W-2', role:'editing',
    agent:'editing', segment_no:0, model_id:'text-lite'}))
  claim(l, 'video')
  submitted(l, 'video', 'T1')
  t.mock.timers.tick(2000)
  claim(l, 'cut')
  assert.throws(() => submitted(l, 'cut', 'T1'), {code:'TASK_CONFLICT'})
  submitted(l, 'cut', 'T2')
  t.mock.timers.tick(3000)
  settle(l, 'video', receipt('B1', 800))
  t.mock.timers.tick(1000)
  const before = structuredClone(l)
  settle(l, 'video', receipt('B1', 800))
  assert.equal(enqueue(l, video).status, 'settled')
  assert.throws(() => claim(l, 'video'), {code:'JOB_STATE'})
  assert.throws(() => settle(l, 'video', receipt('B1', 801)), {code:'RECEIPT_CONFLICT'})
  assert.throws(() => settle(l, 'cut', receipt('B1', 100)), {code:'RECEIPT_CONFLICT'})
  assert.deepEqual(l, before)
  settle(l, 'cut', receipt('B2', 100))
  const result = verify(l, 0, 0, 900)
  assert.deepEqual(result.by_role, {video:totals(0,0,800), editing:totals(0,0,100)})
  assert.deepEqual(result.by_sku, {[ctx.sku_id]:totals(0,0,800), TOP:totals(0,0,100)})
  assert.equal(result.processing_ms, 9000)
  assert.equal(result.elapsed_ms, 6000)
})

test('A20 · 消费 A14 全部报价行，非视频用段号 0，同一角色下的不同助手分开留档', () => {
  const l = createLedger(plan.quote.amount_minor)
  for (const [i, charge] of plan.quote.charges.entries()) {
    const id = 'A14-' + i
    const {asset_ids = []} = plan.segments.find(s => s.segment_no === charge.segment_no) ?? {}
    enqueue(l, {...ctx, request_id:id, segment_no:0, ...charge, asset_ids, simulated:plan.quote.simulated})
    claim(l, id)
    submitted(l, id, 'T-' + id)
    settle(l, id, receipt('B-' + id, charge.amount_minor))
  }
  const result = verify(l, 0, 0, 197)
  assert.equal(result.by_role.video.simulated_minor, 145)
  assert.equal(result.by_role.writer.simulated_minor, 12)
  assert.deepEqual(l.jobs.filter(j => j.role === 'writer').map(j => j.agent), ['writer','script_review'])
})
