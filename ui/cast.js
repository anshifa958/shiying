'use strict'
// Only the Android app exposes supportsCast. Never send a blob: URL to a renderer.
function bindCast(){
 const v=$('video'),screen=$('screen'),dialog=$('castDialog'),button=$('castButton')
 const range=$('castRange'),toggle=$('castToggle'),status=$('castStatus')
 const full=$('castFull'),remote=$('castRemote'),change=$('castChange')
 const auto=remote.querySelector('.auto-next'),options=remote.querySelector('.cast-options')
 const settings=remote.querySelector('.cast-settings')
 let scanId=0
 let token=0,media='',phase='idle',position=0,paused=false,dragging=false
 let ended=false,entries=[],current=-1,queued,previousQueue,lookup,metadata
 const failed=new Set()
 const active=()=>phase==='starting'||phase==='remote'||phase==='switching'
 function clock(n){
  const s=Math.max(0,Math.floor(n)||0)
  return (s>=3600?Math.floor(s/3600)+':':'')+String(Math.floor(s/60)%60).padStart(2,'0')+':'+String(s%60).padStart(2,'0')
 }
 function renderTime(at){
  $('castTime').textContent=clock(at)
  $('castRemaining').textContent=+range.max?clock(range.max-at):'--:--'
  range.style.setProperty('--cast-progress',(+range.max?at/range.max*100:0)+'%')
 }
 function progress(at){
  position=at
  watchHistory.remote(at,+range.max)
  if(!dragging){
   range.value=at
   renderTime(at)
  }
 }
 function disconnect(){
  cancelLookup();metadata?.abort();failed.clear()
  if(token)send('castStop','',null,token)
  token=0
  phase='idle'
  closePicker()
  collapse()
  $('castRemote').hidden=true
  screen.classList.remove('casting')
 }
 function closePicker(){
  if(!dialog.open)return false
  if(scanId)send('castCancelScan','',null,scanId)
  scanId=0
  dialog.close()
  return true
 }
 function collapse(){
  if(!full.open)return false
  full.close()
  options.insertBefore(auto,$('castMore'))
  screen.append(remote)
  heading()
  return true
 }
 function heading(){
  $('castHeading').textContent=full.open?$('title').textContent:$('castName').textContent
  $('castBack').setAttribute('aria-label',full.open?'收起投屏控制':'返回')
 }
 $('castMore').onclick=()=>{
  settings.prepend(auto)
  full.append(remote)
  full.showModal()
  heading()
 }
 full.oncancel=e=>{e.preventDefault();collapse()}
 $('castBack').onclick=()=>{if(!collapse())window.back()}
 function scan(){
  if(scanId)send('castCancelScan','',null,scanId)
  scanId=++serial
  $('castTitle').textContent=active()?'换设备':'投屏'
  $('castLoading').classList.add('scanning')
  $('castList').replaceChildren()
  $('castScanStatus').textContent='正在查找电视，请确认手机和电视连接同一 Wi-Fi'
  send('castScan','',null,scanId)
 }
 button.onclick=change.onclick=()=>{
  playerUI.closeMenu()
  dialog.showModal()
  scan()
 }
 $('castRefresh').onclick=scan
 $('castClose').onclick=closePicker
 dialog.oncancel=e=>{e.preventDefault();closePicker()}
 function resumeLocal(message,playHere=false){
  const url=media,at=ended?0:position
  disconnect()
  if(message)toast(message)
  if(!url)return
  const resume=()=>{
   if(media!==url||active())return
   play(url,at,()=>resolveVideo({episode:requestedEpisode,preferred:lastRoute,resume:at}))
  }
  if(playHere&&!ended&&window.Native?.isForeground?.()!==false){resume();return}
  // A notification stop, failed connection or takeover must never start phone audio.
  const button=el('button','在手机上继续播放','primary')
  button.onclick=resume
  $('message').replaceChildren(button)
  button.style.pointerEvents='auto'
 }
 function flags(index=current){
  return {previous:index>0,hasNext:index>=0&&index+1<entries.length,auto:$('castAutoNext').checked}
 }
 // The foreground service keeps only enough catalogue data to rebuild the controls.
 function snapshot(index=current,route=lastRoute,result=data){
  const episodes=entries.map(({episode,label})=>({episode,label}))
  const pages=series.map(({url,title})=>({url,title}))
  const selected=result.selected?.contentId||stationCache.get(route?.prefix)?.selected?.contentId
  return {index,route,selected,episodes,pages,source,nameHint,coverHint}
 }
 function syncOptions(){
  if(phase!=='remote')return
  if(!flags().auto)cancelLookup()
  send('castOptions','',flags(),token)
 }
 $('castAutoNext').addEventListener('change',syncOptions)
 function duration(seconds){
  const n=Number.isFinite(seconds)&&seconds>0?seconds:0
  range.max=n
  $('castDuration').textContent=n?clock(n):'--:--'
  range.disabled=!n||phase!=='remote'
 }
 function start(index,at=Math.floor(v.currentTime),length=v.duration,adopt=0){
  const switching=phase==='switching'
  cancelLookup()
  metadata?.abort()
  dialog.close()
  phase='starting'
  dragging=ended=paused=false
  clearTimeout(waitTimer)
  playerUI.restoreLevels()
  v.onended=null
  v.pause()
  hls?.stopLoad()
  $('castRemote').hidden=false
  heading()
  screen.classList.add('casting')
  toggle.disabled=range.disabled=change.disabled=true
  renderState('连接中')
  status.textContent='正在连接电视…'
  duration(length)
  progress(at)
  const body={title:$('title').textContent,position,hls:isHls(media),duration:+range.max,context:snapshot(),...flags()}
  if(adopt)token=adopt
  else if(switching){
   const old=token
   body.next=token=++serial
   send('castSwitch',media,body,old)
  }else send('castStart',media,{...body,index},token)
 }
 function cancelLookup(keepQueue=false){
  lookup?.abort()
  lookup=null
  if(!keepQueue)queued=previousQueue=null
 }
 function target(index){
  const item=entries[index],explicit=!series.length&&item!=null
  return {index,url:series[index]?.url||source,ep:series.length?index+1:item?.episode??requestedEpisode??data.selected_episode??1,
   explicit,knownEpisode:!!item,title:nameHint,cache:stationCache}
 }
 async function resolve(index,prepare=false,retry=false,stall=false){
  const ctx=target(index)
  if(!prepare)switching()
  cancelLookup(prepare)
  const task=lookup=new AbortController(),signal=task.signal
  const excluded=new Set(retry?failed:[])
  if(media)excluded.add(media)
  try{
   const result=await limited(signal,45000,()=>resolveCastRoute({...ctx,signal},lastRoute,excluded))
   if(signal.aborted||lookup!==task||!active())return
   const {d,stream}=result
   const title=series[index]?.title||d.playback_title||d.title||d.selected?.title||nameHint||'拾映'
   const item={...result,ctx,title}
   if(prepare){
    if(!flags().auto||phase!=='remote')return
    previousQueue=queued
    queued={...item,id:++serial}
    send('castQueue',stream,{title,hls:isHls(stream),duration:item.duration,next:queued.id,
     context:snapshot(index,item.route,d),...flags(index)},token)
   }else install(item,retry)
  }catch{
   if(signal.aborted||lookup!==task)return
   if(prepare){send('castPrepareFailed','',null,token);return}
   if(stall)keepCurrent()
   else resumeLocal('未找到可投屏的备用线路，请重新检测')
  }finally{task.abort();if(lookup===task)lookup=null}
 }
 function install(item,retry=false,adopt=0,at=retry?position:0){
  const {ctx,d,stream,route,station,title}=item
  phase='switching'
  if(!retry)failed.clear()
  stop(true)
  if(series.length)selected=ctx.index
  source=ctx.url
  requestedEpisode=ctx.explicit?ctx.ep:null
  data=d;lastRoute=route
  // A line-only reply can omit the catalogue returned by the previous request.
  if(!series.length&&!d.episode_options?.length&&!d.episodes_available?.length&&entries.length)
   data={...d,episode_options:entries}
  stationCache.set(route.prefix,data)
  $('title').textContent=title
  $('hint').textContent=station+' · 电视直接播放'
  $('groups').replaceChildren()
  $('progress').textContent='投屏线路 · '+station
  $('unavailable').textContent=''
  watchHistory.prepare({url:source,name:nameHint,img:coverHint,requested:requestedEpisode,
   episode:series.length?selected+1:requestedEpisode})
  controls(data)
  media=stream
  button.hidden=false
  start(null,at,item.duration,adopt)
 }
 window.restoreCast=(id,name,url,body,at,total,isPaused,auto,nextUrl,next)=>{
  if(active()||!body.context?.route)return
  serial=Math.max(serial,id,next?.next||0)
  const saved=body.context
  series=saved.pages;entries=saved.episodes;source=saved.source
  nameHint=saved.nameHint;coverHint=saved.coverHint
  $('castName').textContent=name
  $('castAutoNext').checked=auto
  function restore(stream,info){
   const {index,route,selected}=info.context
   const ctx=target(index)
   const d={selected_episode:ctx.ep,selected:{contentId:selected},episode_options:entries}
   const station=stationConfig().find(s=>s.prefix===route.prefix)?.name||'投屏'
   return {ctx,route,d,station,stream,title:info.title,duration:info.duration,id:info.next}
  }
  view('player')
  install({...restore(url,body),duration:total},false,id,at)
  if(auto&&nextUrl&&next?.context)queued=restore(nextUrl,next)
  window.castEvent(id,'started','')
  state(isPaused?'PAUSED_PLAYBACK':'PLAYING')
 }
 function choose(index){
  if(!active()||phase==='switching'||!entries[index])return
  if(index===current+1&&queued){switching();install(queued);return}
  resolve(index)
 }
 function replace(url,at,length){
  switching()
  failed.clear()
  watchHistory.detach()
  media=url
  start(null,at,length)
 }
 function keepCurrent(){
  phase='remote'
  toggle.disabled=change.disabled=false
  range.disabled=!(+range.max)
  send('castKeep','',null,token)
  status.textContent='暂无备用线路，继续等待电视恢复'
 }
 function retry(reason,stall){
  failed.add(media)
  if(failed.size>=3)return stall?keepCurrent():resumeLocal(reason+'，已停止重试')
  resolve(current,false,true,stall)
  status.textContent=reason+'，正在切换线路…'
 }
 function renderState(label){
  $('castMode').textContent=label
  toggle.setAttribute('aria-label',paused?'继续播放':'暂停')
  toggle.querySelector('path').setAttribute('d',paused?'M7 4v24l20-12z':'M8 5v22M24 5v22')
  toggle.classList.toggle('paused',paused)
 }
 function state(value){
  paused=value.startsWith('PAUSED')
  renderState(paused?'已暂停':value==='PLAYING'?'播放中':'缓冲中')
  status.textContent=paused||value==='PLAYING'?'':'正在缓冲…'
 }
 function poll(payload){
  const [value,seconds,matched,total]=payload.split('|')
  if(+total>0&&+total!==+range.max){metadata?.abort();duration(+total)}
  if(value==='STOPPED'||value==='NO_MEDIA_PRESENT')return
  state(value)
  if(+seconds>=0)progress(+seconds)
  if(value==='PLAYING'){
   watchHistory.playing(true)
   if(+seconds<0||matched!=='true')status.textContent='正在投屏 · 无法确认片尾'
  }
 }
 function finish(complete){
  ended=complete
  if(complete&&+range.max)progress(+range.max)
  status.textContent=ended?'本集播放完毕':'电视已停止播放'
  renderState(ended?'已播完':'已停止')
  toggle.disabled=range.disabled=true
 }
 window.castEvent=(id,type,text)=>{
  if(scanId&&id===scanId&&['device','done','scanError'].includes(type)){
   const list=$('castList')
   if(type==='device'){
    const [name,host,current]=text.split('\n')
    const item=$('castDevice').content.firstElementChild.cloneNode(true),index=list.children.length
    item.querySelector('strong').textContent=name
    item.disabled=current==='true'
    item.querySelector('small').textContent=item.disabled?'正在投屏':host||'DLNA'
    item.onclick=()=>{
     const at=active()&&!ended?position:Math.floor(v.currentTime)
     $('castName').textContent=name
     token=scanId
     scanId=0
     start(index,at,+range.max&&active()?+range.max:v.duration)
    }
    list.append(item)
    $('castScanStatus').textContent='选择设备，按当前播放进度投屏'
   }else{
    $('castLoading').classList.remove('scanning')
    if(!list.children.length)$('castScanStatus').textContent=type==='scanError'?text:'未发现设备，请在电视上开启 DLNA 后重新搜索'
   }
   return
  }
  if(!token||id!==token)return
  if(type==='closed'||type==='error'||type==='taken')return resumeLocal(text)
  if(type==='warning'){status.textContent=text;return}
  if(type==='retry'||type==='stall')return retry(text,type==='stall')
  if(phase==='switching')return
  if(type==='started'){
   phase='remote'
   toggle.disabled=change.disabled=false
   range.disabled=!(+range.max)
   status.textContent=text||'等待电视播放…'
   syncOptions()
   // A receiver may omit TrackDuration. This optional probe never gates TV playback.
   if(!+range.max){
    const task=metadata=new AbortController()
    firstFrame(media,task.signal).then(meta=>{
     if(!task.signal.aborted&&token===id&&Number.isFinite(meta.duration)&&meta.duration>0){
      duration(meta.duration)
      send('castDuration','',Math.round(meta.duration),id)
     }
    }).catch(()=>{})
   }
  }else if(phase==='remote'){
   if(type==='poll')poll(text)
   if(type==='state')state(text)
   if(type==='unavailable'){
    renderState('重连中')
    status.textContent='暂时无法读取电视进度，正在重试…'
   }
   if(type==='prepare'&&flags().auto&&flags().hasNext)resolve(current+1,true)
   if(type==='advanced'){
    finish(true)
    const item=queued?.id===+text?queued:previousQueue
    if(item?.id!==+text){send('castStop','',null,+text);return resumeLocal('投屏队列已变更')}
    install(item,false,+text)
   }
   if(type==='advance'){
    finish(true)
    if(flags().auto&&flags().hasNext)resolve(current+1)
    else resumeLocal()
   }
   if(type==='complete'||type==='stopped')finish(type==='complete')
   if(type==='next'||type==='previous')choose(current+(type==='next'?1:-1))
  }
 }
 toggle.onclick=()=>send(paused?'castPlay':'castPause','',null,token)
 range.oninput=()=>{dragging=true;renderTime(Number(range.value))}
 range.onchange=()=>{
  dragging=false
  send('castSeek','',Number(range.value),token)
 }
 range.onpointercancel=()=>{dragging=false}
 function jump(by){
  if(range.disabled)return
  range.value=Math.max(0,Math.min(range.max-1,position+by))
  renderTime(Number(range.value))
  range.onchange()
 }
 $('castForward').onclick=()=>jump(10)
 $('castRewind').onclick=()=>jump(-10)
 function episodes(list,index){
  entries=list;current=index
  syncOptions()
  $('castPrev').hidden=$('castNext').hidden=$('pick').hidden
  $('castPrev').disabled=$('prev').hidden
  $('castNext').disabled=$('next').hidden
 }
 $('castPrev').onclick=()=>$('prev').click()
 $('castNext').onclick=()=>$('next').click()
 $('castStop').onclick=()=>resumeLocal('',true)
 function switching(){
  if(!active()||phase==='switching')return
  phase='switching'
  send('castSwitching','',null,token)
  status.textContent='正在切换播放线路…'
  renderState('切换中')
  toggle.disabled=range.disabled=change.disabled=true
 }
 function ready(url){
  media=url
  button.hidden=!http(url)
  if(active())v.pause()
 }
 function clearMedia(){
  closePicker()
  media=''
  button.hidden=true
 }
 return {active,choose,replace,position:()=>active()?position:null,disconnect,back:()=>closePicker()||collapse(),switching,ready,clearMedia,episodes}
}

