/* Each film/episode owns a session. Network results never modify another session. */
function limited(signal,ms,fn){
 return new Promise((resolve,reject)=>{
  if(signal.aborted)return reject(Error('已取消'))
  const cancel=()=>finish(reject,Error('已取消'))
  const timer=setTimeout(()=>finish(reject,Error('超时')),ms)
  function finish(cb,value){
   clearTimeout(timer);signal.removeEventListener('abort',cancel);cb(value)
  }
  signal.addEventListener('abort',cancel,{once:true})
  Promise.resolve().then(fn).then(v=>finish(resolve,v),e=>finish(reject,e))
 })
}
function workQueue(max,signal,preferred,early){
 // Hold up to two slots for the previous route and proven UHD stations.
 // Start the grace period only when another station has work ready.
 let grace=null,graceExpired=false,uhdReady=false
 function releaseEarly(){
  graceExpired=true
  clearTimeout(grace)
  early.clear()
  pump()
 }
 function capacity(){
  // A single slot can wait briefly for the original or first UHD station.
  if(max===1&&!graceExpired&&(preferred||(!uhdReady&&early.size)))return 0
  const held=Number(!!preferred)+early.size
  return Math.max(1,max-held)
 }
 let active=0,paused=false
 const jobs=[]
 function pump(){
  while(!signal.aborted&&jobs.length&&active<capacity()){
   // During the comparison window only the previous episode's route may still start.
   if(paused&&jobs[0].priority!==Infinity)return
   const {run}=jobs.shift()
   active++
   Promise.resolve().then(()=>run(signal)).finally(()=>{active--;pump()})
  }
 }
 signal.addEventListener('abort',()=>{jobs.length=0;clearTimeout(grace)},{once:true})
 function pause(){paused=true}
 function release(station){
  if(!station){
   preferred=null
   releaseEarly()
  }else if(station===preferred){
   preferred=null
   pump()
  }else if(early.delete(station)){
   uhdReady=true
   if(!early.size&&!preferred)clearTimeout(grace)
   pump()
  }
 }
 function add(run,priority){
  if((preferred||early.size)&&grace===null&&!graceExpired)grace=setTimeout(releaseEarly,2000)
  const index=jobs.findIndex(j=>j.priority<priority)
  jobs.splice(index<0?jobs.length:index,0,{run,priority})
  // Collect the full response before filling the available slots.
  if(jobs.length===1)Promise.resolve().then(pump)
 }
 function setLimit(value){
  max=value
  pump()
 }
 return {add,pause,release,setLimit}
}
function isHls(url){
 return /\.m3u8(?:[?#]|$)|action=.*manifest|\/[^/?]*-hls\.php(?:[?#]|$)/i.test(url)&&Hls.isSupported()
}
function pixels(meta){
 return meta.width*meta.height||0
}
// Use the same initial rendition for the probe and the player. Leave ABR enabled.
function startQualityHls(engine,resume=0){
 const levels=engine.levels
 let best=0
 for(let i=1;i<levels.length;i++){
  const diff=pixels(levels[i])-pixels(levels[best])
  if(diff>0||(!diff&&levels[i].bitrate>levels[best].bitrate))best=i
 }
 if(levels.length)engine.startLevel=best
 engine.startLoad(resume||-1)
}
function isHD(r){
 return r.state==='ok'&&r.meta.height>=1080
}
function bestRoute(routes){
 let best=null
 for(const r of routes){
  if(r.state!=='ok')continue
  const diff=best?(Number(isHD(r))-Number(isHD(best))||pixels(r.meta)-pixels(best.meta)):0
  if(!best||diff>0||(!diff&&r.elapsed<best.elapsed))best=r
 }
 return best
}
// A pending route ranks below any playable resolution and above failed routes.
function displayQuality(route){
 return route.state==='ok'?Math.max(1,pixels(route.meta)):route.state==='pending'?0:-1
}
function orderByQuality(container,items,quality,element){
 items.sort((a,b)=>quality(b)-quality(a))
 items.forEach((item,i)=>{
  const node=element(item),before=container.children[i]
  if(before!==node)container.insertBefore(node,before)
 })
}
function hlsError(d){
 const code=d.response?.code||d.networkDetails?.status
 return /timeout/i.test(d.details)?'超时':code>=400?'HTTP '+code:'加载失败'
}
function firstFrame(url,signal){
 return new Promise((resolve,reject)=>{
  if(signal.aborted)return reject(Error('已取消'))
  const test=document.createElement('video')
  test.preload='auto';test.muted=true;test.playsInline=true
  let engine,done=false
  const cancel=()=>end('已取消')
  const timer=setTimeout(()=>end('超时'),http(url)?.hostname.endsWith('.weiyun.com')?25000:10500)
  function end(error){
   if(done)return
   done=true
   const meta={width:test.videoWidth,height:test.videoHeight,duration:test.duration}
   clearTimeout(timer);signal.removeEventListener('abort',cancel)
   test.onerror=test.onloadeddata=test.oncanplay=null
   engine?.destroy();test.pause();test.removeAttribute('src');test.load()
   if(error)reject(Error(error))
   else resolve(meta)
  }
  signal.addEventListener('abort',cancel,{once:true})
  test.onerror=()=>end('加载失败')
  test.onloadeddata=test.oncanplay=()=>{if(test.readyState>=2&&test.videoWidth>0)end()}
  try{
   if(isHls(url)){
    engine=new Hls({maxBufferLength:1,maxMaxBufferLength:2,backBufferLength:0,autoStartLoad:false,enableWorker:false})
    engine.once(Hls.Events.MANIFEST_PARSED,()=>{if(!done)startQualityHls(engine)})
    engine.on(Hls.Events.ERROR,(_,d)=>{
     const code=d.response?.code||d.networkDetails?.status
     if(d.fatal||code>=400)end(hlsError(d))
    })
    engine.loadSource(url);engine.attachMedia(test)
   }else test.src=url
  }catch{end('不支持')}
 })
}
function shortError(e){
 const msg=String(e?.message||'失败')
 if(/超时|timeout|timed out|cancelled|canceled|HTTP (408|504|524)\b/i.test(msg))return '超时'
 return msg.match(/HTTP \d+/)?.[0]||(/不匹配|集数不符/.test(msg)?'集数不符':/未找到|没有该集/.test(msg)?'无匹配':/直链|播放地址/.test(msg)?'无直链':'不可用')
}
// Platform-specific first-frame samples. Hints only affect the pending queue.
const stationSamples={
 'v.qq.com':{
  'jx.lxyy.club':2160,'jx1.lxyy.club':2160,'jx.937937.online':1080,'aibox.eu.org':1080
 },
 'www.iqiyi.com':{
  'jx.lxyy.club':1080,'jx1.lxyy.club':1080,'jx.937937.online':1080,
  'jx.aidouer.net':1080,'jx.77flv.cc':1080,'art.txnp.cn':1080
 }
}
// Keep only recent interface and line measurements in memory.
const recentHeights=new Map()
function lineHeight(name){
 const label=String(name).toUpperCase()
 if(/8K|4320P/.test(label))return 4320
 if(/4K|2160P|UHD/.test(label))return 2160
 if(/2K|1440P/.test(label))return 1440
 const pixels=label.match(/(?:^|\D)(1080|720|576|540|480|360)(?!\d)/)
 return pixels?Number(pixels[1]):0
}
function stationProfile(station,platform){
 const key=JSON.stringify([platform,station.prefix])
 if(!recentHeights.has(key)){
  const sample=station.index>=0?stationSamples[platform]?.[http(station.prefix).hostname]:0
  if(recentHeights.size>=128)recentHeights.delete(recentHeights.keys().next().value)
  recentHeights.set(key,{highest:sample||0,lines:new Map()})
 }
 return recentHeights.get(key)
}
function probePriority(profile,id,name,primary){
 const known=profile.lines.get(id)||lineHeight(name)
 const estimate=known||(primary?profile.highest:Math.min(1080,profile.highest))
 // Compare resolution first, then prefer an explicit estimate and a proven station.
 return estimate*100000+(known?20000:0)+profile.highest*2+Number(primary)
}
function stationConfig(){
 const custom=config.custom||[]
 const removed=new Set(config.removed)
 const list=[]
 if(config.prefix&&!removed.has(config.prefix))list.push(custom.find(c=>c.prefix===config.prefix)||{prefix:config.prefix,type:config.type})
 if(config.parallel){
  for(const prefix of presets)if(prefix!==config.prefix&&!removed.has(prefix))list.push({prefix,type:'auto'})
  for(const item of custom)if(item.prefix!==config.prefix)list.push(item)
 }
 return list.map(c=>{
  const index=presets.indexOf(c.prefix)
  const station=sources[index]
  return {...c,index,kind:c.type==='json'?'json':station?.[2],name:c.name||station?.[0].split(' ·')[0]||http(c.prefix).hostname}
 })
}
function needsBrowser(s){
 return s.kind==='probe'
}
async function resolveStation(s,ctx,line,base){
 const {url,title,ep,explicit,cache,signal}=ctx
 const prior=base||cache.get(s.prefix)||{}
 const change=line?{line}:explicit&&prior.selected?.contentId?{episode:ep}:{}
 const task=requestFor(s,url,prior,change)
 // Never reuse the previous episode's URL after a catalogue-only episode change.
 if(explicit&&!line&&(task.lx||needsBrowser(s)||s.kind==='smart'))throw Error('集数不符')
 let d
 if(s.kind==='resource')d=await resourceSearch(title,ep,prior,signal)
 else if(s.kind==='smart')d=await smartRequest(url)
 else if(needsBrowser(s)){
  if(!official(url))throw Error('需要官网播放地址')
  d=await readMediaPage(task.url,signal)
 }
 else if(task.lx)d=await lxRequest(task.lx,line,signal)
 else{
  if(explicit&&!change.episode&&!line&&s.prefix===initial&&title){
   const byTitle=new URL(task.url)
   byTitle.searchParams.set('url',title+' 第'+ep+'集')
   task.url=byTitle.href
  }
  d=await request(task.url)
  if(signal.aborted)throw Error('已取消')
  if(s.prefix===initial&&d.status==='choose'&&title&&!line&&!explicit){
   const query=new URL(task.url)
   query.searchParams.set('url',title+' 第'+ep+'集')
   d=await request(query.href)
  }
 }
 if(d.error)throw Error(String(d.error))
 if(line&&d.provider&&String(d.provider)!==String(line))throw Error('返回线路不匹配')
 const expected=ctx.knownEpisode?ep:base?.selected_episode
 if(expected!=null&&d.selected_episode!=null&&Number(d.selected_episode)!==Number(expected)&&d.episode_options?.length>1)throw Error('集数不符')
 if(explicit&&!line&&s.kind!=='resource'&&d.selected_episode==null)throw Error('集数不符')
 const stream=media(d,task.url||task.lx)
 if(!stream&&(!d.line_ticket||!d.lines?.length||line))throw Error('无直链')
 return {d,stream}
}
function makeSession(ctx){
 const {signal}=ctx
 const providers=stationConfig()
 const groups=[],routes=[],checks=new Map()
 const platform=http(ctx.url)?.hostname
 const preferred=providers.find(s=>s.prefix===ctx.preferred?.prefix)
 for(const s of providers)s.profile=stationProfile(s,platform)
 const early=providers.filter(s=>s!==preferred&&s.profile.highest>=2160)
  .sort((a,b)=>b.profile.highest-a.profile.highest).slice(0,preferred?1:2)
 const unfinished=new Set(providers)
 const failed=[]
 let detection,probeQueue,limit=validProbeLimit(config.probeLimit)
 let active=null,position=ctx.resume||0,selectionTimer=null,lowTimer=null
 // Probes can stop without aborting playback or discarding verified fallback routes.
 function startDetection(first){
  detection=new AbortController()
  probeQueue=workQueue(limit,detection.signal,first?preferred:null,new Set(first?early:[]))
  for(const r of routes){
   if(r.state!=='pending')continue
   r.label='待检测';paint(r)
   probeQueue.add(r.test,r.priority)
  }
  for(const station of unfinished)void checkStation(station,detection.signal)
 }
 function stopDetection(){
  detection.abort()
  for(const r of routes){
   if(r.state==='pending'&&r.stream&&!routes.some(v=>v.stream===r.stream&&v.state!=='pending'))checks.delete(r.stream)
  }
 }
 function cancelSelection(){
  clearTimeout(selectionTimer);clearTimeout(lowTimer)
  selectionTimer=lowTimer=null
 }
 signal.addEventListener('abort',()=>{cancelSelection();detection?.abort()},{once:true})
 function selectBest(){
  cancelSelection()
  if(signal.aborted||active)return
  const best=bestRoute(routes)
  if(best)choose(best)
 }
 const groupList=$('groups')
 groupList.replaceChildren();$('unavailable').replaceChildren()
 function refresh(){
  if(signal.aborted)return
  const count=new Set(routes.filter(r=>r.state==='ok').map(r=>r.stream)).size
  const busy=routes.filter(r=>r.state==='pending').length
  const hd=routes.some(isHD)
  if(hd&&!detection.signal.aborted){
   probeQueue.pause()
   if(active)stopDetection()
  }else if(!hd&&detection.signal.aborted)startDetection(false)
  const stopped=detection.signal.aborted
  const pending=unfinished.size
  const visible=g=>!stopped||g.routes.some(r=>r.state!=='pending')
  const summary=groups.filter(visible).length+' / '+providers.length+' 站有结果 · '+count+' 条直链可用'
  $('progress').textContent=summary+(stopped?' · 已找到高清，检测完成':
   (pending?' · '+pending+' 站解析中':'')+(busy?' · '+busy+' 条待测或检测中':pending?'':' · 检测完成'))
  $('unavailable').textContent=failed.length?'未取得线路：'+failed.join('、'):''
  for(const g of groups){
   g.node.hidden=!visible(g)
   for(const r of g.routes)r.button.hidden=stopped&&r.state==='pending'
   orderByQuality(g.grid,g.routes,displayQuality,r=>r.button)
   g.quality=g.routes.length?displayQuality(g.routes[0]):-1
   const best=bestRoute(g.routes)
   const highest=best?'最高 '+best.meta.height+'P · ':''
   const shown=g.routes.filter(r=>!r.button.hidden)
   g.summary.textContent=highest+shown.filter(r=>r.state==='ok').length+' / '+shown.length+' 可用'
   g.button.disabled=!best||active===best
   g.button.title=best?'使用该站画质最高的可用直链':g.quality===0?'检测中':'无可用直链'
   g.button.onclick=()=>{if(best)choose(best)}
   g.node.classList.toggle('current',active?.group===g)
  }
  orderByQuality(groupList,groups,g=>g.quality,g=>g.node)
  if(active)return
  if(!pending&&!busy){
   if(count)selectBest()
   else if(!providers.length)fail('暂无解析站，请在设置中恢复内置站或添加自定义站')
   else fail('没有可播放的直链，请重新检测或更换影片')
  }else if(hd&&selectionTimer===null){
   $('message').textContent='已找到高清线路，正在比较画质…'
   selectionTimer=setTimeout(selectBest,2000)
  }else if(count&&!hd&&lowTimer===null){
   $('message').textContent='已有可用线路，正在寻找 1080P 及以上画质…'
   lowTimer=setTimeout(selectBest,8000)
  }
 }
 // Keep timed-out streams in the session so duplicate URLs cannot be retried.
 function markFailed(r,reason){
  if(r.state==='bad')return
  r.state='bad';r.label=reason
  if(reason!=='超时')return paint(r)
  const g=r.group
  g.grid.removeChild(r.button)
  g.routes.splice(g.routes.indexOf(r),1)
  if(!g.routes.length){
   groupList.removeChild(g.node)
   groups.splice(groups.indexOf(g),1)
  }
 }
 function paint(r){
  const current=active===r
  r.button.disabled=r.state!=='ok'
  r.button.className='route '+(current?'playing':r.state)
  r.button.setAttribute('aria-pressed',String(current))
  r.status.textContent=r.state==='ok'?(current?'播放中':'可用')+' · '+r.meta.height+'P':r.label
  r.button.title=r.meta?r.meta.width+' × '+r.meta.height+' · '+Math.round(r.meta.duration/60)+' 分钟 · '+r.time:r.label
 }
 function choose(r){
  if(signal.aborted||r===active||r.state!=='ok')return
  cancelSelection()
  const old=active
  if(old)position=(typeof casting!=='undefined'&&casting?.position())||$('video').currentTime||position
  active=r
  ctx.onRoute?.({prefix:r.group.station.prefix,id:r.id})
  if(old)paint(old)
  paint(r)
  data=r.result
  $('title').textContent=series[selected]?.title||data.playback_title||data.title||data.selected?.title||nameHint||'视频播放'
  $('hint').textContent=r.group.name+' · '+r.name+' · '+r.meta.width+' × '+r.meta.height
  controls(data)
  refresh()
  probeQueue.release()
  const resume=position>0&&position<r.meta.duration-2?position:0
  play(r.stream,resume,error=>{
   if(signal.aborted||active!==r)return
   position=$('video').currentTime||position
   active=null
   ctx.onRoute?.(null)
   for(const item of routes){
    if(item.stream!==r.stream)continue
    markFailed(item,shortError(error)==='超时'?'超时':'播放失败')
   }
   clearPlayer()
   const other=bestRoute(routes)
   if(other)choose(other)
   else $('message').textContent='当前线路播放失败，正在寻找备用线路…'
   refresh()
  },r.meta.duration)
 }
 function addRoute(g,line,primary){
  const button=el('button'),status=el('small')
  const name=line.name||'默认线路'
  const id=String(line.id??'')
  const original=g.station===preferred&&id===ctx.preferred.id
  const priority=original?Infinity:probePriority(g.profile,id,name,primary)
  const r={id,name,group:g,button,status,state:'pending',label:'待检测'}
  g.routes.push(r);routes.push(r)
  button.append(el('span',name),status)
  button.onclick=()=>choose(r);g.grid.append(button);paint(r)
  r.priority=priority
  r.test=async signal=>{
   if(signal.aborted||(!original&&routes.some(isHD)))return
   r.label='检测中';paint(r)
   const start=performance.now()
   try{
    const result=primary?g.initial:await limited(signal,10000,()=>resolveStation(g.station,{...ctx,signal},line.id,g.initial.d))
    if(signal.aborted||(!original&&routes.some(isHD)))return
    if(!result.stream)throw Error('无直链')
    r.stream=result.stream;r.result=result.d
    if(!checks.has(r.stream))checks.set(r.stream,firstFrame(r.stream,signal)
     .then(meta=>({meta,elapsed:performance.now()-start})))
    const probe=await checks.get(r.stream)
    if(signal.aborted)return
    const failedRoute=routes.find(item=>item.stream===r.stream&&item.state==='bad')
    if(failedRoute)throw Error(failedRoute.label)
    r.meta=probe.meta
    const profile=g.profile
    if(profile.lines.size>=128&&!profile.lines.has(id))profile.lines.delete(profile.lines.keys().next().value)
    profile.lines.set(id,r.meta.height)
    profile.highest=Math.max(profile.highest,r.meta.height)
    r.elapsed=probe.elapsed
    r.time=r.elapsed<100?'<0.1s':(r.elapsed/1000).toFixed(1)+'s'
    r.state='ok'
   }catch(e){
    if(!signal.aborted){markFailed(r,shortError(e));refresh()}
    return
   }
   if(original&&!active)choose(r)
   else{paint(r);refresh()}
  }
  probeQueue.add(r.test,priority)
 }
 function addGroup(station,initial){
  const node=el('section',null,'station')
  const header=el('div',null,'station-head')
  const summary=el('small'),button=el('button',station.name),grid=el('div',null,'route-grid')
  const heading=el('h3')
  heading.append(button)
  header.append(heading,summary);node.append(header,grid)
  const g={station,initial,node,summary,button,grid,name:station.name,routes:[],profile:station.profile}
  groups.push(g);groupList.append(node)
  const d=initial.d
  ctx.cache.set(station.prefix,d)
  if(active&&!series.length)controls(data)
  const lines=d.line_ticket&&Array.isArray(d.lines)?d.lines.filter(l=>l?.id&&l.name):[]
  const primary=lines.find(l=>String(l.id)===String(d.provider))
  if(initial.stream&&!primary)addRoute(g,{name:'默认线路',id:d.provider},true)
  for(const l of lines)addRoute(g,l,!!initial.stream&&l===primary)
 }
 async function checkStation(s,signal){
  if(signal.aborted)return
  try{
   const result=await limited(signal,needsBrowser(s)?21500:16000,()=>resolveStation(s,{...ctx,signal}))
   if(!signal.aborted)addGroup(s,result)
  }catch(e){
   if(signal.aborted)return
   const reason=shortError(e)
   if(reason!=='超时')failed.push(s.name+'（'+reason+'）')
  }
  finally{
   if(!signal.aborted){
    unfinished.delete(s)
    probeQueue.release(s)
    refresh()
   }
  }
 }
 startDetection(true)
 refresh()
 return value=>{
  limit=validProbeLimit(value)
  probeQueue.setLimit(limit)
 }
}
