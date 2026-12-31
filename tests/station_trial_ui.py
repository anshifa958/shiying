"""Offline film selection and playback with real MP4 decoding and a stubbed resolver."""
from pathlib import Path
import json, subprocess, tempfile
from playwright.sync_api import sync_playwright
from station_fixture import station_script

with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
 clip=Path(folder)/'fixture.mp4'
 subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=c=0x274759:s=320x180:r=8:d=605',
                 '-f','lavfi','-i','anullsrc=r=22050:cl=mono','-shortest','-c:a','aac','-c:v','libx264',
                 '-preset','ultrafast','-movflags','faststart',str(clip)],check=True)
 b=pw.chromium.launch(channel='msedge')
 for width,height in [(375,760),(1366,768)]:
  p=b.new_page(viewport=dict(width=width,height=height),has_touch=width==375)
  p.set_default_timeout(8000)
  errors=[]
  def until(expr):
   for _ in range(100):
    if p.evaluate(expr):return
    p.wait_for_timeout(50)
   raise AssertionError((errors,p.inner_text('#trialStatus'),expr))
  p.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   if r.request.url=='https://media.test/fixture.mp4':
    r.fulfill(path=clip,content_type='video/mp4')
    return
   file=Path('ui')/r.request.url.split('/')[-1]
   if file.is_file():r.fulfill(path=file)
   else:r.abort()
  p.route('**/*',route)
  p.add_init_script(station_script)
  p.add_init_script("""window.calls=[]
  window.Native={send(s){
   const m=JSON.parse(s)
   calls.push(m)
   if(m.cmd!=='request'||!m.url.startsWith('https://trial.example/')||window.hold)return
   const answer=window.failTrial?{}:{payload:{items:[{play:btoa('https://media.test/fixture.mp4')}]}}
   queueMicrotask(()=>reply(m.id,JSON.stringify(answer)))
  }}""")
  p.goto('https://local.test/index.html')
  p.evaluate("""()=>{
   ++feedID
   rows=[{url:'https://www.iqiyi.com/v_fixture.html',title:'试播影片',img:'https://local.test/logo.svg',platform:1}]
   renderCards(rows)
   $('video').volume=0.35
  }""")
  p.click('#settings')
  p.select_option('#probeLimit','3')
  p.click('#openStationTool')
  p.fill('#prefix','https://trial.example/api')
  assert p.is_disabled('#submitStation')
  p.click('#chooseFilm')
  assert p.is_visible('#filmPicker') and p.is_visible('#grid .tile')
  p.click('#leavePicker')
  assert p.input_value('#prefix')=='https://trial.example/api'
  assert p.is_disabled('#submitStation')
  p.click('#chooseFilm')
  p.evaluate('calls.length=0;window.failTrial=true')
  p.click('#grid .tile')
  p.wait_for_selector('#trialStatus[data-state=error]')
  assert p.is_disabled('#submitStation') and '直链' in p.inner_text('#trialStatus')
  assert p.evaluate("calls.filter(x=>x.cmd==='request').map(x=>x.url)")==['https://trial.example/api?url=https://www.iqiyi.com/v_fixture.html']
  p.evaluate('window.failTrial=false;window.hold=true')
  p.click('#retryTrial')
  p.fill('#prefix','https://trial.example/resolve')
  assert p.evaluate("calls.some(x=>x.cmd==='cancelRequest')")
  p.evaluate('window.hold=false')
  p.click('#retryTrial')
  until("trialVideo.currentTime>0 && !trialVideo.paused")
  assert p.is_disabled('#submitStation')
  assert p.evaluate("trialVideo.controls && !trialVideo.muted && trialVideo.volume===0.35")
  p.wait_for_selector('#trialStatus[data-state=ok]')
  assert p.evaluate("trialVideo.currentTime>=2 && !trialVideo.paused && trialVideo.videoWidth===320")
  rule=json.loads(p.input_value('#toolDocument'))['rule']
  assert rule['after']=={'stream':'payload.items.0.play','transforms':['trim','base64']}
  assert 'media.test' not in p.input_value('#toolDocument')
  assert p.is_enabled('#submitStation') and p.input_value('#probeLimit')=='3'
  assert p.evaluate("config.custom.length===0&&!localStorage.getItem('watchHistory.v1')")
  assert p.evaluate("toolBody.scrollWidth<=toolBody.clientWidth && stationTool.scrollWidth<=stationTool.clientWidth")
  if width==375:
   p.fill('#prefix','https://trial.example/other')
   assert p.is_disabled('#submitStation') and not p.is_visible('#trialVideo')
   p.click('#chooseFilm')
   p.evaluate("""searchSource=async i=>i===1?[{url:'https://www.iqiyi.com/v_second.html',title:'搜索选片',img:'https://local.test/logo.svg',platform:1}]:[]""")
   p.fill('#address','搜索选片')
   p.click('#go')
   p.get_by_text('搜索选片',exact=True).click()
   p.wait_for_selector('#trialStatus[data-state=ok]')
   assert '搜索选片' in p.inner_text('#trialTitle')
  p.click('#submitStation')
  p.wait_for_selector('#stationTool',state='hidden')
  until("trialVideo.hidden && !trialVideo.hasAttribute('src')")
  p.click('#cancel')
  p.reload()
  assert p.evaluate("config.custom.length===1&&config.probeLimit===10&&config.custom[0].rule.after.stream==='payload.items.0.play'")
  assert not errors,errors
  print(width,'film picker, failure, retry, cancellation, playback and persistence passed')
  p.close()
 b.close()
