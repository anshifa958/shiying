// Public test targets only. Never forward a user-supplied URL, token or station.
const githubLines=[
 {host:'gh-proxy.org',api:true},
 {host:'ghp.keleyaa.com',api:true},
 {host:'gh-proxy.com',api:true},
 {host:'ghproxy.net'},
 {host:'github.ednovas.xyz'},
 {host:'gh.catmak.name'},
 {host:'138.2.69.119:30001',plain:true},
 {host:'158.101.152.90:8123',plain:true},
 {host:'140.238.33.157:3000',plain:true},
 {host:'152.67.215.57:8081',plain:true},
 {host:'140.238.17.136:9980',plain:true}
]
const githubChecks=[
 {name:'文件',url:'https://raw.githubusercontent.com/octocat/Hello-World/master/README',
  valid:t=>t.trim()==='Hello World!'},
 {name:'搜索',url:'https://api.github.com/search/repositories?q=Hello-World+user%3Aoctocat&per_page=3',
  valid:t=>JSON.parse(t).items.some(r=>r.full_name==='octocat/Hello-World')},
 {name:'目录',url:'https://api.github.com/repos/octocat/Hello-World/git/trees/master?recursive=1',
  valid:t=>JSON.parse(t).tree.some(r=>r.path==='README'&&r.type==='blob')}
]
async function checkGithubLine(line,signal,read=request){
 const prefix=(line.plain?'http://':'https://')+line.host+'/'
 const passed=[]
 for(const check of line.api?githubChecks:githubChecks.slice(0,1)){
  if(signal.aborted)break
  const controller=new AbortController(),abort=()=>controller.abort()
  const timer=setTimeout(abort,8000)
  signal.addEventListener('abort',abort,{once:true})
  try{
   const text=await read(prefix+check.url,null,true,controller.signal,true)
   if(check.valid(text))passed.push(check.name)
  }catch{/* An invalid body, HTTP error or timeout fails just this check. */}
  finally{clearTimeout(timer);signal.removeEventListener('abort',abort)}
 }
 return passed
}
function bindGithubLines(tool){
 const panel=$('githubLines'),plain=$('githubHttp'),button=$('githubCheck')
 const report=$('githubReport'),list=$('githubResults')
 const rows=githubLines.map(line=>{
  const row=el('li',(line.plain?'http://':'https://')+line.host)
  const status=el('span')
  row.append(status)
  list.append(row)
  return {line,status}
 })
 let controller
 const enabled=()=>rows.filter(({line})=>plain.checked||!line.plain)
 function reset(){
  controller?.abort()
  controller=null
  button.textContent='检测线路'
  plain.disabled=false
  $('githubCount').textContent=enabled().length+' / '+rows.length+' 已启用'
  report.textContent='仅检测公开示例仓库，不发送站点配置。'
  for(const {line,status} of rows){
   status.className=''
   status.textContent=line.plain&&!plain.checked?'已关闭':line.api?'文件、搜索、目录':'文件'
  }
 }
 plain.checked=localStorage.getItem('githubHttp')!=='false'
 plain.onchange=()=>{
  reset()
  try{localStorage.setItem('githubHttp',String(plain.checked))}
  catch{report.textContent='设置仅在本次运行中生效。'}
 }
 button.onclick=async()=>{
  if(controller)return reset()
  controller=new AbortController()
  const {signal}=controller,queue=enabled(),total=queue.length
  let done=0,files=0,search=0,trees=0
  plain.disabled=true
  button.textContent='停止检测'
  report.textContent='正在检测 '+total+' 条线路…'
  for(const {status} of queue){
   status.className=''
   status.textContent='等待检测'
  }
  async function worker(){
   while(queue.length&&!signal.aborted){
    const {line,status}=queue.shift()
    status.textContent='检测中…'
    const passed=await checkGithubLine(line,signal)
    if(signal.aborted)return
    status.textContent=passed.join('、')||'未通过'
    status.className=passed.length?'online':''
    if(passed.includes('文件'))files++
    if(passed.includes('搜索'))search++
    if(passed.includes('目录'))trees++
    report.textContent='已检测 '+(++done)+' / '+total
   }
  }
  await Promise.all([worker(),worker(),worker()])
  if(signal.aborted)return
  controller=null
  plain.disabled=false
  button.textContent='重新检测'
  report.textContent='文件 '+files+' 条 · 搜索 '+search+' 条 · 目录 '+trees+' 条'
 }
 panel.addEventListener('toggle',()=>{if(!panel.open&&controller)reset()})
 tool.addEventListener('close',()=>{panel.open=false;if(controller)reset()})
 reset()
}
if(typeof module!=='undefined')module.exports={githubLines,checkGithubLine}
