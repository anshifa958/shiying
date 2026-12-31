const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const {createHash,webcrypto}=require('node:crypto')
const code=require('./stationFixture')+['core','resolverRules','resolverPost','resolverPlugins','stationFiles','resolvers','githubLines','githubSearch']
 .map(name=>fs.readFileSync(require.resolve('../ui/'+name),'utf8')).join('\n')
const api=vm.runInNewContext(code+'\n;({githubLines,githubCandidates,githubUnique,githubFiles,searchGithubStations,loadStations,stationConfig,presets,config})',
 {URL,URLSearchParams,TextEncoder,AbortController,setTimeout,clearTimeout,crypto:webcrypto,config:{}})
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
 assert.equal(api.githubFiles([file,{...file,path:'../x.json'},{...file,path:'run.js'},{...file,size:999999}]).length,1)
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
  if(url.includes('/search/repositories'))return JSON.stringify({items:[{full_name:'org/app',default_branch:'main'}]})
  if(url.includes('/git/trees/'))return JSON.stringify({tree:[file,{...file,path:'second.json'}]})
  return url.startsWith('http://140.238.17.136:9980/')?body:body.replace('demo.cn','evil.cn')
 }
 const info=await api.searchGithubStations([],true,new AbortController().signal,(progress,row)=>{if(row)results.push(row)},read)
 assert.equal(info.duplicates,3)
 assert.equal(results.length,1)
 assert.equal(results[0].prefix,endpoint)
 assert.equal(calls.length,3+1+2+4*11)
 assert.ok(calls.every(u=>api.githubLines.some(l=>u.startsWith((l.plain?'http://':'https://')+l.host+'/https://'))))
 calls.length=0
 const off=await api.searchGithubStations([],false,new AbortController().signal,()=>{},read)
 assert.equal(off.found,0)
 assert.ok(calls.every(u=>u.startsWith('https://')))
})
test('自动搜索合并三个关键词和指定仓库，跨查询只读取同一个仓库一次',async()=>{
 const terms=[],trees=[],hits=[]
 const read=async url=>{
  if(url.includes('/search/repositories?')){
   const q=new URL(url).searchParams.get('q').split(' in:')[0]
   terms.push(q)
   if(q==='解析接口')throw Error('限流')
   return JSON.stringify({items:[{full_name:'demo/config',default_branch:'main'}]})
  }
  if(url.includes('/git/trees/')){
   trees.push(url)
   return JSON.stringify({tree:[file]})
  }
  return body
 }
 const info=await api.searchGithubStations([],true,new AbortController().signal,(i,r)=>{if(r)hits.push(r)},read)
 assert.deepEqual(new Set(terms),new Set(['TVBox 配置','视频解析','解析接口']))
 assert.equal(info.failed,1)
 assert.equal(trees.length,2)
 assert.ok(trees.some(u=>u.includes('/repos/qist/tvbox/')))
 assert.equal(hits.length,1)
 assert.equal(info.duplicates,1)
})
test('仓库最近推送优先，旧仓库先下载时保留更新的同址来源',async()=>{
 const queries=[],trees=[],hits=new Map()
 const repo=n=>({full_name:'demo/repo'+n,default_branch:'main',pushed_at:'2026-01-0'+n+'T00:00:00Z'})
 const read=async url=>{
  if(url.includes('/search/repositories?')){
   queries.push(new URL(url).searchParams)
   return JSON.stringify({items:[1,2,3,4,5,6,7].map(repo)})
  }
  if(url.endsWith('/repos/qist/tvbox'))return JSON.stringify({...repo(8),full_name:'qist/tvbox'})
  if(url.includes('/git/trees/')){
   trees.push(url)
   return JSON.stringify({tree:[file]})
  }
  if(url.includes('qist/tvbox'))await new Promise(done=>setTimeout(done,20))
  return body
 }
 const info=await api.searchGithubStations([],true,new AbortController().signal,(i,r)=>{if(r)hits.set(r.key,r)},read)
 assert.equal(queries.length,3)
 assert.ok(queries.every(p=>p.get('sort')==='updated'&&p.get('order')==='desc'))
 assert.ok(trees[0].includes('qist/tvbox'))
 assert.ok(trees[1].includes('demo/repo7'))
 assert.ok(!trees.some(u=>u.includes('demo/repo1')))
 assert.equal(info.found,1)
 assert.equal(info.duplicates,6)
 assert.equal([...hits.values()][0].source,'qist/tvbox · jsm.json')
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
