import { testPanel,imageSource } from './media.mjs'
import { libraryView,pendingOriginals } from '../catalog/view.mjs'
import { modelsView } from '../adapters/catalog/view.mjs'

const {esc,i,photo,roleMark}=window.artwork
const money=n=>n==null?'待核价':'¥ '+(n/100).toFixed(2)
const select=(name,rows,value)=>`<select name="${name}">${rows.map(([id,t])=>`<option value="${esc(id)}" ${String(value)===String(id)?'selected':''}>${esc(t)}</option>`).join('')}</select>`
const field=(label,body)=>`<label class="g-field"><span>${label}</span>${body}</label>`
const option=(key,text,active)=>`<button type="button" data-page="${key}" aria-pressed="${active===key}">${text}</button>`
const button=(key,label,style='outline')=>`<button type="button" class="${style}" data-creative="${key}">${label}</button>`
const modes=[['silent','无人开场'],['template','沿用模板'],['ai','AI 创作'],['custom','自写剧情'],['display','仅展示']]
const reviewNames=['前三秒留人','完播潜力','购买转化','合规','生成可行性','展示衔接','原创性']
const weights=[20,15,15,15,15,10,10]
const tabs=[['create','创作台'],['library','商品与模板'],['models','模型管理'],['drafts','方案记录']]
const tile=(n,t,tag='')=>`<div class="g-title"><h2><span class="g-index">${n}</span>${t}</h2>${tag}</div>`
const pill=(s,k='')=>`<span class="g-pill ${k}">${esc(s)}</span>`
const rows=lines=>lines.map(t=>`<p>${esc(t)}</p>`).join('')
const detail=(title,body,open=false)=>`<details ${open?'open':''}><summary>${title}${i('ChevronDown',15)}</summary>${body}</details>`
const selectedName=(items,id)=>items.find(x=>x.model_id===id)?.name??id
export function artOf(product,studio,actor=false,assetIds) {
  if(actor && assetIds) {
    const person=studio.library.assets.find(a=>a.kind==='person'&&imageSource(a)&&assetIds.includes(a.asset_id))
    if(person) return `<img class="g-img" src="${esc(imageSource(person))}" alt="本段人物参考图">`
  }
  const refs=studio.library.assets.filter(a=>a.sku_id===product.sku_id && a.kind==='product' && imageSource(a))
  const ref=assetIds?refs.find(a=>assetIds.includes(a.asset_id)):refs.find(a=>a.approved&&!a.test_only)
  if(ref) return `<img class="g-img" src="${esc(imageSource(ref))}" alt="">`
  if(Number.isInteger(product.image)) return photo(product.image+(actor?0:3))
  return `<div class="g-placeholder">${i('Package',30)}</div>`
}

function setRequest(r) {
  const setup={...r}
  const [a,b]=r.mode==='display'?[null,0]:[0,1]
  for (const [k,n] of [['a',a],['b',b]]) {
    if(n===null) continue
    setup[k]={seconds:r.durations?.[n]/1000||(k==='a'?10:11),ids:r.refs?.[n]??[],
      manual:!!r.refs,model:r.models?.[n]?.model_id||'',...r.models?.[n]?.params}
  }
  return setup
}

function requestFrom(form,setup,studio) {
  const v=Object.fromEntries(new FormData(form))
  const {mode,sku_id,opening_id,display_id,scene,idea='',script=''}=v
  Object.assign(setup,{mode,sku_id,opening_id,display_id,scene,script,
    max_rounds:+v.max_rounds,threshold:+v.threshold,variation:+(v.variation||0),
    weights:weights.map((_,n)=>+v['w'+n]),auto_revise:!!v.auto_revise,
    person_in_display:!!v.person_in_display,manual:!!v.manual})
  if(v.idea!==undefined) setup.idea=idea
  const order=form.querySelector('[name=a_time]')?['a','b']:['b']
  const durations=[],models=[],refs=[]
  for (const k of order) {
    const ids=[...form.querySelectorAll('[name='+k+'_ref]:checked')].map(el=>el.value)
    const {ratio,resolution}=studio.models.agents.video.params
    const p=setup[k]={seconds:+v[k+'_time'],model:v[k+'_model'],ids,
      ratio:v[k+'_ratio']??ratio,resolution:v[k+'_resolution']??resolution}
    durations.push(Math.round(p.seconds*1000))
    models.push({...(p.model&&{model_id:p.model}),params:{ratio:p.ratio,resolution:p.resolution}})
    refs.push(ids)
  }
  return {mode,sku_id,opening_id,display_id,scene,idea,script,variation:setup.variation,
    max_rounds:setup.max_rounds,threshold:setup.threshold,weights:setup.weights,
    auto_revise:setup.auto_revise,person_in_display:setup.person_in_display,
    durations,models,...(v.manual&&{refs})}
}

