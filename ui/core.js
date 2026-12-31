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
function media(d,base){
 for(const s of [d.stream_url,d.url,d.play_url,d.playUrl,d.data?.url,d.data?.stream_url,d.data]){
  if(typeof s!=='string'||!s.trim()||! /^(https?:\/\/|\/)/i.test(s))continue
  try{
   const u=http(new URL(s,base).href)
   if(u)return u.href
  }catch{ /* Try the next field when this URL is malformed. */ }
 }
 return ''
}
if(typeof module!=='undefined')module.exports={official,join,media,sample,initial}
