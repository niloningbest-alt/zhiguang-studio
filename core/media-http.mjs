import {mkdtemp,rm,open,mkdir,copyFile} from 'node:fs/promises'
import {createWriteStream} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {pipeline} from 'node:stream/promises'
import {fileURLToPath} from 'node:url'
import {ACCOUNT,checkCommand,requireC1 as guard} from '../contracts/c1.mjs'
import {mediaName} from '../contracts/g3.mjs'
import {generateOffline,registerRaw,registerImage} from '../adapters/media/index.mjs'
import {applyLocal,selected,worker} from './production.mjs'
import {verifyOriginals,presets} from './originals.mjs'
import {rejected} from './store.mjs'

const limit={image:32*1024**2,raw:512*1024**2}
async function upload(req,dir,kind,fn){
  const size=Number(req.headers['content-length'])
  guard(Number.isSafeInteger(size)&&size>0&&size<=limit[kind],'TOO_LARGE','请核对文件大小，PNG 最多 32 MB，MP4 最多 512 MB')
  guard(req.headers['content-type']===(kind==='image'?'image/png':'video/mp4'),'CONTENT_TYPE','仅支持 PNG 原图和 MP4 原片')
  const file=join(dir,randomUUID()+'.part')
  try{
    const hash=createHash('sha256')
    await pipeline(req,async function* (chunks){
      for await(const chunk of chunks){hash.update(chunk);yield chunk}
    },createWriteStream(file,{flags:'wx',mode:0o600}))
    return await fn(file,hash.digest('hex'))
  }finally{await rm(file,{force:true})}
}
function media(state,id){
  for(const ref of state.studio.library.assets)if(ref.original?.asset_id===id)return ref.original
  for(const b of state.batches)for(const s of b.scopes)for(const r of s.local?.runs??[])
    if(r.cut?.asset_id===id&&r.cut.account_id===state.account_id)return r.cut
}
async function stream(req,res,file,headers,asset,download){
  const fd=await open(file,'r')
  try {
    const {size}=await fd.stat()
    guard(!asset||asset.bytes===size,'ASSET_INVALID','文件大小已变化，请核对本机媒体库')
    const range=req.headers.range
    let start=0,end=size-1
    if(range){
      const m=/^bytes=(\d*)-(\d*)$/.exec(range)
      if(m){
        start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]))
        if(m[1]&&m[2])end=Math.min(end,Number(m[2]))
      }
      if(!m||!Number.isSafeInteger(start)||start>end){
        res.writeHead(416,{...headers,'Content-Range':'bytes */'+size})
        return res.end()
      }
    }
    res.writeHead(range?206:200,{...headers,'Content-Type':asset?.kind==='cut'?'video/mp4':'image/png',
      'Accept-Ranges':'bytes','Content-Length':end-start+1,
      ...(range&&{'Content-Range':'bytes '+start+'-'+end+'/'+size}),
      ...(download&&asset?.kind==='cut'&&{'Content-Disposition':'attachment; filename="Zhiguang-'+asset.work_id+'-V'+asset.revision+'.mp4"'})})
    if(req.method==='HEAD')return res.end()
    await pipeline(fd.createReadStream({start,end,autoClose:false}),res)
  }finally{await fd.close()}
}
export async function nativeMedia(dbPath,engine,options={}){
  const temp=dbPath===':memory:'
  const dir=temp?await mkdtemp(join(tmpdir(),'zg-media-')):join(dirname(dbPath),'media')
  const kitDir=options.kitDir??fileURLToPath(new URL('../fixtures/kit/',import.meta.url))
  const bound={...engine,apply:(state,c,t)=>applyLocal(dir,state,c,t,options.render?null:kitDir)}
  let bg
  return {engine:bound,
    start(store){bg=worker(store,{dir,kitDir,render:options.render,editor:options.editor,lookup:options.lookup})},
    async close(){await bg?.close();if(temp)await rm(dir,{recursive:true,force:true})},
    wake(c){if(['LocalSample','Resume','Reconcile','ResumeLocal','ApproveRemainder'].includes(c.operation))
      bg.wake(c.scope_id,c.operation==='ResumeLocal'?c.command_id:null)},
    async route(req,res,path,query,store,headers,reply){
      try{
        if(['GET','HEAD'].includes(req.method)){
          const kit=/^\/api\/kit\/(actor|product)$/.exec(path)
          if(kit)return await stream(req,res,join(kitDir,kit[1]+'.png'),headers)
          const id=/^\/api\/media\/([a-zA-Z0-9_-]+)$/.exec(path)?.[1]
          const a=id&&media(JSON.parse(store.snapshot()),id)
          guard(a,'ASSET_NOT_LOCAL','未登记的媒体编号')
          return await stream(req,res,join(dir,mediaName(a)),headers,a,query==='download=1')
        }
        guard(req.method==='POST','METHOD','操作方式不支持')
        let c
        try{c=JSON.parse(decodeURIComponent(req.headers['x-zg-command']))}catch{guard(false,'BAD_JSON','请从工作台选择文件')}
        checkCommand(c)
        await mkdir(dir,{recursive:true,mode:0o700})
        const trusted={images:[]}
        let committed=false
        function commit(){
          const result=store.execute(c,trusted)
          committed=result.http===200&&!result.replayed
          return result
        }
        async function submit(){
          if(path==='/api/kit'&&c.operation==='Studio'&&c.area==='kit'){
            guard(Object.hasOwn(presets,c.input.preset)&&c.input.confirm===true,'BAD_STORY','请先确认本次演练')
            for(const name of c.input.preset==='pair'?['product','actor']:['product']){
              trusted.images.push(await generateOffline({dir,kind:'image',ctx:{account_id:ACCOUNT,sku_id:name==='product'?'VEST-GRAY':null},
                render:({file})=>copyFile(join(kitDir,name+'.png'),file)}))
            }
            return commit()
          }
          const raw=path==='/api/raw'&&c.operation==='ImportRaw'
          guard(raw||path==='/api/original'&&c.operation==='Studio'&&c.area==='original','INVALID','请核对任务类型')
          return upload(req,dir,raw?'raw':'image',async(file,hash)=>{
            const replay=store.replayMedia(c,hash)
            if(replay)return replay
            if(raw){
              const state=JSON.parse(store.snapshot())
              const {b,s,ctx,plan}=selected(state,c)
              guard(!s.story.kit,'SCOPE_MISMATCH','演练片与自选原片分开使用')
              verifyOriginals(dir,state,b,s,s.local?.runs.at(-1)?.approved_quote)
              const shot=plan.segments[c.segment_no-1]
              guard(shot,'SEGMENT_SET_INVALID','段号不符')
              trusted.raw=await registerRaw({dir,file,ctx,shot})
            }else trusted.images.push(await registerImage({dir,file,account_id:ACCOUNT,sku_id:c.input.sku_id??null}))
            guard((trusted.raw??trusted.images[0]).sha256===hash,'ASSET_INVALID','原件在登记前已变化，请重新选择')
            // The commit repeats the receipt check under BEGIN IMMEDIATE for racing requests.
            return commit()
          })
        }
        let result
        try{
          result=await submit()
        }finally{
          // Never use asset IDs from a command or an earlier receipt for cleanup.
          if(!committed)for(const asset of [...trusted.images,trusted.raw].filter(Boolean))
            await rm(join(dir,mediaName(asset)),{force:true})
        }
        reply(res,result)
      }catch(e){
        if(res.headersSent){res.destroy();return}
        const safe=/^[A-Z]+_[A-Z_]+$/.test(e.code)&&!e.code.startsWith('ERR_')
        const text=e.code==='ENOENT'?'缺少本机原件或测试素材，请核对启动包。':safe?e.message:'读取失败，请检查文件格式、完整性和 FFmpeg。'
        reply(res,rejected(e.code==='ENOENT'?404:400,safe?e.code:'ASSET_INVALID',text,'请核对本机素材后重试。'))
      }
    }}
}
