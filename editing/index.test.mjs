import test from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createHash} from 'node:crypto'
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {sample} from '../contracts/g3-sample.mjs'
import {mediaName} from '../contracts/g3.mjs'
import {cut} from './index.mjs'

const run=promisify(execFile)
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const ffmpeg=(...args)=>run(process.env.FFMPEG_PATH||'ffmpeg',['-nostdin','-v','error',...args],
  {windowsHide:true,encoding:'buffer',maxBuffer:8*1024*1024})

// Each input carries a different test tone all the way to the last frame.
// This measures timing and muting. No speech or product quality is inferred.
async function fixture(t) {
  const data=sample(), {edit,assets,plan}=data
  data.dir=await mkdtemp(join(tmpdir(),'zg-cut-'))
  t.after(()=>rm(data.dir,{recursive:true,force:true}))
  plan.duration_ms=21000
  for(const [i,a] of assets.entries()) {
    const secs=i?11:10, audio=i?'mute':'dialogue', duration_ms=secs*1000
    const shot=plan.segments[i]
    const person={asset_id:'ACTOR',sku_id:null,kind:'person',approved:true}
    shot.references.push(person)
    shot.asset_ids.push(person.asset_id)
    Object.assign(shot,{audio,duration_ms,person:true,outfit:'灰色背心',
      start_ms:i?10000:0,end_ms:i?21000:10000})
    Object.assign(edit.payload.segments[i],{audio,duration_ms})
    const file=join(data.dir,mediaName(a))
    await ffmpeg('-f','lavfi','-i','color=c='+(i?'blue':'red')+':s=144x256:r='+(i?30:25)+':d='+secs,
      '-f','lavfi','-i','sine=f='+(i?880:440)+':r=48000:d='+secs,
      '-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',file)
    const bytes=await readFile(file)
    Object.assign(a,{asset_ids:[...shot.asset_ids],bytes:bytes.length,sha256:sha(bytes),duration_ms,
      width:144,height:256,has_audio:true})
  }
  return data
}

test('A15 · 仅链接、账号或修订错位时在剪辑前按段拒收',async()=>{
  const data=sample()
  const bad=structuredClone(data)
  bad.edit.payload.segments[1].url='https://invalid.example/no-file'
  delete bad.edit.payload.segments[1].asset_id
  await assert.rejects(cut(bad),{code:'ASSET_NOT_LOCAL',segment_no:2})
  for(const [key,code] of [['account_id','SCOPE_MISMATCH'],['scope_id','SCOPE_MISMATCH'],
    ['batch_id','SCOPE_MISMATCH'],['work_id','SCOPE_MISMATCH'],['revision','STALE_VERSION'],
    ['plan_version','STALE_VERSION'],['story_id','STALE_VERSION']]) {
    const changed=structuredClone(data)
    changed.assets[0][key]='other'
    await assert.rejects(cut(changed),{code,segment_no:1})
  }
})

async function verifyCadence(file,frames){
  const {stdout}=await run(process.env.FFPROBE_PATH||'ffprobe',['-v','error','-select_streams','v:0',
    '-show_entries','stream=avg_frame_rate,duration,nb_frames:packet=pts_time,duration_time',
    '-of','json','-protocol_whitelist','file','-f','mov','-i',file],{windowsHide:true})
  const {streams:[video],packets}=JSON.parse(stdout)
  assert.equal(video.avg_frame_rate,'25/1')
  assert.equal(+video.nb_frames,frames)
  assert.equal(+video.duration,frames/25)
  assert.equal(packets.length,frames)
  for(const [i,p] of packets.sort((a,b)=>a.pts_time-b.pts_time).entries()){
    assert.equal(+p.pts_time,i/25)
    assert.equal(+p.duration_time,0.04)
  }
}

