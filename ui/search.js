const featureTypes=new Set(['电视剧','剧集','网络剧','电影','综艺','动漫','动画','番剧','国创'])
const extraTitle=/预告(?!犯)|先导片|花絮|片花|片段|精剪|混剪|速看|解说|看完全集|分钟看完|拍摄幕后|幕后特辑|抢先看|彩蛋合集|主题曲|音乐短片|(?:^|[\s·：:])MV$/i
const notReleased=/预约|即将上线|即将上映|敬请期待|预告|预热|未开播|未上映/
function searchKey(title){
 return title.normalize('NFKC').toLowerCase().replace(/[\s·《》“”()：:！!？?,，。-]/g,'')
}
function isFeature(item){
 return featureTypes.has(item.group||item.tag)&&!!item.title&&!extraTitle.test(item.title)&&!notReleased.test(item.badge||'')
}
function featureResults(items){
 return clean(items.filter(isFeature))
}
function qqResults(j,q){
 // Tencent sometimes puts the albums in areaBoxList and only clips in normalList.
 const sections=[j.data?.normalList,...(j.data?.areaBoxList||[])]
 const list=sections.flatMap(s=>s?.itemList||[])
 const key=searchKey(q)
 const out=[]
 for(const item of list.flatMap(row=>[row,...(row.nestedDocs||[])])){
  const v=item.videoInfo
  if(!v?.title||!v.coverDoc||Number(v.status)===1)continue
  const title=v.title.replace(/<[^>]*>|\u200b/g,'').trim()
  if(!searchKey(title).includes(key))continue
  const play=(v.playSites||[]).filter(s=>s.enName==='qq').flatMap(s=>s.episodeInfoList||[])
   .find(e=>official(e.url).startsWith('https://v.qq.com/x/cover/')&&!notReleased.test(e.title))
  // Unreleased albums can link to a trailer even when the button says "立即播放".
  if(!play||!(v.coverDoc.timeLong>0))continue
  out.push({url:play.url,img:v.imgUrl,title,desc:v.subTitle||[v.year,v.typeName].filter(Boolean).join(' · '),tag:v.typeName})
 }
 return out
}
function iqResults(j){
 const items=(j.data?.templates||[]).flatMap(t=>[t.albumInfo,...(t.intentAlbumInfos||[])]).filter(Boolean)
 return items.flatMap(a=>{
  if(a.uploader||a.isMiniDrama||notReleased.test([a.btnText,a.subscriptContent,a.promptDesc].join(' ')))return []
  let url=a.pageUrl||a.playUrl?.match(/third_play_url=(https?:\/\/[^;]+)/)?.[1]||a.playUrl
  const u=http(url)
  if(u?.hostname==='www.iqiyi.com'&&u.pathname==='/common/redirect.html')url=u.searchParams.get('url')
  if(/immersiveShort/i.test(url)||!/^https:\/\/(?:www\.iqiyi\.com\/v_|v\.qq\.com\/x\/cover\/|v\.youku\.com\/v_show\/|www\.bilibili\.com\/bangumi\/play\/)/.test(official(url)))return []
  return {url,title:a.title?.replace(/（全网）/g,'').trim(),img:a.imgH||a.img,
   desc:a.promptDesc||a.year?.value||a.subscriptContent,tag:a.channel?.split?.(',')[0]}
 })
}
function htmlResults(raw,bili){
 // Keep third-party markup inert. Only extract the card text and public URLs.
 const tpl=document.createElement('template')
 tpl.innerHTML=raw
 const cards=tpl.content.querySelectorAll(bili?'.media-card':'a[href*="youku.com/video?s="],a[href*="v_show/id_"][data-showid]')
 return [...cards].flatMap(c=>{
  const a=bili?c.querySelector('a[href*="/bangumi/play/"]'):c
  let url=a?.getAttribute('href')?.replace(/^\/\//,'https://')
  if(!url)return []
  if(bili){
   if(!official(url).startsWith('https://www.bilibili.com/bangumi/play/'))return []
  }else{
   const show=a.dataset.showid||http(url)?.searchParams.get('s')
   if(!show||!/^[\w-]+$/.test(show))return []
   url='https://v.youku.com/video?s='+show
  }
  const img=c.querySelector('img')
  const title=c.querySelector('h3[title],a[title]')?.title||a?.title||img?.alt
  const tag=bili?c.querySelector('.media-card-content-head-title-tag')?.textContent.trim():c.dataset.category
  const badge=c.querySelector('.media-card-image-tag')?.textContent.trim()
  const desc=c.querySelector('.media-card-content-head-label')?.textContent.trim()||tag
  if(notReleased.test(desc))return []
  return {url,title:title?.replace(/<[^>]*>/g,''),tag,badge,desc,
    img:img?.getAttribute('src')||img?.getAttribute('data-src')}
 })
}
function videoSite(url){
 const host=http(url)?.hostname||''
 return ['qq.com','iqiyi.com','youku.com','bilibili.com'].findIndex(s=>host.endsWith('.'+s))
}
async function searchSource(i,q){
 const key=encodeURIComponent(q)
 if(i===0){
  const data=await request(qq+'trpc.videosearch.mobile_search.MultiTerminalSearch/MbSearch?vversion_platform=2',{
   version:'26022601',clientType:1,query:q,pagenum:0,pagesize:30,queryFrom:0,isneedQc:true
  })
  return featureResults(qqResults(data,q))
 }
 if(i===1){
  const data=await request('https://mesh.if.iqiyi.com/portal/lw/search/homePageV3?pageNum=1&pageSize=30&source=default&key='+key)
  return featureResults(iqResults(data))
 }
 const html=await request(sites[i][2]+key,null,true).catch(()=>'')
 const result=featureResults(htmlResults(html,i===3))
 if(!result.length&&i===2){
  const feed=await catalog(2,0,'')
  return featureResults(feed.items).filter(x=>searchKey(x.title).includes(searchKey(q)))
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
 $('heading').textContent='“'+term+'” · '+list.length+' 部正片'
 if(!list.length&&!$('notice').textContent)$('notice').textContent='没有匹配的正片，试试其他片名或平台。'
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
  try{batches[index]=await searchSource(i,q)}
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
