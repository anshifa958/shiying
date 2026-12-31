// Build the offline preview. Only the film verification step contacts the station.
function generateStation({address,name,type,after,body,custom}){
 let prefix=address.trim()
 checkStationAddress(prefix)
 if(type==='detect')type=knownStationType(prefix)
 if(type==='resource'){
  if(!/[?&]wd=$/i.test(prefix))throw Error('请填写以 wd= 结尾的片名检索接口。')
  return {name:name.trim()||http(prefix).hostname,prefix,type}
 }
 if(type!=='post'&&!/[{}]/.test(prefix)){
  const url=http(prefix)
  if(/[?&]url=&/i.test(prefix))prefix=prefix.replace(/([?&]url=)&/i,'$1{url}&')
  else if(/[?&]url=[^&]+/i.test(prefix))throw Error('请将示例播放地址替换为 {url}。')
  else if(!prefix.endsWith('=')){
   if(!url.search&&url.pathname==='/')prefix=url.origin+'/'
   prefix=url.search?prefix.replace(/&$/,'')+'&url=':prefix.replace(/\?$/,'')+'?url='
  }
 }
 const item={name:name.trim()||http(prefix).hostname,prefix,type}
 if(type!=='json'&&type!=='post')return item
 function parse(value,label){
  try{return JSON.parse(value)}catch{throw Error(label+'不是有效的 JSON。')}
 }
 const rule={version:1,method:type==='post'?'POST':'GET'}
 if(type==='post')rule.body=parse(body,'请求体')
 rule.after=after==='custom'?parse(custom,'本站规则'):after
 if(after==='custom'&&typeof rule.after==='string')throw Error('本站规则需要 JSON 对象。')
 checkRule(rule,prefix)
 if(rule.method==='POST'||rule.after!=='json'||/\{(title|episode)\}/.test(prefix)||prefix.split('{url}').length>2){
  item.type='rule'
  item.rule=rule
 }
 return item
}

