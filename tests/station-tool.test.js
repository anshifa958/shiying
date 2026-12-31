const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const code=require('./stationFixture')+['core','resolverRules','resolverPost','resolverPlugins','stationFiles','resolvers','githubSearch','stationTool','stationAnalysis']
 .map(name=>fs.readFileSync(require.resolve('../ui/'+name),'utf8')).join('\n')
const {generateStation,parseStationDocument,stationText,readStationFiles,loadStations,ruleRequest,join,inferResponse,knownStationType,parseRuleResponse}=vm.runInNewContext(
 code+'\n;({generateStation,parseStationDocument,stationText,readStationFiles,loadStations,ruleRequest,join,inferResponse,knownStationType,parseRuleResponse})',{URL,TextEncoder,atob})
function generate(address,options={}){
 const text=stationText(generateStation({address,name:'',type:'json',after:'json',...options}))
 const item=parseStationDocument(text)
 const [disk]=readStationFiles([{id:'abc',text}],false)
 assert.equal(stationText(disk),text)
 assert.equal(stationText(loadStations({custom:[disk]}).custom[0]),text)
 return item
}
test('地址生成单站 JSON，补全缺少的参数，并保留已有参数和占位符',()=>{
 const base='https://test.example'
 for(const [suffix,expected] of [['','/?url='],['/api','/api?url='],['/api?token=x','/api?token=x&url='],
  ['/?url=','/?url='],['/api?key=1&url=','/api?key=1&url='],['/api?v=','/api?v='],['/api?url=&k=1','/api?url={url}&k=1'],['/?src={url}','/?src={url}']]){
  const item=generate(base+suffix)
  assert.equal(item.prefix,base+expected)
  assert.equal(item.name,'test.example')
  assert.equal(item.type,'json')
  assert.equal(join(item.prefix,'movie').split('movie').length,2)
 }
 assert.equal(generate(base,{type:'probe'}).type,'probe')
 assert.equal(generate(base,{type:'auto'}).type,'auto')
 assert.equal(generate(base+'/?url=selector&url=').prefix,base+'/?url=selector&url=')
 assert.throws(()=>generate(base+'/?url=https%3A%2F%2Fmovie.example&url='),/示例/)
})
test('POST 保留固定地址，GET 按字段编码，规则可以从磁盘还原',()=>{
 const address='https://api.example/resolve'
 const post=generate(address,{type:'post',body:'{"source":"{url}"}',after:'text'})
 assert.equal(post.prefix,address)
 assert.equal(ruleRequest(post.rule,address,{url:'movie'}).post.source,'movie')
 const get=generate(address+'?t={title}&ep={episode}',{after:'custom',custom:'{"stream":"data.link"}'})
 assert.equal(ruleRequest(get.rule,get.prefix,{title:'a&b',ep:3}).url,address+'?t=a%26b&ep=3')
})
test('拒绝无效输入，导入时仅使用站点数据，不接受外部的文件 ID',()=>{
 for(const address of ['https://a.example/#foo','https://user@test.example/','https://{url}.example/','http://test.example/',
  'https://a.example/?url=https://movie.example/','https://a.example/?bad={link}','not a URL']){
  assert.throws(()=>generate(address))
 }
 const station={name:'Example',prefix:'https://a.example/?url=',kind:'json',id:'external'}
 assert.equal(parseStationDocument(JSON.stringify(station)).id,undefined)
 assert.throws(()=>parseStationDocument(JSON.stringify({...station,name:'名'.repeat(90000)})),/256 KiB/)
 assert.throws(()=>parseStationDocument(JSON.stringify({...station,type:'probe'})),/不一致/)
 assert.throws(()=>parseStationDocument(JSON.stringify({...station,kind:'rule',rule:{version:1,after:'script'}})),/规则/)
})
test('根据响应识别常见字段、纯文本、嵌套结构、数组和编码，文件不写入短期地址',()=>{
 const base='https://test.example/api?url='
 const item=generate(base,{type:'detect'})
 const stream='https://cdn.example/video.m3u8?token=one'
 function infer(raw){
  const result=inferResponse(item,raw,base)[0].item
  const text=stationText(result)
  assert.ok(!text.includes('token=one'))
  return parseStationDocument(text)
 }
 assert.equal(infer(JSON.stringify({data:{url:stream}})).type,'json')
 assert.equal(infer(stream).rule.after,'text')
 assert.equal(infer(JSON.stringify({data:{url:btoa(stream)}})).rule.after,'encoded')
 for(const value of [stream,encodeURIComponent(stream),btoa(stream),btoa(encodeURIComponent(stream))]){
  const data={url:'https://cdn.example/cover.jpg',payload:{items:[{play:value}]}}
  const inferred=infer(JSON.stringify(data))
  assert.equal(inferred.rule.after.stream,'payload.items.0.play')
  assert.equal(parseRuleResponse(inferred.rule,data,base).d.stream_url,stream)
 }
 assert.throws(()=>infer('{"msg":"no link"}'),/未识别/)
})
test('自动分析只选择已注册的流程，特殊站配置可导入并重新加载',()=>{
 const base='https://test.example/?url='
 const item=generate(base)
 for(const [response,kind] of [
  ['<div data-player-page="abc" data-video="video">','lx'],
  ['<script>const api="/api.php?action=resolve"</script>','937'],
  ['<script>var raw="https://cdn.example/stream.mp4"</script>','html'],
  ['<iframe src="/jx/?url=demo">','smart'],
  ['<html><video></video></html>','probe']
 ]){
  assert.equal(inferResponse(item,response,base)[0].item.type,kind)
  assert.equal(generate(base,{type:kind}).type,kind)
 }
 assert.equal(knownStationType('https://jx1.lxyy.club/index.php?url='),'lx')
 assert.equal(knownStationType('https://jx1.lxyy.club/other?url='),'json')
 assert.equal(generate('https://test.example/index.php/ajax/suggest?mid=1&wd=',{type:'detect'}).type,'resource')
})
test('HTML 视频标签解析相对路径，实际播放重新读取，忽略非 HTTPS 和无效字段',async()=>{
 const prefix='https://jx.example/player/index?anything='
 const raw='<video data-src="https://ads.example/ad.mp4"><source src="../media/main.m3u8?a=1&amp;b=2"></video>'
 const item=generate(prefix)
 const choices=inferResponse(item,raw,prefix)
 assert.deepEqual(Array.from(choices,c=>c.item.type),['html','probe'])
 const doc=stationText(choices[0].item)
 assert.ok(!doc.includes('main.m3u8'))
 const resolver=vm.runInNewContext(code+'\n;({resolveStation,sample})',{URL,atob,request:async()=>raw.replace('main','next')})
 const result=await resolver.resolveStation({...parseStationDocument(doc),kind:'html'},{url:resolver.sample,cache:new Map()})
 assert.equal(result.stream,'https://jx.example/media/next.m3u8?a=1&b=2')
 assert.equal(inferResponse(item,'<video src="http://bad.cn/a.mp4">',prefix)[0].item.type,'probe')
})
test('普通 GET 跳转交给隔离网页检测，拒绝错误响应和已取消的验证',async()=>{
 let status=302
 const context={URL,AbortController,request:async()=>{throw Error('HTTP '+status)},limited:(_,ms,run)=>run()}
 const {analyzeStation,sample}=vm.runInNewContext(code+'\n;({analyzeStation,sample})',context)
 const ctrl=new AbortController(),item=generate('https://test.example/?anything=')
 const run=()=>analyzeStation(item,{url:sample},ctrl.signal)
 for(status of [301,302,303,307,308])assert.equal((await run())[0].item.type,'probe')
 for(status of [403,404,500])await assert.rejects(run(),/HTTP/)
 ctrl.abort()
 status=302
 await assert.rejects(run())
})
test('跳转只匹配同一影片的预置入口，禁止自动切换到陌生域名或其他影片',async()=>{
 let location
 const context={URL,AbortController,request:async(...args)=>{
  assert.equal(args[5],true)
  throw Error('HTTP 301 '+location)
 },limited:(_,ms,run)=>run()}
 const {sample,analyzeStation}=vm.runInNewContext(code+'\n;({sample,analyzeStation})',context)
 const item=generate('https://jx.demo.cn/?url=')
 const run=()=>analyzeStation(item,{url:sample},new AbortController().signal)
 const canonical='https://yparse.ik9.cc/index.php?url='
 location=canonical+encodeURIComponent(sample)
 const [choice]=await run()
 assert.equal(choice.preset.name,'ik9')
 assert.equal(choice.item.prefix,canonical)
 location=item.prefix+'local'
 assert.equal((await run())[0].item.prefix,item.prefix)
 for(location of [canonical+'other',canonical+sample+'&extra=1','https://unknown.cn/?url='+sample,
  'http://yparse.ik9.cc/index.php?url='+sample,'https://user@jx.demo.cn/?url='+sample]){
  await assert.rejects(run(),e=>e.stopTrial&&!e.message.includes(sample))
 }
})
test('内嵌播放器只接受单个无额外参数的官方片页，原网页优先，站点文件不保留影片地址',async()=>{
 let raw
 const context={URL,AbortController,request:async()=>raw,limited:(_,ms,run)=>run()}
 const {sample,analyzeStation}=vm.runInNewContext(code+'\n;({sample,analyzeStation})',context)
 const item=generate('https://jx.demo.cn/?url=')
 const run=()=>analyzeStation(item,{url:sample},new AbortController().signal)
 const prefix='https://player.demo.cn/play?entry='
 const frame=src=>'<iframe src="'+src+'"></iframe>'
 for(const encoded of [true,false]){
  raw=frame(prefix+(encoded?encodeURIComponent(sample):sample))
  const [first,second]=await run()
  assert.equal(first.item.prefix,item.prefix)
  assert.equal(second.item.prefix,prefix+(encoded?'{url}':''))
  assert.ok(second.frame)
  assert.ok(!stationText(second.item).includes('v.qq.com'))
 }
 for(const src of [prefix+'other',prefix+sample+'&extra=1',item.prefix+sample,'http://demo.cn/?url='+sample,
  'https://127.0.0.1/?url='+sample,'https://user@player.demo.cn/?url='+sample,'https://demo.cn/?token='+sample]){
  raw=frame(src)
  assert.equal((await run()).length,1)
 }
 raw=frame(prefix+sample)+frame(prefix+sample)
 assert.equal((await run()).length,1)
})
test('明确的停服、未授权及搜索页不反复启动播放器，正文中单独出现关键词不算',()=>{
 const base='https://test.example/?url=',item=generate(base)
 for(const html of ['<title>江湖路远，后会无期</title>此去一别，不再相逢',
  '<title>未授权</title>您的域名未授权播放','<title>搜索结果 - 影片</title>']){
  assert.throws(()=>inferResponse(item,html,base),e=>e.stopTrial)
 }
 assert.equal(inferResponse(item,'<title>播放器</title>域名未授权播放',base)[0].item.type,'probe')
})

