// Match known protocols by host AND path. Never run code from a response or copy its values into a rule.
const stationLabels={
 json:'通用 JSON',probe:'网页播放器',lx:'LX 两步解析','937':'937 多线路',
 smart:'智能播放器',html:'网页直链',resource:'按片名检索资源'
}
function knownStationType(prefix){
 const url=http(prefix)
 const match=sources.find(s=>{
  const preset=http(s.prefix)
  return preset.origin===url.origin&&preset.pathname===url.pathname&&stationLabels[s.kind]
 })
 if(match)return match.kind
 if(/\/ajax\/suggest\/?$/i.test(url.pathname)&&/[?&]wd=$/i.test(prefix))return 'resource'
 return customKind({type:'auto',prefix})
}
// An iframe may use "./jx/", "/jx/" or an absolute URL. The smart adapter
// always resolves /jx/ on the station itself, so foreign embeds are not matches.
function hasSmartPlayer(html,base){
 const page=new URL(base)
 for(const match of html.matchAll(/\b(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)){
  try{
   const target=new URL((match[1]||match[2]||match[3]||'').replace(/&amp;/gi,'&'),page)
   if(target.origin===page.origin&&target.pathname==='/jx/'&&target.searchParams.has('url'))return true
  }catch{}
 }
 return false
}

// Only stop the film loop for failures that don't depend on the chosen film.
function trialStop(message){
 return Object.assign(Error(message),{stopTrial:true})
}
function trialRedirect(location,page,film){
 const target=http(location)
 if(target?.protocol!=='https:')throw trialStop('解析站跳转地址无效或不是 HTTPS')
 if(target.origin===http(page).origin)return null
 // Do not navigate a remote-supplied URL. Only an exact local preset with the
 // same film may be tried, using its original settings, without creating a copy.
 const preset=sources.find(s=>{
  if(s.kind!=='probe'||target.hash)return false
  const expected=http(join(s.prefix,film.url))
  return expected.origin===target.origin&&expected.pathname===target.pathname&&
   expected.searchParams.toString()===target.searchParams.toString()
 })
 if(!preset)throw trialStop('解析站跳转到其他站点（'+target.hostname+'），已停止')
 return {item:{name:preset.name,prefix:preset.prefix,type:preset.kind},preset,label:'已跳转至预置站「'+preset.name+'」'}
}
// Recognize a literal iframe URL template assigned from one query argument.
// Do not evaluate the script, call a page function or copy a dynamic selector.
function templateFrame(html,page,film){
 const assignment=/\b(?:let|var|const)\s+([a-z_$][\w$]*)\s*=\s*[\w$]+\(\s*['"]([\w-]+)['"]\s*\)\s*;\s*(?:let|var|const)\s+([a-z_$][\w$]*)\s*=\s*document\.getElementsByTagName\(['"]iframe['"]\)\[0\]\s*;\s*\3\.src\s*=\s*\x60(https:\/\/[^\s\x60$\\{}]{1,512}=)\$\{\1\}\x60\s*;/i
 const match=assignment.exec(html)
 if(!match||http(page).searchParams.get(match[2])!==film.url)return
 const prefix=githubEndpoint(match[4])
 if(!prefix)return
 const params=[...http(prefix).searchParams]
 const [key,value]=params.pop()||[]
 if(!/^[\w-]{1,40}$/.test(key)||value!==''||params.length>1)return
 if(params.some(([k,v])=>k===key||k!=='eps'||!/^\d{1,3}$/.test(v)))return
 return prefix
}
// One level only. The frame must receive exactly the current official page.
function trialFrame(html,page,film,item){
 if(!official(film.url)||item.rule)return
 const frames=html.match(/<iframe\b[^>]{1,4096}>/ig)
 if(frames?.length!==1)return
 const src=frames[0].match(/\ssrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i)
 let prefix,encoded=false
 if(src){
  let target
  try{target=http(new URL((src[1]||src[2]).replace(/&amp;/ig,'&'),page).href)}catch{return}
  if(!target||target.port||target.hash||target.href===http(page).href)return
  const args=[...target.searchParams]
  if(args.length!==1||args[0][1]!==film.url||!/^[\w-]{1,40}$/.test(args[0][0]))return
  prefix=githubEndpoint(target.origin+target.pathname+'?'+args[0][0]+'=')
  encoded=/%3a/i.test(target.search)
 }else prefix=templateFrame(html,page,film)
 if(!prefix||sources.some(s=>s.prefix===prefix)||directPrefix(prefix)!==prefix)return
 const target=http(prefix)
 if(target.port||target.pathname===http(page).pathname&&target.origin===http(page).origin)return
 return {item:{...item,prefix:prefix+(encoded?'{url}':''),type:'probe'},
  label:'内嵌播放器 · '+target.hostname,frame:true}
}
// Return independent, ordered configurations, never a list of temporary video URLs.
function inferResponse(item,raw,base){
 const text=raw.trim()
 if(!text)throw Error('解析站返回空内容，请检查接口地址')
 const asType=type=>{
  if(item.rule)throw Error('此网页流程只支持 {url}，请检查接口地址。')
  return {item:{...item,type},label:stationLabels[type]}
 }
 const mapped=(after,label)=>({
  item:{...item,type:'rule',rule:{version:1,method:'GET',after}},label
 })
 if(text.startsWith('<')||/^\s*(?:let|var|const)\s+raw\s*=/.test(text)){
  const title=text.match(/<title\b[^>]*>\s*([^<]{1,120})<\/title>/i)?.[1].trim()||''
  if(!/<(?:video|iframe)\b/i.test(text)){
   if(/站点创建成功/.test(title)&&/默认index\.html|本页面由系统自动生成/i.test(text))
    throw trialStop('站点仍是默认欢迎页，没有播放器')
   if(/^Redirecting\.*$/i.test(title)&&/\brouter\.parklogic\.com\b/i.test(text))
    throw trialStop('该域名已跳转到停放页面，没有播放器')
  }
  if(/^(?:未授权|授权失败|禁止访问|拒绝访问)$/.test(title)&&/未授权播放|域名未授权|授权已到期/.test(text))
   throw trialStop('解析站提示未授权播放')
  if(/后会无期|后会有期|停止服务|已停止运营|站点已关闭/.test(title)&&
     /不再相逢|再也不见|停止服务|已停止运营|永久关闭/.test(text)&&!/<(?:video|iframe)\b/i.test(text))
   throw trialStop('解析站显示停服公告')
  if(/搜索结果|^搜索\s*https?:/i.test(title)&&!/<(?:video|iframe)\b|\.m3u8\b|\.mp4\b/i.test(text))
   throw trialStop('返回的是搜索结果页，未发现播放器')
  const types=[]
  if(/data-player-page=/i.test(text)&&/data-video=/i.test(text))types.push('lx')
  if(/\/?api\.php\b/i.test(text)&&/\b(?:line_ticket|action=resolve)\b/i.test(text))types.push('937')
  if(htmlMedia(text,base))types.push('html')
  if(hasSmartPlayer(text,base))types.push('smart')
  types.push('probe')
  return types.map(asType)
 }
 let data,format='json'
 try{data=JSON.parse(text)}catch{data=text;format='text'}
 const candidates=[]
 if(data?.line_ticket&&Array.isArray(data.lines)&&/\/api\.php$/i.test(http(base).pathname)&&!item.rule)
  candidates.push(asType('937'))
 // Look at a bounded number of paths. Prefer actual media over thumbnails, links and metadata.
 const found=[]
 let budget=600
 function visit(value,path,depth){
  if(--budget<0||depth>9)return
  if(value&&typeof value==='object'){
   for(const key of Object.keys(value)){
    if(budget<=0)break
    if(/^[\w-]+$/.test(key))visit(value[key],path?path+'.'+key:key,depth+1)
   }
   return
  }
  if(typeof value!=='string'||!value||value.length>16384)return
  const field=path||'$'
  if(/(?:^|\.)(?:ads?|advert|poster|cover|logo|avatar|thumbnail|trailer|preview|subtitle|audio)(?:_?url)?(?:\.|$)/i.test(field))return
  const common=sharedResponses.get('json').template.stream.includes(field)
  const likely=common||!path||/(?:url|src|stream|play|video|media|link|file|m3u8|source)/i.test(field)
  const variants=[[],['decodeURIComponent'],['base64'],['base64','decodeURIComponent'],['decodeURIComponent','base64']]
  for(const transforms of variants){
   let link=value.trim()
   try{
    for(const op of transforms)link=ruleTransforms.get(op)(link)
   }catch{continue}
   if(!/^(?:https:\/\/|\/|\.\.?\/)/i.test(link)||/[\s\\]/.test(link))continue
   let url
   try{url=http(new URL(link,base).href)}catch{continue}
   if(url?.protocol!=='https:'||official(url.href)||/\.(?:webp|jpe?g|png|gif|svg|html?|css|js|vtt|srt|mp3|aac)$/i.test(url.pathname))continue
   const mediaPath=/\.(?:m3u8|mp4|webm|m4v|mov)$/i.test(url.pathname)
   if(!mediaPath&&!likely)continue
   const score=(mediaPath?100:0)+(common?20:0)+(likely?10:0)-depth
   found.push({field,transforms,score,url:url.href})
   break
  }
 }
 visit(data,'',0)
 const seen=new Set()
 const matches=found.sort((a,b)=>b.score-a.score).filter(({url})=>{
  if(seen.has(url))return false
  seen.add(url)
  return true
 })
 // The generic JSON handler picks the first field by its own priority. For
 // ambiguous responses pin each trial to one path so a backup can succeed.
 for(const {field,transforms,url} of matches.slice(0,20)){
  if(matches.length===1&&format==='json'&&!transforms.length&&media(data,base)===url){
   candidates.push({item,label:'通用 JSON · '+field})
  }else if(format==='text'&&!transforms.length){
   candidates.push(mapped('text','纯文本直链'))
  }else if(field==='data.url'&&transforms.join()==='base64'){
   candidates.push(mapped('encoded','data.url · Base64'))
  }else{
   const spec={stream:field,transforms:['trim',...transforms]}
   if(format==='text')spec.format='text'
   candidates.push(mapped(spec,[field,...transforms].join(' · ')))
  }
 }
 if(!candidates.length)throw Error('未识别到视频直链或已知协议，请检查解析地址或换片重试')
 return candidates
}

async function analyzeStation(item,film,signal){
 const known=!['json','rule'].includes(item.type)
 const choices=known?[{item,label:stationLabels[item.type]}]:[]
 // A resource search expects a title, not an appended video page.
 if(item.type==='resource')return choices
 const page=item.rule?ruleRequest(item.rule,item.prefix,film).url:join(item.prefix,film.url)
 const local=new AbortController()
 const abort=()=>local.abort()
 signal.addEventListener('abort',abort,{once:true})
 try{
  const raw=await limited(signal,16000,()=>request(page,null,true,local.signal,false,true))
  const input=known?{...item,type:'json'}:item
  for(const candidate of inferResponse(input,raw,page)){
   if(!known||candidate.item.type!==item.type)choices.push(candidate)
  }
  if(!known&&choices.some(choice=>choice.item.type==='probe')){
   const frame=trialFrame(raw,page,film,item)
   if(frame)choices.push(frame)
  }
  return choices
 }catch(e){
  if(signal.aborted)throw e
  // Native GETs do not follow redirects. Let the existing isolated player
  // handle navigation under its normal same-host HTTPS policy.
  const redirect=/^HTTP 30[12378](?: (.+))?$/.exec(e.message)
  if(redirect&&!item.rule&&item.type!=='probe'){
   if(redirect[1]&&!known){
    const alias=trialRedirect(redirect[1],page,film)
    if(alias)return [alias]
   }
   choices.push({item:{...item,type:'probe'},label:'网页播放器 · 跳转'})
  }
  if(!choices.length&&/^HTTP (?:401|403|410|429|451)$/.test(e.message))
   throw trialStop(e.message+({'HTTP 401':' · 需要登录','HTTP 403':' · 站点拒绝访问',
    'HTTP 410':' · 接口已下线','HTTP 429':' · 请求过于频繁，请稍后重试','HTTP 451':' · 内容受限'})[e.message])
  if(!choices.length)throw e
  // A recognized multi-step adapter may work even if a plain GET failed.
  return choices
 }finally{
  signal.removeEventListener('abort',abort)
  local.abort()
 }
}
