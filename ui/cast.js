'use strict'
// Only the Android app exposes supportsCast. Never send a blob: URL to a renderer.
function bindCast(){
 const v=$('video'),screen=$('screen'),dialog=$('castDialog'),button=$('castButton')
 const range=$('castRange'),toggle=$('castToggle'),status=$('castStatus')
 const full=$('castFull'),remote=$('castRemote'),change=$('castChange')
 const auto=remote.querySelector('.auto-next'),options=remote.querySelector('.cast-options')
 const settings=remote.querySelector('.cast-settings')
 let scanId=0
 let token=0,media='',phase='idle',timer,position=0,paused=false,dragging=false
 let nearEnd=false,wasPlaying=false,ended=false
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
  watchHistory.remote(at)
  if(!dragging){
   range.value=at
   renderTime(at)
  }
 }
 function disconnect(){
  clearTimeout(timer)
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
 function resumeLocal(message){
  const waiting=phase==='switching'
  disconnect()
  if(message)toast(message)
  if(waiting||!media)return
  watchHistory.remote(null)
  const at=position
  hls?.startLoad(at)
  v.currentTime=at
  if(!ended)v.play().catch(()=>{})
 }
 function start(index,at=Math.floor(v.currentTime)){
  const switching=phase==='switching'
  dialog.close()
  phase='starting'
  dragging=nearEnd=ended=wasPlaying=false
  paused=false
  clearTimeout(waitTimer)
  clearTimeout(timer)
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
  const duration=Number.isFinite(v.duration)?v.duration:0
  range.max=duration
  $('castDuration').textContent=duration?clock(duration):'--:--'
  progress(at)
  const body={title:$('title').textContent,position,hls:isHls(media)}
  if(switching){
   const old=token
   body.next=token=++serial
   send('castSwitch',media,body,old)
  }else send('castStart',media,{...body,index},token)
  timer=setTimeout(()=>resumeLocal('连接电视超时'),30000)
 }
 function schedule(){
  clearTimeout(timer)
  timer=setTimeout(()=>send('castPoll','',null,token),2000)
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
  if(paused)nearEnd=false
 }
 function poll(payload){
  const [value,seconds,matched]=payload.split('|')
  const at=Number(seconds)
  const stopped=value==='STOPPED'||value==='NO_MEDIA_PRESENT'
  if(stopped&&wasPlaying){
   ended=nearEnd&&!paused
   nearEnd=false
   if(ended){
    progress(v.duration)
    if(autoAdvance(true))return
   }
   status.textContent=ended?'本集播放完毕':'电视已停止播放'
   renderState(ended?'已播完':'已停止')
   toggle.disabled=range.disabled=true
   return
  }
  state(value)
  if(value==='PLAYING')wasPlaying=true
  if(!stopped&&at>=0)progress(at)
  nearEnd=value==='PLAYING'&&matched==='true'&&Number.isFinite(v.duration)&&
   at>0&&at>=v.duration-Math.min(5,v.duration*.2)&&at<=v.duration+1
  if(value==='PLAYING'&&(at<0||matched!=='true'))status.textContent='正在投屏 · 无法确认片尾'
  schedule()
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
     start(index,at)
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
  if(phase==='switching')return
  if(type==='error'||type==='taken')return resumeLocal(text)
  if(type==='started'){
   phase='remote'
   toggle.disabled=change.disabled=false
   range.disabled=!(Number(range.max)>0)
   status.textContent=text||'等待电视播放…'
   clearTimeout(timer)
   send('castPoll','',null,token)
  }else if(phase==='remote'){
   if(type==='poll')poll(text)
   if(type==='state')state(text)
   if(type==='warning')status.textContent=text
   if(type==='unavailable'){
    nearEnd=false
    renderState('重连中')
    status.textContent='暂时无法读取电视进度，正在重试…'
    schedule()
   }
  }
 }
 toggle.onclick=()=>{
  nearEnd=false
  send(paused?'castPlay':'castPause','',null,token)
 }
 range.oninput=()=>{dragging=true;renderTime(Number(range.value))}
 range.onchange=()=>{
  dragging=nearEnd=false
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
 function episodes(){
  $('castPrev').hidden=$('castNext').hidden=$('pick').hidden
  $('castPrev').disabled=$('prev').hidden
  $('castNext').disabled=$('next').hidden
 }
 $('castPrev').onclick=()=>$('prev').click()
 $('castNext').onclick=()=>$('next').click()
 $('castStop').onclick=()=>resumeLocal()
 function switching(){
  if(!active()||phase==='switching')return
  phase='switching'
  clearTimeout(timer)
  status.textContent='正在切换播放线路…'
  renderState('切换中')
  toggle.disabled=range.disabled=change.disabled=true
  timer=setTimeout(()=>resumeLocal('切换超时，已结束投屏'),60000)
 }
 function ready(url){
  media=url
  button.hidden=!http(url)
  if(phase==='switching')start()
  else if(active())v.pause()
 }
 function clearMedia(){
  closePicker()
  media=''
  button.hidden=true
 }
 return {active,position:()=>active()?position:null,disconnect,back:()=>closePicker()||collapse(),switching,ready,clearMedia,episodes}
}
