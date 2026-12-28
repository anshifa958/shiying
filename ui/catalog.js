const channels=[['电视剧','100113','tv'],['电影','100173','movie'],['综艺','100109','variety'],['动漫','100119','cartoon']]
const qq='https://pbaccess.video.qq.com/'
const qqFeed=qq+'trpc.vector_layout.page_view.PageService/getPage?video_appid=3000010&vversion_platform=2'
const qqList=qq+'trpc.multi_vector_layout.mvl_controller.MVLPageHTTPService/getMVLPage?vversion_platform=2'
const iqFeed='https://mesh.if.iqiyi.com/portal/lw/v5/channel/recommend?page='
const bilFeed='https://api.bilibili.com/x/web-interface/'
function qqData(j){
 const cards=j.data?.CardList||[]
 const filters=[],items=[]
 for(const block of cards){
  for(const {params:p} of block.children_list?.list?.cards||[]){
   if(p.filter_value&&p.label_title)filters.push([p.label_title,p.filter_value])
   if(!p.cid||!p.title||block.type==='pc_carousel')continue
   items.push(qqItem(p,block.type==='pc_video'?p.vid:''))
  }
 }
 return {items,filters}
}
function qqItem(p,vid){
 return {title:p.title,desc:p.priority_sub_title||p.sub_title||p.stitle||p.rec_subtitle||p.second_title,
  img:p.image_url||p.new_pic_hz||p.new_pic_vt,tag:p.marklabel_1_prime_text||p.third_title,
  url:'https://v.qq.com/x/cover/'+p.cid+(vid?'/'+vid:'')+'.html'}
}
async function tencent(channel,filter){
 const id=channels[channel][1]
 if(filter){
  const j=await request(qqList,{page_params:{channel_id:id,filter_params:filter,page_id:'channel_list',page_type:'operation'}})
  const list=j.data?.modules?.normal?.cards?.[0]?.children_list?.poster_card?.cards||[]
  return {items:list.filter(v=>v.params.cid).map(({params:p})=>qqItem(p,p.first_vid_in_set||p.first_vid))}
 }
 const params={page_type:'channel',page_id:id,scene:'channel',new_mark_label_enabled:'1'}
 return qqData(await request(qqFeed,{page_params:params,page_bypass_params:{params:{...params,platform_id:'2',caller_id:'3000010',data_mode:'default',user_mode:'default'},scene:'channel'}}))
}
function iqData(j){
 const types={1:'电影',2:'电视剧',4:'动漫',6:'综艺',3:'纪录片',15:'少儿'}
 return (j.items||[]).flatMap(section=>(section.video||[]).flatMap(row=>(row.data||[]).map(v=>({
  title:v.title,desc:v.desc||v.description,img:v.image_url||v.image_cover,url:v.page_url,
  tag:v.sns_score>0?v.sns_score+' 分':types[v.channel_id],group:types[v.channel_id]||'其他'
 }))))
}
function youkuData(text){
 const match=text.match(/window\.__INITIAL_DATA__\s*=\s*(\{[^\n]*?\})\s*;\s*<\/script>/)
 if(!match)throw Error('优酷页面结构有变化')
 const j=JSON.parse(match[1].replace(/:\s*undefined(?=[,}])/g,':null'))
 const types={剧:'电视剧',漫:'动漫',影:'电影',综:'综艺',纪:'纪录片'}
 return j.moduleList.flatMap(m=>m.components.flatMap(c=>(c.itemList||[]).map(v=>{
  // previewInfo points at the autoplay clip, not necessarily an episode.
  const show=v.action_type==='JUMP_TO_SHOW'?v.action_value:v.action?.extra?.extraParams?.showid
  const group=v.lbTexts?.split('・')[0]
  return {title:v.title,desc:v.subtitle||v.desc,img:v.hImg||v.img,tag:v.lbTexts,group:v.action?.extra?.category||types[group]||group,
    badge:v.mark?.text,url:show&&/^[\w-]+$/.test(show)?'https://v.youku.com/video?s='+show:''}
 })))
}
function biliData(j){
 return (j.data?.list||[]).map(v=>({title:v.title,desc:v.owner?.name,group:v.tname,tag:v.tname,img:v.pic,url:'https://www.bilibili.com/video/'+v.bvid}))
}
async function catalog(site,channel,filter){
 if(site===0)return tencent(channel,filter)
 if(site===1){
  const pages=await Promise.allSettled([1,2,3].map(n=>request(iqFeed+n).then(iqData)))
  return {items:pages.flatMap(x=>x.value||[])}
 }
 if(site===2)return {items:youkuData(await request('https://www.youku.com/ku/webhome',null,true))}
 return {items:biliData(await request(bilFeed+(channel?'ranking/v2?rid=0&type=all':'popular?pn=1&ps=50')))}
}
function clean(items){
 const seen=new Set()
 return items.filter(v=>{
  const url=official(v.url)||(/^https:\/\/v\.youku\.com\/video\?s=[\w-]+$/.test(v.url)?v.url:'')
  if(!v.title||!url||!v.img||seen.has(url))return false
  seen.add(url)
  v.url=url
  v.img=String(v.img).replace(/^http:/,'https:').replace(/^\/\//,'https://')
  return true
 })
}
if(typeof module!=='undefined')module.exports={qqData,iqData,youkuData,biliData}
