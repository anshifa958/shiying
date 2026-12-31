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
  // A fixed selector may precede a second, empty url. Never reuse a sample URL.
  const emptyTail=/[?&]url=$/i.test(prefix)
  if(emptyTail&&[...url.searchParams.values()].some(v=>/^https?:\/\//i.test(v)))throw Error('请将示例播放地址替换为 {url}。')
  if(!emptyTail&&/[?&]url=&/i.test(prefix))prefix=prefix.replace(/([?&]url=)&/i,'$1{url}&')
  else if(!emptyTail&&/[?&]url=[^&]+/i.test(prefix))throw Error('请将示例播放地址替换为 {url}。')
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
 const doc=$('toolDocument'),error=$('toolError')
 const choose=$('chooseFilm'),retry=$('retryTrial'),status=$('trialStatus')
 const stop=$('stopTrial'),analysis=$('analysisLabel'),failures=$('trialFailures'),reasons=$('trialReasons')
 let film,trial,pendingSave,resumeIndex=0
 function report(message,state=''){
  status.textContent=message
  status.dataset.state=state
 }
 function resetTrial(){
  trial?.abort()
  trial=null
  pendingSave=null
  resumeIndex=0
  analysis.hidden=stop.hidden=failures.hidden=true
  analysis.textContent=''
  reasons.replaceChildren()
  failures.open=false
  $('documentBox').hidden=true
  $('documentBox').open=false
  doc.value=''
  retry.hidden=false
  retry.textContent=film?'重新验证':'自动验证'
  $('trialTitle').textContent=film?'试播 · '+(film.title||http(film.url).hostname):'播放验证'
  choose.textContent=film?'换片验证':'选片验证'
  report('腾讯视频、爱奇艺、优酷、哔哩哔哩各试最多 3 部，后台试播通过后自动添加。也可先选片。')
 }
 stop.onclick=()=>{
  resetTrial()
  report('已停止验证，可以重试或换片。')
 }
 async function saveResult(result,signal){
  const {title,item,choice,size}=result
  stop.hidden=retry.hidden=true
  choose.disabled=true
  $('trialTitle').textContent=title
  analysis.hidden=false
  analysis.textContent=choice.preset?choice.label:'已选用 · '+choice.label
  if(choice.preset){
   report('预置站试播通过 · '+size+' · 已收录，无需重复添加。','ok')
   return
  }
  doc.value=stationText(item)
  $('documentBox').hidden=$('generatorFields').hidden
  report('试播通过，正在保存…')
  try{
   const saved=await add(item)
   if(signal.aborted)return
   pendingSave=null
   report('试播通过 · '+size+(saved?' · 已自动添加'+(choice.frame?'内嵌接口 '+item.prefix:''):' · 已有相同接口'),'ok')
  }catch(e){
   if(signal.aborted)return
   pendingSave=result
   report('试播通过 · '+trialReason(e),'error')
   retry.textContent='重试保存'
   retry.hidden=false
  }
 }
 async function verify(startIndex=0){
  const previous=startIndex?Array.from(reasons.children):[]
  const draft=preview()
  if(!draft)return
  reasons.append(...previous)
  trial=new AbortController()
  const {signal}=trial
  retry.hidden=true
  stop.hidden=false
  $('trialBox').scrollIntoView({block:'nearest'})
  try{
   const result=await runStationTrial(draft,{film,startIndex,signal,validate,report,
    onFilm:title=>{$('trialTitle').textContent=title;analysis.hidden=true},
    onChoice:label=>{analysis.textContent=label;analysis.hidden=false},
    onFailure:text=>reasons.append(el('li',text))
   })
   if(signal.aborted||!tool.open)return
   if(result.resumeIndex){
    resumeIndex=result.resumeIndex
    analysis.hidden=true
    retry.textContent='继续验证'
    report('四个平台均未检测到媒体请求。可继续试剩余 '+result.remaining+' 部。','error')
    retry.hidden=false
   }else await saveResult(result,signal)
  }catch(e){
   if(signal.aborted||!tool.open)return
   analysis.hidden=true
   $('trialTitle').textContent='播放验证'
   report('验证失败 · '+trialReason(e),'error')
   retry.hidden=false
   retry.textContent='重试'
  }finally{
   if(!signal.aborted&&tool.open){
    stop.hidden=true
    failures.hidden=!reasons.childElementCount
    if(!$('trialBox').hidden)$('trialBox').scrollIntoView({block:'nearest'})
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
 retry.onclick=()=>pendingSave?saveResult(pendingSave,trial.signal):verify(resumeIndex)
 function showError(message){
  error.textContent=message
  error.hidden=!message
 }
 function prepare(prefix,name){
  const station=generateStation({address:prefix,name,type:'detect',after:'json'})
  station.name=uniqueName(station.name)
  const item=parseStationDocument(stationText(station))
  validate(item)
  return item
 }
 function preview(){
  showError('')
  resetTrial()
  choose.disabled=retry.disabled=true
  if(!address.value.trim())return
  try{
   const item=prepare(address.value,'')
   choose.disabled=retry.disabled=false
   return item
  }catch(e){showError(e.message)}
 }
 address.oninput=()=>{
  if(status.dataset.state==='ok'||pendingSave)film=null
  preview()
 }
 function known(item){
  const key=githubStationKey(item.prefix)
  return existing().some(prefix=>githubStationKey(prefix)===key)
 }
 const github=bindGithubSearch(existing,(item,signal,onFilm,onFailure)=>runStationTrial(prepare(item.prefix,item.name),{
  signal,validate,onFilm,onFailure,known
 }),add)
 function mode(searching,focus=false){
  $('generateMode').setAttribute('aria-pressed',String(!searching))
  $('githubMode').setAttribute('aria-pressed',String(searching))
  $('githubSearch').hidden=!searching
  $('generatorFields').hidden=searching
  $('trialBox').hidden=$('toolActions').hidden=searching
  $('documentBox').hidden=searching||!doc.value
  $('toolBody').scrollTop=0
  if(focus)address.focus({preventScroll:true})
 }
 $('generateMode').onclick=()=>{if($('generatorFields').hidden)mode(false,true)}
 $('githubMode').onclick=()=>{if($('githubSearch').hidden)mode(true)}
 $('openStationTool').onclick=()=>{
  film=null
  address.value=''
  preview()
  mode(true)
  tool.showModal()
 }
 function closeTool(){
  // Stop producers before close() queues its asynchronous close event.
  github.clear()
  trial?.abort()
  tool.close()
 }
 $('cancelTool').onclick=closeTool
 tool.oncancel=e=>{e.preventDefault();closeTool()}
 tool.onclose=()=>{
  if(tool.open||pickingFilm)return
  github.clear()
  film=null
  resetTrial()
  doc.value=address.value=''
 }
}
