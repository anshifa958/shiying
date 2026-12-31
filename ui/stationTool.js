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

function bindStationTool(validate,add){
 const tool=$('stationTool'),address=$('prefix'),type=$('type'),name=$('stationName')
 const after=$('stationAfter'),body=$('stationBody'),rules=$('stationRule')
 const doc=$('toolDocument'),error=$('toolError'),submit=$('submitStation')
 const sampleText=$('ruleSample'),result=$('ruleResult')
 for(const [key,entry] of sharedResponses)after.add(new Option(entry.label,key))
 after.add(new Option('自定义 · 仅本站','custom'))
 const choose=$('chooseFilm'),retry=$('retryTrial'),status=$('trialStatus')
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
  $('analysisLabel').hidden=true
  submit.disabled=true
  retry.hidden=!film
  retry.textContent='重新验证'
  $('trialTitle').textContent=film?'试播 · '+(film.title||http(film.url).hostname):'播放验证'
  choose.textContent=film?'换片验证':'选片验证'
  report(film?'请重新验证当前配置。':'从拾映片库选一部正片，有声试播通过后即可添加。')
 }
 async function verify(){
  let item=preview()
  if(!item||!film)return
  trial=new AbortController()
  const {signal}=trial
  retry.hidden=true
  $('trialBox').scrollIntoView({block:'nearest'})
  try{
   if(!importing&&type.value==='detect'){
    report('正在分析解析站响应…')
    const detected=await analyzeStation(item,film,signal)
    if(signal.aborted||!tool.open)return
    const text=stationText(detected.item)
    item=parseStationDocument(text)
    validate(item)
    doc.value=text
    $('documentLabel').textContent='分析生成的 JSON'
    $('analysisLabel').textContent='已识别 · '+detected.label
    $('analysisLabel').hidden=false
   }
   const size=await verifyStation(item,film,signal,report)
   if(signal.aborted||!tool.open)return
   verified=stationText(item)
   submit.disabled=false
   report('试播通过 · '+size+' · 一键添加将立即保存本站。','ok')
  }catch(e){
   if(signal.aborted)return
   report('验证失败 · '+String(e.message||'无法播放').slice(0,100),'error')
   retry.textContent='重试'
  }finally{
   if(!signal.aborted){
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
  if(!importing)$('documentLabel').textContent=type.value==='detect'?'预览 JSON · 选片后更新':'生成的 JSON'
  choose.disabled=retry.disabled=true
  if(!importing)doc.value=''
  if(!(importing?doc:address).value.trim())return
  try{
   if(!importing)doc.value=stationText(generate())
   const item=parseStationDocument(doc.value)
   validate(item)
   choose.disabled=retry.disabled=false
   return item
  }catch(e){showError(e.message)}
 }
 function methodChanged(){
  $('ruleEditor').hidden=!['json','post'].includes(type.value)
  $('prefixHint').textContent=type.value==='detect'?'仅填域名或路径时补上 ?url=。选片后自动分析响应，再用生成的配置试播。':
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
 function mode(paste){
  if(importing)pasted=doc.value
  importing=paste
  $('generateMode').setAttribute('aria-pressed',String(!paste))
  $('importMode').setAttribute('aria-pressed',String(paste))
  $('generatorFields').hidden=paste
  $('documentLabel').textContent=paste?'单站 JSON':'生成的 JSON'
  doc.readOnly=!paste
  doc.placeholder=paste?'粘贴一个站点的 JSON 配置':'填写接口后自动生成'
  doc.value=paste?pasted:''
  methodChanged()
  $('toolBody').scrollTop=0
  const field=paste?doc:address
  field.focus({preventScroll:true})
 }
 $('generateMode').onclick=()=>mode(false)
 $('importMode').onclick=()=>mode(true)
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
