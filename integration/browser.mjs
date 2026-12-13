// Optional maintainer test only. Runtime has no Playwright dependency.
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {writeFile,readFile} from 'node:fs/promises'
import {createStudio} from '../core/server.mjs'
import {counts} from '../contracts/c1.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const app=await createStudio({dbPath:':memory:',port:0})
const browser=await chromium.launch({headless:true,executablePath:process.env.ZG_CHROME,
  args:['--disable-background-networking']})
const ctx=await browser.newContext({locale:'zh-CN',timezoneId:'Asia/Shanghai',acceptDownloads:true})
const failures=[],results=[],snapshots=[]
const save=process.env.ZG_EVIDENCE==='1'
const path=name=>new URL(name,import.meta.url)
const find=(page,selector)=>page.locator(selector+':visible').first()
const click=(p,s)=>find(p,s).click()
const route=(p,name)=>click(p,'[data-route="'+name+'"]')
const act=(p,name)=>click(p,'[data-action="'+name+'"]')
const op=async(p,name)=>{
  const response=p.waitForResponse(r=>r.url()===app.url+'/api/command')
  await click(p,'[data-op="'+name+'"]')
  const result=await (await response).json()
  assert.equal(result.status,'accepted',JSON.stringify(result))
  await p.waitForSelector('body:not([aria-busy])')
  return result
}
async function snap(p,name) {
  if(!save) return
  await p.evaluate(()=>document.fonts.ready)
  const buf=await p.screenshot({type:'jpeg',quality:83,animations:'disabled',fullPage:true})
  await writeFile(path(name+'.jpg'),buf)
}
async function open(width){
  const p=await ctx.newPage()
  p.setDefaultTimeout(5000)
  p.on('pageerror',e=>{failures.push(e.message);console.error(e.message)})
  p.on('request',r=>{
    if(!r.url().startsWith(app.url+'/') && !/^(blob:|data:)/.test(r.url())) failures.push('external request')
  })
  await p.setViewportSize({width,height:width<800?844:1000})
  await p.goto(app.url)
  await p.waitForSelector('.labels b')
  return p
}
async function noOverflow(p,stage) {
  const extra=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
  assert.ok(extra<=1,stage+' overflow '+extra)
}
async function layout(p,width) {
  await p.setViewportSize({width,height:width<800?844:1000})
  await route(p,'home')
  await noOverflow(p,'home '+width)
  if([390,1440].includes(width)) await snap(p,'home-'+width)
  await route(p,'network')
  await p.waitForSelector('.crewTile')
  await noOverflow(p,'network '+width)
  const tiles=await p.locator('.crewTile:visible').evaluateAll(list=>list.map(el=>{
    const {x,y,width,height}=el.getBoundingClientRect()
    return [el.dataset.role,x,y,x+width,y+height]
  }))
  assert.equal(tiles.length,9,'nine visible nodes')
  for(const [role,x,y,r,b] of tiles) {
    assert.ok(x>=-1 && r<=width+1 && b>y && r>x,'tile '+role+' at '+width)
    for(const [other,l,t,right,bottom] of tiles)
      if(role!==other) assert.ok(Math.min(r,right)-Math.max(l,x)<=1 || Math.min(b,bottom)-Math.max(t,y)<=1,
        'overlap '+role+' / '+other+' at '+width)
  }
  if([390,1440].includes(width)){
    await snap(p,'team-'+width)
    for(let n=0;n<9;n++) {
      await click(p,'.crewTile[data-role="'+n+'"]')
      assert.equal(await find(p,'[data-tab="focus"]').getAttribute('aria-pressed'),'true')
    }
    await click(p,'[data-tab="msg"]')
    await click(p,'[data-event]')
    await p.waitForSelector('dialog[open]')
    await act(p,'close')
    await click(p,'[data-tab="log"]')
    await click(p,'[data-ledger]')
    const fee=async()=>p.locator('dialog .l12-item summary strong').evaluateAll(rows=>
      rows.reduce((sum,r)=>sum+Math.round(Number(r.textContent.replace('¥','').trim())*100),0))
    const sumByProduct=await fee()
    assert.equal(sumByProduct,6156)
    await act(p,'roles')
    assert.equal(await fee(),sumByProduct)
    await act(p,'close')
    await act(p,'theme')
    assert.ok(await p.locator('body.light').count())
    await act(p,'theme')
  }
  results.push({width,nodes:tiles.length,overlap:false,overflow:false})
  console.log('布局',width,'通过')
}
const status=async p=>(await ctx.request.get(app.url+'/api/state')).json()
async function verify(p,numbers,label){
  await p.waitForFunction(a=>Array.from(document.querySelectorAll('.labels b'),x=>+x.textContent).join()===a.join(),numbers)
  const state=await status(p)
  assert.deepEqual(Object.values(counts(state.batches[0].scopes)),numbers)
  snapshots.push({label,event_seq:state.event_seq,numbers,last:state.events.at(-1).event_type})
  console.log(label,numbers.join('/'))
}
async function approve(p) {
  await act(p,'approve')
  return op(p,'ReviewDecided')
}
async function sendBack(p) {
  await act(p,'return')
  await p.fill('[name=seconds]','10.3')
  await p.fill('[name=feedback]','领口颜色不符')
  await op(p,'ReviewDecided')
  await op(p,'Generate')
}
async function interactive(p,width) {
  await route(p,'home')
  await act(p,'new')
  for(const name of ['VEST-GRAY','TOP-BEIGE','SOCK-WHITE'])
    await p.fill('[name="'+name+'"]',name==='VEST-GRAY'?'3':'0')
  await op(p,'PlanProposed')
  await op(p,'PlanApproved')
  await op(p,'Pause')
  await op(p,'Resume')
  await op(p,'Generate')
  await noOverflow(p,'review '+width)
  if(width===390) {
    await p.waitForSelector('#toast.show',{state:'hidden',timeout:7000})
    await snap(p,'review-390')
  }
  await sendBack(p)
  const approval=await approve(p)
  assert.equal(approval.released,2)
  await act(p,'all')
  await p.waitForSelector('[data-op=Finish]')
  await op(p,'Finish')
  const file=p.waitForEvent('download')
  await op(p,'Export')
  const manifest=JSON.parse(await readFile(await (await file).path(),'utf8'))
  assert.equal(manifest.items.length,3)
  assert.equal(manifest.items[0].revision,2)
  assert.equal(manifest.charged_minor,0)
  await p.reload()
  await p.waitForSelector('.labels b')
  assert.equal(await p.inputValue('#batch'),manifest.batch_id)
  console.log('界面完成退回到导出、刷新恢复',width)
}
try {
  const desk=await open(1440),mobile=await open(390)
  for(const width of [320,390,768,1024,1280,1440]) await layout(desk,width)
  await route(desk,'home')
  await verify(mobile,[24,4,3,9],'初始')
  await click(desk,'.sample[data-review="VEST-GRAY"]')
  await approve(desk)
  await verify(mobile,[25,4,2,9],'通过未领')
  await snap(mobile,'released-390')
  await desk.fill('[name=count]','2')
  await op(desk,'Claim')
  await verify(mobile,[25,6,2,7],'已领两条')
  await act(desk,'all')
  await verify(mobile,[25,13,2,0],'九条已领')
  await Promise.all([desk.reload(),mobile.reload()])
  await verify(desk,[25,13,2,0],'电脑刷新')
  await verify(mobile,[25,13,2,0],'手机宽度刷新')
  for(const [p,width] of [[desk,1440],[mobile,390]]){
    assert.equal(await p.locator('.sample').count(),2)
    await snap(p,'claimed-'+width)
    await route(p,'review')
    await p.getByText(/待审核 2 条/).first().waitFor()
    await interactive(p,width)
  }
  assert.deepEqual(failures,[])
  if(save) await writeFile(path('browser.json'),JSON.stringify({results,snapshots,failures},null,2)+'\n')
  console.log('浏览器联调通过')
} catch(e) {
  for(const p of ctx.pages()){
    console.log((await p.locator('body').innerText()).slice(0,400))
  }
  throw e
} finally {
  await browser.close()
  await app.close()
}
