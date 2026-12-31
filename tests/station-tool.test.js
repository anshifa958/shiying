const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const code=require('./stationFixture')+['core','resolverRules','resolverPost','resolverPlugins','stationFiles','resolvers','stationTool','stationAnalysis']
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
