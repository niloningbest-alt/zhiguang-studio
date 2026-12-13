import { assetLabels, factLabels, lockLabels, inspectTemplate } from './index.mjs'

// Local navigation only. All persistent edits use the same Studio command path.
const view={tab:'products',sku:'VEST-GRAY',template:'OPEN-1',editor:'',filter:'current',fact:'',kind:'product'}
const tabs={products:'商品款式',templates:'提示词模板',assets:'参考图'}
const createLabels={products:'新建款式',templates:'导入模板',assets:'添加参考图'}
const selected=(a,b)=>a===b?' selected':''
const checked=ok=>ok?' checked':''
const field=(label,control,hidden=false)=>`<label class="g-field" ${hidden?'hidden':''}>${label}${control}</label>`
const button=(id,text,cls='outline',value='')=>`<button type="button" class="${cls}" data-lib="${id}" data-lib-value="${value}">${text}</button>`
const submit=text=>`<button type="submit" class="primary">${text}</button>`
const pill=(text,mode='')=>`<span class="g-pill ${mode}">${text}</span>`
const options=(labels,val)=>Object.entries(labels).map(([id,title])=>`<option value="${id}"${selected(id,val)}>${title}</option>`).join('')
function input(ctx,name,value='',length=60,extra='') {
  return `<input name="${name}" value="${ctx.esc(value)}" maxlength="${length}" ${extra}>`
}
function photo(ctx,asset,kind='product') {
  if(asset?.original) return `<img alt="${ctx.esc(asset.label)}" src="/api/media/${asset.original.asset_id}">`
  if(asset?.data_url) return `<img alt="${ctx.esc(asset.label)}" src="${ctx.esc(asset.data_url)}">`
  if(asset?.image!=null) return ctx.photo(asset.image+3)
  return `<span class="lib-placeholder">${ctx.i({product:'Package',detail:'ScanEye',person:'UserRound',scene:'GalleryHorizontalEnd'}[kind],28)}</span>`
}
const exterior=(lib,sku)=>lib.assets.findLast(a=>a.sku_id===sku && a.kind==='product' && a.approved && !a.generated)
const forSku=(lib,sku)=>lib.assets.filter(a=>a.sku_id===sku)
const evidence=(lib,p,aspect)=>forSku(lib,p.sku_id).filter(a=>a.approved && !a.generated && a.aspect===aspect)
const chooseSku=(ctx,lib)=>`<select name="sku_id" aria-label="参考图所属款式">${lib.products.map(p=>`<option value="${p.sku_id}"${selected(p.sku_id,view.sku)}>${ctx.esc(p.name)} · ${ctx.esc(p.variant)}</option>`).join('')}</select>`
const titleOf=k=>k==='opening'?'开头':'展示'
const useButton=(ctx,title)=>button('use',title+' '+ctx.i('ArrowUpRight',16),'primary')
const currentTemplate=(lib)=>lib.templates.find(t=>t.id===view.template)??lib.templates[0]
const currentProduct=(lib)=>lib.products.find(p=>p.sku_id===view.sku)??lib.products[0]
const templateVersion=t=>t.versions.at(-1)
const kindOptions={opening:'剧情开头',display:'商品展示'}

function productForm(ctx,p) {
  const fresh=view.editor==='new'
  const data=fresh?{}:p
  const identity=fresh?'required':'required readonly'
  return `<form data-lib-form="saveProduct" class="panel box">
    <div class="between"><h2>${fresh?'新建商品款式':'编辑资料'}</h2>${button('cancel','取消','flat')}</div>
    <p>同一商品的不同颜色、面料或结构请分别建档。一个款号只绑定一种款式。</p>
    <div class="lib-fields">
    ${field('款号',input(ctx,'sku_id',data.sku_id,48,identity+' pattern="[A-Za-z0-9][A-Za-z0-9_\\-]*" placeholder="如 VEST-01"'))}
    ${field('商品名称',input(ctx,'name',data.name,48,identity+' placeholder="如 无袖背心"'))}
    ${field('颜色与具体款式',input(ctx,'variant',data.variant,48,identity+' placeholder="如 灰色薄款"'))}
    ${field('资料来源',input(ctx,'source',data.source,100,'required placeholder="如 商家详情页"'))}
    ${field('品牌（选填）',input(ctx,'brand',data.brand,48))}
    ${field('商品编号（选填）',input(ctx,'product_id',data.product_id,80))}
    </div>
    ${field('商品链接（选填，仅作记录）',input(ctx,'link',data.link,500,'type="url" placeholder="https://"'))}
    <div class="actions">${submit('保存商品资料')}</div></form>`
}

