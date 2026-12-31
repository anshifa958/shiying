function bindStationSettings(){
 if(stationWarnings.length){
  $('stationFilesWarning').hidden=false
  $('stationFilesWarning').textContent='已忽略无效配置文件 '+stationWarnings.join('、')
 }
 const panel=$('panel'),select=$('presets'),editor=$('stationEditor')
 const name=$('stationName'),prefix=$('prefix'),type=$('type'),error=$('stationError')
 const asDefault=$('asDefault'),add=$('addStation')
 const limit=$('probeLimit')
 const rules=$('stationRule'),sampleText=$('ruleSample'),result=$('ruleResult')
 const after=$('stationAfter'),body=$('stationBody')
 for(const [key,entry] of sharedResponses)after.add(new Option(entry.label,key))
 after.add(new Option('自定义 · 仅本站','custom'))
 let lastShared
 function updateRuleEditor(){
  $('ruleEditor').hidden=type.value==='auto'
  $('prefixHint').hidden=type.value==='post'
  $('bodyEditor').hidden=type.value!=='post'
  $('customAfter').hidden=after.value!=='custom'
  result.textContent=''
 }
 type.onchange=updateRuleEditor
 after.onchange=()=>{
  if(after.value!=='custom')lastShared=after.value
  else if(!rules.value)rules.value=JSON.stringify(sharedResponses.get(lastShared).template,null,2)
  updateRuleEditor()
 }
 function readRule(){
  function parse(input,label){
   try{return JSON.parse(input.value)}catch{throw Error('规则中的'+label+'不是有效的 JSON')}
  }
  const rule={version:1,method:type.value==='post'?'POST':'GET'}
  if(rule.method==='POST')rule.body=parse(body,'请求体')
  rule.after=after.value==='custom'?parse(rules,'后处理'):after.value
  if(after.value==='custom'&&typeof rule.after==='string')throw Error('规则需要 JSON 对象')
  return checkRule(rule,prefix.value.trim())
 }
 $('tryRule').onclick=()=>{
  try{
   const rule=readRule()
   const {url}=ruleRequest(rule,prefix.value.trim(),{url:sample,title:'示例',ep:1})
   const response=responseFor(rule).format==='text'?sampleText.value:JSON.parse(sampleText.value)
   const reply=parseRuleResponse(rule,response,url)
   result.textContent=normalizeResolution(reply,url,{}).stream
  }catch(e){result.textContent=e instanceof SyntaxError?'样例不是有效的 JSON':e.message}
 }
 for(const n of probeLimits)limit.add(new Option(String(n),n))
 let draft,chosen,editing,removed
 function explainMode(){
  $('parallelHint').textContent=$('parallel').checked?'向预置站和自定义站同时发送片名或播放页链接':'仅向默认解析站发送片名或播放页链接'
 }
 $('parallel').onchange=explainMode
 function updateEditor(){
  const active=!editor.hidden
  $('stationHint').hidden=active||draft.length>0
  $('stationCount').textContent=draft.length
  $('addText').textContent=active?'继续添加':'添加'
  $('discardStation').textContent=editing?'取消编辑':'取消添加'
  for(const [i,row] of Array.from($('customList').children).entries()){
   row.hidden=draft[i]===editing
   row.querySelector('.default-badge').hidden=draft[i].prefix!==chosen
  }
 }
 function render(){
  explainMode()
  const builtins=el('optgroup'),custom=el('optgroup')
  builtins.label='预置站'
  custom.label='自定义站'
  chosen=availablePrefix(chosen,removed,draft)
  $('builtinCount').textContent=(presets.length-removed.size)+' / '+presets.length
  $('builtinList').replaceChildren(...sources.map(({name:label,prefix:url})=>{
   const deleted=removed.has(url),host=http(url).hostname
   if(!deleted)builtins.append(new Option(label+' · '+host,url))
   const row=el('div',null,'builtin-row'),info=el('div')
   const button=el('button',deleted?'恢复':'删除')
   row.classList.toggle('removed',deleted)
   info.append(el('strong',label),el('small',host))
   button.onclick=()=>{
    if(deleted)removed.delete(url)
    else removed.add(url)
    render()
   }
   row.append(info,button)
   return row
  }))
  $('customList').replaceChildren()
  for(const entry of draft){
   custom.append(new Option(entry.name,entry.prefix))
   const row=el('div',null,'custom-row'),info=el('div')
   const title=el('div',null,'custom-title')
   title.append(el('strong',entry.name),el('span','默认','default-badge'))
   info.append(title,el('small',http(entry.prefix).host))
   const edit=el('button','编辑'),remove=el('button','删除')
   edit.onclick=()=>{if(commit())begin(entry,false)}
   remove.onclick=()=>{
    draft=draft.filter(item=>item!==entry)
    render()
   }
   row.append(info,edit,remove)
   $('customList').append(row)
  }
  select.replaceChildren()
  if(!chosen){
   const empty=new Option('暂无解析站','')
   empty.disabled=true
   select.append(empty)
  }
  if(builtins.children.length)select.append(builtins)
  if(draft.length)select.append(custom)
  select.append(new Option('＋ 添加自定义站','add'))
  select.value=chosen
  updateEditor()
 }
 function begin(entry,preferDefault){
  editing=entry
  asDefault.checked=preferDefault||entry?.prefix===chosen
  $('stationTransfer').open=false
  $('stationDocument').value=''
  $('stationFileName').textContent=entry?.id?entry.id+'.json':'保存后生成独立文件'
  fillStation(entry)
  editor.hidden=false
  updateEditor()
  name.focus({preventScroll:true})
  $('customHeading').scrollIntoView({block:'start'})
 }
 function fillStation(entry){
  name.value=entry?.name||''
  prefix.value=entry?.prefix||''
  const rule=entry?.rule
  type.value=entry?.type==='auto'?'auto':rule?.method==='POST'?'post':'json'
  body.value=JSON.stringify(rule?.body||{url:'{url}'},null,2)
  const custom=rule&&typeof rule.after==='object'
  lastShared=sharedResponses.has(rule?.after)?rule.after:'json'
  after.value=custom?'custom':lastShared
  rules.value=custom?JSON.stringify(rule.after,null,2):''
  sampleText.value=result.textContent=''
  $('rulePreview').open=false
  updateRuleEditor()
 }
 $('readStation').onclick=()=>{
  const doc=$('stationDocument')
  const count=stationWarnings.length
  const [entry]=readStationFiles([{id:'import',text:doc.value}],false)
  stationWarnings.length=count
  if(!entry)return invalid('请粘贴单个有效的自定义站 JSON。',doc)
  fillStation(entry)
  error.hidden=true
  name.focus()
 }
 $('writeStation').onclick=()=>{
  const url=prefix.value.trim(),doc=$('stationDocument')
  if(!stationKey(url))return invalid('请先填写 HTTPS 接口地址。',prefix)
  try{
   const item=stationForm(name.value.trim()||http(url).hostname,url)
   doc.value=stationText(item)
   doc.focus();doc.select();error.hidden=true
  }catch(e){invalid(e.message,prefix)}
 }
 function finish(){
  editor.hidden=true
  error.hidden=true
  editing=null
 }
 function invalid(message,field){
  error.textContent=message
  error.hidden=false
  field.focus()
  error.scrollIntoView({block:'nearest'})
  return false
 }
 function commit(){
  if(editor.hidden)return true
  const url=prefix.value.trim(),key=stationKey(url)
  if(!key||/\s/.test(url)||http(url).hash)return invalid('请输入有效的 HTTPS 解析接口，不要包含空格或片段。',prefix)
  if(directPrefix(url)!==url||presets.some(p=>stationKey(p)===key)||
     draft.some(item=>item!==editing&&stationKey(item.prefix)===key))
   return invalid('这个接口已存在或已停用，请更换地址。',prefix)
  const label=name.value.trim()||http(url).hostname
  if(draft.some(item=>item!==editing&&item.name===label)||sources.some(({name})=>name.split(' ·')[0]===label))
   return invalid('站点名称已使用，请换一个名称。',name)
  let item
  try{item=stationForm(label,url)}
  catch(e){return invalid(e.message,/请求体/.test(e.message)?body:after.value==='custom'?rules:prefix)}
  if(asDefault.checked)chosen=url
  else if(chosen===editing?.prefix)chosen=''
  if(editing)draft[draft.indexOf(editing)]=item
  else draft.push(item)
  finish()
  render()
  return true
 }
 function stationForm(label,url){
  const item={...(editing?.id?{id:editing.id}:{}),name:label,prefix:url,type:type.value}
  if(item.type!=='auto'){
   const rule=readRule()
   if(rule.method==='POST'||rule.after!=='json'||/\{(title|episode)\}/.test(url)||url.split('{url}').length>2){
    item.type='rule'
    item.rule=rule
   }
  }
  return item
 }
 select.onchange=()=>{
  if(select.value==='add'){select.value=chosen;if(commit())begin(null,true);return}
  chosen=select.value
  asDefault.checked=editing?.prefix===chosen
  updateEditor()
 }
 add.onclick=()=>{if(commit())begin(null,false)}
 $('discardStation').onclick=()=>{finish();updateEditor();add.focus()}
 editor.oninput=()=>{error.hidden=true;result.textContent=''}
 $('reset').onclick=()=>{
  finish()
  chosen=initial
  removed.clear()
  $('parallel').checked=true
  limit.value=defaultProbeLimit
  render()
 }
 $('closeSettings').onclick=$('cancel').onclick=()=>panel.close()
 panel.onclose=()=>{sampleText.value=result.textContent='';layout()}
 $('save').onclick=async()=>{
  if(!commit())return
  const next={prefix:chosen,removed:presets.filter(p=>removed.has(p)),type:draft.find(c=>c.prefix===chosen)?.type||'auto',
   parallel:$('parallel').checked,probeLimitVersion:2,probeLimit:validProbeLimit(Number(limit.value)),custom:draft}
  panel.inert=true
  try{await saveStationConfig(next)}
  catch{return alert('保存失败，请检查站点文件夹权限和可用空间。')}
  finally{panel.inert=false}
  const stationsChanged=next.prefix!==config.prefix||next.parallel!==config.parallel||
   JSON.stringify(next.removed)!==JSON.stringify(config.removed)||
   JSON.stringify(next.custom)!==JSON.stringify(config.custom)
  const previous=config
  config=next
  panel.close()
  if(source&&mode==='player'){
   if(stationsChanged){
    const enabled=new Set(stationConfig().map(s=>s.prefix))
    for(const key of stationCache.keys()){
     const old=previous.custom.find(s=>s.prefix===key)
     const now=next.custom.find(s=>s.prefix===key)
     if(!enabled.has(key)||JSON.stringify(old)!==JSON.stringify(now))stationCache.delete(key)
    }
    data={};resolveVideo()
   }
   else setProbeLimit?.(config.probeLimit)
  }
 }
 function openSettings(){
  draft=JSON.parse(JSON.stringify(config.custom))
  removed=new Set(config.removed)
  $('presetManager').open=false
  chosen=config.prefix
  $('parallel').checked=config.parallel
  limit.value=config.probeLimit
  finish()
  render()
  panel.showModal()
  $('settingsBody').scrollTop=0
  layout()
 }
 $('settings').onclick=openSettings
}
