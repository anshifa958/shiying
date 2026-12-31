'use strict'
const $=id=>document.getElementById(id)
if(!window.Native?.supportsSystemLevels?.())bindVolume($('video'),$('level'),$('percent'),localStorage)
const playerUI=bindPlayer($('screen'),$('video'))
let series=[],nameHint='',coverHint='',selected=0
const savedSettings=JSON.parse(localStorage.getItem('config')||'{}')
let config=startStations(savedSettings)
let mode='start', site=0,channel=0,rows=[],feedID=0
let source='',data={},hls,backURL='',lastURL='',ignored='',savedY=0,waitTimer,toastTimer
let session,setProbeLimit,stationCache=new Map(),requestedEpisode=null,playerToken=0,lastRoute=null
const apiCalls=new Map()
let serial=0
const watchHistory=bindWatchHistory()
for(const id of ['autoNext','castAutoNext']){
 const input=$(id)
 input.checked=localStorage.getItem(id)!=='false'
 input.onchange=()=>{
  try{localStorage.setItem(id,String(input.checked))}
  catch{toast('无法保存自动下一集设置')}
 }
}
const casting=window.Native?.supportsCast?.()?bindCast():null
function autoAdvance(remote){
 if(mode!=='player'||$('next').hidden||!$(remote?'castAutoNext':'autoNext').checked)return false
 $('next').click()
 return true
}
function send(cmd,url='',body='',id=0,inspect=false){
 const message=JSON.stringify({cmd,url,body,id,...(inspect?{inspect:true}:{})})
 if(window.Native)window.Native.send(message)
 else window.chrome.webview.postMessage(message)
}
function request(url,post=null,raw=false,signal,github=false,inspect=false){
 return new Promise((resolve,reject)=>{
  if(signal?.aborted)return reject(Error('已取消'))
  const id=++serial
  const cancel=()=>{
   if(!apiCalls.delete(id))return
   send('cancelRequest','','',id)
   reject(Error('已取消'))
  }
  signal?.addEventListener('abort',cancel,{once:true})
  apiCalls.set(id,{resolve,reject,raw,cleanup:()=>signal?.removeEventListener('abort',cancel)})
  send(github?'githubRequest':'request',url,post?JSON.stringify(post):'',id,inspect)
 })
}
function readMediaPage(page,signal){
 return new Promise((resolve,reject)=>{
  const id=++serial
  const cancel=()=>{
   if(!apiCalls.delete(id))return
   send('cancelProbe','','',id)
   finish(reject,Error(signal.aborted?'已取消':'超时'))
  }
  const timer=setTimeout(cancel,19000)
  function finish(cb,value){
   clearTimeout(timer)
   signal.removeEventListener('abort',cancel)
   cb(value)
  }
  apiCalls.set(id,{raw:true,reject:e=>finish(reject,e),resolve:url=>{
   const target=http(url)
   if(target?.protocol!=='https:'||official(url)||target.hostname.endsWith('.invalid'))
    return finish(reject,Error('无直链'))
   finish(resolve,{stream_url:target.href})
  }})
  if(signal.aborted)return cancel()
  signal.addEventListener('abort',cancel,{once:true})
  send('mediaProbe',page,'',id)
 })
}
window.reply=(id,text,error)=>{
 const a=apiCalls.get(id)
 if(!a)return
 apiCalls.delete(id)
 a.cleanup?.()
 if(error)return a.reject(Error(error))
 try{a.resolve(a.raw?text:JSON.parse(text))}
 catch{a.reject(Error('接口没有返回有效的 JSON'))}
}
function el(tag,text,cls){
 const n=document.createElement(tag)
 if(text!=null)n.textContent=text
 if(cls)n.className=cls
 return n
}
function buttons(id,labels,active,run){
 $(id).replaceChildren(...labels.map((x,i)=>{
  const b=el('button',x,i===active?'active':'')
  b.onclick=()=>run(i)
  return b
 }))
}
function toast(s){
 $('toast').textContent=s
 $('toast').hidden=false
 clearTimeout(toastTimer)
 toastTimer=setTimeout(()=>$('toast').hidden=true,2700)
}
function renderCards(list,append=false){
 if(!append)$('grid').replaceChildren()
 $('grid').append(...list.map(v=>{
  const b=el('button',null,'tile'),wrap=el('div',null,'cover'),img=el('img')
  img.loading='lazy'
  img.referrerPolicy='no-referrer'
  img.alt=v.title
  img.src=v.img
  wrap.append(img)
  if(v.year||v.badge){
   const labels=el('span',null,'cover-labels')
   if(v.year)labels.append(el('span',v.year,'year'))
   if(v.badge)labels.append(el('span',v.badge,'badge'))
   wrap.append(labels)
  }
  if(term||v.tag)wrap.append(el('b',term?sites[v.platform][0]:v.tag))
  b.append(wrap,el('strong',v.title),el('small',v.desc||sites[site][0]))
  if(v.detail&&v.detail!==v.tag)b.append(el('small',v.detail,'detail'))
  b.title=v.title
  b.onclick=()=>open(v.url)
  return b
 }))
}
function measureHeader(){
 const height=Math.ceil($('bar').getBoundingClientRect().height)+'px'
 if(document.documentElement.style.getPropertyValue('--bar-height')!==height)
  document.documentElement.style.setProperty('--bar-height',height)
}
function layout(){
 measureHeader()
 const web=mode==='browse'
 $('webTools').hidden=!web
 document.body.classList.toggle('browsing',web)
 const bottom=Math.ceil($('webTools').getBoundingClientRect().bottom*devicePixelRatio)
 send('layout',String(web&&!document.querySelector('dialog[open]')?bottom:0))
}
function view(m){
 if(mode==='player'&&m!=='player')playerUI.restoreLevels()
 if(mode==='start'&&m!=='start')savedY=scrollY
 const wasWeb=mode==='browse'
 mode=m
 document.body.classList.toggle('browsing',m==='browse')
 if(m==='browse')webNav()
 else if(m==='start'&&!term)nav()
 else if(m==='start'&&term&&wasWeb)drawSearch()
 $('start').hidden=m==='player'
 $('player').hidden=m!=='player'
 $('back').hidden=m==='start'&&!term
 $('back').textContent=m==='player'&&backURL?'‹ 返回官网':m!=='start'&&term?'‹ 返回搜索':'‹ 返回片库'
 $('address').value=term
 scrollTo(0,m==='start'?savedY:0)
 layout()
}
function clearPlayer(){
 casting?.clearMedia()
 watchHistory.detach()
 playerToken++
 clearTimeout(waitTimer)
 playerMessage()
 const v=$('video')
 v.onerror=v.onplay=v.onplaying=v.onloadedmetadata=v.onwaiting=v.ontimeupdate=v.onended=v.onpause=null
 hls?.destroy();hls=null
 v.pause();v.removeAttribute('src');v.load()
}
function stop(keepCast=false){
 if(!keepCast)casting?.disconnect()
 session?.abort()
 setProbeLimit=null
 clearPlayer()
}
function home(){
 stop();source='';lastURL='';backURL='';ignored='';$('address').value=term
 view('start')
 send('clear')
}
function browse(url,m='browse'){
 if(!http(url))return toast('请输入有效的网页地址')
 stop();lastURL=url;webSite=Math.max(0,videoSite(url));view(m);send('navigate',url)
}
let opening=0,pickingFilm=null
function chooseTrialFilm(station,done){
 ++opening
 pickingFilm=done
 $('pickerHint').textContent='仅用「'+station.name+'」试播，可搜索片名'
 $('filmPicker').hidden=false
 $('stationTool').close()
 $('panel').close()
 home()
}
function finishFilmPicker(film){
 if(!pickingFilm)return
 ++opening
 const done=pickingFilm
 pickingFilm=null
 $('filmPicker').hidden=true
 if(mode==='browse')home()
 $('panel').showModal()
 $('stationTool').showModal()
 layout()
 done(film)
}
$('leavePicker').onclick=()=>finishFilmPicker()
async function open(url){
 const token=++opening
 const item=rows.find(v=>v.url===url)
 if(url.startsWith('https://v.youku.com/video?s=')){
  const target=official(await request(url,null,true).catch(()=>''))
  if(token!==opening||mode!=='start'||!rows.includes(item))return
  if(target.startsWith('https://v.youku.com/v_show/')){
   if(item)item.playUrl=target
   url=target
  }
 }
 const original=official(url)
 if(original)start(original)
 else browse(url)
}
function start(url,record){
 ++opening
 if(pickingFilm){
  const item=rows.find(v=>v.url===url||v.playUrl===url||official(v.url)===url)
  return finishFilmPicker({url,title:record?.name||item?.title||'',ep:record?.episode||1})
 }
 if(mode!=='player')backURL=mode==='browse'?lastURL:''
 source=url;data={};series=[];selected=0;stationCache=new Map();requestedEpisode=null
 const item=rows.find(v=>v.url===url||v.playUrl===url)
 nameHint=record?.name||item?.title||(url===sample?'漫长的季节':'')
 coverHint=record?.img||item?.img||''
 resolveVideo({episode:record?.requested,resume:record?.position})
}
window.visited=url=>{
 if(mode!=='browse')return
 if(!http(url))return

 const play=official(url)
 if(play&&play!==ignored)return start(play)
 if(!play)ignored=''
 lastURL=url
}
window.back=()=>{
 if(watchHistory.back())return
 if($('stationTool').open){
  if(!$('stationTool').inert)$('cancelTool').click()
  return
 }
 if($('panel').open)return $('panel').close()
 if(casting?.back())return
 if(playerUI.closeMenu())return
 if(pickingFilm&&mode==='start'&&!term)return finishFilmPicker()
 if(mode==='start')return term?returnToFeed():send('exit')
 if(mode==='browse')return home()
 if(backURL){ignored=official(backURL);browse(backURL)}
 else home()
}
window.noHistory=home
function fail(s){
 casting?.disconnect()
 clearTimeout(waitTimer)
 playerMessage(s,false)
 $('hint').textContent='可重新检测，或在设置中更换解析接口。'
}
function play(url,resume,onFail,duration,{switching=false,hasBackup=()=>false}={}){
 if(casting?.active())return casting.replace(url,resume,duration)
 clearPlayer()
 const token=playerToken,v=$('video')
 let started=false,waiting=false,position=0
 function error(reason){if(token===playerToken)onFail(reason)}
 function idle(){
  clearTimeout(waitTimer)
  waiting=false
  playerMessage()
 }
 function wait(since=performance.now(),stuck=false){
  if(waiting)return
  waiting=true
  clearTimeout(waitTimer)
  position=v.currentTime
  playerMessage(!started&&switching?'正在切换线路':stuck?'播放卡顿':'正在缓冲')
  const countdown=el('span')
  countdown.setAttribute('aria-hidden','true')
  $('message').append(countdown)
  function tick(){
   if(token!==playerToken||!waiting||casting?.active())return
   if(started){
    if(v.paused||v.ended)return idle()
    if(!v.seeking&&v.readyState>=3&&v.currentTime!==position)return advance()
   }
   // Probes can finish mid-buffer. Keep the original start time if one succeeds.
   const backup=started&&hasBackup()
   const left=(backup?8000:16000)-(performance.now()-since)
   if(left<=0)return error(Error('超时'))
   countdown.textContent=Math.ceil(left/1000)+(backup?' 秒后切线':' 秒后超时')
   waitTimer=setTimeout(tick,Math.min(left,1000))
  }
  tick()
 }
 function playingNow(){
  return token===playerToken&&!v.paused&&!v.ended&&!casting?.active()
 }
 // Some WebViews stop advancing without dispatching waiting. Check the clock
 // before showing a hint; a missing timeupdate alone must not fail a route.
 function checkProgress(since){
  if(!playingNow())return
  if(v.currentTime===position)wait(since,v.readyState>=3&&!v.seeking)
  else advance()
 }
 function advance(){
  if(waiting)idle()
  position=v.currentTime
  clearTimeout(waitTimer)
  waitTimer=setTimeout(checkProgress,1500,performance.now())
 }
 wait()
 v.onwaiting=()=>{if(playingNow())wait()}
 v.onplay=()=>{
  // A queued pause from the old source can arrive while HLS loads its manifest.
  v.onpause=()=>{if(token===playerToken&&v.paused)idle()}
  if(playingNow())wait()
 }
 v.ontimeupdate=()=>{
  if(started&&playingNow()&&!v.seeking&&v.readyState>=3&&v.currentTime!==position)advance()
 }
 v.onplaying=()=>{
  if(!playingNow())return
  started=true
  advance()
  watchHistory.playing()
  casting?.ready(url)
  if(!casting?.active())v.onended=()=>{
   if(token===playerToken&&v.ended&&!casting?.active()){
    idle()
    autoAdvance(false)
   }
  }
 }
 v.onloadedmetadata=()=>{if(resume>0&&v.duration>resume)v.currentTime=resume}
 v.onerror=error
 function begin(){
  if(token!==playerToken)return
  v.play().catch(e=>{
   if(token!==playerToken||e.name==='AbortError')return
   if(e.name==='NotAllowedError'){idle();$('hint').textContent+=' · 点击画面开始播放'}
   else error()
  })
 }
 if(isHls(url)){
  hls=new Hls({maxBufferLength:25,autoStartLoad:false})
  hls.on(Hls.Events.ERROR,(_,d)=>{if(d.fatal)error(Error(hlsError(d)))})
  hls.once(Hls.Events.MANIFEST_PARSED,()=>{
   if(token!==playerToken)return
   startQualityHls(hls,resume)
   begin()
  })
  hls.loadSource(url);hls.attachMedia(v)
 }else{v.src=url;begin()}
}
function controls(d){
 const count=v=>v.episode_options?.length||v.episodes_available?.length||0
 const list=count(d)>1?d:[...stationCache.values()].find(v=>count(v)>1)||d
 const entries=series.length?series:list.episode_options?.length?list.episode_options:(list.episodes_available||[]).map(episode=>({episode}))
 const number=requestedEpisode??d.selected_episode??list.selected_episode
 const current=series.length?selected:entries.findIndex(e=>number!=null&&String(e.episode)===String(number))
 $('epTitle').textContent=entries.length?(series.length?'腾讯选集 · ':'选集 · ')+entries.length:''
 const choose=i=>{
  if(casting?.active())return casting.choose(i)
  if(!series.length)return resolveVideo({episode:entries[i].episode,preferred:lastRoute,keepCast:true})
  selected=i;source=series[i].url;data={};resolveVideo({preferred:lastRoute,keepCast:true})
 }
 const labels=entries.map(e=>e.label||'第 '+e.episode+' 集')
 buttons('episodes',labels,current,choose)
 playerUI.episodes(labels,current,choose)
 casting?.episodes(entries,current)
}
const sessionId=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
async function resolveVideo(change={}){
 playerUI.closeMenu()
 if(change.keepCast)casting?.switching()
 stop(change.keepCast)
 lastRoute=change.preferred||null
 session=new AbortController()
 const signal=session.signal
 if(change.episode!=null)requestedEpisode=change.episode
 view('player')
 $('title').textContent=nameHint||'正在解析'
 playerMessage(lastRoute?'正在检测上一集的原线路…':'正在优先检测 1080P 和 4K 线路…')
 $('hint').textContent=lastRoute?'原线路可用时直接播放，不可用时再检测高清备用线路':qualityHint
 $('groups').replaceChildren()
 $('routes').scrollTop=0
 $('progress').textContent='正在读取影片信息…'
 $('unavailable').textContent=''
 controls(data)
 if(!series.length&&source.startsWith('https://v.qq.com/x/cover/')){
  const parts=await limited(signal,5000,()=>qqEpisodes(source)).catch(()=>[])
  if(signal.aborted)return
  if(parts.length){
   series=parts;selected=Math.max(0,series.findIndex(e=>e.url===source))
   source=series[selected].url
   if(!nameHint)nameHint=series[selected].title.replace(/第\s*\d+\s*集.*$/,'').trim()
   controls(data)
  }
 }
 watchHistory.prepare({url:source,name:nameHint,img:coverHint,requested:requestedEpisode,
  episode:series.length>1?selected+1:requestedEpisode})
 setProbeLimit=makeSession({signal,preferred:lastRoute,onRoute:route=>{lastRoute=route},
  resume:change.resume,url:source,title:nameHint,ep:series.length?selected+1:requestedEpisode??1,
  knownEpisode:series.length>1||requestedEpisode!=null,explicit:!series.length&&requestedEpisode!=null,cache:stationCache})
}
$('portable').hidden=!!window.Native||!window.chrome?.webview
$('clearCache').onclick=()=>{
 $('clearCache').disabled=true
 $('cacheStatus').textContent='正在清理…'
 send('clearCache')
}
window.cacheCleared=ok=>{
 $('clearCache').disabled=false
 $('cacheStatus').textContent=ok?'已清理网页缓存':'清理失败，请稍后重试'
}
bindStationSettings()
if(fileBacked&&!savedSettings.stationIds){
 $('settings').disabled=true
 saveStationConfig(config).catch(()=>toast('自定义站迁移失败，已保留旧设置')).finally(()=>{$('settings').disabled=false})
}
$('home').onclick=()=>{home();if(term)returnToFeed()}
$('back').onclick=()=>window.back()
$('reload').onclick=()=>load()
$('again').onclick=()=>findVideos(term)
$('webReload').onclick=()=>send('reload')
$('webBack').onclick=()=>send('back')
$('more').onclick=()=>load(true)
$('official').onclick=()=>browse(libraryUrl(site,channel,query))
$('go').onclick=()=>{
 const q=$('address').value.trim()
 if(!q)return
 if(http(q))return toast('请输入片名或关键词')
 findVideos(q)
}
$('address').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('go').click()}
$('address').onfocus=e=>e.target.select()
$('retry').onclick=()=>resolveVideo()
$('address').onsearch=()=>{if(!$('address').value&&term&&mode==='start')returnToFeed()}

window.addEventListener('resize',layout)
if(typeof ResizeObserver==='function'){
 const observer=new ResizeObserver(()=>mode==='browse'?layout():measureHeader())
 for(const id of ['bar','platforms','webTools'])observer.observe($(id))
}
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.defaultPrevented&&!document.querySelector('dialog[open]')&&(mode!=='start'||term||pickingFilm)&&!document.fullscreenElement)window.back()})
view('start')
if(casting)send('castReady')
load()
