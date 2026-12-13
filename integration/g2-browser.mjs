// Real Chromium, disposable profile. Both the SQLite UI and the single-file UI run the same actions.
import {createRequire} from 'node:module'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {createStudio} from '../core/server.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const fileMode=process.argv.includes('--portable')
const app=fileMode?null:await createStudio({dbPath:':memory:',port:0})
const browser=await chromium.launch({headless:true,executablePath:process.env.ZG_CHROME,args:['--disable-background-networking']})
const dir=new URL('../test-results/g2/',import.meta.url)
const save=process.env.ZG_EVIDENCE==='1'
const report={chrome:browser.version(),mode:fileMode?'IndexedDB':'SQLite',layouts:[],steps:[],failures:[]}
if(save) await mkdir(dir,{recursive:true})
const p=await browser.newPage({locale:'zh-CN',timezoneId:'Asia/Shanghai',acceptDownloads:true})
p.setDefaultTimeout(10000)
p.on('pageerror',e=>{report.failures.push(e.message);console.error(e.stack)})
p.on('request',r=>{if(/^https?:/.test(r.url()) && (!app||!r.url().startsWith(app.url+'/'))) report.failures.push('unexpected HTTP')})
const step=s=>{console.log(s);report.steps.push(s)}
const width=w=>p.setViewportSize({width:w,height:w<800?844:1000})
const find=s=>p.locator(s+':visible').first()
const click=async s=>{
  await find(s).click()
  await p.waitForSelector('body:not([aria-busy])')
}
const page=key=>click('[data-page='+key+']')
const op=key=>click('[data-op='+key+']')
const act=key=>click('[data-action='+key+']')
const set=(name,value)=>p.fill('[name='+name+']',String(value))
async function fit(name) {
  const excess=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
  const w=p.viewportSize().width
  assert.ok(excess<=1,name+' '+w+' overflow '+excess)
  report.layouts.push([name,w,excess])
}
async function snap(name) {
  await fit(name)
  if(!save) return
  await p.evaluate(()=>document.fonts.ready)
  await p.waitForSelector('#toast.show',{state:'hidden'})
  const buf=await p.screenshot({type:'jpeg',quality:78,animations:'disabled',fullPage:true})
  await writeFile(new URL(name+'-'+p.viewportSize().width+'.jpg',dir),buf)
}
const build=async()=>{
  await click('#build-story')
  await p.waitForSelector('.g-result')
}
async function layouts() {
  for(const id of ['create','library','models','drafts']){
    await page(id)
    for(const w of [320,390,768,1024,1280,1440]){
      await width(w)
      if((w===390||w===1440)&&id!=='drafts') await snap(id)
      else await fit(id)
    }
  }
  step('24 个页面宽度组合无横向溢出')
}
async function trial() {
  await page('create')
  await p.selectOption('[name=a_model]','ty-fast')
  await set('a_time',7)
  await p.selectOption('[name=b_model]','ty-pro')
  await build()
  assert.equal(await p.locator('.g-shot').count(),2)
  assert.match(await p.innerText('.g-shots'),/天悦 · 专业/)
  await set('target',2)
  assert.equal(await p.innerText('#g-total'),'¥ 5.36')
  await snap('story')
  await click('#send-story button')
  await op('PlanApproved')
  await op('Generate')
  assert.equal(await p.getAttribute('#seek','max'),'18')
  await click('[data-sec="7"]')
  assert.equal(await p.innerText('#frameMark'),'02 / 02')
  await act('return')
  await set('seconds','7.5')
  await set('feedback','核对外观颜色')
  await op('ReviewDecided')
  assert.match(await p.innerText('#main'),/导演复核 · 第 2 段/)
  await op('Generate')
  await act('approve')
  await op('ReviewDecided')
  await act('all')
  await op('Finish')
  const download=p.waitForEvent('download')
  await op('Export')
  const data=JSON.parse(await readFile(await (await download).path(),'utf8'))
  assert.deepEqual(data.references.map(r=>r.model_id),['ty-fast','ty-pro'])
  assert.deepEqual(data.items.map(row=>row.revision),[2,1])
  assert.equal(data.estimate_minor,804)
  assert.equal(data.charged_minor,0)
  await p.reload()
  await p.waitForSelector('.labels b')
  assert.equal(await p.inputValue('#batch'),data.batch_id)
  await click('[data-route=network]')
  await click('[data-tab=msg]')
  assert.match(await p.innerText('#main'),/灰色无袖背心/)
  await act('ledger')
  const sum=async()=>p.locator('dialog .l12-item summary strong').evaluateAll(rows=>
    rows.reduce((v,r)=>v+Math.round(+r.textContent.replace('¥','').trim()*100),0))
  assert.equal(await sum(),804)
  await act('roles')
  assert.equal(await sum(),804)
  await act('close')
  step('7 + 11 秒，两种模型，退回第二段、重审、补 1 条、导出 2 条、刷新、协作记录、两种汇总均为 804 分，实扣 0')
}
async function conflicts() {
  await act('studio')
  await page('models')
  await p.selectOption('#model-agent','writer')
  await p.selectOption('#model-id','text-plus')
  await click('#model-config button[type=submit]')
  await p.selectOption('#model-scenario','removed')
  await click('[data-model-refresh]')
  await page('create')
  await p.selectOption('[name=a_model]','')
  await build()
  assert.match(await p.innerText('.g-result'),/下架/)
  assert.equal(await p.locator('#send-story').count(),0)
  await click('[data-creative=revise]')
  await p.selectOption('[name=a_model]','ty-fast')
  await set('a_time',10)
  await build()
  assert.match(await p.innerText('.g-result'),/3–8/)
  await page('drafts')
  await click('[data-draft="P-0001"]')
  assert.match(await p.innerText('.g-result'),/目录 V1/)
  await page('models')
  await p.selectOption('#model-scenario','base')
  await click('[data-model-refresh]')
  step('角色独立配置、模拟刷新下架、时长冲突、旧任务快照')
  await page('library')
  await click('[data-lib-value=templates]')
  await click('[data-lib=new]')
  await p.setInputFiles('input[name=txt]',{name:'合成开头.txt',mimeType:'text/plain',
    buffer:Buffer.from('场景：窗边自然光\r\n人物：双人\r\n台词：看看红色长袖上衣。')})
  await p.waitForFunction(()=>document.querySelector('textarea[name=text]').value.includes('长袖'))
  await p.check('[name=locks][value=opening]')
  await click('[data-lib-form=saveTemplate] button[type=submit]')
  await click('[data-lib=use]')
  await click('[value=silent]+span')
  await build()
  await p.waitForSelector('[data-creative=allow]')
  assert.equal(await p.locator('#send-story').count(),0)
  await snap('locked')
  await click('[data-creative=allow]')
  assert.match(await p.innerText('.g-result'),/本次例外/)
  await p.waitForSelector('#send-story')
  await click('[data-creative=fresh]')
  await set('script','全网第一，保证有效，快买！')
  await set('max_rounds',1)
  await build()
  assert.match(await p.innerText('.g-columns'),/已到轮数上限/)
  await click('[data-creative=revise]')
  await set('script','')
  await p.check('[name=manual]')
  await p.check('[name=a_ref][value="EX-VEST-GRAY"]')
  await p.check('[name=b_ref][value="EX-TOP-BEIGE"]')
  await build()
  assert.match(await p.innerText('.g-result'),/不属于该款/)
  assert.equal(await p.locator('#send-story').count(),0)
  step('TXT 导入、锁定暂停、单次例外、低分剧本上限、手选异款图被拒')
}
try {
  await width(fileMode?390:1440)
  await p.goto(app?.url??new URL('../../Zhiguang-Studio-G2.html',import.meta.url).href)
  await act('studio')
  if(!fileMode) await layouts()
  await trial()
  if(!fileMode) {
    await width(390)
    await conflicts()
    await act('theme')
    await page('create')
    await fit('light')
  }
  assert.deepEqual(report.failures,[])
  if(save) await writeFile(new URL(fileMode?'portable.json':'browser.json',dir),JSON.stringify(report,null,2)+'\n')
  console.log('G2',report.mode,'OK')
} catch(err) {
  console.log((await p.locator('body').innerText()).slice(0,900))
  throw err
} finally {await browser.close();await app?.close()}
