import { ACCOUNT, requireC1 as check } from '../contracts/c1.mjs'
import { initialLibrary, changeLibrary } from '../catalog/index.mjs'
import { initialModels, changeModels } from '../adapters/catalog/index.mjs'
import { planStory } from '../planning/index.mjs'

// Optional C1 extension. No changes to existing scopes or to the G1 event cursor.
export function ensureStudio(state) {
  return state.studio ??= {
    version:1, resources:1, library:initialLibrary(), models:initialModels(), drafts:[]
  }
}

function creationInput(data) {
  check(data && typeof data==='object' && !Array.isArray(data),'BAD_STORY','请核对创作要求')
  const request={}
  for (const key of ['sku_id','opening_id','display_id','mode','idea','scene','script']) {
    const value=data[key]??''
    check(typeof value==='string' && value.length<=(key==='script'?2000:key==='idea'?600:120),'BAD_STORY','创作文字过长或格式无效')
    request[key]=value.trim()
  }
  check(['template','silent','custom','display','ai'].includes(request.mode),'BAD_STORY','请选择创作方式')
  const single=request.mode==='display', count=single?1:2
  const {durations=single?[11000]:[10000,11000],models=[],refs,weights}=data
  check(Array.isArray(durations) && durations.length===count &&
    durations.every(ms=>Number.isSafeInteger(ms)&&ms>=1000&&ms<=30000),'DURATION','每段时长需在 1 至 30 秒之间')
  check(Array.isArray(models)&&models.length<=count && models.every(m=>m&&typeof m==='object'&&!Array.isArray(m) &&
    (m.model_id===undefined||typeof m.model_id==='string')),'BAD_MODEL','请按分段选择模型')
  check(refs===undefined || (Array.isArray(refs)&&refs.length===count&&refs.every(ids=>Array.isArray(ids)&&ids.length<=20&&
    ids.every(id=>typeof id==='string'&&id.length<=90))),'BAD_ASSET','请逐段核对参考图编号')
  check(!weights || (Array.isArray(weights)&&weights.length===7&&weights.some(v=>v>0)&&
    weights.every(v=>Number.isInteger(v)&&v>=0&&v<=100)),'REVIEW_SETTINGS','请设置七个评分权重，合计需大于零')
  for(const [key,initial,min,max] of [['threshold',75,0,100],['max_rounds',2,1,5],['variation',0,0,2]]) {
    const value=data[key]??initial
    check(Number.isInteger(value)&&value>=min&&value<=max,'REVIEW_SETTINGS','请核对评审轮数、分数和创意方向')
    request[key]=value
  }
  return structuredClone({...request,durations,models,...(refs&&{refs}),...(weights&&{weights}),
    auto_revise:data.auto_revise===true,person_in_display:data.person_in_display===true,override:false})
}

export function assertReady(plan) {
  check(plan?.ready && !plan.issues.length && plan.review?.passed && !plan.conflicts.length,
    'STORY_BLOCKED','方案仍有未解决的问题，请查看评审与素材检查')
  const {quote,segments}=plan
  check(!quote.issues.length && Number.isSafeInteger(quote.amount_minor) && quote.amount_minor>0 &&
    quote.charges.every(row=>Number.isSafeInteger(row.amount_minor)&&row.amount_minor>=0) &&
    quote.charges.reduce((sum,row)=>sum+row.amount_minor,0)===quote.amount_minor,'UNPRICED','请重新核对分段报价')
  check(segments.length>0 && segments.length===quote.segments.length &&
    segments.every((s,i)=>s.segment_no===i+1 && s.prompt && s.asset_ids.length &&
      s.model_id===quote.segments[i].model_id && s.duration_ms>0 && s.duration_ms<=20000),
    'STORY_INVALID','分镜、提示词、引用或模型配置不完整')
}

export function checkResources(studio,draft) {
  check(draft,'STORY_MISSING','找不到对应方案')
  check(draft.resources===studio.resources,'STALE_PLAN','商品、模板、素材或模型已更新，请重新评审并核价')
}

