// Search only public repository metadata. Download static text matching the
// repository tree. No remote script, cookie, authorization or direct fallback.
function githubStationKey(value){
 try{
  const u=new URL(directPrefix(value.trim()))
  if(u.protocol!=='https:')return ''
  u.hash=''
  u.pathname=u.pathname.replace(/\/+$/,'')
  u.searchParams.sort()
  return u.href.replace(/%7Burl%7D/ig,'').replace(/\?$/,'')
 }catch{return ''}
}
function githubEndpoint(value){
 if(typeof value!=='string')return ''
 let s=value.trim().replace(/&amp;/g,'&').replace(/%7Burl%7D/ig,'{url}')
 if(s.length>512||!/^https:\/\//i.test(s)||/[\s\\#\x00-\x1f]/.test(s))return ''
 const u=http(s)
 if(!u||u.port||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname)||
    /(?:^|\.)(?:localhost|local|lan|invalid|example|internal|test|home|onion|nip\.io|sslip\.io|example\.com|example\.org|example\.net)$/i.test(u.hostname))return ''
 if(/[{}]/.test(s.replace('{url}',''))||/\.(m3u8|mp4|flv|js|jar|php\.txt)$/i.test(u.pathname))return ''
 for(const [key,val] of u.searchParams){
  if(/key|token|auth|cookie|password|secret|sign|session|^uid$|^pwd$/i.test(key)||/https?:\/\//i.test(val))return ''
 }
 if(s.includes('{url}'))return s
 return /[?&](url|v|link|vid|video|id|src|play|u)=$/i.test(s)?s:''
}
function githubCandidates(text,path){
 const rows=[]
 function add(value,name){
  const prefix=githubEndpoint(value)
  if(!prefix||rows.length>=200)return
  const label=typeof name==='string'?name.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,36):''
  rows.push({prefix,name:label||http(prefix).hostname})
 }
 const body=text.trim()
 if(body.startsWith('{')||body.startsWith('[')&&/\.json$/i.test(path)){
  let doc
  try{doc=JSON.parse(body)}catch{return rows}
  if(Array.isArray(doc?.parses)){
   for(const entry of doc.parses){
    if(!entry||!['0','1'].includes(String(entry.type))||entry.ext||entry.header||entry.headers||entry.jar)continue
    add(entry.url,entry.name)
   }
  }else if(!doc?.sites&&!doc?.lives&&!doc?.spider){
   for(const item of Array.isArray(doc)?doc:[doc]){
    if(typeof item==='string')add(item)
    else if(item?.prefix)add(item.prefix,item.name)
    else if(item?.url&&['0','1'].includes(String(item.type)))add(item.url,item.name)
   }
  }
 }else if(/\.(md|txt)$/i.test(path)&&!/"(?:sites|parses|spider|lives)"\s*:/.test(body)){
  for(const m of body.matchAll(/https:\/\/[^\s<>"'，。)）\x60\]]{1,512}/ig))add(m[0])
 }
 return rows
}
function githubUnique(existing){
 const seen=new Set(existing.map(githubStationKey).filter(Boolean))
 return item=>{
  const key=githubStationKey(item.prefix)
  if(!key||seen.has(key))return false
  seen.add(key)
  return true
 }
}
function githubFiles(tree){
 const rank=path=>/(?:^|\/)(?:jsm|jx|parse[s]?|tvbox|config|api|station[s]?|source[s]?|vip)\.(json|txt)$/i.test(path)?0:
  /(?:^|\/)stations\/|解析|parse|(?:^|\/)jx/i.test(path)?1:
  /^readme\.md$/i.test(path)?3:/\//.test(path)?4:2
 return tree.filter(f=>f?.type==='blob'&&Number.isInteger(f.size)&&f.size>0&&f.size<=524288&&
  /^[0-9a-f]{40}$/.test(f.sha)&&typeof f.path==='string'&&f.path.length<=180&&
  /^(?:[\w.\u4e00-\u9fff-]+\/)*[\w.\u4e00-\u9fff-]+\.(?:json|txt|md)$/i.test(f.path)&&
  !/(?:^|\/)\.{1,2}\/|(?:^|\/)(?:node_modules|live|lives|epg|js|jar|lib|drpy|vod|spider|\.github)\/|(?:^|\/)(?:package(?:-lock)?|tsconfig)\.json$/i.test(f.path)
 ).sort((a,b)=>rank(a.path)-rank(b.path)||a.path.length-b.path.length)
}
async function githubBlobMatches(text,file){
 const encoder=new TextEncoder(),bytes=encoder.encode(text)
 if(bytes.length!==file.size)return false
 // The Git blob ID binds a raw mirror response to the tree read over HTTPS.
 const data=encoder.encode('blob '+bytes.length+'\0'+text)
 const hash=await crypto.subtle.digest('SHA-1',data)
 return [...new Uint8Array(hash)].map(n=>n.toString(16).padStart(2,'0')).join('')===file.sha
}
async function searchGithubStations(query,existing,allowHttp,signal,notify,read=request){
 const exact=/^[a-zA-Z0-9][\w-]*\/[a-zA-Z0-9_][\w.-]*$/
 const automatic=query===null
 const word=(query??'').trim().replace(/^https:\/\/github\.com\//i,'').replace(/\/$/,'')
 if(!automatic&&!exact.test(word)&&!/^[\w\u4e00-\u9fff .-]{1,72}$/.test(word))
  throw Error('请输入关键词或公开仓库名，例如 qist/tvbox。')
 if(/github_pat_|gh[pousr]_/i.test(word))throw Error('请勿输入访问令牌。')
 const unique=githubUnique(existing)
 const info={repos:0,files:0,duplicates:0,failed:0,found:0}
 const api=githubLines.filter(l=>l.api),raw=githubLines.filter(l=>!l.plain||allowHttp)
 const slow=new Set()
 async function load(url,lines,parse){
  for(const line of [...lines].sort((a,b)=>Number(slow.has(a))-Number(slow.has(b)))){
   if(signal.aborted)throw Error('已停止搜索')
   const ctrl=new AbortController(),cancel=()=>ctrl.abort()
   const timer=setTimeout(cancel,6500)
   signal.addEventListener('abort',cancel,{once:true})
   try{
    const body=await read((line.plain?'http://':'https://')+line.host+'/'+url,null,true,ctrl.signal,true)
    const data=await parse(body)
    if(data!=null)return data
   }catch{
    if(signal.aborted)throw Error('已停止搜索')
    if(ctrl.signal.aborted)slow.add(line)
   }finally{clearTimeout(timer);signal.removeEventListener('abort',cancel)}
  }
  throw Error('加速线路未返回有效数据，请稍后重试或检测线路。')
 }
 const base='https://api.github.com/'
 const repos=new Map()
 async function lookup(keyword){
  const params=new URLSearchParams({q:keyword+' in:name,description',per_page:'10',sort:'stars'})
  const found=await load(base+'search/repositories?'+params,api,t=>{
   const data=JSON.parse(t)
   if(Array.isArray(data.items)&&!data.message)return data.items.filter(r=>r&&!r.private).slice(0,6)
  })
  for(const r of found){
   if(typeof r.full_name==='string'&&exact.test(r.full_name))repos.set(r.full_name.toLowerCase(),r)
  }
 }
 const files=[]
 async function workers(items,n,run){
  const queue=[...items]
  await Promise.all(Array.from({length:n},async()=>{
   while(queue.length&&!signal.aborted){
    try{await run(queue.shift())}catch{if(!signal.aborted)info.failed++}
    if(!signal.aborted)notify(info)
   }
  }))
 }
 if(automatic){
  repos.set('qist/tvbox',{full_name:'qist/tvbox',default_branch:'HEAD'})
  await workers(['TVBox 配置','视频解析','解析接口'],3,lookup)
 }else if(exact.test(word))repos.set(word,{full_name:word,default_branch:'HEAD'})
 else await lookup(word)
 await workers(repos.values(),3,async repo=>{
  const name=repo.full_name,branch=repo.default_branch
  if(typeof name!=='string'||!exact.test(name)||typeof branch!=='string'||!/^[\w.-]+$/.test(branch)||/^\.+$/.test(branch))return
  const tree=await load(base+'repos/'+name+'/git/trees/'+branch+'?recursive=1',api,t=>{
   const data=JSON.parse(t)
   if(Array.isArray(data.tree))return data.tree
  })
  info.repos++
  const limit=exact.test(word)||(automatic&&name.toLowerCase()==='qist/tvbox')?16:5
  for(const [rank,file] of githubFiles(tree).slice(0,limit).entries())files.push({name,branch,file,rank})
 })
 files.sort((a,b)=>a.rank-b.rank)
 await workers(files,4,async({name,branch,file})=>{
  const url='https://raw.githubusercontent.com/'+name+'/'+branch+'/'+file.path.split('/').map(encodeURIComponent).join('/')
  const body=await load(url,raw,async t=>await githubBlobMatches(t,file)?t:null)
  if(signal.aborted)return
  info.files++
  for(const item of githubCandidates(body,file.path)){
   if(!unique(item)){info.duplicates++;continue}
   if(info.found>=100)break
   info.found++
   notify(info,{...item,source:name+' · '+file.path})
  }
 })
 return info
}
function bindGithubSearch(existing,select){
 const field=$('githubQuery'),go=$('githubGo'),hits=$('githubHits'),status=$('githubStatus')
 const auto=$('githubAuto')
 const help='自动搜索会合并多个关键词和仓库的结果，过滤已有站点和重复地址。'
 let active
 function buttons(running){
  go.disabled=!!running||!field.value.trim()
  field.disabled=!!running
  auto.textContent=running?'停止搜索':'自动搜索'
 }
 function stop(note='已停止搜索'){
  if(!active)return
  active.abort()
  active=null
  buttons(false)
  status.textContent=note+'，保留 '+hits.childElementCount+' 个候选。'
 }
 function clear(){
  stop()
  hits.replaceChildren()
  buttons(false)
  status.textContent=help
 }
 clear()
 async function start(automatic){
  if(active)return stop()
  clear()
  const controller=active=new AbortController()
  const {signal}=controller
  const timer=setTimeout(()=>{if(active===controller)stop('搜索超时')},automatic?90000:60000)
  buttons(true)
  status.textContent=automatic?'正在自动搜索多个公开仓库…':'正在搜索公开仓库…'
  function render(info,item){
   if(signal.aborted)return
   if(item){
    const row=el('li',null,'flex'),detail=el('div'),play=el('button','试播')
    play.setAttribute('aria-label','试播 '+item.name)
    detail.append(el('strong',item.name),el('small',item.prefix),el('small',item.source,'source'))
    play.onclick=()=>{stop();select(item)}
    row.append(detail,play)
    hits.append(row)
   }
   status.textContent='已读 '+info.repos+' 个仓库、'+info.files+' 份文件 · 候选 '+info.found+' 个 · 已过滤 '+info.duplicates+' 条重复地址'
  }
  try{
   const info=await searchGithubStations(automatic?null:field.value,existing(),$('githubHttp').checked,signal,render)
   if(signal.aborted)return
   render(info)
   if(info.failed)status.textContent+=' · '+info.failed+' 项读取失败'
   if(!info.found)status.textContent+=info.failed?'。可检测加速线路或更换关键词。':'。没有新的解析站，请换个关键词。'
   if(info.found===100)status.textContent+='。仅展示前 100 个。'
  }catch(e){if(!signal.aborted)status.textContent=e.message}
  finally{
   clearTimeout(timer)
   if(active===controller){active=null;buttons(false)}
  }
 }
 go.onclick=()=>start(false)
 auto.onclick=()=>start(true)
 field.oninput=clear
 field.onkeydown=e=>{
  if(e.key==='Enter'&&!e.isComposing&&!go.disabled){e.preventDefault();start(false)}
 }
 return {stop,clear}
}
