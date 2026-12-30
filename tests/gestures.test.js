const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const code=fs.readFileSync(require.resolve('../ui/fullscreen.js'),'utf8')

// Drive the same handlers as Android WebView, without a real media decoder.
function player(system=true){
 const nodes={},calls=[],timers=new Map()
 let serial=0
 function element(){
  const classes=new Set()
  return Object.assign(new EventTarget(),{
   children:[],style:{setProperty(key,value){this[key]=value}},classList:{
    add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c),
    toggle:(c,on)=>on?classes.add(c):classes.delete(c)
   },
   setAttribute(){},append(child){this.children.push(child)},before(){},
   querySelector:element,cloneNode:element,
   getBoundingClientRect:()=>({width:400,height:225,left:0,top:0})
  })
 }
 const get=id=>nodes[id]??=element()
 const doc=Object.assign(element(),{getElementById:get,createElement:element})
 const screen=Object.assign(get('screen'),{ownerDocument:doc})
 const video=Object.assign(get('video'),{paused:false,readyState:4,duration:400,currentTime:120,
  playbackRate:1.5,defaultPlaybackRate:1.5,buffered:{length:0},src:'test',pause(){this.paused=true}})
 const window=Object.assign(element(),{innerWidth:400,innerHeight:800,Native:{supportsSystemLevels:()=>system}})
 const context={window,send:(...args)=>calls.push(args),
  setTimeout(fn,ms){timers.set(++serial,{fn,ms});return serial},clearTimeout:id=>timers.delete(id)}
 const ui=vm.runInNewContext(code+'\nbindPlayer',context)(screen,video)
 function wait(ms){
  for(const [id,t] of [...timers])if(timers.has(id)&&(t.ms-=ms)<=0){timers.delete(id);t.fn()}
 }
 function touch(type,x=200,y=80,id=1){
  const event=()=>Object.assign(new Event(type),{pointerType:'touch',isPrimary:id===1,pointerId:id,clientX:x,clientY:y})
  if(['pointerdown','pointerup','pointercancel'].includes(type)){
   doc.dispatchEvent(Object.defineProperty(event(),'target',{value:video}))
  }
  video.dispatchEvent(event())
  if(type==='pointerdown')screen.dispatchEvent(Object.defineProperty(event(),'target',{value:video}))
  if(type==='pointerup')touch('lostpointercapture',x,y,id)
 }
 return {video,screen,doc,window,calls,wait,touch,ui,hint:get('gestureHud'),seek:get('timeline')}
}

test('横滑以起点为准预览，松手才跳转，方向锁定且时间不越界',()=>{
 const {video,touch,wait,seek,hint,calls}=player()
 touch('pointerdown',50)
 touch('pointermove',250)
 wait(500)
 assert.equal(video.playbackRate,1.5)
 assert.equal(video.currentTime,120)
 assert.equal(seek.value,158.7)
 assert.match(hint.textContent,/2:38 \/ 6:40/)
 video.currentTime=121
 video.dispatchEvent(new Event('timeupdate'))
 assert.equal(seek.value,158.7)
 touch('pointerup',250)
 assert.equal(video.currentTime,158.7)
 assert.equal(hint.hidden,true)
 video.paused=true
 for(const [from,x,target] of [[15,10,0],[395,390,400]]){
  video.currentTime=from
  touch('pointerdown')
  touch('pointermove',x)
  touch('pointermove',x,200)
  touch('pointerup',x)
  assert.equal(video.currentTime,target)
  assert.equal(video.paused,true)
 }
 assert.deepEqual(calls,[])
})