function factForm(ctx,lib,p,record) {
  const key=record?.aspect||'exterior'
  return `<form data-lib-form="saveFact" class="lib-editor">
    <div class="lib-fields">
      ${field('卖点类型',`<select name="aspect">${options(factLabels,key)}</select>`)}
      ${field('对应证据',`<select name="evidence_id">${evidenceOptions(ctx,lib,p,key,record?.evidence_id)}</select>`)}
    </div>
    ${field('可核实的商品细节',input(ctx,'text',record?.text,100,'required placeholder="每条卖点对应一项实物证据"'))}
    <div class="actions">${submit('保存卖点')}${button('cancel','取消','flat')}</div>
  </form>`
}
function evidenceOptions(ctx,lib,p,key,id) {
  return '<option value="">暂无证据，暂不写入</option>'+evidence(lib,p,key).map(a=>`<option value="${a.asset_id}"${selected(a.asset_id,id)}>${ctx.esc(a.label)} · ${a.asset_id}</option>`).join('')
}
function factList(ctx,lib,p) {
  const facts=lib.facts.filter(f=>f.sku_id===p.sku_id)
  return `<section class="panel box"><div class="between"><h2>卖点与证据</h2>
    ${button('fact',ctx.i('Plus',16)+'添加卖点','outline')}</div>
    ${view.editor==='fact'?factForm(ctx,lib,p,facts.find(f=>f.fact_id===view.fact)):''}
    ${facts.map(f=>{
      const a=evidence(lib,p,f.aspect).find(x=>x.asset_id===f.evidence_id)
      return `<div class="lib-row"><div>${pill(factLabels[f.aspect],a?'ok':'warn')} <b>${ctx.esc(f.text)}</b>
        <p>${a?ctx.esc(a.label)+' · '+a.asset_id:'待核实，暂不写入分镜'}</p></div>${button('fact','编辑','flat',f.fact_id)}</div>`
    }).join('')||'<p>暂无额外卖点。外观图仅用于核对颜色与轮廓，内里、贴片等细节需要单独举证。</p>'}
    </section>`
}
function products(ctx,lib,p) {
  const {esc,i}=ctx
  const cover=exterior(lib,p.sku_id)
  const assets=forSku(lib,p.sku_id)
  const rail=lib.products.map(x=>`<button type="button" data-lib="product" data-lib-value="${x.sku_id}" class="lib-choice" aria-pressed="${x===p}">
    <span class="lib-square">${photo(ctx,exterior(lib,x.sku_id))}</span>
    <span><strong>${esc(x.name)}</strong><small>${esc(x.variant)} · ${forSku(lib,x.sku_id).length} 份素材</small></span>
    ${i('ChevronRight',16)}</button>`).join('')
  const main=['edit','new'].includes(view.editor)?productForm(ctx,p):`
    <section class="panel box lib-product">
      <div class="lib-cover">${photo(ctx,cover)}</div>
      <div class="lib-meta">
        <div class="g-row">${pill(cover?'已核对外观':'缺少外观图',cover?'ok':'warn')}<small>${p.sku_id}</small></div>
        <h2>${esc(p.name)}</h2>
        <p>${[p.brand,p.variant,p.source,p.product_id].filter(Boolean).map(esc).join('　·　')}</p>
        ${p.link?`<details><summary>商品链接</summary>${esc(p.link)}</details>`:''}
        <div class="actions">${useButton(ctx,'用此款创作')}${button('edit','编辑资料')}</div>
      </div>
    </section>
    <section class="panel box"><div class="between"><h2>同款参考图 <small>${assets.length}</small></h2>
      ${button('addPhoto',i('Plus',16)+'添加参考图')}</div>
      ${assets.map(a=>`<button type="button" class="lib-bound" data-lib="album">
        <span class="lib-square">${photo(ctx,a,a.kind)}</span>
        <span><b>${esc(a.label)}</b><small>${esc(a.source)} · ${a.asset_id}</small></span>
        ${pill(a.approved?'已通过':a.status==='returned'?'已退回':'待审核',a.approved?'ok':'warn')}${i('ChevronRight',16)}
      </button>`).join('')||'<p>请先添加一张能看清本款外观的实物图。</p>'}
    </section>${factList(ctx,lib,p)}`
  return `<div class="lib-layout"><aside class="panel lib-rail">${rail}</aside><div>${main}</div></div>`
}

