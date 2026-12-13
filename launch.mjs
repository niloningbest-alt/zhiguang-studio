import {spawn} from 'node:child_process'
import {createStudio} from './core/server.mjs'

const port=47831
const home='http://127.0.0.1:'+port
function show() {
  console.log('织光 Studio · 仅本机离线演练    '+home)
  if(process.platform==='win32' && !process.argv.includes('--no-open')){
    spawn('rundll32.exe',['url.dll,FileProtocolHandler',home],{windowsHide:true,stdio:'ignore'})
      .on('error',()=>console.log('请在浏览器打开上方地址。')).unref()
  }
}
try {
  const app=await createStudio({port})
  show()
  console.log('保留此窗口即可继续操作。按 Ctrl+C 关闭服务，下一次启动时保留进度。')
  process.once('SIGINT',app.close)
  process.once('SIGTERM',app.close)
} catch(error) {
  let running=false
  if(error.code==='EADDRINUSE') {
    try {
      const r=await fetch(home,{redirect:'error',signal:AbortSignal.timeout(3000)})
      running=r.ok && r.headers.get('set-cookie')?.startsWith('zg_'+port+'=') &&
        (await r.text()).includes('织光 Studio · 本机离线模拟')
    } catch {}
  }
  if(running) show()
  else {
    console.error(error.code==='EADDRINUSE'?'本机端口被占用，未打开其他服务。':'无法启动，请检查程序文件及数据目录。')
    process.exitCode=1
  }
}
