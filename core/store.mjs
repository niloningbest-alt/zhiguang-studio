import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ACCOUNT, version, checkCommand } from '../contracts/c1.mjs'

const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,90}$/.test(id)

export function rejected(http, code, message, hint, object_id = 'studio', current_version) {
  return { http, body: { status: 'rejected', code, message, object_id, hint,
    retryable: http >= 500, ...(current_version !== undefined && { current_version }) } }
}

// Object key order is immaterial. Array order, optional fields and values are significant.
function digest(command) {
  const text = JSON.stringify(command, (_, value) => {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new RangeError()
    if (value && typeof value === 'object' && !Array.isArray(value))
      return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
    return value
  })
  return createHash('sha256').update(text).digest('hex')
}

function objectId(command) {
  return [command?.work_id, command?.scope_id, command?.batch_id, command?.command_id]
    .find(validId) ?? 'command'
}

function businessError(error, command, current) {
  // Only C1 domain errors are public. Unexpected faults must abort the transaction.
  if (!/^[A-Z][A-Z0-9_]*$/.test(error?.code ?? '') || error.code.startsWith('ERR_')) throw error
  const stale = ['STALE_VERSION', 'STALE_PLAN', 'STALE_CUT'].includes(error.code)
  const http = stale ? 409 : error.code === 'SCOPE_MISMATCH' ? 403 : 400
  return rejected(http, error.code, error.message,
    error.hint ?? (stale ? '请刷新工作台，核对最新版本后重新操作。' : '请核对提交内容与任务状态，修正后重新操作。'),
    error.object_id ?? objectId(command), error.current_version ?? (stale ? current : undefined))
}