function editor(studio,s) {
  const {library:lib,models:m}=studio
  const product=lib.products.find(p=>p.sku_id===s.sku_id)??lib.products[0]
  const mode=s.mode||'silent',single=mode==='display',manual=s.manual??!!s.refs
  const video=m.agents.video
  function source(kind,id) {
    const list=lib.templates.filter(t=>t.kind===kind)
    return select(kind+'_id',list.map(t=>[t.id,t.name+' · V'+t.versions.length+(t.versions.at(-1).locks.length?' · 已锁定':'')]),id??list[0].id)
  }
  function segment(k) {
    const a=k==='a', part=s[k]??{}
    const list=m.items.filter(x=>x.kind==='video').map(x=>[x.model_id,x.name+' · '+money(x.amount_minor)])
    if(part.model && !list.some(([id])=>id===part.model)) list.push([part.model,part.model+' · 已下架'])
    const name=a?'开场':'商品展示', n=single||a?'01':'02'
    const item=m.items.find(x=>x.model_id===(part.model||video.model_id))
    const cap=item?.capabilities
    return `<div class="g-segment">
      <div class="g-title"><b>${n}　${name}</b>${pill(a&&mode!=='silent'?'按剧情配音':'无声 · 无字幕')}</div>
      <div class="g-grid g-settings">${field('视频模型',select(k+'_model',[['','跟随角色 · '+selectedName(m.items,video.model_id)],...list],part.model||''))}
      ${field('时长（秒）',`<input name="${k}_time" type="number" min="1" max="30" step="0.1" required value="${part.seconds??(a?10:11)}">`)}</div>
      <div class="g-grid">${field('画幅',select(k+'_ratio',[['9:16','9:16 竖屏'],['16:9','16:9 横屏']],part.ratio??video.params.ratio))}
      ${field('清晰度',select(k+'_resolution',[['720p','720p'],['1080p','1080p']],part.resolution??video.params.resolution))}</div>
      <p class="g-note">${cap?esc(item.name)+' · '+cap.min_ms/1000+'–'+cap.max_ms/1000+' 秒 · 最多 '+cap.max_refs+' 张参考图':'当前型号已下架，请另选模型'}</p>
      <div class="g-refs" ${manual?'':'hidden'}>${lib.assets.filter(a=>!a.test_only).map(asset=>`<label class="g-check"><input type="checkbox" name="${k}_ref" value="${asset.asset_id}" ${part.ids?.includes(asset.asset_id)?'checked':''}>
        ${esc(asset.label)} ${pill(!asset.approved?'待核对':asset.sku_id&&asset.sku_id!==product.sku_id?'异款':asset.asset_id,!asset.approved||asset.sku_id&&asset.sku_id!==product.sku_id?'warn':'')}</label>`).join('')}</div>
      </div>`
  }
  const count=lib.assets.filter(a=>a.kind==='person'&&a.approved).length
  return `<form id="story-form"><div class="g-columns">
    <div><section class="panel box">${tile('01','选款与创作',button('manage','管理资料 '+i('ChevronRight',14),'flat'))}
      <div class="g-product"><div class="thumb">${artOf(product,studio)}</div>
        ${field('具体款式',select('sku_id',lib.products.map(p=>[p.sku_id,p.name+' · '+p.variant]),product.sku_id))}</div>
      <fieldset class="g-choice"><legend>创作方式</legend>${modes.map(([id,name])=>`<label><input type="radio" name="mode" value="${id}" ${mode===id?'checked':''}><span>${name}</span></label>`).join('')}</fieldset>
      <div class="g-grid"><label class="g-field"><span>${single?'移除前核对开头锁定':'开头模板'}</span>${source('opening',s.opening_id)}</label>
      ${field('展示模板',source('display',s.display_id))}</div>
      ${['custom','ai'].includes(mode)?field(mode==='ai'?'给编剧的灵感（可留空）':'新剧情或台词',`<textarea rows="3" name="idea" maxlength="600" ${mode==='custom'?'required':''} placeholder="例如，清晨出门，先拍窗边的商品">${esc(s.idea??'')}</textarea>`):''}
      ${mode==='ai'?field('创意方向',select('variation',[[0,'自然问答'],[1,'悬念开场'],[2,'场景叙事']],s.variation??0)):''}
      ${field('场景',`<input name="scene" maxlength="120" value="${esc(s.scene??'')}" placeholder="留空沿用模板场景">`)}
      ${!single&&mode!=='silent'?`<label class="g-check"><input type="checkbox" name="person_in_display" ${s.person_in_display?'checked':''}>展示段沿用同一人物</label>
        <p class="g-note">${count?'人物库中有 '+count+' 份已确认参考图。':'人物库为空。出镜前请在商品与模板中登记并审核人物参考图。'}</p>`:''}
      <p class="g-note">${mode==='silent'?'保留同款展示，开场改拍商品外观。':mode==='display'?'只制作一段商品展示，按实际时长计价。':'创作与评审由本机规则模拟。'}每次只修改副本。</p>
    </section>
    <section class="panel box">${tile('02','剧本评审',pill('模拟'))}
      ${field(single?'手动修改展示说明（可选）':mode==='silent'?'手动修改开场画面（可选）':'手动修改开场台词（可选）',`<textarea name="script" rows="2" maxlength="2000" placeholder="留空由编剧根据商品证据改稿">${esc(s.script??'')}</textarea>`)}
      <div class="g-grid">${field('及格线',`<input type="number" name="threshold" min="0" max="100" required value="${s.threshold??75}">`)}
      ${field('轮数上限',`<input type="number" name="max_rounds" min="1" max="5" required value="${s.max_rounds??2}">`)}</div>
      <label class="g-check"><input type="checkbox" name="auto_revise" ${s.auto_revise?'checked':''}>允许编剧自动修订，到上限仍未通过则暂停</label>
      ${detail('调整七项评分权重',`<div class="g-grid">${reviewNames.map((name,k)=>field(name,`<input type="number" name="w${k}" min="0" max="100" required value="${s.weights?.[k]??weights[k]}">`)).join('')}</div>`)}
    </section></div>
    <div><section class="panel box">${tile('03','分段与参考图',pill('模拟目录 V'+m.revision,'ok'))}
    <label class="g-check"><input type="checkbox" name="manual" ${manual?'checked':''}>逐段指定参考图</label>
    <p class="g-note">默认匹配已审核的同款资料。你也可以手选，错款或未审图片会阻止制作。</p>
    ${single?'':segment('a')}${segment('b')}
    <button class="primary" type="submit" id="build-story">${i('Clapperboard',18)}评审并生成分镜</button>
    <p class="g-note">只生成方案，确认报价后才开始模拟制作。</p></section></div></div></form>`
}

