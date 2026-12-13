import { ACCOUNT, catalog, requireC1 } from '../contracts/c1.mjs'

// Only synthetic examples. A template's first version is never replaced.
export const lockLabels = {
  opening:'开头', display:'展示', ending:'结尾', person:'角色', action:'动作',
  duration:'时长', scene:'场景', shots:'分镜', structure:'提示词结构'
}
export const assetLabels = {product:'商品外观', detail:'实物细节', person:'人物', scene:'场景'}
export const factLabels = {exterior:'外观', lining:'内里', patch:'贴片', package:'包装', fabric:'材质', collar:'领口', other:'其他'}
const detailTerms = {
  lining:/内里|里层|内层|绒面|加绒|加层|三层/, patch:/贴片|热贴|护腹/, package:/礼盒|包装|盒装/,
  fabric:/材质|纯棉|羊毛|成分|面料/, collar:/领口|领边/
}
const own = (obj,key) => typeof key==='string' && Object.hasOwn(obj,key)
function ensure(ok,message='请核对商品、素材和模板资料',code='CATALOG_INVALID') {
  requireC1(ok,code,message)
}
function field(value,max,required=false) {
  if(value===undefined && !required) return ''
  ensure(typeof value==='string' && value.length<=max && (!required || value.trim()),'请填写有效内容，最多 '+max+' 字')
  return value.trim()
}
function findItem(rows,key,id,label) {
  const row=rows.find(r=>r[key]===id && r.account_id===ACCOUNT)
  ensure(row,label+'不存在或不属于本账号','SCOPE_MISMATCH')
  return row
}
const productOf=(lib,id)=>findItem(lib.products,'sku_id',id,'商品款式')
const assetOf=(lib,id)=>findItem(lib.assets,'asset_id',id,'素材')
const templateOf=(lib,id)=>findItem(lib.templates,'id',id,'模板')

function saveProduct(lib,input) {
  const sku_id=field(input.sku_id,48,true)
  ensure(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(sku_id),'款号仅可用字母、数字、短横或下划线')
  const prev=lib.products.find(p=>p.sku_id===sku_id)
  const name=field(input.name,48,true),variant=field(input.variant,48,true)
  if(prev) {
    ensure(prev.account_id===ACCOUNT && !input.create,'款号已存在，请打开对应款式编辑')
    ensure(prev.variant===variant && prev.name===name,'变更商品或款式请另建款号，避免旧证据误用')
  }
  const link=field(input.link,500)
  ensure(!link || /^https?:\/\/[^\s]+$/i.test(link),'请填写以 https:// 或 http:// 开头的商品链接')
  const product={sku_id,account_id:ACCOUNT,name,variant,image:prev?.image??null,version:(prev?.version??0)+1,
    brand:field(input.brand,48),source:field(input.source,100,true),product_id:field(input.product_id,80),link}
  if(prev) Object.assign(prev,product)
  else lib.products.push(product)
  return {sku_id,message:'已保存商品资料，按款号独立管理证据'}
}

function addAsset(lib,input) {
  const kind=input.kind
  ensure(own(assetLabels,kind),'请选择素材类型')
  const generic=kind==='person'||kind==='scene'
  const sku_id=generic?null:productOf(lib,input.sku_id).sku_id
  ensure(!generic || !input.sku_id,'人物与场景请作为独立参考图登记')
  const data_url=input.data_url ?? ''
  if(data_url!=='') {
    ensure(typeof data_url==='string' && data_url.length<=180000 &&
      /^data:image\/(?:jpeg;base64,\/9j\/|png;base64,iVBORw0KGgo|webp;base64,UklGR)[a-zA-Z0-9+/]+={0,2}$/.test(data_url),
      '请使用本机压缩后的 JPG、PNG 或 WebP 图片')
  }
  const aspect=kind==='detail'?input.aspect??'other':kind==='product'?'exterior':null
  if(kind==='detail') ensure(own(factLabels,aspect) && aspect!=='exterior','请选择实物细节类型')
  const source=field(input.source,100,true)
  const generated=input.generated===true||/生成|合成图|绘制|\bAI\b/i.test(source)
  const asset_id='REF-'+(lib.assets.length+1)
  lib.assets.push({account_id:ACCOUNT,asset_id,kind,aspect,sku_id,label:field(input.label,60,true),
    generated,source,approved:false,status:'pending',data_url})
  return {asset_id,message:'已登记素材，请核对款式与来源后审核'}
}

