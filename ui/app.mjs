import { catalog, roles, counts, command, checkCommand, unit_minor, version, ACCOUNT } from '../contracts/c1.mjs'
import { workspace, storySummary, artOf } from './creative.mjs'

import { nativeMode,localInfo,localPanel,playerFrame,track,balanceLine,link } from './media.mjs'

const {navs,esc,i,logo,photo,meter,art,orb,roleMark,crewCanvas,diagram,flowRoles} = window.artwork
const $ = id => document.getElementById(id)
const popup = $('popup')
const names = ['总控 AI','编剧','导演','资产管理','视频生成','剪辑','视觉审核','数据分析','人工审片']
const nameOf = role => names[roles.indexOf(role)]
const product = sku => {
  const p=batch.scopes.find(s=>s.sku_id===sku)?.story?.plan.product??catalog.find(p=>p.sku_id===sku)
  return p && {...p,name:esc(p.name)}
}
const money = n => '¥ ' + (n/100).toFixed(2)
const time = at => new Date(at).toLocaleTimeString('zh-CN',{hour12:false})
const clock = ms => [ms / 3600000,ms / 60000 % 60,ms / 1000 % 60].map(n => String(Math.floor(n)).padStart(2,'0')).join(':')
const sum = (rows, f) => rows.reduce((n,r) => n + f(r),0)
const expense = list => sum(list,e => e.payload.amount_minor)
const duration = list => clock(sum(list,e => e.event_type==='CutReady'&&e.payload.local?0:e.payload.duration_ms))
const amount = () => expense(events)
const total = k => k === 'num' ? sum(batch.scopes,s => s.target) : counts(batch.scopes)[k]
const act = (key,text,icon='',cls='outline') => `<button type="button" data-action="${key}" class="${cls}">${icon?i(icon,16):''}${text}</button>`
const op = (key,text,cls='primary') => `<button class="${cls}" data-op="${key}">${text}</button>`
const thumbnail = (p,actor=false)=>p.story?artOf(p,state.studio,actor && p.story.plan.segments[0].person,p.story.plan.segments[0].asset_ids):photo(p.image+(actor?0:3))
const thumb = (p,cover=false) => `<span class="thumb">${thumbnail(p,cover)}</span>`
const sequence = j=>j.story?.plan.segments??[
  {start_ms:0,end_ms:10000,duration_ms:10000,audio:'dialogue',person:true},
  {start_ms:10000,end_ms:21000,duration_ms:11000,audio:'mute',person:false}]
