import test from 'node:test'
import assert from 'node:assert/strict'
import {validateEdit} from './g3.mjs'
import {sample} from './g3-sample.mjs'
test('D10 → D11 → D12 · 同一 A14 结构，第二段错款必须拒收',()=>{
  const {ctx,plan,assets,edit,bad}=sample()
  assert.equal(plan.quote.charges.reduce((n,c)=>n+c.amount_minor,0),197)
  assert.deepEqual(plan.segments.map(s=>s.model_id),['ty-fast','ty-standard'])
  assert.equal(validateEdit(edit,ctx,plan,assets),edit)
  assert.throws(()=>validateEdit(edit,ctx,plan,bad),{code:'SCOPE_MISMATCH',message:/第 2 段/})
  delete edit.payload.segments[1].asset_id
  assert.throws(()=>validateEdit(edit,ctx,plan,assets),{code:'ASSET_NOT_LOCAL'})
})