test('播放中长按 300ms 临时 2×，松手、暂停、切后台和投屏均恢复原速',()=>{
 for(const end of ['pointerup','pointercancel','lostpointercapture','pause','emptied','blur','cast','multi']){
  const {video,touch,wait,hint,window,ui}=player()
  touch('pointerdown')
  wait(299)
  assert.equal(video.playbackRate,1.5)
  wait(1)
  assert.equal(video.playbackRate,2)
  assert.equal(video.defaultPlaybackRate,1.5)
  assert.equal(hint.hidden,false)
  touch('pointermove',350)
  if(end==='blur')window.dispatchEvent(new Event('blur'))
  else if(end==='cast')ui.restoreLevels()
  else if(end==='multi')touch('pointerdown',300,80,2)
  else touch(end)
  assert.equal(video.playbackRate,1.5,end)
  assert.equal(hint.hidden,true)
  assert.equal(video.currentTime,120)
 }
})

test('倍速提示以可见视频高度的 10% 为中心，排除上下黑边并随画幅变化更新',()=>{
 const {video,screen,touch,wait,hint,window}=player()
 const center=()=>parseFloat(hint.style['--hold-center'])
 let bounds={width:720,height:1560,top:0,left:0}
 screen.getBoundingClientRect=video.getBoundingClientRect=()=>bounds
 video.videoWidth=720
 video.videoHeight=1280
 touch('pointerdown')
 wait(300)
 assert.equal(center(),268) // 140 + 1280 * 10%
 video.videoHeight=1560
 video.dispatchEvent(new Event('resize'))
 assert.equal(center(),156)
 bounds={width:900,height:360,top:0,left:0}
 window.dispatchEvent(new Event('resize'))
 assert.equal(center(),36) // 左右黑边不影响纵向位置
 video.videoWidth=3000
 video.videoHeight=1000
 video.dispatchEvent(new Event('resize'))
 assert.equal(center(),60)
 bounds={width:360,height:204,top:96,left:20}
 window.dispatchEvent(new Event('resize'))
 assert.equal(center(),54) // 内嵌播放器的页面偏移不计入视频高度
 touch('pointerup')
 touch('pointerdown')
 touch('pointermove',340)
 assert.equal(hint.classList.contains('hold'),false)
 touch('pointerup',340)
})

test('取消横滑不跳转，暂停时长按不加速，无时长不跳转',()=>{
 const {video,touch,wait,seek}=player()
 touch('pointerdown')
 touch('pointermove',60)
 touch('pointercancel')
 assert.equal(seek.value,120)
 video.paused=true
 touch('pointerdown')
 wait(400)
 assert.equal(video.playbackRate,1.5)
 touch('pointerup')
 video.duration=Infinity
 touch('pointerdown')
 touch('pointermove',340)
 touch('pointerup')
 assert.equal(video.currentTime,120)
})

test('纵滑保留亮度和音量，触摸释放后仍可双击暂停',()=>{
 const {video,touch,wait,calls}=player()
 for(const x of [50,350]){
  touch('pointerdown',x)
  touch('pointermove',x,40)
  wait(350)
  assert.equal(video.playbackRate,1.5)
  touch('pointerup',x,40)
 }
 assert.deepEqual(calls.map(a=>a[0]),['levelStart','levelMove','levelEnd','levelStart','levelMove','levelEnd'])
 assert.deepEqual(calls.filter(a=>a[0]==='levelMove').map(a=>a[1]),['light','volume'])
 for(let i=0;i<2;i++){touch('pointerdown');touch('pointerup');wait(80)}
 assert.equal(video.paused,true)
})

test('竖屏全屏和内嵌播放均按视频区域的六分之一和三分之一划分竖滑',()=>{
 for(const bounds of [{left:0,top:0,width:360,height:780},{left:20,top:96,width:360,height:204}]){
  const {video,touch,calls,window}=player()
  window.innerWidth=bounds.width+2*bounds.left
  window.innerHeight=780
  video.getBoundingClientRect=()=>bounds
  const {left,top,height}=bounds,edge=height/6
  function swipe(x,y){
   touch('pointerdown',left+x,top+y)
   touch('pointermove',left+x,top+y+(y<height/2?30:-30))
   touch('pointermove',left+360-x,top+height/2)
   touch('pointerup',left+360-x,top+height/2)
  }
  for(const x of [60,300]){
   swipe(x,edge)
   swipe(x,height-edge)
  }
  for(const x of [120,180,239])swipe(x,height/2)
  assert.deepEqual(calls,[])
  assert.equal(video.currentTime,120)
  swipe(119,edge+1)
  swipe(240,height-edge-1)
  assert.deepEqual(calls.filter(a=>a[0]==='levelMove').map(a=>a[1]),['light','light','volume','volume'])
 }
})

