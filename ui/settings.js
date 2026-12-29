function bindStationSettings(){
 const panel=$('panel'),select=$('presets'),editor=$('stationEditor')
 const name=$('stationName'),prefix=$('prefix'),type=$('type'),error=$('stationError')
 const asDefault=$('asDefault'),add=$('addStation')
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
  $('builtinList').replaceChildren(...sources.map(([label,url])=>{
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
  name.value=entry?.name||''
  prefix.value=entry?.prefix||''
  type.value=entry?.type||'json'
  editor.hidden=false
  updateEditor()
  name.focus({preventScroll:true})
  $('customHeading').scrollIntoView({block:'start'})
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
  if(draft.some(item=>item!==editing&&item.name===label)||sources.some(([s])=>s.split(' ·')[0]===label))
   return invalid('站点名称已使用，请换一个名称。',name)
  const item={name:label,prefix:url,type:type.value}
  if(asDefault.checked)chosen=url
  else if(chosen===editing?.prefix)chosen=''
  if(editing)Object.assign(editing,item)
  else draft.push(item)
  finish()
  render()
  return true
 }
 select.onchange=()=>{
  if(select.value==='add'){select.value=chosen;if(commit())begin(null,true);return}
  chosen=select.value
  asDefault.checked=editing?.prefix===chosen
  updateEditor()
 }
 add.onclick=()=>{if(commit())begin(null,false)}
 $('discardStation').onclick=()=>{finish();updateEditor();add.focus()}
 editor.oninput=()=>{error.hidden=true}
 $('reset').onclick=()=>{
  finish()
  chosen=initial
  removed.clear()
  $('parallel').checked=true
  limit.value=defaultProbeLimit
  render()
 }
 $('closeSettings').onclick=$('cancel').onclick=()=>panel.close()
 panel.onclose=layout
 $('save').onclick=()=>{
  if(!commit())return
  const next={prefix:chosen,removed:presets.filter(p=>removed.has(p)),type:draft.find(c=>c.prefix===chosen)?.type||'auto',
   parallel:$('parallel').checked,probeLimitVersion:2,probeLimit:validProbeLimit(Number(limit.value)),custom:draft}
  try{localStorage.setItem('config',JSON.stringify(next))}
  catch{return alert('保存失败，请检查可用存储空间。')}
  const stationsChanged=next.prefix!==config.prefix||next.parallel!==config.parallel||
   JSON.stringify(next.removed)!==JSON.stringify(config.removed)||
   JSON.stringify(next.custom)!==JSON.stringify(config.custom)
  config=next
  panel.close()
  if(source&&mode==='player'){
   if(stationsChanged){data={};stationCache.clear();resolveVideo()}
   else setProbeLimit?.(config.probeLimit)
  }
 }
 function openSettings(){
  draft=config.custom.map(c=>({...c}))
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