function reviewPanel(review) {
  return `<section class="panel box">
    ${tile('01','剧本评审',pill(review.passed?'已通过':review.status==='limit'?'已到轮数上限':'等待修改',review.passed?'ok':'warn'))}
    ${review.rounds.map(r=>detail(`第 ${r.round} 轮　${r.score} 分 · 及格线 ${review.threshold}`,
      `<div class="g-scores">${r.criteria.map(c=>`<span>${esc(c.label)} <b>${c.score}</b></span>`).join('')}</div>
       <p>${esc(r.text)}</p>${rows(r.strengths||[])}${r.issues.map(issue=>`<div class="g-callout">
       <b>${esc(issue.message)}</b>${issue.quote?`<p>原句　${esc(issue.quote)}</p>`:''}<p>${esc(issue.suggestion||'')}</p></div>`).join('')}`,
      !r.passed||r===review.rounds.at(-1))).join('')}
    </section>`
}

export function storySummary(story) {
  const {plan:p}=story, q=p.quote
  const agents=Object.values(q.agents)
  return `<div class="g2 g-summary">${detail(`${story.id} · ${p.segments.length} 段分镜与模型快照`,
    `<p>模拟目录 V${q.revision}　单条 ${money(q.amount_minor)}　评审 ${p.review.score} 分</p>
    ${p.segments.map((s,k)=>`<div class="g-shot-info"><b>${s.segment_no}　${s.duration_ms/1000} 秒 · ${esc(q.segments[k].name??s.model_id)} · ${s.audio==='mute'?'静音':'对白'}</b>
       <p>${esc(s.prompt)}</p><p>参考图　${esc(s.asset_ids.join(' · '))}</p></div>`).join('')}
    ${detail('查看各角色当时的配置',agents.map(a=>`<p>${esc(a.label)}　${esc(a.name??a.model_id)} · ${esc(JSON.stringify(a.params))}</p>`).join(''))}
    <p>模板　${esc(p.template_versions.map(v=>v.id+' V'+v.version).join(' · '))}</p>
    <p>证据　${esc(p.evidence_ids.join(' · '))}</p>`)}</div>`
}