function saveFact(lib,input) {
  const sku_id=productOf(lib,input.sku_id).sku_id
  const text=field(input.text,100,true), aspect=input.aspect??'other'
  ensure(own(factLabels,aspect),'请选择卖点类型')
  let evidence_id=null
  if(input.evidence_id) {
    const ref=assetOf(lib,input.evidence_id)
    ensure(ref.sku_id===sku_id && ref.approved && !ref.generated && ref.aspect===aspect,
      '请选择本款已通过审核的对应实物证据','EVIDENCE_MISMATCH')
    ensure(!Object.entries(detailTerms).some(([key,re])=>key!==aspect && re.test(text)),
      '请按细节类型拆分卖点，每项分别举证','EVIDENCE_MISMATCH')
    evidence_id=ref.asset_id
  }
  const fact_id=input.fact_id || 'FACT-'+(lib.facts.length+1)
  const record={account_id:ACCOUNT,sku_id,fact_id,aspect,text,evidence_id}
  if(input.fact_id) {
    const fact=findItem(lib.facts,'fact_id',input.fact_id,'卖点')
    ensure(fact.sku_id===sku_id,'不能把其他款式的卖点移到本款','SCOPE_MISMATCH')
    Object.assign(fact,record)
  } else lib.facts.push(record)
  return {fact_id,message:evidence_id?'已关联同款实物证据':'已记为待核实，暂不用于分镜'}
}

function saveTemplate(lib,input) {
  const prev=input.template_id?templateOf(lib,input.template_id):null
  const prior=prev?.versions.at(-1)
  const kind=input.kind??prev?.kind
  ensure(['opening','display'].includes(kind) && (!prev||prev.kind===kind),'请分别保存开头与展示模板')
  const name=field(input.name??prior?.name,60,true), text=input.text??prior?.text
  ensure(typeof text==='string' && text.trim() && text.length<=32000,'请导入 1 至 32,000 字的纯文本')
  const locks=input.locks??prior?.locks??[]
  ensure(Array.isArray(locks) && locks.length<=9 && locks.every(k=>own(lockLabels,k) &&
    (!['opening','display'].includes(k)||k===kind)),'所选锁定项与模板类型不符')
  const id=prev?.id??'TPL-'+(lib.templates.length+1)
  const template=prev??{account_id:ACCOUNT,id,kind,versions:[],favorite:false}
  const version=template.versions.length+1
  // Keep TXT whitespace and line endings intact, including in the first revision.
  template.versions.push({version,name,text,locks:[...new Set(locks)],
    folder:field(input.folder??prior?.folder,40),tags:field(input.tags??prior?.tags,100)})
  template.name=name
  if(!prev) lib.templates.push(template)
  return {template_id:id,version,message:prev?'已存为 V'+version+'，保留全部旧稿':'已保留原稿，应用时自动创建副本'}
}