function templateHistory(ctx,t) {
  const {esc}=ctx
  const current=templateVersion(t)
  return `<section class="panel box"><h2>版本记录与原稿</h2>
    <p>修改和恢复都会新增版本。V1 始终保留原始文本。</p>
    ${t.versions.map(v=>`<details class="lib-version" ${v.version===1?'open':''}>
      <summary>V${v.version}　${esc(v.name)}　${v.version===1?'原稿':''} ${v===current?'当前':''}</summary>
      <div class="lib-fields"><div><p>V${v.version} · ${v.locks.map(x=>lockLabels[x]).join(' / ')||'未锁定'}</p><pre>${esc(v.text)}</pre></div>
      ${v!==current?`<div><p>当前 V${current.version} · ${current.locks.map(x=>lockLabels[x]).join(' / ')||'未锁定'}</p><pre>${esc(current.text)}</pre></div>`:''}</div>
      ${v!==current?button('restore',ctx.i('RotateCcw',16)+'恢复 V'+v.version+' 为新版本','outline',v.version):''}
    </details>`).join('')}
  </section>`
}
function lockOptions(kind,locks) {
  return Object.entries(lockLabels).filter(([key])=>!['opening','display'].includes(key)||key===kind)
    .map(([key,label])=>`<label><input type="checkbox" name="locks" value="${key}"${checked(locks.includes(key))}>${label}</label>`).join('')
}
function extraction(ctx,text) {
  const data=inspectTemplate(text)
  const labels={person:'角色',scene:'场景',outfit:'穿搭',action:'动作',line:'台词',shot:'镜头',refs:'参考图',duration_ms:'时长'}
  const present=Object.keys(labels).filter(key=>data[key])
  return present.length?present.map(k=>pill(labels[k]+' · '+ctx.esc(k==='duration_ms'?data[k]/1000+' 秒':data[k].slice(0,24)))).join(''):
    '<small>支持普通文本。用“场景”“动作”“台词”等分行标注，可自动识别。</small>'
}
function templates(ctx,lib,p) {
  const {esc,i}=ctx
  const t=currentTemplate(lib), isNew=view.editor==='new'
  const v=isNew?null:templateVersion(t), kind=isNew?'opening':t.kind
  const rail=lib.templates.toSorted((a,b)=>Number(b.favorite)-Number(a.favorite)).map(x=>{
    const doc=templateVersion(x)
    return `<button type="button" class="lib-choice" data-lib="template" data-lib-value="${x.id}" aria-pressed="${!isNew&&x===t}"
      data-search="${esc([doc.name,doc.tags,doc.folder,titleOf(x.kind)].join(' ').toLowerCase())}">
      <span class="lib-tile ${x.kind}">${i(x.kind==='opening'?'MessagesSquare':'Clapperboard',22)}</span>
      <span><strong>${x.favorite?'★ ':''}${esc(x.name)}</strong><small>${titleOf(x.kind)} · V${doc.version} · ${doc.locks.length?'锁定 '+doc.locks.length+' 项':'未锁定'}</small></span>
      ${i('ChevronRight',16)}</button>`
  }).join('')
  return `<div class="lib-layout"><aside class="panel lib-rail">
    <input id="lib-search" type="search" aria-label="筛选模板" placeholder="搜名称、文件夹或标签">
    ${rail}<small id="lib-no-result" hidden>暂无匹配结果</small></aside>
    <div><form data-lib-form="saveTemplate" class="panel box">
      <div class="between"><h2>${isNew?'导入或创建模板':'模板副本 · V'+v.version}</h2>
        <div class="actions">${isNew?button('cancel','取消','flat'):
          button('favorite',i('Star',16)+(t.favorite?'已收藏':'收藏'),'flat')+useButton(ctx,'应用已存版本')}</div></div>
      <div class="lib-fields">
        ${field('模板名称',input(ctx,'name',v?.name,60,'required placeholder="给模板起个名字"'))}
        ${field('使用位置',`<select name="kind" ${isNew?'':'disabled'}>${options(kindOptions,kind)}</select>`)}
        ${field('文件夹',input(ctx,'folder',v?.folder,40,'placeholder="如 保暖衣"'))}
        ${field('标签',input(ctx,'tags',v?.tags,100,'placeholder="如 试穿、问答"'))}
      </div>
      ${field('从本机读取 TXT（选填）','<input type="file" name="txt" accept=".txt,text/plain">')}
      ${field('提示词内容',`<textarea rows="6" name="text" maxlength="32000" required placeholder="粘贴原稿或在这里直接创作">${esc(v?.text??'')}</textarea>`)}
      <div class="g-row" id="lib-detected">${extraction(ctx,v?.text??'')}</div>
      <div><b>锁定内容</b><p>改写与锁定冲突时，先暂停对应分段。单次许可不会改变长期设置。</p></div>
      <div class="lib-locks">${lockOptions(kind,v?.locks??[])}</div>
      <div class="actions">${submit(isNew?'保存原稿':'保存为新版本')}<small>当前商品 · ${esc(p.name)}</small></div>
    </form>${isNew?'':templateHistory(ctx,t)}</div>
  </div>`
}

