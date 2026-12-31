// Hooks are bundled code. Only the station's own request and episode are visible.
function stationSteps(station,ctx,line){
 const info=Object.freeze({url:ctx.url,title:ctx.title,ep:ctx.ep,line,signal:ctx.signal})
 function check(){
  if(ctx.signal?.aborted)throw Error('已取消')
 }
 function prepare(step,url,post=null,raw=false){
  check()
  const input={url,post,raw}
  const hook=station.before?.[step]
  const task=hook?hook(input,info):input
  if(http(task?.url)?.protocol!=='https:')throw Error('解析站地址无效')
  return task
 }
 function sendStep(step,url,post,raw){
  const task=prepare(step,url,post,raw)
  return request(task.url,task.post,task.raw,ctx.signal)
 }
 function decode(step,raw,defaultDecoder=value=>value){
  check()
  const decoder=station.after?.[step]??defaultDecoder
  const value=decoder(raw,info)
  if(typeof value?.then==='function')throw Error('响应处理应为同步函数')
  return value
 }
 return {sendStep,decode,prepare}
}
async function resourceSearch({station,ctx,prior,decode,sendStep}){
 const {title:name,ep}=ctx
 if(!name)throw Error('本站需要片名，请从推荐卡片进入')
 let entries=!ctx.retest&&prior.state?.resourceName===name?prior.episode_options:null
 if(!entries){
  const j=await sendStep('search',station.prefix+encodeURIComponent(name))
  const id=decode('search',j,readResourceId)
  const base=http(station.prefix).hostname==='wsyzy.cc'?'https://api.wsyzy.net':station.prefix
  const detail=new URL('/api.php/provide/vod/?ac=detail&ids='+encodeURIComponent(id),base)
  const details=await sendStep('detail',detail.href)
  entries=decode('detail',details,readResourceList)
 }
 const item=entries[ep-1]
 if(!item)throw Error('本站没有该集')
 return {d:{playback_title:name+' '+item.label,stream_url:item.url,episode_options:entries,selected_episode:ep},state:{resourceName:name}}
}
async function smartRequest({station,ctx,decode,sendStep}){
 const inner=new URL('/jx/',station.prefix)
 inner.searchParams.set('url',ctx.url)
 const html=await sendStep('page',inner.href,null,true)
 return {d:decode('page',html,readSmartPage)}
}
async function lxRequest({page,line,prior,decode,sendStep}){
 const text=await sendStep('page',page,null,true)
 const params=decode('page',text,readLXPage)
 const browser=prior.state?.browser||Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
 const body={...params,browser,interface:line||'',excluded:[],caller:page}
 const response=await sendStep('result',new URL('/public.php',page).href,body)
 const d=decode('result',response,readLXResult)
 return {d,lines:d.lines,state:{browser}}
}
function request937(prefix,ctx,prior,line){
 const endpoint=new URL('/api.php',prefix)
 const {url,ep,title,explicit}=ctx
 if(line){
  const ticket=prior.state?.ticket
  if(!ticket)throw Error('线路信息已过期，请重试')
  endpoint.search=new URLSearchParams({action:'line',ticket,provider:line})
 }else{
  const q=new URLSearchParams({action:'resolve',url})
  if(explicit&&prior.selected?.contentId){
   q.set('content_id',prior.selected.contentId)
   q.set('episode',ep)
  }else if(explicit&&title)q.set('url',title+' 第'+ep+'集')
  endpoint.search=q
 }
 return endpoint.href
}
async function resolve937({station,ctx,prior,line,decode,sendStep}){
 const {signal,title,ep,explicit}=ctx
 const base=request937(station.prefix,ctx,prior,line)
 const step=line?'line':'result'
 let result=decode(step,await sendStep(step,base),read937Result)
 if(signal?.aborted)throw Error('已取消')
 if(!line&&!explicit&&title&&result.d?.status==='choose'){
  const query=new URL(base)
  query.searchParams.set('url',title+' 第'+ep+'集')
  result=decode('retry',await sendStep('retry',query.href),read937Result)
 }
 return {...result,base}
}

