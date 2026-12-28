'use strict'
const biliChannels=[['番剧',1],['国创',4],['综艺',7],['电影',2],['电视剧',5]]
const iqChannels=[2,1,6,4]
const ykChannels=['webtv','webmovie','webvariety','webcomic']
const channelNames=s=>(s===3?biliChannels:channels).map(c=>c[0])
const facetCache=new Map()
async function cached(key,fetch){
 if(!facetCache.has(key))facetCache.set(key,fetch().catch(e=>{facetCache.delete(key);throw e}))
 return facetCache.get(key)
}
function qqQuery(q){return new URLSearchParams({sort:'75',...q}).toString()}
function qqLibraryData(d,wide){
 const contents=d?.modules?.normal?.cards?.[0]?.children_list
 if(!contents)throw Error('腾讯片库暂不可用')
 const groups=new Map()
 for(const {params:p} of contents.filter_card?.cards||[]){
  const key=p.filter_key
  if(!key||!p.option_name)continue
  const group=groups.get(key)||{name:p.index_name,key,options:[]}
  const all=p.is_default_val==='1'&&key!=='sort'
  if(all)group.name=p.option_name==='全部'?'细分':p.option_name
  group.options.push([all?'全部':p.option_name,p.option_value])
  groups.set(key,group)
 }
 const items=(contents.poster_card?.cards||[]).filter(c=>c.params?.cid).map(({params:p})=>{
  let marks={}
  try{marks=JSON.parse(p.latest_mark_label||'{}')}catch{}
  const base=qqItem(p,p.first_vid_in_set||p.first_vid)
  return {...base,img:(wide?p.new_pic_hz:p.new_pic_vt)||base.img,desc:p.sub_title||base.desc,
   year:p.year,badge:marks?.[2]?.info?.text,tag:marks?.[4]?.info?.text||base.tag,detail:p.third_title}
 })
 return {items,facets:[...groups.values()],next:d.has_next_page?d.page_context:null}
}
async function qqLibrary(c,q,cursor){
 const payload={page_params:{channel_id:channels[c][1],filter_params:qqQuery(q),page_id:'channel_list',page_type:'operation'}}
 if(cursor)payload.page_context=cursor
 return qqLibraryData((await request(qqList,payload)).data,c===2)
}
function iqFacets(groups){
 const keys={排序:'mode',类型:'genre',地区:'region',时间:'market_release_date_level',付费:'is_purchase'}
 return groups.filter(g=>keys[g.group]).map(g=>{
  const key=keys[g.group]
  const options=key==='is_purchase'?[['全部',''],['免费','0'],['VIP','1']]:
   g.tags.map(t=>[t.text,t.text==='全部'?'':key==='region'||key==='genre'?t.text:t.query_value])
  return {name:g.group==='付费'?'资费':g.group,key,options}
 })
}
async function iqLibrary(c,q,page=1){
 const channel_id=iqChannels[c]
 const {genre,region,...params}=q
 const smart_tag=[genre,region].filter(Boolean).join(',')
 if(smart_tag)params.smart_tag=smart_tag
 const query=new URLSearchParams({channel_id,data_type:1,mode:11,page_id:page,ret_num:36,...params})
 const [j,facets]=await Promise.all([
  request('https://pcw-api.iqiyi.com/search/recommend/list?'+query),
  cached('iq'+c,async()=>iqFacets(await request('https://mesh.if.iqiyi.com/portal/lw/videolib/tag?channel_id='+channel_id+'&tagAdd=&selected_tag_name=undefined&version=17.124.27425&device='+sessionId+'&uid=&vip=0')))
 ])
 if(!j.data)throw Error('爱奇艺片库暂不可用')
 const items=(j.data.list||[]).map(v=>({
  title:v.name||v.title,url:v.playUrl,img:v.imageUrl,year:v.period?.slice(0,4),
  desc:v.people?.main_charactor?.map(x=>x.name).join(' ')||v.focus||v.categories?.join(' · '),
  tag:v.score>0?v.score+' 分':v.latestOrder>1&&c!==2?(v.latestOrder===v.videoCount?'全':'更新至')+v.latestOrder+'集':'',
  badge:v.exclusive?'独播':''
 }))
 return {items,facets,next:+j.data.has_next?page+1:null}
}
const biliIndex='https://api.bilibili.com/pgc/season/index/'
function biliFacets(d){
 return [{key:'order',name:'排序',options:d.order.map(o=>[o.name,o.field])},
  ...d.filter.map(f=>({key:f.field,name:f.name,options:f.values.map(v=>[v.name,v.keyword])}))]
}
async function biliLibrary(c,q,page=1){
 const st=biliChannels[c][1]
 const facets=await cached('b'+st,async()=>biliFacets((await request(biliIndex+'condition?season_type='+st+'&type=1')).data))
 const defaults=Object.fromEntries(facets.map(f=>[f.key,f.options[0][1]]))
 const query=new URLSearchParams({st,season_type:st,type:1,page,pagesize:24,sort:0,...defaults,...q})
 const d=(await request(biliIndex+'result?'+query)).data
 if(!d?.list)throw Error('哔哩哔哩片库暂不可用')
 return {facets,next:+d.has_next?page+1:null,items:d.list.map(v=>({
  title:v.title,img:v.cover,url:v.link||'https://www.bilibili.com/bangumi/play/ss'+v.season_id,
  badge:v.badge,desc:v.subTitle||v.order,tag:v.index_show||v.score
 }))}
}
function youkuUrl(c,q){
 const tokens=['type',channels[c][0]]
 for(const [key,value] of Object.entries(q))tokens.push(key.replace(/_([a-z])/g,(_,x)=>x.toUpperCase()),value)
 return 'https://www.youku.com/ku/'+ykChannels[c]+'/list?page=list&filter='+encodeURIComponent(tokens.join('_'))
}
async function youkuLibrary(c,q,count=0){
 const attempt=feedID,url=youkuUrl(c,q)
 const filter=new URL(url).searchParams.get('filter')
 const seen=count?new Set(rows.map(item=>item.url)):null
 let repeats=0
 if(!count)send('ykLoad',url)
 for(let n=0;n<36;n++){
  await new Promise(done=>setTimeout(done,320))
  if(attempt!==feedID)return
  const data=await new Promise((resolve,reject)=>{
   const id=++serial
   apiCalls.set(id,{resolve,reject})
   send('ykRead','',String(count),id)
  })
  if(attempt!==feedID)return
  if(data?.filter!==filter)continue
  if(data.pending)continue
  // Youku can append the entire first batch twice. Its scroll cursor counts
  // DOM cards, whereas the shelf counts distinct, displayable titles.
  if(seen&&data.next&&!clean(data.items).some(item=>!seen.has(item.url))){
   if(data.next<=count||++repeats>2)throw Error('优酷连续返回重复影片')
   count=data.next
   continue
  }
  return data
 }
 throw Error(count?'优酷未返回下一页':'优酷片库加载超时')
}
function libraryUrl(s,c,q={}){
 if(s===0)return 'https://v.qq.com/tv-series-list/v-index.html?'+new URLSearchParams({filter_params:qqQuery(q),page_id:'channel_list_second_page',channel_id:channels[c][1]})
 if(s===1)return 'https://www.iqiyi.com/list/'+['tv/全部剧集','movie/全部电影','zongyi/全部综艺','dongman/全部动漫'][c]+'.html'
 if(s===2)return youkuUrl(c,q)
 return 'https://www.bilibili.com/'+['anime','guochuang','variety','movie','tv'][c]+'/index/'+(Object.keys(q).length?'#'+new URLSearchParams({st:biliChannels[c][1],...q}):'')
}
const libraries=[qqLibrary,iqLibrary,youkuLibrary,biliLibrary]
