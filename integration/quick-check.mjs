// Windows x64, offline. Provide only the three pinned tools and the matching FFmpeg ZIP.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp, mkdir, copyFile, readFile, writeFile, rm, stat, readdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {spawnSync} from 'node:child_process'

const [bin,zip]=process.argv.slice(2)
assert.ok(process.platform==='win32'&&bin&&zip,'Windows · node integration/quick-check.mjs 工具目录 FFmpeg压缩包')
const root=await mkdtemp(join(tmpdir(),'织光 quick-')), tools=join(root,'app','tools')
const file=name=>join(tools,name)
const digest=async f=>createHash('sha256').update(await readFile(f)).digest('hex')
const script=(await readFile(new URL('quick/Start.cmd',import.meta.url),'utf8')).replace(/\r?\n/g,'\r\n')
async function run(){
  const p=spawnSync('cmd.exe',['/d','/c','Start.cmd'],{cwd:root,windowsHide:true,timeout:60000,input:'',encoding:'utf8',
    env:{...process.env,ZG_TOOLS_OFFLINE:'1'}})
  assert.ifError(p.error)
  return {exit:p.status,started:p.stdout.includes('ENTER_APP')}
}
try{
  await mkdir(tools,{recursive:true})
  await mkdir(join(root,'zhiguang-data'))
  const marker=join(root,'zhiguang-data','keep.txt')
  await writeFile(marker,'keep')
  await writeFile(file('other.part'),'other')
  await writeFile(join(root,'Start.cmd'),script)
  await writeFile(join(root,'app','Start.cmd'),'@echo ENTER_APP\r\n@exit /b 0\r\n')
  await copyFile(resolve(bin,'ffprobe.exe'),file('ffprobe.exe'))
  const original=(await stat(file('ffprobe.exe'))).mtimeMs
  for(const n of ['ffmpeg.exe','node.exe'])await writeFile(file(n),'partial')
  for(const n of ['ffmpeg.part','node.part'])await writeFile(file(n),'corrupt')
  assert.deepEqual(await run(),{exit:1,started:false})
  for(const n of ['ffmpeg.exe','node.exe'])assert.equal(await readFile(file(n),'utf8'),'partial')
  await copyFile(resolve(bin,'node.exe'),file('node.part'))
  await copyFile(resolve(zip),file('ffmpeg.part'))
  assert.deepEqual(await run(),{exit:0,started:true})
  assert.equal((await stat(file('ffprobe.exe'))).mtimeMs,original)
  await writeFile(file('ffprobe.exe'),'partial')
  await copyFile(resolve(zip),file('ffmpeg.part'))
  assert.deepEqual(await run(),{exit:0,started:true})
  for(const name of ['node.exe','ffmpeg.exe','ffprobe.exe'])assert.equal(await digest(file(name)),await digest(resolve(bin,name)))
  assert.equal(await readFile(marker,'utf8'),'keep')
  assert.equal(await readFile(file('other.part'),'utf8'),'other')
  assert.ok(!(await readdir(tools)).some(name=>name.endsWith('.tmp')||name.endsWith('.bak')))
  assert.deepEqual(await run(),{exit:0,started:true})
  console.log('PASS Windows QuickStart · 坏缓存拒收，残缺 Node / FFmpeg / ffprobe 可修复，三个 SHA-256 一致，正常工具与无关文件不变，可重复启动')
}finally{await rm(root,{recursive:true,force:true,maxRetries:3})}
