import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, rmdirSync, unlinkSync, existsSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createStudio } from './server.mjs'

const { approval, edit, rejected } = JSON.parse(readFileSync(
  new URL('../contracts/examples.json', import.meta.url), 'utf8'))

// A minimal C1 producer lets this branch test persistence before the UI and engine arrive.
const engine = {
  initialState() {
    return { contract_version: approval.contract_version, account_id: approval.account_id,
      event_seq: edit.event_seq, events: [edit], batches: [{ batch_id: approval.batch_id,
        scopes: [{ scope_id: approval.scope_id, version: approval.expected_version }] }] }
  },
  apply(state, c) {
    const scope = state.batches[0].scopes[0]
    if (scope.version++ !== c.expected_version)
      throw Object.assign(new Error('进度已变化'), { code: 'STALE_VERSION' })
    const event_seq = ++state.event_seq
    state.events.push({ ...edit, event_seq, event_id: 'E-' + event_seq, event_type: 'ReviewDecided',
      payload: { command_id: c.command_id, decision: c.decision } })
    return { status: 'accepted', command_id: c.command_id, batch_id: c.batch_id, event_seq }
  }
}

function tempDb(t) {
  const dir = mkdtempSync(join(tmpdir(), 'zg-d02-'))
  const dbPath = join(dir, 'test.sqlite')
  const servers = []
  t.after(async () => {
    for (const app of servers) await app.close()
    for (const path of [dbPath, dbPath + '-shm', dbPath + '-wal'])
      if (existsSync(path)) unlinkSync(path)
    rmdirSync(dir)
  })
  return {
    dbPath,
    async start() {
      const app = await createStudio({ dbPath, port: 0, engine, page: () => '<html>本机</html>' })
      servers.push(app)
      const home = await fetch(app.url)
      assert.equal(home.status, 200)
      assert.equal(await home.text(), '<html>本机</html>')
      const header = home.headers.get('set-cookie')
      assert.match(header, /HttpOnly; SameSite=Strict/)
      const cookie = header.split(';')[0]
      return {
        ...app, cookie,
        state: (query = '', headers = { cookie }) => fetch(app.url + '/api/state' + query, { headers }),
        post: (c, headers = {}) => fetch(app.url + '/api/command', {
          method: 'POST', headers: { origin: app.url, cookie, 'content-type': 'application/json', ...headers },
          body: typeof c === 'string' ? c : JSON.stringify(c)
        })
      }
    }
  }
}

async function denial(response, http, code) {
  assert.equal(response.status, http)
  const body = await response.json()
  assert.equal(body.status, 'rejected')
  assert.equal(body.code, code)
  assert.ok(body.object_id && body.message && body.hint)
  assert.equal(body.retryable, http >= 500)
  return body
}

test('本机 Host、Origin、会话、方法和静态资源边界', async t => {
  const { url, state, post, cookie } = await tempDb(t).start()
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
  const wrongHost = await new Promise((resolve, reject) => {
    request(url, { headers: { host: 'example.invalid' } }, response => {
      response.resume()
      resolve(response.statusCode)
    }).on('error', reject).end()
  })
  assert.equal(wrongHost, 403)
  await denial(await state('', {}), 401, 'SESSION_REQUIRED')
  await denial(await state('', { cookie: cookie + '; ' + cookie }), 401, 'SESSION_REQUIRED')
  await denial(await post(approval, { cookie: cookie.slice(0, -2) }), 401, 'SESSION_REQUIRED')
  await denial(await post(approval, { origin: 'null' }), 403, 'ORIGIN')
  await denial(await state('', { cookie, origin: 'http://example.invalid' }), 403, 'ORIGIN')
  await denial(await fetch(url + '/api/command', { method: 'POST', headers: { cookie } }), 403, 'ORIGIN')
  await denial(await fetch(url + '/api/command', { headers: { cookie } }), 405, 'METHOD')
  const module = await fetch(url + '/contracts/c1.mjs')
  assert.match(module.headers.get('content-type'), /javascript/)
  assert.match(await module.text(), /function checkCommand/)
  for (const path of ['/ui/page.mjs', '/core/store.mjs', '/contracts/examples.json',
    '/ui/%2e%2e%2fcore%2fserver.mjs', '/design/v1.2/index.html'])
    assert.equal((await fetch(url + path)).status, 404)
})

