const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const code=require('./stationFixture')+['core','resolverRules','resolverPost','resolverPlugins','stationFiles','resolvers','routes']
 .map(name=>fs.readFileSync(require.resolve('../ui/'+name),'utf8')).join('\n')
const target='https://media.example/a.mp4'
function setup(request,custom=[]){
 const api=vm.runInNewContext(code+'\n;({stationConfig,resolveStation,resolveTimed,sample,loadStations,sharedResponses})',
  {URL,URLSearchParams,atob,crypto:require('node:crypto').webcrypto,setTimeout,clearTimeout,AbortController,
   config:{parallel:true,custom},request})
 const stations=api.stationConfig()
 return {...api,stations,ctx:{url:api.sample,ep:2,title:'示例 & "A"',cache:new Map(),signal:new AbortController().signal}}
}
function custom(name,after,body){
 return {name,prefix:'https://'+name+'.example/resolve'+(body?'':'?url={url}&ep={episode}'),type:'rule',
  rule:{version:1,method:body?'POST':'GET',...(body?{body}:{}),after}}
}
test('同一 LX 协议两个站各自改请求和响应，换线只复用本站标识',async()=>{
 const calls=[]
 const {stations,ctx,resolveStation}=setup(async(url,body,raw)=>{
  if(raw)return '<div data-player-page="demo" data-video="vid" data-code="code">'
  calls.push(body)
  return body.extra?{extra:target}:{success:true,url:'/b.mp4',interface_id:body.interface||'a',interfaces:[{id:'a'},{id:'b'}]}
 })
 const [one,two]=stations.filter(s=>s.kind==='lx')
 one.before.result=task=>({...task,post:{...task.post,extra:true}})
 one.after.result=raw=>({stream_url:raw.extra})
 const [a,b]=await Promise.all([resolveStation(one,ctx),resolveStation(two,ctx)])
 assert.equal(a.stream,target)
 assert.equal(b.stream,'https://jx.lxyy.club/b.mp4')
 assert.equal(b.choices.length,2)
 assert.equal(b.choices[1].name,'b')
 assert.equal(calls[1].extra,undefined)
 assert.notEqual(calls[0].browser,calls[1].browser)
 await resolveStation(two,ctx,'b',b.d)
 assert.equal(calls[2].browser,calls[1].browser)
 await assert.rejects(resolveStation(two,ctx,'b',a.d),/不匹配/)
 assert.equal(calls.length,3)
})
test('937 只有线路也可换线，票据只来自当前集，错误集被拒绝',async()=>{
 const urls=[]
 const {stations,ctx,resolveStation}=setup(async url=>{
  const q=new URL(url).searchParams
  urls.push(q)
  if(q.get('action')==='line')return {provider:'2',url:target,selected_episode:2}
  if(urls.length===1)return {status:'choose'}
  return {line_ticket:'fresh',lines:[{id:2},{id:'2'}],selected_episode:2,selected:{contentId:'movie'}}
 })
 const [s]=stations
 const a=await resolveStation(s,ctx)
 assert.equal(urls[1].get('url'),ctx.title+' 第2集')
 assert.equal(a.choices.length,1)
 assert.equal(a.stream,'')
 const b=await resolveStation(s,ctx,'2',a.d)
 assert.equal(urls[2].get('ticket'),'fresh')
 assert.equal(b.d.selected.contentId,'movie')
 assert.equal(b.stream,target)
 ctx.cache.set(s.prefix,a.d)
 await assert.rejects(resolveStation(s,{...ctx,ep:3,explicit:true}),/集数不符/)
 assert.equal(urls[3].get('episode'),'3')
})
test('GET 与 POST 可共用后处理，改为自定义不修改其他站和共用模板',async()=>{
 const list=[custom('one','encoded'),custom('two','encoded',{nested:{link:'{url}',name:'{title}',part:'{episode}'}})]
 const calls=[]
 const api=setup(async(url,body)=>{
  calls.push({url,body})
  return {data:{url:btoa(target)},items:[{source:encodeURIComponent('/custom.mp4')}],part:2,status:0}
 },list)
 const {resolveStation,ctx}=api
 const [a,b]=api.stations.slice(-2)
 for(const s of [a,b])assert.equal((await resolveStation(s,ctx)).stream,target)
 assert.equal(new URL(calls[0].url).searchParams.get('url'),ctx.url)
 assert.equal(new URL(calls[0].url).searchParams.get('ep'),'2')
 assert.equal(calls[1].url,b.prefix)
 assert.equal(calls[1].body.nested.name,ctx.title)
 assert.equal(calls[1].body.nested.part,2)
 assert.equal(b.rule.body.nested.link,'{url}')
 a.rule.after={stream:'items.0.source',success:{path:'status',equals:0},transforms:['decodeURIComponent'],episode:'part'}
 assert.equal((await resolveStation(a,{...ctx,explicit:true})).stream,'https://one.example/custom.mp4')
 assert.equal((await resolveStation(b,ctx)).stream,target)
 assert.equal(api.stationConfig().at(-2).rule.after,'encoded')
 assert.equal(api.loadStations({custom:list,prefix:b.prefix}).custom[1].rule.after,'encoded')
})
test('一个站超时取消当前请求，另一个站仍可正常取得响应',async()=>{
 const pending=[]
 const {stations,ctx,resolveTimed}=setup((url,body,raw,signal)=>new Promise(resolve=>pending.push({signal,resolve})),
  [custom('a','json'),custom('b','text')])
 const a=resolveTimed(stations.at(-2),ctx,10)
 const b=resolveTimed(stations.at(-1),ctx,2000)
 await assert.rejects(a,/超时/)
 assert.equal(pending[0].signal.aborted,true)
 assert.equal(pending[1].signal.aborted,false)
 assert.equal(ctx.signal.aborted,false)
 pending[1].resolve(' '+target+'\n')
 assert.equal((await b).stream,target)
 pending[0].resolve({url:'https://late.example/'})
})
test('规则异常只影响当前站，非法处理器、失败状态、错集和无效链接都被拒绝',async()=>{
 const {ctx,stations,resolveStation}=setup(async()=>({status:0,url:target,ep:3,bad:'javascript:alert(1)'}),
  [custom('bad',{stream:'url'}),custom('good','json')])
 const [a,b]=stations.slice(-2)
 for(const spec of [{stream:'url',transforms:['eval']},{stream:'url',success:{path:'status',equals:1}},
  {stream:'url',episode:'ep'},{stream:'bad'},{stream:'missing'},{stream:'url',script:'invalid'}]){
  a.rule.after=spec
  await assert.rejects(resolveStation(a,{...ctx,knownEpisode:true}),/规则|集数不符/)
 }
 assert.equal((await resolveStation(b,ctx)).stream,target)
})
test('无损云按站缓存选集，复测刷新，取消后不发详情请求',async()=>{
 let calls=0
 const controller=new AbortController()
 const {ctx,stations,resolveStation}=setup(async url=>{
  if(++calls===5)controller.abort()
  return url.includes('suggest')?{list:[{name:ctx.title,id:'1'}]}:
   {list:[{vod_name:ctx.title,vod_play_url:'一$https://media.example/1#二$https://media.example/2'}]}
 })
 const s=stations.find(s=>s.kind==='resource')
 const a=await resolveStation(s,ctx)
 ctx.cache.set(s.prefix,a.d)
 assert.equal((await resolveStation(s,{...ctx,ep:1})).stream,'https://media.example/1')
 assert.equal(calls,2)
 await resolveStation(s,{...ctx,retest:true})
 assert.equal(calls,4)
 await assert.rejects(resolveStation(s,{...ctx,retest:true,signal:controller.signal}),/已取消/)
 assert.equal(calls,5)
})
