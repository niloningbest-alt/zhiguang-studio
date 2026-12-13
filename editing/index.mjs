import {execFile} from 'node:child_process'
import {createHash, randomUUID} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {lstat, realpath, rename, unlink} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {promisify} from 'node:util'
import {binding, mediaName, validateEdit} from '../contracts/g3.mjs'

const run=promisify(execFile)
const frameMs=40, rate=48000, width=720, height=1280
const input=file=>['-protocol_whitelist','file','-f','mov','-enable_drefs','0',
  '-use_absolute_path','0','-max_pixels','16777216','-i',file]

function check(ok,code,message,n) {
  if(!ok) throw Object.assign(new Error((n?'第 '+n+' 段':'')+message),{code,...n?{segment_no:n}:{}})
}

async function invoke(probe,args,n) {
  const tool=probe ? process.env.FFPROBE_PATH||'ffprobe' : process.env.FFMPEG_PATH||'ffmpeg'
  try {
    const start=probe ? ['-v','error'] : ['-nostdin','-v','error','-xerror','-err_detect','explode']
    const {stdout,stderr}=await run(tool,[...start,...args],{
      windowsHide:true, timeout:180000, encoding:'buffer', maxBuffer:16*1024*1024})
    if(stderr.length) throw new Error()
    return probe ? JSON.parse(stdout.toString()) : stdout
  } catch(e) {
    check(e.code!=='ENOENT','MEDIA_TOOL_MISSING','请检查本机 FFmpeg 和 ffprobe 安装位置',n)
    check(false,n?'ASSET_INVALID':'CUT_FAILED',n?'原片无法完整解码，请重新取回':'样片无法编码或复核，请检查本机编码器和磁盘空间',n)
  }
}

async function signature(file,n) {
  try {
    const stat=await lstat(file)
    if(!stat.isFile() || !stat.size) throw new Error()
    const hash=createHash('sha256')
    for await(const bytes of createReadStream(file)) hash.update(bytes)
    return {sha256:hash.digest('hex'),bytes:stat.size}
  } catch {
    check(false,'ASSET_NOT_LOCAL','缺少可读的本机文件，请重新登记',n)
  }
}

// Decode the entire video to a null sink and retain only mono PCM for measurements.
async function inspect(file,n) {
  const {streams}=await invoke(true,['-show_entries',
    'stream=codec_type,codec_name,width,height,duration,start_time,nb_frames,avg_frame_rate:stream_disposition=attached_pic',
    '-of','json',...input(file)],n)
  const videos=streams.filter(s=>s.codec_type==='video'), [video]=videos
  const audios=streams.filter(s=>s.codec_type==='audio'), [audio]=audios
  check(videos.length===1 && !video.disposition?.attached_pic && audios.length<=1 &&
    video.width>0 && video.height>0 && +video.duration>0,'ASSET_INVALID','请核对视频轨、音轨和时长',n)
  const pcm=await invoke(false,[...input(file),'-map','0:v:0','-an','-f','null','-',
    ...audio?['-map','0:a:0','-ac','1','-ar',String(rate),'-f','s16le','pipe:1']:[]],n)
  return {video,audio,pcm,duration_ms:Math.round(video.duration*1000)}
}

function sound(pcm,start,end) {
  let peak=0, last=-1
  for(let i=Math.max(0,Math.round(start*rate/1000));i<Math.min(pcm.length/2,Math.round(end*rate/1000));i++){
    const level=Math.abs(pcm.readInt16LE(i*2))
    if(level>peak) peak=level
    if(level>32) last=i
  }
  return {peak,last_signal_ms:last<0?null:Math.round(last*1000/rate)}
}

