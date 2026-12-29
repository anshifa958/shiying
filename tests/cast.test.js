const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const code=['core','resolvers','routes','cast'].map(k=>fs.readFileSync(require.resolve('../ui/'+k),'utf8')).join('\n')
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
  config.prefix=initial
  var lastRoute={prefix:initial,id:''}
  stationCache.set(initial,{selected:{contentId:'series'}})
  firstFrame=async()=>({duration:120})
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