export function changeLibrary(lib,input) {
  ensure(input && typeof input==='object' && (!input.account_id||input.account_id===ACCOUNT))
  switch(input.action) {
    case 'saveProduct': return saveProduct(lib,input)
    case 'addAsset': return addAsset(lib,input)
    case 'reviewAsset': {
      const ref=assetOf(lib,input.asset_id)
      ensure(typeof input.approved==='boolean','请选择通过或退回')
      ref.approved=input.approved
      ref.status=ref.approved?'approved':'returned'
      return {asset_id:ref.asset_id,message:ref.approved?'素材审核通过':'已退回，该图不再用于新稿'}
    }
    case 'saveFact': return saveFact(lib,input)
    case 'saveTemplate': return saveTemplate(lib,input)
    case 'restoreTemplate': {
      const t=templateOf(lib,input.template_id), v=t.versions.find(row=>row.version===input.version)
      ensure(v,'未找到要恢复的版本')
      return saveTemplate(lib,{template_id:t.id,...v})
    }
    case 'favorite': {
      const t=templateOf(lib,input.template_id)
      t.favorite=!t.favorite
      return {template_id:t.id,message:t.favorite?'已收藏':'已取消收藏'}
    }
    default: ensure(false,'无法识别资料操作')
  }
}

export function initialLibrary() {
  const titles=['灰色无袖背心','米杏色保暖衣','米白罗纹中筒袜']
  const products=catalog.map((p,i)=>({...p,account_id:ACCOUNT,name:titles[i],source:'演练商品',
    version:1,brand:'',product_id:'DEMO-'+(i+1),link:''}))
  const assets=products.map(p=>({account_id:ACCOUNT,asset_id:'EX-'+p.sku_id,kind:'product',
    aspect:'exterior',sku_id:p.sku_id,label:p.name+' · 外观',source:'演练图册',image:p.image,
    approved:true,status:'approved',generated:false,data_url:''}))
  const lib={products,assets,templates:[],facts:[]}
  saveTemplate(lib,{kind:'opening',name:'出门前的问答',folder:'示例',tags:'双人 · 对话',
    text:'人物：夫妻\n场景：窗边自然光\n穿搭：红色长袖上衣\n台词：今天穿哪一件？就这件红色长袖上衣。\n动作：抬起袖口给镜头看\n时长：10 秒\n参考图：图 1'})
  saveTemplate(lib,{kind:'display',name:'从全貌到细节',folder:'示例',tags:'商品 · 静音',
    text:'场景：窗边自然光\n镜头：平铺商品，依次展示内里和贴片\n动作：沿轮廓平移\n时长：11 秒\n无声、无字幕、无配乐\n参考图：图 1'})
  lib.templates[0].id='OPEN-1'
  lib.templates[1].id='SHOW-1'
  return lib
}

// Parse labelled TXT when present. Ordinary unlabelled input remains a usable script.
export function inspectTemplate(text) {
  const lines=text.split(/\r?\n/)
  const line=re=>lines.find(s=>re.test(s))?.replace(re,'').trim()??''
  const duration=text.match(/(\d{1,3}(?:\.\d{1,3})?)\s*(?:秒|s\b)/i)
  return {
    scene:line(/^\s*场景\s*[:：]/), action:line(/^\s*动作\s*[:：]/),
    person:line(/^\s*(?:人物|角色)\s*[:：]/), outfit:line(/^\s*(?:服装|穿搭)\s*[:：]/),
    line:line(/^\s*(?:台词|对白|文案)\s*[:：]/), shot:line(/^\s*(?:镜头|分镜)\s*[:：]/),
    refs:line(/^\s*(?:参考图|图片)\s*[:：]/),
    duration_ms:duration?Math.round(+duration[1]*1000):null
  }
}

function validatedFacts(lib,sku_id) {
  return lib.facts.filter(f=>f.account_id===ACCOUNT && f.sku_id===sku_id && lib.assets.some(a=>
    a.account_id===ACCOUNT && a.asset_id===f.evidence_id && a.sku_id===sku_id && a.approved &&
    !a.generated && a.aspect===f.aspect))
}