test('横屏上下各六分之一和中间三分之一竖滑无效，移动到其他区域也不接管',()=>{
 const {video,window,touch,calls,wait}=player()
 window.innerWidth=900
 video.getBoundingClientRect=()=>({width:900,height:window.innerHeight,left:0,top:0})
 for(const height of [360,480]){
  window.innerHeight=height
  for(const x of [100,450,800]){
   for(const y of [0,height/6,height*5/6,height-1]){
    touch('pointerdown',x,y)
    touch('pointermove',x,180)
    touch('pointermove',x,220)
    touch('pointerup',x,220)
   }
  }
 }
 for(const x of [300,450,599]){
  touch('pointerdown',x,180)
  touch('pointermove',x,150)
  touch('pointermove',850,100)
  wait(350)
  touch('pointerup',850,100)
 }
 assert.deepEqual(calls,[])
 assert.equal(video.currentTime,120)
 assert.equal(video.playbackRate,1.5)
})

test('横屏按起点划分左右各三分之一，跨区不切换，中间仍可横滑和长按',()=>{
 const {video,window,touch,calls,wait}=player()
 window.innerWidth=900
 window.innerHeight=360
 video.getBoundingClientRect=()=>({width:900,height:360,left:0,top:0})
 for(const [x,y] of [[299,61],[600,299]]){
  touch('pointerdown',x,y)
  touch('pointermove',x,180)
  touch('pointermove',900-x,120)
  touch('pointerup',900-x,120)
 }
 assert.deepEqual(calls.filter(a=>a[0]==='levelMove').map(a=>a[1]),['light','light','volume','volume'])
 touch('pointerdown',450,180)
 touch('pointermove',650,180)
 touch('pointerup',650,180)
 assert.ok(video.currentTime>120)
 touch('pointerdown',450,180)
 wait(300)
 assert.equal(video.playbackRate,2)
 touch('pointerup',450,180)
 assert.equal(video.playbackRate,1.5)
})

test('安卓系统时间与退出按钮跟随全屏控件显隐，退出全屏后不再同步',()=>{
 const {screen,doc,window,touch,wait,calls}=player()
 let changed
 window.MutationObserver=class{
  constructor(fn){this.notify=fn}
  observe(target,options){
   assert.equal(target,screen)
   assert.equal(options.attributeFilter[0],'class')
   changed=this.notify
  }
  disconnect(){changed=null}
 }
 doc.fullscreenElement=screen
 doc.dispatchEvent(new Event('fullscreenchange'))
 wait(2700)
 changed()
 touch('pointerdown')
 touch('pointerup')
 wait(310)
 changed()
 screen.classList.add('casting')
 changed()
 screen.classList.remove('casting')
 changed()
 assert.deepEqual(calls.map(c=>c[0]),Array(5).fill('playerControls'))
 assert.deepEqual(calls.map(c=>c[2]),[true,false,true,false,true])
 doc.fullscreenElement=null
 doc.dispatchEvent(new Event('fullscreenchange'))
 assert.equal(changed,null)
})

test('桌面播放器不启用安卓手势',()=>{
 const {video,touch,wait}=player(false)
 touch('pointerdown')
 wait(500)
 assert.equal(video.playbackRate,1.5)
 touch('pointermove',340)
 touch('pointerup')
 assert.equal(video.currentTime,120)
})
