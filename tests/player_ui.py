from playwright.async_api import async_playwright
import asyncio, base64, subprocess, tempfile
from pathlib import Path
# Integration test with a silent local clip. Requires ffmpeg, Playwright and Edge.
async def main():
 with tempfile.TemporaryDirectory() as folder:
  clip=Path(folder)/'fixture.mp4'
  subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=c=0x274759:s=640x360:r=10:d=300',
                  '-an','-vcodec','libx264','-preset','ultrafast','-movflags','faststart',str(clip)],check=True)
  fixture=base64.b64encode(clip.read_bytes()).decode()
 Path('.work').mkdir(exist_ok=True)
 async with async_playwright() as pw:
  b=await pw.chromium.launch(channel='msedge',args=["--autoplay-policy=no-user-gesture-required"])
  async def check(w,h,touch):
   page=await b.new_page(has_touch=touch,is_mobile=touch,viewport={'width':w,'height':h})
   page.set_default_timeout(3000)
   errors=[]
   async def until(expr):
    for i in range(60):
     if await page.evaluate(expr):return
     await asyncio.sleep(.05)
    raise Exception((w,expr,errors,await page.evaluate("[video.paused,video.readyState,video.error?.message]")))
   page.on('pageerror',lambda e:errors.append(str(e)))
   async def route(r):
    path=Path("ui")/r.request.url.split('/')[-1]
    if path.is_file(): await r.fulfill(path=path)
    else:await r.abort()
   await page.route("**/*",route)
   if touch:
    await page.add_init_script("""window.calls=[]
     window.Native={supportsSystemLevels(){return true},send(s){
      const m=JSON.parse(s);calls.push(m)
      if(m.cmd==='levelMove')systemLevel(m.id,m.url==='light',m.url==='light'?81:35)
     }}""")
    cdp=await page.context.new_cdp_session(page)
   else:await page.add_init_script("window.Native={send(){}}")
   from station_fixture import station_script
   await page.add_init_script(station_script)
   await page.goto("https://local.test/index.html")
   await page.evaluate("""async file=>{
    const u=URL.createObjectURL(new Blob([Uint8Array.from(atob(file),c=>c.charCodeAt(0))],{type:'video/mp4'}))
    series=Array.from({length:49},(_,i)=>({label:'第 '+(i+1)+' 集',url:'test'+i}))
    source=series[0].url
    makeSession=ctx=>{window.last=ctx.ep; $('title').textContent='第'+ctx.ep+'集';play(u,0,()=>{throw Error('video failed')})}
    await resolveVideo()
   }""",fixture)
   await until("video.readyState>=2&&!video.paused")
   L=page.locator
   async def click(sel):
    if touch:await L(sel).tap()
    else:await L(sel).click()
   async def snap(file):
    await L('#screen').screenshot(path=f'.work/p{w}{file}.png')
   async def double_tap():
    box=await L('#video').bounding_box()
    x,y=box['x']+box['width']/2,box['y']+box['height']*.4
    await page.touchscreen.tap(x,y)
    await page.wait_for_timeout(75)
    await page.touchscreen.tap(x+4,y+2)
   async def swipe(side):
    box=await L('#video').bounding_box()
    x=box['x']+box['width']*(.25 if side=='light' else .75)
    y=box['y']+box['height']*.55
    for i in range(5):
     await cdp.send('Input.dispatchTouchEvent',{'type':'touchMove' if i else 'touchStart',
      'touchPoints':[{'x':x,'y':y-box['height']*.05*i}]})
    await cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
    assert await page.evaluate("""side=>{
      const actions=calls.filter(x=>x.cmd==='levelMove')
      return actions.at(-1)?.url===side && Math.abs(actions.at(-1)?.body-.2)<.02 &&
        !$('levelHud').hidden && !video.paused
    }""",side), (w,side,errors)
    await snap(side)
    await until("$('levelHud').hidden")
   assert await L('#volume,#volumeValue,.volume-control').count()==0
   if touch:
    assert await page.evaluate("video.volume===1&&!calls.some(c=>c.cmd.startsWith('level'))")
    await swipe('light')
    await swipe('volume')
    await double_tap()
    await until('video.paused&&!document.fullscreenElement')
    await click('#video')
    await page.wait_for_timeout(550)
    assert await page.evaluate("video.paused && $('screen').classList.contains('controls-idle')")
    await double_tap()
    await until('!video.paused&&!document.fullscreenElement')
   await snap('bar')
   assert await L('#prev').is_hidden()
   await click('#next')
   await until("last===2&&video.currentTime>0")
   await click('#prev')
   await until("last===1&&video.currentTime>0")
   assert await L('#prev').is_hidden()
   await click('#next')
   await until("last===2&&video.currentTime>0")
   await click('#pick')
   await snap('list')
   assert await L('#episodeGrid .active').text_content()=='2'
   await click('#episodeGrid button:nth-child(28)')
   await until("last===28&&video.currentTime>0")
   await click('#expand')
   await until("document.fullscreenElement?.id==='screen'")
   if not touch:await page.mouse.move(180,125)
   await page.wait_for_timeout(3100)
   assert await L('#exitFull').is_hidden() and await L('#next').is_hidden(),w
   if touch:assert await page.evaluate("calls.filter(c=>c.cmd==='playerControls').at(-1)?.body===false")
   if touch:await page.touchscreen.tap(165,140)
   else:await page.mouse.move(195,135)
   await page.wait_for_timeout(550)
   if touch:
    # Android displays its native exit button instead of the WebView button.
    assert await L('#exitFull').is_hidden() and await L('#next').is_visible(),w
    assert await page.evaluate("calls.filter(c=>c.cmd==='playerControls').at(-1)?.body===true")
   else:assert await L('#exitFull').is_visible(),w
   if touch:
    assert await page.evaluate('!video.paused')
    await swipe('light')
    await swipe('volume')
    await page.touchscreen.tap(165,140)
    await page.wait_for_timeout(550)
    assert await L('#exitFull').is_hidden()
    assert await page.evaluate("calls.filter(c=>c.cmd==='playerControls').at(-1)?.body===false")
    assert await page.evaluate('!video.paused')
    await double_tap()
    await until('video.paused&&!!document.fullscreenElement')
    await double_tap()
    await until('!video.paused&&!!document.fullscreenElement')
   await click('#pick')
   await click('#episodeGrid button:last-child')
   await until("last===49&&video.currentTime>0")
   assert await L('#next').is_hidden() and await L('#pick').is_visible()
   await click('#prev')
   await until("last===48&&video.currentTime>0")
   assert await page.evaluate("!!document.fullscreenElement")
   if touch:
    assert await L('#sound').is_hidden()
    assert await L('#morePlay').inner_text()=='倍速'
   else:
    await click('#sound')
    await click('#level')
    await until("localStorage.playerVolume>0.4")
    await snap('volume')
    await click('#mute')
    await until("video.muted&&$('percent').textContent==='静音'")
    await click('#mute')
    await until("!video.muted&&$('percent').textContent.endsWith('%')")
    await click('#sound')
   await click('#timeline')
   await until("video.currentTime>100")
   await click('#morePlay')
   await click('#speeds button:last-child')
   await until("video.playbackRate===2")
   await click('#togglePlay')
   await until("video.paused")
   if touch:
    assert await page.evaluate("calls.filter(c=>c.cmd==='playerControls').at(-1)?.body===true")
    await page.evaluate("document.exitFullscreen()")
   else:await click('#exitFull')
   await until("!document.fullscreenElement")
   await page.evaluate("series=series.slice(0,1);selected=0;controls({})")
   assert await L('#prev').is_hidden() and await L('#next').is_hidden() and await L('#pick').is_hidden() and await L('#autoNext').is_hidden()
   await page.evaluate("series=[];requestedEpisode=null;data={episodes_available:[1,2,3],selected_episode:'2'};controls(data)")
   await click('#next')
   await until("last===3&&video.currentTime>0")
   assert await L('#next').is_hidden()
   await click('#prev')
   await until("last===2&&video.currentTime>0")
   if touch:
    await page.evaluate('home()')
    assert await page.evaluate("calls.some(c=>c.cmd==='levelRestore')&&!localStorage.playerVolume")
   else:
    remembered=await page.evaluate("Number(localStorage.playerVolume)")
    await page.reload()
    assert await page.evaluate("video.volume") == remembered
   print(w,'passed',flush=True)
   assert not errors
  await asyncio.gather(check(1400,850,False),check(375,750,True),check(320,660,True))
  await b.close()
if __name__=='__main__':asyncio.run(main())
