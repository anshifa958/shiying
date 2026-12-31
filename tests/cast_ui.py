"""Offline test of episode transitions, the Android bridge and per-player preferences."""
import subprocess, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
 clip=Path(folder)/'clip.mp4'
 subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=c=0x274759:s=640x360:r=10:d=600',
                 '-an','-vcodec','libx264','-preset','ultrafast','-movflags','faststart',str(clip)],check=True)
 browser=pw.chromium.launch(channel='msedge',args=['--autoplay-policy=no-user-gesture-required','--mute-audio'])
 for width,height,touch in [(1366,768,False),(375,760,True),(320,570,True)]:
  p=browser.new_page(has_touch=touch,is_mobile=touch,viewport={'width':width,'height':height})
  p.set_default_timeout(4800)
  errors=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   path=Path("ui")/r.request.url.split('/')[-1]
   if path.is_file(): r.fulfill(path=path)
   elif r.request.url.startswith('https://media.example/'):
    data=clip.read_bytes()
    offset=int((r.request.headers.get('range') or 'bytes=0-').split('=')[1].split('-')[0])
    r.fulfill(status=206,body=data[offset:],content_type='video/mp4',
     headers={'Content-Range':f'bytes {offset}-{len(data)-1}/{len(data)}','Accept-Ranges':'bytes'})
   else:r.abort()
  p.route('**/*',route)
  p.add_init_script("""window.calls=[];window.Native={supportsSystemLevels(){return this.supportsCast()},send(s){calls.push(JSON.parse(s))},supportsCast(){return """+str(touch).lower()+"""}}""")
  from station_fixture import station_script
  p.add_init_script(station_script)
  p.goto('https://local.test/index.html')
  def until(condition):
   for _ in range(100):
    if p.evaluate(condition):return
    p.wait_for_timeout(60)
   raise AssertionError((condition,errors,p.evaluate("[video.error?.message,video.currentTime,$('message').textContent,$('castStatus').textContent,requestedEpisode, $('unavailable').textContent]")))
  def start():
   p.evaluate("""()=>{
    window.rec=()=>JSON.parse(localStorage.getItem('watchHistory.v1')||'[]')
    window.command=name=>calls.filter(x=>x.cmd===name).at(-1)
    config.disabled=presets.slice(1)
    request=async url=>{
     const n=Number(new URL(url).searchParams.get('episode'))||1
     return {url:'https://media.example/'+n+'.mp4',selected_episode:n,selected:{contentId:'fixture'},episodes_available:[1,2,3]}
    }
    start('https://www.iqiyi.com/v_xxx.html')
   }""")
   until('video.currentTime>0&&!video.paused')
  start()
  assert p.is_visible('#castButton')==touch
  assert p.evaluate("!$('castButton').hidden")==touch
  assert p.is_checked('#autoNext')
  p.locator('#screen').screenshot(path=f'.work/local{width}.png')
  p.evaluate("video.currentTime=599.8")
  until("requestedEpisode===2&&!video.paused&&video.currentTime>0")
  assert p.evaluate("rec().some(r=>r.complete)&&!!lastRoute")
  p.locator('#screen').screenshot(path=f'.work/controls-{width}.png')
  p.evaluate("video.pause();video.playbackRate=1.25;$('elapsed').textContent='1:24:12';$('duration').textContent=' / 1:45:54'")
  if touch:
   for test_width in [320,346,375,431,541,736]:
    p.set_viewport_size({'width':test_width,'height':height})
    assert p.evaluate("""()=> $('expand').getBoundingClientRect().right<=innerWidth-5 &&
      $('clock').getBoundingClientRect().right<=$('castButton').getBoundingClientRect().left"""),test_width
   p.set_viewport_size({'width':width,'height':height})
  p.evaluate("video.playbackRate=1;video.play()")
  assert p.evaluate("""()=> $('expand').getBoundingClientRect().right<=innerWidth &&
     $('prev').getBoundingClientRect().right<=$('togglePlay').getBoundingClientRect().left""")
  p.uncheck('#autoNext')
  p.evaluate('video.currentTime=599.8')
  until("video.ended")
  assert p.evaluate("requestedEpisode===2")
  p.reload()
  start()
  assert not p.is_checked('#autoNext')
  if not touch:
   assert not errors,errors
   p.close()
   continue
  def connect():
   assert p.evaluate("""()=>{
    const ids=[...document.querySelectorAll('.control-row>*')].filter(e=>!e.hidden).map(e=>e.id)
    return ids.slice(-5).join(',')==='castButton,localNext,pick,morePlay,expand' &&
     $('expand').getBoundingClientRect().right<=innerWidth && $('morePlay').textContent==='倍速'
   }""")
   p.locator('#screen').screenshot(path=f'.work/mobile-bar{width}.png')
   p.tap('#castButton')
   p.evaluate("window.id1=command('castScan').id;castEvent(id1,'device','客厅电视')")
   p.tap('#castList button')
   assert p.evaluate("video.paused&&command('castStart').url==='https://media.example/1.mp4'&&command('castStart').body.index===0")
   p.evaluate("castEvent(id1,'started','');castEvent(id1,'poll','PLAYING|40|true')")
  connect()
  assert p.is_checked('#castAutoNext') and not p.is_visible('#autoNext')
  assert p.evaluate("castRemote.scrollWidth<=castRemote.clientWidth&&castRemote.scrollHeight<=castRemote.clientHeight")
  p.locator('#screen').screenshot(path=f'.work/cast{width}.png')
  p.tap('#castMore')
  assert p.is_visible('#castFull') and p.inner_text('#castRemaining')=='09:20'
  p.screenshot(path=f'.work/cast-full{width}.png')
  for w,h in [(height,width),(width,height)]:
   p.set_viewport_size({'width':w,'height':h})
   assert p.locator('#castChange').bounding_box()['height']==38
   assert p.evaluate("castRemote.scrollWidth<=castRemote.clientWidth&&castRemote.scrollHeight<=castRemote.clientHeight"),(w,h)
   if w>h:p.screenshot(path=f'.work/cast-landscape{width}.png')
  p.tap('#castForward')
  assert p.evaluate("command('castSeek').body===50")
  p.tap('#castRewind')
  assert p.evaluate("command('castSeek').body===30")
  p.tap('#castChange')
  p.evaluate("castEvent(command('castScan').id,'device','客厅电视\\n192.168.1.62\\ntrue');castEvent(command('castScan').id,'device','书房电视\\n192.168.1.70\\nfalse')")
  p.screenshot(path=f'.work/cast-list{width}.png')
  assert p.locator('#castList button').first.is_disabled()
  p.tap('#castClose')
  p.tap('#castBack')
  assert p.is_visible('#castMore') and not p.is_visible('#castFull')
  p.tap('#castToggle')
  assert p.evaluate("!!command('castPause')")
  p.evaluate("castEvent(id1,'state','PAUSED_PLAYBACK')")
  p.tap('#castToggle')
  assert p.evaluate("!!command('castPlay')")
  p.evaluate("castRange.value=73;castRange.dispatchEvent(new Event('change'))")
  assert p.evaluate("command('castSeek').body===73")
  p.evaluate("castEvent(id1,'poll','PLAYING|599|true');castEvent(id1,'advance','')")
  until("!!command('castSwitch')")
  assert p.evaluate("requestedEpisode===2&&command('castSwitch').url==='https://media.example/2.mp4'&&video.paused&&rec().some(r=>r.complete)")
  p.evaluate("window.id2=command('castSwitch').body.next;castEvent(id1,'error','stale');castEvent(id2,'started','')")
  assert p.is_visible('#castRemote')
  p.uncheck('#castAutoNext')
  p.evaluate("castEvent(id2,'poll','PLAYING|599|true');castEvent(id2,'complete','')")
  assert p.evaluate("requestedEpisode===2&&castStatus.textContent==='本集播放完毕'")
  p.tap('#castNext')
  until("command('castSwitch').id===id2")
  p.evaluate("window.id3=command('castSwitch').body.next;castEvent(id3,'started','');castEvent(id3,'poll','PLAYING|56|true')")
  assert p.is_disabled('#castNext')
  p.tap('#castPrev')
  until("command('castSwitch').id===id3")
  assert p.evaluate("requestedEpisode===2&&command('castSwitch').url==='https://media.example/2.mp4'")
  p.evaluate("window.id4=command('castSwitch').body.next;castEvent(id4,'started','');castEvent(id4,'poll','PLAYING|56|true')")
  p.tap('#castStop')
  until("!video.paused&&video.currentTime>=56")
  assert p.evaluate("command('castStop').id===id4")
  p.check('#autoNext')
  p.reload()
  start()
  connect()
  assert not p.is_checked('#castAutoNext') and p.is_checked('#autoNext')
  p.check('#castAutoNext')
  p.evaluate("castEvent(id1,'poll','PLAYING|599|true');castEvent(id1,'unavailable','');castEvent(id1,'stopped','')")
  assert p.evaluate("requestedEpisode===null&&castStatus.textContent==='电视已停止播放'")
  p.tap('#castChange')
  p.evaluate("window.other=command('castScan').id;castEvent(other,'device','卧室电视')")
  p.tap('#castList button')
  assert p.evaluate("command('castStart').id===other&&command('castStart').body.position===599")
  p.evaluate("castEvent(other,'started','');castEvent(other,'poll','PLAYING|70|true')")
  p.evaluate("castEvent(other,'prepare','')")
  until("!!command('castQueue')")
  first,queued=p.evaluate("[command('castStart'),command('castQueue')]")
  p.reload()
  p.evaluate("""([first,next])=>{
   restoreCast(first.id,'卧室电视',first.url,first.body,70,600,false,true,next.url,next.body)
  }""",[first,queued])
  assert p.is_visible('#castRemote') and p.inner_text('#castTime')=='01:10'
  p.evaluate("""([first,next])=>{
   castEvent(first.id,'advanced',String(next.body.next))
   castEvent(next.body.next,'started','')
   castEvent(next.body.next,'poll','PLAYING|3|true|600')
  }""",[first,queued])
  assert p.evaluate("requestedEpisode===2&&video.paused&&!calls.some(c=>['castStart','castSwitch','castStop'].includes(c.cmd))")
  p.tap('#castStop')
  assert not errors,errors
  p.close()
 browser.close()
 print('Local and DLNA episode controls passed')
