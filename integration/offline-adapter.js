// Standalone file only. IndexedDB serializes writes from tabs opening the same file.
// No network or original machine service is used. Persist safe mock commands only.
const database=await new Promise((resolve,reject)=>{
  const request=indexedDB.open('zhiguang-g2-preview-'+location.pathname,1)
  request.onupgradeneeded=()=>request.result.createObjectStore('local')
  request.onsuccess=()=>resolve(request.result)
  request.onerror=()=>reject(request.error)
}).catch(()=>{
  document.getElementById('main').textContent='请将预览文件保存到电脑，并用允许本地存储的 Chrome 或 Edge 浏览器打开。'
  throw Error('Local storage unavailable')
})
async function previewRequest(path,config={}) {
  const url=new URL(path,'http://127.0.0.1')
  const writing=config.method==='POST' && ['/api/command','/api/studio'].includes(url.pathname)
  if(!writing && url.pathname!=='/api/state') throw Error('独立预览只支持离线演练')
  return new Promise((resolve,reject)=>{
    const tx=database.transaction('local','readwrite')
    const table=tx.objectStore('local')
    let reply
    tx.oncomplete=()=>resolve(reply)
    tx.onabort=()=>reject(tx.error)
    const cursor=table.get('event_seq')
    cursor.onsuccess=()=>{
      if(!writing && cursor.result && url.searchParams.get('after')===String(cursor.result)) {
        reply=new Response(null,{status:204})
        return
      }
      const read=table.get('snapshot')
      read.onsuccess=()=>{
        const state=read.result || initialState()
        function save(){
          table.put(state,'snapshot')
          table.put(state.event_seq,'event_seq')
        }
        if(!read.result) save()
        if(!writing) {
          reply=Response.json(state)
          return
        }
        const cmd=JSON.parse(config.body)
        const key='cmd-'+cmd.command_id
        const previous=table.get(key)
        previous.onsuccess=()=>{
          const record=previous.result
          try {
            if(record){
              requireC1(record.body===config.body,'COMMAND_CONFLICT','操作编号冲突')
              reply=Response.json(record.result)
              return
            }
            const result=apply(state,cmd)
            save()
            table.put({body:config.body,result},key)
            reply=Response.json(result)
          } catch(err) {
            reply=Response.json({status:'rejected',code:err.code,message:err.message,hint:'请刷新后核对进度'},{status:409})
          }
        }
      }
    }
  })
}
