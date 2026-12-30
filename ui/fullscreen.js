'use strict'
// Keep the video, its controls and the episode panel in the same fullscreen element.
function bindPlayer(screen,video){
 const doc=screen.ownerDocument
 const get=id=>doc.getElementById(id)
 const bar=get('transport'),seek=get('timeline')
 const prev=get('prev'),next=get('next'),pick=get('pick'),grid=get('episodeGrid'),exit=get('exitFull')
 const system=!!window.Native?.supportsSystemLevels?.()
 let timer,menu,overBar=false,dragging=false,touch=false,wasIdle=false
 let tap=null
 function cancelTap(){
  if(tap)clearTimeout(tap.timer)
  tap=null
 }
 function idle(manual=false){
  clearTimeout(timer)
  if(menu||(!manual&&video.paused)||video.ended||video.seeking||dragging||overBar)return
  screen.classList.add('controls-idle')
 }
 function wake(){
  clearTimeout(timer)
  screen.classList.remove('controls-idle')
  if(!video.paused&&!menu)timer=setTimeout(idle,2600)
 }
 function closeMenu(){
  if(!menu)return false
  menu.setAttribute('aria-expanded','false')
  get(menu.getAttribute('aria-controls')).hidden=true
  menu=null
  wake()
  return true
 }
 function showCurrent(){
  const item=grid.querySelector('.active')
  grid.scrollTop=item?item.offsetTop-(grid.clientHeight-item.offsetHeight)/2:0
 }
 for(const button of [pick,get('sound'),get('morePlay')]){
  button.onclick=()=>{
   const same=menu===button
   closeMenu()
   if(same)return
   menu=button
   button.setAttribute('aria-expanded','true')
   get(button.getAttribute('aria-controls')).hidden=false
   wake()
   if(button===pick)showCurrent()
  }
 }
 get('dismiss').onclick=closeMenu
 doc.addEventListener('pointerdown',e=>{
  if(gesture&&e.pointerType==='touch')cancelGesture()
  if(e.pointerType!=='touch'||e.target!==video||!e.isPrimary)cancelTap()
  if(menu&&!screen.contains(e.target))closeMenu()
 },true)
 screen.addEventListener('pointermove',e=>{
  if(e.pointerType==='touch')return
  overBar=bar.contains(e.target)||exit.contains(e.target)
  wake()
 })
 screen.addEventListener('pointerleave',e=>{
  if(e.pointerType==='touch')return
  overBar=false
  wake()
 })
 screen.addEventListener('pointerdown',e=>{
  touch=e.pointerType==='touch'
  wasIdle=screen.classList.contains('controls-idle')
  dragging=true
  if(touch)overBar=false
  if(e.target!==video)wake()
 })
 function release(){
  if(!dragging)return
  dragging=false
  if(!screen.classList.contains('controls-idle'))wake()
 }
 doc.addEventListener('pointerup',release,true)
 doc.addEventListener('pointercancel',release,true)
 doc.addEventListener('pointercancel',cancelTap,true)
 let gesture=null,gestureId=0,levelId=0,hideHud
 const hint=get('gestureHud')
 function endGesture(commit=false){
  const g=gesture
  if(!g)return
  gesture=null
  clearTimeout(g.hold)
  hint.hidden=true
  if(g.mode==='hold')video.playbackRate=g.rate
  if(g.mode==='seek'){
   if(commit&&Number.isFinite(g.preview)&&Number.isFinite(video.duration))video.currentTime=Math.min(video.duration,g.preview)
   progress()
  }
  if(g.side){
   send('levelEnd',g.side,0,g.id)
   hideHud=setTimeout(()=>{levelId=0;get('levelHud').hidden=true},450)
  }
 }
 function cancelGesture(){
  cancelTap()
  endGesture()
  release()
 }
 function restoreLevels(){
  if(!system)return
  cancelGesture()
  levelId=0
  get('levelHud').hidden=true
  send('levelRestore')
 }
 function levelSide(g){
  // Use the video bounds captured on pointerdown, including its offset in the page.
  const {left,top,width,height}=g.bounds
  const x=g.x-left,y=g.y-top,edge=height/6
  if(y<=edge||height-y<=edge)return null
  if(x<width/3)return 'light'
  if(x>=2*width/3)return 'volume'
  return null
 }
 if(system){
  screen.classList.add('system-levels')
  const cast=get('castButton')
  cast.setAttribute('aria-label','投屏')
  get('localNext').before(cast)
  get('sound').hidden=true
  get('expand').before(get('morePlay'))
  label('morePlay','倍速')
  // Match the centered object-fit:contain picture, excluding the letterbox bars.
  function positionHold(){
   if(gesture?.mode!=='hold')return
   const {width,height,top}=video.getBoundingClientRect()
   if(!width||!height)return
   const picture=video.videoWidth&&video.videoHeight
    ?Math.min(height,width*video.videoHeight/video.videoWidth):height
   const center=top-screen.getBoundingClientRect().top+(height-picture)/2+picture*.10
   hint.style.setProperty('--hold-center',Math.max(center,(hint.offsetHeight||0)/2)+'px')
  }
  video.addEventListener('resize',positionHold)
  video.addEventListener('loadedmetadata',positionHold)
  if(window.ResizeObserver)new window.ResizeObserver(positionHold).observe(video)
  else window.addEventListener('resize',positionHold)
  video.addEventListener('contextmenu',e=>e.preventDefault())
  video.addEventListener('pointerdown',e=>{
   if(e.pointerType!=='touch'||!e.isPrimary||screen.classList.contains('casting'))return
   const g=gesture={x:e.clientX,y:e.clientY,pointer:e.pointerId,bounds:video.getBoundingClientRect(),
    id:++gestureId,origin:video.currentTime,mode:menu||!video.readyState?'tap':'pending'}
   levelId=0
   clearTimeout(hideHud)
   get('levelHud').hidden=true
   if(g.mode!=='pending'||video.paused||video.ended)return
   g.hold=setTimeout(()=>{
    if(gesture!==g||g.mode!=='pending'||video.paused||video.ended||video.seeking||video.readyState<2)return
    cancelTap()
    g.mode='hold'
    g.rate=video.playbackRate
    video.playbackRate=2
    hint.classList.add('hold')
    hint.textContent='▶▶  2× 播放中'
    hint.hidden=false
    positionHold()
   },300)
  })
  video.addEventListener('pointermove',e=>{
   const g=gesture
   if(!g||e.pointerId!==g.pointer||g.mode==='hold'||g.mode==='tap')return
   const dx=e.clientX-g.x,dy=g.y-e.clientY
   if(g.mode==='pending'){
    if(Math.max(Math.abs(dx),Math.abs(dy))<11)return
    clearTimeout(g.hold)
    cancelTap()
    if(Math.abs(dx)>Math.abs(dy)){
     if(!Number.isFinite(video.duration)||video.duration<=0){endGesture();return}
     g.mode='seek'
     // Match 轻映's swipe sensitivity. The timeline still spans the whole video.
     g.span=Math.min(video.duration,180,45+1.62*Math.sqrt(video.duration))
     hint.classList.remove('hold')
    }else{
     g.side=levelSide(g)
     if(!g.side){endGesture();return}
     g.mode='level'
     levelId=g.id
     send('levelStart',g.side,0,g.id)
    }
   }
   if(g.mode==='seek'){
    const target=g.origin+dx/Math.max(1,g.bounds.width)*g.span
    g.preview=Math.max(0,Math.min(video.duration,target))
    const delta=Math.round(g.preview-g.origin)
    hint.textContent=(delta>=0?'+':'')+delta+' 秒  ·  '+time(g.preview)+' / '+time(video.duration)
    hint.hidden=false
    progress()
   }else send('levelMove',g.side,dy/Math.max(1,g.bounds.height),g.id)
  })
  video.addEventListener('pointerup',e=>{
   const g=gesture
   if(!g||e.pointerId!==g.pointer)return
   endGesture(true)
   if(g.mode==='pending'||g.mode==='tap')tapVideo(e)
  })
  // Touch browsers release implicit capture after pointerup, including ordinary taps.
  for(const type of ['pointercancel','lostpointercapture'])
   video.addEventListener(type,e=>{if(gesture?.pointer===e.pointerId)cancelGesture()})
  for(const type of ['emptied','ended','error'])
   video.addEventListener(type,cancelGesture)
  video.addEventListener('pause',()=>{
   if(gesture?.mode==='hold'||gesture?.mode==='pending')cancelGesture()
  })
  window.addEventListener('blur',cancelGesture)
  doc.addEventListener('visibilitychange',()=>{if(doc.hidden)cancelGesture()})
  // Android groups the clock and exit button in one native row. Follow
  // the overlay's actual visibility, including casting and automatic hiding.
  let controlsObserver
  function syncControls(){
   const visible=!screen.classList.contains('controls-idle')&&!screen.classList.contains('casting')
   send('playerControls','',visible)
  }
  doc.addEventListener('fullscreenchange',()=>{
   cancelGesture()
   controlsObserver?.disconnect()
   if(doc.fullscreenElement===screen){
    controlsObserver=new window.MutationObserver(syncControls)
    controlsObserver.observe(screen,{attributes:true,attributeFilter:['class']})
    syncControls()
   }
  })
 }
 screen.addEventListener('focusin',wake)
 function togglePlay(){
  wake()
  if(!video.currentSrc&&!video.srcObject&&!video.src)return
  if(video.paused)video.play().catch(()=>{})
  else video.pause()
 }
 video.onclick=e=>{
  if(system&&touch)return
  if(!touch){if(!closeMenu())togglePlay();return}
  tapVideo(e)
 }
 function tapVideo(e){
  if(closeMenu())return
  const {clientX:x,clientY:y}=e
  // Keep the controls out of the way until the second tap has been ruled out.
  if(tap&&Math.hypot(x-tap.x,y-tap.y)<=36){
   cancelTap()
   togglePlay()
   return
  }
  cancelTap()
  tap={x,y,timer:setTimeout(()=>{
   tap=null
   if(wasIdle)wake()
   else idle(true)
  },300)}
 }
 video.ondblclick=()=>{if(!touch)toggleFull()}
 get('togglePlay').onclick=togglePlay
 function label(id,text){
  const button=get(id)
  button.title=text
  button.setAttribute('aria-label',text)
 }
 function playback(){
  cancelTap()
  label('togglePlay',video.paused?'播放':'暂停')
  get('togglePlay').querySelector('path').setAttribute('d',video.paused?'M6 3v18l15-9z':'M5 4h5v16H5zM14 4h5v16h-5z')
  wake()
 }
 for(const type of ['play','pause','ended','seeking','seeked','emptied'])video.addEventListener(type,playback)
 function time(s){
  const n=Math.max(0,Math.floor(s)||0),pad=v=>String(v).padStart(2,'0')
  return (n>=3600?Math.floor(n/3600)+':'+pad(Math.floor(n/60)%60):Math.floor(n/60))+':'+pad(n%60)
 }
 function progress(){
  const total=Number.isFinite(video.duration)?video.duration:0
  const pos=gesture?.preview??video.currentTime
  seek.disabled=!total
  seek.max=total||1
  seek.value=pos
  const ranges=video.buffered
  let buffered=0
  for(let i=0;i<ranges.length;i++){
   if(ranges.start(i)<=pos+0.25&&ranges.end(i)>=pos)buffered=ranges.end(i)
  }
  seek.style.setProperty('--position',(total?pos/total*100:0)+'%')
  seek.style.setProperty('--buffer',(total?buffered/total*100:0)+'%')
  get('elapsed').textContent=time(pos)
  get('duration').textContent=total?' / '+time(total):''
  seek.setAttribute('aria-valuetext',get('clock').textContent)
 }
 seek.oninput=()=>{video.currentTime=Number(seek.value);progress();wake()}
 for(const type of ['timeupdate','durationchange','progress','emptied'])video.addEventListener(type,progress)
 progress()
 const mute=get('mute')
 mute.append(get('sound').querySelector('svg').cloneNode(true))
 function volumeIcon(muted){
  label('mute',muted?'取消静音':'静音')
  for(const button of [get('sound'),mute]){
   button.querySelector('path:last-child').setAttribute('d',muted?'M16 9l6 6m0-6l-6 6':'M16 9q3 3 0 6M19 5q6 7 0 14')
  }
 }
 if(system){
  const hud=get('levelHud'),sun=hud.querySelector('svg')
  window.systemLevel=(id,light,percent)=>{
   if(!levelId||id!==levelId||screen.classList.contains('casting'))return
   if(!light)volumeIcon(percent===0)
   hud.classList.toggle('error',percent<0)
   hud.querySelector('svg').replaceWith(light?sun:mute.querySelector('svg').cloneNode(true))
   hud.querySelector('i').style.width=Math.max(0,percent)+'%'
   hud.querySelector('output').textContent=percent<0?'暂时无法调节'+(light?'亮度':'媒体音量'):percent+'%'
   hud.hidden=false
  }
 }else{
  mute.onclick=()=>{
   if(!video.volume){video.volume=.2;video.muted=false}
   else video.muted=!video.muted
  }
  const volume=()=>volumeIcon(video.muted||!video.volume)
  video.addEventListener('volumechange',volume)
  volume()
 }
 const speeds=get('speeds')
 for(const rate of [.5,.75,1,1.25,1.5,2]){
  const button=doc.createElement('button')
  button.textContent=rate+'×'
  button.onclick=()=>{video.defaultPlaybackRate=video.playbackRate=rate;closeMenu()}
  speeds.append(button)
 }
 function speed(){
  if(system)get('morePlay').textContent=video.playbackRate===1?'倍速':video.playbackRate+'×'
  for(const b of speeds.children)b.classList.toggle('active',parseFloat(b.textContent)===video.playbackRate)
 }
 video.addEventListener('ratechange',speed)
 speed()
 get('pip').hidden=system||!doc.pictureInPictureEnabled||!video.requestPictureInPicture
 get('pip').onclick=async()=>{
  closeMenu()
  try{
   if(doc.pictureInPictureElement)await doc.exitPictureInPicture()
   else await video.requestPictureInPicture()
  }catch{get('pip').textContent='画中画暂不可用'}
 }
 async function toggleFull(){
  closeMenu()
  try{
   if(doc.fullscreenElement===screen)await doc.exitFullscreen()
   else await screen.requestFullscreen()
  }catch{wake()}
 }
 get('expand').onclick=exit.onclick=toggleFull
 doc.addEventListener('fullscreenchange',()=>{
  cancelTap()
  const full=doc.fullscreenElement===screen
  overBar=dragging=false
  label('expand',full?'退出全屏':'全屏')
  get('expand').querySelector('path').setAttribute('d',full?'M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4':'M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5')
  closeMenu()
  wake()
 })
 screen.addEventListener('keydown',e=>{
  if(screen.classList.contains('casting'))return
  wake()
  if(e.key==='Escape'&&closeMenu()){e.preventDefault();return}
  if(e.target.tagName==='INPUT'||e.altKey||e.ctrlKey||e.metaKey)return
  switch(e.key.toLowerCase()){
   case ' ':if(e.target.tagName==='BUTTON')return
   case 'k':togglePlay();break
   case 'f':toggleFull();break
   case 'm':if(system)return;get('mute').click();break
   case 'arrowleft':case 'arrowright':
    if(Number.isFinite(video.duration))video.currentTime=Math.max(0,Math.min(video.duration,video.currentTime+(e.key==='ArrowRight'?5:-5)))
    break
   default:return
  }
  e.preventDefault()
 })
 let previousLabels=[],previousIndex=-1,selectEpisode
 function episodes(labels,current,choose){
  selectEpisode=choose
  // More stations may finish while the user is scrolling through the list.
  if(current===previousIndex&&labels.length===previousLabels.length&&
     labels.every((label,i)=>label===previousLabels[i]))return
  previousLabels=labels
  previousIndex=current
  pick.hidden=labels.length<2
  prev.hidden=current<=0||current>=labels.length
  next.hidden=current<0||current>=labels.length-1
  prev.onclick=()=>{if(!prev.hidden){closeMenu();selectEpisode(current-1)}}
  next.onclick=()=>{if(!next.hidden){closeMenu();selectEpisode(current+1)}}
  if(pick.hidden&&menu===pick)closeMenu()
  get('episodeCount').textContent='选集 · '+labels.length
  const numeric=labels.every(s=>/^(?:第\s*)?\d+\s*集?$/.test(s))
  grid.classList.toggle('numbered',numeric)
  grid.replaceChildren(...labels.map((text,i)=>{
   const b=doc.createElement('button')
   b.textContent=numeric?String(text).match(/\d+/)[0]:text
   b.title=text
   b.setAttribute('aria-label',text)
   if(i===current){b.className='active';b.setAttribute('aria-current','true')}
   b.onclick=()=>{closeMenu();if(i!==current)selectEpisode(i)}
   return b
  }))
  if(menu===pick)showCurrent()
 }
 return {closeMenu,episodes,restoreLevels}
}
