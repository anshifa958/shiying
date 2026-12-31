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
 const doc=$('toolDocument'),error=$('toolError'),submit=$('submitStation')
 const choose=$('chooseFilm'),retry=$('retryTrial'),status=$('trialStatus')
 const stop=$('stopTrial'),analysis=$('analysisLabel'),failures=$('trialFailures'),reasons=$('trialReasons')
 let busy=false
 let film,trial,verified,resumeIndex=0
 function report(message,state=''){
  status.textContent=message
  status.dataset.state=state
 }
 function resetTrial(){
  trial?.abort()
  trial=null
  verified=null
  resumeIndex=0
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
  report('腾讯视频、爱奇艺、优酷、哔哩哔哩各试最多 3 部，任一通过即停止。可先选片。')
 }
 function markResult(message,state){
  if(returnToResults?.item.prefix!==address.value)return
  const button=returnToResults.button
  button.textContent=message
  button.dataset.state=state
  button.setAttribute('aria-label',message+' · 重新试播 '+returnToResults.item.name)
  github.record(button,resumeIndex)
 }
 stop.onclick=()=>{
  resetTrial()
  report('已停止验证，可以重试或换片。')
 }
 function showSuccess({title,item,choice,size}){
  analysis.hidden=false
  $('trialTitle').textContent=title
  analysis.textContent=choice.preset?choice.label:'已选用 · '+choice.label
  if(choice.preset){
   report('预置站试播通过 · '+size+' · 已收录，无需重复添加。','ok')
   markResult('已收录','ok')
   return
  }
  verified=stationText(item)
  doc.value=verified
  $('documentBox').hidden=false
  submit.disabled=false
  report('试播通过 · '+size+(choice.frame?' · 将保存内嵌接口 '+item.prefix:' · 一键添加将立即保存本站。'),'ok')
  markResult('已通过','ok')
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
    markResult('待复测','error')
   }else if(returnToResults){
    report('试播通过，正在保存…')
    const saved=!result.choice.preset&&await add(result.item,{automatic:true})
    if(signal.aborted)return
    $('trialTitle').textContent=result.title
    report('试播通过 · '+result.size+(saved?' · 已自动添加':' · 已有相同接口'),'ok')
    const badge=github.finish(returnToResults.button,result,saved)
    returnToResults.button=badge||$('githubAuto')
    choose.disabled=retry.disabled=true
   }else showSuccess(result)
  }catch(e){
   if(signal.aborted||!tool.open)return
   analysis.hidden=true
   $('trialTitle').textContent='播放验证'
   report('验证失败 · '+trialReason(e),'error')
   markResult('未通过','error')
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
 retry.onclick=()=>verify(resumeIndex)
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
   const hit=returnToResults?.item
   const name=hit?.prefix===address.value?hit.name:''
   const item=prepare(address.value,name)
   choose.disabled=retry.disabled=false
   return item
  }catch(e){showError(e.message)}
 }
 address.oninput=preview
 const back=$('cancelTool'),bodyScroll=$('toolBody')
 let returnToResults=null
 function known(item){
  const key=githubStationKey(item.prefix)
  return existing().some(prefix=>githubStationKey(prefix)===key)
 }
 const github=bindGithubSearch(existing,(item,button,result)=>{
  returnToResults={button,item,top:bodyScroll.scrollTop}
  address.value=item.prefix
  film=null
  mode(false)
  verify(result?.resumeIndex||0)
 },(item,signal,onFilm)=>runStationTrial(prepare(item.prefix,item.name),{
  signal,validate,background:true,onFilm,known
 }),add)
 function mode(searching,focus=false){
  github.stop()
  const previous=returnToResults
  if(searching){
   if(previous)github.release(previous.button)
   returnToResults=null
  }
  back.textContent=returnToResults?'返回结果':'返回'
  $('generateMode').setAttribute('aria-pressed',String(!searching))
  $('githubMode').setAttribute('aria-pressed',String(searching))
  $('githubSearch').hidden=!searching
  $('generatorFields').hidden=searching
  $('trialBox').hidden=$('toolActions').hidden=choose.hidden=searching
  address.readOnly=!!returnToResults
  submit.hidden=searching||!!returnToResults
  if(searching){resetTrial();showError('')}
  else preview()
  bodyScroll.scrollTop=searching&&previous?previous.top:0
  if(searching&&previous)previous.button.focus({preventScroll:true})
  if(focus)address.focus({preventScroll:true})
 }
 $('generateMode').onclick=()=>{
  if(returnToResults){
   github.release(returnToResults.button)
   returnToResults=null
   address.value=''
   film=null
  }
  if($('generatorFields').hidden||address.readOnly)mode(false,true)
 }
 $('githubMode').onclick=()=>{if($('githubSearch').hidden)mode(true)}
 $('openStationTool').onclick=()=>{
  returnToResults=null
  film=null
  address.value=''
  mode(true)
  tool.showModal()
 }
 function closeTool(){
  // Stop producers before close() queues its asynchronous close event.
  github.clear()
  trial?.abort()
  tool.close()
 }
 function goBack(){
  if(busy)return
  if(returnToResults)mode(true)
  else closeTool()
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
   closeTool()
  }catch(e){showError(e.message)}
  finally{busy=tool.inert=false}
 }
}
