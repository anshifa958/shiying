function smartMedia(html){
 const raw=html.match(/\b(?:var|let|const)\s+raw\s*=\s*["']([^"']+)["']/)?.[1]
 if(!raw)return ''
 try{
  const u=http(raw.startsWith('https://')?raw:atob(raw))
  return u?.protocol==='https:'&&/\.(mp4|m3u8)$/i.test(u.pathname)?u.href:''
 }catch{return ''}
}
// Read the current page on every episode. Never persist an expiring src.
function htmlMedia(html,page){
 const raw=smartMedia(html)
 if(raw)return raw
 for(const [tag] of html.matchAll(/<(?:video|source)\b[^>]{1,16384}>/gi)){
  const attr=tag.match(/\ssrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i)
  if(!attr)continue
  const src=(attr[1]||attr[2]||attr[3]).replace(/&amp;/gi,'&').trim()
  if(!src||/[\s\\{}]/.test(src))continue
  try{
   const u=http(new URL(src,page).href)
   if(u?.protocol==='https:'&&/\.(?:mp4|m3u8|webm|m4v)$/i.test(u.pathname))return u.href
  }catch{}
 }
 return ''
}
function resourceEpisodes(text){
 return String(text||'').split('$$$')[0].split('#').map(s=>{
  const at=s.indexOf('$')
  return {label:at<0?'':s.slice(0,at),url:s.slice(at+1)}
 }).filter(v=>http(v.url)).map((e,i)=>({...e,episode:i+1,label:e.label||'第 '+(i+1)+' 集'}))
}

function readResourceId(j,{title}){
 const match=(j.list||[]).find(x=>x.name?.trim()===title&&/^\d+$/.test(x.id))
 if(!match)throw Error('本站未找到同名影片')
 return match.id
}
function readResourceList(details,{title}){
 const v=details.list?.[0]
 if(!v||v.vod_name?.trim()!==title)throw Error('资源名称不匹配')
 return resourceEpisodes(v.vod_play_url)
}
function readLXPage(text){
 const tag=text.match(/<div\b[^>]*data-player-page=[^>]*>/i)?.[0]||''
 const attr=name=>(tag.match(new RegExp('data-'+name+'="([^"]*)"'))?.[1]||'').replaceAll('&amp;','&')
 if(!attr('player-page')||!attr('video'))throw Error('解析站没有返回播放参数')
 return {url:attr('video'),code:attr('code'),player_page:attr('player-page')}
}
function readLXResult(d){
 if(!d.success||!d.url)throw Error(d.message||'当前线路不可用')
 return {...d,provider:d.interface_id,lines:Array.isArray(d.interfaces)?d.interfaces.filter(x=>x?.id!=null):[]}
}

function read937Result(d){
 return {d,lines:d?.line_ticket?d.lines:[],state:{ticket:d?.line_ticket}}
}
function readSmartPage(html){
 const stream=smartMedia(html)
 if(!stream)throw Error('未取得直链')
 return {stream_url:stream}
}
