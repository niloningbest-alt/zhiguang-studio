import {spawn,spawnSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {createStudio,workspaceId} from './core/server.mjs'

const local=name=>fileURLToPath(new URL(name,import.meta.url))
for(const name of ['ffmpeg','ffprobe']){
  const key=name.toUpperCase()+'_PATH'
  const bundled=local('./tools/'+name+'.exe')
  if(existsSync(bundled))process.env[key]=bundled
  const exe=process.env[key]||name
  const info=spawnSync(exe,['-version'],{windowsHide:true,timeout:8000,encoding:'utf8'})
  if(info.status===0)console.log(info.stdout.split(/\r?\n/)[0])
  else console.warn('未找到可用的 '+name+'，本机剪辑和原件校验不可用。请完整解压启动包，或将 '+name+'.exe 放入程序的 tools 目录。')
}
if(!['product.png','actor.png','dialogue.mp4','silent.mp4','show.mp4','show2.mp4','product.mp4'].every(f=>existsSync(local('./fixtures/kit/'+f))))
  console.warn('合成测试素材不完整。可使用自选原件，或按 integration/README.md 生成测试素材。')
const port=47831
const home='http://127.0.0.1:'+port
function show() {
  console.log('织光 Studio G3 · 仅本机，外部调用关闭    '+home)
  if(process.platform==='win32' && !process.argv.includes('--no-open')){
    spawn('rundll32.exe',['url.dll,FileProtocolHandler',home],{windowsHide:true,stdio:'ignore'})
      .on('error',()=>console.log('请在浏览器打开上方地址。')).unref()
  }
}
try {
  const check=process.argv.includes('--check')
  const app=await createStudio(check?{port:0,dbPath:':memory:'}:{port})
  if(check){
    try {
      const r=await fetch(app.url)
      if(!r.ok||!(await r.text()).includes('织光 Studio · G3 本机工作台'))throw Error('HTTP')
      console.log('本机工作台启动检查通过 · HTTP 200')
    }finally{await app.close()}
  }else{
    show()
    console.log('保留此窗口即可继续操作。按 Ctrl+C 关闭服务，下一次启动时保留进度。')
    process.once('SIGINT',app.close)
    process.once('SIGTERM',app.close)
  }
} catch(error) {
  let running=false
  if(error.code==='EADDRINUSE') {
    try {
      const r=await fetch(home,{redirect:'error',signal:AbortSignal.timeout(3000)})
      running=r.ok && r.headers.get('x-zg-workspace')===workspaceId() && r.headers.get('set-cookie')?.startsWith('zg_'+port+'=') &&
        (await r.text()).includes('织光 Studio · G3 本机工作台')
    } catch {}
  }
  if(running) show()
  else {
    console.error(error.code==='EADDRINUSE'?'端口 '+port+' 已被其他目录的工作台或其他程序占用。未打开浏览器，未写入本目录的数据库。请先关闭占用端口的程序。':'无法启动，请检查程序文件及数据目录。')
    process.exitCode=1
  }
}