// Product-specific tokens from a different SKU must not survive the rewrite.
const garment=/(?:大红色?|红色?|黑色?|白色?|灰色?|米杏色?|米白色?|蓝色?|绿色?|黄色?)?(?:加绒|无袖|短袖|长袖|保暖|罗纹)?(?:套装|上衣|背心|保暖衣|内衣|毛衣|衬衫|中筒袜|袜子|裤子)|大红色?|红色|蓝色|黑色|米白色|灰色|米杏色|长袖|短袖|无袖/g
function adaptText(text,title) {
  return text.replace(/\{\{(?:商品|款式|product|variant)\}\}|【商品】/g,'商品')
    .replace(/(?:图|图片)\s*[A-Za-z]?\d+/g,'本段参考图')
    .replace(garment,m=>title.includes(m)?m:'商品')
    .replace(/(?:商品)+/g,title)
}
function rewrite(lib,product,template,request,index,report,facts) {
  const v=template.versions.at(-1), source=inspectTemplate(v.text)
  const open=template.kind==='opening', mode=request.mode
  const label=open?'开头':'展示'
  const duration=source.duration_ms??(open?10000:11000)
  const duration_ms=request.durations?.[index]??duration
  ensure(Number.isSafeInteger(duration_ms) && duration_ms>0,'请填写有效的分段时长')
  const title=product.name.includes(product.variant)?product.name:product.variant+product.name
  const provided=request.refs?.[index]
  if(provided!=null) ensure(Array.isArray(provided)&&provided.length<=30 &&
    provided.every(id=>typeof id==='string'&&/^[\w-]{1,90}$/.test(id)),'请按段填写素材编号')
  const approved=lib.assets.filter(a=>a.account_id===ACCOUNT && a.approved && !a.test_only)
  const exterior=approved.findLast(a=>a.kind==='product' && !a.generated && a.sku_id===product.sku_id &&
    (!provided || provided.includes(a.asset_id)))
  const actor=approved.find(a=>a.kind==='person')
  const silent=open && mode==='silent'
  const originalPerson=open ? !/无人|不出镜|无人物/.test(v.text) : /人物出镜|人物：[^无]|人物:([^无])|模特上身/.test(v.text)
  const person=open ? !silent && (mode==='template'?originalPerson:!/无人|不出镜|无人物/.test(request.idea)) :
    mode!=='silent' && (request.person_in_display===true || originalPerson)
  const custom=open && ['custom','ai'].includes(mode)
  const idea=custom?request.idea:''
  const sourceText=custom?idea:silent?'':v.text
  const matchingFacts=facts.filter(f=>!provided || provided.includes(f.evidence_id))
  const missing=Object.entries(detailTerms).filter(([k,re])=>re.test(sourceText)&&!matchingFacts.some(f=>f.aspect===k))
  const gaps=missing.map(([k])=>factLabels[k])
  const safe=text=>!missing.some(([,re])=>re.test(text)) &&
    !/袖[口子]|挽袖|拉袖|卷袖|翻袖|本命年/.test(text)
  const scene=request.scene||source.scene||'窗边自然光'
  const fallback=person?'转向镜头，展示'+title+'的完整外观':open?'从轮廓缓慢推近，停在'+title+'全貌':'俯拍'+title+'，沿外轮廓平移'
  const candidate=custom?idea:silent?'':open?source.line||source.shot||v.text:source.shot||source.line||v.text
  const text=candidate && safe(candidate)?adaptText(candidate,title):
    person && open?'今天选哪件？看这件'+title+'，先看看它的样子。':fallback
  const action=!silent && !custom && source.action && safe(source.action)?adaptText(source.action,title):fallback
  const outfit=person?(title.includes('袜')?'搭配'+title+'，露出袜身':'穿着'+title):''
  const referenceFacts=matchingFacts.filter(f=>!open || detailTerms[f.aspect]?.test(sourceText))
  const auto=[exterior?.asset_id,person?actor?.asset_id:null,...referenceFacts.map(f=>f.evidence_id)].filter(Boolean)
  const asset_ids=provided?[...provided]:[...new Set(auto)]
  const evidence_ids=[...new Set([exterior?.asset_id,...referenceFacts.map(f=>f.evidence_id)].filter(Boolean))]
  if(!exterior) report.gaps.push(label+'缺少本款已核实外观图，请先登记并审核')
  if(person && !actor) report.gaps.push(label+'缺少人物图，请添加并审核人物参考图或改用无人展示')
  if(gaps.length) {
    report.gaps.push(label+'的'+gaps.join('、')+'缺少同款证据，可补实物图并关联卖点')
    report.changes.push(label+'改拍可核实的外观，省略未证实的细节')
  }
  if(silent) report.changes.push('开头改为无人静物镜头，移除原角色、台词与人物图')
  if(custom) report.changes.push(mode==='ai'?'按本次创意重新构思开头':'采用本次自写开头')
  if(person) report.changes.push(label+'按'+title+'调整穿搭和动作')
  if(candidate && text!==candidate) report.changes.push(label+'已按本款核对并重写原文')
  const sceneChanged=!!request.scene && scene!==source.scene
  const changes={
    person:person!==originalPerson || (custom && !!source.person),
    action:!!source.action && action!==source.action,
    duration:duration_ms!==duration, scene:sceneChanged,
    shots:!!(custom||silent||gaps.length||text!==candidate||sceneChanged),
    ending:!!(!open && (gaps.length||text!==candidate||sceneChanged)),
    structure:!!(custom||silent||gaps.length)
  }
  changes[template.kind]=Object.values(changes).some(Boolean) || !!(source.outfit && !source.outfit.includes(title))
  for(const key of v.locks) {
    if(changes[key]) report.conflicts.push(label+'模板已锁定「'+lockLabels[key]+'」，本次改写影响该项')
  }
  report.template_versions.push({id:template.id,kind:template.kind,version:v.version,locks:[...v.locks]})
  report.evidence_ids.push(...evidence_ids)
  return {segment_no:index+1,kind:template.kind,duration_ms,audio:person&&open?'dialogue':'mute',
    captions:false,music:false,text,action,outfit,scene:adaptText(scene,title),person,asset_ids,evidence_ids,
    selling_points:referenceFacts.map(f=>({fact_id:f.fact_id,text:f.text,evidence_id:f.evidence_id}))}
}

