import { ACCOUNT, requireC1 } from '../contracts/c1.mjs'
import { adaptTemplates } from '../catalog/index.mjs'
import { quoteModels } from '../adapters/catalog/index.mjs'

// Deterministic, local rehearsal. No request to a language or media service.
const labels=['前三秒留人','完播潜力','购买转化','合规','生成可行性','展示衔接','原创性']
const defaultWeights=[20,15,15,15,15,10,10]
const directions=['问答','悬念','场景叙事']
const evidenceTerms={
  lining:/内里|里层|内层|绒面|加绒|加层|三层/, patch:/贴片|热贴|护腹/, package:/礼盒|包装|盒装/,
  fabric:/材质|纯棉|羊毛|成分|面料/, collar:/领口|领边/
}
const garmentTokens=/红色|蓝色|黑色|灰色|米杏色|米白色|无袖|长袖|短袖|背心|中筒袜|保暖衣/g

function settings(input) {
  const check=(ok,msg)=>requireC1(ok,'BAD_STORY',msg)
  check(input && typeof input==='object' && !Array.isArray(input),'请填写创作要求')
  const r={mode:'template',threshold:75,max_rounds:2,variation:0,weights:defaultWeights,script:'',...input}
  r.opening_id ||= 'OPEN-1'
  r.display_id ||= 'SHOW-1'
  const count=r.mode==='display'?1:2
  check(typeof r.script==='string' && r.script.length<=2000,'剧本修改需在 2000 字以内')
  check(['override','person_in_display','auto_revise'].every(k=>r[k]===undefined||typeof r[k]==='boolean'),'请核对本次授权与评审选项')
  check([r.threshold,r.max_rounds,r.variation].every(Number.isInteger) && r.threshold>=0 && r.threshold<=100 &&
    r.max_rounds>=1 && r.max_rounds<=5 && r.variation>=0 && r.variation<directions.length,'请检查评审门槛、次数和创意方向')
  check(Array.isArray(r.weights) && r.weights.length===7 && r.weights.some(n=>n>0) &&
    r.weights.every(n=>Number.isInteger(n)&&n>=0&&n<=100),'请提供七项有效评分权重')
  check(r.durations===undefined || (Array.isArray(r.durations) && r.durations.length===count),'请逐段填写时长')
  check(r.refs===undefined || (Array.isArray(r.refs) && r.refs.length===count && r.refs.every(Array.isArray)),'请逐段提供素材清单')
  return r
}

function flagLock(plan,request,shot,reason) {
  const {locks}=plan.template_versions.find(t=>t.kind===shot.kind)
  const changed=locks.filter(k=>[shot.kind,'structure','shots','ending','action','person','scene'].includes(k))
  if(!changed.length) return
  const conflicts=request.override?plan.exceptions:plan.conflicts
  const message='第 '+shot.segment_no+' 段已锁定，'+reason+'会改变模板内容'
  if(!conflicts.includes(message)) conflicts.push(message)
}

function writeOpening(plan,r) {
  const shot=plan.segments[0]
  const title=plan.product.name
  if(r.mode==='ai') {
    const idea=r.idea?.trim()?shot.text:''
    const scenes=shot.person ? [
      ['出门前选哪件？','先看这件'+title+'。','对着镜子展示穿搭，镜头跟随视线移向商品'],
      ['只看轮廓，能猜到吗？','镜头拉开，原来是'+title+'。','由局部转向全身，停在同款外观'],
      ['出发之前，','我把'+title+'放在最顺手的位置。','人物走到窗边，转身露出商品全貌']
    ] : [
      ['从一道光影开场，','圆弧状的光线移过'+title+'全貌','俯拍商品，固定机位让光线扫过'],
      ['先只露出一角，','拉远后看清'+title+'的轮廓','微距起镜，缓慢拉远至完整构图'],
      ['从空置的衣架向下摇镜，','桌面上摆着'+title,'机位平稳降至桌面，停在商品中央']
    ]
    const [lead,end,action]=scenes[r.variation]
    shot.text=[lead,idea,end].filter(Boolean).join(' ')
    shot.action=action
    flagLock(plan,r,shot,'创意扩写')
    plan.changes.push('离线编剧采用'+directions[r.variation]+'构思开头')
  }
  if(r.script.trim() && r.script.trim()!==shot.text) {
    flagLock(plan,r,shot,'手动改稿')
    shot.text=r.script.trim()
    plan.changes.push('第 1 段使用本次手动修改的'+(shot.audio==='mute'?'画面说明':'台词'))
  }
}