const seconds = j=>(j.waiting?.local_cut?.duration_ms??sequence(j).at(-1).end_ms)/1000
const mark = ms=>clock(ms).slice(3)
const frame = (j,k=0)=>j.story?artOf(j,state.studio,sequence(j)[k].person,sequence(j)[k].asset_ids):photo(j.image+k*3)
const unit = j=>j.story?.plan.quote.amount_minor??unit_minor
const header = (title,note,controls='') => `<div class="between subHead"><div><h1>${title}</h1><p>${note}</p></div>${controls}</div>`
const ledgerButton = () => `<button class="ledgerGo" data-ledger data-action="ledger">${i('Wallet',16)}<span>模拟费用</span><b>${money(amount())}</b>${i('ChevronRight',14)}</button>`
const nav = (to,title) => `<button class="flat" data-go="${to}">${title} ${i('ChevronRight',15)}</button>`
const footer = nativeMode?'<div class="demoFoot">本机工作台　·　外部模型关闭　·　实际扣费 ¥ 0.00　·　不发布作品</div>':'<div class="demoFoot">独立网页仅模拟分镜，不剪辑、不提供 MP4　·　数据与本机服务分开</div>'
let state, batch, events, jobs, selected, reviewPin, dialogPin, toastTimer, player
let route='home', tab='log', role=4, filter='', limit=30, hidden=false, busy=false, syncing=false, node
let batchID = sessionStorage.getItem('batch')
document.body.classList.toggle('light',localStorage.getItem('theme')==='light')
const creative=workspace({show:go,flash,refresh:()=>render(true),studio:()=>state.studio,busy:()=>busy,
  visit:id=>{batchID=id;selected=null;filter='';selectBatch();go('flow')},
  dispatch:async(area,input,expected_version,file)=>{
    if(busy) return null
    busy=true
    document.body.setAttribute('aria-busy','true')
    try {
      const c=checkCommand(command('Studio',null,null,{area,input,expected_version}))
      const res=file||area==='kit'?await upload(area,c,file):await fetch('/api/studio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(c)})
      const r=await res.json()
      if(!res.ok||r.status!=='accepted') {
        if(r.code==='STALE_VERSION'){await sync(true);render(true)}
        flash(r.message??'请重新核对资料')
        return null
      }
      await sync(true)
      flash(r.message??'已保存')
      return r
    } catch(e) {
      flash(e instanceof TypeError?'本机连接中断，请先刷新核对':e.message)
      return null
    } finally {busy=false; document.body.removeAttribute('aria-busy')}
  }
})

function upload(area,c,file){
  return fetch('/api/'+area,{method:'POST',headers:{'X-ZG-Command':encodeURIComponent(JSON.stringify(c)),
    ...(file&&{'Content-Type':area==='raw'?'video/mp4':'image/png'})},body:file})
}
function prepare(s) {
  const stats = counts([s])
  const waiting = s.works.find(w=>w.status==='wait')
  const generation = s.works.find(w=>w.status==='run' && (w.sample || w.revision>1))
  const ready = s.works.filter(w=>w.status==='queue' && w.released).length
  const finish = stats.run - Number(!!generation)
  const complete = stats.done===s.target
  const r=s.local?.runs.find(r=>r.revision===s.works[0].revision)
  const phase={queued:'已预留',rendering:'原片回收',cutting:'正在粗剪',error:'需要处理',unknown:'待核对',checking:'核对中',cancelled:'已撤销未派发项'}
  const stage = !batch.approved?'待确认报价':s.frozen?'变更待核对':s.paused?'已暂停':
    phase[r?.status]??(waiting?(waiting.sample?'样片待审':'待抽检'):generation?(generation.revision>1?'导演返工':'样片制作'):
    finish?'批量制作':ready?'等待领取':s.exported?'已导出':'已完成')
  return {...product(s.sku_id),...s,...stats,waiting,generation,ready,finish,complete,stage,
    log:events.filter(e=>e.scope_id===s.scope_id)}
}

function selectBatch() {
  batch=state.batches.find(b=>b.batch_id===batchID) ?? state.batches[0]
  batchID=batch.batch_id
  sessionStorage.setItem('batch',batchID)
  events=state.events.filter(e=>e.batch_id===batchID).reverse()
  jobs=batch.scopes.map(prepare)
  selected=jobs.find(j=>j.sku_id===selected?.sku_id) ?? jobs[0]
}
function flash(message) {
  $('toast').textContent=message
  $('toast').classList.add('show')
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>$('toast').classList.remove('show'),3800)
}
function modal(title, body, pin=null) {
  stopPlayer()
  dialogPin=pin
  popup.innerHTML=`<div class="between"><h2 id="popupTitle">${title}</h2><button class="ic" data-action="close" aria-label="关闭">${i('X')}</button></div>
    ${body}<p id="warning" role="alert"></p><small class="fineprint">仅本机模拟 · 实际扣费 ¥ 0.00</small>`
  if(!popup.open) popup.showModal()
  popup.scrollTop=0
}
function navigation() {
  const light=document.body.classList.contains('light')
  const links=navs.map(([key,icon,title])=>`<button data-route="${key}" aria-current="${route===key?'page':'false'}" class="navlink ${key===route?'here':''}">${i(icon)}<span>${title}</span></button>`).join('')
  $('nav').innerHTML=`<div class="bar"><button class="wordmark" data-go="home">${logo(35)}<strong>织光</strong><b>Studio</b></button><nav>${links}</nav>
    <div class="tools"><button class="ic" data-action="theme" aria-label="切换到${light?'深':'浅'}色">${i(light?'Moon':'Sun',20)}</button>
    <button class="ic" data-action="inbox" aria-label="待办通知">${i('Bell',19)}${total('wait')?'<em></em>':''}</button>
    <span class="toolline"></span><button class="account" data-action="account" aria-label="模拟账号"><b class="avatar">${i('Flower',17)}</b><span>${nativeMode?'本机离线':'独立预览'}</span>${i('ChevronDown',15)}</button></div></div>`
  $('dock').innerHTML=links
  $('barline').innerHTML=`<span id="sync" role="status">${nativeMode?'本机工作台 · 实扣 ¥ 0':'本机模拟 · 实扣 ¥ 0'}</span><select id="batch" aria-label="切换批次">${state.batches.map(b=>
    `<option value="${b.batch_id}" ${b===batch?'selected':''}>${b.batch_id} · ${b.scopes.length} 款${b.approved?'':' · 待确认'}</option>`).join('')}</select>${act('new','新方案','Plus','flat')}${act('studio','创作台','Clapperboard','flat g-open')}`
}
function overview() {
  const n=total('num'),done=total('done')
  const metrics=[['播放量','186,420'],['商品点击','8,246'],['成交订单','386']]
  return `<section class="overview">${art()}<div class="metrics">
    <div class="kicker"><button class="headline" data-go="insight">昨日成交额 · 示例</button><button class="low eye" data-action="hide" aria-label="显示或隐藏经营数据">${i(hidden?'EyeOff':'Eye',16)}</button></div>
    <div class="money"><button class="big-value" data-go="insight"><span>¥</span>${hidden?'••••••':'28,640.80'}</button><button class="growth" data-go="insight">${i('TrendingUp',15)}${hidden?'•••':'23.6%'}</button></div>
    <div class="miniData">${metrics.map(([t,v])=>`<button data-go="insight"><span>${t}</span><b>${hidden?'•••':v}</b></button>`).join('')}</div></div>
    <button class="produce" data-go="flow"><span class="kicker">${batch.approved?'今日制作进度 · 本批':'待确认方案'}${i('ArrowUpRight',17)}</span>
    <span class="daily"><strong>${done}</strong><span class="rest">/ ${n} <small>条</small></span><em>${Math.round(done*1000/n)/10}%</em></span>
    <div class="progress ${n>60?'dense':''}">${meter().map(({k,c})=>`<div class="segments ${k}" style="--color:${c}">${'<b></b>'.repeat(total(k))}</div>`).join('')}</div>
    <div class="labels">${meter().map(({k,t,c})=>`<span style="--dot:${c}"><u></u>${t} <b>${total(k)}</b></span>`).join('')}</div></button></section>`
}
function cards() {
  return `<div class="lotCards">${jobs.map(j=>`<button class="panel lotButton" data-sku="${j.sku_id}">${thumb(j)}
    <span class="lotLine"><b>${j.name}</b><small class="lotStage c-${j.wait||j.frozen?'mine':j.paused?'off':j.complete?'ok':'on'}">${j.stage}</small></span>
    <span class="lotTotals"><span>${i('Timer',14)} ${duration(j.log)}</span><span>${money(expense(j.log))}</span><span>${j.done} / ${j.target} 条</span></span>
    <span class="smallbar"><span style="width:${j.done*100/j.target}%"></span></span></button>`).join('')}</div>`
}
function home() {
  const samples=jobs.filter(j=>j.wait).map(j=>`<button class="sample" data-review="${j.sku_id}" aria-label="审核${j.name}"><div class="cover">${thumbnail(j,true)}
    <span class="film-type">${j.waiting.sample?'样片':'抽检'}</span><span class="playline">${i('Play',12,'fill:white')}<b>${mark(seconds(j)*1000)}</b></span>
    <span class="goPlay">${i('ArrowUpRight')}</span></div><h4>${j.name}</h4><span class="subcopy">模拟分镜 · 第 ${j.waiting.revision} 版</span></button>`).join('')
  return `<div class="home dashboard12">${overview()}
    <form class="composer" id="composer"><button class="chief" type="button" data-action="new">${orb(39)}<b>总控 AI</b></button>
    <input id="ask" autocomplete="off" maxlength="400" placeholder="${innerWidth<650?'告诉总控，今天做什么？':'告诉我今天要做什么，比如「给灰色保暖背心做 10 条视频」'}" aria-label="模拟任务需求">
    <button type="button" class="additem" data-action="new" aria-label="选择商品">${i('PackagePlus',17)}<span>选择商品</span></button>
    <button class="send" aria-label="发送给总控 AI">${i('ArrowUp',22)}</button></form>
    <div class="home12">${graph(true)}<section class="panel waiting"><div class="secbar"><h2>待我审核 <span class="count">${total('wait')}</span></h2>${nav('review','进入审片室')}</div>
    <div class="reels">${samples||'<button class="empty" data-go="flow">暂无待审作品<br>查看制作进度</button>'}</div>
    <div class="account12">${ledgerButton()}</div></section></div>${cards()}</div>`
}