function shotCard(s,k,plan,studio) {
  const model=plan.quote.segments[k]
  const asset=id=>studio.library.assets.find(a=>a.asset_id===id)
  return `<article class="g-shot">
    <div class="g-title"><b>${s.kind==='opening'?'开场':'商品展示'} · ${s.start_ms/1000}–${s.end_ms/1000} 秒</b>${pill(s.audio==='mute'?'静音':'对白')}</div>
    <div class="g-shot-body">
    <div class="cover">${artOf(plan.product,studio,s.person,s.asset_ids)}<b>${String(k+1).padStart(2,'0')}</b></div>
    <div><b>${esc(s.text)}</b>
      <p>${esc(s.camera)} · ${esc(s.scene)}</p><p>${esc([s.action===s.text?'':s.action,s.outfit].filter(Boolean).join(' · '))}</p>
      <p>${esc(model.name??model.model_id)} · ${esc(model.params?.ratio??'待定')} · ${esc(model.params?.resolution??'待定')} · ${money(model.amount_minor)}</p>
    </div></div>
    <div class="g-row">${s.references.map(ref=>`<span class="g-pill ${ref.approved?'':'warn'}" title="${esc(ref.source??'')}">${esc(ref.slot)} · ${esc(ref.label??ref.asset_id)}</span>`).join('')||pill('待补参考图','warn')}</div>
    ${detail('查看适配提示词与素材来源',`<p class="g-preserve">${esc(s.prompt||'请先解决本段问题')}</p>
       ${s.asset_ids.map(id=>`<p>${esc(id)} · ${esc(asset(id)?.source??'找不到此素材')}</p>`).join('')}`)}
    </article>`
}

