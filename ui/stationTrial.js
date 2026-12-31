// Public playback pages from the four catalogues, not expiring media URLs.
const stationSamplesBySite=[
 [['漫长的季节',sample],['新聊斋','https://v.qq.com/x/cover/mzc002008mqkh7a/n4103wx1d5s.html'],['明日乐园','https://v.qq.com/x/cover/mzc002002tzfibz/s4103qwtv2t.html']],
 [['狂飙','https://www.iqiyi.com/v_xkt6z3z798.html'],['心诉','https://www.iqiyi.com/v_1f4nyu05vso.html'],['云初令','https://www.iqiyi.com/v_z1b536nwag.html']],
 [['谷雨','https://v.youku.com/v_show/id_XNjU4NDA0NjMwNA==.html'],['疾风劲草','https://v.youku.com/v_show/id_XNjU4MTg3MjIxNg==.html'],['九门','https://v.youku.com/v_show/id_XNjU0MjIxOTc4NA==.html']],
 [['风犬少年的天空','https://www.bilibili.com/bangumi/play/ss33981'],['三国演义','https://www.bilibili.com/bangumi/play/ss33626'],['三悦有了新工作','https://www.bilibili.com/bangumi/play/ss42962']]
]
function trialFilms(selected){
 const first=selected?videoSite(selected.url):0
 const order=[first,...sites.map((_,i)=>i).filter(i=>i!==first)]
 const queues=stationSamplesBySite.map((pairs,i)=>{
  const items=pairs.map(([title,url])=>({title,url,ep:1}))
  if(selected&&first===i)items.unshift(selected)
  const urls=new Set(),titles=new Set()
  return items.filter(f=>{
   if(!official(f.url)||urls.has(f.url)||titles.has(f.title))return false
   urls.add(f.url);titles.add(f.title)
   return true
  }).slice(0,3)
 })
 const result=[]
 for(let n=0;n<3;n++)for(const i of order){
  const film=queues[i]?.[n]
  if(film)result.push({...film,platform:sites[i][0]})
 }
 return result
}

function trialReason(e){
 return String(e.message||'无法播放').replace(/https?:\/\/\S+/gi,'[地址]').slice(0,100)
}

// Manual and queued trials share film order, validation and playback requirements.
async function runStationTrial(draft,{signal,validate,film,startIndex=0,background=false,known,
 report=()=>{},onFilm=()=>{},onChoice=()=>{},onFailure=()=>{}}){
 const films=trialFilms(film)
 let unavailable=0
 let stalled=0
 for(const [n,current] of films.entries()){
  if(n<startIndex)continue
  if(signal.aborted)throw Error('已取消')
  const title=current.platform+' · '+(current.title||'所选影片')
  onFilm((n+1)+' / '+films.length+' · '+title)
  report('正在分析解析站响应…')
  let choices
  try{
   choices=await analyzeStation(draft,current,signal)
   unavailable=0
  }catch(e){
   if(signal.aborted)throw Error('已取消')
   onFailure(title+' · '+trialReason(e))
   if(e.stopTrial)throw e
   if(/^(?:超时|发送请求时出错|网络请求失败|HTTP 50[234]|.*(?:SSLHandshake|certificate|handshake failed|timed out|unable to resolve host))/i.test(e.message)){
    if(++unavailable>=2)throw Error('连续两次无法连接解析站，请稍后重试。')
   }else unavailable=0
   continue
  }
  let noMedia=true
  for(const [index,choice] of choices.entries()){
   if(signal.aborted)throw Error('已取消')
   if(known?.(choice.item))return {known:true}
   onChoice('方式 '+(index+1)+' / '+choices.length+' · '+choice.label)
   let size,item
   try{
    if(choice.preset){
     item=choice.item
    }else{
     item=parseStationDocument(stationText(choice.item))
     validate(item)
    }
    size=await verifyStation(item,current,signal,report,background)
   }catch(e){
    if(signal.aborted)throw Error('已取消')
    if(!e.probeTimeout)noMedia=false
    onFailure(title+' · '+choice.label+' · '+trialReason(e))
    continue
   }
   if(signal.aborted)throw Error('已取消')
   return {title,item,choice,size}
  }
  if(noMedia&&choices.length)stalled++
  if(n+1===sites.length&&stalled===sites.length&&films.length>sites.length){
   return {resumeIndex:n+1,remaining:films.length-n-1}
  }
 }
 throw Error(films.length+' 部影片均未通过验证，请查看失败原因。')
}