const roleEvents = k => events.filter(e=>e.from_role===roles[k] || e.to_role===roles[k])
function crew(k) {
  const list=roleEvents(k), waiting=total('wait'), live=sum(jobs,j=>!j.paused&&!j.frozen?j.run:0)
  const redo=jobs.find(j=>j.generation?.revision>1 && !j.paused&&!j.frozen)
  let info=list.length?['已交付',list.length+' 次交接','ok']:['待命','等待新任务','off']
  if(k===0) info=!batch.approved?['待确认','等待报价确认','mine']:live||waiting?['调度中','统筹 '+jobs.length+' 款商品','on']:['已同步','本批进度已更新','ok']
  if(k===2 && redo) info=['返工中',redo.name,'on']
  if(k===4 && live) info=['制作中',live+' 条制作中','on']
  const media=jobs.find(j=>j.story?.kit||j.local)
  if(media&&[4,5].includes(k)) {
    const {r}=localInfo(media)
    const active=(k===4?r?.status==='rendering':r?.status==='cutting')
    info=r?.error?['需核对',esc(r.error.code),'mine']:active?['已领取',k===4?'回收原片':'粗剪核验','on']:
      list.length?['有记录',list.length+' 次交接','ok']:['待命','等待领取','off']
    if(media.paused)info=['已暂停','不发新任务','off']
  }
  if(k===8 && waiting) info=['等你确认','待审核 '+waiting+' 条','mine']
  if(k===8 && !batch.approved) info=['等你确认','请确认方案','mine']
  return [names[k],info[0],info[1],null,null,null,null,null,info[2]]
}
function graph(home) {
  const e=events[0]
  return crewCanvas(home,roles.map((_,k)=>crew(k)),role,tab,total,()=>e?
    `<time>${time(e.occurred_at)}</time><b>${nameOf(e.from_role)}</b>${i('ArrowRight',13)}<b>${nameOf(e.to_role)}</b><span>${esc(e.payload.message)}</span>${i('ChevronRight',14)}`:'暂无交接')
}
function entry(e,msg=true) {
  return `<button class="evt ${msg?'letter':''}" data-event="${e.event_seq}">
    <span class="eventArt">${roleMark(roles.indexOf(e.from_role),'event'+e.event_seq)}</span>
    <span class="whoBar"><b>${nameOf(e.from_role)}</b>${msg?i('ArrowRight',14)+'<b>'+nameOf(e.to_role)+'</b>':''}<time>${time(e.occurred_at)}</time></span>
    <span class="eventText">${esc(e.payload.message)}${msg&&e.payload.feedback?' · '+esc(e.payload.feedback):''}</span>
    <span class="eventMeta">${product(e.sku_id)?.name??'整批方案'}${msg?'':' → '+nameOf(e.to_role)}</span></button>`
}
function rolePanel() {
  const [name,status,note,,,,,,color]=crew(role)
  const log=roleEvents(role), own=events.filter(e=>e.from_role===roles[role])
  const linked=jobs.filter(j=>!role || log.some(e=>e.scope_id===j.scope_id) || (role===4 && j.run))
  return `<section class="roleV12"><header><span class="whoSymbol">${roleMark(role,'detail')}</span>
    <div><h3>${name}</h3><small class="crewState c-${color}"><u></u>${status}</small></div></header>
    <button class="agentMeter" data-ledger data-action="ledger"><div><small>累计处理时长</small><b>${duration(own)}</b></div><div><small>模拟费用</small><b>${money(expense(own))}</b></div>${i('ChevronRight',17)}</button>
    <p class="roleComment">${note}</p>${linked.map(j=>`<button class="refRow" data-${role===8&&j.wait?'review':'sku'}="${j.sku_id}">${thumb(j,true)}<div><b>${j.name}</b><small>${j.stage} · ${j.done}/${j.target} 条</small></div>${i('ChevronRight',15)}</button>`).join('')}
    ${log.length?'<h4>最近交接</h4>'+entry(log[0]):''}</section>`
}
function network() {
  const list=events.filter(e=>!filter || e.sku_id===filter)
  return `<div class="networkView"><div class="head12"><div><h1>Agent 协作全景</h1><span class="simButton">${jobs.some(j=>j.local)?'本机剪辑':'离线模拟'} · ${total('done')} / ${total('num')}</span></div>
    <div class="ctrl12">${ledgerButton()}<button class="primary" data-go="review">${i('Clapperboard',17)}审片室 ${total('wait')}</button></div></div>
    ${balanceLine(jobs.find(j=>j.local)?.local.totals)}
    <div class="ops12">${graph(false)}<aside class="panel" id="activityPane"><div class="watchTabs">
    ${[['log','运行日志'],['msg','交接消息'],['focus','角色详情']].map(([k,t])=>`<button data-tab="${k}" aria-pressed="${tab===k}">${t}</button>`).join('')}</div>
    <div id="lensBox" ${tab==='focus'?'hidden':''}><span>${i('ListFilter',15)}<select id="lens" aria-label="按商品筛选记录"><option value="">全部商品</option>
    ${jobs.map(j=>`<option value="${j.sku_id}" ${filter===j.sku_id?'selected':''}>${j.name}</option>`).join('')}</select>${i('ChevronDown',13)}</span><small>${list.length} 条记录</small></div>
    <div id="watchBody" tabindex="0" aria-label="团队动态">${tab==='focus'?rolePanel():
      `<div class="eventList">${list.slice(0,limit).map(e=>entry(e,tab==='msg')).join('')||'暂无记录'}${list.length>limit?act('more','加载更多'):''}</div>`}</div></aside></div>
    <div class="lotHead"><h2>商品任务</h2>${nav('flow','进入制作中心')}</div>${cards()}</div>`
}