test('A16 · 10+11 秒按清单剪辑，实测画面切点、音频尾部及展示段静音',async t=>{
  const data=await fixture(t)
  data.assets.reverse()
  const {asset,payload}=await cut(data)
  assert.deepEqual(payload.timeline.map(s=>[s.asset_id,s.start_ms,s.end_ms]),
    [['RAW-1',0,10000],['RAW-2',10000,21000]])
  assert.equal(payload.checks.cuts[0].at_ms,10000)
  assert.ok(payload.checks.manual_review.length)
  assert.equal(payload.checks.video.frames,525)
  assert.equal(payload.cut_asset_id,asset.asset_id)
  assert.equal(asset.has_audio,true)
  assert.equal(asset.duration_ms,21000)
  assert.deepEqual([asset.width,asset.height],[720,1280])
  const file=join(data.dir,mediaName(asset))
  await verifyCadence(file,525)
  const bytes=await readFile(file)
  assert.equal(sha(bytes),asset.sha256)
  assert.equal(bytes.length,asset.bytes)
  const input=['-protocol_whitelist','file','-f','mov','-i',file]
  for(const [time,channel] of [['9.96',0],['10.00',2]]) {
    const {stdout}=await ffmpeg(...input,'-ss',time,'-frames:v','1','-vf','scale=2:2',
      '-pix_fmt','rgb24','-f','rawvideo','pipe:1')
    assert.ok(stdout[channel]>200)
  }
  const {stdout}=await ffmpeg(...input,'-map','0:a:0','-ac','1','-ar','48000','-f','s16le','pipe:1')
  assert.ok(stdout.length>=21000*96-2048)
  assert.ok(stdout.subarray(9990*96,10000*96).some(x=>x>32))
  assert.ok(stdout.subarray(10022*96).every(x=>x===0))
})

test('A16 · 单段 11 秒展示独立成片，去除原声，不加开头或字幕轨',async t=>{
  const data=await fixture(t)
  const {edit,plan,assets}=data
  for(const list of [plan.segments,edit.payload.segments,assets]) {
    list.shift()
    list[0].segment_no=1
  }
  plan.duration_ms=11000
  Object.assign(plan.segments[0],{start_ms:0,end_ms:11000})
  edit.payload.segment_count=1
  const {asset,payload}=await cut(data)
  assert.deepEqual(payload.checks.cuts,[])
  assert.equal(payload.timeline.length,1)
  assert.equal(payload.timeline[0].start_ms,0)
  assert.equal(asset.duration_ms,11000)
  await verifyCadence(join(data.dir,mediaName(asset)),275)
  assert.equal(asset.has_audio,false)
  const {stdout}=await run(process.env.FFPROBE_PATH||'ffprobe',['-v','error','-show_entries',
    'stream=codec_type,codec_name,width,height','-of','json','-protocol_whitelist','file','-f','mov',
    '-i',join(data.dir,mediaName(asset))],{windowsHide:true})
  assert.deepEqual(JSON.parse(stdout).streams,[{codec_type:'video',codec_name:'h264',width:720,height:1280}])
})

test('A30 · 缺片、重号、错款、异人、损坏逐段退回，保留合格文件',async t=>{
  const data=await fixture(t)
  const no2=async (fn,code)=>{
    const bad=structuredClone(data)
    fn(bad)
    await assert.rejects(cut(bad),{code,segment_no:2,message:/第 2 段/})
  }
  await no2(x=>x.edit.payload.segments.pop(),'SEGMENT_SET_INVALID')
  await no2(x=>x.edit.payload.segments[1].segment_no=1,'SEGMENT_SET_INVALID')
  await no2(x=>x.assets[1].sku_id='TOP-BEIGE','SCOPE_MISMATCH')
  await no2(x=>x.assets[1].asset_ids[1]='OTHER','SCOPE_MISMATCH')
  await no2(x=>{
    x.plan.segments[1].references[1].asset_id='OTHER'
    x.plan.segments[1].asset_ids[1]='OTHER'
    x.assets[1].asset_ids[1]='OTHER'
  },'SCOPE_MISMATCH')
  const [first,second]=data.assets, file=join(data.dir,mediaName(second))
  const damaged=Buffer.alloc(second.bytes)
  await writeFile(file,damaged)
  await no2(()=>{},'ASSET_INVALID')
  await no2(x=>x.assets[1].sha256=sha(damaged),'ASSET_INVALID')
  assert.equal(sha(await readFile(join(data.dir,mediaName(first)))),first.sha256)
  assert.deepEqual((await readdir(data.dir)).sort(),['RAW-1.mp4','RAW-2.mp4'])
})
