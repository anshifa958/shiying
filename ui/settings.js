function bindStationSettings(){
 if(stationWarnings.length){
  $('stationFilesWarning').hidden=false
  $('stationFilesWarning').textContent='已忽略无效配置文件 '+stationWarnings.join('、')
 }
 const panel=$('panel'),select=$('presets'),editor=$('stationEditor')
 const doc=$('stationDocument'),error=$('stationError'),status=$('stationStatus')
 const limit=$('probeLimit')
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
  $('openStationTool').hidden=active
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
   edit.onclick=()=>{if(commit())begin(entry)}
   remove.onclick=()=>{
    status.textContent=''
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
  select.value=chosen
  updateEditor()
 }
 function begin(entry){
  editing=entry
  status.textContent=''
  doc.value=stationText(entry)
  $('stationFileName').textContent=entry.id?entry.id+'.json':''
  editor.hidden=false
  updateEditor()
  doc.focus({preventScroll:true})
  $('customHeading').scrollIntoView({block:'start'})
 }
 function finish(){
  editor.hidden=error.hidden=true
  doc.value=''
  editing=null
 }
 function validate(item,except=null){
  const key=stationKey(item.prefix)
  // A one-click addition must also be unique against changes still pending in Settings.
  const others=draft.filter(c=>c!==except)
  if(!except)others.push(...config.custom)
  if(directPrefix(item.prefix)!==item.prefix||presets.some(p=>stationKey(p)===key)||
     others.some(c=>stationKey(c.prefix)===key))
   throw Error('这个接口已存在或已停用，请更换地址。')
  if(others.some(c=>c.name===item.name)||sources.some(s=>s.name.split(' ·')[0]===item.name))
   throw Error('站点名称已使用，请换一个名称。')
 }
 function commit(){
  if(!editing)return true
  let item
  try{
   item=parseStationDocument(doc.value)
   validate(item,editing)
  }catch(e){
   error.textContent=e.message
   error.hidden=false
   doc.focus()
   error.scrollIntoView({block:'nearest'})
   return false
  }
  if(editing.id)item.id=editing.id
  if(chosen===editing.prefix)chosen=item.prefix
  draft[draft.indexOf(editing)]=item
  finish()
  render()
  return true
 }
 select.onchange=()=>{
  chosen=select.value
  updateEditor()
 }
 $('discardStation').onclick=()=>{finish();updateEditor();$('openStationTool').focus()}
 doc.oninput=()=>{error.hidden=true}
 // Save only this new file. Cancelling Settings must not undo it or commit other drafts.
 bindStationTool(validate,async item=>{
  const custom=[...config.custom,item]
  const prefix=availablePrefix(config.prefix,new Set(config.removed),custom)
  const next={...config,custom,prefix,type:custom.find(c=>c.prefix===prefix)?.type||'auto'}
  await persist(next)
  draft.push(item)
  render()
  status.textContent='已添加并保存「'+item.name+'」'
  status.scrollIntoView({block:'nearest'})
 })
 $('reset').onclick=()=>{
  finish()
  chosen=initial
  removed.clear()
  $('parallel').checked=true
  limit.value=defaultProbeLimit
  render()
 }
 $('closeSettings').onclick=$('cancel').onclick=()=>panel.close()
 panel.onclose=()=>{finish();layout()}
 $('save').onclick=async()=>{
  if(!commit())return
  const next={prefix:chosen,removed:presets.filter(p=>removed.has(p)),type:draft.find(c=>c.prefix===chosen)?.type||'auto',
   parallel:$('parallel').checked,probeLimitVersion:2,probeLimit:validProbeLimit(Number(limit.value)),custom:draft}
  panel.inert=true
  try{await persist(next)}
  catch(e){return alert(e.message)}
  finally{panel.inert=false}
  panel.close()
 }
 async function persist(next){
  try{await saveStationConfig(next)}
  catch{throw Error('保存失败，请检查站点文件夹权限和可用空间。')}
  const stationsChanged=next.prefix!==config.prefix||next.parallel!==config.parallel||
   JSON.stringify(next.removed)!==JSON.stringify(config.removed)||
   JSON.stringify(next.custom)!==JSON.stringify(config.custom)
  const previous=config
  config=next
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
  if(pickingFilm)return finishFilmPicker()
  status.textContent=''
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