function assetForm(ctx,lib) {
  const details=Object.fromEntries(Object.entries(factLabels).filter(([k])=>k!=='exterior'))
  return `<form class="panel box" data-lib-form="addAsset">
    <div class="between"><h2>登记参考图</h2>${button('cancel','取消','flat')}</div>
    <div class="lib-fields">
      ${field('类型',`<select name="kind">${options(assetLabels,view.kind)}</select>`)}
      ${field('所属款式',chooseSku(ctx,lib),['person','scene'].includes(view.kind))}
      ${field('细节类型',`<select name="aspect">${options(details,'lining')}</select>`,view.kind!=='detail')}
      ${field('素材名称',input(ctx,'label','',60,'required placeholder="如 灰色薄款正面"'))}
      ${field('来源',input(ctx,'source','',100,'required placeholder="如 同款实拍、人物授权编号"'))}
    </div>
    ${field('本机图片（可选，留空仅登记素材索引）','<input type="file" accept="image/jpeg,image/png,image/webp" name="image">')}
    <div class="lib-preview" hidden></div>
    <label class="lib-check"><input type="checkbox" name="generated">这是生成图，仅用于表现，不能作为商品证据。</label>
    <div class="actions">${submit('登记并送审')}<small>仅保存本机缩略图。请勿导入密钥或敏感资料。</small></div>
  </form>`
}
function updateAssetForm(f) {
  const kind=f.elements.kind.value
  f.elements.sku_id.closest('label').hidden=['person','scene'].includes(kind)
  f.elements.aspect.closest('label').hidden=kind!=='detail'
}
function assets(ctx,lib,p) {
  const {esc}=ctx
  const list=lib.assets.filter(a=>view.filter==='current'?a.sku_id===p.sku_id||!a.sku_id:
    view.filter==='waiting'?a.status==='pending':view.filter==='people'?a.kind==='person':true).toReversed()
  const filters={current:'当前款与通用',all:'全部',waiting:'待审核',people:'人物'}
  return `${view.editor==='new'?assetForm(ctx,lib):''}
    <div class="lib-filters">
      <div class="lib-tabs">${Object.entries(filters).map(([k,v])=>button('filter',v,k===view.filter?'lib-selected':'',k)).join('')}</div>
      ${chooseSku(ctx,lib)}
    </div>
    <div class="lib-album">${list.map(a=>{
      const owner=a.sku_id?lib.products.find(x=>x.sku_id===a.sku_id):null
      return `<article class="panel lib-asset">
        <div class="lib-image">${photo(ctx,a,a.kind)}${pill(a.approved?'已通过':a.status==='returned'?'已退回':'待审核',a.approved?'ok':'warn')}</div>
        <div class="lib-asset-info"><small>${assetLabels[a.kind]} ${a.kind==='detail'?'· '+factLabels[a.aspect]:''}　${a.asset_id}</small>
        <h3>${esc(a.label)}</h3><p>${esc(owner?owner.name+' · '+owner.sku_id:'本账号通用')}</p>
        <p>${esc(a.source)}${a.generated?' · 生成图':''}${a.original?' · 本机原图':!a.data_url&&a.image==null?' · 仅索引':''}</p>
        <div class="actions">${!a.approved?button('approve','审核通过','primary',a.asset_id):''}
        ${a.status!=='returned'?button('return','退回','outline',a.asset_id):''}
        ${owner&&a.approved&&!a.generated?button('product','查看款式','flat',owner.sku_id):''}</div></div>
      </article>`
    }).join('')}</div>
    ${list.length?'':`<section class="panel box"><h2>${view.filter==='people'?'人物库为空':'当前筛选下没有参考图'}</h2>
      <p>登记后先核对参考图，审核通过后才可用于分镜。</p>
      <div class="actions">${button(view.filter==='people'?'person':'addPhoto','登记参考图','primary')}</div></section>`}`
}

