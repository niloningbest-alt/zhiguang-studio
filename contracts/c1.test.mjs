import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {checkEdit, checkCommand, command, catalog} from './c1.mjs'
import {receive} from '../project/claim.mjs'
const {edit,approval,rejected}=JSON.parse(readFileSync(new URL('examples.json',import.meta.url)))
test('A04 接口同一基线先收 C1，后到的旧交付隔离，刷新再验',()=>{
  const a={base:'a'.repeat(40),id:'D01',serial:'01',owner:'接口负责人'}
  assert.ok(receive(a.base,a,a))
  const b={...a,base:'b'.repeat(40)}
  assert.throws(()=>receive(b.base,b,a),/STALE_TICKET/)
  assert.throws(()=>checkCommand(rejected),{code:'CONTRACT_VERSION'})
  assert.ok(receive(b.base,b,b))
  assert.deepEqual(checkCommand(approval),approval)
  assert.deepEqual(checkEdit(edit),edit)
})
test('C1 客户端输出由接收方校验，拒收漏段、未核价及旧协议',()=>{
  const cmd=command('PlanProposed',null,null,{items:[{sku_id:catalog[0].sku_id,target:10}]})
  assert.deepEqual(checkCommand(JSON.parse(JSON.stringify(cmd))),cmd)
  assert.throws(()=>checkCommand({...approval,operation:'PlanApproved'}),{code:'UNPRICED'})
  assert.throws(()=>checkEdit({...edit,payload:{...edit.payload,segments:[]}}),{code:'SEGMENT_SET_INVALID'})
  assert.throws(()=>checkEdit({...edit,contract_version:'C0'}),{code:'CONTRACT_VERSION'})
})
