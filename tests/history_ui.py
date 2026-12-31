"""History integration test with a local silent clip and offline station responses."""
import asyncio, base64, subprocess, tempfile
from pathlib import Path
from playwright.async_api import async_playwright

async def main():
 with tempfile.TemporaryDirectory() as folder:
  clip=Path(folder)/'history.mp4'
  subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=c=0x274759:s=640x360:r=10:d=600',
                 '-an','-vcodec','libx264','-preset','ultrafast','-movflags','faststart',str(clip)],check=True)
  fixture=base64.b64encode(clip.read_bytes()).decode()
 async with async_playwright() as pw:
  b=await pw.chromium.launch(channel='msedge',args=['--autoplay-policy=no-user-gesture-required','--mute-audio'])
  async def check(w,h,touch):
   p=await b.new_page(viewport={'width':w,'height':h},has_touch=touch,is_mobile=touch)
   p.set_default_timeout(4500)
   errors=[]
   p.on('pageerror',lambda e: errors.append(str(e)))
   async def route(r):
    path=Path('ui')/r.request.url.split('/')[-1]
    if path.is_file():await r.fulfill(path=path)
    else:await r.abort()
   await p.route('**/*',route)
   await p.add_init_script('window.Native={send(){}}')
   async def setup():
    await p.evaluate("""file=>{
     const clip=URL.createObjectURL(new Blob([Uint8Array.from(atob(file),c=>c.charCodeAt(0))],{type:'video/mp4'}))
     window.rec=()=>JSON.parse(localStorage.getItem('watchHistory.v1')||'[]')
     window.urls=['a','b','c'].map(x=>'https://www.iqiyi.com/v_'+x+'.html')
     rows=urls.map((url,i)=>({url,title:['测试影片','第二部','第三部'][i]}))
     config.disabled=presets.slice(1)
     request=async url=>({url:'https://media.invalid/clip.mp4?secret=sample',selected_episode:requestedEpisode??1,episodes_available:[1,2,3]})
     media=()=>clip
    }""",fixture)
   async def until(expr):
    for _ in range(70):
     if await p.evaluate(expr):return
     await asyncio.sleep(.05)
    raise AssertionError((w,expr,errors,await p.evaluate("[rec(),video.currentTime,video.readyState,$('message').textContent]")))
   async def click(s):
    if touch:await p.locator(s).tap()
    else:await p.locator(s).click()
   from station_fixture import station_script
   await p.add_init_script(station_script)
   await p.goto('https://local.test/index.html')
   await setup()
   await p.evaluate("start(urls[0])")
   await until('rec().length===1 && video.currentTime>0')
   await p.evaluate("video.currentTime=43")
   await until('rec()[0].position>=43')
   await click('#episodes button:nth-child(2)')
   await until('rec().length===2 && rec()[0].requested===2')
   await p.evaluate('video.currentTime=24')
   await until('rec()[0].position>=24')
   for i in [1,2]:
    await p.evaluate('i=>start(urls[i])',i)
    await until('rec().length==='+str(i+2))
   await click('#showHistory')
   assert await p.locator('.history-row').count()==4
   assert await p.evaluate("document.documentElement.scrollWidth<=innerWidth && historyDialog.scrollWidth<=historyDialog.clientWidth && !localStorage.getItem('watchHistory.v1').includes('secret')")
   await click('.history-row:first-child .remove-watch')
   await click('#historyCancel')
   assert await p.evaluate('rec().length===4')
   await click('.history-row:first-child .remove-watch')
   await click('#historyAccept')
   await click('#historyClose')
   await p.evaluate('video.currentTime=48')
   await p.wait_for_timeout(400)
   await p.evaluate('home()')
   assert await p.evaluate('rec().length===3 && rec().every(r=>r.url!==urls[2])')
   await p.reload()
   await setup()
   await click('#showHistory')
   await click('.history-row:nth-child(2) .history-item')
   await until('requestedEpisode===2&&video.currentTime>=24&&!video.paused')
   await until('rec().length===3&&rec()[0].url===urls[0]')
   await click('#showHistory')
   await click('#historyManage')
   await click('#historyAll')
   await click('.history-row:nth-child(2) input')
   assert await p.locator('#historyCount').inner_text()=='已选 2 / 3'
   await click('#historyDelete')
   await click('#historyAccept')
   assert await p.evaluate('rec().length===1&&rec()[0].url===urls[1]')
   await click('#historyAll')
   await click('#historyDelete')
   await click('#historyAccept')
   assert await p.locator('#historyEmpty').is_visible()
   await p.evaluate('window.back()')
   await p.evaluate('home()')
   await p.reload()
   await click('#showHistory')
   assert await p.locator('#historyEmpty').is_visible()
   assert not errors,errors
   print(w,'history OK',flush=True)
   await p.close()
  await asyncio.gather(check(1366,800,False),check(375,750,True),check(320,640,True))
  await b.close()
if __name__=='__main__':asyncio.run(main())