function bindStationTool(validate,add,existing,uniqueName){
 const tool=$('stationTool'),address=$('prefix')
 const doc=$('toolDocument'),error=$('toolError'),submit=$('submitStation')
 const choose=$('chooseFilm'),retry=$('retryTrial'),status=$('trialStatus')
 const stop=$('stopTrial'),analysis=$('analysisLabel'),failures=$('trialFailures'),reasons=$('trialReasons')
 let busy=false
 let film,trial,verified
 function report(message,state=''){
  status.textContent=message
  status.dataset.state=state
 }
 function resetTrial(){
  trial?.abort()
  trial=null
  verified=null
  analysis.hidden=stop.hidden=failures.hidden=true
  analysis.textContent=''
  reasons.replaceChildren()
  failures.open=false
  $('documentBox').hidden=true
  $('documentBox').open=false
  doc.value=''
  submit.disabled=true
  retry.hidden=false
  retry.textContent=film?'重新验证':'自动验证'
  $('trialTitle').textContent=film?'试播 · '+(film.title||http(film.url).hostname):'播放验证'
  choose.textContent=film?'换片验证':'选片验证'
  report('腾讯视频、爱奇艺、优酷、哔哩哔哩各试 3 部，任一通过即停止。可先选片。')
 }
 function reason(e){
  return String(e.message||'无法播放').replace(/https?:\/\/\S+/gi,'[地址]').slice(0,100)
 }
 stop.onclick=()=>{
  resetTrial()
  report('已停止验证，可以重试或换片。')
 }
 async function verify(){
  const draft=preview()
  if(!draft)return
  trial=new AbortController()
  const {signal}=trial
  retry.hidden=true
  stop.hidden=false
  $('trialBox').scrollIntoView({block:'nearest'})
  try{
   const films=trialFilms(film)
   for(const [n,current] of films.entries()){
    if(signal.aborted||!tool.open)return
    const title=current.platform+' · '+(current.title||'所选影片')
    $('trialTitle').textContent=(n+1)+' / '+films.length+' · '+title
    analysis.hidden=true
    report('正在分析解析站响应…')
    let choices
    try{
     choices=await analyzeStation(draft,current,signal)
    }catch(e){
     if(signal.aborted||!tool.open)return
     reasons.append(el('li',title+' · '+reason(e)))
     continue
    }
    for(const [index,choice] of choices.entries()){
     if(signal.aborted||!tool.open)return
     analysis.textContent='方式 '+(index+1)+' / '+choices.length+' · '+choice.label
     analysis.hidden=false
     let size,item
     try{
      item=parseStationDocument(stationText(choice.item))
      validate(item)
      size=await verifyStation(item,current,signal,report)
     }catch(e){
      if(signal.aborted||!tool.open)return
      reasons.append(el('li',title+' · '+choice.label+' · '+reason(e)))
      continue
     }
     if(signal.aborted||!tool.open)return
     verified=stationText(item)
     doc.value=verified
     $('documentBox').hidden=false
     $('trialTitle').textContent=title
     analysis.textContent='已选用 · '+choice.label
     submit.disabled=false
     report('试播通过 · '+size+' · 一键添加将立即保存本站。','ok')
     return
    }
   }
   throw Error(films.length+' 部影片均未通过验证，请查看失败原因。')
  }catch(e){
   if(signal.aborted||!tool.open)return
   analysis.hidden=true
   $('trialTitle').textContent='播放验证'
   report('验证失败 · '+reason(e),'error')
   retry.textContent='重试'
  }finally{
   if(!signal.aborted&&tool.open){
    stop.hidden=true
    failures.hidden=!reasons.childElementCount
    retry.hidden=false
    $('trialBox').scrollIntoView({block:'nearest'})
   }
  }
 }
 choose.onclick=()=>{
  const item=preview()
  if(!item)return
  chooseTrialFilm(item,selected=>{
   if(!selected)return
   film=selected
   verify()
  })
 }
 retry.onclick=verify
 function showError(message){
  error.textContent=message
  error.hidden=!message
 }
 function preview(){
  showError('')
  resetTrial()
  choose.disabled=retry.disabled=true
  if(!address.value.trim())return
  try{
   const station=generateStation({address:address.value,name:'',type:'detect',after:'json'})
   station.name=uniqueName(station.name)
   const item=parseStationDocument(stationText(station))
   validate(item)
   choose.disabled=retry.disabled=false
   return item
  }catch(e){showError(e.message)}
 }
 address.oninput=preview
 const back=$('cancelTool'),bodyScroll=$('toolBody')
 let returnToResults=null
 const github=bindGithubSearch(existing,(item,button)=>{
  returnToResults={button,top:bodyScroll.scrollTop}
  address.value=item.prefix
  film=null
  mode(false)
  verify()
 })
 function mode(searching,focus=false){
  github.stop()
  const previous=returnToResults
  if(searching)returnToResults=null
  back.textContent=returnToResults?'返回结果':'返回'
  $('generateMode').setAttribute('aria-pressed',String(!searching))
  $('githubMode').setAttribute('aria-pressed',String(searching))
  $('githubSearch').hidden=!searching
  $('generatorFields').hidden=searching
  $('trialBox').hidden=choose.hidden=submit.hidden=searching
  if(searching){resetTrial();showError('')}
  else preview()
  bodyScroll.scrollTop=searching&&previous?previous.top:0
  if(searching&&previous)previous.button.focus({preventScroll:true})
  if(focus)address.focus({preventScroll:true})
 }
 $('generateMode').onclick=()=>{if($('generatorFields').hidden)mode(false,true)}
 $('githubMode').onclick=()=>{if($('githubSearch').hidden)mode(true)}
 $('openStationTool').onclick=()=>{
  returnToResults=null
  film=null
  address.value=''
  mode(true)
  tool.showModal()
 }
 function goBack(){
  if(busy)return
  if(returnToResults)mode(true)
  else tool.close()
 }
 back.onclick=goBack
 tool.oncancel=e=>{e.preventDefault();goBack()}
 tool.onclose=()=>{
  if(tool.open||pickingFilm)return
  returnToResults=null
  github.clear()
  film=null
  resetTrial()
  doc.value=address.value=''
 }
 submit.onclick=async()=>{
  if(busy)return
  let item
  try{
   item=parseStationDocument(doc.value)
   validate(item)
   if(verified!==stationText(item))return preview()
  }catch(e){return showError(e.message)}
  busy=tool.inert=true
  try{
   await add(item)
   tool.close()
  }catch(e){showError(e.message)}
  finally{busy=tool.inert=false}
 }
}