function draftView(studio,d,target) {
  const p=d.plan, q=p.quote
  const stale=d.resources!==studio.resources
  if(d.kit)target=1
  const total=q.amount_minor==null?null:q.amount_minor*target
  return `<section class="panel box g-result">
    <div class="g-title"><div><span class="g-note">${d.id}　${d.parent_id?'源自 '+d.parent_id+'　':''}模拟目录 V${q.revision}</span>
      <h2>${esc(p.product.name)} · ${modes.find(m=>m[0]===d.request.mode)?.[1]}</h2></div>
      <div class="g-row">${d.kit?pill('本机合成 · 仅测试','ok'):button('revise','修改副本')}${button('fresh','新创作','flat')}</div></div>
    ${d.batch_id?`<div class="g-row">${pill('已建批次 '+d.batch_id,'ok')}${button('visit','查看批次','primary')}</div>`:
    stale?`<div class="g-callout">资料或模型目录已更新，原记录保留。${button('recheck','重新评审与核价')}</div>`:
    d.override_id?button('follow','查看本次例外版本 '+d.override_id):
    p.conflicts.length?`<div class="g-callout"><b>已暂停 · 锁定内容与当前要求冲突</b>${rows(p.conflicts)}
      <p>只对这份草稿生效，原稿和长期锁定不变。通过后仍需核对方案和报价。</p>
      <div class="g-row">${button('allow','仅允许本次修改','primary')}${button('revise','保留锁定，重新编辑')}</div></div>`:
    p.ready?`<form id="send-story" class="g-send">
      <label class="g-row">目标 <input name="target" type="number" min="1" max="${d.kit?1:100}" ${d.kit?'readonly':''} required value="${d.kit?1:target}"> 条</label>
      <div>模拟报价 <strong id="g-total">${money(total)}</strong><p>单条 ${money(q.amount_minor)} · 实扣 ¥ 0</p></div>
      <button type="submit" class="primary">送往制作中心核价 ${i('ArrowRight',16)}</button></form>`:
      `<div class="g-callout"><b>暂不能送往制作中心</b>
       ${p.issues.map(x=>`<p>${esc(x.message)} ${esc(x.suggestion??'')}</p>`).join('')}
       <div class="g-row">${button('revise','调整方案','primary')}${button('manage','核对素材')}${button('models','模型管理')}</div></div>`}
      ${p.exceptions?.length?`<div class="g-note">本次例外 · ${esc(p.exceptions.join('、'))}　原模板仍锁定</div>`:''}
    </section>
    <div class="g-columns"><div>${reviewPanel(p.review)}
    <section class="panel box">${tile('02','换品与证据')}
      ${rows(p.changes)}
      <div class="g-row">${p.evidence_ids.map(id=>pill(id,'ok')).join('')||pill('待补同款实物证据','warn')}</div>
      ${p.gaps.length?`<div class="g-callout">${rows(p.gaps)}</div>`:''}
      ${detail('模板版本与原文对照',p.template_versions.map(v=>{
        const t=studio.library.templates.find(t=>t.id===v.id)?.versions[v.version-1]
        return `<b>${esc(t?.name)} · V${v.version}</b><p class="g-preserve">${esc(t?.text)}</p>`
      }).join(''))}
    </section>
    <section class="panel box">${tile('03','单条模拟明细',pill(money(q.amount_minor)))}
    ${q.charges.map(x=>`<div class="between"><span>${esc(q.agents[x.agent].label)}${x.segment_no?' · 第 '+x.segment_no+' 段':''}</span>
      <small>${esc(x.model_id)}</small><b>${money(x.amount_minor)}</b></div>`).join('')||'<p>请先核对模型适用条件和价格。</p>'}
    <p>已登记的参考图不收生图费。确认方案后每款先做 1 条，合格样片计入目标。</p></section></div>
    <section class="panel box g-shots">${tile('04','导演分镜',pill(p.segments.at(-1).end_ms/1000+' 秒','ok'))}
      ${p.segments.map((s,k)=>shotCard(s,k,p,studio)).join('')}</section>
    </div>`
}

function history(studio) {
  return `<section class="panel box"><div class="g-title"><h2>方案记录 · ${studio.drafts.length}</h2>${button('fresh','新创作','primary')}</div>
    ${studio.drafts.toReversed().map(d=>`<button type="button" class="g-history" data-draft="${d.id}">
      <span class="thumb">${artOf(d.plan.product,studio)}</span>
      <span><b>${d.id} · ${esc(d.plan.product.name)}</b><small>${new Date(d.created_at).toLocaleString('zh-CN',{hour12:false})} · 目录 V${d.plan.quote.revision} · ${money(d.plan.quote.amount_minor)} / 条</small></span>
      ${pill(d.batch_id??(d.override_id?'已另存版本':d.resources!==studio.resources?'资料有更新':d.plan.ready?'待核价':'需处理'),d.plan.ready?'ok':'warn')}${i('ChevronRight',16)}</button>`).join('')||'<p>评审后的方案会保存在这里，可以随时回看并修改副本。</p>'}
    </section>`
}