// Only resolve the draft. The normal station list and playback history are never involved.
async function verifyStation(item,film,signal,report,background=false){
 const station={...item,kind:customKind(item),index:-1}
 const ctx={...film,signal,cache:new Map()}
 report('正在用「'+item.name+'」解析…')
 const browser=needsBrowser(station)
 const result=await resolveTimed(station,ctx,browser?21500:16000).catch(e=>{
  if(browser&&e.message==='超时')e.probeTimeout=true
  throw e
 })
 const tried=new Set()
 let reason
 for(const [i,line] of result.choices.entries()){
  if(signal.aborted)break
  try{
   const route=line.primary?result:await resolveTimed(station,ctx,10000,line.id,result.d)
   const stream=http(route.stream)
   if(!stream||official(stream.href)||stream.hostname.endsWith('.invalid'))throw Error('未获得视频直链')
   if(tried.has(stream.href))continue
   tried.add(stream.href)
   report(result.choices.length===1?'正在加载视频…':'正在试播线路 '+(i+1)+' / '+result.choices.length+'…')
   return await trialPlayback(route.stream,signal,report,background)
  }catch(e){reason=e}
 }
 throw reason||Error('未获得视频直链')
}

function trialPlayback(url,signal,report,background=false){
 return new Promise((resolve,reject)=>{
  if(signal.aborted)return reject(Error('已取消'))
  const v=background?document.createElement('video'):$('trialVideo')
  const resume=background?null:$('resumeTrial')
  let engine,frame,first,done=false
  const cancel=()=>end('已取消')
  const timer=setTimeout(()=>end('视频缓冲或试播超时'),25000)
  function end(reason){
   if(done)return
   done=true
   clearTimeout(timer)
   if(frame!=null)v.cancelVideoFrameCallback(frame)
   v.onerror=v.onended=v.ontimeupdate=v.onseeking=v.onwaiting=v.onpause=v.onplaying=null
   if(resume){resume.hidden=true;resume.onclick=null}
   if(reason){
    cleanup()
    reject(Error(reason))
   }else{
    // Keep playing until the user leaves, changes the draft or starts another trial.
    const size=v.videoWidth+' × '+v.videoHeight
    if(background)cleanup()
    else signal.addEventListener('abort',cleanup,{once:true})
    resolve(size)
   }
   signal.removeEventListener('abort',cancel)
  }
  function cleanup(){
   engine?.destroy()
   v.pause()
   v.removeAttribute('src')
   v.load()
   v.hidden=true
   if(background)v.remove()
  }
  function progress(time){
   if(done||v.paused||v.seeking||v.readyState<2||!v.videoWidth||!v.videoHeight)return
   if(!validDuration(v.duration)){
    if(Number.isFinite(v.duration))end('视频不足 10 分钟，请选择正片')
    return
   }
   if(first==null){
    first=time
    report('已出画，正在确认连续播放 2 秒…')
   }else if(time-first>=2)end()
  }
  function tick(_,meta){
   progress(meta.mediaTime)
   if(!done)frame=v.requestVideoFrameCallback(tick)
  }
  function begin(){
   if(done)return
   if(resume)resume.hidden=true
   v.play().catch(e=>{
    if(done)return
    if(e.name!=='NotAllowedError')return end('视频无法播放')
    if(!resume)return end('需要手动点击播放')
    resume.hidden=false
    report('请点击下方按钮开始试播')
    resume.scrollIntoView({block:'nearest'})
   })
  }
  signal.addEventListener('abort',cancel,{once:true})
  if(background){
   v.muted=v.defaultMuted=v.playsInline=true
   v.volume=0
   v.disablePictureInPicture=true
   v.className='background-trial'
   v.setAttribute('aria-hidden','true')
   $('stationTool').append(v)
  }else{
   resume.onclick=begin
   v.volume=$('video').volume
   v.muted=false
   v.hidden=false
   v.scrollIntoView({block:'nearest'})
  }
  v.onerror=()=>end('视频加载或解码失败')
  v.onended=()=>end('视频提前结束')
  if(resume)v.onplaying=()=>{resume.hidden=true}
  v.onseeking=v.onwaiting=v.onpause=()=>{first=null}
  try{
   if(v.requestVideoFrameCallback)frame=v.requestVideoFrameCallback(tick)
   else v.ontimeupdate=()=>progress(v.currentTime)
   if(isHls(url)){
    engine=new Hls({autoStartLoad:false,maxBufferLength:8})
    engine.on(Hls.Events.ERROR,(_,d)=>{if(d.fatal)end('视频'+hlsError(d))})
    engine.once(Hls.Events.MANIFEST_PARSED,()=>{
     if(done)return
     startQualityHls(engine)
     begin()
    })
    engine.loadSource(url)
    engine.attachMedia(v)
   }else{
    v.src=url
    begin()
   }
  }catch{end('不支持该视频格式')}
 })
}
