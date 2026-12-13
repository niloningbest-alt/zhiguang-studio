// Asynchronous API described at https://ai.tianyue.xyz/docs/tianyue-api.html
// Only the loopback transport is enabled in G3. No upload or public requests.
import {createHash} from 'node:crypto'
import {createWriteStream} from 'node:fs'
import {pipeline} from 'node:stream/promises'
import {isDeepStrictEqual} from 'node:util'
import {binding} from '../../contracts/g3.mjs'
import {maxBytes,produce} from './files.mjs'
import {check,checkBinding,id,imageOwner,MediaError,positive,shotBinding} from './validation.mjs'

// The production profile is deliberately immutable. Neither UI parameters,
// environment variables nor credentials can enable it in this build.
export const TIANYUE_API=Object.freeze({
  origin:'https://api.tianyue.xyz',enabled:false,
  paths:Object.freeze({video:'/v1/videos',image:'/v1/video/generations'})
})

function endpoint(mockOrigin) {
  if(mockOrigin===undefined) return TIANYUE_API
  check(typeof mockOrigin==='string' && /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(mockOrigin) &&
    URL.canParse(mockOrigin) && new URL(mockOrigin).origin===mockOrigin,
    'EXTERNAL_DISABLED','真实平台调用已关闭，仅允许本机测试服务')
  return {origin:mockOrigin,paths:TIANYUE_API.paths,enabled:true}
}
const hash=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex')
const nonempty=s=>typeof s==='string' && s.trim().length>0

// A reference must be supplied by the service for a specific approved slot.
// The adapter never converts local filenames, data URLs or thumbnails to URLs.
function referenceUrl(value,n) {
  const url=typeof value==='string' && URL.canParse(value) ? new URL(value) : null
  check(url && ['http:','https:'].includes(url.protocol) && !url.username && !url.password &&
    /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) && !/\.(localhost|local|internal)$/i.test(url.hostname),
    'ASSET_MISSING','请核对参考图地址，仅接受已获授权的公开网址',n)
  return url.href
}

function submission({kind,ctx,shot,request_id,model_id,prompt,params,images=[]}) {
  const video=kind==='video', n=video?shot?.segment_no:undefined
  check((video || kind==='image') && id(request_id),'INVALID','请核对生成类型和请求编号',n)
  const owner=video?shotBinding(ctx,shot):imageOwner(ctx)
  check(Array.isArray(images),'ASSET_MISSING','请核对参考图清单',n)
  const urls=images.map(r=>{
    check(id(r?.asset_id) && r.approved===true && r.account_id===owner.account_id &&
      (r.sku_id===owner.sku_id || (r.sku_id===null && ['scene','person'].includes(r.kind))),
      'ASSET_UNREVIEWED','请核对每张参考图的账号、款式和审核结论',n)
    return referenceUrl(r.url,n)
  })
  if(video) {
    check(images.length===owner.asset_ids.length && images.every((r,i)=>r.asset_id===owner.asset_ids[i] &&
      r.sku_id===shot.references[i].sku_id),'ASSET_MISSING','请按分镜顺序补齐参考图网址',n)
    model_id=shot.model_id
    prompt=shot.prompt
  }
  check(nonempty(model_id) && !/\s/.test(model_id) && nonempty(prompt),
    'MODEL_UNAVAILABLE','请核对已选型号和生成提示词',n)
  const body={model:model_id,prompt,duration:1}
  if(params?.ratio) body.aspect_ratio=params.ratio
  if(params?.resolution) body.resolution=params.resolution
  if(video) {
    const seconds=shot.duration_ms/1000
    check(positive(seconds) && nonempty(body.resolution),'MODEL_DURATION','请核对整秒时长与视频分辨率',n)
    body.video_duration=seconds
    // Sending the actual length in duration for a per-call model can overcharge.
    if(model_id.endsWith('-se')) body.duration=seconds
    body.image_urls=urls
  } else if(urls.length) body.images=urls
  return {ticket:{...owner,request_id,kind,model_id,simulated:true,
    ...video?{duration_ms:shot.duration_ms,audio:shot.audio}:{}},body}
}

