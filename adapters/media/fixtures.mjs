// Synthetic media for both local and HTTP tests. No external inputs.
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {sample} from '../../contracts/g3-sample.mjs'

export const render=async ({file,kind,shot})=>{
  const image=kind==='image', sound=shot?.audio==='dialogue'
  await promisify(execFile)(process.env.FFMPEG_PATH || 'ffmpeg',[
    '-nostdin','-v','error','-f','lavfi','-i','color=c=navy:s=90x160:r=10',
    ...sound?['-f','lavfi','-i','sine=frequency=440:sample_rate=44100','-c:a','aac']:[],
    ...image?['-frames:v','1']:['-t',String(shot.duration_ms/1000),'-c:v','libx264','-preset','ultrafast'],
    file],{windowsHide:true,timeout:30000})
}
export const fixture=async t=>{
  const dir=await mkdtemp(join(tmpdir(),'zg-media-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return {dir,...sample()}
}
