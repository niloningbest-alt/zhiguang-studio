// Build just the offline module graph. No package manager, server, or network in the preview.
import { readFileSync, writeFileSync } from 'node:fs'
import { posix } from 'node:path'
import { page } from '../ui/page.mjs'

const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replaceAll('\r','')
const graph=new Map()
const units=[]
function bundle(path) {
  if(graph.has(path)) return graph.get(path)
  if(!/^(?:contracts|catalog|adapters|planning|core|ui|fixtures)\/[\w/-]+\.mjs$/.test(path))
    throw Error('Unsupported module '+path)
  const id='module'+graph.size
  graph.set(path,id)
  let source=read(path)
  if(path==='fixtures/mock.mjs') source=source
    .replace(/^import .* from 'node:crypto'$/m,'')
    .replace(/const tag = createHash\(.*$/m,"const tag = 'preview-'+bound.scope_id+'-'+bound.plan_version")
  const names=[]
  source=source.replace(/^import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"];?/gm,(_,symbols,ref)=>{
    const child=bundle(posix.join(posix.dirname(path),ref))
    return 'const {'+symbols.replace(/\s+as\s+/g,':')+'}='+child
  }).replace(/^export (?:async )?(?:function|const|let|class) (\w+)/gm,(start,name)=>{
    names.push(name)
    return start.slice(7)
  })
  if(/^(?:import|export)\s/m.test(source)||source.includes('createHash(')) throw Error('Review module '+path)
  if(path==='ui/app.mjs') {
    source=source.replaceAll('本机模拟 · 实扣 ¥ 0','独立预览 · 实扣 ¥ 0')
      .replaceAll('本机离线模拟　·','独立预览，仅保存在此浏览器　·')
      .replaceAll('本机保存操作记录','预览数据仅保存在此浏览器，与本机服务分开')
    units.push('await (async function startPreview(fetch){\n'+source+'\n})(previewRequest)')
  } else units.push('const '+id+'=(()=>{\n'+source+'\nreturn {'+names.join(',')+'}\n})()')
  return id
}

const c1=bundle('contracts/c1.mjs')
const engine=bundle('core/engine.mjs')
units.push('const {initialState,apply}='+engine+';const {requireC1}='+c1+';\n'+read('integration/offline-adapter.js'))
bundle('ui/app.mjs')
const script=units.join('\n')
const html=page()
  .replace(/<link rel="stylesheet" href="\/([\w./-]+\.css)">/g,(_,p)=>'<style>'+read(p)+'</style>')
  .replace('<script type="module" src="/ui/app.mjs"></script>',
    ()=>'<script type="module">'+script.replaceAll('</script','<\\/script')+'</script>')
  .replace('织光 Studio · G3 本机工作台','织光 Studio · 独立体验版')
  .replace('<head>',`<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; media-src data: blob:; base-uri 'none'; form-action 'none'">`)
if(!html.includes('startPreview(fetch)') || html.includes('href="/ui/')) throw Error('Incomplete offline preview')
const file=new URL('../../Zhiguang-Studio-G3.html',import.meta.url)
writeFileSync(file,html)
console.log(file.pathname)
