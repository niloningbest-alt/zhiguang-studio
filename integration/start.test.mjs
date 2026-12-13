import test from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {tmpdir} from 'node:os'
import {join,extname} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {mkdtemp,mkdir,cp,readFile,writeFile,rm,stat} from 'node:fs/promises'
import {existsSync} from 'node:fs'

const run=promisify(execFile)
const source=fileURLToPath(new URL('../',import.meta.url))
test('修复 6 · A 可复用，B 同端口被拒，B 目录没有提前建库',async t=>{
  const root=await mkdtemp(join(tmpdir(),'zg-two-'))
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}))
  const a=join(root,'甲','app'),b=join(root,'乙','app')
  for(const dir of [a,b]){
    await mkdir(dir,{recursive:true})
    for(const name of ['core','contracts','ui','adapters','catalog','planning','fixtures/mock.mjs','design/v1.2/index.html'])
      await cp(join(source,name),join(dir,name),{recursive:true,filter:async file=>
        (await stat(file)).isDirectory()||['.mjs','.html','.css'].includes(extname(file))})
  }
  const {createStudio}=await import(pathToFileURL(join(a,'core','server.mjs')))
  const studio=await createStudio({port:0})
  try{
    const port=Number(new URL(studio.url).port)
    // Isolate the test from an owner's live 47831 listener. Only replace the port literal.
    const script=(await readFile(join(source,'launch.mjs'),'utf8')).replace('const port=47831','const port='+port)
    assert.ok(script.includes('const port='+port))
    const start=async dir=>{
      await writeFile(join(dir,'launch.mjs'),script)
      return run(process.execPath,['launch.mjs','--no-open'],{cwd:dir,windowsHide:true,timeout:20000})
    }
    const same=await start(a)
    assert.ok(same.stdout.includes(studio.url))
    const other=await start(b).catch(e=>e)
    assert.deepEqual({exit:other.code??0,opened:other.stdout.includes(studio.url),wrote:existsSync(join(root,'乙','zhiguang-data'))},
      {exit:1,opened:false,wrote:false})
    assert.match(other.stderr,/其他目录|另一目录/)
    assert.equal((await fetch(studio.url)).status,200)
  }finally{await studio.close()}
})
