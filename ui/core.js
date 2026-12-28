const sample = 'https://v.qq.com/x/cover/mzc00200fhhxx8d/v0046des2cr.html'
const initial = 'https://jx.937937.online/?url='
const sites = [
 ['腾讯视频','https://v.qq.com/','https://v.qq.com/x/search/?q='],
 ['爱奇艺','https://www.iqiyi.com/','https://www.iqiyi.com/so/q_'],
 ['优酷','https://www.youku.com/','https://so.youku.com/search_video/q_'],
 ['哔哩哔哩','https://www.bilibili.com/','https://search.bilibili.com/all?keyword=']
]
function http(str){
 try {
  const u=new URL(str)
  return /^https?:$/.test(u.protocol)&&!u.username&&!u.password ? u : null
 }catch{return null}
}
function official(str){
 const u=http(str)
 if(!u||u.port)return ''
 const h=u.hostname,p=u.pathname
 const out=(path,query='')=>'https://'+path+query
 if(['v.qq.com','m.v.qq.com'].includes(h)){
  if(/^\/x\/(?:cover\/[\w-]+(?:\/[\w-]+)?|page\/[\w-]+)\.html$/.test(p))return out('v.qq.com'+p)
  if(/^\/x\/(?:m\/)?play(?:\.html|\/)?$/.test(p)){
   const c=u.searchParams.get('cid'),v=u.searchParams.get('vid')
   if(v&&/^\w+$/.test(v))return out('v.qq.com/x/'+(c&&/^\w+$/.test(c)?'cover/'+c+'/':'page/')+v+'.html')
  }
 }
 if(/^(?:(?:m|www)\.)?iqiyi\.com$/.test(h)&&/^\/(?:v|w)_[\w-]+\.html$/.test(p))return out('www.iqiyi.com'+p)
 if(/^(?:v|m|m\.v|www)\.youku\.com$/.test(h)&&/^\/v_show\/id_[\w=%+-]+\.html$/.test(p))return out('v.youku.com'+p)
 if(/^(?:(?:m|www)\.)?bilibili\.com$/.test(h)&&/^\/(?:video\/(?:BV\w+|av\d+)|bangumi\/play\/(?:ep|ss)\d+)\/?$/i.test(p)){
  const n=u.searchParams.get('p')
  return out('www.bilibili.com'+p,n&&/^[1-9]\d*$/.test(n)?'?p='+n:'')
 }
 return ''
}
function join(prefix,url){
 return prefix.includes('{url}')?prefix.replace('{url}',encodeURIComponent(url)):prefix+url
}
function requestFor(config,source,data={},change={}){
 const page=join(config.prefix,source)
 const u=http(page)
 if(!u)throw Error('解析站地址无效')
 if(config.type==='json') return {url:page}
 if(['jx1.lxyy.club','jx.lxyy.club'].includes(u.host)&&u.pathname==='/index.php')return {lx:page}
 if(u.origin!=='https://jx.937937.online'||u.pathname!=='/')return {url:page}
 const api=u.origin+'/api.php?'
 const q=new URLSearchParams({action:'resolve',url:source})
 if(change.line){
  if(!data.line_ticket)throw Error('线路信息已过期，请重试')
  return {url:api+new URLSearchParams({action:'line',ticket:data.line_ticket,provider:change.line})}
 }
 if(change.episode!=null){
  if(!data.selected?.contentId)throw Error('未返回影片 ID，请切换解析站')
  q.set('content_id',data.selected.contentId)
  q.set('episode',change.episode)
 }
 return {url:api+q}
}
function media(d,base){
 for(const s of [d.stream_url,d.url,d.play_url,d.playUrl,d.data?.url,d.data?.stream_url,d.data]){
  if(typeof s!=='string'||!s.trim()||! /^(https?:\/\/|\/)/i.test(s))continue
  const u=http(new URL(s,base).href)
  if(u)return u.href
 }
 return ''
}
if(typeof module!=='undefined')module.exports={official,join,requestFor,media,sample,initial}