function verify({edit,ctx,plan,assets}) {
  check(Array.isArray(plan?.segments) && plan.segments.length && Array.isArray(assets) &&
    assets.every(Boolean) && edit && ctx,'SEGMENT_SET_INVALID','请提供分镜与本机素材清单')
  try { validateEdit(edit,ctx,plan,assets) }
  catch(e) {
    const no=e.message.match(/第 (\d+) 段/)
    if(no) e.segment_no=Number(no[1])
    throw e
  }
  check(plan.product?.sku_id===ctx.sku_id && plan.product.account_id===ctx.account_id,
    'SCOPE_MISMATCH','分镜的账号或款式不一致')
  check(plan.ready && plan.review?.passed && !plan.issues?.length,'STORY_BLOCKED','请先通过分镜评审')
  let people, outfit
  return plan.segments.map((shot,i)=>{
    const n=i+1, record=edit.payload.segments[i]
    const found=assets.filter(a=>a.asset_id===record.asset_id), [a]=found
    check(found.length===1,'SEGMENT_SET_INVALID','素材编号有重复记录',n)
    check(!a.asset_id.startsWith('MOCK-') && /^[a-f0-9]{64}$/.test(a.sha256),
      'ASSET_NOT_LOCAL','请先登记本机原片',n)
    check(!shot.music && !shot.captions && (shot.kind!=='display'||shot.audio==='mute'),
      'ASSET_INVALID','请核对展示段静音、无字幕和无配乐要求',n)
    const refs=shot.references
    check(Array.isArray(refs) && refs.length && a.asset_ids?.length===refs.length &&
      shot.asset_ids?.length===refs.length && refs.every((r,j)=>r?.approved &&
        r.asset_id===a.asset_ids[j] && r.asset_id===shot.asset_ids[j] &&
        (r.account_id===undefined || r.account_id===ctx.account_id) &&
        (['person','scene'].includes(r.kind)?r.sku_id===null:r.sku_id===ctx.sku_id)),
      'SCOPE_MISMATCH','参考图、款式或审核状态与分镜不一致',n)
    const ids=refs.filter(r=>r.kind==='person').map(r=>r.asset_id).sort()
    check(Boolean(shot.person)===Boolean(ids.length),'SCOPE_MISMATCH','人物参考图不符',n)
    if(ids.length) {
      const key=JSON.stringify(ids)
      check(!people || people===key && outfit===shot.outfit,'SCOPE_MISMATCH','跨段人物或穿搭不一致',n)
      people=key
      outfit=shot.outfit
    }
    return {a,shot,n}
  })
}

async function prepare(dir,rows) {
  let start=0
  for(const row of rows) {
    const {a,shot,n}=row
    const file=join(dir,mediaName(a))
    const sig=await signature(file,n)
    check(sig.sha256===a.sha256 && sig.bytes===a.bytes,'ASSET_INVALID','原片大小或摘要不符，请重新取回',n)
    const {duration_ms,video,audio,pcm}=await inspect(file,n)
    check(video.width===a.width && video.height===a.height && Boolean(audio)===a.has_audio &&
      duration_ms===a.duration_ms && Math.abs(duration_ms-shot.duration_ms)<=100,
      'ASSET_INVALID','原片尺寸、时长或音轨不符',n)
    const dialogue=shot.audio==='dialogue'
    const offset=dialogue?Math.round(((+audio?.start_time||0)-(+video.start_time||0))*1000):0
    const soundMs=dialogue?Math.round(audio?.duration*1000):0
    if(dialogue) {
      check(audio && soundMs>0 && offset>=0 && offset+soundMs<=duration_ms+100 &&
        pcm.length/2*1000/rate>=soundMs-40,'ASSET_INVALID','对白音轨缺失或音画时长不符',n)
      row.signal=sound(pcm,0,soundMs)
      check(row.signal.peak>32,'ASSET_INVALID','对白段未检测到有效声音',n)
    }
    const frames=Math.ceil(Math.max(duration_ms,offset+soundMs)/frameMs)
    const end=start+frames*frameMs
    Object.assign(row,{file,frames,offset,soundMs,dialogue,start,end})
    start=end
  }
}

async function encode(rows,output) {
  const audio=rows.some(r=>r.dialogue), filters=[]
  for(const [i,r] of rows.entries()) {
    const duration=(r.end-r.start)/1000
    filters.push('['+i+':v:0]setpts=PTS-STARTPTS,scale=720:1280:force_original_aspect_ratio=decrease,'+
      'pad=720:1280:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=25,format=yuv420p,'+
      'tpad=stop_mode=clone:stop_duration=1,trim=end_frame='+r.frames+',setpts=N/(25*TB)[v'+i+']')
    if(audio) {
      const src=r.dialogue?'['+i+':a:0]asetpts=PTS-STARTPTS,aresample=48000,'+
        'aformat=channel_layouts=stereo,atrim=duration='+r.soundMs/1000+',adelay='+r.offset+'|'+r.offset+',apad':
        'anullsrc=r=48000:cl=stereo'
      filters.push(src+',atrim=duration='+duration+',asetpts=N/SR/TB[a'+i+']')
    }
  }
  const maps=[]
  for(const kind of audio?['v','a']:['v']) {
    if(rows.length>1) filters.push(rows.map((_,i)=>'['+kind+i+']').join('')+
      'concat=n='+rows.length+':v='+(kind==='v'?1:0)+':a='+(kind==='a'?1:0)+'['+kind+']')
    maps.push('-map','['+kind+(rows.length===1?'0':'')+']')
  }
  await invoke(false,[...rows.flatMap(r=>input(r.file)),'-filter_complex',filters.join(';'),...maps,
    '-map_metadata','-1','-map_chapters','-1','-sn','-dn','-c:v','libx264','-preset','veryfast',
    // Give the muxer a duration for the last frame too (concat uses a microsecond time base).
    '-r:v','25','-fps_mode:v','cfr','-crf','18','-pix_fmt','yuv420p',...audio?['-c:a','aac','-b:a','192k']:['-an'],
    '-movflags','+faststart','-n',output])
}

