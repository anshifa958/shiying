const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const {createHash,webcrypto}=require('node:crypto')
const code=require('./stationFixture')+['core','resolverRules','resolverPost','resolverPlugins','stationFiles','resolvers','githubLines','githubSearch']
 .map(name=>fs.readFileSync(require.resolve('../ui/'+name),'utf8')).join('\n')
const api=vm.runInNewContext(code+'\n;({githubLines,githubCandidates,githubUnique,githubFiles,githubSession,searchGithubStations,loadStations,stationConfig,presets,config})',
 {URL,URLSearchParams,TextEncoder,AbortController,setTimeout,clearTimeout,crypto:webcrypto,config:{}})
const recent=new Date(Date.now()-86400000).toISOString()
const endpoint='https://jx.demo.cn/play?url='
const body=JSON.stringify({sites:[{api:endpoint}],parses:[{type:0,name:'示例',url:endpoint}]})
const file={path:'jsm.json',size:Buffer.byteLength(body),type:'blob'}
file.sha=createHash('sha1').update('blob '+file.size+'\0'+body).digest('hex')
test('TVBox 只提取独立解析站，跳过 JAR、站点、凭证、本地地址和不支持的协议',()=>{
 const doc=JSON.parse(body)
 doc.parses.push({type:1,url:'https://jx.demo.net/?url={url}'})
 for(const url of ['http://jx.demo.cn/?url=','https://localhost/?url=','https://127.0.0.1/?url=',
  'https://jx.demo.cn/?key=123&url=','https://a:b@jx.demo.cn/?url=','https://jx.demo.cn/?url=https://user.cn/',
  'https://8.8.8.8.nip.io/?url=','https://a.cn/file.js?url=','https://a.cn/player?url=x'])doc.parses.push({type:0,url})
 for(const extra of [{type:3},{type:2},{ext:{header:{}}},{jar:'a.jar'}])doc.parses.push({type:0,url:endpoint,...extra})
 const got=api.githubCandidates(JSON.stringify(doc),'test.json')
 assert.equal(got.length,2)
 assert.equal(got[0].prefix,endpoint)
 assert.equal(api.githubCandidates('{"sites":[{"url":"'+endpoint+'"}]}','a.json').length,0)
 assert.equal(api.githubCandidates('解析 '+endpoint+' 另一个 https://a.cn/v.mp4','list.txt').length,1)
 assert.equal(api.githubCandidates('{"prefix":"'+endpoint+'"}','a.json').length,1)
 assert.equal(api.githubFiles([file,{...file,path:'../x.json'},{...file,path:'run.exe'},{...file,size:999999}]).length,1)
})
test('任意 .js 文件可检索，优先用户脚本和解析配置，跳过依赖和无效路径',()=>{
 const paths=['js/routes.js','script.JS','tools/movie.user.js','src/resolver.js','bundle.min.js',
  'app.js.map','x.mjs','x.jsx','vendor/test.js','node_modules/x/index.js','js/../test.js']
 const files=api.githubFiles(paths.map(path=>({...file,path})))
 assert.deepEqual(Array.from(files,f=>f.path),['src/resolver.js','tools/movie.user.js','script.JS','js/routes.js','bundle.min.js'])
})
test('只读 JS 静态地址，识别对象、常量、拼接、模板和 jx 参数，保留站名',()=>{
 const script=[
  'const HOST = "demo.cn"; const BASE = "https://" + HOST;',
  'const parsed = BASE + "/resolve?url=";',
  'const routes = [',
  '  {name:"甲", type:"1,2,3", url:parsed},',
  '  {"url":"https:\\/\\/two.demo.cn\\/?jx=", "name":"乙"},',
  "  {url:'https://three.demo.cn/' + '?v=' + videoUrl},",
  '  {api: `${BASE}/play?url=${encodeURIComponent(url)}`},',
  '];',
  'const a = "https://four.demo.cn/?url=" + encodeURIComponent(url);',
  'const b = "https://five.demo.cn/\\x3furl=";',
  'throw Error("must never run")'
 ].join('\n')
 const rows=api.githubCandidates(script,'src/something.js')
 assert.deepEqual(Array.from(rows,r=>r.prefix),['https://demo.cn/resolve?url=','https://two.demo.cn/?jx=',
  'https://three.demo.cn/?v=','https://demo.cn/play?url=','https://four.demo.cn/?url=','https://five.demo.cn/?url='])
 assert.equal(rows[0].name,'甲')
 assert.equal(rows[1].name,'乙')
})
test('凭 HTTPS、问号和末尾等号识别，不要求特定参数名，排除固定值和分享页',()=>{
 const good=['https://demo.cn:8443/api?film-id=','https://demo.cn/?mode=1&whatever=','https://demo.cn/?播放=']
 const bad=['https://demo.cn/path=','http://demo.cn/?m=','https://demo.cn/?q','https://demo.cn/?',
  'https://demo.cn/?url=movie','https://demo.cn/?a=&mode=1','https://demo.cn/file?x=1#hash=']
 const urls=good.concat(bad)
 for(const [path,raw] of [['x.txt',urls.join('\n')],['x.js','let choices='+JSON.stringify(urls)],['x.json',JSON.stringify(urls)]]){
  assert.deepEqual(Array.from(api.githubCandidates(raw,path),r=>r.prefix),good)
 }
})
test('JS 内容必须匹配仓库目录的 blob，同一格式相同内容仅读一次',async()=>{
 const text='const r = [{name:"样本",url:"https://demo.cn/play?custom="}]'
 const size=Buffer.byteLength(text)
 const js={type:'blob',size,path:'js/demo.user.js',sha:createHash('sha1').update('blob '+size+'\0'+text).digest('hex')}
 const downloads=[],hits=[]
 const read=async url=>{
  if(url.includes('/search/repositories?'))return JSON.stringify({items:[{full_name:'org/script',default_branch:'main',pushed_at:recent}]})
  if(url.includes('/git/trees/'))return JSON.stringify({tree:url.includes('/org/script/')?
   [js,...Array.from({length:6},(_,i)=>({...file,path:i+'.json'}))]:[]})
  if(!url.endsWith('.js'))return body
  downloads.push(url)
  return downloads.length===1?text.replace('demo','evil'):text
 }
 const info=await api.searchGithubStations([],true,new AbortController().signal,(_,r)=>{if(r)hits.push(r)},read)
 assert.equal(info.files,2)
 assert.equal(downloads.length,2)
 assert.ok(downloads.every(url=>url.startsWith('https://')))
 assert.equal(hits.length,2)
 assert.equal(hits.find(r=>r.name==='样本').prefix,'https://demo.cn/play?custom=')
})
test('JS 跳过注释、动态请求、敏感字段、脚本依赖及本地地址',()=>{
 const script=[
  '// const dead="https://old.demo.cn/?url=";',
  '/* "https://removed.demo.cn/?url=" */',
  'const dynamic="https://dynamic.demo.cn/?url=" + getToken();',
  'const other=`https://${location.host}/?url=`;','const list=[',
  '{url:"https://user:password@demo.cn/?url="},',
  '{url:"https://127.0.0.1/?url="},{url:"https://demo.cn/?token=x&url="},',
  '{url:"https://demo.cn/?url=", headers:{Referer:"private"}},',
  '{url:"https://demo.cn/?url=",jar:"external.jar"},',
  '{url:"https://demo.cn/core.js?url="},{url:"http://demo.cn/?url="},',
  '{url:"https://demo.cn/?url={kw}"}, {url:"https://demo.cn/?url=https://film.cn/"}];'
 ].join('\n')
 assert.equal(api.githubCandidates(script,'code.user.js').length,0)
})
test('跨仓库、已禁用、预置、不同参数顺序和占位符的重复地址均被过滤',()=>{
 const unique=api.githubUnique([...api.presets,endpoint,'https://a.cn/?key1=123&url='])
 assert.ok(!unique({prefix:'https://JX.demo.cn:443/play/?url={url}'}))
 assert.ok(!unique({prefix:'https://a.cn/?url={url}&key1=123'}))
 assert.ok(!unique({prefix:api.presets[0]}))
 assert.ok(unique({prefix:'https://a.cn/path?url='}))
 assert.ok(!unique({prefix:'https://a.cn/path?url=%7Burl%7D'}))
})
test('11 条加速线路均可使用，文件与 GitHub 目录不匹配时切换，搜索不直连',async()=>{
 assert.equal(api.githubLines.length,11)
 const calls=[],results=[]
 const read=async(url,post,raw,signal,github)=>{
  assert.equal(github,true)
  assert.equal(post,null)
  calls.push(url)
  if(url.includes('/search/repositories'))return JSON.stringify({items:[{full_name:'org/app',default_branch:'main',pushed_at:recent}]})
  if(url.includes('/git/trees/'))return JSON.stringify({tree:[file,{...file,path:'second.json'}]})
  return url.startsWith('http://140.238.17.136:9980/')?body:body.replace('demo.cn','evil.cn')
 }
 const info=await api.searchGithubStations([],true,new AbortController().signal,(progress,row)=>{if(row)results.push(row)},read)
 assert.equal(info.duplicates,0)
 assert.equal(results.length,1)
 assert.equal(results[0].prefix,endpoint)
 assert.equal(calls.length,4+1+11)
 assert.ok(calls.every(u=>api.githubLines.some(l=>u.startsWith((l.plain?'http://':'https://')+l.host+'/https://'))))
 calls.length=0
 const off=await api.searchGithubStations([],false,new AbortController().signal,()=>{},read)
 assert.equal(off.found,0)
 assert.ok(calls.every(u=>u.startsWith('https://')))
})
test('自动搜索合并四个关键词，跨查询只读取同一个仓库一次，不追加固定仓库',async()=>{
 const terms=[],trees=[],hits=[]
 const read=async url=>{
  if(url.includes('/search/repositories?')){
   const q=new URL(url).searchParams.get('q').split(' in:')[0]
   terms.push(q)
   if(q==='解析接口')throw Error('限流')
   return JSON.stringify({items:[{full_name:'demo/config',default_branch:'main',pushed_at:recent}]})
  }
  if(url.includes('/git/trees/')){
   trees.push(url)
   return JSON.stringify({tree:[file]})
  }
  return body
 }
 const info=await api.searchGithubStations([],true,new AbortController().signal,(i,r)=>{if(r)hits.push(r)},read)
 assert.deepEqual(new Set(terms),new Set(['TVBox 配置','视频解析','解析接口','VIP 解析']))
 assert.equal(info.failed,1)
 assert.equal(trees.length,1)
 assert.ok(trees.every(u=>u.includes('/repos/demo/config/')))
 assert.equal(hits.length,1)
 assert.equal(info.duplicates,0)
})
test('仓库最近推送优先，相同内容只从最新仓库下载',async()=>{
 const queries=[],trees=[],hits=new Map()
 const repo=n=>({full_name:'demo/repo'+n,default_branch:'main',pushed_at:new Date(Date.now()-(10-n)*86400000).toISOString()})
 const read=async url=>{
  if(url.includes('/search/repositories?')){
   queries.push(new URL(url).searchParams)
   return JSON.stringify({items:[1,2,3,4,5,6,7].map(repo)})
  }
  if(url.includes('/git/trees/')){
   trees.push(url)
   return JSON.stringify({tree:[file]})
  }
  return body
 }
 const info=await api.searchGithubStations([],true,new AbortController().signal,(i,r)=>{if(r)hits.set(r.key,r)},read)
 assert.equal(queries.length,4)
 assert.ok(queries.every(p=>p.get('sort')==='updated'&&p.get('order')==='desc'))
 assert.equal(trees.length,7)
 assert.ok(trees[0].includes('demo/repo7'))
 assert.ok(trees.some(u=>u.includes('demo/repo1')))
 assert.equal(info.found,1)
 assert.equal(info.duplicates,0)
 assert.equal([...hits.values()][0].source,'demo/repo7 · jsm.json')
})
test('旧默认站和并行开关被移除，禁用状态和删除记录独立，支持全部禁用',()=>{
 const cfg=api.loadStations({parallel:false,prefix:endpoint,type:'json',removed:[api.presets[1]],disabled:[api.presets[0],endpoint]})
 Object.assign(api.config,cfg)
 assert.equal(cfg.custom.length,1)
 assert.ok(!('prefix' in cfg)&&!('parallel' in cfg))
 assert.equal(api.stationConfig().length,api.presets.length-2)
 assert.ok(api.stationConfig().every(s=>!cfg.disabled.includes(s.prefix)&&!cfg.removed.includes(s.prefix)))
 api.config.disabled=[...api.presets,endpoint]
 assert.equal(api.stationConfig().length,0)
 api.config.disabled=api.presets
 assert.equal(api.stationConfig()[0].prefix,endpoint)
})
test('Python 仅读静态字符串、拼接及末尾变量，跳过敏感表达式、注释和虚拟环境',()=>{
 const py=[
  'host = "https://jx.demo.cn"',
  'base = host + "/play?url="',
  'other = f"{host}/parse?video={video_url}"',
  'routes = ["https://two.demo.cn/?v=%s", "https://three.demo.cn/?u={}"]',
  'bad = "https://four.demo.cn/?q=" + get_secret()',
  'ignored = f"{host}/unsafe?video={token}"',
  'token = "https://secret.demo.cn/?k="',
  '# "https://ignored.demo.cn/?url="',
  'import subprocess; raise Exception("never run")'
 ].join('\n')
 assert.deepEqual(Array.from(api.githubCandidates(py,'a.PY'),r=>r.prefix),[endpoint,'https://jx.demo.cn/parse?video=','https://two.demo.cn/?v=','https://three.demo.cn/?u='])
 assert.deepEqual(Array.from(api.githubFiles(['app.py','.venv/x.py','__pycache__/x.py','site-packages/a.py','x.pyc'].map(path=>({...file,path}))),f=>f.path),['app.py'])
 const nested={groups:[{routes:[{name:'样本',url:endpoint},{headers:{},url:'https://bad.demo.cn/?v='}]}]}
 assert.deepEqual(Array.from(api.githubCandidates(JSON.stringify(nested),'a.json'),r=>r.name),['样本'])
})
test('滚动三个月按日历月处理月底，翻页过滤过期、重复、归档和无推送时间仓库',async()=>{
 const session=api.githubSession(new Date('2026-05-31T08:00:00Z'))
 assert.equal(session.cut.toISOString(),'2026-02-28T08:00:00.000Z')
 const item={full_name:'org/main',default_branch:'main',pushed_at:session.cut.toISOString()}
 const queries=[],trees=[],hits=[]
 const read=async url=>{
  if(url.includes('/search/repositories?')){
   const p=new URL(url).searchParams
   queries.push(p)
   return JSON.stringify({total_count:12,items:p.get('page')==='1'?[item,
    {...item,full_name:'org/old',pushed_at:'2026-02-28T07:59:59Z'},
    {...item,full_name:'org/empty',pushed_at:null},{...item,full_name:'org/arch',archived:true},
    ...Array(6).fill(item)]:[item,{...item,full_name:'org/next'}]})
  }
  if(url.includes('/git/trees/')){
   trees.push(url)
   return JSON.stringify({tree:[{...file,path:trees.length===1?'demo.json':'demo.txt'}]})
  }
  return body
 }
 const batch=()=>api.searchGithubStations([],true,new AbortController().signal,(_,x)=>{if(x)hits.push(x)},read,session)
 await batch()
 assert.equal(trees.length,1)
 assert.equal(session.pages.size,4)
 assert.equal((await batch()).duplicates,1)
 assert.equal(session.pages.size,0)
 assert.equal(trees.length,2)
 assert.equal(queries.length,8)
 assert.ok(queries.every(p=>p.get('q').includes('pushed:>=2026-02-28')))
 assert.equal(hits.length,1)
})
test('超过单批的文件可续读，Python 只用 HTTPS，读过的内容不重复下载',async()=>{
 const texts=new Map(),downloads=[]
 for(let i=0;i<242;i++)texts.set(i+'.py','url = "'+endpoint+'" # '+i)
 const tree=[...texts].map(([path,t])=>({type:'blob',path,size:t.length,sha:createHash('sha1').update('blob '+t.length+'\0'+t).digest('hex')}))
 const session=api.githubSession()
 const read=async u=>{
  if(u.includes('/search/repositories?'))return JSON.stringify({items:[{full_name:'org/py',default_branch:'main',pushed_at:recent}]})
  if(u.includes('/git/trees/'))return JSON.stringify({tree})
  downloads.push(u)
  return texts.get(u.split('/').at(-1))
 }
 const batch=()=>api.searchGithubStations([],true,new AbortController().signal,()=>{},read,session)
 assert.equal((await batch()).files,240)
 assert.equal(session.pending.length,2)
 assert.equal((await batch()).files,2)
 assert.equal(session.pending.length,0)
 assert.equal(new Set(downloads).size,242)
 assert.ok(downloads.every(u=>u.startsWith('https://')))
 assert.equal(session.results.size,1)
})
