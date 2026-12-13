import {execFile} from 'node:child_process'
import {randomUUID,createHash} from 'node:crypto'
import {createReadStream,constants} from 'node:fs'
import {copyFile,lstat,mkdir,open,realpath,rename,statfs,unlink} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {promisify} from 'node:util'
import {mediaName} from '../../contracts/g3.mjs'
import {check,checkMedia,imageOwner,MediaError,shotBinding} from './validation.mjs'

const run=promisify(execFile)
export const maxBytes=kind => (kind==='image'?32:512)*1024*1024

// Paths are private service inputs. Reject URLs, Windows shares and device paths
// before doing any filesystem access. The public API must never accept paths.
function local(path,n) {
  check(typeof path==='string' && path.length && !path.includes('\0') &&
    !/^[\\/]{2}|^[a-z]+:(?![\\/])/i.test(path.replace(/^[A-Za-z]:[\\/]/,'')) &&
    !path.replace(/^[A-Za-z]:[\\/]/,'').includes(':') && !/^[\\/]{2}/.test(resolve(path)),
    'ASSET_NOT_LOCAL','请先将文件保存到本机数据区',n)
  return resolve(path)
}

async function dataDir(dir,n) {
  const output=local(dir,n)
  await mkdir(output,{recursive:true})
  check((await lstat(output)).isDirectory(),'ASSET_NOT_LOCAL','请核对本机素材目录',n)
  return local(await realpath(output),n)
}

async function signature(file,size,image,n) {
  const handle=await open(file,'r')
  try {
    const head=Buffer.alloc(12)
    await handle.read(head,0,12,0)
    if(image) {
      const tail=Buffer.alloc(12)
      await handle.read(tail,0,12,size-12)
      check(head.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) &&
        tail.equals(Buffer.from('0000000049454e44ae426082','hex')),
        'ASSET_INVALID','请提供完整的 PNG 图片',n)
    } else {
      check(head.toString('latin1',4,8)==='ftyp','ASSET_INVALID','请提供完整的 MP4 原片',n)
    }
  } finally { await handle.close() }
}

async function inspect(file,bytes,shot) {
  const n=shot?.segment_no, image=!shot
  await signature(file,bytes,image,n)
  // A forced demuxer, disabled external MOV tracks and a file-only protocol
  // whitelist keep playlists, redirects and remote dependencies out of probing.
  const input=['-protocol_whitelist','file','-f',image?'png_pipe':'mov',
    ...image?[]:['-enable_drefs','0','-use_absolute_path','0'],
    '-max_pixels','16777216','-i',file]
  const options={windowsHide:true,timeout:120000,maxBuffer:128*1024}
  try {
    const {stdout,stderr}=await run(process.env.FFPROBE_PATH || 'ffprobe',[
      '-v','error','-show_entries','stream=codec_type,codec_name,width,height,duration:stream_disposition=attached_pic',
      '-of','json',...input],options)
    const {streams}=JSON.parse(stdout)
    const videos=streams.filter(s=>s.codec_type==='video'), [video]=videos
    const audio=streams.filter(s=>s.codec_type==='audio')
    check(!stderr.trim() && videos.length===1 && !video.disposition?.attached_pic &&
      (image ? video.codec_name==='png' && !audio.length : audio.length<=1),
      'ASSET_INVALID','请核对画面、音轨和文件格式',n)
    const media={width:video.width,height:video.height,has_audio:Boolean(audio.length)}
    if(!image) media.duration_ms=Math.round(Number(video.duration)*1000)
    checkMedia(media,shot)
    const decoded=await run(process.env.FFMPEG_PATH || 'ffmpeg',[
      '-nostdin','-v','error','-xerror','-err_detect','crccheck+explode',...input,
      '-map','0:v:0','-map','0:a?','-f','null','-'],options)
    check(!decoded.stderr.trim(),'ASSET_INVALID','文件无法完整解码，请重新取回',n)
    return media
  } catch(error) {
    if(error instanceof MediaError) throw error
    check(error.code!=='ENOENT','MEDIA_TOOL_MISSING','请检查本机 FFmpeg 和 ffprobe 的安装位置',n)
    check(false,'ASSET_INVALID','媒体无法完整解码，请重新核对文件',n)
  }
}

