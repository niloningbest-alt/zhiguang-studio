import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import './portable.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const browser=await chromium.launch({headless:true,executablePath:process.env.ZG_CHROME,args:['--disable-background-networking']})
try {
  const p=await browser.newPage({viewport:{width:1280,height:900}})
  const errors=[]
  p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('network')})
  p.setDefaultTimeout(9000)
  await p.goto(new URL('../../Zhiguang-Studio-G3.html',import.meta.url).href)
  await p.waitForSelector('.labels b')
  assert.match(await p.innerText('#sync'),/独立预览/)
  const click=async key=>{
    await p.locator(key+':visible').first().click()
    await p.waitForSelector('body:not([aria-busy])')
  }
  await click('.sample[data-review="VEST-GRAY"]')
  await click('[data-action=return]')
  await p.fill('[name=feedback]','领口颜色不符')
  await p.fill('[name=seconds]','10.3')
  for(const key of ['op=ReviewDecided','op=Generate','action=approve','op=ReviewDecided',
    'action=all','op=Finish']) await click('[data-'+key+']')
  const download=p.waitForEvent('download')
  await click('[data-op=Export]')
  const data=JSON.parse(await readFile(await (await download).path(),'utf8'))
  assert.equal(data.items.length,10)
  assert.equal(data.items[0].revision,2)
  assert.equal(data.charged_minor,0)
  await p.reload()
  await p.waitForSelector('.labels b')
  assert.deepEqual((await p.locator('.labels b').allTextContents()).map(Number),[34,4,2,0])
  assert.deepEqual(errors,[])
  console.log('独立预览通过，返工、确认、领取、交付 10 条、刷新恢复、无 HTTP 请求')
} finally { await browser.close() }