// Retain only approved, account-bound asset metadata. The library's image
// bytes and other accounts' labels are never copied into a shot plan.
function bindAssets(library,plan,issues) {
  let people,scene
  const index=new Map(library.assets.filter(a=>a.account_id===ACCOUNT).map(a=>[a.asset_id,a]))
  for(const s of plan.segments) {
    const seg=s.segment_no
    const reject=(code,message,suggestion,asset_id)=>issues.push({code,message:'第 '+seg+' 段 · '+message,
      suggestion,segment_no:seg,...(asset_id&&{asset_id})})
    const accepted=[]
    const unique=new Set(s.asset_ids)
    if(unique.size!==s.asset_ids.length) reject('ASSET_DUPLICATE','参考图重复','每张图只保留一次。')
    for(const id of unique) {
      const a=index.get(id)
      if(!a || a.test_only) {
        reject('ASSET_MISSING','此账号找不到参考图 '+id,'请从本账号的素材库重新选择。',id)
        continue
      }
      const wrong=(a.kind==='product'||a.kind==='detail')?a.sku_id!==plan.product.sku_id:a.sku_id!==null
      if(wrong) reject('SKU_MISMATCH',id+' 不属于该款','换用 '+plan.product.sku_id+' 已核实的参考图。',id)
      if(!a.approved) reject('ASSET_UNREVIEWED',id+' 尚未通过审核','请核对来源、外观和款式，审核通过后再使用。',id)
      if(wrong||!a.approved) continue
      if(!s.person && a.kind==='person') {
        reject('PERSON_UNEXPECTED','无人镜头引用了人物图','移除本段人物图或改用出镜剧情。',id)
        continue
      }
      accepted.push(a)
    }
    const exterior=accepted.find(a=>a.kind==='product'&&!a.generated)
    if(!exterior) reject('EXTERIOR_MISSING','缺少本款外观证据','请补充并审核同款实物外观图，生成图不能代替证据。')
    const ids=kind=>accepted.filter(a=>a.kind===kind).map(a=>a.asset_id).sort().join(',')
    if(s.person) {
      const actors=ids('person')
      if(!actors) reject('PERSON_MISSING','缺少已确认的人物图','请添加并审核人物图，或改为无人展示。')
      else if(people && actors!==people) reject('PERSON_MISMATCH','跨段人物不一致','沿用首个出镜镜头的人物图 '+people+'。')
      else people=actors
    }
    const current=JSON.stringify([s.scene,ids('scene')])
    if(scene && scene!==current) reject('SCENE_MISMATCH','场景或场景图与开头不一致','在本次场景中统一地点和光线，两段选用同一组场景图。')
    scene=current
    s.references=accepted.map((a,i)=>({
      slot:String.fromCharCode(64+seg)+(i+1),asset_id:a.asset_id,sku_id:a.sku_id,kind:a.kind,
      label:a.label,source:a.source,approved:true,generated:a.generated
    }))
    s.selling_points=s.selling_points.filter(f=>accepted.some(a=>a.asset_id===f.evidence_id&&!a.generated))
    // A hand-edited line can request a detail that the selected template
    // never mentioned. Its proof must still be present in this exact shot.
    for(const f of library.facts) {
      if(f.account_id!==ACCOUNT || f.sku_id!==plan.product.sku_id ||
        !Object.hasOwn(evidenceTerms,f.aspect) || !evidenceTerms[f.aspect].test(s.text) ||
        s.selling_points.some(p=>p.fact_id===f.fact_id)) continue
      if(accepted.some(a=>!a.generated && a.kind==='detail' && a.aspect===f.aspect && a.asset_id===f.evidence_id))
        s.selling_points.push({fact_id:f.fact_id,text:f.text,evidence_id:f.evidence_id})
    }
    s.evidence_ids=[...new Set([exterior?.asset_id,...s.selling_points.map(f=>f.evidence_id)].filter(Boolean))]
  }
  plan.evidence_ids=[...new Set(plan.segments.flatMap(s=>s.evidence_ids))]
}

