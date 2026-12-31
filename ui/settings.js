function bindStationSettings(){
 if(stationWarnings.length){
  $('stationFilesWarning').hidden=false
  $('stationFilesWarning').textContent='已忽略无效配置文件 '+stationWarnings.join('、')
 }
 const panel=$('panel'),editor=$('stationEditor')
 const doc=$('stationDocument'),error=$('stationError'),status=$('stationStatus')
 const limit=$('probeLimit')
 for(const n of probeLimits)limit.add(new Option(String(n),n))
 let draft,editing,removed,disabled
 function updateEditor(){
  const active=!editor.hidden
  $('stationHint').hidden=active
  $('openStationTool').hidden=active
  for(const row of $('customList').children){
   row.hidden=row.dataset.prefix===editing?.prefix
  }
 }
 function render(){
  const total=sources.length+draft.length-removed.size
  $('stationCount').textContent=(total-disabled.size)+' / '+total+' 启用'
  function stationRow(entry,builtin){
   const url=entry.prefix,deleted=removed.has(url),off=disabled.has(url)
   const row=el('div',null,'station-row '+(builtin?'builtin-row':'custom-row'))
   row.dataset.prefix=url
   row.classList.toggle('removed',deleted)
   row.classList.toggle('station-off',off)
   const info=el('div'),title=el('div',null,'custom-title')
   title.append(el('strong',entry.name))
   info.append(title,el('small',(deleted?'已删除 · ':off?'已禁用 · ':'')+
    (builtin?'内置':'自定义')+' · '+http(url).host))
   row.append(info)
   if(!builtin){
    const edit=el('button','编辑')
    edit.onclick=()=>{if(commit())begin(entry)}
    row.append(edit)
   }
   if(!deleted){
    const toggle=el('button',off?'启用':'禁用','toggle-station')
    toggle.onclick=()=>{
     if(off)disabled.delete(url)
     else disabled.add(url)
     render()
    }
    row.append(toggle)
   }
   const remove=el('button',deleted?'恢复':'删除','remove-station')
   remove.onclick=()=>{
    status.textContent=''
    disabled.delete(url)
    if(deleted)removed.delete(url)
    else if(builtin)removed.add(url)
    else draft=draft.filter(item=>item!==entry)
    render()
   }
   row.append(remove)
   return row
  }
  $('customList').replaceChildren(...draft.map(entry=>stationRow(entry,false)),
   ...sources.map(entry=>stationRow(entry,true)))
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
 function uniqueName(host){
  const names=new Set([...sources.map(s=>s.name.split(' ·')[0]),...draft.map(s=>s.name),...config.custom.map(s=>s.name)])
  let value=host
  for(let n=2;names.has(value);n++)value=host+' ('+n+')'
  return value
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
  if(disabled.delete(editing.prefix))disabled.add(item.prefix)
  draft[draft.indexOf(editing)]=item
  finish()
  render()
  return true
 }
 $('discardStation').onclick=()=>{finish();updateEditor();$('openStationTool').focus()}
 doc.oninput=()=>{error.hidden=true}
 // Concurrent trials can finish together. Build each snapshot after the previous
 // write, without committing unrelated edits in the open settings dialog.
 let writes=Promise.resolve()
 function write(task){
  const result=writes.then(task)
  writes=result.catch(()=>{})
  return result
 }
 function existing(){
  const smart=sources.filter(s=>s.kind==='smart').map(s=>new URL('/jx/?url=',s.prefix).href)
  return [...presets,...smart,...config.removed,...config.custom.map(c=>c.prefix),...draft.map(c=>c.prefix)]
 }
 // A successful trial hands its configuration to the writer. Closing the
 // tool cancels unfinished trials, but must not cancel queued writes.
 bindStationTool(validate,(entry,{automatic=false}={})=>write(async()=>{
  const item=parseStationDocument(stationText(entry))
  if(automatic){
   if(existing().some(p=>githubStationKey(p)===githubStationKey(item.prefix)))return false
   item.name=uniqueName(item.name)
  }
  validate(item)
  await persist({...config,custom:[...config.custom,item]},automatic)
  draft.push({...item})
  render()
  status.textContent='已添加并保存「'+item.name+'」'
  if(!automatic)status.scrollIntoView({block:'nearest'})
  return true
 }),existing,uniqueName)
 $('reset').onclick=()=>{
  finish()
  removed.clear()
  disabled.clear()
  limit.value=defaultProbeLimit
  render()
 }
 $('closeSettings').onclick=$('cancel').onclick=()=>panel.close()
 panel.onclose=()=>{finish();layout()}
 $('save').onclick=async()=>{
  if(!commit())return
  const next={disabled:[...disabled],removed:presets.filter(p=>removed.has(p)),
   probeLimitVersion:2,probeLimit:validProbeLimit(Number(limit.value)),custom:draft}
  panel.inert=true
  try{await write(()=>persist(next))}
  catch(e){return alert(e.message)}
  finally{panel.inert=false}
  panel.close()
 }
 async function persist(next,background=false){
  try{await saveStationConfig(next)}
  catch{throw Error('保存失败，请检查站点文件夹权限和可用空间。')}
  const stationsChanged=
   JSON.stringify(next.disabled)!==JSON.stringify(config.disabled)||
   JSON.stringify(next.removed)!==JSON.stringify(config.removed)||
   JSON.stringify(next.custom)!==JSON.stringify(config.custom)
  const previous=config
  config=next
  if(!background&&source&&mode==='player'){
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
  disabled=new Set(config.disabled)
  limit.value=config.probeLimit
  finish()
  render()
  panel.showModal()
  $('settingsBody').scrollTop=0
  layout()
 }
 $('settings').onclick=openSettings
}
