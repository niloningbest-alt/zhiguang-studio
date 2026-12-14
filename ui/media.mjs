import {quoteModels} from '../adapters/catalog/index.mjs'
const {esc,i}=window.artwork
const amount=n=>'¥ '+((n??0)/100).toFixed(2)
export const nativeMode=location.protocol!=='file:'
export const imageSource=a=>a.original?'/api/media/'+a.original.asset_id:a.data_url
export function testPanel(studio){
  if(!nativeMode)return '<div class="g-callout">独立网页仅演练分镜和模拟清单，数据保存在此浏览器。导入原件、剪辑、播放和下载 MP4 请启动本机工作台。</div>'
  const choice=(id,title)=>`<label>${title}<select id="kit-${id}"><option value="">沿用示例配置</option>${studio.models.items.filter(x=>x.kind==='video').map(m=>`<option value="${esc(m.model_id)}">${esc(m.name)} · ${m.amount_minor==null?'待核价':amount(m.amount_minor)}</option>`).join('')}</select></label>`
  return `<section class="panel kit"><div class="stills"><img src="/api/kit/actor" alt="动画模特"><img src="/api/kit/product" alt="合成背心"></div>
    <div><div class="g-title"><h2>灰色无袖背心 · 试剪一条</h2><span class="g-pill ok">本机 MP4</span></div>
    <p>使用图中合成素材和中文合成对白。选择即确认测试图并评审分镜，核价后才开始剪辑。仅模拟模型费用。</p>
    <details class="kit-choice"><summary>选择分段模拟模型 · 竖屏 720p</summary><div class="g-grid">${choice('opening','开场')}${choice('display','展示')}</div><p>单段仅使用展示配置。选择会影响适配检查和模拟费用，演练画面来自本机。</p></details>
    <div class="g-row">${[['pair','对白 10 秒 + 展示 11 秒'],['single','单段展示 11 秒'],['silent','无人 7 + 11 秒']].map(([k,t],ix)=>`<button type="button" data-kit="${k}" class="${ix?'outline':'primary'}">${t}</button>`).join('')}</div></div>
    <details class="original"><summary>使用自己的款式、原图与原片</summary><p>以下操作仅在本机完成。请登记有权使用的完整 PNG，在素材库的参考图中审核，回创作台手选各段原图。确认方案后在制作中心按段选择 MP4。</p>
      <form id="original-form"><label>所属款式<select name="sku_id">${studio.library.products.map(p=>`<option value="${esc(p.sku_id)}">${esc(p.name)}</option>`).join('')}</select></label>
      <label>参考类型<select name="kind"><option value="product">商品外观</option><option value="person">人物 · 跨段</option><option value="scene">场景 · 跨段</option></select></label>
      <label>素材名称<input name="label" required maxlength="60" placeholder="如，灰款正面"></label>
      <label>本机原件<input type="file" name="image" accept="image/png" required></label>
      <button class="outline" type="submit">登记原图，前往审核</button></form>
    </details></section>`
}
export function localInfo(j){
  const w=j.works[0],r=j.local?.runs.find(r=>r.revision===w?.revision)
  const redo=w?.revision>1?j.decisions.findLast(d=>d.decision==='return'&&d.work_id===w.work_id&&d.revision===w.revision-1)?.analysis?.segment_no:0
  const quote=j.local?.runs.at(-1)?.approved_quote??j.story?.plan.quote
  const price=j.story?.kit?(redo?quote.charges.filter(c=>c.segment_no===redo||c.agent==='editing').reduce((n,c)=>n+c.amount_minor,0):j.story.plan.quote.amount_minor):0
  const proposal=r?r.proposal:j.local?.rework_proposal
  return {r,w,redo,quote,proposal,price:proposal?.amount_minor??(r?r.retry_minor??0:price)}
}
// This check only guides the display. The server recomputes the bound quote at approval time.
function changed(models,plan,expected){
  const current=quoteModels(models,plan.segments,plan.quote.segments.map(({model_id,params})=>({model_id,params})))
  return JSON.stringify({...current,revision:0})!==JSON.stringify({...expected,revision:0})
}
export function link(w){
  return `<a data-mp4 class="outline zg-download" href="/api/media/${esc(w.cut_asset_id)}?download=1" download>${i('Download',16)}下载 MP4</a>`
}
export function localPanel(j,state){
  if(!nativeMode||!j.story||j.frozen||!j.works[0])return ''
  const {r,w,redo,quote,proposal,price}=localInfo(j)
  if(!j.local&&!j.story.kit&&(w.status!=='run'||w.revision>1))return '<p>历史模拟任务没有本机原片。请从创作台登记完整原图，重新核对分镜和原片。</p>'
  const shots=j.story.plan.segments,kit=!!j.story.kit,active=['queued','rendering','cutting','checking'].includes(r?.status)
  const pending=state.budget?.jobs.filter(x=>x.work_id===w.work_id&&x.revision===w.revision&&x.status==='queued')??[]
  const unknown=state.budget?.jobs.find(x=>x.work_id===w.work_id&&x.revision===w.revision&&x.status==='unknown')??r?.error
  const canCancel=pending.length&&(r?.status==='error'||r?.status==='queued'&&j.paused)
  const stopped=['error','cancelled'].includes(r?.status)
  const beforeRun=kit&&redo&&!r&&w.status==='run'&&j.local?.runs.at(-1)?.status==='returned'
  const returns=beforeRun?j.decisions.filter(d=>d.work_id===w.work_id&&d.decision==='return'&&d.analysis?.segment_no===redo).length:0
  const needsSource=returns>=(j.story.kit==='pair'&&redo===2?2:3)
  const stale=(beforeRun||proposal)&&changed(state.studio.models,j.story.plan,proposal?.quote??quote)
  const needsQuote=stale||r?.status==='cancelled'||proposal||['PRICE_CHANGED','MODEL_UNAVAILABLE'].includes(r?.error?.code)
  const photos=new Set(state.studio.library.assets.filter(a=>a.original&&a.approved).map(a=>a.asset_id))
  const missing=[...new Set(shots.flatMap(s=>s.asset_ids).filter(id=>!photos.has(id)))]
  const raw=r?.raw??j.local?.imports.filter(a=>a.revision===w.revision)??[]
  const balance=state.balance
  const label={queued:'已预留 · 等待领取',rendering:'正在回收、核验原片',cutting:'正在解码与剪辑',error:'任务已停止',unknown:'待核对',checking:'正在核对原任务',cancelled:'已撤销未派发项',review:'样片已送审',approved:'样片已通过'}
  return `<div class="local-box"><div class="between"><h3>${kit?'合成动画':'自选原片'} · 本机剪辑</h3><b class="mint">${j.paused?'已暂停':label[r?.status]??'待确认'}</b></div>
    ${missing.length?`<p class="amber">请补齐 ${esc(missing.join('、'))} 的已审原件。仅有缩略图或模拟编号时，请从创作台登记完整原图并重新评审分镜。</p>`:''}
    ${shots.map(s=>{
      const a=raw.find(x=>x.segment_no===s.segment_no),use=redo&&redo!==s.segment_no
      return `<div class="raw-row"><b>0${s.segment_no}　${s.audio==='mute'?'静音':'对白'} · ${s.duration_ms/1000} 秒</b><span>${use?'复用已核验片段':a?'原片已入库':active?'等待回收':kit?'合成测试源':'待导入'}</span>
      ${!kit&&!active&&r?.status!=='unknown'&&!use&&!missing.length&&!j.paused&&w.status==='run'?`<label>确认有权使用并${a?'替换':'导入'}本段 <input data-raw="${s.segment_no}" type="file" accept="video/mp4"></label>`:''}</div>`
    }).join('')}
    ${needsSource?`<p class="amber">第 ${redo} 段的内置镜头已用完。请先补充新素材，或回创作台改用自选原片。没有新素材不会预留费用。</p>`:''}
    ${!kit&&redo&&!r?'<p>请上传问题段的新原片。此段已退回的原片和本作品已退回的成片不能重复使用。</p>':''}
    ${r?.error?`<p role="alert">${esc(r.error.code)} · ${esc(r.error.message)}</p>`:''}
    ${r?.status==='unknown'?`<p class="pending-order">待核对 · ${unknown?.segment_no?'第 '+unknown.segment_no+' 段':'本机剪辑'} · 本项 ${amount(unknown?.amount_minor??j.local.totals.reserved_minor)}<br>任务 ${esc(unknown?.task_id||'尚无编号')}<br>请求 ${esc(unknown?.request_id||'待核对')}</p>
      ${j.paused?'点「核对原任务并恢复」查询结果。':`<div class="actions">
        ${r.error?.can_resume_local?`<button class="primary" data-op="ResumeLocal">确认恢复本机重新构图</button>`:''}
        <button class="${r.error?.can_resume_local?'outline':'primary'}" data-op="Reconcile">按原编号核对并继续</button></div>`}`:''}
    ${canCancel?`<button class="outline" data-op="CancelPending">撤销未派发项 · 释放 ${amount(pending.reduce((n,x)=>n+x.amount_minor,0))}</button>`:''}
    ${(stopped||beforeRun)&&!j.paused?`${stale?'<p role="alert">目录或报价已变化，请先重新核价。确认前不会新增预留或派发任务。</p>':''}<div class="actions"><button class="outline" data-op="Requote">重新核价剩余项</button>
      ${needsQuote?'<button class="flat" data-action="limit">调整模拟总上限</button>':''}</div>
      ${proposal&&!stale?`<p>保留已完成片段和原账单。本次模拟费用 ${amount(proposal.amount_minor)}，确认后才会预留。</p>
        ${proposal.entries.map(x=>`<p>${x.segment_no?'第 '+x.segment_no+' 段视频':x.agent==='editing'?'本机剪辑':esc(x.agent)} · ${esc(x.model_id)} · ${amount(x.amount_minor)}</p>`).join('')}
        <button class="primary" data-op="ApproveRemainder">批准剩余 ${amount(proposal.amount_minor)} 并继续</button>`:''}`:''}
    ${r?.cut?`<p>竖屏 MP4 · ${r.cut.duration_ms/1000} 秒 · 第 ${w.revision} 版</p>${link(w)}`:''}
    ${w.status==='run'&&!j.paused&&!active&&!needsQuote&&!missing.length&&r?.status!=='unknown'?`<div class="actions"><button class="primary" data-op="LocalSample">${r?'确认恢复 · 重新预留':redo?'确认仅重做第 '+redo+' 段':'确认制作本机样片'} · ${amount(price)}</button>
    <button class="flat" data-action="limit">模拟总上限 ${amount(balance?.limit_minor??10000)}</button></div>
    <p>${kit?'演练按本次模拟报价预留，实扣 ¥ 0。返工使用本机备选镜头或重新构图，不会自动理解文字改款。':'使用自有原片，不发模型请求，剪辑免费。'}${redo?'保留合格片段，完成后需再次人工审核。':''}</p>`:''}
    ${j.local?balanceLine(j.local.totals):''}
    </div>`
}
export function balanceLine(t){
  if(!t)return ''
  return `<div class="local-total"><span>已付 <b>${amount(t.paid_minor)}</b></span><span>预留 <b>${amount(t.reserved_minor)}</b></span><span>模拟 <b>${amount(t.simulated_minor)}</b></span></div>`
}
export function playerFrame(j,w){
  const cut=w.local_cut
  return `<div class="movie-frame"><video id="movie" controls playsinline preload="metadata" src="/api/media/${w.cut_asset_id}" aria-label="第 ${w.revision} 版样片"></video></div>
    <div class="movie-controls"><span id="clock">00:00</span><input type="range" id="seek" min="0" max="${cut.duration_ms/1000}" step="0.01" value="0" aria-label="样片定位"><b>${cut.duration_ms/1000}s</b></div>
    <div class="filmSeq">${cut.timeline.map((s,k)=>`<button data-sec="${s.start_ms/1000}" class="${k?'':'segOn'}"><span>0${k+1}</span>${s.audio==='mute'?'静音':'对白'}<b>${(s.end_ms-s.start_ms)/1000}s</b></button>`).join('')}</div>
    <div class="between clip-meta"><span>${cut.source==='kit'?'本机合成动画':'本机导入'} · MP4</span>${link(w)}</div>`
}
export function track(movie,job,beat){
  const slider=document.getElementById('seek'), time=document.getElementById('clock')
  const timeline=job.waiting.local_cut.timeline
  let last=-1
  function sync(){
    const sec=movie.currentTime
    slider.value=sec
    time.textContent='00:'+String(Math.floor(sec)).padStart(2,'0')
    const part=Math.max(0,timeline.findLastIndex(t=>t.start_ms<=sec*1000))
    if(part!==last){
      last=part
      document.getElementById('story-beat').innerHTML=beat(job,part)
      document.querySelectorAll('[data-sec]').forEach((b,n)=>b.classList.toggle('segOn',n===part))
    }
  }
  for(const event of ['timeupdate','seeked','loadedmetadata'])movie.addEventListener(event,sync)
  movie.addEventListener('error',()=>{time.textContent='无法解码，请核对本机文件'})
}