function substitute(shot,product) {
  return shot.audio==='dialogue'?'今天选哪件？看看'+product.name+'。':
    shot.kind==='opening'?'镜头由远及近，对准'+product.name+'的全貌':'俯拍'+product.name+'，沿轮廓缓慢平移'
}

function assess(plan,r,round,library) {
  const issues=[], strengths=[]
  // A low weight can never authorize a non-compliant claim or a wrong SKU.
  const marks=[90,90,90,100,95,95,90]
  for(const shot of plan.segments) {
    const line=shot.text
    const replacement=substitute(shot,plan.product)
    const fields=[line,shot.action,shot.scene,shot.outfit,...shot.selling_points.map(f=>f.text),plan.product.name,plan.product.variant]
    const add=(code,quote,message,penalties)=>{
      issues.push({code,segment_no:shot.segment_no,quote:quote.slice(0,150),message,
        suggestion:'建议改为「'+replacement+'」'})
      for(const [i,n] of penalties) marks[i]=Math.max(0,marks[i]-n)
    }
    const selling=fields.find(x=>/全网第一|第一名|绝对|百分之百|100[%％]|保证|治疗|治愈|最强|全网最低|永久|顶级|必买|包治|零风险|全网最/.test(x))
    if(selling) add('UNPROVEN_CLAIM',selling,'存在绝对化或未经证实的承诺，改成可见外观。',[[0,55],[1,45],[2,75],[3,100],[6,55]])
    // An explicitly paired pair of trousers has its own colour. Keep checking the product itself.
    const productText=x=>/背心|保暖衣/.test(plan.product.name)?
      x.replace(/(?:搭配|配)(?:一条)?(?:米白|灰|蓝|红|黑|米杏)色的?(?:长裤|短裤|牛仔裤)/g,''):x
    const wrong=fields.find(x=>productText(x).match(garmentTokens)?.some(token=>
      !plan.product.name.includes(token) && !plan.product.variant.includes(token)))
    if(wrong) add('SKU_TEXT_MISMATCH',wrong,'颜色、品类或款式与所选商品不一致。',[[2,85],[3,65],[5,70]])
    for(const [aspect,re] of Object.entries(evidenceTerms)) {
      const target=fields.find(x=>re.test(x))
      if(target && !shot.selling_points.some(p=>library.facts.some(f=>f.fact_id===p.fact_id&&f.aspect===aspect)))
        add('FACT_MISSING',target,'「'+target.match(re)[0]+'」缺少本段可追溯的同款实物证据。',[[2,70],[3,80],[4,50]])
    }
    if(!shot.person && fields.some(x=>/夫妻|丈夫|妻子|模特出镜|开口说|对白[:：]|台词[:：]|老婆|老公/.test(x)))
      add('CAST_CONFLICT',line,'无人镜头出现了角色或对白。',[[1,65],[4,80],[5,65]])
    else if(shot.audio==='mute' && /开口说|对白[:：]|台词[:：]|旁白[:：]|添加配乐|配上音乐/.test(line))
      add('AUDIO_CONFLICT',line,'静音镜头不能加入说话或配乐。',[[1,50],[4,80],[5,65]])
    if(shot.kind==='opening' && /[？?]|悬念|猜|先只/.test(line)) marks[0]=Math.min(100,marks[0]+5)
    if(line.includes(plan.product.name)) marks[2]=Math.min(100,marks[2]+2)
    if(line.length<5 || /^(?:好|快买|买它|抢|啊|！|。|\s)+$/.test(line) || /(.{2,8})\1{2,}/.test(line))
      add('WEAK_HOOK',line,'文案过短或重复，缺少明确的画面与动作。',[[0,80],[1,60],[2,55],[6,80]])
    if(shot.audio==='dialogue' && line.replace(/[\s，。！？、]/g,'').length>shot.duration_ms/1000*6)
      add('SPEECH_LONG',line,'台词太长，当前段落可能截断尾音。',[[1,50],[4,80],[5,65]])
  }
  if(marks[3]===100) strengths.push('未命中绝对化承诺，细节能追查到相应证据。')
  if(marks[5]>=90) strengths.push(plan.segments.length===1?'单段直接展示商品。':'开头与展示按同款衔接。')
  const criteria=labels.map((label,i)=>({label,score:marks[i],weight:r.weights[i]}))
  const score=Math.round(criteria.reduce((n,c)=>n+c.score*c.weight,0)/r.weights.reduce((a,b)=>a+b,0))
  if(score<r.threshold && !issues.length)
    issues.push({code:'SCORE_LOW',message:'综合评分未达到设定门槛。',segment_no:1,quote:plan.segments[0].text,
      suggestion:'尝试更具体的开场情节，或重新核对本轮评分门槛。'})
  return {round,score,criteria,issues,strengths,passed:!issues.length,text:plan.segments[0].text}
}

