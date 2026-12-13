import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import {cp} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {mkdtemp,rm,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {createStudio} from '../core/server.mjs'
import {command} from '../contracts/c1.mjs'

export async function evidence(name,data){
  if(process.env.ZG_EVIDENCE!=='1')return
  const folder=new URL('../test-results/g3/',import.meta.url)
  await mkdir(folder,{recursive:true})
  await writeFile(new URL(name+'.json',folder),JSON.stringify(data,null,2)+'\n')
}
// Decodable test signals for transport and error injection only. The browser exercise uses the animated originals.
export async function setup(t,options={},snapshot,prepare){
  const root=await mkdtemp(join(tmpdir(),'zg-local-')),dir=join(root,'media')
  if(snapshot){
    const db=new DatabaseSync(join(snapshot,'test.sqlite'),{readOnly:true})
    try{ db.prepare('VACUUM INTO ?').run(join(root,'test.sqlite')) }finally{db.close()}
    if(prepare){
      const fork=new DatabaseSync(join(root,'test.sqlite'))
      try{
        const state=JSON.parse(fork.prepare('SELECT data FROM snapshot').get().data)
        prepare(state)
        fork.prepare('UPDATE snapshot SET data=?').run(JSON.stringify(state))
      }finally{fork.close()}
    }
    await cp(join(snapshot,'media'),dir,{recursive:true,filter:path=>!/[\\/]\.[^\\/]+$/.test(path)})
  }
  let app,cookie
  const start=async()=>{
    app=await createStudio({dbPath:join(root,'test.sqlite'),port:0,mediaOptions:{kitDir:root,...options}})
    const res=await fetch(app.url)
    cookie=res.headers.get('set-cookie').split(';')[0]
    await res.arrayBuffer()
  }
  t.after(async()=>{await app?.close();await rm(root,{recursive:true,force:true,maxRetries:3})})
  const get=(path,headers={})=>fetch(app.url+'/api/'+path,{headers:{cookie,...headers}})
  const state=async()=>await (await get('state')).json()
  async function send(c,path='command',body){
    const headers={cookie,origin:app.url,'Content-Type':'application/json'}
    if(path!=='command'){
      headers['x-zg-command']=encodeURIComponent(JSON.stringify(c))
      headers['Content-Type']=path==='raw'?'video/mp4':'image/png'
    }else body=JSON.stringify(c)
    return await (await fetch(app.url+'/api/'+path,{method:'POST',headers,body})).json()
  }
  const studio=async(area,input,path,body)=>send(command('Studio',null,null,{expected_version:(await state()).studio.version,area,input}),path,body)
  const order=async(op,extra={},path,body)=>{
    const b=(await state()).batches.at(-1),s=b.scopes[0],w=s.works[0]
    return send(command(op,b,s,{work_id:w.work_id,revision:w.revision,confirm:true,amount_minor:s.story.plan.quote.amount_minor,...extra}),path,body)
  }
  const ff=(...args)=>execFileSync(process.env.FFMPEG_PATH||'ffmpeg',['-nostdin','-v','error','-f','lavfi',...args],{windowsHide:true})
  ff('-i','testsrc2=size=180x320','-frames:v','1',join(root,'product.png'))
  const make=(key,sec)=>ff('-i','testsrc2=size=180x320:rate=25','-t',String(sec),'-c:v','libx264','-preset','ultrafast',join(root,key+'.mp4'))
  const approve=async draft=>{
    assert.equal(draft.status,'accepted',draft.message)
    const r=await studio('submit',{draft_id:draft.draft_id,target:1})
    assert.equal(r.status,'accepted',r.message)
    const b=(await state()).batches.at(-1)
    assert.equal((await send(command('PlanApproved',b,null,{amount_minor:b.amount_minor}))).status,'accepted')
  }
  const kit=(preset='silent')=>studio('kit',{preset,confirm:true,sku_id:'VEST-GRAY'},'kit')
  const until=async (fn,{waitForMedia=false}={})=>{
    for(let i=0;i<500;i++){
      const snap=await state(),s=snap.batches.at(-1).scopes[0]
      if(fn(s))return snap
      if(s.local?.runs.at(-1)?.error)throw Error(JSON.stringify(s.local.runs.at(-1).error))
      // A second encode plus a cut may take minutes under CPU emulation. Back off only while
      // awaiting media. Keep the poll limit, fail immediately on worker errors and never retry commands.
      await wait(waitForMedia ? Math.min(1000,60+20*i) : 60)
    }
    throw Error('等待本机任务超时')
  }
  await start()
  return {state,get,send,order,studio,make,approve,kit,until,root,dir,fork:(opts,prepare)=>setup(t,opts,root,prepare),restart:async()=>{await app.close();await start()}}
}