function plan(brief='',sku='') {
  const n=Number(brief.match(/(\d+)\s*条/)?.[1]||10)
  modal('总控 AI · 新方案',`<form id="proposal"><textarea maxlength="400" name="brief" rows="3" aria-label="任务需求" placeholder="输入本批要求，保存在本机">${esc(brief)}</textarea>
    <div class="between"><b>快速演练</b>${act('studio','选模板、模型与分镜','Clapperboard','flat')}</div>
    <p>下方使用第一轮固定示例，每条模拟估价 ${money(unit_minor)}。填 0 可跳过该款。</p>
    ${catalog.map((p,k)=>`<label class="dialogRow">${thumb(p)}${p.name}<input type="number" name="${p.sku_id}" min="0" max="100" required value="${p.sku_id===sku||(!sku&&[ /背心/,/保暖衣/,/袜/ ][k].test(brief))?n:0}">条</label>`).join('')}
    <div class="infoBox between"><b>方案试算</b><output class="mint"></output></div>${op('PlanProposed','保存方案，核对报价','primary maxi')}</form>`)
  estimate()
}
const items=()=>catalog.map(({sku_id})=>({sku_id,target:Number($('proposal').elements[sku_id].value)})).filter(p=>p.target)
function estimate() {
  const n=sum(items(),x=>x.target)
  $('proposal').querySelector('output').textContent=n+' 条 · '+money(n*unit_minor)
}
function quote() {
  return `<section class="panel box"><h2>确认方案与模拟报价</h2><p>${esc(batch.brief)}</p>
    ${jobs.map(j=>`<div class="dialogRow">${thumb(j)}${j.name} · ${j.target} 条<b>${money(j.target*unit(j))}</b></div>${j.story?storySummary(j.story):''}`).join('')}
    <div class="infoBox">共 ${total('num')} 条 · 模拟报价 ${money(batch.amount_minor)} · 实际扣费 ¥ 0<p>尚未派工。确认后每款先制作一条样片，人工通过才放行余量。</p></div>
    ${jobs.some(j=>j.story&&j.story.resources!==state.studio.resources)?`<p>资料或目录已更新，请打开方案记录重新核价。</p>${act('drafts','查看方案记录','','primary')}`:op('PlanApproved',jobs[0].story?.kit?'确认分镜与模拟报价':'确认报价并开始模拟制作')}</section>`
}
function actions(j) {
  if(j.frozen) return `<p>已冻结本款，保留原审批。变更单 ${esc(j.changes.at(-1).change_id)} 待核对。</p>`
  const approval=j.decisions.findLast(d=>d.decision==='approve')
  if(j.local||j.story?.kit)return `<div class="actions">
    ${j.wait?`<button class="primary" data-review="${j.sku_id}">去审片</button>`:''}
    ${j.paused?op('Resume',localInfo(j).r?.status==='unknown'?'核对原任务并恢复':'恢复制作'):j.generation&&!['checking','unknown','cancelled'].includes(localInfo(j).r?.status)?op('Pause','暂停制作','outline'):''}
    ${approval?act('withdraw','申请撤回','','flat'):''}</div>
    ${localPanel(j,state)}${j.done&&j.queue?'<p>样片已通过。后续批量制作尚未开放。</p>':''}`
  return `<div class="actions">
    ${j.wait?`<button class="primary" data-review="${j.sku_id}">去审片</button>`:''}
    ${j.paused?op('Resume','恢复制作'):`
      ${j.generation?op('Generate',j.generation.revision>1?'重新生成并送审':'生成模拟样片'):''}
      ${j.ready?`<form id="claim"><input aria-label="领取数量" type="number" name="count" required min="1" max="${j.ready}" value="${Math.min(2,j.ready)}">${op('Claim','领取') }${act('all','全部领取 '+j.ready+' 条')}</form>`:''}
      ${j.finish?op('Finish','完成批量制作 '+j.finish+' 条'):''}
      ${!j.complete?op('Pause','暂停制作','outline'):''}`}
    ${j.complete?op('Export',j.exported?'重新下载模拟清单':'导出模拟清单 JSON'):''}
    ${approval?act('withdraw','申请撤回','','flat'):''}</div>`
}
function history(j) {
  return j.decisions.length?`<section class="panel box"><h2>审核记录</h2>${j.decisions.toReversed().map(d=>`<details>
    <summary>${time(d.decided_at)} · ${d.work_id} · 第 ${d.revision} 版 · ${d.decision==='approve'?'通过':'退回'}</summary>
    <p>${d.cut_asset_id}<br>${d.decision_id}</p></details>${d.feedback?`<p>${d.at_ms/1000} 秒 · ${esc(d.feedback)}</p>`:''}
    ${d.analysis?`<div class="infoBox">导演复核 · 第 ${d.analysis.segment_no} 段<p>${esc(d.analysis.hypothesis)}。${esc(d.analysis.suggestion)}</p><p>核对参考图 ${esc(d.analysis.reference_ids.join('、'))}</p></div>`:''}`).join('')}</section>`:''
}
function flow() {
  const j=selected
  const current=j.wait?7:j.stage==='正在粗剪'?5:j.generation?.revision>1?1:j.run?4:j.complete?8:4
  const k=node??Math.min(7,current)
  const series=['ScriptReady','ShotPlanReady',j.story?'PromptsReady':null,'SegmentReady','CallUpdated','CutReady','QualityChecked','ReviewDecided']
  const latest=j.log.find(e=>e.event_type===series[k] || (k===1 && e.event_type==='ReworkRequested') || (k===7 && e.event_type==='ReviewRequested'))
  return `<div class="flowPg">${header('制作中心','本批 '+jobs.length+' 款商品 · 按款独立推进',nav('network','协作全景'))}
    <div class="taskTabs">${jobs.map(t=>`<button class="panel ${j===t?'current':''}" data-sku="${t.sku_id}">${thumb(t)}<div class="desc"><h4>${t.name}</h4><p>${t.stage} <span class="tabAmt">${t.done} / ${t.target} 条</span></p></div></button>`).join('')}</div>
    <section class="panel box"><div class="between"><h2>${j.name} · ${j.stage}</h2>${ledgerButton()}</div>
    <p class="scopeMetrics"><span>完成 ${j.done} / ${j.target} 条</span><span>制作中 ${j.run}</span><span>待审 ${j.wait}</span><span>排队 ${j.queue}</span><span>可领取 ${!j.frozen&&!j.paused?j.ready:0}</span></p>
    ${j.generation?.revision>1?`<p>导演待处理第 ${j.generation.revision} 版 · ${esc(j.decisions.at(-1).feedback)}</p>`:''}
    ${actions(j)}${!j.local&&!j.story?.kit?localPanel(j,state):''}${j.story?storySummary(j.story):''}</section>
    <section class="panel board"><div class="between flowbar"><h2>${i('Workflow',19)} 协作流程</h2><small>${duration(j.log)} · ${money(expense(j.log))}</small></div>
    ${diagram(current,j.paused||j.frozen||j.complete,k,n=>n===current?j.stage:series[n]===null?'未模拟':j.log.some(e=>e.event_type===series[n])?'有记录':'待处理')}
    <div class="flowlegend">${i('MousePointer2',15)} 点击环节查看最近一次交接</div></section>
    <section class="panel flowInfo" id="nodeFocus">${thumb(j)}<div class="fdesc"><h2>${flowRoles[k][2]}</h2>
    <p>${latest?esc(latest.payload.message):'本款暂无该环节记录'}${latest?.payload.feedback?' · '+esc(latest.payload.feedback):''}</p></div>${latest?`<button class="outline" data-event="${latest.event_seq}">查看交接</button>`:''}</section>
    ${history(j)}<section class="panel box"><details><summary>作品清单 · ${j.scope_id} · ${j.works.length} 条</summary>
    ${j.works.map(w=>`<p>${w.work_id}　V${w.revision}　${meter().find(o=>o.k===w.status).t} ${w.status==='queue'?(w.released?'已放行':'待放行'):''}</p>`).join('')}</details></section></div>`
}
function review() {
  const j=selected,w=j.waiting,real=w?.local_cut,shots=real?.timeline??sequence(j),length=seconds(j)
  const choices=jobs.map(t=>`<button class="toReview ${t===j?'selected':''}" data-review="${t.sku_id}">${thumb(t,true)}<div class="desc"><h4>${t.name}</h4>
    <span class="step" style="--flag:var(--${t.wait?'amber':'mint'})"><u></u>${t.stage}</span></div></button>`).join('')
  const head=header('审片室','待审核 '+total('wait')+' 条 · 样片计入制作目标',nav('flow','制作进度'))
  if(!w || j.frozen) return head+`<section class="panel box"><h2>${j.name} · ${j.stage}</h2>${actions(j)}<div class="taskTabs">${choices}</div></section>${history(j)}`
  if(reviewPin?.version!==j.version || reviewPin.scope_id!==j.scope_id) return head+`<section class="panel box"><h2>作品进度已变更</h2><button class="primary" data-review="${j.sku_id}">重新查看当前版本</button></section>`
  const check=j.log.find(e=>e.work_id===w.work_id && e.revision===w.revision && e.event_type==='QualityChecked')
  return head+`<div class="revLayout">
    <aside class="sideReels panel"><div class="secbar"><h2>本批送审</h2><small>${jobs.length} 款</small></div>${choices}</aside>
    <section class="viewer panel ${real?'real-viewer':''}">${real?playerFrame(j,w):`<div class="frame"><div class="softFilm">${frame(j)}</div><div class="filmPic" id="filmPic">${frame(j)}</div>
    <span class="reviewTag">${i('GalleryHorizontalEnd',13)}静态分镜模拟</span><span id="frameMark">01 / 0${shots.length}</span>
    <button id="playMain" data-action="play" aria-label="播放示意">${i('Play',24)}</button>
    <div class="filmBtns"><button id="playCtrl" aria-label="播放或暂停" data-action="play">${i('Play',16)}</button><span id="clock">00:00</span>
    <input id="seek" aria-label="预览进度" type="range" min="0" max="${length}" value="0" step="0.1"><span>${mark(length*1000)}</span></div></div>
    <div class="filmSeq">${shots.map((s,k)=>`<button data-sec="${s.start_ms/1000}" class="${k?"":"segOn"}"><span>0${k+1}</span>${s.audio==="mute"?"静音":"对白"}<b>${s.duration_ms/1000}s</b></button>`).join("")}</div>`}
    ${j.story?`<div id="story-beat">${beat(j,0)}</div>`:''}</section>
    <aside class="panel report"><div class="row tags"><span>${w.sample?'样片':'抽检'}</span><b>第 ${w.revision} 版 · ${length} 秒</b></div><h2>${j.name}</h2><p class="muted">${w.work_id}</p>
    <div class="tip"><b>${i('ScanEye',16)}${real?'本机音画检查':'模拟质检'}</b><p>${real?'已解码并测量时长。请检查人物、款式、动作衔接、切点和对白尾音。':esc(check?.payload.message??'暂无记录')}</p></div>
    <div class="reviewMarks">${shots.map(s=>`<div>${i(s.audio==="mute"?"VolumeX":"MessagesSquare",15)}${mark(s.start_ms)} – ${mark(s.end_ms)}　${s.audio==="mute"?"静音":"对白"}</div>`).join("")}</div>${j.story?storySummary(j.story):""}
    <details><summary>核对样片编号</summary><p>${w.cut_asset_id}</p></details>
    ${w.revision>1?`<div class="tip">上次退回 · ${j.decisions.at(-1).at_ms/1000} 秒<p>${esc(j.decisions.at(-1).feedback)}</p></div>`:''}
    <div class="verdict"><p>${w.sample?'本条计入目标 '+j.target+' 条，余下 '+j.queue+' 条等待领取。':'通过后计入完成数量，不增加目标。'}${j.paused?'本款已暂停。':''}</p>
    <div class="decide">${act('return','退回导演','Undo2')}${act('approve',w.sample?'样片通过':'抽检通过','Check','primary')}</div></div></aside></div>${history(j)}`
}
function beat(j,index) {
  const shot=sequence(j)[index]
  const config=j.story.plan.quote.segments[index]
  return `<b>${esc(shot.text)}</b><p>${esc(shot.camera)} · ${esc(config.name)} · ${esc(shot.asset_ids.join(' / '))}</p>`
}
function seek(s) {
  if($('movie')){$('movie').currentTime=+s;return}
  $('seek').value=s
  $('clock').textContent=clock(s*1000).slice(3)
  const shots=sequence(selected)
  const part=Math.max(0,shots.findLastIndex(x=>s*1000>=x.start_ms))
  $('frameMark').textContent='0'+(part+1)+' / 0'+shots.length
  if($('filmPic').dataset.frame!==String(part)) {
    $('filmPic').dataset.frame=String(part)
    $('filmPic').innerHTML=frame(selected,part)
    if(selected.story) $('story-beat').innerHTML=beat(selected,part)
  }
  document.querySelectorAll('[data-sec]').forEach((b,n)=>b.classList.toggle('segOn',n===part))
  if(s>=seconds(selected)) stopPlayer()
}
function stopPlayer() {
  $('movie')?.pause()
  clearInterval(player)
  player=null
  if($('playMain')) {
    $('playMain').hidden=false
    $('playCtrl').innerHTML=i('Play',16)
  }
}
function play() {
  if(player) return stopPlayer()
  if(+$('seek').value>=seconds(selected)) seek(0)
  $('playMain').hidden=true
  $('playCtrl').innerHTML=i('Pause',16)
  player=setInterval(()=>seek(+$('seek').value+0.1),100)
}
function decision(action) {
  const j=reviewPin,w=j.waiting, yes=action==='approve'
  stopPlayer()
  const last=Math.max(0,Math.round(seconds(j)*1000)-1)
  const position=$('movie')?.currentTime??+$('seek').value
  const at=Math.max(0,Math.min(last,Math.round((Number.isFinite(position)?position:0)*1000)))
  modal(yes?'确认通过':'退回导演',`<form id="decision" data-choice="${action}"><p>${j.name} · 第 ${w.revision} 版 · ${w.work_id}</p>
    ${yes?`<div class="infoBox">仅确认当前款式和版本。${j.queue?'其余 '+j.queue+' 条仍需领取。':''}</div>`:
    `<label class="dialogRow">问题位置（秒）<input name="seconds" type="number" min="0" max="${last/1000}" step="0.001" required value="${at/1000}"></label>
    <textarea rows="4" required maxlength="500" name="feedback" aria-label="退回意见" placeholder="请描述问题，例如领口颜色不符"></textarea>
    <p>原话和时间点会交给导演。重做后仍需人工确认。${w.local_cut?'保留其他片段，重做前另行核价。':'模拟估费另计 '+money(unit(j))+'。'}</p>`}
    ${op('ReviewDecided',yes?'确认通过':'提交退回','primary maxi')}</form>`,j)
}
function handoff(seq) {
  const e=events.find(e=>e.event_seq===seq)
  const people=[e.from_role,e.to_role].map((r,n)=>`<button data-role="${roles.indexOf(r)}"><span class="whoSymbol">${roleMark(roles.indexOf(r),'dialog'+n)}</span>${nameOf(r)}</button>`)
  modal('交接消息',`<div class="dispatchPeople">${people[0]}<div>${i('MoveRight',34)}<small>${time(e.occurred_at)}</small></div>${people[1]}</div>
    <div class="detailEvent"><b>${esc(e.payload.message)}</b><p>${e.work_id?e.work_id+' · 第 '+e.revision+' 版':batchID} · ${e.event_id}</p>
    ${e.payload.feedback?`<p>${e.payload.at_ms!=null?e.payload.at_ms/1000+' 秒 · ':''}${esc(e.payload.feedback)}</p>`:''}
    ${e.payload.reference_asset_ids?`<p>分段素材　${esc(e.payload.reference_asset_ids.join(' / '))}</p>`:''}
    ${e.payload.charges?.map(c=>`<p>${esc(productAgent(e,c))} · ${esc(c.model_id)} · ${money(c.amount_minor)}</p>`).join('')??''}
    ${e.event_type==='CutReady'&&e.payload.local?`<p>实测播放时长 ${e.payload.duration_ms/1000} 秒</p>`:''}
    ${e.payload.task_id?`<p>本机任务 ${esc(e.payload.task_id)}</p>`:''}
    ${e.payload.code?`<p>${esc(e.payload.code)} · 保留 ${e.payload.kept?.length??0} 段</p>`:''}
    ${e.event_type==='CutReady'&&e.payload.local?'':`<p>${e.payload.local?'本机':'模拟'}处理 ${e.payload.duration_ms/1000} 秒 · ${money(e.payload.amount_minor)}</p>`}</div>
    ${e.sku_id?`<button class="maxi primary" data-sku="${e.sku_id}">${product(e.sku_id).name} · 查看单款流程</button>`:''}`)
}
function productAgent(event,charge) {
  return jobs.find(j=>j.scope_id===event.scope_id)?.story?.plan.quote.agents[charge.agent]?.label??charge.agent
}
function ledger(byRole=false) {
  const totals=jobs.find(j=>j.local)?.local.totals
  const rows=byRole?roles.map((r,k)=>[names[k],events.filter(e=>e.from_role===r)]):jobs.map(j=>[j.name,j.log])
  const rework=expense(events.filter(e=>e.revision>1))
  const pct=Math.round(amount()*1000/batch.amount_minor)/10
  modal('本批费用与耗时',`<div class="l12-box"><div class="l12-sum"><div><span class="l12-label">${i('Wallet',15)}模拟费用</span><strong>${money(amount())}</strong>
    <p>方案估价 ${money(batch.amount_minor)}<br>已发生返工 ${money(rework)}</p></div>
    <div class="l12-ring"><svg viewBox="0 0 96 96" fill="none" aria-hidden="true"><circle cx="48" cy="48" r="43" stroke="var(--line)" stroke-width="5"/>
    <circle cx="48" cy="48" r="43" pathLength="100" stroke="${pct>100?'var(--amber)':'var(--mint)'}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${Math.min(100,pct)} 100" transform="rotate(-90 48 48)"/></svg><span>占估价</span><strong>${pct}%</strong></div></div>
    ${balanceLine(totals)}
    ${totals?`<p>累计处理 ${(totals.processing_ms/1000).toFixed(2)} 秒 · 首次领取至最近回执 ${(totals.elapsed_ms/1000).toFixed(2)} 秒（含暂停与人工等待）</p>`:''}
    <div class="l12-switch"><button data-action="ledger" aria-pressed="${!byRole}">${i('Package',15)}按商品</button><button data-action="roles" aria-pressed="${byRole}">${i('Users',15)}按角色</button></div>
    <div class="l12-row l12-head"><span>${byRole?'角色':'商品'}</span><span>累计处理</span><span>模拟费用</span></div>
    ${rows.map(([name,list],ix)=>`<details class="l12-item"><summary class="l12-row"><span class="l12-name">${byRole?`<span class="l12-avatar">${roleMark(ix,'cost')}</span>`:thumb(jobs[ix])}${name}</span>
      <span class="l12-time">${duration(list)}</span><strong>${money(expense(list))}</strong>${i('ChevronDown',14)}</summary>
      <div class="l12-list">${(byRole?jobs:roles).map((x,k)=>{const cost=expense(list.filter(e=>byRole?e.sku_id===x.sku_id:e.from_role===x))
        return `<div><span>${byRole?x.name:names[k]}</span><span class="l12-track"><span style="width:${100*cost/(expense(list)||1)}%"></span></span><span>${money(cost)}</span></div>`}).join('')}</div></details>`).join('')}
    <p>按交接发起方统计。并行步骤累计计时，与等待时长不同。返工已计入合计。</p></div>`)
}