test('智能播放器识别同站相对地址，专用流程排在网页试播前，忽略外站嵌入',()=>{
 const base='https://test.example/?url='
 const item=generate(base)
 const kinds=src=>Array.from(inferResponse(item,'<iframe src="'+src+'"></iframe>',base),c=>c.item.type)
 for(const src of ['./jx/?url=demo','/jx/?url=demo','https://test.example/jx/?p=1&amp;url=x']){
  assert.deepEqual(kinds(src),['smart','probe'])
 }
 assert.deepEqual(kinds('https://other.example/jx/?url=demo'),['probe'])
 assert.deepEqual(kinds('./jx/?no_url=demo'),['probe'])
})
test('多个直链按字段独立生成，去除重复项、广告和图片，不把失败字段带入备用配置',()=>{
 const base='https://test.example/?url='
 const first='https://cdn.example/primary.mp4'
 const backup='https://cdn.example/backup.m3u8?token=temporary'
 const data={url:first,ads:{url:'https://ads.example/ad.mp4'},avatar:'https://cdn.example/photo.jpg',
  data:{url:first},payload:[{play:btoa(backup)}]}
 const candidates=inferResponse(generate(base),JSON.stringify(data),base)
 assert.equal(candidates.length,2)
 const [one,two]=candidates.map(c=>parseStationDocument(stationText(c.item)))
 assert.equal(one.rule.after.stream,'url')
 assert.equal(two.rule.after.stream,'payload.0.play')
 assert.equal(parseRuleResponse(two.rule,data,base).d.stream_url,backup)
 assert.ok(!stationText(two).includes('temporary'))
 assert.throws(()=>parseRuleResponse(two.rule,{url:first},base),/未找到/)
})
test('播放器模板只接受来自当前官方片页参数的变量和固定数字选集参数',async()=>{
 let raw
 const context={URL,AbortController,request:async()=>raw,limited:(_,ms,run)=>run()}
 const {sample,analyzeStation}=vm.runInNewContext(code+'\n;({sample,analyzeStation})',context)
 const item=generate('https://jx.demo.cn/play?eps=0&wd=')
 const prefix='https://other.demo.cn/?eps=0&jx='
 const template='<iframe allowfullscreen></iframe><script>let name=g("wd");let ifr=document.getElementsByTagName("iframe")[0];ifr.src=\x60'+prefix+'$'+'{name}\x60;</script>'
 const run=()=>analyzeStation(item,{url:sample},new AbortController().signal)
 raw=template
 const choices=await run()
 assert.equal(choices.length,2)
 assert.equal(choices[1].item.prefix,prefix)
 assert.equal(choices[1].item.type,'probe')
 for(raw of [template.replace('g("wd")','g("eps")'),template.replace('eps=0','token=1'),
  template.replace('eps=0','eps=abc'),template.replace('{name}','{name.toString()}'),
  template.replace('other.demo.cn','127.0.0.1'),template.replace('https://','http://'),
  template.replace('ifr.src','other.src'),template.replace('eps=0','eps=0&post=1')]){
  assert.equal((await run()).length,1)
 }
})
test('默认欢迎页与停放域名停止试播，有播放器的普通页面仍保留',()=>{
 const item=generate('https://jx.demo.cn/?url=')
 for(const html of ['<title>Redirecting...</title><script src="https://router.parklogic.com/a.js"></script>',
  '<title>恭喜，站点创建成功！</title>这是默认index.html']){
  assert.throws(()=>inferResponse(item,html,item.prefix),e=>e.stopTrial)
  assert.equal(inferResponse(item,html+'<video></video>',item.prefix)[0].item.type,'probe')
 }
})
