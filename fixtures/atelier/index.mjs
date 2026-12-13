// D13 • Offline animation fixtures, independent of any platform or business account.
// node fixtures/atelier/index.mjs [output-directory]
import {spawn, execFile} from 'node:child_process'
import {once} from 'node:events'
import {mkdir, mkdtemp, rename, rm, stat, writeFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {join, resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {promisify} from 'node:util'

export const question='这件深灰色背心，你会怎么搭？'
export const answer='我喜欢配一条米白色的长裤。再戴一对小金耳环，就可以出门啦。'
const sampleRate=22050, fps=25
const clips={dialogue:10,show:11,show2:11,silent:7,product:11}
const names={actor:'actor.png',still:'product.png',...Object.fromEntries(Object.keys(clips).map(k=>[k,k+'.mp4']))}

function ffmpeg(){
  if(process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH
  try{return createRequire(import.meta.url).resolve('@ffmpeg-installer/win32-x64/ffmpeg.exe')}
  catch{return 'ffmpeg'}
}

async function speech(){
  // Use local SAPI tokens directly. Enumerating the current user's voice store can
  // fail in a managed Windows session even when the installed engine works.
  const script=String.raw`
$ErrorActionPreference='Stop'
function Get-AtelierSpeech([string] $line,[bool] $offscreen){
  $desktop='Speech\Voices\Tokens\TTS_MS_ZH-CN_HUIHUI_11.0'
  $modern='Speech_OneCore\Voices\Tokens\MSTTS_V110_zhCN_YaoyaoM'
  $tokens=if($offscreen){@($desktop,$modern)}else{@($modern,$desktop)}
  foreach($key in $tokens){
    try {
      $token=New-Object -ComObject SAPI.SpObjectToken
      $token.SetId("HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\$key",'',$false)
      $voice=New-Object -ComObject SAPI.SpVoice
      $stream=New-Object -ComObject SAPI.SpMemoryStream
      $stream.Format.Type=22
      $voice.AudioOutputStream=$stream
      $voice.Voice=$token
      if($offscreen){
        $voice.Rate=1
        [void]$voice.Speak(('<pitch absmiddle="-4">{0}</pitch>' -f $line),8)
      }else{
        $voice.Rate=2
        [void]$voice.Speak($line,16)
      }
      [byte[]]$pcm=$stream.GetData()
      if($pcm.Length -gt 10000){return [Convert]::ToBase64String($pcm)}
    } catch {continue}
  }
  throw 'Missing local zh-CN SAPI voice.'
}
Get-AtelierSpeech '${question}' $true
Get-AtelierSpeech '${answer}' $false
`
  const {stdout}=await promisify(execFile)('powershell.exe',[
    '-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')
  ],{windowsHide:true,maxBuffer:2*1024*1024,timeout:30000})
  const [q,a]=stdout.trim().split(/\s+/).map(line=>{
    const buf=Buffer.from(line,'base64'),samples=new Int16Array(buf.buffer,buf.byteOffset,buf.length/2)
    let first=samples.findIndex(s=>Math.abs(s)>100), last=samples.findLastIndex(s=>Math.abs(s)>100)
    if(first<0||last-first<sampleRate) throw Error('未读到完整中文语音')
    return samples.slice(Math.max(0,first-500),last+1100)
  })
  const intro=Math.round(.27*sampleRate), reply=intro+q.length+Math.round(.32*sampleRate)
  const track=new Int16Array(clips.dialogue*sampleRate)
  if(reply+a.length>track.length-.17*sampleRate)throw Error('本机语速过慢，无法保留完整的两句对白')
  track.set(q,intro)
  track.set(a,reply)
  // The listener is silent during the offscreen question. Drive her jaw from
  // the answer's short-time energy, including consonants and real pauses.
  function level(t){
    let sum=0
    const start=Math.floor(t*sampleRate)-reply
    for(let i=start-310;i<=start+560;i+=3)sum+=(a[i]||0)**2
    return Math.min(1,Math.sqrt(sum/291)/3700)
  }
  return {pcm:Buffer.from(track.buffer),mouth:t=>.18*level(t-.04)+.64*level(t)+.18*level(t+.04)}
}

async function encode(file,clip,draw,voice){
  const stream=spawn(ffmpeg(),[
    '-hide_banner','-loglevel','error','-nostdin','-f','rawvideo','-pix_fmt','rgba','-video_size','720x1280','-framerate',String(fps),'-i','pipe:0',
    ...(voice?['-f','s16le','-ar',String(sampleRate),'-ac','1','-i',voice.pcmFile,'-c:a','aac','-ar','48000','-ac','2','-b:a','128k']:['-an']),
    '-c:v','libx264','-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-threads','2','-movflags','+faststart','-t',String(clips[clip]),file
  ],{windowsHide:true,stdio:['pipe','ignore','pipe']})
  let diagnostic=''
  stream.stderr.setEncoding('utf8').on('data',chunk=>{diagnostic=(diagnostic+chunk).slice(-2048)})
  const completed=once(stream,'close')
  const onError=err=>stream.stdin.destroy(err)
  stream.once('error',onError)
  stream.stdin.on('error',()=>{})
  try {
    for(let n=0;n<clips[clip]*fps;n++){
      const frame=draw(clip,n/fps,voice?.mouth(n/fps)||0)
      if(!stream.stdin.write(frame.data()))await once(stream.stdin,'drain')
    }
    stream.stdin.end()
    const [exit]=await completed
    if(exit!==0)throw Error(diagnostic||'无法生成本机动画')
  } catch(error){
    stream.kill()
    await completed.catch(()=>{})
    throw Error(diagnostic||error.message,{cause:error})
  }
}

const pending=new Map()
export async function buildKit(dir){
  const dest=resolve(dir)
  if(!pending.has(dest))pending.set(dest,build(dest).finally(()=>pending.delete(dest)))
  return pending.get(dest)
}
async function build(dir){
  const files=Object.fromEntries(Object.entries(names).map(([key,name])=>[key,join(dir,name)]))
  const missing=[]
  for(const [key,path] of Object.entries(files)){
    const info=await stat(path).catch(err=>{if(err.code!=='ENOENT')throw err})
    if(!info?.size)missing.push(key)
  }
  if(!missing.length)return files
  await mkdir(dir,{recursive:true})
  const temp=await mkdtemp(join(dir,'.atelier-'))
  try{
    const {createStudio}=await import('./render.mjs')
    const draw=createStudio()
    for(const key of missing){
      const file=join(temp,names[key])
      if(key==='actor'||key==='still'){
        const frame=key==='actor'?draw('dialogue',3.2,0):draw('product',.2,0)
        await writeFile(file,frame.toBuffer('image/png'))
      }else{
        let voice
        if(key==='dialogue'){
          voice=await speech()
          voice.pcmFile=join(temp,'conversation.pcm')
          await writeFile(voice.pcmFile,voice.pcm)
        }
        await encode(file,key,draw,voice)
      }
      await rename(file,files[key])
    }
    return files
  }finally{await rm(temp,{recursive:true,force:true})}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  console.log(await buildKit(process.argv[2]||'test-results/atelier'))
}

