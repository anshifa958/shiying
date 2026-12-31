// Search only public repository metadata. Download static text matching the
// repository tree. Never execute downloaded code or send credentials.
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
 // A terminal video placeholder represents the same prefix as an empty value.
 const s=value.trim().replace(/&amp;/g,'&').replace(/=(?:\{url\}|%7Burl%7D)$/i,'=')
 if(s.length>512||!/^https:\/\//i.test(s)||!s.includes('?')||!s.endsWith('=')||/[\s\\#{}\x00-\x1f]/.test(s))return ''
 const u=http(s)
 if(!u||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname)||
    /(?:^|\.)(?:localhost|local|lan|invalid|example|internal|test|home|onion|nip\.io|sslip\.io|example\.com|example\.org|example\.net)$/i.test(u.hostname))return ''
 if(/\.(m3u8|mp4|flv|js|jar|php\.txt)$/i.test(u.pathname))return ''
 for(const [key,val] of u.searchParams){
  if(/key|token|auth|cookie|password|secret|sign|session|^uid$|^pwd$/i.test(key)||/https?:\/\//i.test(val))return ''
 }
 return s
}
// Read string literals, simple constants and concatenation only. No JS evaluator,
// imports, property access, function calls or expansion of arbitrary expressions.
function githubScriptCandidates(body,add){
 const tokens=[]
 const lex=/\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'|\x60(?:\\[\s\S]|[^\x60\\])*\x60|[\w$]+|[^\s]/g
 for(const [word] of body.matchAll(lex)){
  if(!word.startsWith('//')&&!word.startsWith('/*'))tokens.push(word)
 }
 const constants=new Map(),stack=[]
 const quoted=s=>/^['"\x60]/.test(s)
 const variable=id=>!!id&&/^[a-z_$][\w$]*$/i.test(id)&&!/key|token|secret|sign|password|auth|cookie/i.test(id)
 function literal(word){
  if(!quoted(word))return constants.get(word)
  if(word.length<2||word.length>1024)return
  let value=word.slice(1,-1).replace(/\\(u[\da-f]{4}|x[\da-f]{2}|[\\/"'\x60])/gi,(_,s)=>
   s.length===1?s:String.fromCharCode(parseInt(s.slice(1),16)))
  if(word[0]==='\x60'){
   let valid=true
   value=value.replace(/\$\{([^{}]*)\}/g,(_,expr,offset,source)=>{
    const id=expr.trim()
    if(constants.has(id))return constants.get(id)
    const encoded=id.match(/^encodeURIComponent\(\s*([\w$]+)\s*\)$/)
    if(source[offset-1]==='='&&variable(encoded?encoded[1]:id))return '{url}'
    valid=false
    return ''
   })
   if(!valid||/\$\{/.test(value))return
  }
  return value
 }
 function key(s){return quoted(s)?s.slice(1,-1):s}
 for(let i=0;i<tokens.length;i++){
  const t=tokens[i],prev=tokens[i-1]
  if(t==='{'){
   stack.push({entries:[],bindings:[]})
   continue
  }
  if(t==='}'){
   const obj=stack.pop()
   if(obj){
    for(const [id,prior] of obj.bindings.reverse()){
     if(prior===undefined)constants.delete(id)
     else constants.set(id,prior)
    }
    if(!obj.skip)for(const value of obj.entries)add(value,obj.name)
   }
   continue
  }
  const obj=stack[stack.length-1]
  if(obj&&tokens[i+1]===':'&&/^(?:ext|headers?|jar|cookie|token|auth|password|secret|sign|key)$/i.test(key(t)))obj.skip=true
  if(prev==='+'||prev==='.'||tokens[i+1]===':'||(!quoted(t)&&!constants.has(t)))continue
  const field=key(tokens[i-2])
  const binding=prev==='='&&tokens[i-3]==='const'&&variable(field)
  let value=literal(t)
  if(!value)continue
  while(tokens[i+1]==='+'&&value.length<=512){
   const next=tokens[i+2]
   let part=literal(next)
   if(part==null&&/[?&][^?&=]+=$/.test(value)){
    if(variable(next)&&!['.','(','['].includes(tokens[i+3]))part='{url}'
    else if(next==='encodeURIComponent'&&tokens[i+3]==='('&&variable(tokens[i+4])&&tokens[i+5]===')'){
     part='{url}'
     i+=3
    }
   }
   if(part==null){value='';break}
   value+=part
   i+=2
  }
  if(!value||value.length>512||['.','(','['].includes(tokens[i+1]))continue
  if(binding){
   obj?.bindings.push([field,constants.get(field)])
   constants.set(field,value)
  }
  if(obj&&prev===':'&&/^(name|label|title)$/i.test(field))obj.name=value
  if(!/^https:\/\//i.test(value))continue
  if(obj&&prev===':')obj.entries.push(value)
  else add(value)
 }
}
// Python is read as text. Only resolve local literal assignments, string
// concatenation and a single trailing video argument. Never import or run it.
function githubPythonCandidates(body,add){
 const bindings=new Map()
 const safe=id=>/^[a-z_]\w*$/i.test(id)&&!/key|token|secret|sign|password|auth|cookie/i.test(id)
 const token=/#.*|(?:fr|rf|r|f|u)?(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*')|\w+|[^\s]/gi
 for(const line of body.split(/\r?\n/)){
  if(line.length>32768)continue
  const words=line.match(token)||[]
  if(words.at(-1)?.startsWith('#'))words.pop()
  const assigned=words[1]==='='&&words[2]!=='='
  if(assigned){
   bindings.delete(words[0])
   if(!safe(words[0]))continue
  }
  if(words.some((w,i)=>words[i+1]===':'&&/^(?:headers?|auth|cookie|token|secret|password|key)$/i.test(w.replace(/['"]/g,''))))continue
  function literal(w){
   if(bindings.has(w))return bindings.get(w)
   const m=w?.match(/^([fru]{0,2})("|'|\x60)(.*)\2$/i)
   if(!m||m[3].length>1024)return
   let v=m[3]
   if(!/r/i.test(m[1]))v=v.replace(/\\(u[\da-f]{4}|x[\da-f]{2}|[\\/"'])/gi,(_,s)=>
    s.length===1?s:String.fromCharCode(parseInt(s.slice(1),16)))
   if(/f/i.test(m[1]))v=v.replace(/\{([a-z_]\w*)\}/gi,(s,id,pos)=>
    bindings.get(id)??(safe(id)&&v[pos-1]==='='&&pos+s.length===v.length?'{url}':'{dynamic}'))
   return v.replace(/=(?:%s|\{\})$/,'=')
  }
  for(let i=assigned?2:0;i<words.length;i++){
   if(words[i-1]==='+')continue
   const start=i
   let v=literal(words[i])
   if(v==null)continue
   while(words[i+1]==='+'&&v.length<=512){
    i+=2
    const part=literal(words[i])??(v.endsWith('=')&&safe(words[i]||'')?'{url}':null)
    if(part==null){v='';break}
    v+=part
   }
   if(!v||v.length>512||['.','(','['].includes(words[i+1]))continue
   if(assigned&&start===2&&i===words.length-1&&!v.includes('{'))bindings.set(words[0],v)
   if(/^https:\/\//i.test(v))add(v)
  }
 }
}
function githubCandidates(text,path){
 const rows=[],script=/\.(js|py)$/i.test(path),named=new Map()
 function add(value,name){
  if(rows.length>=200)return
  const prefix=githubEndpoint(value)
  if(!prefix)return
  const label=typeof name==='string'?name.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,36):''
  // Scripts often declare a prefix first, then give it a name in a list.
  if(script&&named.has(prefix)){
   if(label)named.get(prefix).name=label
   return
  }
  const item={prefix,name:label||http(prefix).hostname}
  if(script)named.set(prefix,item)
  rows.push(item)
 }
 const body=text.trim()
 if(/\.py$/i.test(path)){
  githubPythonCandidates(body,add)
 }else if(script){
  githubScriptCandidates(body,add)
 }else if(body.startsWith('{')||body.startsWith('[')&&/\.json$/i.test(path)){
  let doc
  try{doc=JSON.parse(body)}catch{return rows}
  if(Array.isArray(doc?.parses)){
   for(const entry of doc.parses){
    if(!entry||!['0','1'].includes(String(entry.type))||entry.ext||entry.header||entry.headers||entry.jar)continue
    add(entry.url,entry.name)
   }
  }else if(!doc?.sites&&!doc?.lives&&!doc?.spider){
   function walk(item,depth,name){
    if(depth>16||rows.length>=200)return
    if(typeof item==='string')return add(item,name)
    if(!item||typeof item!=='object')return
    if(Array.isArray(item)){for(const child of item)walk(child,depth+1);return}
    if(Object.keys(item).some(k=>/^(?:headers?|ext|jar|cookie|token|auth|password|secret|sign)$/i.test(k)))return
    if(item.type!=null&&item.url&&!['0','1'].includes(String(item.type)))return
    for(const [key,value] of Object.entries(item)){
     if(!/^(?:sites|spider|lives|parses|key|name|type)$/i.test(key))walk(value,depth+1,item.name)
    }
   }
   walk(doc,0)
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
 const rank=path=>/\.min\.js$/i.test(path)?5:/\.user\.js$|(?:^|\/)[^/]*(?:解析|vip|jiexi|jx|parse|resolver|player|api|config|source)[^/]*\.js$/i.test(path)?0:
  /(?:^|\/)(?:jsm|jx|parse[s]?|tvbox|config|api|station[s]?|source[s]?|vip)\.(json|txt)$/i.test(path)?0:
  /(?:^|\/)stations\/|解析|parse|(?:^|\/)jx/i.test(path)?1:
  /^readme\.md$/i.test(path)?3:/\//.test(path)?4:2
 return tree.filter(f=>f?.type==='blob'&&Number.isInteger(f.size)&&f.size>0&&f.size<=524288&&
  /^[0-9a-f]{40}$/.test(f.sha)&&typeof f.path==='string'&&f.path.length<=180&&
  /^(?:[\w.\u4e00-\u9fff-]+\/)*[\w.\u4e00-\u9fff-]+\.(?:json|txt|md|js|py)$/i.test(f.path)&&
  !/(?:^|\/)\.{1,2}\/|(?:^|\/)(?:\.venv|venv|site-packages|__pycache__|node_modules|vendor|live|lives|epg|jar|lib|drpy|vod|spider|\.github)\/|(?:^|\/)(?:package(?:-lock)?|tsconfig)\.json$/i.test(f.path)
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
function githubSession(now=new Date()){
 const cut=new Date(now)
 cut.setUTCDate(1)
 cut.setUTCMonth(cut.getUTCMonth()-3)
 cut.setUTCDate(Math.min(now.getUTCDate(),new Date(Date.UTC(cut.getUTCFullYear(),cut.getUTCMonth()+1,0)).getUTCDate()))
 return {cut,now,pages:new Map(['TVBox 配置','视频解析','解析接口','VIP 解析'].map(k=>[k,1])),
  repos:new Map(),pending:[],blobs:new Set(),results:new Map()}
}
async function searchGithubStations(existing,allowHttp,signal,notify,read=request,session=githubSession()){
 const exact=/^[a-zA-Z0-9][\w-]*\/[a-zA-Z0-9_][\w.-]*$/
 const {pages,repos,pending,blobs,results,cut,now}=session
 const unique=githubUnique([...existing,...results.keys()])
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
  throw Error('未能读取公开仓库，请稍后重试。')
 }
 const base='https://api.github.com/'
 const newest=(a,b)=>b.updated-a.updated
 async function lookup([keyword,page]){
  const params=new URLSearchParams({q:keyword+' in:name,description pushed:>='+cut.toISOString().slice(0,10)+' archived:false',per_page:'10',page:String(page),sort:'updated',order:'desc'})
  const found=await load(base+'search/repositories?'+params,api,t=>{
   const data=JSON.parse(t)
   if(Array.isArray(data.items)&&!data.message)return data
  })
  if(signal.aborted)return
  if(found.items.length>=10&&page*10<Math.min(found.total_count??1000,1000))pages.set(keyword,page+1)
  else pages.delete(keyword)
  for(const r of found.items.slice(0,10)){
   if(typeof r?.full_name!=='string'||!exact.test(r.full_name)||r.private||r.archived||r.size===0)continue
   const key=r.full_name.toLowerCase(),updated=Date.parse(r.pushed_at)
   if(!(updated>=cut&&updated<=now)||repos.has(key))continue
   repos.set(key,{full_name:r.full_name,default_branch:r.default_branch,updated})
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
 if(![...repos.values()].some(r=>!r.done))await workers([...pages],4,lookup)
 await workers([...repos.values()].filter(r=>!r.done).sort(newest),3,async repo=>{
  repo.done=true
  const name=repo.full_name,branch=repo.default_branch
  if(typeof name!=='string'||!exact.test(name)||typeof branch!=='string'||!/^[\w.-]+$/.test(branch)||/^\.+$/.test(branch))return
  let tree
  try{tree=await load(base+'repos/'+name+'/git/trees/'+branch+'?recursive=1',api,t=>{
   const data=JSON.parse(t)
   if(Array.isArray(data.tree))return data.tree
  })}finally{if(signal.aborted)repo.done=false}
  if(signal.aborted)return
  info.repos++
  const ranks=new Map()
  for(const file of githubFiles(tree)){
   const ext=file.path.split('.').pop().toLowerCase()
   const rank=ranks.get(ext)||0
   ranks.set(ext,rank+1)
   files.push({name,branch,file,rank,updated:repo.updated,ext})
  }
 })
 // Share the batch across repositories and file types. Retain only metadata
 // for unread files, never their contents. Identical blobs need one read per format.
 for(const entry of files.sort((a,b)=>newest(a,b))){
  const key=entry.ext+':'+entry.file.sha
  if(blobs.has(key))continue
  blobs.add(key)
  pending.push(entry)
 }
 pending.sort((a,b)=>a.rank-b.rank||newest(a,b))
 const batch=pending.slice(0,240)
 await workers(batch,6,async entry=>{
  const {name,branch,file,updated,ext}=entry
  const url='https://raw.githubusercontent.com/'+name+'/'+branch+'/'+file.path.split('/').map(encodeURIComponent).join('/')
  const lines=ext==='js'||ext==='py'?raw.filter(l=>!l.plain):raw
  let body
  try{body=await load(url,lines,async t=>await githubBlobMatches(t,file)?t:null)}
  finally{if(!signal.aborted)entry.done=true}
  if(signal.aborted)return
  info.files++
  for(const item of githubCandidates(body,file.path)){
   const key=githubStationKey(item.prefix)
   if(!unique(item)){
    info.duplicates++
    if(!results.has(key)||results.get(key)>=updated)continue
   }
   results.set(key,updated)
   info.found=results.size
   notify(info,{...item,key,updated,source:name+' · '+file.path})
  }
 })
 session.pending=pending.filter(r=>!r.done)
 return info
}
// Each search owns its jobs. Cancelling a job invalidates its callbacks before
// the next worker can touch the row. Different routes on one host run in turn.
function githubTrialQueue(run,save){
 const summary=$('githubTrialStatus')
 const state=$('githubTrialState'),progress=$('githubTrialProgress'),counts=$('githubTrialCounts')
 const jobs=new Map(),active=new Map()
 let added=0,searching=false
 function paint(job,label,state,text){
  const {button,note,item}=job
  button.dataset.state=note.dataset.state=state
  button.textContent=label
  button.setAttribute('aria-label',label+' · '+item.name)
  note.textContent=text
  note.hidden=!text
 }
 function update(){
  let done=added
  for(const job of jobs.values())if(job.done)done++
  const total=jobs.size+added
  const phase=done<total?'running':searching?'waiting':'complete'
  summary.hidden=!total&&!searching
  if(summary.dataset.state!==phase){
   summary.dataset.state=phase
   state.textContent={waiting:'等待新候选',running:'试播进行中',complete:'试播已完成'}[phase]
  }
  progress.hidden=counts.hidden=!total
  progress.max=total||1
  progress.value=done
  counts.textContent=done+'/'+total+' · 本轮已添加 '+added
 }
 function setSearching(value){
  searching=value
  update()
 }
 function finish(button,result,saved){
  jobs.delete(button)
  const row=button.closest('li')
  if(!saved){
   row.remove()
   update()
   return
  }
  added++
  const note=row.querySelector('.trial-note')
  note.hidden=false
  note.dataset.state='ok'
  note.textContent=result.title+' · '+result.size
  const badge=el('span','已添加','trial-added')
  badge.tabIndex=-1
  button.replaceWith(badge)
  update()
  return badge
 }
 async function start(job){
  const controller=new AbortController()
  const {signal}=controller
  active.set(job,controller)
  try{
   const result=await run(job.item,signal,title=>{
    if(!signal.aborted)paint(job,'试播中','busy',title)
   })
   if(signal.aborted)return
   job.result=result
   if(result.known)return finish(job.button,result,false)
   if(result.resumeIndex)paint(job,'待复测','error','四平台未检测到媒体，可继续验证')
   else{
    job.button.disabled=true
    paint(job,'保存中','busy',result.title+' · '+result.size)
    const saved=!result.choice.preset&&await save(result.item,{automatic:true})
    if(signal.aborted)return
    finish(job.button,result,saved)
   }
  }catch(e){
   if(!signal.aborted){
    job.button.disabled=false
    paint(job,job.result?.size?'保存失败':'未通过','error',trialReason(e))
   }
  }finally{
   if(!signal.aborted){
    job.done=true
    active.delete(job)
    pump()
   }
  }
 }
 function pump(){
  const max=validProbeLimit(Number($('probeLimit').value||config.probeLimit))
  const hosts=new Set([...active.keys()].map(j=>j.host))
  for(const job of jobs.values()){
   if(active.size>=max)break
   if(job.manual||job.done||hosts.has(job.host))continue
   hosts.add(job.host)
   start(job)
  }
  update()
 }
 function add(item,button,note){
  const job={item,button,note,host:http(item.prefix).hostname}
  jobs.set(button,job)
  paint(job,'排队中','','')
  pump()
 }
 function take(button){
  const job=jobs.get(button)
  if(!job)return
  active.get(job)?.abort()
  active.delete(job)
  // A manual preview still belongs to this batch. Returning before it ends
  // must not drop the candidate from the count or strand it outside the queue.
  job.manual=true
  pump()
  return job.result
 }
 function record(button,resumeIndex){
  const job=jobs.get(button)
  if(!job)return
  job.done=true
  job.result=resumeIndex?{resumeIndex}:null
  job.note.hidden=true
  update()
 }
 function release(button){
  const job=jobs.get(button)
  if(!job)return
  job.manual=false
  if(!job.done)paint(job,'排队中','','')
  pump()
 }
 function clear(){
  for(const controller of active.values())controller.abort()
  active.clear()
  jobs.clear()
  added=0
  update()
 }
 return {add,take,clear,finish,setSearching,record,release}
}
function bindGithubSearch(existing,select,runTrial,save){
 const hits=$('githubHits'),status=$('githubStatus')
 const auto=$('githubAuto'),more=$('githubMore')
 const help='搜索近三个月有推送的仓库，从 JSON、TXT、MD、JS 和 Python 文件提取含 ? 且以 = 结尾的 HTTPS 地址。'
 const displayed=new Map()
 const trials=githubTrialQueue(runTrial,save)
 let active,session
 function buttons(running){
  trials.setSearching(running)
  auto.textContent=running?'停止搜索':'自动搜索'
  more.hidden=running||!session||!(session.pages.size||session.pending.length||[...session.repos.values()].some(r=>!r.done))
 }
 function stop(note='GitHub 搜索已停止'){
  if(!active)return
  active.abort()
  active=null
  buttons(false)
  status.textContent=note+'，已找到的候选仍可试播。'
 }
 function clear(){
  stop()
  trials.clear()
  session=null
  displayed.clear()
  hits.replaceChildren()
  buttons(false)
  status.textContent=help
 }
 clear()
 async function start(nextBatch=false){
  if(active)return stop()
  if(!nextBatch||!session){
   clear()
   session=githubSession()
  }
  const previous=displayed.size
  const controller=active=new AbortController()
  const {signal}=controller
  const timer=setTimeout(()=>{if(active===controller)stop('搜索超时')},90000)
  buttons(true)
  status.textContent='正在搜索公开仓库…'
  function render(info,item){
   if(signal.aborted)return
   if(item){
    const old=displayed.get(item.key)
    if(old){
     if(!old.isConnected)return
     old.querySelector('.source').textContent=item.source+' · '+new Date(item.updated).toLocaleDateString('zh-CN')
     old.dataset.updated=item.updated
     old.remove()
     hits.insertBefore(old,Array.from(hits.children).find(r=>Number(r.dataset.updated)<item.updated)||null)
     return
    }
    const row=el('li',null,'flex'),detail=el('div'),play=el('button','试播')
    play.setAttribute('aria-label','试播 '+item.name)
    const date=item.updated?' · '+new Date(item.updated).toLocaleDateString('zh-CN'):''
    detail.append(el('strong',item.name),el('small',item.prefix),el('small',item.source+date,'source'))
    const note=el('small','','trial-note')
    note.hidden=true
    detail.append(note)
    play.onclick=()=>select(item,play,trials.take(play))
    row.append(detail,play)
    row.dataset.updated=item.updated
    row.dataset.key=item.key
    displayed.set(item.key,row)
    const next=Array.from(hits.children).find(r=>Number(r.dataset.updated)<item.updated)
    hits.insertBefore(row,next||null)
    trials.add(item,play,note)
   }
   status.textContent='本批已读 '+info.repos+' 个仓库、'+info.files+' 份文件 · 新增 '+(displayed.size-previous)+' 个候选 · 过滤 '+info.duplicates+' 条重复地址'
  }
  try{
   const info=await searchGithubStations(existing(),localStorage.getItem('githubHttp')!=='false',signal,render,request,session)
   if(signal.aborted)return
   render(info)
   if(info.failed)status.textContent+=' · '+info.failed+' 项读取失败'
   if(session.pending.length)status.textContent+=' · 还有 '+session.pending.length+' 份文件待查'
  }catch(e){if(!signal.aborted)status.textContent=e.message}
  finally{
   clearTimeout(timer)
   if(active===controller){active=null;buttons(false)}
  }
 }
 auto.onclick=()=>start()
 more.onclick=()=>start(true)
 return {stop,clear,finish:trials.finish,record:trials.record,release:trials.release}
}
