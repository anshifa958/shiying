'use strict'
let query={},facets=[],nextPage=null,expanded=false,webSite=0
function webNav(){
 buttons('platforms',sites.map(s=>s[0]),webSite,i=>{
  webSite=i
  browse(i===site?libraryUrl(site,channel,query):libraryUrl(i,0))
 })
}
function nav(){
 if(mode==='browse')return webNav()
 buttons('platforms',sites.map(s=>s[0]),site,i=>{
  if(i===site)return
  site=i;channel=0;changeShelf()
 })
 buttons('channels',channelNames(site),channel,i=>{
  if(i===channel)return
  channel=i;changeShelf()
 })
}
function changeShelf(){
 query={};facets=[];expanded=false
 if(site!==2)send('ykStop')
 scrollTo(0,0)
 load()
}
function drawFacets(){
 const box=$('facets')
 const offsets=new Map([...box.querySelectorAll('.choices')].map(r=>[r.dataset.key,r.scrollLeft]))
 box.replaceChildren()
 box.hidden=false
 for(const [index,{name,key,options}] of facets.entries()){
  if(!options.length||(!expanded&&index>=4&&query[key]==null))continue
  const row=el('div',null,'facet'),choices=el('div',null,'choices')
  choices.dataset.key=key
  row.append(el('span',name),choices)
  for(const [i,[label,value]] of options.entries()){
   const active=value===(query[key]??options[0][1])
   const button=el('button',label,active?'active':'')
   button.setAttribute('aria-pressed',String(active))
   button.onclick=()=>{
    if(active)return
    if(key==='itype')for(const f of facets)if(f.key.startsWith('itype'))delete query[f.key]
    if(i===0)delete query[key]
    else query[key]=value
    load()
   }
   choices.append(button)
  }
  box.append(row)
  choices.scrollLeft=offsets.get(key)||0
 }
 const tools=el('div',null,'facet-tools')
 if(facets.length>4){
  const toggle=el('button',expanded?'收起筛选 ∧':'展开筛选 ∨')
  toggle.onclick=()=>{expanded=!expanded;drawFacets()}
  tools.append(toggle)
 }
 if(Object.keys(query).length){
  const reset=el('button','重置筛选')
  reset.onclick=()=>{query={};box.replaceChildren();load()}
  tools.append(reset)
 }
 box.append(tools)
}
// Observe only after a successful page. An error leaves the manual retry available.
const pageObserver=new IntersectionObserver(entries=>{
 if(mode!=='start'||term||document.querySelector('dialog[open]')||!nextPage||loadingPage||manualRetry)return
 if(entries.some(e=>e.isIntersecting)&&$('more').getBoundingClientRect().top<innerHeight+250)load(true)
},{rootMargin:'0px 0px 250px 0px'})
let loadingPage=false,manualRetry=false
function resetPaging(){
 pageObserver.disconnect()
 loadingPage=false;manualRetry=false;nextPage=null
 $('more').hidden=true
}
async function load(append=false){
 if(append&&(!nextPage||loadingPage||term||mode!=='start'))return
 pageObserver.disconnect()
 loadingPage=true;manualRetry=false
 const id=++feedID
 const cursor=append?nextPage:undefined
 $('start').classList.add('library')
 $('start').classList.toggle('wide',site===0&&channel===2)
 $('official').hidden=false
 const more=$('more')
 more.hidden=!append
 more.disabled=true
 more.textContent='正在加载更多…'
 if(!append){
  rows=[];nextPage=null
  $('grid').replaceChildren()
  nav();drawFacets()
 }
 $('notice').textContent=append?'':'正在读取'+sites[site][0]+' · '+channelNames(site)[channel]+'片库…'
 try{
  const result=await libraries[site](channel,{...query},cursor)
  if(id!==feedID)return
  if(result.facets.length&&!append){
   facets=result.facets
   drawFacets()
  }
  const before=rows.length
  rows=clean([...rows,...result.items])
  nextPage=rows.length>before?result.next:null
  renderCards(rows.slice(before),append)
  more.hidden=!nextPage
  more.textContent='加载更多'
  $('notice').textContent=rows.length?'':'暂时没有符合条件的影片，请调整筛选。'
 }catch(e){
  if(id!==feedID)return
  if(append){
   manualRetry=true
   more.textContent='加载失败，点击重试'
   more.title=e.message
  }else $('notice').textContent=e.message+'，可刷新重试或浏览官网。'
 }finally{
  if(id===feedID){
   loadingPage=false;more.disabled=false
   if(nextPage&&!manualRetry){
    more.removeAttribute('title')
    pageObserver.observe(more)
   }
  }
 }
}
