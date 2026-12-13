// No credentials or external provider. Both stores and all uploads are disposable.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {DatabaseSync} from 'node:sqlite'
import {mkdtemp,cp,mkdir,copyFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createStudio} from '../core/server.mjs'

const {chromium}=createRequire(import.meta.url)('playwright')
const browser=await chromium.launch({executablePath:process.env.ZG_CHROME,headless:true,args:['--disable-background-networking']})
const reports=[]
const kit=name=>fileURLToPath(new URL('../fixtures/kit/'+name+'.mp4',import.meta.url))
async function trial(width,mode){
  const root=await mkdtemp(join(tmpdir(),'zg-replay-'))
  const gate=Promise.withResolvers(),taken=Promise.withResolvers(),errors=[],trace=[]
  const dbPath=join(root,'first.sqlite'),db2=join(root,'copy','copy.sqlite')
  const p=await browser.newPage({viewport:{width,height:width===390?844:1000},serviceWorkers:'block'})
  p.setDefaultTimeout(20000)
  p.on('pageerror',e=>errors.push(e.message))
  let first,second,origin
  const visible=key=>p.locator(key+':visible').first()
  async function click(selector){
    await visible(selector).click()
    await p.waitForSelector('body:not([aria-busy])')
  }
  const op=id=>click('[data-op='+id+']')
  const state=()=>p.evaluate(async()=>await(await fetch('/api/state')).json())
  const scope=x=>x.batches.at(-1).scopes[0]
  async function stage(target){
    const deadline=Date.now()+120000
    do{
      const r=scope(await state()).local.runs[0]
      if(r.status===target)return
      assert.ok(!r.error||r.status==='unknown'&&target==='review',JSON.stringify(r.error))
      await new Promise(resolve=>setTimeout(resolve,150))
    }while(Date.now()<deadline)
    assert.fail('等待 '+target+' 超时')
  }
  const fit=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  try{
    await p.route(url=>/^https?:$/.test(url.protocol)&&url.origin!==origin,r=>{errors.push('非本地请求');return r.abort()})
    first=await createStudio({dbPath,port:0,mediaOptions:{render:async({shot,file})=>{
      if(shot.segment_no===2){taken.resolve();await gate.promise}
      return copyFile(kit(shot.segment_no===2?'product':'silent'),file)
    }}})
    origin=first.url
    await p.goto(origin)
    await click('[data-action=studio]')
    if(mode==='price'){
      await click('.kit-choice summary')
      await p.selectOption('#kit-opening','ty-standard')
      await p.selectOption('#kit-display','ty-pro')
    }
    await click('[data-kit=silent]')
    await click('#send-story button')
    await op('PlanApproved')
    await op('LocalSample')
    await taken.promise
    const assigned=await state(),original=assigned.budget.jobs.find(j=>j.segment_no===2)
    assert.equal(original.status,'submitted')
    assert.equal(scope(assigned).local.runs[0].raw.length,0)
    if(mode==='recover'){
      await mkdir(join(root,'copy'))
      const db=new DatabaseSync(dbPath,{readOnly:true})
      try{db.prepare('VACUUM INTO ?').run(db2)}finally{db.close()}
      await cp(join(root,'media'),join(root,'copy','media'),{recursive:true,filter:path=>!/[\\/]\.[^\\/]+$/.test(path)})
      await op('Pause')
      gate.resolve()
      await first.close()
      first=null
      second=await createStudio({dbPath:db2,port:0,mediaOptions:{
        lookup:async j=>{
          trace.push('lookup-'+j.segment_no)
          if(trace.length===1)return null
          return {task_id:original.task_id,request_id:original.request_id,file:kit('product')}
        },
        render:async({shot,file})=>{trace.push('send-'+shot.segment_no);return copyFile(kit('silent'),file)}
      }})
      origin=second.url
      await p.goto(origin)
      await p.selectOption('#batch',assigned.batches.at(-1).batch_id,{force:true})
      await click('[data-go=flow]')
      const pending=await visible('.pending-order').innerText()
      assert.ok(pending.includes(original.task_id)&&pending.includes(original.request_id))
      assert.deepEqual(trace,[])
      await fit()
      await op('Resume')
      await stage('unknown')
      assert.equal((await state()).balance.reserved_minor,224)
      assert.deepEqual(trace,['lookup-2'])
      await op('Reconcile')
    }else{
      await op('Pause')
      gate.resolve()
      await stage('queued')
      await click('[data-action=studio]')
      await click('[data-page=models]')
      await p.selectOption('#model-scenario',mode)
      await click('[data-model-refresh]')
      await click('[data-go=home]')
      await click('[data-go=flow]')
      await op('Resume')
      if(mode==='price'){
        await stage('error')
        await op('CancelPending')
        assert.equal((await state()).balance.reserved_minor,0)
        await op('Requote')
        assert.match(await visible('[data-op=ApproveRemainder]').innerText(),/1\.24/)
        await fit()
        await op('ApproveRemainder')
      }
    }
    await stage('review')
    const done=await state()
    assert.deepEqual(errors,[])
    if(mode==='recover')assert.deepEqual(trace,['lookup-2','lookup-2','send-1'])
    assert.equal(done.balance.reserved_minor,0)
    assert.equal(done.balance.simulated_minor,mode==='price'?333:268)
    assert.equal(done.budget.jobs.filter(j=>j.segment_no===2).length,1)
    assert.equal(scope(done).local.runs[0].cut.duration_ms,18000)
    await visible('[data-review]').waitFor()
    const ledger=done.events.filter(e=>e.batch_id===done.batches.at(-1).batch_id).reduce((n,e)=>n+e.payload.amount_minor,0)
    assert.equal(ledger,done.balance.simulated_minor)
    await click('[data-action=ledger]')
    const sum=()=>p.locator('dialog .l12-item summary strong').evaluateAll(rows=>rows.reduce((n,r)=>n+Math.round(Number(r.textContent.replace(/[¥,\s]/g,''))*100),0))
    const by_sku=await sum()
    await click('[data-action=roles]')
    const by_role=await sum()
    assert.equal(by_sku,ledger)
    assert.equal(by_role,ledger)
    reports.push({width,mode,trace,by_sku,by_role,hold:assigned.balance.reserved_minor,after:done.balance,duration_ms:18000})
    console.log('OK',width,mode)
  }catch(e){
    console.log(errors,await p.locator('body').innerText().then(x=>x.slice(-630)).catch(()=>''))
    throw e
  }finally{
    gate.resolve()
    await p.close()
    await second?.close()
    await first?.close()
    await rm(root,{recursive:true,force:true,maxRetries:4})
  }
}
try{
  for(const width of [390,1440])for(const mode of ['recover','price','base'])await trial(width,mode)
  if(process.env.ZG_EVIDENCE==='1'){
    const dir=new URL('../test-results/g3/',import.meta.url)
    await mkdir(dir,{recursive:true})
    await writeFile(new URL('repair-browser.json',dir),JSON.stringify(reports,null,2)+'\n')
  }
}finally{await browser.close()}