// Trusted adapters own their wire protocol. Only registered names can be selected.
const resolverPlugins=new Map([
 ['937',{episodes:true,resolve:resolve937}],
 ['lx',{resolve:args=>lxRequest(args)}],
 ['resource',{episodes:true,resolve:resourceSearch}],
 ['smart',{resolve:smartRequest}],
 ['html',{async resolve({page,sendStep}){
  const stream_url=htmlMedia(await sendStep('page',page,null,true),page)
  if(!stream_url)throw Error('未取得直链')
  return {d:{stream_url}}
 }}],
 ['probe',{browser:true,async resolve({page,ctx,decode,prepare}){
  if(!official(ctx.url))throw Error('需要官网播放地址')
  return {d:decode('media',await readMediaPage(prepare('media',page).url,ctx.signal))}
 }}],
 ['json',{episodes:true,async resolve({page,sendStep,decode}){
  return {d:decode('result',await sendStep('result',page))}
 }}],
 ['rule',{episodes:true,resolve:resolveRule}]
])
function needsBrowser(station){
 return !!resolverPlugins.get(station.kind)?.browser
}
function routeChoices(lines,provider,stream){
 const choices=new Map()
 if(Array.isArray(lines))for(const item of lines){
  const id=String(item?.id??'').trim()
  if(!id||choices.has(id))continue
  choices.set(id,{id,name:String(item.name||id),primary:!!stream&&provider===id})
 }
 const result=[...choices.values()]
 if(stream&&!choices.has(provider))result.unshift({id:provider,name:'默认线路',primary:true})
 return result
}
function normalizeResolution(reply,page,ctx,line,base){
 const raw=reply.d
 if(raw?.error)throw Error(String(raw.error))
 if(!raw||typeof raw!=='object')throw Error('无直链')
 const provider=String(raw.provider??'')
 if(line&&provider&&provider!==String(line))throw Error('返回线路不匹配')
 const entries=Array.isArray(raw.episode_options)&&raw.episode_options.length?raw.episode_options:
  Array.isArray(raw.episodes_available)?raw.episodes_available.map(episode=>({episode})):[]
 const expected=ctx.knownEpisode||ctx.explicit?ctx.ep:base?.selected_episode
 if(expected!=null&&raw.selected_episode!=null&&Number(raw.selected_episode)!==Number(expected)&&
    (ctx.explicit||entries.length>1||base?.episode_options?.length>1))throw Error('集数不符')
 if(ctx.explicit&&!line&&raw.selected_episode==null)throw Error('集数不符')
 const stream=media(raw,reply.base||page)
 const choices=routeChoices(line?[]:reply.lines,provider,stream)
 if(!choices.length)throw Error('无直链')
 // A line response may omit the catalogue. Keep metadata, never reuse a previous URL.
 const d={
  playback_title:raw.playback_title||raw.title||raw.selected?.title||base?.playback_title,
  selected:{contentId:raw.selected?.contentId??base?.selected?.contentId},
  selected_episode:raw.selected_episode??base?.selected_episode,
  episode_options:entries.length?entries:base?.episode_options||[],
  state:reply.state
 }
 return {d,stream,choices}
}
async function resolveStation(station,ctx,line,base){
 const plugin=resolverPlugins.get(station.kind)
 if(!plugin)throw Error('未知解析类型')
 if(ctx.signal?.aborted)throw Error('已取消')
 if(ctx.explicit&&!line&&!plugin.episodes)throw Error('集数不符')
 const prior=base||ctx.cache.get(station.prefix)||{}
 if(prior.stationPrefix&&prior.stationPrefix!==station.prefix)throw Error('线路不匹配')
 const page=join(station.prefix,ctx.url)
 if(http(page)?.protocol!=='https:')throw Error('解析站地址无效')
 const {url,title,ep,knownEpisode,explicit,retest,signal}=ctx
 const input=Object.freeze({url,title,ep,knownEpisode,explicit,retest,signal})
 const steps=stationSteps(station,input,line)
 const reply=await plugin.resolve({station,ctx:input,line,prior,page,...steps})
 if(ctx.signal?.aborted)throw Error('已取消')
 const result=normalizeResolution(reply,page,ctx,line,base)
 result.d.stationPrefix=station.prefix
 return result
}
// A timeout must cancel only this station's native request, including later steps.
function resolveTimed(station,ctx,ms,line,base){
 const local=new AbortController()
 return limited(ctx.signal,ms,()=>resolveStation(station,{...ctx,signal:local.signal},line,base))
  .finally(()=>local.abort())
}
