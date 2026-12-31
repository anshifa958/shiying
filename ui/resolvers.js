const presets=sources.map(s=>s.prefix)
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
const probeLimits=[3,5,10],defaultProbeLimit=10
function validProbeLimit(n){
 return probeLimits.includes(n)?n:defaultProbeLimit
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
  custom.push({...(entry.id?{id:entry.id}:{}),prefix:entry.prefix,name:entry.name?.trim()||http(entry.prefix).hostname,
   type:customTypes.includes(entry.type)?entry.type:'json',
   ...(entry.type==='rule'?{rule:entry.rule}:{})})
 }
 if(Array.isArray(saved.custom))saved.custom.forEach(add)
 // The previous version only persisted the active prefix.
 if(!saved.stationIds&&!presets.includes(prefix))add({prefix,type:saved.type})
 const disabled=Array.isArray(saved.disabled)?[...new Set(saved.disabled)].filter(p=>
  !removed.includes(p)&&(presets.includes(p)||custom.some(c=>c.prefix===p))):[]
 const probeLimit=saved.probeLimitVersion===2?validProbeLimit(saved.probeLimit):defaultProbeLimit
 const {prefix:legacyPrefix,type:legacyType,parallel:legacyParallel,...settings}=saved
 return {...settings,probeLimit,custom,removed,disabled}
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

// Preserve the previous auto mode for custom aliases of built-in endpoints.
function customKind(c){
 if(c.type!=='auto')return c.type||'json'
 const u=http(c.prefix)
 if(u?.origin==='https://jx.937937.online'&&u.pathname==='/')return '937'
 if(['jx1.lxyy.club','jx.lxyy.club'].includes(u?.host)&&u.pathname==='/index.php')return 'lx'
 return 'json'
}
function stationConfig(){
 const custom=config.custom||[]
 const removed=new Set([...(config.removed||[]),...(config.disabled||[])])
 const list=[...presets.map(prefix=>({prefix,type:'auto'})),...custom].filter(c=>!removed.has(c.prefix))
 return list.map(c=>{
  const index=presets.indexOf(c.prefix)
  const station=sources[index]
  const rule=station?.rule||c.rule
  return {...c,index,kind:station?.kind||customKind(c),before:{...station?.before},after:{...station?.after},
   ...(rule?{rule:JSON.parse(JSON.stringify(rule))}:{}),name:c.name||station?.name.split(' ·')[0]||http(c.prefix).hostname}
 })
}
