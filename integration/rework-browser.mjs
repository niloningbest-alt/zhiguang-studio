// Run against the bundled synthetic clips. No injected renderer or provider.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {DatabaseSync} from 'node:sqlite'
import {mkdtemp,mkdir,readFile,copyFile,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createStudio} from '../core/server.mjs'
import {mediaName} from '../contracts/g3.mjs'

const {chromium}=createRequire(import.meta.url)('playwright')
const browser=await chromium.launch({headless:true,executablePath:process.env.ZG_CHROME,args:['--disable-background-networking']})
const cases=[],save=process.env.ZG_EVIDENCE==='1'
const dir=new URL('../test-results/g3/',import.meta.url)
const timeout=120000
const scope=x=>x.batches.at(-1).scopes[0]
const work=x=>scope(x).works[0]
const run=x=>scope(x).local.runs.at(-1)
const jobs=x=>x.budget.jobs.filter(j=>j.revision===2&&j.work_id===work(x).work_id)
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
async function snapshot(root,path){
  const dest=join(root,'copy'),dbPath=join(dest,'copy.sqlite')
  await mkdir(join(dest,'media'),{recursive:true})
  const db=new DatabaseSync(path,{readOnly:true})
  try{db.prepare('VACUUM INTO ?').run(dbPath)}finally{db.close()}
  const reader=new DatabaseSync(dbPath,{readOnly:true})
  let snap
  try{snap=JSON.parse(reader.prepare('SELECT data FROM snapshot').get().data)}finally{reader.close()}
  const current=run(snap),j=jobs(snap).find(j=>j.agent==='video')
  assert.equal(j.status,'submitted')
  assert.equal(j.local_processing.kind,'reframe')
  assert.equal(current.raw.some(x=>x.segment_no===1),false)
  const assets=[...snap.studio.library.assets.map(a=>a.original),...scope(snap).local.runs.flatMap(r=>[...r.raw,r.cut])]
  for(const a of assets.filter(Boolean)){
    const file=mediaName(a)
    await copyFile(join(root,'media',file),join(dest,'media',file))
  }
  return {dbPath,request_id:j.request_id,task_id:j.task_id}
}
async function trial(width,kit,segment,action){
  const name=[width,kit,segment,action].join('-')
  const root=await mkdtemp(join(tmpdir(),'zg-v2-')),dbPath=join(root,'source.sqlite')
  const p=await browser.newPage({viewport:{width,height:width===390?844:1000},locale:'zh-CN',acceptDownloads:true,serviceWorkers:'block'})
  p.setDefaultTimeout(20000)
  const errors=[]
  let app
  const find=selector=>p.locator(selector+':visible').first()
  const state=()=>p.evaluate(async()=>await(await fetch('/api/state')).json())
  async function click(selector){
    await find(selector).click()
    await p.waitForSelector('body:not([aria-busy])',{timeout})
  }
  const op=key=>click('[data-op='+key+']')
  const open=async path=>{
    app=await createStudio({dbPath:path,port:0})
    await p.goto(app.url)
    await p.waitForSelector('#batch',{state:'attached'})
  }
  async function fit(){
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' 内容溢出')
  }
  async function review(revision){
    await p.locator('[data-review]').filter({hasText:'去审片'}).first().click({timeout})
    await p.waitForSelector('video#movie')
    const movie=find('video#movie')
    await movie.evaluate(v=>v.play())
    await p.waitForFunction(()=>document.querySelector('#movie').currentTime>0.2)
    const seconds=await movie.evaluate(v=>{v.pause();return v.duration})
    assert.equal(seconds,kit==='pair'?21:11)
    const at=segment===1?2.1:12.1
    await movie.evaluate((v,t)=>{v.currentTime=t},at)
    await p.waitForFunction(()=>!document.querySelector('#movie').seeking)
    const x=await state()
    assert.equal(work(x).revision,revision)
    const [download]=await Promise.all([p.waitForEvent('download'),find('a[data-mp4]').click()])
    const bytes=await readFile(await download.path())
    assert.equal(hash(bytes),run(x).cut.sha256)
    assert.equal(bytes.length,run(x).cut.bytes)
    await fit()
    return x
  }
  try{
    console.log('V2',name)
    p.on('pageerror',e=>errors.push(e.message))
    await p.route(url=>/^https?:$/.test(url.protocol)&&url.origin!==app?.url,r=>{errors.push('unexpected network');return r.abort()})
    await open(dbPath)
    await click('[data-action=studio]')
    await click('.kit-choice summary')
    await p.selectOption('#kit-opening','ty-standard')
    await p.selectOption('#kit-display','ty-standard')
    await click('[data-kit='+kit+']')
    await click('#send-story button')
    await op('PlanApproved')
    await op('LocalSample')
    const v1=await review(1)
    await click('[data-action=return]')
    const at_ms=Math.round(1000*Number(await find('[name=seconds]').inputValue()))
    assert.equal(at_ms,segment===1?2100:12100)
    await p.fill('[name=feedback]','只调整这一段的构图')
    await op('ReviewDecided')
    const returned=await state()
    assert.equal(work(returned).revision,2)
    assert.equal(run(returned).status,'returned')
    assert.equal(scope(returned).decisions[0].analysis.segment_no,segment)
    let hold,original
    if(action==='price'){
      await click('[data-action=studio]')
      await click('[data-page=models]')
      await p.selectOption('#model-scenario','price')
      await click('[data-model-refresh]')
      await click('[data-go=home]')
      await click('[data-go=flow]')
      assert.equal(await find('[data-op=LocalSample]').count(),0)
      await op('Requote')
      await find('[data-op=ApproveRemainder]').waitFor()
      const panel=await find('.local-box').innerText()
      assert.match(panel,/1\.20/)
      assert.match(panel,/0\.04/)
      assert.match(panel,/1\.24/)
      const check=await state()
      assert.equal(jobs(check).length,0)
      hold=check.balance.reserved_minor
      assert.equal(hold,0)
      await fit()
      await op('ApproveRemainder')
    }else{
      await op('LocalSample')
      original=await snapshot(root,dbPath)
      await p.goto('about:blank')
      await app.close()
      await open(original.dbPath)
      await p.selectOption('#batch',returned.batches.at(-1).batch_id,{force:true})
      await click('[data-go=flow]')
      assert.ok(scope(await state()).paused)
      assert.equal(await find('[data-op=ResumeLocal]').count(),0)
      for(const key of ['Resume','Reconcile','Reconcile']){
        await op(key)
        await find('[data-op=ResumeLocal]').waitFor()
        const check=await state()
        assert.equal(run(check).status,'unknown')
        hold=check.balance.reserved_minor
        assert.equal(hold,94)
        assert.equal(check.balance.paid_minor,0)
        assert.equal(jobs(check).length,2)
      }
      await fit()
      await op('ResumeLocal')
    }
    const v2=await review(2)
    const video=jobs(v2).filter(j=>j.agent==='video')
    assert.equal(video.length,1)
    assert.equal(video[0].segment_no,segment)
    assert.equal(video[0].status,'settled')
    if(original){
      assert.equal(video[0].request_id,original.request_id)
      assert.equal(video[0].task_id,original.task_id)
      assert.equal(video[0].checks.at(-1).source,'local')
    }
    assert.equal(v2.balance.reserved_minor,0)
    assert.equal(v2.balance.paid_minor,0)
    const cost=action==='price'?124:94
    assert.equal(v2.balance.simulated_minor,v1.balance.simulated_minor+cost)
    for(const a of run(v1).raw){
      const b=run(v2).raw.find(x=>x.segment_no===a.segment_no)
      assert.equal(a.asset_id===b.asset_id,segment!==a.segment_no)
      assert.equal(a.sha256===b.sha256,segment!==a.segment_no)
    }
    await click('[data-action=approve]')
    await op('ReviewDecided')
    assert.equal(work(await state()).status,'done')
    await click('[data-go=network]')
    await click('[data-action=ledger]')
    const sum=()=>p.locator('dialog .l12-item summary strong').evaluateAll(rows=>
      rows.reduce((n,r)=>n+Math.round(Number(r.textContent.replace(/[¥,\s]/g,''))*100),0))
    const by_sku=await sum()
    await click('[data-action=roles]')
    const by_role=await sum()
    assert.equal(by_sku,v2.balance.simulated_minor)
    assert.equal(by_role,by_sku)
    await fit()
    assert.deepEqual(errors,[])
    cases.push({width,kit,segment,action,at_ms,hold_before_confirmation:hold,cost,by_sku,by_role,paid:0,reserved:0,
      requests:video.length,request_id:video[0].request_id,task_id:video[0].task_id,source:video[0].checks.at(-1)?.source??'initial',
      downloads:[v1,v2].map(x=>({sha256:run(x).cut.sha256,duration_ms:run(x).cut.duration_ms,bytes:run(x).cut.bytes}))})
  }catch(e){
    console.error(name,errors,await p.locator('body').innerText().then(x=>x.slice(-650)).catch(()=>''))
    throw e
  }finally{
    await p.close()
    await app?.close()
    await rm(root,{recursive:true,force:true,maxRetries:4})
  }
}
try{
  for(const width of [390,1440]){
    for(const [kit,segment] of [['pair',1],['pair',2],['single',1]])await trial(width,kit,segment,'price')
    for(const kit of ['pair','single'])await trial(width,kit,1,'recover')
  }
  if(save){
    await mkdir(dir,{recursive:true})
    await writeFile(new URL('v2-browser.json',dir),JSON.stringify({chrome:browser.version(),cases},null,2)+'\n')
  }
  console.log('V2 OK',cases.length,'cases',2*cases.length,'downloads')
}finally{await browser.close()}