async function store({dir,file,source='import',ctx,shot,kind}) {
  const n=shot?.segment_no
  const owner=kind==='raw'?shotBinding(ctx,shot):imageOwner(ctx)
  check(['import','local','offline','tianyue-mock'].includes(source),'ASSET_INVALID','请使用本机素材来源标识',n)
  let stage
  try {
    const path=local(file,n)
    const stat=await lstat(path)
    check(stat.isFile(),'ASSET_NOT_LOCAL','请提供本机普通文件',n)
    const input=local(await realpath(path),n)
    check(stat.size>=12 && stat.size<=maxBytes(kind),'ASSET_INVALID','文件为空、不完整或超出本机大小限制',n)
    const output=await dataDir(dir,n)
    const {bsize,bavail}=await statfs(output)
    check(bsize*bavail>=stat.size,'MEDIA_DISK_FULL','本机空间不足，请腾出空间后重试',n)
    stage=join(output,'.check-'+randomUUID())
    await copyFile(input,stage,constants.COPYFILE_EXCL)
    const {size:bytes}=await lstat(stage)
    check(bytes===stat.size,'ASSET_INVALID','转存期间文件已变化，请重新取回',n)
    const media=await inspect(stage,bytes,shot)
    const hash=createHash('sha256')
    for await(const chunk of createReadStream(stage)) hash.update(chunk)
    const asset={...owner,kind,asset_id:(kind==='raw'?'RAW-':'IMG-')+randomUUID(),
      ...media,bytes,sha256:hash.digest('hex'),source}
    if(kind==='image') Object.assign(asset,{approved:false,generated:!['import','local'].includes(source)})
    await rename(stage,join(output,mediaName(asset)))
    stage=undefined
    return asset
  } catch(error) {
    if(error instanceof MediaError) throw error
    check(error.code!=='ENOSPC','MEDIA_DISK_FULL','本机空间不足，请腾出空间后重试',n)
    check(error.code!=='ENOENT','ASSET_NOT_LOCAL','找不到本机文件，请先取回并核对',n)
    check(false,'ASSET_INVALID','无法读取或保存素材，请检查本机文件与目录权限',n)
  } finally {
    if(stage) await unlink(stage).catch(()=>{})
  }
}

export async function registerRaw({dir,file,source,ctx,shot}) {
  return store({dir,file,source,ctx,shot:structuredClone(shot),kind:'raw'})
}

export async function registerImage({dir,file,source,account_id,sku_id}) {
  return store({dir,file,source,ctx:{account_id,sku_id},kind:'image'})
}

// The producer owns only this temporary path. A callback never supplies a path
// to a different file, and the verified copy is what ultimately gets published.
export async function produce({dir,ctx,shot,kind,source},write) {
  const n=shot?.segment_no
  check(['video','image'].includes(kind),'ASSET_INVALID','请选择图片或视频',n)
  const video=kind==='video'
  const owner=video?shotBinding(ctx,shot):imageOwner(ctx)
  let file
  try {
    file=join(await dataDir(dir,n),'.part-'+randomUUID()+(video?'.mp4':'.png'))
    await write(file)
    return video?await registerRaw({dir,file,source,ctx:owner,shot})
      :await registerImage({dir,file,source,...owner})
  } catch(error) {
    if(error instanceof MediaError) throw error
    check(error.code!=='ENOSPC','MEDIA_DISK_FULL','本机空间不足，请腾出空间后重试',n)
    check(!['RECEIPT_UNKNOWN','ETIMEDOUT','TIMEOUT'].includes(error.code),'RECEIPT_UNKNOWN','回执未知，请先核对原任务或账单',n)
    check(false,'MEDIA_WRITE_FAILED','未能保存结果，请检查本机生成或文件取回步骤',n)
  } finally {
    if(file) await unlink(file).catch(()=>{})
  }
}
