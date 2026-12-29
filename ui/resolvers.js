const resourcePrefix='https://wsyzy.cc/index.php/ajax/suggest?mid=1&wd='
const sources=[
 ['937 解析',initial],
 ['LX 解析 1','https://jx1.lxyy.club/index.php?url='],
 ['LX 解析','https://jx.lxyy.club/index.php?url='],
 ['无损云 · 按片名匹配',resourcePrefix,'resource'],
 ['臻享视听','https://aibox.eu.org/?url=','probe'],
 ['酥皮解析','https://art.txnp.cn/?url=','probe'],
 ['智能播放器','https://jiexi.bot.cd/?url=','smart'],
 ['爱豆解析','https://jx.aidouer.net/?url=','probe'],
 ['789 解析','https://jiexi.789jiexi.com/?url=','probe'],
 ['77FLV','https://jx.77flv.cc/?url=','probe'],
 ['M3U8TV','https://jx.m3u8.tv/jiexi/?url=','probe'],
 ['playm3u8','https://www.playm3u8.cn/jiexi.php?url=','probe'],
 ['ckplayer','https://www.ckplayer.vip/jiexi/?url=','probe'],
 ['ik9','https://yparse.ik9.cc/index.php?url=','probe']
]
const presets=sources.map(s=>s[1])
// Migrate previously saved presets without touching other custom JSON endpoints.
function directPrefix(prefix){
 switch(prefix){
  case 'https://bfq.txnp.cn/player?url=':return 'https://art.txnp.cn/?url='
  case 'https://bd.jx.cn/?url=':
  case 'https://api.qianqi.net/vip/?url=':return 'https://jiexi.bot.cd/?url='
  case 'https://jx.wmxz.online/?url=':
  case 'https://jx.202617.xyz/tv.php?url=':
  case 'https://free.maccms.xyz/?url=':return initial
  default:return prefix
 }
}
function stationKey(prefix){
 const u=http(prefix)
 return u?.protocol==='https:'?u.href:''
}
const probeLimits=[3,5,10],defaultProbeLimit=10
function validProbeLimit(n){
 return probeLimits.includes(n)?n:defaultProbeLimit
}
function availablePrefix(chosen,removed,custom){
 const available=presets.filter(p=>!removed.has(p)).concat(custom.map(c=>c.prefix))
 return available.includes(chosen)?chosen:available[0]||''
}
function loadStations(saved){
 const removed=presets.filter(p=>Array.isArray(saved.removed)&&saved.removed.includes(p))
 const prefix=directPrefix(saved.prefix)
 const custom=[]
 const used=new Set(presets.map(stationKey))
 function add(entry){
  const key=stationKey(entry?.prefix)
  if(!key||used.has(key)||directPrefix(entry.prefix)!==entry.prefix)return
  used.add(key)
  custom.push({prefix:entry.prefix,name:entry.name?.trim()||http(entry.prefix).hostname,
   type:entry.type==='auto'?'auto':'json'})
 }
 if(Array.isArray(saved.custom))saved.custom.forEach(add)
 // The previous version only persisted the active prefix.
 if(!presets.includes(prefix))add({prefix,type:saved.type})
 const selected=custom.find(c=>stationKey(c.prefix)===stationKey(prefix))
 const builtin=presets.find(p=>stationKey(p)===stationKey(prefix))
 const active=availablePrefix(selected?.prefix||builtin,new Set(removed),custom)
 const probeLimit=saved.probeLimitVersion===2?validProbeLimit(saved.probeLimit):defaultProbeLimit
 return {...saved,probeLimit,custom,removed,prefix:active,
  type:custom.find(c=>c.prefix===active)?.type||'auto'}
}
function smartMedia(html){
 const raw=html.match(/\bvar\s+raw\s*=\s*["']([^"']+)["']/)?.[1]
 if(!raw)return ''
 try{
  const u=http(raw.startsWith('https://')?raw:atob(raw))
  return u?.protocol==='https:'&&/\.(mp4|m3u8)$/i.test(u.pathname)?u.href:''
 }catch{return ''}
}
async function qqEpisodes(url){
 const match=url.match(/^https:\/\/v\.qq\.com\/x\/cover\/([\w-]+)(?:\/([\w-]+))?\.html/)
 if(!match)return []
 const endpoint=qq+'trpc.universal_backend_service.page_server_rpc.PageServer/GetPageData?video_appid=3000010&vplatform=2&vversion_name=8.2.95'
 const j=await request(endpoint,{page_params:{
  req_from:'web_vsite',page_id:'vsite_episode_list',page_type:'detail_operation',id_type:'1',page_size:'100',
  cid:match[1],vid:'',page_num:'0',detail_page_type:'1',req_type:'6',is_nocopyright:'false'
 },has_cache:1})
 const items=j.data?.module_list_datas?.[0]?.module_datas?.[0]?.item_data_lists?.item_datas||[]
 const list=items.map(x=>x.item_params).filter(p=>p?.cid===match[1]&&p.vid&&p.is_trailer!=='1').map((p,i)=>({
  episode:i+1,label:'第 '+(i+1)+' 集',title:p.play_title||p.title||'',
  url:'https://v.qq.com/x/cover/'+p.cid+'/'+p.vid+'.html'
 }))
 if(match[2]&&!list.some(v=>v.url===url))return []
 return list
}
function resourceEpisodes(text){
 return String(text||'').split('$$$')[0].split('#').map(s=>{
  const at=s.indexOf('$')
  return {label:at<0?'':s.slice(0,at),url:s.slice(at+1)}
 }).filter(v=>http(v.url)).map((e,i)=>({...e,episode:i+1,label:e.label||'第 '+(i+1)+' 集'}))
}
async function resourceSearch(name,ep,old,signal){
 if(!name)throw Error('无损云需要片名，请从推荐卡片进入')
 let entries=old?.resourceName===name?old.episode_options:null
 if(!entries){
  const j=await request(resourcePrefix+encodeURIComponent(name),null,false,signal)
  if(signal?.aborted)throw Error('已取消')
  const match=(j.list||[]).find(x=>x.name?.trim()===name&&/^\d+$/.test(x.id))
  if(!match)throw Error('无损云未找到同名影片')
  const details=await request('https://api.wsyzy.net/api.php/provide/vod/?ac=detail&ids='+match.id,null,false,signal)
  const v=details.list?.[0]
  if(!v||v.vod_name?.trim()!==name)throw Error('资源名称不匹配')
  entries=resourceEpisodes(v.vod_play_url)
 }
 const item=entries[ep-1]
 if(!item)throw Error('无损云没有该集')
 return {playback_title:name+' '+item.label,stream_url:item.url,episode_options:entries,selected_episode:ep,resourceName:name}
}
async function smartRequest(url,signal){
 const inner=new URL('https://jiexi.bot.cd/jx/')
 inner.searchParams.set('url',url)
 const stream=smartMedia(await request(inner.href,null,true,signal))
 if(!stream)throw Error('未取得直链')
 return {stream_url:stream}
}
if(typeof module!=='undefined')module.exports={resourceEpisodes,presets}
