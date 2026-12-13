import { roles } from '../../contracts/c1.mjs'
import { inspectModel } from './index.mjs'

let focusRole='video'
let selectedSource
const edits=new Map()
const categories={text:'文本创作',vision:'视觉分析',video:'分段制作',image:'图像生成'}
const sources=[['base','标准目录'],['removed','模拟标准版下架'],['price','模拟标准版涨价']]
const accents=['mint','violet','mint','amber','blue','violet','mint','blue']
const opt=(id,text,current)=>`<option value="${id}" ${id===current?'selected':''}>${text}</option>`

function describe(model) {
  const c=model.capabilities
  if(model.kind==='text') return '创意温度 '+c.min_temperature+'–'+c.max_temperature
  if(model.kind==='vision') return (c.inputs.includes('video')?'图片和视频':'仅图片')+' · 精细分析另加 '+c.fine_minor+' 分'
  const frame=c.ratios.join(' / ')+' · '+c.resolutions.join(' / ')+(c.hd_minor?'（高清另加 '+c.hd_minor+' 分）':'')
  return model.kind==='video'?
    c.min_ms/1000+'–'+c.max_ms/1000+' 秒 · 最多 '+c.max_refs+' 张参考图 · '+
    (c.audio.includes('dialogue')?'对白或静音':'仅静音')+' · '+frame:frame
}

function settings(agent,params) {
  if(agent.kind==='text') return `<label class="g-field">创意温度
    <input type="number" required step="0.1" min="0" max="1.5" name="temperature" value="${params.temperature}"></label>`
  if(agent.kind==='vision') return `<label class="g-field">分析精度
    <select name="detail">${opt('standard','标准',params.detail)}${opt('fine','精细',params.detail)}</select></label>`
  return `<label class="g-field">画幅<select name="ratio">
    ${opt('9:16','9:16　竖屏',params.ratio)}${opt('16:9','16:9　横屏',params.ratio)}</select></label>
    <label class="g-field">分辨率<select name="resolution">
    ${opt('720p','720p',params.resolution)}${opt('1080p','1080p',params.resolution)}</select></label>`
}