function readResult(json,ticket) {
  const n=ticket.segment_no, video=ticket.kind==='video'
  const row=video?json:json?.data ?? json
  const task_id=row?.task_id ?? row?.id
  const status=String(row?.status ?? (ticket.task_id?'':'queued')).toLowerCase()
  const state=status==='success'?'completed':status
  check(id(task_id) && (!ticket.task_id || ticket.task_id===task_id) &&
    (!video || !row.model || row.model===ticket.model_id) &&
    (video || !json.code || json.code==='success') &&
    ['queued','in_progress','completed','failed'].includes(state),
    'RECEIPT_UNKNOWN','任务回执不匹配，请核对原请求或账单，勿重新提交',n)
  const urls=state!=='completed'?[]:video
    ?[row.video_url,row.url,row.metadata?.url]
    :[row.data?.content_url,row.data?.media_url,row.data?.video_url,row.result_url,row.content_url,row.media_url,row.video_url]
  return {ticket:{...ticket,task_id,status:state},urls}
}

export function createTianyue({mockOrigin,getCredential,timeout_ms=15000}={}) {
  const {origin,paths,enabled}=endpoint(mockOrigin)
  check(enabled,'EXTERNAL_DISABLED','天悦真实端点未开放，无法创建、查询或取回线上任务')
  check(typeof getCredential==='function' && positive(timeout_ms),'CONFIG_INVALID','请由本机服务提供演练凭据和超时设置')
  // Per-session duplicate suppression only. D10 owns the persistent send intent
  // and the association between a request, its approved scope and task_id.
  const requests=new Map(), results=new Map(), collecting=new Map()
  async function request(url,{body,file,auth=true,kind,segment_no:n}) {
    const headers={}
    if(auth) {
      let credential
      try { credential=await getCredential() } catch {}
      check(nonempty(credential) && !/\s/.test(credential),'CREDENTIAL_MISSING','本机服务没有提供有效的演练凭据',n)
      headers.Authorization='Bearer '+credential
    }
    if(body) headers['Content-Type']='application/json'
    const limit=file?maxBytes(kind):1024*1024
    try {
      const response=await fetch(url,{headers,method:body?'POST':'GET',redirect:'error',
        body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(timeout_ms)})
      if(response.status!==200 && !(body && [201,202].includes(response.status)) ||
        !response.body || Number(response.headers.get('content-length'))>limit) {
        await response.body?.cancel()
        throw new Error()
      }
      async function* chunks() {
        let size=0
        for await(const chunk of response.body) {
          size+=chunk.byteLength
          if(size>limit) throw new Error()
          yield chunk
        }
      }
      if(file) return await pipeline(chunks(),createWriteStream(file,{flags:'wx'}))
      const data=[]
      for await(const chunk of chunks()) data.push(chunk)
      return JSON.parse(Buffer.concat(data).toString('utf8'))
    } catch(error) {
      check(error.code!=='ENOSPC','MEDIA_DISK_FULL','本机空间不足，请腾出空间后取回',n)
      check(!file,'DOWNLOAD_FAILED','取回失败，请按原任务号重新查询并取回，勿重新生成',n)
      check(false,'RECEIPT_UNKNOWN','未能确认回执，请核对原任务或账单，勿重新提交',n)
    }
  }

  async function exchange(ticket,body) {
    const path=paths[ticket.kind]+(body?'':'/'+ticket.task_id)
    const json=await request(origin+path,{body,segment_no:ticket.segment_no})
    const result=readResult(json,ticket)
    const key=ticket.kind+'/'+result.ticket.task_id
    const previous=results.get(key)
    check(!previous || previous.ticket.request_id===ticket.request_id,
      'RECEIPT_UNKNOWN','平台任务号与本机请求不符，请核对原始记录',ticket.segment_no)
    results.set(key,result)
    return structuredClone(result.ticket)
  }

  async function submit(input) {
    const {ticket,body}=submission(input)
    const fingerprint=hash({ticket,body})
    const prior=requests.get(ticket.request_id)
    if(prior) {
      check(prior.fingerprint===fingerprint,'REQUEST_CONFLICT','同一请求号的内容已变化，请核对原任务',ticket.segment_no)
      return structuredClone(await prior.promise)
    }
    const promise=exchange(ticket,body)
    requests.set(ticket.request_id,{fingerprint,promise})
    return structuredClone(await promise)
  }

  function verified(ticket) {
    check(ticket?.simulated===true && ['video','image'].includes(ticket.kind) && id(ticket.request_id) &&
      id(ticket.task_id) && nonempty(ticket.model_id),'RECEIPT_UNKNOWN','请先核对本机请求和原任务号')
    const {kind,request_id,task_id,model_id}=ticket
    const owner=kind==='image'?imageOwner(ticket):{...binding(ticket),segment_no:ticket.segment_no,
      asset_ids:structuredClone(ticket.asset_ids),duration_ms:ticket.duration_ms,audio:ticket.audio}
    const result={...owner,kind,request_id,task_id,model_id,simulated:true}
    const prior=results.get(kind+'/'+task_id)?.ticket
    check(!prior || Object.keys(result).every(k=>isDeepStrictEqual(prior[k],result[k])),
      'RECEIPT_UNKNOWN','任务与已接收回执不符，请核对原始记录',ticket.segment_no)
    return result
  }

  async function query(ticket) {
    return exchange(verified(ticket))
  }

  async function collect({dir,ticket,ctx,shot}) {
    const saved=verified(ticket)
    const {kind,task_id,segment_no:n}=saved
    if(kind==='video') {
      const owner=shotBinding(ctx,shot)
      checkBinding(saved,owner,n)
      check(n===shot.segment_no && saved.model_id===shot.model_id && saved.duration_ms===shot.duration_ms &&
        saved.audio===shot.audio && isDeepStrictEqual(saved.asset_ids,owner.asset_ids),
        'SCOPE_MISMATCH','请按原分镜取回当前片段',n)
    } else {
      check(saved.account_id===ctx?.account_id && saved.sku_id===ctx?.sku_id,
        'SCOPE_MISMATCH','请核对图片任务的账号和款式')
    }
    const key=kind+'/'+task_id
    if(collecting.has(key)) return structuredClone(await collecting.get(key))
    const load=async()=>{
      if(!results.has(key)) await query(saved)
      const {ticket:latest,urls}=results.get(key)
      check(latest.status!=='failed','MEDIA_FAILED','平台任务失败，需先核对账单与重试授权',n)
      check(latest.status==='completed','MEDIA_PENDING','任务尚未完成，请稍后查询原任务',n)
      const url=urls.filter(nonempty).map(value=>URL.canParse(value,origin)?new URL(value,origin):null)
        .find(u=>u && u.origin===origin && !u.username && !u.password)
      check(url,'DOWNLOAD_BLOCKED','没有可在本机安全取回的结果地址，请核对原任务',n)
      const auth=url.pathname==='/v1/videos/'+task_id+'/content'
      return produce({dir,ctx,shot,kind,source:'tianyue-mock'},
        file=>request(url,{file,kind,auth,segment_no:n}))
    }
    const pending=load()
    collecting.set(key,pending)
    try { return structuredClone(await pending) }
    catch(error) {
      collecting.delete(key)
      if(error instanceof MediaError) throw error
      check(false,'DOWNLOAD_FAILED','请按原任务号重新取回，勿重新生成',n)
    }
  }

  return {submit,query,collect}
}
