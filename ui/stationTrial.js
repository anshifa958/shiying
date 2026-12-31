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

// Only resolve the draft. The normal station list and playback history are never involved.
async function verifyStation(item,film,signal,report){
 const station={...item,kind:customKind(item),index:-1}
 const ctx={...film,signal,cache:new Map()}
 report('正在用「'+item.name+'」解析…')
 const result=await resolveTimed(station,ctx,needsBrowser(station)?21500:16000)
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
   return await trialPlayback(route.stream,signal,report)
  }catch(e){reason=e}
 }
 throw reason||Error('未获得视频直链')
}

function trialPlayback(url,signal,report){
 return new Promise((resolve,reject)=>{
  if(signal.aborted)return reject(Error('已取消'))
  const v=$('trialVideo'),resume=$('resumeTrial')
  let engine,frame,first,done=false
  const cancel=()=>end('已取消')
  const timer=setTimeout(()=>end('视频缓冲或试播超时'),25000)
  function end(reason){
   if(done)return
   done=true
   clearTimeout(timer)
   if(frame!=null)v.cancelVideoFrameCallback(frame)
   v.onerror=v.onended=v.ontimeupdate=v.onseeking=v.onwaiting=v.onpause=v.onplaying=null
   resume.hidden=true
   resume.onclick=null
   if(reason){
    cleanup()
    reject(Error(reason))
   }else{
    // Keep playing until the user leaves, changes the draft or starts another trial.
    signal.addEventListener('abort',cleanup,{once:true})
    resolve(v.videoWidth+' × '+v.videoHeight)
   }
   signal.removeEventListener('abort',cancel)
  }
  function cleanup(){
   engine?.destroy()
   v.pause()
   v.removeAttribute('src')
   v.load()
   v.hidden=true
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
   resume.hidden=true
   v.play().catch(e=>{
    if(done)return
    if(e.name!=='NotAllowedError')return end('视频无法播放')
    resume.hidden=false
    report('请点击下方按钮开始试播')
    resume.scrollIntoView({block:'nearest'})
   })
  }
  signal.addEventListener('abort',cancel,{once:true})
  resume.onclick=begin
  v.volume=$('video').volume
  v.muted=false
  v.hidden=false
  v.scrollIntoView({block:'nearest'})
  v.onerror=()=>end('视频加载或解码失败')
  v.onended=()=>end('视频提前结束')
  v.onplaying=()=>{resume.hidden=true}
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