export function modelsView(ctx) {
  const {esc,i,money,roleMark,studio:{models}}=ctx
  const find=id=>models.items.find(m=>m.model_id===id)
  const all=Object.values(models.agents)
  const agent=models.agents[focusRole]
  const icon=roles.indexOf(agent.role)
  const items=models.items.filter(m=>m.kind===agent.kind)
  const draft=edits.get(agent.id)??agent
  const old=inspectModel(models,agent,agent.model_id,agent.params)
  const source=selectedSource??models.scenario
  const price=minor=>minor==null?'待核价':money(minor)
  function preview(config) {
    const item=find(config.model_id)
    const {issues,amount_minor}=inspectModel(models,agent,config.model_id,config.params)
    const delta=old.amount_minor!==null&&amount_minor!==null?amount_minor-old.amount_minor:0
    return `<div class="md-quote">
      <div><b>${item?esc(item.provider):'型号不可用'}</b>
      <p>${item?esc(describe(item)):'此默认型号已下架，历史任务仍可查看原配置。'}</p></div>
      <div class="md-rate"><strong>${price(amount_minor)}</strong>${amount_minor!==null?' / '+item.unit:''}
        ${delta?`<p class="${delta>0?'md-alert':'md-saved'}">较当前${delta>0?'增加':'减少'} ${money(Math.abs(delta))}</p>`:''}</div>
    </div>
    ${issues.length?`<div class="md-alert" role="alert">${issues.map(e=>esc(e.message)).join('<br>')}</div>`:''}
    <div class="md-commit">
      <p>${agent.active?'保存只影响后续方案，历史任务保留原配置。':'本轮只保存偏好，此角色不计入当前制作报价。'}</p>
      <button class="primary" type="submit" ${issues.length?'disabled':''}>${i('Check',16)}保存配置</button>
    </div>`
  }
  function readDraft(form) {
    const data=new FormData(form)
    const params=Object.fromEntries(Object.keys(agent.params).map(k=>[k,k==='temperature'?form.elements[k].valueAsNumber:data.get(k)]))
    return {action:'configure',role:agent.id,model_id:data.get('model_id'),params}
  }
  function selectRole(id) {
    focusRole=id
    ctx.refresh()
  }
  // Renders replace the old DOM. Keep the selected role visible in the
  // independently scrolling roster without moving the surrounding page.
  queueMicrotask(()=>{
    const row=document.querySelector('.zg-models .md-list [aria-pressed="true"]')
    if(row?.offsetHeight) {
      const list=row.parentElement
      list.scrollTop=row.getBoundingClientRect().top-list.getBoundingClientRect().top-
        (list.clientHeight-row.offsetHeight)/2
    }
  })
  ctx.on('change',e=>{
    if(e.target.id==='model-agent') selectRole(e.target.value)
    if(e.target.id==='model-scenario') selectedSource=e.target.value
  })
  ctx.on('input',e=>{
    const form=e.target.form
    if(form?.id!=='model-config') return
    const edit=readDraft(form)
    if(Number.isNaN(edit.params.temperature)) return
    edits.set(agent.id,edit)
    form.querySelector('.md-preview').innerHTML=preview(edit)
  })
  ctx.on('click',async e=>{
    const btn=e.target.closest('button')
    if(!btn) return
    if(btn.dataset.modelRole) return selectRole(btn.dataset.modelRole)
    if(btn.hasAttribute('data-model-plan')) return ctx.open('create')
    if(btn.hasAttribute('data-model-reset')) {
      edits.delete(agent.id)
      return ctx.refresh()
    }
    if(btn.hasAttribute('data-model-refresh')) {
      const scenario=btn.closest('.md-toolbar').querySelector('select').value
      selectedSource=scenario
      await ctx.dispatch({action:'refresh',scenario})
    }
  })
  ctx.on('submit',async e=>{
    if(e.target.id!=='model-config') return
    e.preventDefault()
    const edit=readDraft(e.target)
    const result=await ctx.dispatch(edit)
    if(result) {
      edits.delete(edit.role)
      ctx.refresh()
    }
  })

  return `<div class="zg-models">
    <section class="panel md-toolbar">
      <div><h2>模型目录 <span class="g-pill ok">第 ${models.revision} 版</span></h2>
      <p>${esc(models.scenario_label)} · ${models.items.length} 个测试型号 · 模拟报价，实扣 ¥ 0</p></div>
      <div class="md-update">
        <select id="model-scenario" aria-label="天悦模拟目录场景">${sources.map(([key,name])=>opt(key,name,source)).join('')}</select>
        <button type="button" class="outline" data-model-refresh>${i('RefreshCw',15)}刷新目录</button>
      </div>
      ${models.changes.length?`<p class="md-alert" role="status">${models.changes.map(esc).join(' ')}</p>`:''}
    </section>
    <div class="md-layout">
      <section class="panel md-roster">
        <label for="model-agent">选择角色 <small>${all.length} 位</small></label>
        <select id="model-agent" aria-label="配置角色">${all.map(a=>opt(a.id,esc(a.label),agent.id)).join('')}</select>
        <div class="md-list">${all.map(a=>`<button type="button" data-model-role="${a.id}" aria-pressed="${a.id===agent.id}">
          <span class="md-symbol">${roleMark(roles.indexOf(a.role),'config-'+a.id)}</span>
          <span><b>${esc(a.label)}</b>
          <small class="${find(a.model_id)?'':'md-alert'}">${esc(find(a.model_id)?.name??'已下架')}</small></span>
          ${i('ChevronRight',15)}</button>`).join('')}</div>
      </section>
      <div class="md-right">
        <section class="panel md-profile">
          <div class="md-hero" style="--md-tone:var(--${accents[icon]})">
            <div><small>${categories[agent.kind]}${agent.input?' · '+(agent.input==='image'?'审核图片':'分析视频'):''}</small>
              <h2>${esc(agent.label)}</h2>
              <p>当前偏好 · ${esc(find(agent.model_id)?.name??agent.model_id+' 已下架')}</p></div>
            <span class="md-graphic" aria-hidden="true">${roleMark(icon,'model-banner')}</span>
          </div>
          <form id="model-config">
            <div class="between"><h3>默认模型与参数</h3>
              <button type="button" class="flat" data-model-reset>恢复已保存值</button></div>
            <div class="md-fields">
              <label class="g-field">型号<select id="model-id" name="model_id">
                ${!find(draft.model_id)?opt(esc(draft.model_id),'已下架 · 请手动选择',esc(draft.model_id)):''}
                ${items.map(m=>opt(m.model_id,esc(m.name),draft.model_id)).join('')}</select>
              </label>
              ${settings(agent,draft.params)}
            </div>
            <div class="md-preview" aria-live="polite">${preview(draft)}</div>
          </form>
        </section>
        <section class="panel md-catalog">
          <div class="between"><h3>${categories[agent.kind]} · 可选型号</h3><button type="button" class="flat" data-model-plan>去分镜选型 ${i('ArrowRight',15)}</button></div>
          ${items.map(m=>`<div class="md-line">
            <div><b>${esc(m.name)}</b>${m.model_id===agent.model_id?' <small class="md-saved">当前偏好</small>':''}
              <p>${esc(describe(m))}</p></div>
            <strong class="${m.amount_minor==null?'md-alert':''}">${price(m.amount_minor)}${m.amount_minor==null?'':' / '+m.unit}</strong>
          </div>`).join('')}
          <p>基础单价来自本地模拟目录。分段选择可覆盖视频默认值。型号下架、能力不符或报价缺失时会暂停，不自动换用其他型号。</p>
        </section>
      </div>
    </div>
  </div>`
}