export function openStore(dbPath, engine) {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(dbPath)

  // Never await between reading the authoritative snapshot and committing its receipt.
  function transact(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw error
    }
  }

  try {
    db.exec(`
      PRAGMA busy_timeout = 3000;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS snapshot (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        event_seq INTEGER NOT NULL, data TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS events (
        event_seq INTEGER PRIMARY KEY, event_id TEXT NOT NULL UNIQUE,
        command_id TEXT, data TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS receipts (
        command_id TEXT PRIMARY KEY, digest TEXT NOT NULL,
        http INTEGER NOT NULL, response TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS audit (
        id INTEGER PRIMARY KEY, occurred_at TEXT NOT NULL, actor TEXT NOT NULL,
        account_id TEXT NOT NULL, command_id TEXT NOT NULL, operation TEXT NOT NULL,
        object_id TEXT NOT NULL, outcome TEXT NOT NULL, code TEXT, event_seq INTEGER NOT NULL
      ) STRICT;
    `)
    const read = db.prepare('SELECT event_seq, data FROM snapshot WHERE singleton = 1')
    const write = db.prepare(`INSERT INTO snapshot VALUES (1, ?, ?)
      ON CONFLICT(singleton) DO UPDATE SET event_seq=excluded.event_seq, data=excluded.data`)
    const append = db.prepare('INSERT INTO events VALUES (?, ?, ?, ?)')
    const lookup = db.prepare('SELECT * FROM receipts WHERE command_id = ?')
    const record = db.prepare('INSERT INTO receipts VALUES (?, ?, ?, ?)')
    const audit = db.prepare(`INSERT INTO audit
      (occurred_at, actor, account_id, command_id, operation, object_id, outcome, code, event_seq)
      VALUES (?, 'local_owner', ?, ?, ?, ?, ?, ?, ?)`)

    function save(state, start, seq, id) {
      if (state.contract_version !== version || state.account_id !== ACCOUNT ||
          !Array.isArray(state.events) || state.events.length < start)
        throw new Error('快照格式不符')
      for (const event of state.events.slice(start)) {
        if (!Number.isSafeInteger(event.event_seq) || event.event_seq <= seq ||
            !event.event_id || event.account_id !== ACCOUNT || event.contract_version !== version)
          throw new Error('事件顺序或归属异常')
        append.run(event.event_seq, event.event_id, id, JSON.stringify(event))
        seq = event.event_seq
      }
      if (state.event_seq !== seq) throw new Error('快照游标异常')
      write.run(seq, JSON.stringify(state))
    }

    transact(() => {
      const row = read.get()
      if (!row) return save(engine.initialState(), 0, 0, null)
      const state = JSON.parse(row.data)
      if (state.contract_version !== version || state.account_id !== ACCOUNT ||
          state.event_seq !== row.event_seq)
        throw new Error('本机数据版本或账号不匹配，请核对后再启动。')
      if(!state.studio && engine.upgradeState) {
        engine.upgradeState(state)
        save(state,state.events.length,row.event_seq,null)
      }
    })

    function execute(c, trusted, replayOnly=false) {
      // A wrong account or protocol must not probe or reserve a valid receipt ID.
      if (c?.contract_version !== version || c.account_id !== ACCOUNT || !validId(c.command_id)) {
        try { checkCommand(c) } catch (error) { return businessError(error, c) }
        throw new Error('命令格式不符')
      }
      let hash
      try {
        const checksum=trusted?.raw?.sha256??trusted?.images?.map(a=>a.sha256)
        hash=digest(checksum?{command:c,checksum}:c)
      } catch (error) {
        if (!(error instanceof RangeError)) throw error
        return rejected(400, 'INVALID', '提交内容超出允许范围', '请简化参数后重试。')
      }

      return transact(() => {
        const id = c.command_id
        const found = lookup.get(id)
        if(replayOnly&&!found)return null
        const row = read.get()
        let result, outcome
        if (found) {
          if (found.digest === hash) {
            outcome = 'replayed'
            result = { http: found.http, body: JSON.parse(found.response) }
            Object.defineProperty(result,'replayed',{value:true})
          } else {
            outcome = 'conflict'
            result = rejected(409, 'COMMAND_CONFLICT', '同一操作编号对应不同内容',
              '请刷新并核对原操作，新的操作须使用新编号。', id)
          }
        } else {
          const state = JSON.parse(row.data)
          const start = state.events.length
          const batch = state.batches.find(b => b.batch_id === c.batch_id)
          const current = c.scope_id ? batch?.scopes.find(s => s.scope_id === c.scope_id)?.version : batch?.version
          try {
            checkCommand(c)
            result = { http: 200, body: engine.apply(state, c, trusted) }
          } catch (error) {
            // No changes to the private snapshot are saved on rejection.
            result = businessError(error, c, current)
          }
          outcome = result.body.status
          if (result.http === 200) {
            if (outcome !== 'accepted' || result.body.command_id !== id ||
                result.body.event_seq !== state.event_seq || state.event_seq <= row.event_seq)
              throw new Error('引擎回执与事件不匹配')
            save(state, start, row.event_seq, id)
          }
          record.run(id, hash, result.http, JSON.stringify(result.body))
        }
        const object = c.operation === 'PlanProposed' ? result.body.batch_id : undefined
        audit.run(new Date().toISOString(), ACCOUNT, id, validId(c.operation) ? c.operation : 'invalid',
          object ?? objectId(c), outcome, result.body.code ?? null,
          outcome === 'accepted' ? result.body.event_seq : row.event_seq)
        return result
      })
    }

    const poll = db.prepare('SELECT data FROM snapshot WHERE singleton = 1 AND event_seq <> ?')
    return {
      snapshot: after => poll.get(after ?? -1)?.data,
      execute:(c,trusted)=>execute(c,trusted),
      // Resolve the original receipt before mutable scope/version checks. No insert on a miss.
      replayMedia(c,sha256){
        checkCommand(c)
        return execute(c,c.operation==='ImportRaw'?{raw:{sha256}}:{images:[{sha256}]},true)
      },
      // Internal worker transitions use the same write lock and event cursor as UI commands.
      mutate(fn) {
        return transact(()=>{
          const row=read.get(), state=JSON.parse(row.data), start=state.events.length
          const value=fn(state)
          if(value?.then) throw Error('事务内禁止异步任务')
          if(state.event_seq!==row.event_seq) save(state,start,row.event_seq,null)
          return value
        })
      },
      close: () => db.close()
    }
  } catch (error) {
    db.close()
    throw error
  }
}
