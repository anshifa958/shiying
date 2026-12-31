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
  const types=[]
  if(/data-player-page=/i.test(text)&&/data-video=/i.test(text))types.push('lx')
  if(/\/?api\.php\b/i.test(text)&&/\b(?:line_ticket|action=resolve)\b/i.test(text))types.push('937')
  if(smartMedia(text))types.push('html')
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
  const raw=await limited(signal,16000,()=>request(page,null,true,local.signal))
  const input=known?{...item,type:'json'}:item
  for(const candidate of inferResponse(input,raw,page)){
   if(!known||candidate.item.type!==item.type)choices.push(candidate)
  }
  return choices
 }catch(e){
  if(signal.aborted||!known)throw e
  // A recognized multi-step adapter may work even if a plain GET failed.
  return choices
 }finally{
  signal.removeEventListener('abort',abort)
  local.abort()
 }
}
