import {createHash} from 'node:crypto'
import {openSync,readSync,closeSync,fstatSync} from 'node:fs'
import {join} from 'node:path'
import {requireC1 as guard} from '../contracts/c1.mjs'
import {mediaName,sameBinding} from '../contracts/g3.mjs'

const digest=/^[a-f0-9]{64}$/
const incomplete='退回记录不完整。请恢复配套的任务与媒体记录后核对原单。'

// Derive the exclusion list from review decisions, never from every asset of a returned run.
// A good shot may have been used in many rejected cuts. Only the identified problem shot is excluded.
export function history(s,ctx,n){
  const cuts=new Set(),raw=new Set()
  let take=1
  if(ctx.revision>1){
    const decisions=new Map(s.decisions.filter(d=>d.work_id===ctx.work_id&&d.decision==='return')
      .map(d=>[d.revision,d]))
    const previous=s.local.runs.filter(r=>r.work_id===ctx.work_id&&r.revision<ctx.revision)
    guard(previous.length===ctx.revision-1,'EVIDENCE_MISMATCH',incomplete)
    for(const r of previous){
      const d=decisions.get(r.revision),bad=d?.analysis?.segment_no
      const a=r.raw.find(item=>item.segment_no===bad)
      guard(r.status==='returned'&&d&&r.cut?.asset_id===d.cut_asset_id&&digest.test(r.cut?.sha256)&&
        bad&&digest.test(a?.sha256)&&(!d.analysis.source_asset_id||a.asset_id===d.analysis.source_asset_id),
        'EVIDENCE_MISMATCH',incomplete)
      const prior={...ctx,revision:r.revision}
      sameBinding(r,prior)
      sameBinding(r.cut,prior)
      sameBinding(a,prior,bad)
      cuts.add(r.cut.sha256)
      if(n===bad){raw.add(a.sha256);take++}
    }
    if(n)guard(decisions.get(ctx.revision-1)?.analysis?.segment_no===n,'EVIDENCE_MISMATCH',incomplete)
  }
  return {cuts,raw,take}
}

// Bounded memory even for a large import. The adapter's registration hash is checked again
// when an existing file is used or an editor hands its output back to the transaction.
function fingerprint(dir,a){
  let fd
  try{
    fd=openSync(join(dir,mediaName(a)),'r')
    const stat=fstatSync(fd)
    if(!stat.isFile()||!stat.size||stat.size>512*1024**2)return {}
    const hash=createHash('sha256'),buf=Buffer.allocUnsafe(128*1024)
    let length=0,bytes
    while((bytes=readSync(fd,buf,0,buf.length,null))>0){
      hash.update(buf.subarray(0,bytes))
      length+=bytes
    }
    return {sha256:hash.digest('hex'),bytes:length}
  }catch{return {}}
  finally{if(fd!==undefined)closeSync(fd)}
}

export function checkFile(dir,s,ctx,asset,segment){
  if(ctx.revision===1)return
  const {cuts,raw}=history(s,ctx,segment)
  guard(asset?.kind===(segment?'raw':'cut')&&(!segment||asset.segment_no===segment),
    'EVIDENCE_MISMATCH',incomplete)
  sameBinding(asset,ctx,segment)
  const actual=fingerprint(dir,asset)
  guard(!cuts.has(actual.sha256)&&!raw.has(actual.sha256),'RETURNED_MEDIA',
    segment?'第 '+segment+' 段与本作品已退回的原片或成片相同，请换用真正的新原片。':
      '成片与本作品已退回的版本相同，请核对原任务和剪辑结果。')
  guard(actual.sha256&&actual.sha256===asset.sha256&&actual.bytes===asset.bytes,
    'MEDIA_CHANGED','文件与登记内容不符，请先取回原任务对应的有效文件。')
}