export function adaptTemplates(lib,request) {
  ensure(request && typeof request==='object')
  const product=productOf(lib,request.sku_id)
  const mode=request.mode??'template'
  ensure(['template','custom','ai','silent','display'].includes(mode),'请选择剧情模式')
  const idea=field(request.idea,4000,mode==='custom'),scene=field(request.scene,240)
  ensure((request.refs==null||Array.isArray(request.refs)) &&
    (request.durations==null||Array.isArray(request.durations)),'请按段设置素材和时长')
  const opening=templateOf(lib,request.opening_id??'OPEN-1')
  const display=templateOf(lib,request.display_id??'SHOW-1')
  ensure(opening.kind==='opening' && display.kind==='display','模板类型与分段不符')
  const report={product:{...product},gaps:[],changes:[],conflicts:[],exceptions:[],template_versions:[],evidence_ids:[]}
  const facts=validatedFacts(lib,product.sku_id)
  if(mode==='display') {
    const v=opening.versions.at(-1)
    if(v.locks.length) report.conflicts.push('开头已有锁定项，改为单段展示将移除整个开头')
    report.changes.push('只保留展示段，重新编排段号和参考图')
  }
  const templates=mode==='display'?[display]:[opening,display]
  report.segments=templates.map((t,i)=>rewrite(lib,product,t,{...request,mode,idea,scene},i,report,facts))
  report.evidence_ids=[...new Set(report.evidence_ids)]
  report.changes.push('按款号 '+product.sku_id+' 分段绑定参考图')
  if(request.override===true) report.exceptions=report.conflicts.splice(0)
  return report
}
