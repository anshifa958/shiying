const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const code=require('./stationFixture')+['core','resolverRules','resolverPost','resolverPlugins','stationFiles','resolvers','routes'].map(name=>fs.readFileSync(require.resolve('../ui/'+name),'utf8')).join('\n')
function load(mocks={}){
 return vm.runInNewContext(code+'\n;({stationConfig,resolveStation,smartMedia,isHls,directPrefix,presets,sample})',
  {URL,URLSearchParams,atob,config:{parallel:true,prefix:"https://jx.937937.online/?url="},Hls:{isSupported:()=>true},...mocks})
}
test('直链站为独立预置项，旧入口迁移到实际解析站',()=>{
 const {stationConfig,directPrefix,presets,isHls}=load()
 const lines=stationConfig()
 assert.equal(lines.length,presets.length)
 assert.equal(new Set(lines.map(s=>s.prefix)).size,lines.length)
 assert.equal(directPrefix('https://bd.jx.cn/?url='),'https://jiexi.bot.cd/?url=')
 assert.equal(directPrefix('https://bfq.txnp.cn/player?url='),'https://art.txnp.cn/?url=')
 assert.equal(directPrefix('https://example.org/custom'),'https://example.org/custom')
 assert.ok(lines.some(s=>s.name==='ckplayer'&&s.kind==='probe'))
 assert.ok(!lines.some(s=>/1907|qianqi|maccms|xukzhao/.test(s.prefix)))
 assert.ok(isHls('https://jx.lxyy.club/txnp-hls.php?ticket=value'))
 assert.ok(!isHls('https://example.org/foo.mp4'))
})
test('ik9 独立检测腾讯和爱奇艺的官网链接，可单独启用或移除',async()=>{
 const prefix='https://yparse.ik9.cc/index.php?url='
 const config={parallel:false,prefix}
 const pages=[]
 const {stationConfig,resolveStation,sample}=load({config,readMediaPage:async page=>{
  pages.push(page)
  return {stream_url:'https://example.org/video.m3u8'}
 }})
 config.disabled=stationConfig().map(s=>s.prefix).filter(p=>p!==prefix)
 const [station]=stationConfig()
 assert.equal(station.name,'ik9')
 assert.equal(station.kind,'probe')
 const urls=[sample,'https://www.iqiyi.com/v_sample.html']
 for(const url of urls){
  const result=await resolveStation(station,{url,cache:new Map()})
  assert.equal(result.stream,'https://example.org/video.m3u8')
 }
 assert.deepEqual(pages,urls.map(url=>prefix+url))
 config.disabled=[]
 config.removed=[prefix]
 assert.ok(!stationConfig().some(s=>s.prefix===prefix))
})
test('独立读取智能播放器直链，拒绝非媒体和非 HTTPS 地址',async()=>{
 let calls=0
 const stream='https://example.org/test.m3u8?part=1'
 const {smartMedia,stationConfig,resolveStation,sample}=load({request:async url=>{
  calls++
  assert.equal(new URL(url).searchParams.get('url'),sample)
  return 'var raw = "'+btoa(stream)+'";'
 }})
 const ctx={url:sample,cache:new Map()}
 const results=await Promise.all(stationConfig().filter(s=>s.kind==='smart').map(s=>resolveStation(s,ctx)))
 assert.equal(calls,1)
 assert.deepEqual(results.map(x=>x.stream),[stream])
 for(const s of ['javascript:alert(1)','https://example.org/index.html','http://example.org/a.mp4'])
  assert.equal(smartMedia('var raw = "'+btoa(s)+'";'),'')
})
test('切到无官网地址的集数时不会重新播放上一集',async()=>{
 const {stationConfig,resolveStation,sample}=load()
 const ctx={url:sample,explicit:true,ep:2,cache:new Map()}
 for(const s of stationConfig().filter(s=>['smart','probe'].includes(s.kind)||s.prefix.includes('lxyy.club')))await assert.rejects(resolveStation(s,ctx),/集数不符/)
})
