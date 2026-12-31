const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const code=require('./stationFixture')+['core','resolverRules','resolverPost','resolverPlugins','stationFiles','resolvers','routes','cast'].map(k=>fs.readFileSync(require.resolve('../ui/'+k),'utf8')).join('\n')
const flush=()=>new Promise(resolve=>setImmediate(resolve))

function player(){
 const nodes={},calls=[],history=[],local=[]
 function el(){
  return Object.assign(new EventTarget(),{
   style:{setProperty(){}},classList:{add(){},remove(){},toggle(){}},
   querySelector:el,append(n){this.children.push(n)},children:[],
   replaceChildren(...items){this.children=items},setAttribute(){},
   pause(){this.paused=true},showModal(){this.open=true},close(){this.open=false}
  })
 }
 const $=id=>nodes[id]??=el()
 $('castDevice').content={firstElementChild:{cloneNode:el}}
 $('castAutoNext').checked=true
 Object.assign($('video'),{duration:120,currentTime:45})
 const entries=[1,2,3].map(episode=>({episode}))
 const ctx=vm.createContext({window:{Native:{isForeground:()=>false}},URL,URLSearchParams,AbortController,
  setTimeout,clearTimeout,el,$,serial:0,waitTimer:null,series:[],selected:0,data:{selected_episode:1},
  source:'https://www.iqiyi.com/v_example.html',nameHint:'影片',coverHint:'',requestedEpisode:null,
  config:{parallel:false},stationCache:new Map(),playerUI:{restoreLevels(){},closeMenu(){}},Hls:{isSupported:()=>true},hls:null,
  watchHistory:{remote:(at,d)=>history.push([at,d]),prepare(){},playing(){}},
  toast(){},send:(cmd,url,body,id)=>calls.push({cmd,url,body,id}),play:(...args)=>local.push(args),
  stop(keep){assert.equal(keep,true);ctx.ui.clearMedia()},
  controls(){ctx.ui.episodes(entries,ctx.requestedEpisode-1)},
  request:async url=>{
   const n=Number(new URL(url).searchParams.get('episode'))
   return {url:'https://media.example/'+n+'.mp4',selected_episode:n,selected:{contentId:'series'},episode_options:entries}
  }
 })
 vm.runInContext(code+`
  config.disabled=presets.filter(p=>p!==initial)
  var lastRoute={prefix:initial,id:''}
  stationCache.set(initial,{selected:{contentId:'series'}})
  probeMedia=async(url,signal,metadataOnly)=>({duration:metadataOnly?600:0})
  var ui=bindCast()
 `,ctx)
 ctx.ui.episodes(entries,0)
 ctx.ui.ready('https://media.example/1.mp4')
 const event=ctx.window.castEvent
 const last=cmd=>calls.filter(x=>x.cmd===cmd).at(-1)
 $('castButton').onclick()
 const id=last('castScan').id
 event(id,'device','客厅电视')
 $('castList').children[0].onclick()
 event(id,'started','')
 event(id,'poll','PLAYING|45|true|120')
 return {ctx,$,last,id,event,history,local}
}
test('片尾预取不影响当前集，原生端换集后只同步界面，不重复发起播放',async()=>{
 const {ctx,$,last,id,event,history,local}=player()
 assert.equal(last('castPoll'),undefined)
 assert.equal(last('castStart').body.auto,true)
 event(id,'prepare','')
 await flush()
 const next=last('castQueue')
 assert.equal(next.url,'https://media.example/2.mp4')
 assert.equal(next.body.duration,600)
 assert.equal(ctx.requestedEpisode,null)
 assert.equal(last('castSwitch'),undefined)
 event(id,'advanced',String(next.body.next))
 event(next.body.next,'started','')
 event(next.body.next,'poll','PLAYING|12|true|99')
 event(id,'error','过期消息')
 await flush()
 assert.equal(ctx.requestedEpisode,2)
 assert.equal(+$('castRange').max,99)
 assert.ok(history.some(([at])=>at===120))
 assert.equal(last('castSwitch'),undefined)
 assert.equal(last('castStop'),undefined)
 assert.equal(local.length,0)
 assert.equal($('video').paused,true)
})
test('页面重建后恢复当前进度及预取队列，不重复向电视发播放命令',async()=>{
 const {ctx,$,last,id,event,local}=player()
 event(id,'prepare','')
 await flush()
 const start=last('castStart'),queued=last('castQueue')
 ctx.view=mode=>assert.equal(mode,'player')
 ctx.ui=vm.runInContext('bindCast()',ctx)
 ctx.window.restoreCast(id,'客厅电视',start.url,start.body,95,120,false,true,queued.url,queued.body)
 assert.equal(ctx.ui.position(),95)
 assert.equal(last('castStart'),start)
 assert.equal(last('castSwitch'),undefined)
 ctx.window.castEvent(id,'advanced',String(queued.body.next))
 ctx.window.castEvent(queued.body.next,'started','')
 assert.equal(ctx.requestedEpisode,2)
 assert.equal(last('castSwitch'),undefined)
 assert.equal(last('castStop'),undefined)
 assert.equal(local.length,0)
 assert.equal($('video').paused,true)
})
test('片尾刷新地址失败仍能使用先前预取的下一集',async()=>{
 const {ctx,last,id,event}=player()
 event(id,'prepare','')
 await flush()
 const queued=last('castQueue')
 ctx.request=async()=>({error:'加载失败'})
 event(id,'prepare','')
 await flush()
 assert.equal(last('castPrepareFailed').id,id)
 event(id,'advanced',String(queued.body.next))
 assert.equal(ctx.requestedEpisode,2)
 assert.equal(last('castStop'),undefined)
})
test('投屏预取跳过不足十分钟的直链，切集使用合格备用线路',async()=>{
 const {ctx,last,id,event}=player()
 const request=ctx.request
 ctx.probeMedia=async url=>({duration:url.includes('short')?599.9:600})
 ctx.request=async url=>({...await request(url),url:'https://media.example/short.mp4'})
 event(id,'prepare','')
 await flush()
 assert.equal(last('castQueue'),undefined)
 assert.equal(last('castSwitch'),undefined)
 ctx.request=async url=>{
  const d=await request(url)
  if(new URL(url).searchParams.get('provider')==='b')return {provider:'b',url:'https://media.example/full.mp4'}
  return {...d,url:'https://media.example/short.mp4',provider:'a',line_ticket:'demo',lines:[{id:'b'}]}
 }
 event(id,'next','')
 await flush()
 assert.equal(last('castSwitch').url,'https://media.example/full.mp4')
 assert.equal(last('castSwitch').body.duration,600)
})
test('投屏换集只先测原线路，原线路不足十分钟才比较 1080P 和 4K',async()=>{
 for(const valid of [true,false]){
  const {ctx,last,id,event}=player()
  const request=ctx.request,seen=[]
  ctx.lastRoute.id='old'
  ctx.request=async url=>{
   const line=new URL(url).searchParams.get('provider')
   if(line)return {provider:line,url:'https://media.example/'+line+'.mp4'}
   const lines=['hd','uhd','old'].map((id,i)=>({id,name:['1080P','4K','720P'][i]}))
   return {...await request(url),provider:'hd',url:'https://media.example/hd.mp4',line_ticket:'new',lines}
  }
  ctx.probeMedia=async url=>{
   const id=url.split('/').pop().split('.')[0]
   seen.push(id)
   return {duration:id==='old'&&!valid?599:600,height:{old:720,hd:1080,uhd:2160}[id]}
  }
  event(id,'next','')
  await flush()
  assert.deepEqual(seen,valid?['old']:['old','hd','uhd'])
  assert.equal(last('castSwitch').url,'https://media.example/'+(valid?'old':'uhd')+'.mp4')
 }
})
test('投屏备用线路低清先通过，拿到 1080P 即切换，不继续请求 4K',async()=>{
 const {ctx,last,id,event}=player()
 ctx.lastRoute.id='missing'
 const request=ctx.request,seen=[]
 ctx.request=async url=>{
  const line=new URL(url).searchParams.get('provider')
  if(line)return {provider:line,url:'https://media.example/'+line+'.mp4'}
  const lines=['a','b','c'].map(id=>({id,name:id}))
  return {...await request(url),provider:'a',url:'https://media.example/a.mp4',line_ticket:'new',lines}
 }
 ctx.probeMedia=async url=>{
  const id=url.split('/').pop().split('.')[0]
  seen.push(id)
  return {duration:600,height:{a:720,b:1080,c:2160}[id]}
 }
 event(id,'next','')
 await flush()
 assert.deepEqual(seen,['a','b'])
 assert.equal(last('castSwitch').url,'https://media.example/b.mp4')
})
test('投屏切集无可用线路时自动复测一次，复测成功后切换',async()=>{
 const {ctx,last,id,event}=player()
 const request=ctx.request
 let count=0
 ctx.request=async url=>++count===1?{error:'暂时不可用'}:request(url)
 event(id,'next','')
 await flush()
 assert.equal(count,2)
 assert.equal(last('castSwitch').url,'https://media.example/2.mp4')
})
test('关闭连播撤销预取，最后一集不再自动切换',async()=>{
 const {ctx,$,last,id,event}=player()
 event(id,'prepare','')
 $('castAutoNext').checked=false
 $('castAutoNext').dispatchEvent(new Event('change'))
 await flush()
 assert.equal(last('castOptions').body.auto,false)
 assert.equal(last('castQueue'),undefined)
 event(id,'complete','')
 assert.equal($('castStatus').textContent,'本集播放完毕')
 assert.equal(ctx.requestedEpisode,null)
 event(id,'next','')
 await flush()
 const second=last('castSwitch')
 assert.equal(second.body.auto,false)
 event(second.body.next,'started','')
 event(second.body.next,'next','')
 await flush()
 assert.equal(last('castSwitch').body.hasNext,false)
})
test('无预取时直接解析并换集，不需要本地首帧，退出后忽略迟到结果',async()=>{
 const {ctx,last,id,event,local}=player()
 event(id,'advance','')
 await flush()
 const next=last('castSwitch')
 assert.equal(next.url,'https://media.example/2.mp4')
 assert.equal(ctx.requestedEpisode,2)
 event(next.body.next,'started','')
 event(next.body.next,'previous','')
 ctx.ui.disconnect()
 await flush()
 assert.equal(last('castSwitch'),next)
 assert.equal(last('castStop').id,next.body.next)
 assert.equal(local.length,0)
})
test('锁屏结束、电视被接管和网络超时均不会启动手机音频',()=>{
 for(const type of ['closed','taken','error']){
  const {ctx,last,id,event,local}=player()
  event(id,type,'')
  assert.equal(ctx.ui.active(),false)
  assert.equal(last('castStop').id,id)
  assert.equal(local.length,0)
 }
})
test('卡顿切换备用地址保留电视进度，没有其他线路时继续监控',async()=>{
 const {ctx,last,id,event}=player()
 ctx.request=async()=>({url:'https://backup.example/1.mp4',selected_episode:1,selected:{contentId:'series'}})
 event(id,'stall','卡顿')
 await flush()
 const replacement=last('castSwitch')
 assert.equal(replacement.url,'https://backup.example/1.mp4')
 assert.equal(replacement.body.position,45)
 event(replacement.body.next,'started','')
 event(replacement.body.next,'stall','卡顿')
 await flush()
 assert.equal(last('castKeep').id,replacement.body.next)
 assert.equal(last('castStop'),undefined)
})