export function workspace(api) {
  let current='create', setup={}, draftId=null, parentId, target=10, handlers=[]
  const open=(name,opts)=>{
    current=name
    if(name==='create'&&opts) {
      setup={...opts}
      target=opts.target??10
      parentId=null
    }
    api.show(name==='models'?'team':name==='library'?'assets':'studio')
  }
  function render(studio,route) {
    if(route==='team') current='models'
    if(route==='assets') current='library'
    if(route==='studio'&&['models','library'].includes(current)) current='create'
    handlers=[]
    const on=(name,fn)=>handlers.push([name,fn])
    const refresh=()=>api.refresh()
    const ctx={studio,esc,i,photo,roleMark,money,flash:api.flash,open,refresh,on,
      dispatch:async input=>{
        const r=await api.dispatch(current,input,studio.version)
        if(r){ctx.studio=api.studio();refresh()}
        return r
      }}
    const d=studio.drafts.find(t=>t.id===draftId)
    const display=id=>{draftId=id;open('result')}
    async function plan(request) {
      const r=await api.dispatch('draft',{action:'plan',request,draft_id:parentId},studio.version)
      if(r) display(r.draft_id)
    }
    on('click',async e=>{
      const b=e.target.closest('button')
      if(!b||api.busy())return
      if(b.dataset.kit){
        const models=['opening','display'].map(k=>document.getElementById('kit-'+k).value)
        const r=await api.dispatch('kit',{preset:b.dataset.kit,sku_id:'VEST-GRAY',confirm:true,models},studio.version)
        if(r){target=1;display(r.draft_id)}
        return
      }
      if(b.dataset.page) return open(b.dataset.page)
      if(b.dataset.draft) return display(b.dataset.draft)
      switch(b.dataset.creative){
        case 'fresh': return open('create',{})
        case 'revise':
          setup=setRequest(d.request)
          parentId=d.id
          return open('create')
        case 'manage':return open('library')
        case 'models':return open('models')
        case 'visit':return api.visit(d.batch_id)
        case 'follow':return display(d.override_id)
        case 'recheck':parentId=d.id;return plan(d.request)
        case 'allow':{
          const r=await api.dispatch('draft',{action:'allow',draft_id:d.id},studio.version)
          if(r) display(r.draft_id)
        }
      }
    })
    on('input',e=>{
      const el=e.target
      if(el.form?.id==='story-form') requestFrom(el.form,setup,studio)
      if(el.form?.id==='send-story'&&el.name==='target'&&el.validity.valid) {
        target=el.valueAsNumber
        document.getElementById('g-total').textContent=money(target*d.plan.quote.amount_minor)
      }
    })
    on('change',e=>{
      const el=e.target
      if(el.form?.id!=='story-form') return
      requestFrom(el.form,setup,studio)
      if(['sku_id','mode','manual','a_model','b_model'].includes(el.name)) {
        if(el.name==='mode') {setup.script='';setup.person_in_display=false}
        if(el.name==='sku_id') {setup.manual=false;for(const k of ['a','b'])setup[k]={...setup[k],ids:[]}}
        refresh()
      }
    })
    on('submit',async e=>{
      e.preventDefault()
      if(api.busy())return
      if(e.target.id==='original-form'){
        const {kind,sku_id,label,image}=Object.fromEntries(new FormData(e.target))
        const r=await api.dispatch('original',{kind,sku_id:kind==='product'?sku_id:null,label},studio.version,image)
        if(r){pendingOriginals();open('library')}
        return
      }
      if(e.target.id==='story-form') return plan(requestFrom(e.target,setup,studio))
      if(e.target.id==='send-story'){
        const r=await api.dispatch('submit',{draft_id:d.id,target:+e.target.elements.target.value},studio.version)
        if(r) api.visit(r.batch_id)
      }
    })
    const title={create:'创作台',library:'素材库',models:'AI 团队',drafts:'方案记录',result:'分镜方案'}[current]
    const content=current==='library'?libraryView(ctx):current==='models'?modelsView(ctx):
      current==='drafts'?history(studio):current==='result'&&d?draftView(studio,d,target):editor(studio,setup)
    return `<div id="g2-root" class="g2">
      <div class="g-heading"><h1>${title}</h1><div class="g-tabs">${tabs.map(([id,label])=>option(id,label,current==='result'?'drafts':current)).join('')}</div></div>
      ${current==='create'?testPanel(studio):''}${content}</div>`
  }
  function bind(){
    const root=document.getElementById('g2-root')
    if(root) for(const [event,handler] of handlers) root.addEventListener(event,handler)
  }
  return {open,render,bind}
}
