function qqResults(j){
 const list=j.data?.normalList?.itemList||[]
 const out=[]
 for(const item of list.flatMap(row=>[row,...(row.nestedDocs||[])])){
  const v=item.videoInfo
  if(!v?.title)continue
  const id=item.doc?.id
  const play=(v.playSites||[]).flatMap(s=>s.episodeInfoList||[]).map(e=>official(e.url)).find(Boolean)
  const own=v.playSites?.length&&!v.playSites.some(s=>s.enName==='qq')?'':v.coverDoc?'cover':v.videoDoc?'page':''
  const url=play||(id&&own?'https://v.qq.com/x/'+own+'/'+id+'.html':'')
  out.push({url,img:v.imgUrl,title:v.title.replace(/<[^>]*>|\u200b/g,''),desc:v.subTitle||[v.year,v.typeName].filter(Boolean).join(' · '),tag:v.typeName})
 }
 return out
}
function iqResults(j){
 const items=(j.data?.templates||[]).flatMap(t=>[t.albumInfo,...(t.intentAlbumInfos||[])]).filter(Boolean)
 return items.map(a=>{
  let url=a.pageUrl||a.playUrl
  const u=http(url)
  if(u?.hostname==='www.iqiyi.com'&&u.pathname==='/common/redirect.html')url=u.searchParams.get('url')
  if(!official(url))url=a.playUrl?.match(/third_play_url=(https?:\/\/[^;]+)/)?.[1]||url
  return {url,title:a.title?.replace(/（全网）/g,'').trim(),img:a.imgH||a.img,
   desc:a.promptDesc||a.year?.value||a.subscriptContent,tag:a.channel?.split?.(',')[0]}
 })
}
function htmlResults(raw,bili){
 // Keep third-party markup inert. Only extract the card text and public URLs.
 const tpl=document.createElement('template')
 tpl.innerHTML=raw
 const cards=tpl.content.querySelectorAll(bili?'.media-card,.bili-video-card':'a[href*="v_show/id_"]')
 return [...cards].map(c=>{
  const a=bili?c.querySelector('a[href*="/video/"],a[href*="/bangumi/play/"]'):c
  const img=c.querySelector('img')
  const title=c.querySelector('h3[title],a[title]')?.title||a?.title||img?.alt
  return {url:a?.getAttribute('href')?.replace(/^\/\//,'https://'),title:title?.replace(/<[^>]*>/g,''),
    img:img?.getAttribute('src')||img?.getAttribute('data-src'),desc:c.querySelector('.bili-video-card__info--author')?.textContent}
 })
}
function videoSite(url){
 const host=http(url)?.hostname||''
 return ['qq.com','iqiyi.com','youku.com','bilibili.com'].findIndex(s=>host.endsWith('.'+s))
}
async function searchSource(i,q){
 const key=encodeURIComponent(q)
 if(i===0)return qqResults(await request(qq+'trpc.videosearch.mobile_search.MultiTerminalSearch/MbSearch?vversion_platform=2',{
  version:'26022601',clientType:1,query:q,pagenum:0,pagesize:30,queryFrom:0,isneedQc:true
 }))
 if(i===1)return iqResults(await request('https://mesh.if.iqiyi.com/portal/lw/search/homePageV3?pageNum=1&pageSize=30&source=default&key='+key))
 const html=await request(sites[i][2]+key,null,true).catch(()=>'')
 const result=htmlResults(html,i===3)
 if(!result.length&&i===2){
  const feed=await catalog(2,0,'')
  return feed.items.filter(x=>x.title?.toLowerCase().includes(q.toLowerCase()))
 }
 return result
}
let term='',searchSite=-1
function drawSearch(){
 if(mode==='browse')return
 const counts=sites.map((_,i)=>rows.filter(v=>v.platform===i).length)
 buttons('platforms',['全部',...sites.map((s,i)=>s[0]+' '+counts[i])],searchSite+1,i=>{
  searchSite=i-1;drawSearch()
 })
 $('channels').replaceChildren()
 $('facets').hidden=true
 $('more').hidden=true
 $('start').classList.remove('library','wide')
 $('official').hidden=true
 const list=rows.filter(v=>searchSite<0||v.platform===searchSite)
 $('heading').textContent='“'+term+'” · '+list.length+' 条结果'
 if(!list.length&&!$('notice').textContent)$('notice').textContent='没有匹配结果，试试其他片名或平台。'
 else if(list.length&&$('notice').textContent.startsWith('没有匹配'))$('notice').textContent=''
 renderCards(list)
}
async function findVideos(q){
 const id=++feedID
 resetPaging();stop();send('clear');send('ykStop')
 term=q;searchSite=-1;rows=[];savedY=0
 view('start')
 $('address').value=q
 $('address').blur()
 $('notice').textContent='正在搜索四个平台…'
 drawSearch()
 const ordered=[site,...sites.map((_,i)=>i).filter(i=>i!==site)]
 const batches=Array(4).fill([])
 let pending=4
 await Promise.all(ordered.map(async(i,index)=>{
  try{batches[index]=clean(await searchSource(i,q))}
  catch{batches[index]=[]}
  if(id!==feedID)return
  rows=clean(batches.flat()).map(v=>({...v,platform:videoSite(v.url)})).filter(v=>v.platform>=0)
  const key=q.toLowerCase()
  const rank=v=>v.title.toLowerCase()===key?0:v.title.toLowerCase().startsWith(key)?1:v.title.toLowerCase().includes(key)?2:3
  rows.sort((a,b)=>rank(a)-rank(b))
  $('notice').textContent=--pending?'还有 '+pending+' 个平台正在搜索…':''
  drawSearch()
 }))
}
function returnToFeed(){
 term='';$('address').value='';$('official').hidden=false
 $('back').hidden=true
 savedY=0;scrollTo(0,0);load()
}
