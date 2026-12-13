import test from 'node:test'
import assert from 'node:assert/strict'
import {claim,receive} from './claim.mjs'
const card = {id:'D02',owner:'本地服务',serial:'02-A',base:'a'.repeat(40),branch:'service',at:'2026-12-13T16:10:00+08:00',checkpoint:'C1'}
const row = (id,dir) => [id,'G1','-','-','D01',dir,'-','-','A05','未开始','未认领',...Array(8).fill('待填')].join('\t')
const source = ['任务号',row('D01','contracts/').replace('未开始','已合并'),row('D02','core/'),row('D04','fixtures/')].join('\n')
test('A02 缺记录不能领单，旧版本无法覆盖已登记成果',()=>{
  assert.throws(()=>claim('缺失',card),/UNKNOWN_TASK/)
  assert.throws(()=>receive('b'.repeat(40),card,card),/STALE_TICKET/)
})
test('A03 同一基线两次申请，先登记生效，另派独立目录',()=>{
  const a=claim(source,card), b={...card,owner:'模拟服务',serial:'04-B',branch:'mock'}
  claim(source,b)
  assert.throws(()=>receive('b'.repeat(40),card,b),/STALE_TICKET/)
  assert.throws(()=>claim(a,b),/ALREADY_CLAIMED/)
  const combined=claim(a,{...b,id:'D04',base:'b'.repeat(40)})
  assert.match(combined,/core\/.*本地服务/)
  assert.match(combined,/fixtures\/.*模拟服务/)
  assert.equal(combined.split('已认领').length,3)
})