function extra() {
  if(route==='team') return creative.render(state.studio,route)+header('本批角色交接','点击角色查看协作全景')+`<div class="lotCards">${roles.map((r,k)=>`<button class="panel lotButton" data-role="${k}"><span class="whoSymbol">${roleMark(k,'team')}</span><b>${names[k]}</b><small>${crew(k)[1]} · ${roleEvents(k).length} 次交接</small></button>`).join('')}</div>`
  if(['assets','studio'].includes(route)) return creative.render(state.studio,route)
  return header('数据复盘','昨日经营示例 · 未连接真实账号')+`<section class="panel box">${[['成交额','¥ 28,640.80'],['播放量','186,420'],['商品点击','8,246'],['成交订单','386']].map(([k,v])=>`<div class="dialogRow">${k}<b>${hidden?'•••':v}</b></div>`).join('')}${act('hide',hidden?'显示经营数据':'隐藏经营数据')}</section>`
}

function render(preserve=false) {
  const draft=$('ask')?.value, position=$('watchBody')?.scrollTop
  const count=document.querySelector('[name=count]')?.value
  const focused=document.activeElement.id
  stopPlayer()
  navigation()
  const body=!batch.approved && ['flow','review'].includes(route)?quote():
    ({home,flow,network,review}[route]??extra)()
  $('main').innerHTML=(!batch.approved && !['flow','review'].includes(route)?`<div class="between infoBox">方案待确认 · ${money(batch.amount_minor)}${nav('flow','查看报价')}</div>`:'')+body+footer
  $('main').dataset.seq=state.event_seq
  creative.bind()
  if($('movie'))track($('movie'),selected,beat)
  if(draft && $('ask')) $('ask').value=draft
  if(preserve) {
    if(position && $('watchBody')) $('watchBody').scrollTop=position
    if(count && document.querySelector('[name=count]')) document.querySelector('[name=count]').value=count
    if(focused) $(focused)?.focus({preventScroll:true})
  }
}
function go(to,sku) {
  popup.close()
  route=to
  node=undefined
  if(sku) selected=jobs.find(j=>j.sku_id===sku)??jobs[0]
  else if(to==='review') selected=jobs.find(j=>j.wait)??selected
  if(to==='review') reviewPin=selected
  render()
  window.scrollTo(0,0)
}
function watch(k,r) {
  tab=k
  limit=30
  if(r!=null) role=Number(r)
  if(route!=='network') go('network')
  else {popup.close();render()}
  if(innerWidth<=1000) $('activityPane').scrollIntoView({block:'start'})
}
function withdraw() {
  const j=selected
  modal('申请撤回',`<p>${j.name} · 完成 ${j.done} 条，制作中 ${j.run} 条，待审 ${j.wait} 条，排队 ${j.queue} 条。</p>
    <div class="infoBox">保留最近一次通过的决定，登记变更单并冻结本款。当前离线版无法解除冻结。</div>${op('Withdraw','确认提交变更单','primary maxi')}`,j)
}
function runAction(a) {
  const handlers={
    studio:()=>openCreative($('proposal')?.elements.brief.value??$('ask')?.value??''),drafts:()=>creative.open('drafts'),
    new:()=>plan($('ask')?.value),close:()=>popup.close(),
    theme:()=>{localStorage.setItem('theme',document.body.classList.toggle('light')?'light':'dark');navigation()},
    hide:()=>{hidden=!hidden;render(true)},
    inbox:()=>go(batch.approved?'review':'flow'),
    account:()=>modal('本地工作空间',`<p>模拟账号 ${ACCOUNT} · 批次 ${batchID} · 方案第 ${batch.plan_version} 版</p><div class="infoBox">本机保存操作记录，不调用外部模型，不扣费，不发布。仅使用匿名演练内容。</div>${nav('flow','查看制作中心')}`),
    more:()=>{limit+=30;render(true)}, play,withdraw, ledger:()=>ledger(),roles:()=>ledger(true),
    approve:()=>decision('approve'),return:()=>decision('return'),
    limit:()=>modal('调整本机模拟总额度',`<form id="local-limit"><p>适用于全部本机样片，已用和预留都占额度。不会启用真实扣款。</p><label>人民币（元）<input name="limit" type="number" step="0.01" min="0.01" value="${(state.balance?.limit_minor??10000)/100}" required></label><button class="primary maxi">确认调整</button></form>`,selected),
    all:()=>submit('Claim',{count:selected.ready})
  }
  handlers[a]?.()
}
function download(manifest) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(manifest,null,2)],{type:'application/json'}))
  a.download=`mock-${manifest.batch_id}-${manifest.sku_id}.json`
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),10000)
}

