"""Exercise real player event handlers with a controlled clock and frozen media."""
from datetime import datetime, timezone
from pathlib import Path
from playwright.sync_api import sync_playwright
from station_fixture import station_script

Path('.work').mkdir(exist_ok=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='msedge')
 for width,height in [(375,760),(1366,768),(320,570)]:
  p=b.new_page(viewport=dict(width=width,height=height))
  errors=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   path=Path('ui')/r.request.url.split('/')[-1]
   if path.is_file():r.fulfill(path=path)
   else:r.abort()
  p.route('**/*',route)
  p.add_init_script(station_script)
  p.add_init_script('window.Native={send(){}}')
  p.clock.install(time=datetime(2026,1,1,tzinfo=timezone.utc))
  p.clock.pause_at(datetime(2026,1,1,0,0,5,tzinfo=timezone.utc))
  p.goto('https://local.test/index.html')
  p.evaluate("""()=>{
   view('player')
   window.timeouts=0
   window.backup=true
   window.fire=type=>video.dispatchEvent(new Event(type))
   for(const [key,value] of Object.entries({paused:false,readyState:4,currentTime:0,src:'',duration:1200})){
    Object.defineProperty(video,key,{configurable:true,writable:true,value})
   }
   video.play=async()=>{video.paused=false;fire('play')}
   video.pause=()=>{video.paused=true;fire('pause')}
   video.load=()=>{}
   window.run=(switching=false)=>play('https://media.test/a.mp4',switching?0:87,()=>{
    timeouts++
    clearPlayer()
    fail('已超时')
   },1200,{switching,hasBackup:()=>backup})
   run()
  }""")
  def check(label,seconds=None):
   text=p.inner_text('#message')
   assert label in text and (seconds is None or str(seconds)+' 秒' in text),(text,label,seconds)
   assert p.evaluate("""()=>{
    const m=$('message'),s=$('screen').getBoundingClientRect(),r=m.getBoundingClientRect()
    return getComputedStyle(m,'::before').animationName==='playerSpin'&&
     getComputedStyle(m).pointerEvents==='none'&&r.left>=s.left&&r.right<=s.right&&
     Math.abs(r.y+r.height/2-s.y-s.height/2)<1
   }""")
   # CSS animations run on the compositor, independently of the mocked JS clock.
   p.evaluate("()=>Promise.all($('message').getAnimations().filter(a=>a.animationName==='playerFade').map(a=>a.finished))")
  def hidden():
   assert p.evaluate("!$('message').textContent&&!$('message').classList.contains('loading')")
  check('正在缓冲',16)
  p.clock.run_for(8500)
  check('正在缓冲',8)
  p.evaluate("fire('playing');fire('waiting')")
  check('正在缓冲',8)
  p.clock.run_for(3000)
  check('秒后切线',5)
  p.locator('#screen').screenshot(path=f'.work/buffering-{width}.png')
  p.evaluate("fire('waiting')")
  p.clock.run_for(4999)
  assert p.evaluate('timeouts===0')
  p.clock.run_for(1)
  assert p.evaluate("timeouts===1&&$('message').textContent==='已超时'&&!$('message').classList.contains('loading')")
  p.evaluate("run(true)")
  p.clock.run_for(500)
  check('正在切换线路',16)
  p.locator('#screen').screenshot(path=f'.work/switching-{width}.png')
  p.evaluate("fire('playing');backup=false;fire('waiting')")
  p.clock.run_for(9000)
  check('正在缓冲',7)
  p.evaluate("video.pause()")
  hidden()
  p.clock.run_for(20000)
  assert p.evaluate("timeouts===1")
  p.evaluate("video.play();fire('playing')")
  p.clock.run_for(1500)
  check('播放卡顿',15)
  p.evaluate("video.currentTime=10;fire('timeupdate')")
  hidden()
  p.evaluate("fire('waiting')")
  p.clock.run_for(2000)
  p.evaluate("backup=true")
  p.clock.run_for(1000)
  check('秒后切线',5)
  p.evaluate("fire('playing')")
  hidden()
  p.evaluate("backup=false;fire('waiting')")
  p.clock.run_for(15999)
  assert p.evaluate('timeouts===1')
  p.clock.run_for(1)
  assert p.evaluate('timeouts===2')
  p.evaluate("run();fire('playing')")
  p.evaluate("fire('waiting');home()")
  p.clock.run_for(18000)
  hidden()
  assert p.evaluate('timeouts===2') and not errors,errors
  print(width,'playback feedback and timeouts passed')
  p.close()
 b.close()
