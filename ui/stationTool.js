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

function bindStationTool(validate,add,existing){
 const tool=$('stationTool'),address=$('prefix'),type=$('type'),name=$('stationName')
 bindGithubLines(tool)
 const after=$('stationAfter'),body=$('stationBody'),rules=$('stationRule')
 const doc=$('toolDocument'),error=$('toolError'),submit=$('submitStation')
 const sampleText=$('ruleSample'),result=$('ruleResult')
 for(const [key,entry] of sharedResponses)after.add(new Option(entry.label,key))
 after.add(new Option('自定义 · 仅本站','custom'))
 const choose=$('chooseFilm'),retry=$('retryTrial'),status=$('trialStatus')
 const stop=$('stopTrial'),analysis=$('analysisLabel'),failures=$('trialFailures'),reasons=$('trialReasons')
 let importing,lastShared,pasted,busy=false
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
  $('documentBox').hidden=!importing
  if(!importing)doc.value=''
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
  const automatic=!importing&&type.value==='detect'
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
     choices=automatic?await analyzeStation(draft,current,signal):[{item:draft,label:'指定配置'}]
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
     if(!importing){
      doc.value=verified
      $('documentLabel').textContent='验证通过的 JSON'
      $('documentBox').hidden=false
     }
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
 function generate(){
  return generateStation({address:address.value,name:name.value,type:type.value,
   body:body.value,after:after.value,custom:rules.value})
 }
 function showError(message){
  error.textContent=message
  error.hidden=!message
 }
 function preview(){
  result.textContent=''
  showError('')
  resetTrial()
  choose.disabled=retry.disabled=true
  if(!(importing?doc:address).value.trim())return
  try{
   const item=parseStationDocument(importing?doc.value:stationText(generate()))
   validate(item)
   choose.disabled=retry.disabled=false
   return item
  }catch(e){showError(e.message)}
 }
 function methodChanged(){
  $('ruleEditor').hidden=!['json','post'].includes(type.value)
  $('prefixHint').textContent=type.value==='detect'?'仅填域名或路径时补上 ?url=。选片后依次试播匹配的方式，只保留播通的 JSON。':
   type.value==='resource'?'填入以 wd= 结尾的检索接口，按片名搜索并获取详情。':
   type.value==='937'?'使用该站 /api.php 请求影片和线路。':
   type.value==='smart'?'使用该站 /jx/ 页面读取视频地址。':
   type.value==='post'?'POST 使用固定的 HTTPS 地址。':
   type.value==='json'?'默认按 GET 请求读取 JSON。只有域名或路径时自动补上 ?url=，也可使用 {url}、{title}、{episode}。':
   '填入 HTTPS 解析页，只有域名或路径时自动补上 ?url=。可用 {url} 指定播放地址的位置。'
  $('bodyEditor').hidden=type.value!=='post'
  $('customAfter').hidden=after.value!=='custom'
  preview()
 }
 after.onchange=()=>{
  if(after.value!=='custom')lastShared=after.value
  else if(!rules.value)rules.value=JSON.stringify(sharedResponses.get(lastShared).template,null,2)
  methodChanged()
 }
 type.onchange=methodChanged
 $('generatorFields').oninput=e=>{
  if(e.target!==sampleText)preview()
  else result.textContent=''
 }
 doc.oninput=preview
 $('tryRule').onclick=()=>{
  try{
   const item=generate()
   const rule=item.rule||{version:1,method:'GET',after:'json'}
   const {url}=ruleRequest(rule,item.prefix,{url:sample,title:'示例',ep:1})
   const response=responseFor(rule).format==='text'?sampleText.value:JSON.parse(sampleText.value)
   result.textContent=normalizeResolution(parseRuleResponse(rule,response,url),url,{}).stream
  }catch(e){result.textContent=e instanceof SyntaxError?'样例不是有效的 JSON':e.message}
 }
 const github=bindGithubSearch(existing,item=>{
  address.value=item.prefix
  name.value=''
  type.value='detect'
  after.value='json'
  film=null
  mode(false)
  verify()
 })
 function mode(paste,searching=false){
  github.stop()
  if(importing)pasted=doc.value
  importing=paste
  $('generateMode').setAttribute('aria-pressed',String(!paste&&!searching))
  $('importMode').setAttribute('aria-pressed',String(paste))
  $('githubMode').setAttribute('aria-pressed',String(searching))
  $('githubSearch').hidden=$('githubLines').hidden=!searching
  if(!searching)$('githubLines').open=false
  $('generatorFields').hidden=paste||searching
  $('trialBox').hidden=choose.hidden=submit.hidden=searching
  $('documentLabel').textContent=paste?'单站 JSON':'生成的 JSON'
  doc.readOnly=!paste
  doc.placeholder=paste?'粘贴一个站点的 JSON 配置':'填写接口后自动生成'
  doc.value=paste?pasted:''
  if(searching){resetTrial();showError('')}
  else methodChanged()
  $('toolBody').scrollTop=0
  if(!searching)(paste?doc:address).focus({preventScroll:true})
 }
 $('generateMode').onclick=()=>{if($('generatorFields').hidden)mode(false)}
 $('importMode').onclick=()=>{if(!importing)mode(true)}
 $('githubMode').onclick=()=>{if($('githubSearch').hidden)mode(false,true)}
 $('openStationTool').onclick=()=>{
  importing=false
  film=null
  address.value=name.value=rules.value=sampleText.value=pasted=''
  body.value=JSON.stringify({url:'{url}'},null,2)
  type.value='detect'
  after.value=lastShared='json'
  $('advancedStation').open=$('rulePreview').open=false
  tool.showModal()
  mode(false)
 }
 $('cancelTool').onclick=()=>tool.close()
 tool.oncancel=e=>{if(busy)e.preventDefault()}
 tool.onclose=()=>{
  if(tool.open||pickingFilm)return
  github.clear()
  film=null
  resetTrial()
  pasted=doc.value=address.value=sampleText.value=result.textContent=body.value=rules.value=''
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