// Resolve an episode without attaching it to a local player. Prefer the current
// provider and line, and keep episode validation identical to local playback.
async function resolveCastRoute(ctx,preferred,excluded){
 const stations=stationConfig(),platform=http(ctx.url)?.hostname
 for(const s of stations)s.profile=stationProfile(s,platform)
 const {signal}=ctx
 const checks=new Map()
 async function candidates(station){
  const first=await limited(signal,needsBrowser(station)?21000:12000,()=>resolveStation(station,ctx))
  const lines=first.d.line_ticket&&Array.isArray(first.d.lines)?first.d.lines.filter(l=>l?.id):[]
  const primary=String(first.d.provider??'')
  const choices=lines.map(l=>({id:String(l.id),name:l.name}))
  if(first.stream&&!choices.some(l=>l.id===primary))choices.unshift({id:primary})
  for(const line of choices){
   line.primary=!!first.stream&&line.id===primary
   line.priority=probePriority(station.profile,line.id,line.name,line.primary)
  }
  choices.sort((a,b)=>b.priority-a.priority)
  return {first,choices}
 }
 async function inspect(station,first,line){
  if(signal.aborted)return
  const {stream,d}=line.primary?first:await limited(signal,8000,()=>resolveStation(station,ctx,line.id,first.d))
  if(!stream||excluded.has(stream)||signal.aborted)return
  if(!checks.has(stream))checks.set(stream,probeMedia(stream,signal,true).catch(()=>null))
  const meta=await checks.get(stream)
  if(signal.aborted||!validDuration(meta?.duration))return
  const route={prefix:station.prefix,id:line.id}
  return {stream,d,route,station:station.name,duration:meta.duration,quality:qualityTier(meta)}
 }
 const original=stations.find(s=>s.prefix===preferred?.prefix)
 let previous
 if(original){
  previous=await candidates(original).catch(()=>null)
  const index=previous?.choices.findIndex(l=>l.id===String(preferred.id??''))
  if(index>=0){
   const [line]=previous.choices.splice(index,1)
   const result=await inspect(original,previous.first,line).catch(()=>null)
   if(result)return result
  }
 }
 const rest=stations.filter(s=>s!==original||previous?.choices.length)
  .sort((a,b)=>Number(hdStation(b.profile))-Number(hdStation(a.profile))||Number(needsBrowser(a))-Number(needsBrowser(b)))
 let best,timer,finish,done=false
 const ready=new Promise(resolve=>{finish=resolve})
 async function worker(){
  while(rest.length&&!signal.aborted&&!done){
   const station=rest.shift()
   const batch=station===original?previous:await candidates(station).catch(()=>null)
   if(!batch)continue
   for(const line of batch.choices.slice(0,5)){
    if(signal.aborted||done)return
    const result=await inspect(station,batch.first,line).catch(()=>null)
    if(!result||done||signal.aborted||best&&best.quality>=result.quality)continue
    const waitingForHD=best?.quality===0
    best=result
    if(readyToPlay(best.quality,waitingForHD)){done=true;finish();return}
    timer=setTimeout(finish,best.quality===1?uhdWaitMs:hdWaitMs)
   }
  }
 }
 const workers=Array.from({length:Math.min(validProbeLimit(config.probeLimit),rest.length)},worker)
 await Promise.race([ready,Promise.all(workers)])
 done=true
 clearTimeout(timer)
 if(!best&&!signal.aborted&&!ctx.retest&&stations.length)
  return resolveCastRoute({...ctx,retest:true},preferred,excluded)
 if(!best||signal.aborted)throw Error('没有可投屏的线路')
 return best
}
