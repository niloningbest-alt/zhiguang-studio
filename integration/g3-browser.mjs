// Disposable Chromium contexts and SQLite stores. Use only the built-in synthetic kits.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {createStudio} from '../core/server.mjs'

const {chromium}=createRequire(import.meta.url)('playwright')
const dir=new URL('../test-results/g3/',import.meta.url)
const save=process.env.ZG_EVIDENCE==='1'
const timeout=120_000
const kits={pair:[10,11],single:[11],silent:[7,11]}
const feedback='请核对第二段领口颜色'
const total=events=>events.reduce((sum,e)=>sum+e.payload.amount_minor,0)
if(save) await mkdir(dir,{recursive:true})
const browser=await chromium.launch({headless:true,executablePath:process.env.ZG_CHROME,args:['--disable-background-networking']})
const report={chrome:browser.version(),mode:'SQLite :memory:',files:'local-mp4',platform:'offline',fees:'simulated',layouts:[],samples:[],reviews:[],failures:[]}

async function trial(width) {
  const app=await createStudio({dbPath:':memory:',port:0})
  const viewport={width,height:width===390?844:1000}
  let p
  const find=selector=>p.locator(selector+':visible').first()
  async function click(selector) {
    await find(selector).click()
    await p.waitForSelector('body:not([aria-busy])',{timeout})
  }
  async function snapshot() {
    return p.evaluate(async()=>{
      const response=await fetch('/api/state')
      if(!response.ok) throw Error('读取进度失败 '+response.status)
      const state=await response.json()
      const batch=state.batches.find(b=>b.batch_id===document.querySelector('#batch').value)
      const scope=batch.scopes[0],work=scope.works[0]
      const run=scope.local?.runs.find(r=>r.cut?.asset_id===work?.cut_asset_id)
      const events=state.events.filter(e=>e.batch_id===batch.batch_id)
      return {batch,scope,work,run,events}
    })
  }
  async function capture(name) {
    await p.evaluate(()=>document.fonts.ready)
    const excess=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
    assert.ok(excess<=1,name+' 横向溢出 '+excess+' px')
    report.layouts.push({width,name,excess})
    if(!save) return
    await p.waitForSelector('#toast.show',{state:'hidden'})
    const buf=await p.screenshot({type:'jpeg',quality:82,animations:'disabled',fullPage:width>800})
    await writeFile(new URL(name+'.jpg',dir),buf)
  }
  async function playback(kit) {
    const movie=find('video#movie')
    await movie.scrollIntoViewIfNeeded()
    await movie.evaluate(v=>v.play())
    await p.waitForFunction(()=>document.querySelector('#movie').currentTime>0.3)
    const info=await movie.evaluate(v=>{
      v.pause()
      return {duration:v.duration,currentTime:v.currentTime,controls:v.controls,width:v.videoWidth,height:v.videoHeight}
    })
    assert.ok(info.controls && info.height>info.width && info.width>0)
    assert.ok(Math.abs(info.duration-kits[kit].reduce((a,b)=>a+b))<0.15)
    if(kit!=='pair') return info

    // Drag the actual range input with a mouse. Verify the decoded player, not just the slider label.
    const seek=find('#seek')
    await seek.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
    const {x,y,width:w,height:h}=await seek.boundingBox()
    await p.mouse.move(x+8,y+h/2)
    await p.mouse.down()
    await p.mouse.move(x+w*0.75,y+h/2,{steps:12})
    await p.mouse.up()
    await p.waitForFunction(()=>{
      const v=document.querySelector('#movie')
      return !v.seeking && v.readyState>=2 && v.currentTime>12 && v.currentTime<19 &&
        Math.abs(v.currentTime-document.querySelector('#seek').valueAsNumber)<0.25
    })
    info.draggedTo=await movie.evaluate(v=>v.currentTime)
    await click('[data-sec="10"]')
    await movie.evaluate(v=>v.pause())
    await p.waitForFunction(()=>{
      const v=document.querySelector('#movie')
      return !v.seeking && v.readyState>=2 && Math.abs(v.currentTime-10)<0.2
    })
    info.segmentStart=await movie.evaluate(v=>v.currentTime)
    return info
  }
  async function sample(kit,revision=1) {
    const name=kit+'-'+width+'-V'+revision
    console.log('G3',name)
    if(revision===1) {
      await click('[data-action=studio]')
      if(kit==='pair')await capture('create-'+width)
      await click('[data-kit='+kit+']')
      await click('#send-story button')
      const proposal=await snapshot()
      assert.equal(proposal.scope.target,1)
      assert.equal(proposal.scope.works.length,0)
      assert.deepEqual(proposal.scope.story.plan.segments.map(s=>s.duration_ms/1000),kits[kit])
      await click('[data-op=PlanApproved]')
    }
    await click('[data-op=LocalSample]')
    if(revision===1&&kit==='pair')await capture('queue-'+width)
    await p.locator('[data-review]').filter({hasText:'去审片'}).first().click({timeout})
    await p.waitForSelector('video#movie')
    const {batch,work,run,events}=await snapshot()
    assert.equal(work.status,'wait')
    assert.equal(work.revision,revision)
    assert.equal(batch.approval.amount_minor,batch.amount_minor)
    assert.ok(run?.cut && run.cut.asset_id===work.cut_asset_id)
    const raw=run.raw.toSorted((a,b)=>a.segment_no-b.segment_no)
    assert.equal(raw.length,kits[kit].length)
    assert.deepEqual(work.local_cut.timeline.map(s=>s.asset_id),raw.map(a=>a.asset_id))
    const current=events.filter(e=>e.work_id===work.work_id && e.revision===revision)
    assert.equal(current.filter(e=>e.event_type==='CutReady').length,1)
    assert.ok(events.every(e=>e.payload.charged_minor===0))
    const simulated_minor=total(current)
    if(revision===1) assert.equal(simulated_minor,batch.amount_minor)
    else assert.ok(simulated_minor>0 && simulated_minor<batch.amount_minor)
    const player=await playback(kit)
    await find('#movie').evaluate(v=>v.scrollIntoView({block:'center',behavior:'instant'}))
    await capture(name)
    const [download]=await Promise.all([p.waitForEvent('download'),find('a[data-mp4]').click()])
    const bytes=await readFile(await download.path())
    const sha256=createHash('sha256').update(bytes).digest('hex')
    const header=bytes.toString('ascii',4,8)
    assert.equal(header,'ftyp')
    assert.equal(bytes.length,run.cut.bytes)
    assert.equal(sha256,run.cut.sha256)
    if(save) await writeFile(new URL(name+'.mp4',dir),bytes)
    const record={timeline:work.local_cut.timeline,checks:work.local_cut.checks,
      references:run.raw.map(a=>({segment_no:a.segment_no,asset_id:a.asset_id,source:a.source,reused_from_revision:a.reused_from_revision})),
      width,kit,revision,batch_id:batch.batch_id,work_id:work.work_id,cut_asset_id:work.cut_asset_id,
      approval:batch.approval,simulated_minor,charged_minor:0,raw_sha256:raw.map(a=>a.sha256),
      player,download:{name:name+'.mp4',header,bytes:bytes.length,sha256}}
    report.samples.push(record)
    return record
  }
  async function review() {
    const first=await sample('pair')
    const checks=[]
    const movie=find('video#movie')
    for(const [at,expected] of [[0,0],[2.123456,2123],[9.9994,9999],[10,10000],[10.0006,10001],[20.9998,20999],[21,20999]]){
      await movie.evaluate((v,sec)=>{v.pause();v.currentTime=sec},at)
      await p.waitForFunction(()=>!document.querySelector('#movie').seeking)
      await click('[data-action=return]')
      const sample=await find('[name=seconds]').evaluate(i=>({value:i.value,valid:i.validity.valid,max:i.max}))
      assert.equal(sample.valid,true,JSON.stringify(sample))
      assert.equal(Math.round(+sample.value*1000),expected)
      checks.push({at,...sample})
      await click('dialog [data-action=close]')
    }
    // Submit the untouched timestamp while playing. Capture the player's clock on the same click.
    await movie.evaluate(async v=>{v.currentTime=10.123456;await v.play()})
    await p.waitForFunction(()=>document.querySelector('#movie').currentTime>10.25)
    const mark=await find('[data-action=return]').evaluate(button=>{
      const player=document.querySelector('#movie')
      const playing=!player.paused
      button.click()
      const input=document.querySelector('dialog [name=seconds]')
      return {playing,actual:player.currentTime,valid:input.validity.valid,value:input.value}
    })
    assert.ok(mark.playing&&mark.valid,JSON.stringify(mark))
    assert.equal(Math.round(+mark.value*1000),Math.round(mark.actual*1000))
    await p.fill('[name=feedback]',feedback)
    await click('[data-op=ReviewDecided]')
    const returned=await snapshot()
    assert.equal(returned.work.status,'run')
    assert.equal(returned.work.revision,2)
    const decision=returned.scope.decisions[0]
    assert.equal(decision.feedback,feedback)
    assert.equal(decision.at_ms,Math.round(+mark.value*1000))
    assert.equal(decision.analysis.segment_no,2)
    const second=await sample('pair',2)
    assert.equal(second.work_id,first.work_id)
    assert.equal(second.raw_sha256[0],first.raw_sha256[0])
    assert.equal(first.timeline[0].asset_id,second.timeline[0].asset_id)
    assert.notEqual(second.raw_sha256[1],first.raw_sha256[1])
    assert.notEqual(second.cut_asset_id,first.cut_asset_id)
    await click('[data-action=approve]')
    assert.match(await p.innerText('#decision'),/第\s*2\s*版/)
    await click('[data-op=ReviewDecided]')
    const {scope,work,events}=await snapshot()
    assert.equal(work.status,'done')
    assert.deepEqual(scope.decisions.map(d=>[d.revision,d.decision,d.cut_asset_id]),
      [[1,'return',first.cut_asset_id],[2,'approve',second.cut_asset_id]])
    await click('[data-go=network]')
    await capture('network-'+width)
    await click('[data-action=ledger]')
    const sum=()=>p.locator('dialog .l12-item summary strong').evaluateAll(rows=>
      rows.reduce((n,r)=>n+Math.round(Number(r.textContent.replace(/[¥,\s]/g,''))*100),0))
    const by_sku=await sum()
    await click('[data-action=roles]')
    const by_role=await sum()
    assert.equal(by_role,by_sku)
    assert.equal(by_sku,total(events))
    assert.equal(by_sku,first.simulated_minor+second.simulated_minor)
    await capture('ledger-'+width)
    await click('[data-action=close]')
    report.reviews.push({width,checks,mark,by_sku,by_role,saved_minor:first.simulated_minor-second.simulated_minor,
      decisions:scope.decisions.map(({decision_id,decision,revision,cut_asset_id,at_ms})=>
        ({decision_id,decision,revision,cut_asset_id,at_ms}))})
  }

  try {
    p=await browser.newPage({viewport,locale:'zh-CN',timezoneId:'Asia/Shanghai',acceptDownloads:true,serviceWorkers:'block'})
    p.setDefaultTimeout(15_000)
    p.on('pageerror',e=>report.failures.push([width,e.message]))
    await p.route(url=>/^https?:$/.test(url.protocol)&&url.origin!==app.url,route=>{
      report.failures.push([width,'已拦截外部请求'])
      return route.abort()
    })
    await p.goto(app.url)
    await review()
    await sample('single')
    await sample('silent')
    assert.deepEqual(report.failures,[])
  } catch(error) {
    console.error(report.failures,width,await p?.locator('body').innerText().then(t=>t.slice(0,800)).catch(()=>''))
    throw error
  } finally {
    await p?.close()
    await app.close()
  }
}

try {
  for(const width of [390,1440]) await trial(width)
  if(save) await writeFile(new URL('browser.json',dir),JSON.stringify(report,null,2)+'\n')
  console.log('G3 OK',report.samples.length,'MP4')
} finally {await browser.close()}