function reviewStory(plan,r,library) {
  const rounds=[]
  for(let n=1;n<=r.max_rounds;n++) {
    const assessment=assess(plan,r,n,library)
    rounds.push(assessment)
    if(assessment.passed || !r.auto_revise || n===r.max_rounds || plan.conflicts.length) break
    const changes=plan.segments.filter(s=>assessment.issues.some(i=>i.segment_no===s.segment_no&&i.code!=='SCORE_LOW')
      && s.text!==substitute(s,plan.product))
    if(!changes.length) break
    for(const s of changes) flagLock(plan,r,s,'自动修订')
    if(plan.conflicts.length) break
    for(const s of changes) {
      s.text=substitute(s,plan.product)
      plan.changes.push('第 '+n+' 轮评审后修订第 '+s.segment_no+' 段，改为同款外观展示')
    }
  }
  const last=rounds.at(-1)
  return {threshold:r.threshold,max_rounds:r.max_rounds,score:last.score,passed:last.passed,rounds,
    status:plan.conflicts.length?'locked':last.passed?'passed':rounds.length>=r.max_rounds?'limit':'manual'}
}

function direct(plan,r) {
  let time=0
  for(const s of plan.segments) {
    const model=plan.quote.segments[s.segment_no-1]
    s.model_id=model.model_id
    s.start_ms=time
    s.end_ms=time+=s.duration_ms
    s.camera=s.kind==='display'?'固定俯拍，沿商品轮廓横移，末帧定格':
      s.person?['平视中景，跟随视线推近','特写起镜，拉至中景','侧向跟拍，平移至正面'][r.variation]:
        r.mode==='ai'?['固定俯拍，保持商品居中','由微距拉至全貌','从上向下摇镜，落到桌面'][r.variation]:'全景缓推至近景'
    const slots=s.references.map(a=>a.slot+'='+a.asset_id).join('、')
    const sound=s.audio==='mute'?'静音，无字幕，无配乐':'保留原声，口型与台词同步，尾音留足'
    const content=[s.scene,s.camera,s.action,s.person?s.outfit:'只拍商品，无人出镜',
      (s.audio==='mute'?'画面':'台词')+'「'+s.text+'」',sound,...s.selling_points.map(f=>f.text)].join('。')
    const header=[model.name??s.model_id,model.params?.ratio,model.params?.resolution,s.duration_ms/1000+' 秒'].filter(Boolean).join(' · ')
    s.prompt=plan.issues.some(i=>i.segment_no===s.segment_no || !i.segment_no)?'':
      header+'\n'+(model.model_id==='ty-fast'?'单镜头 · ':model.model_id==='ty-pro'?'保持场景空间与人物特征连续 · ':'')+
      plan.product.name+' · '+plan.product.variant+'\n'+content+'。\n本段参考图 '+slots
  }
  plan.duration_ms=time
}

export function planStory(library,models,request) {
  const r=settings(request)
  const plan=adaptTemplates(library,r)
  writeOpening(plan,r)
  const issues=[]
  bindAssets(library,plan,issues)
  plan.review=reviewStory(plan,r,library)
  if(!plan.review.passed) {
    for(const detail of plan.review.rounds.at(-1).issues) issues.push({...detail,reason:detail.code,code:'SCRIPT_REVIEW'})
  }
  for(const message of plan.conflicts) issues.push({code:'LOCK_CONFLICT',message,
    suggestion:'保留原设置并调整创作要求，或只对此稿确认例外。'})
  plan.quote=quoteModels(models,plan.segments,r.models)
  issues.push(...plan.quote.issues)
  if(new Set(plan.quote.segments.map(m=>m.params?.ratio)).size>1)
    issues.push({code:'RATIO_MISMATCH',message:'两段画幅不一致。',suggestion:'请选择相同的画幅再评审。'})
  plan.issues=issues
  direct(plan,r)
  plan.ready=!issues.length && plan.review.passed && plan.quote.amount_minor!==null
  return plan
}
