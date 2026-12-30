// Keep only the official page and playback metadata. Media URLs expire.
function bindWatchHistory(){
 const key='watchHistory.v1'
 const v=$('video'),panel=$('historyDialog'),confirm=$('historyConfirm')
 const list=$('historyList'),status=$('historyStatus')
 let remoteTime=null,remoteDuration=0
 let pending=null,current=null,lastWrite=0,suppressed=false
 let managing=false,items=[],removing=[],pausedToken=null
 const selectedIds=new Set()
 function read(){
  try{
   const rows=JSON.parse(localStorage.getItem(key)||'[]')
   return rows.filter(r=>r?.id&&official(r.url)===r.url&&Number.isFinite(r.time))
  }catch{return []}
 }
 function write(rows){
  try{
   if(rows.length)localStorage.setItem(key,JSON.stringify(rows))
   else localStorage.removeItem(key)
   return true
  }catch{
   const msg='本机存储不可用，观看历史未更新'
   if(panel.open)status.textContent=msg
   else toast(msg)
   return false
  }
 }
 function prepare(info){
  const url=official(info.url)
  pending=url?{...info,url,img:http(info.img)?.protocol==='https:'?info.img:''}:null
  suppressed=false
 }
 function save(){
  if(!current||suppressed)return
  lastWrite=Date.now()
  const duration=remoteDuration||(Number.isFinite(v.duration)?v.duration:0)
  const position=remoteTime??(Number.isFinite(v.currentTime)?v.currentTime:0)
  const complete=(remoteTime==null&&v.ended)||(duration>0&&position>=duration-2)
  const row={...current,time:lastWrite,duration,position:complete?0:position,complete}
  write([row,...read().filter(r=>r.id!==current.id)])
 }
 function playing(tv=false){
  if(!pending||suppressed||current||(!tv&&(v.paused||!v.videoWidth)))return
  // Switching routes can change the reported episode, even for the same page.
  if(pending.id){current=pending;save();return}
  const title=$('title').textContent
  const name=pending.name||title.replace(/\s*第\s*\d+\s*集.*$/,'').trim()
  const episode=pending.episode??data.selected_episode??null
  current=pending={...pending,name,title,episode,id:JSON.stringify([pending.url,String(episode??'')])}
  save()
 }
 function remote(seconds,duration=0){
  remoteTime=seconds
  remoteDuration=seconds==null?0:duration
  if(seconds!=null&&(Date.now()-lastWrite>=5000||(duration>0&&seconds>=duration)))save()
 }
 function detach(){
  save()
  remoteTime=null
  remoteDuration=0
  current=null
 }
 v.addEventListener('timeupdate',()=>{if(current&&Date.now()-lastWrite>=5000)save()})
 for(const event of ['pause','ended','seeked'])v.addEventListener(event,save)
 window.addEventListener('pagehide',save)
 document.addEventListener('visibilitychange',()=>{if(document.hidden)save()})

 const pad=n=>String(n).padStart(2,'0')
 function clock(seconds){
  const t=Math.floor(seconds||0)
  return (t>=3600?Math.floor(t/3600)+':':'')+pad(Math.floor(t/60)%60)+':'+pad(t%60)
 }
 const search=$('historySearch'),platform=$('historyPlatform'),pageSelect=$('historyPage')
 const pageSize=12
 let page=1,state='all',matches=[]
 function stamp(time){
  const d=new Date(time),today=new Date()
  const date=value=>new Date(value.getFullYear(),value.getMonth(),value.getDate()).getTime()
  const days=Math.round((date(today)-date(d))/86400000)
  const day=days===0?'今天':days===1?'昨天':(today.getFullYear()===d.getFullYear()?'':d.getFullYear()+'/')+pad(d.getMonth()+1)+'/'+pad(d.getDate())
  return day+' '+pad(d.getHours())+':'+pad(d.getMinutes())
 }
 function titleOf(r){
  return r.name+(r.episode!=null&&!/第\s*\d+\s*集/.test(r.name)?' · 第 '+r.episode+' 集':'')
 }
 function updateSelection(){
  $('historyCount').textContent='已选 '+selectedIds.size+' / '+matches.length
  $('historyAll').textContent=selectedIds.size===matches.length?'取消全选':matches.length>pageSize?'跨页全选':'全选'
  $('historyDelete').disabled=!selectedIds.size
  for(const box of list.querySelectorAll('input')){
   box.checked=selectedIds.has(box.value)
   box.parentElement.classList.toggle('marked',box.checked)
  }
 }
 function ask(records){
  removing=records
  $('historyQuestion').textContent=records.length===1?'删除《'+titleOf(records[0])+'》的观看记录？':'删除选中的 '+records.length+' 条观看记录？'
  confirm.showModal()
 }
 function card(r){
  const row=el('div',null,'history-row'),title=titleOf(r)
  if(managing){
   const box=el('input')
   box.type='checkbox';box.value=r.id
   box.setAttribute('aria-label','选择 '+title)
   box.onchange=()=>{
    if(box.checked)selectedIds.add(r.id)
    else selectedIds.delete(r.id)
    updateSelection()
   }
   row.append(box)
  }
  const main=el(managing?'div':'button',null,'history-item')
  const siteId=videoSite(r.url),siteName=sites[siteId]?.[0]||'视频'
  const poster=el('span',r.name.slice(0,2),'history-poster')
  poster.dataset.site=siteId
  poster.setAttribute('aria-hidden','true')
  if(r.img){
   const img=el('img')
   img.loading='lazy';img.referrerPolicy='no-referrer';img.alt=''
   img.onerror=()=>img.remove()
   img.src=r.img
   poster.append(img)
  }
  const info=el('span',null,'history-info')
  const progress=r.complete?'已看完':clock(r.position)+(r.duration?' / '+clock(r.duration):'')
  const bar=el('span',null,'history-track'),fill=el('i')
  fill.style.width=(r.complete?100:r.duration?Math.min(100,r.position*100/r.duration):0)+'%'
  bar.append(fill)
  const bottom=el('span',null,'history-play')
  if(!managing)bottom.append(el('span',r.complete?'重播':'继续播放','history-resume'))
  bottom.append(el('span',progress,'history-time'))
  const meta=el('small',siteName+' · '+stamp(r.time))
  meta.title=new Date(r.time).toLocaleString()
  info.append(el('strong',title),meta,bar,bottom)
  main.append(poster,info)
  row.append(main)
  if(!managing){
   main.title=title+(r.complete?' · 重新播放':' · 继续播放')
   main.onclick=()=>{
    pausedToken=null
    panel.close()
    start(r.url,r)
   }
   const remove=el('button',null,'remove-watch')
   remove.append($('historyTrash').content.cloneNode(true))
   remove.title='删除记录'
   remove.setAttribute('aria-label','删除 '+title)
   remove.onclick=()=>ask([r])
   row.append(remove)
  }
  return row
 }
 function showPage(n,scroll=true){
  const pages=Math.max(1,Math.ceil(matches.length/pageSize))
  page=Math.min(pages,Math.max(1,n))
  const first=(page-1)*pageSize
  list.replaceChildren(...matches.slice(first,first+pageSize).map(card))
  $('historyPager').hidden=pages===1
  $('historyRange').textContent=(first+1)+'–'+Math.min(matches.length,first+pageSize)+' / '+matches.length+' 条'
  $('historyPrev').disabled=page===1
  $('historyNext').disabled=page===pages
  if(pageSelect.length!==pages){
   pageSelect.replaceChildren(...Array.from({length:pages},(_,i)=>new Option((i+1)+' / '+pages,i+1)))
  }
  pageSelect.value=page
  if(scroll){
   $('historyScroll').scrollTop=0
   panel.scrollTop=0
  }
  updateSelection()
 }
 function draw(reset=true){
  selectedIds.clear()
  const term=search.value.replace(/\s/g,'').toLowerCase()
  matches=items.filter(r=>
   (state==='all'||!!r.complete===(state==='complete'))&&
   (!platform.value||String(videoSite(r.url))===platform.value)&&
   (!term||titleOf(r).replace(/\s/g,'').toLowerCase().includes(term)))
  if(!matches.length)managing=false
  for(const button of $('historyTabs').children)button.setAttribute('aria-pressed',button.dataset.state===state)
  $('historyTotal').textContent=(matches.length===items.length?'':matches.length+' / ')+items.length+' 条'
  $('historyTotal').hidden=!items.length
  $('historyEmpty').hidden=!!matches.length
  $('historyEmptyText').textContent=items.length?'没有符合条件的记录':'暂无观看记录'
  $('historyReset').hidden=!items.length
  $('historyManage').hidden=!matches.length
  $('historyManage').textContent=managing?'完成':'批量管理'
  $('historyActions').hidden=!managing
  panel.classList.toggle('managing',managing)
  showPage(reset?1:page,reset)
 }
 function resetFilters(){
  platform.value='';search.value='';state='all'
  draw()
 }
 search.oninput=platform.onchange=()=>draw()
 for(const tab of $('historyTabs').children)tab.onclick=()=>{state=tab.dataset.state;draw()}
 $('historyReset').onclick=resetFilters
 $('historyPrev').onclick=()=>showPage(page-1)
 $('historyNext').onclick=()=>showPage(page+1)
 pageSelect.onchange=()=>showPage(Number(pageSelect.value))
 $('showHistory').onclick=()=>{
  pausedToken=v.paused?null:playerToken
  if(!v.paused)v.pause()
  save()
  items=read()
  managing=false
  status.textContent=''
  const present=new Set(items.map(r=>videoSite(r.url)))
  platform.replaceChildren(new Option('全部平台',''))
  sites.forEach(([label],i)=>{if(present.has(i))platform.add(new Option(label,i))})
  platform.hidden=present.size<2
  resetFilters()
  panel.showModal();layout()
 }
 $('historyClose').onclick=()=>panel.close()
 $('historyManage').onclick=()=>{
  managing=!managing;draw(false)
 }
 $('historyAll').onclick=()=>{
  if(selectedIds.size===matches.length)selectedIds.clear()
  else for(const r of matches)selectedIds.add(r.id)
  updateSelection()
 }
 $('historyDelete').onclick=()=>ask(matches.filter(r=>selectedIds.has(r.id)))
 $('historyCancel').onclick=()=>confirm.close()
 $('historyAccept').onclick=()=>{
  const ids=new Set(removing.map(r=>r.id))
  confirm.close()
  const kept=read().filter(r=>!ids.has(r.id))
  if(!write(kept))return
  // Do not recreate a deleted entry on the next pause, seek or route switch.
  if(pending&&ids.has(pending.id)){suppressed=true;current=null}
  items=kept;removing=[]
  status.textContent='已删除 '+ids.size+' 条记录'
  draw(false)
 }
 panel.onclose=()=>{
  layout()
  if(pausedToken===playerToken&&mode==='player')v.play().catch(()=>{})
  pausedToken=null;items=[];matches=[];removing=[];selectedIds.clear();list.replaceChildren()
 }
 function back(){
  if(confirm.open)confirm.close()
  else if(panel.open)panel.close()
  else return false
  return true
 }
 return {prepare,playing,detach,back,remote}
}