// A frozen price or model does not override a subsequent withdrawal of asset approval.
export function checkBindings(studio,story) {
  for(const shot of story.plan.segments) {
    for(const id of shot.asset_ids) {
      const asset=studio.library.assets.find(a=>a.asset_id===id && a.account_id===ACCOUNT)
      check(asset?.approved && (asset.sku_id===null || asset.sku_id===story.plan.product.sku_id),
        'ASSET_WITHDRAWN','第 '+shot.segment_no+' 段参考图已退回，请复核素材或另立方案')
    }
  }
}

// The client sends intentions only. It cannot submit a prompt, review score,
// quote, approved asset or one-time exception as an authoritative result.
export function editStudio(state,c) {
  const studio=ensureStudio(state)
  if(studio.version!==c.expected_version)
    throw Object.assign(Error('创作资料已变化，请核对后再试'),{code:'STALE_VERSION',current_version:studio.version})
  const {area,input}=c
  let result={}, story
  if(area==='library'||area==='models') {
    result=(area==='library'?changeLibrary(studio.library,input):changeModels(studio.models,input))??{}
    if(!(area==='library' && input.action==='favorite')) studio.resources++
  } else {
    check(['draft','submit'].includes(area),'LOCAL_REQUIRED','仅支持本机服务')
    const previous=studio.drafts.find(d=>d.id===input.draft_id)
    if(area==='draft') {
      check(['plan','allow'].includes(input.action),'BAD_STORY','请选择创作操作')
      const exception=input.action==='allow'
      let request
      if(exception) {
        checkResources(studio,previous)
        check(previous.plan.conflicts.length && !previous.override_id && !previous.request.override,
          'LOCK_SCOPE','此冲突已经处理或无需放行')
        // No new instruction, SKU, model, or template may piggyback on this grant.
        check(Object.keys(input).every(k=>['action','draft_id'].includes(k)),'LOCK_SCOPE','请单独确认本次锁定例外')
        request={...structuredClone(previous.request),override:true}
      } else request=creationInput(input.request)
      const plan=planStory(studio.library,studio.models,request)
      const id='P-'+String(studio.drafts.length+1).padStart(4,'0')
      const draft={id,account_id:ACCOUNT,created_at:new Date().toISOString(),resources:studio.resources,
        request,plan:structuredClone(plan),...(previous&&{parent_id:previous.id}),
        ...(exception&&{approval:{command_id:c.command_id,scope:'once',conflicts:[...previous.plan.conflicts]}})}
      if(exception) previous.override_id=id
      studio.drafts.push(draft)
      result={draft_id:id,message:plan.ready?'分镜已通过，等待核对模拟报价':plan.conflicts.length?'锁定项需要你确认':'评审发现问题，请查看修改建议'}
    } else {
      checkResources(studio,previous)
      check(!previous.batch_id,'STORY_USED','该方案已经创建批次，请查看原批次')
      check(Number.isInteger(input.target)&&input.target>0&&input.target<=100,'TARGET','请输入 1 至 100 条')
      check(!previous.kit||input.target===1,'TARGET','本机合成演练每次只做一条样片')
      assertReady(previous.plan)
      story=previous
      result={draft_id:previous.id,message:'已生成待确认方案，尚未派工'}
    }
  }
  studio.version++
  return {result,story}
}

// Relate feedback to the actual cut and its evidence without modifying the approved plan.
export function diagnose(story,decision,no) {
  const shot=story.plan.segments.find(s=>no?s.segment_no===no:decision.at_ms<s.end_ms)
  const visual=/色|款|领|袖|商品|材质|贴片|内里|结构/.test(decision.feedback)
  const sound=/音|声|字|台词|对白/.test(decision.feedback)
  return {segment_no:shot.segment_no,reference_ids:shot.asset_ids,
    hypothesis:visual?'可能是款式图与镜头表现不一致':sound?'可能是台词长度或音轨与分镜不一致':'可能是镜头动作或场景衔接偏差',
    suggestion:visual?'对照该款实物图逐项复核外观，移除未经核实的细节。':sound?
      '检查该段的声音设定、台词与切点，复核尾音。':'按参考图核对人物、场景与前后镜的动作接点。'}
}
