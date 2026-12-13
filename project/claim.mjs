// One integrator owns the authoritative table. Publish only on fast-forward.
export function claim(table, {id, owner, base, serial, branch, at, checkpoint}) {
  const lines = table.trimEnd().split(/\r?\n/).map(x => x.split('\t'))
  const rows = lines.filter(x => x[0] === id)
  if (rows.length !== 1 || !/^D\d\d$/.test(id)) throw Error('UNKNOWN_TASK')
  const row = rows[0]
  if (row[9] !== '未开始' || row[10] !== '未认领') throw Error('ALREADY_CLAIMED')
  if (![owner, serial, branch, at, checkpoint].every(x => x && !/[\r\n\t]/.test(x)) ||
      !/^[a-f0-9]{40}$/.test(base) || lines.some(x => x[15] === serial || x[16] === branch)) throw Error('BAD_TICKET')
  if (row[4] !== '无' && !row[4].split(' ').every(dep => lines.some(x =>
      x[0] === dep && ['已合并','联调通过','已验收'].includes(x[9])))) throw Error('DEPENDENCY')
  row.splice(9,10,'已认领',owner,base,'待填','待填','按范围交付',serial,branch,at,checkpoint)
  return lines.map(x => x.join('\t')).join('\n')+'\n'
}
export function receive(currentHead, ticket, incoming) {
  if (currentHead !== incoming.base || ticket.serial !== incoming.serial ||
      ticket.owner !== incoming.owner || ticket.id !== incoming.id) throw Error('STALE_TICKET')
  return true
}