// Store only a local, re-encoded preview. The source file and its metadata stay on the device.
async function thumbnail(file) {
  if(!file.size) return ''
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024)
    throw Error('请选择不超过 12 MB 的 JPG、PNG 或 WebP 图片')
  const bitmap=await createImageBitmap(file).catch(()=>null)
  if(!bitmap) throw Error('无法读取图片，请检查本地文件')
  try {
    const canvas=document.createElement('canvas')
    for(const edge of [840,600,400]) {
      const scale=Math.min(1,edge/Math.max(bitmap.width,bitmap.height))
      canvas.width=Math.max(1,Math.round(bitmap.width*scale))
      canvas.height=Math.max(1,Math.round(bitmap.height*scale))
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height)
      const url=canvas.toDataURL('image/jpeg',0.83)
      if(url.length<=180000) return url
    }
    throw Error('缩略图过大，请换用较小的图片')
  } finally { bitmap.close() }
}
function search(text) {
  const choices=document.querySelectorAll('.lib-catalog [data-search]')
  let count=0
  for(const el of choices) {
    el.hidden=!el.dataset.search.includes(text.toLowerCase().trim())
    if(!el.hidden) count++
  }
  const message=document.getElementById('lib-no-result')
  if(message) message.hidden=!!count
}

export function pendingOriginals(){
  Object.assign(view,{tab:'assets',filter:'waiting',editor:'',fact:''})
}
export function libraryView(ctx) {
  const lib=ctx.studio.library
  const p=currentProduct(lib), t=currentTemplate(lib)
  const content={products,templates,assets}
  const amounts={products:lib.products.length,templates:lib.templates.length,assets:lib.assets.length}
  let imported
  function refresh(change={}) {
    Object.assign(view,{editor:'',fact:''},change)
    ctx.refresh()
  }
  ctx.on('click',async e=>{
    const b=e.target.closest('[data-lib]')
    if(!b) return
    const {lib:action,libValue:value}=b.dataset
    switch(action) {
      case 'tab': return refresh({tab:value,filter:'current'})
      case 'new': return refresh({editor:'new',kind:view.filter==='people'?'person':'product'})
      case 'cancel': return refresh()
      case 'edit': return refresh({editor:'edit'})
      case 'fact': return refresh({editor:'fact',fact:value})
      case 'product': return refresh({tab:'products',sku:value})
      case 'album': return refresh({tab:'assets',filter:'current'})
      case 'addPhoto':
      case 'person': return refresh({tab:'assets',editor:'new',kind:action==='person'?'person':'product'})
      case 'template': return refresh({template:value})
      case 'favorite': return ctx.dispatch({action:'favorite',template_id:t.id})
      case 'restore': return ctx.dispatch({action:'restoreTemplate',template_id:t.id,version:+value})
      case 'approve':
      case 'return': return ctx.dispatch({action:'reviewAsset',asset_id:value,approved:action==='approve'})
      case 'filter': return refresh({filter:value})
      case 'use': return ctx.open('create',{sku_id:p.sku_id,...(view.tab==='templates'?
        {[t.kind+'_id']:t.id,mode:t.kind==='opening'?'template':'silent'}:{})})
    }
  })
  ctx.on('input',e=>{
    if(e.target.id==='lib-search') search(e.target.value)
    if(e.target.name==='text' && e.target.form?.dataset.libForm==='saveTemplate')
      document.getElementById('lib-detected').innerHTML=extraction(ctx,e.target.value)
  })
  ctx.on('change',async e=>{
    const el=e.target, f=el.form
    if(!f && el.name==='sku_id') return refresh({sku:el.value,filter:'current'})
    if(!f) return
    if(el.name==='aspect' && f.dataset.libForm==='saveFact')
      f.elements.evidence_id.innerHTML=evidenceOptions(ctx,lib,p,el.value)
    if(el.name==='kind' && f.dataset.libForm==='addAsset') updateAssetForm(f)
    if(el.name==='kind' && f.dataset.libForm==='saveTemplate')
      f.querySelector('.lib-locks').innerHTML=lockOptions(el.value,new FormData(f).getAll('locks'))
    const file=el.files?.[0]
    if(!file) return
    const save=f.querySelector('button[type="submit"]')
    save.disabled=true
    try {
      if(el.name==='txt') {
        if(file.size>128000) throw Error('请选择 32,000 字以内的 TXT 文档')
        const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer())
        if(!text.trim()||text.length>32000) throw Error('文本为空或超过 32,000 字')
        if(!f.isConnected||el.files[0]!==file) return
        f.elements.text.value=text
        imported={text,normalized:f.elements.text.value}
        if(!f.elements.name.value.trim()) f.elements.name.value=file.name.replace(/\.txt$/i,'').slice(0,60)
        f.querySelector('#lib-detected').innerHTML=extraction(ctx,text)
      } else if(el.name==='image') {
        const src=await thumbnail(file)
        if(!f.isConnected||el.files[0]!==file) return
        const target=f.querySelector('.lib-preview')
        target.hidden=false
        target.innerHTML='<img alt="参考图预览" src="'+src+'">'
        if(!f.elements.label.value.trim()) f.elements.label.value=file.name.replace(/\.[^.]*$/,'').slice(0,60)
      }
    } catch(err) {
      el.value=''
      ctx.flash(err instanceof TypeError?'请使用 UTF-8 编码的 TXT 文档':err.message)
    } finally { save.disabled=false }
  })
  ctx.on('submit',async e=>{
    const f=e.target
    const action=f.dataset.libForm
    if(!action) return
    e.preventDefault()
    if(f.querySelector('button[type="submit"]').disabled) return
    const fd=new FormData(f)
    const data=Object.fromEntries(fd)
    delete data.txt
    delete data.image
    if(action==='saveTemplate') {
      if(view.editor!=='new') data.template_id=t.id
      data.locks=fd.getAll('locks')
      if(imported && data.text===imported.normalized) data.text=imported.text
      else if(data.template_id && data.text===templateVersion(t).text.replace(/\r\n?/g,'\n')) data.text=templateVersion(t).text
    }
    if(action==='addAsset') {
      data.generated=fd.has('generated')
      if(['person','scene'].includes(data.kind)) delete data.sku_id
      if(data.kind!=='detail') delete data.aspect
      if(f.elements.image.files.length) data.data_url=f.querySelector('.lib-preview img')?.src
    }
    if(action==='saveProduct') data.create=view.editor==='new'
    if(action==='saveFact') {
      data.sku_id=p.sku_id
      if(view.fact) data.fact_id=view.fact
    }
    const result=await ctx.dispatch({action,...data})
    if(!result) return
    const sku=result.sku_id||data.sku_id||p.sku_id
    refresh({sku,template:result.template_id||t.id,filter:'current'})
  })
  return `<div class="lib-catalog">
    <div class="lib-heading"><div class="lib-tabs">${Object.entries(tabs).map(([key,name])=>button('tab',name+' <small>'+amounts[key]+'</small>',key===view.tab?'lib-selected':'',key)).join('')}</div>
    ${button('new',ctx.i('Plus',16)+createLabels[view.tab],'outline')}</div>
    ${content[view.tab](ctx,lib,p)}
  </div>`
}