// Only one writer per tab. A decision always carries the snapshot the reviewer saw.
async function submit(operation,extra={},scope=selected,file) {
  if(busy) return
  busy=true
  document.body.setAttribute('aria-busy','true')
  try {
    if(operation==='PlanProposed') {
      if(!extra.items.length) throw Error('请至少选择一款，填写 1 到 100 条')
      scope=null
    }
    if(operation==='PlanApproved') {scope=null; extra={amount_minor:batch.amount_minor}}
    if(operation==='Withdraw') {
      const d=scope.decisions.findLast(row=>row.decision==='approve')
      extra={work_id:d.work_id,revision:d.revision,round:d.round,cut_asset_id:d.cut_asset_id}
    }
    if(['LocalSample','Limit','ImportRaw','Reconcile','ResumeLocal','Requote','CancelPending','ApproveRemainder'].includes(operation)){
      const {price,w,r,proposal}=localInfo(scope)
      if(operation==='ApproveRemainder')extra={amount_minor:proposal.amount_minor,proposal_id:proposal.id}
      if(operation==='ResumeLocal')extra={request_id:r.error.request_id,task_id:r.error.task_id}
      extra={...extra,work_id:w.work_id,revision:w.revision,confirm:true,...(operation==='LocalSample'&&{amount_minor:price})}
    }
    const c=checkCommand(command(operation,operation==='PlanProposed'?null:batch,scope,extra))
    const res=file?await upload('raw',c,file):await fetch('/api/command',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(c)})
    const result=await res.json()
    if(!res.ok || result.status!=='accepted') {
      popup.close()
      await sync(true)
      if(['RETURNED_MEDIA','KIT_EXHAUSTED','MEDIA_CHANGED'].includes(result.code)){
        const panel=document.querySelector('.local-box')
        if(panel&&selected?.scope_id===c.scope_id){
          const alert=document.createElement('p')
          alert.setAttribute('role','alert')
          alert.textContent=result.message
          panel.querySelector('[role=alert]')?.remove()
          panel.prepend(alert)
        }
      }
      flash(result.message+' · '+(result.hint||'请核对最新进度'))
      return
    }
    if(result.manifest) download(result.manifest)
    popup.close()
    if(operation==='PlanProposed') {
      batchID=result.batch_id
      selected=null
      filter=''
    }
    await sync(true)
    go(operation==='Generate'?'review':'flow',selected.sku_id)
    const messages={ResumeLocal:'已确认按原编号恢复本机处理',Reconcile:'已请求核对原任务',Requote:'请核对剩余项目及金额',CancelPending:'已释放未派发项的预留',ApproveRemainder:'已批准剩余报价',LocalSample:'本机任务已登记，可在协作全景查看',ImportRaw:'已校验并登记原片',Limit:'模拟总额度已调整',PlanProposed:'方案已保存，尚未派工',PlanApproved:'报价已确认，各款先制作一条样片',Generate:'模拟样片已送审',Claim:'已领取 '+extra.count+' 条',
      Finish:'模拟批量制作完成',Export:'已请求下载模拟清单',Withdraw:'已保留原决定，登记变更单',Pause:'已暂停本款制作',Resume:'已恢复本款制作',
      ReviewDecided:extra.decision==='approve'?'已通过，仅计入本款目标':'退回意见已交导演，新版仍需人工确认'}
    flash(messages[operation])
  } catch(e) {
    const message=e instanceof TypeError?'连接中断，操作结果待核对，请先刷新':e.message
    if(popup.open) $('warning').textContent=message
    else flash(message)
  } finally {
    busy=false
    document.body.removeAttribute('aria-busy')
  }
}
async function sync(force=false) {
  if(!force && (busy||syncing)) return
  syncing=true
  try {
    const res=await fetch('/api/state'+(state&&!force?'?after='+state.event_seq:''),{cache:'no-store'})
    if(res.status===204) {
      if($('sync')) $('sync').textContent=nativeMode?'本机工作台 · 实扣 ¥ 0':'本机模拟 · 实扣 ¥ 0'
      return
    }
    if(!res.ok) throw Error(res.status===401?'会话已过期，请刷新页面':'本地工作台暂未响应')
    const fresh=await res.json()
    if(fresh.contract_version!==version || fresh.account_id!==ACCOUNT) throw Error('工作台版本或账号不匹配')
    if(!force && (busy||fresh.event_seq<=state?.event_seq)) return
    const keepMovie=$('movie')&&selected&&fresh.batches.find(x=>x.batch_id===batchID)?.scopes.find(s=>s.scope_id===selected.scope_id)?.version===selected.version
    state=fresh
    selectBatch()
    if(!force&&keepMovie)return
    if(!force) {
      render(true)
      if(popup.open && dialogPin && dialogPin.version!==selected.version) {
        $('warning').textContent='进度已变更，请关闭后重新核对。'
        popup.querySelector('[data-op]').disabled=true
      }
    }
  } catch(e) {
    if(force) throw e
    const msg=e instanceof TypeError?'连接中断，等待重连':e.message
    if($('sync')) $('sync').textContent=msg
    else $('main').textContent=msg
  } finally {syncing=false}
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(!b || busy) return
  const d=b.dataset
  if(d.go||d.route) go(d.go||d.route)
  else if(d.action) runAction(d.action)
  else if(d.role) watch('focus',d.role)
  else if(d.feed||d.tab) watch(d.feed||d.tab)
  else if(d.sku) go('flow',d.sku)
  else if(d.review) go('review',d.review)
  else if(d.event) handoff(+d.event)
  else if(d.node) {node=+d.node;render();$('nodeFocus').scrollIntoView({block:'nearest'})}
  else if(d.sec) seek(+d.sec)
  else if(d.product) plan('',d.product)
  else if(d.op && !b.form) submit(d.op,{},d.op==='Withdraw'?dialogPin:selected)
})
document.addEventListener('submit',e=>{
  e.preventDefault()
  const f=e.target
  const data=Object.fromEntries(new FormData(f))
  if(f.id==='composer') {
    const text=$('ask').value.trim()
    if(/昨日|昨天|复盘/.test(text)) return go('insight')
    if(/进度|制作中心/.test(text)) return go('flow')
    if(/审片室|待审/.test(text)) return go('review')
    if(/换品|模板|剧情|分镜|开[头场]|无人|展示|创作|台词/.test(text)) return openCreative(text)
    return plan(text)
  }
  if(f.id==='local-limit')submit('Limit',{limit_minor:Math.round(+data.limit*100)},dialogPin)
  if(f.id==='proposal') submit('PlanProposed',{items:items(),brief:data.brief})
  if(f.id==='claim') submit('Claim',{count:Number(data.count)})
  if(f.id==='decision') submit('ReviewDecided',f.dataset.choice==='approve'?{decision:'approve'}:
    {decision:'return',feedback:data.feedback,at_ms:Math.round(Number(data.seconds)*1000)},dialogPin)
})
document.addEventListener('input',e=>{
  if(e.target.id==='seek') seek(+e.target.value)
  if(e.target.form?.id==='proposal') estimate()
})
document.addEventListener('change',e=>{
  if(e.target.dataset.raw && e.target.files?.[0]) submit('ImportRaw',{segment_no:+e.target.dataset.raw},selected,e.target.files[0])
  if(e.target.id==='batch' && !busy) {
    batchID=e.target.value
    filter=''
    selected=null
    selectBatch()
    go(batch.approved?route:'flow')
  }
  if(e.target.id==='lens') {filter=e.target.value;limit=30;render()}
})
function openCreative(text) {
  if(!text) return creative.open('create')
  const p=state.studio.library.products.find(p=>text.includes(p.name))??
    catalog.find((p,k)=>[/背心/,/保暖衣/,/袜/][k].test(text))
  const mode=/仅展示|只展示|单段/.test(text)?'display':/无人|不出镜/.test(text)?'silent':/创作|编剧/.test(text)?'ai':'template'
  creative.open('create',{mode,sku_id:p?.sku_id,idea:text.slice(0,600),target:Math.min(100,Number(text.match(/(\d+)\s*条/)?.[1])||10)})
}
$('main').insertAdjacentHTML('beforebegin','<div id="barline" class="bar"></div>')
$('main').textContent='正在读取本机工作台…'
await sync()
window.addEventListener('focus',()=>sync())
setInterval(()=>sync(),1500)

