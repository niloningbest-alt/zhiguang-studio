// Tests use the real SQLite snapshot, receipt, audit and BEGIN IMMEDIATE path.
// This in-process driver is never exposed as a command handler by the service.
import {isMainThread, parentPort, workerData} from 'node:worker_threads'
import {openStore} from '../store.mjs'
import {ACCOUNT, version, command} from '../../contracts/c1.mjs'
import * as queue from './index.mjs'

export function openFixture(path) {
  const store = openStore(path, {
    initialState: () => ({account_id:ACCOUNT, contract_version:version, event_seq:0, events:[],
      batches:[], studio:{version:1}, ledger:queue.createLedger(10000)}),
    apply(state, c) {
      const {op, args} = c.input
      queue[op](state.ledger, ...args)
      const event_seq = ++state.event_seq
      state.events.push({event_seq, event_id:'TEST-' + event_seq, account_id:ACCOUNT,
        contract_version:version, event_type:op, occurred_at:new Date().toISOString()})
      return {status:'accepted', command_id:c.command_id, event_seq}
    }
  })
  return {
    read:() => JSON.parse(store.snapshot()).ledger,
    execute:(op, ...args) => store.execute(command('Studio', null, null,
      {area:'models', expected_version:1, input:{op, args}})).body,
    close:store.close
  }
}

if (!isMainThread && workerData?.queueRace) {
  const runner = openFixture(workerData.path)
  try {
    const flag = new Int32Array(workerData.barrier)
    parentPort.postMessage('ready')
    if (Atomics.wait(flag, 0, 0, 10000) === 'timed-out') throw new Error('等待并发测试超时')
    parentPort.postMessage(runner.execute('enqueue', workerData.job))
  } finally { runner.close() }
}
