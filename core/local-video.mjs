// Only the built-in fixture processor can pin a recipe. Never take paths or filters from a command or snapshot.
import {readFileSync} from 'node:fs'
import {copyFile,unlink} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify,isDeepStrictEqual} from 'node:util'
import {join} from 'node:path'
import {binding} from '../contracts/g3.mjs'
import {requireC1 as guard} from '../contracts/c1.mjs'
import {presets} from './originals.mjs'

const digest=data=>createHash('sha256').update(data).digest('hex')
const hash=file=>digest(readFileSync(file))
// Count returns of this shot, not the parity of the whole work. Once the built-in
// alternatives are exhausted, only a new, separately supplied clip can continue.
function sourceFor(key,take){
  const reframe=key!=='show'&&(take===2||take===3)
  return {reframe,source_key:take===1||reframe?key:key+take}
}
export function checkKit(kitDir,kit,n,{take,cuts,raw}){
  const key=Object.hasOwn(presets,kit)&&presets[kit].files[n-1]
  guard(key&&Number.isSafeInteger(take)&&take>1,'LOCAL_TASK','请先核对本机返工段号')
  const {source_key,reframe}=sourceFor(key,take)
  let sha
  try{sha=hash(join(kitDir,source_key+'.mp4'))}catch{}
  guard(sha&&!cuts.has(sha)&&(reframe||!raw.has(sha)),'KIT_EXHAUSTED',
    '第 '+n+' 段缺少可用演练素材，已退回的旧片不能再用。请补充新素材 '+source_key+'.mp4 或在创作台改用自选原片。')
}
function recipe(t,legacy=false){
  const {job:j,kit,shot}=t
  const preset=Object.hasOwn(presets,kit)&&presets[kit]
  const key=preset?.files?.[j.segment_no-1]
  guard(j.simulated&&j.agent==='video'&&j.approval_id&&j.task_id==='OFFLINE-'+j.request_id&&
    key&&j.segment_no===shot.segment_no&&shot.duration_ms===preset.durations[j.segment_no-1],
    'LOCAL_TASK','本机演练任务、段号或处理方式不匹配')
  const take=legacy?j.revision:t.take
  guard(Number.isSafeInteger(take)&&take>=1&&take<=j.revision,'LOCAL_TASK','缺少对应镜头的返工记录')
  // Pre-upgrade jobs keep their original pinned recipe. Output still passes the history check.
  const {reframe,source_key}=legacy
    ?{reframe:j.revision>1&&key!=='show',source_key:key==='show'&&j.revision%2===0?'show2':key}
    :sourceFor(key,take)
  const identity={...binding(j),segment_no:j.segment_no,model_id:j.model_id,asset_ids:j.asset_ids,
    config:j.config,amount_minor:j.amount_minor,approval_id:j.approval_id}
  return {version:1,processor:'studio-kit',kind:reframe?'reframe':'copy',kit,source_key,
    request_id:j.request_id,task_id:j.task_id,identity_sha256:digest(JSON.stringify(identity)),
    ...(!legacy&&{take}),...(reframe&&{frames:shot.duration_ms/40,scale:take%2===0?'0.075':'0.035'})}
}

export function pinKit(t,kitDir){
  const plan=recipe(t)
  const source_sha256=hash(join(kitDir,plan.source_key+'.mp4'))
  // Legacy copies have a pinned result digest. A transformed source digest is never a result digest.
  if(plan.kind==='copy')t.job.local_sha256=source_sha256
  t.job.local_processing={...plan,source_sha256}
}

export function verifyKit(t,kitDir){
  const j=t.job,p=j.local_processing
  if(!p&&!j.local_sha256)return null
  const plan=recipe(t,p?.take===undefined)
  const expected=plan.kind==='copy'?j.local_sha256:p?.source_sha256
  guard(/^[a-f0-9]{64}$/.test(expected)&&(!p?plan.kind==='copy':
    isDeepStrictEqual(p,{...plan,source_sha256:expected})),'LOCAL_TASK','本机处理记录或任务身份不符')
  const source=join(kitDir,plan.source_key+'.mp4')
  let actual
  try{actual=hash(source)}catch{}
  guard(actual===expected,'LOCAL_SOURCE','本机演练原件缺失或已变化')
  return {...plan,source,source_sha256:expected}
}

export async function fromKit(t,kitDir,file){
  const plan=verifyKit(t,kitDir)
  guard(plan,'LOCAL_TASK','未记录本机处理方式')
  if(plan.kind==='copy'){
    await copyFile(plan.source,file)
    guard(hash(file)===plan.source_sha256,'LOCAL_SOURCE','本机原件已变化')
    return
  }
  // Process a verified private copy so changing the package during encoding cannot switch the input.
  const input=file+'.source'
  try{
    await copyFile(plan.source,input)
    guard(hash(input)===plan.source_sha256,'LOCAL_SOURCE','本机原件已变化')
    const crop='scale=w=trunc(360*(1+'+plan.scale+'*sin(PI*n/'+plan.frames+')))*2:h=-2:eval=frame,crop=720:1280,setsar=1'
    await promisify(execFile)(process.env.FFMPEG_PATH||'ffmpeg',['-nostdin','-v','error','-protocol_whitelist','file',
      '-f','mov','-enable_drefs','0','-use_absolute_path','0','-i',input,'-map','0:v:0','-map','0:a?',
      '-vf',crop,'-c:v','libx264','-preset','veryfast','-crf','17','-pix_fmt','yuv420p','-c:a','copy','-f','mp4',file],
      {windowsHide:true,timeout:120000})
    guard(hash(file)!==plan.source_sha256,'ASSET_INVALID','重新构图没有产生新片段')
  }finally{await unlink(input).catch(()=>{})}
}
