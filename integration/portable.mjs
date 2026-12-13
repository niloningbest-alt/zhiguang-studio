// Build an optional, isolated try-out. The SQLite edition remains authoritative.
import { readFileSync, writeFileSync } from 'node:fs'
import { page } from '../ui/page.mjs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replaceAll('\r','')
const body=p=>read(p).replace(/^import .*$/gm,'').replace(/^export /gm,'')
const components=body('contracts/c1.mjs')
const fixtures=body('fixtures/mock.mjs').replace(/const tag = createHash\(.*$/m,
  "const tag = 'preview-'+bound.sku_id+'-'+bound.plan_version")
const engine=body('core/engine.mjs')
const client=body('ui/app.mjs')
  .replaceAll('本机模拟 · 实扣 ¥ 0','独立预览 · 实扣 ¥ 0')
  .replaceAll('本机离线模拟　·','独立预览，仅保存在此浏览器　·')
  .replaceAll('本机保存操作记录','预览数据仅保存在此浏览器，与本机服务分开')
if(fixtures.includes('createHash(')||client.includes('import ')) throw Error('Review the browser build before exporting')
const adapter=read('integration/offline-adapter.js')
const script=`
${components}
const guard=requireC1
const simulate=(()=>{
${fixtures}
return simulate
})()
${engine}
${adapter}
await (async function startPreview(fetch){
${client}
})(previewRequest)
`
const html=page()
  .replace('<link rel="stylesheet" href="/ui/app.css">',()=>'<style>'+read('ui/app.css')+'</style>')
  .replace('<script type="module" src="/ui/app.mjs"></script>',
    ()=>'<script type="module">'+script.replaceAll('</script','<\\/script')+'</script>')
  .replace('织光 Studio · 本机离线模拟','织光 Studio · 独立体验版')
  .replace('<head>',`<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; media-src data: blob:; base-uri 'none'; form-action 'none'">`)
if(!html.includes('startPreview(fetch)') || html.includes('href="/ui/')) throw Error('Incomplete offline preview')
const file=new URL('../../Zhiguang-Studio-G1.html',import.meta.url)
writeFileSync(file,html)
console.log(file.pathname)