test('拒收旧协议、错误账号、格式和超限请求，不污染命令号或游标', async t => {
  const { state, post } = await tempDb(t).start()
  await denial(await post(approval, { 'content-type': 'text/plain' }), 415, 'CONTENT_TYPE')
  await denial(await post('{'), 400, 'BAD_JSON')
  await denial(await post('文'.repeat(12000)), 413, 'TOO_LARGE')
  await denial(await post(rejected), 400, 'CONTRACT_VERSION')
  await denial(await post({ ...approval, account_id: 'OTHER' }), 403, 'SCOPE_MISMATCH')
  await denial(await state('?after=1.9'), 400, 'CURSOR')
  await denial(await state('?after=2&after=2'), 400, 'CURSOR')
  assert.equal((await state('?after=' + edit.event_seq)).status, 204)
  assert.deepEqual(await (await state('?after=999')).json(), engine.initialState())
  assert.equal((await post(approval)).status, 200)
})

test('两个本机会话同时批准、相同编号改内容、旧版本及重启后回放', async t => {
  const db = tempDb(t)
  const a = await db.start()
  const b = await db.start()
  const reordered = Object.fromEntries(Object.entries(approval).reverse())
  const [first, duplicate] = await Promise.all([a.post(approval), b.post(reordered)])
  assert.equal(first.status, 200)
  const receipt = await first.json()
  assert.equal(receipt.event_seq, edit.event_seq + 1)
  assert.deepEqual(await duplicate.json(), receipt)
  const changed = { ...approval, decision: 'return', at_ms: 900, feedback: '领口颜色' }
  await denial(await b.post(changed), 409, 'COMMAND_CONFLICT')
  const stale = { ...approval, command_id: 'CMD-NEW' }
  const failure = await denial(await a.post(stale), 409, 'STALE_VERSION')
  assert.equal(failure.current_version, approval.expected_version + 1)
  const before = await (await b.state('?after=' + edit.event_seq)).json()
  assert.equal(before.events.length, 2)
  assert.equal(before.batches[0].scopes[0].version, failure.current_version)
  await a.close()
  await b.close()
  const c = await db.start()
  await denial(await c.state('', { cookie: a.cookie }), 401, 'SESSION_REQUIRED')
  assert.deepEqual(await (await c.state()).json(), before)
  assert.deepEqual(await (await c.post(approval)).json(), receipt)
  assert.deepEqual(await (await c.post(stale)).json(), failure)
  assert.equal((await c.state('?after=' + receipt.event_seq)).status, 204)
  await c.close()
  const check = new DatabaseSync(db.dbPath, { readOnly: true })
  try {
    assert.equal(check.prepare('SELECT count(*) AS n FROM receipts').get().n, 2)
    assert.equal(check.prepare('SELECT count(*) AS n FROM events').get().n, 2)
    assert.deepEqual(check.prepare('SELECT outcome FROM audit ORDER BY id').all().map(r => r.outcome),
      ['accepted', 'replayed', 'conflict', 'rejected', 'replayed', 'replayed'])
  } finally { check.close() }
})

test('审计写入失败，快照、事件和回执一起回滚，原号可恢复', async t => {
  const db = tempDb(t)
  const { post, state } = await db.start()
  const check = new DatabaseSync(db.dbPath)
  try {
    check.exec("CREATE TRIGGER fault BEFORE INSERT ON audit BEGIN SELECT RAISE(ABORT, 'private'); END")
    const failure = await denial(await post(approval), 500, 'INTERNAL')
    assert.doesNotMatch(JSON.stringify(failure), /private/)
    assert.deepEqual(await (await state()).json(), engine.initialState())
    assert.equal(check.prepare('SELECT count(*) AS n FROM receipts').get().n, 0)
    assert.equal(check.prepare('SELECT count(*) AS n FROM events').get().n, 1)
    check.exec('DROP TRIGGER fault')
    assert.equal((await post(approval)).status, 200)
  } finally { check.close() }
})