async function review(rows,output,ctx) {
  const {video,audio,pcm,duration_ms}=await inspect(output)
  check(video.width===width && video.height===height && video.codec_name==='h264' && video.avg_frame_rate==='25/1' &&
    duration_ms===rows.at(-1).end && Number(video.nb_frames)===duration_ms/frameMs &&
    Boolean(audio)===rows.some(r=>r.dialogue),'CUT_FAILED','样片画面、帧数、时长或音轨复核失败')
  const checks={video:{width,height,fps:25,codec:video.codec_name,frames:Number(video.nb_frames)},
    audio:[],cuts:[],continuity:{sku_id:ctx.sku_id,reference_ids:rows.map(r=>r.a.asset_ids)},
    manual_review:['对照实物核对样片款式、颜色及服饰细节']}
  if(rows.some(r=>r.shot.person)) checks.manual_review.push('核对出镜人物、穿搭和动作')
  if(audio) checks.manual_review.push('试听对白原声、尾音并核对口型')
  for(const [i,r] of rows.entries()) {
    if(i) {
      checks.cuts.push({at_ms:r.start,before_action:rows[i-1].shot.action,after_action:r.shot.action})
      checks.manual_review.push('在 '+r.start+' 毫秒切点核对动作衔接与声音过渡')
    }
    // AAC can smear a transient across one 1024-sample transform block.
    const margin=!r.dialogue && rows[i-1]?.dialogue?22:0
    const measured=sound(pcm,r.start+margin,r.end)
    if(r.dialogue) {
      const expected=r.start+r.offset+r.signal.last_signal_ms
      check(measured.peak>32 && measured.last_signal_ms>=expected-frameMs,
        'CUT_FAILED','样片对白尾音与原片不符',r.n)
    } else check(measured.peak<=32,'CUT_FAILED','展示段出现声音',r.n)
    checks.audio.push({segment_no:r.n,mode:r.shot.audio,source_has_audio:r.a.has_audio,
      measured_from_ms:r.start+margin,...measured,...r.dialogue?{source_last_signal_ms:r.signal.last_signal_ms}:{}})
  }
  return {duration_ms,has_audio:Boolean(audio),checks}
}

export async function cut({dir,edit,ctx,plan,assets}) {
  const rows=verify(structuredClone({edit,ctx,plan,assets}))
  const asset={...binding(ctx),kind:'cut',asset_id:'CUT-'+randomUUID(),width,height}
  check(typeof dir==='string' && dir && !/^[\\/]{2}|^[a-z]+:\/\//i.test(dir) &&
    !/^[\\/]{2}/.test(resolve(dir)),'ASSET_NOT_LOCAL','请使用本机素材目录')
  const root=await realpath(dir).catch(()=>null)
  check(root && !/^[\\/]{2}/.test(root),'ASSET_NOT_LOCAL','请核对本机素材目录')
  await prepare(root,rows)
  const stage=join(root,'.'+asset.asset_id+'.part.mp4')
  try {
    await encode(rows,stage)
    const {duration_ms,has_audio,checks}=await review(rows,stage,asset)
    Object.assign(asset,{duration_ms,has_audio,...await signature(stage)})
    const timeline=rows.map(({n,a,shot,start,end})=>({segment_no:n,asset_id:a.asset_id,start_ms:start,
      end_ms:end,source_duration_ms:a.duration_ms,audio:shot.audio}))
    await rename(stage,join(root,mediaName(asset)))
    return {asset,payload:{cut_asset_id:asset.asset_id,duration_ms,timeline,checks}}
  } catch(e) {
    await unlink(stage).catch(()=>{})
    if(e.code==='ENOSPC') check(false,'MEDIA_DISK_FULL','本机磁盘空间不足')
    throw e
  }
}
