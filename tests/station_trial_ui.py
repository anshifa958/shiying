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
  videos=[]
  def route(r):
   if r.request.url.startswith('https://media.test/'):
    videos.append(r.request.url)
    if not r.request.url.endswith('fixture.mp4'):
     r.fulfill(status=404,body='missing')
     return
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
   const answer=window.failTrial?{}:{
    url:'https://media.test/missing.mp4',
    payload:{items:[{play:btoa(window.noVideo?'https://media.test/second.mp4':'https://media.test/fixture.mp4')},
                    {play:'https://media.test/unused.mp4'}]}}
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
  p.click('#generateMode')
  p.fill('#prefix','https://trial.example/api')
  assert not p.locator('#submitStation').count()
  assert p.is_enabled('#retryTrial') and p.inner_text('#retryTrial')=='自动验证'
  p.evaluate('window.failTrial=true;calls.length=0')
  p.click('#retryTrial')
  p.wait_for_selector('#trialStatus[data-state=error]')
  assert p.evaluate("calls.filter(m=>m.cmd==='request').map(m=>videoSite(m.url.split('?url=')[1]))")==[0,1,2,3]*3
  assert not p.input_value('#toolDocument')
  p.click('#chooseFilm')
  assert p.is_visible('#filmPicker') and p.is_visible('#grid .tile')
  p.click('#leavePicker')
  assert p.input_value('#prefix')=='https://trial.example/api'
  assert not p.locator('#submitStation').count()
  p.click('#chooseFilm')
  p.evaluate('calls.length=0;window.failTrial=true')
  p.click('#grid .tile')
  p.wait_for_selector('#trialStatus[data-state=error]')
  assert not p.locator('#submitStation').count() and '12 部' in p.inner_text('#trialStatus')
  urls=p.evaluate("calls.filter(x=>x.cmd==='request').map(x=>x.url)")
  assert len(set(urls))==len(urls)==12 and urls[0]=='https://trial.example/api?url=https://www.iqiyi.com/v_fixture.html'
  assert p.evaluate("calls.filter(x=>x.cmd==='request').map(x=>videoSite(x.url.split('?url=')[1]))")==[1,0,2,3]*3
  assert '直链' in p.locator('#trialReasons li').first.text_content()
  p.evaluate('window.failTrial=false;window.hold=true')
  p.click('#retryTrial')
  p.fill('#prefix','https://trial.example/resolve')
  assert p.evaluate("calls.some(x=>x.cmd==='cancelRequest')")
  p.click('#retryTrial')
  p.click('#stopTrial')
  assert not p.input_value('#toolDocument') and not p.locator('#submitStation').count()
  assert p.evaluate("calls.filter(x=>x.cmd==='cancelRequest').length===2")
  p.evaluate('window.hold=false;window.noVideo=true')
  p.click('#retryTrial')
  p.wait_for_selector('#trialStatus[data-state=error]')
  assert not p.locator('#submitStation').count() and not p.input_value('#toolDocument')
  assert p.locator('#trialReasons li').count()==36 and p.is_visible('#trialFailures')
  assert p.evaluate("config.custom.length===0 && !localStorage.getItem('config')")
  p.evaluate('window.noVideo=false;calls.length=0')
  videos.clear()
  p.click('#retryTrial')
  until("document.querySelector('.background-trial')?.currentTime>0")
  assert not p.input_value('#toolDocument') and not p.is_visible('#documentBox')
  assert '2 / 3' in p.inner_text('#analysisLabel')
  assert p.evaluate("()=>{const v=document.querySelector('.background-trial');return v.muted && !v.controls && v.volume===0 && !v.paused && video.volume===0.35}")
  p.click('#githubMode')
  until("config.custom.length===1")
  assert p.is_hidden('#documentBox') and p.is_visible('#githubSearch')
  p.click('#generateMode')
  p.wait_for_selector('#trialStatus[data-state=ok]')
  assert '320 × 180' in p.inner_text('#trialStatus') and '已自动添加' in p.inner_text('#trialStatus')
  assert not p.locator('#trialVideo,#resumeTrial,.background-trial').count()
  assert p.locator('#trialReasons li').count()==1
  assert p.evaluate("calls.filter(m=>m.cmd==='request').every(m=>m.url.includes('v_fixture.html'))")
  assert not any(v.endswith('unused.mp4') for v in videos)
  assert videos[0].endswith('missing.mp4') and videos[-1].endswith('fixture.mp4')
  rule=json.loads(p.input_value('#toolDocument'))['rule']
  assert rule['after']=={'stream':'payload.items.0.play','transforms':['trim','base64']}
  assert 'media.test' not in p.input_value('#toolDocument')
  assert p.is_hidden('#retryTrial') and p.input_value('#probeLimit')=='3'
  assert p.evaluate("config.custom.length===1&&!localStorage.getItem('watchHistory.v1')")
  assert p.evaluate("toolBody.scrollWidth<=toolBody.clientWidth && stationTool.scrollWidth<=stationTool.clientWidth")
  p.fill('#prefix','https://trial.example/auto')
  assert p.inner_text('#retryTrial')=='自动验证' and p.inner_text('#chooseFilm')=='选片验证'
  p.evaluate('calls.length=0')
  p.click('#retryTrial')
  p.wait_for_selector('#trialStatus[data-state=ok]')
  assert '已自动添加' in p.inner_text('#trialStatus')
  assert p.evaluate("config.custom.length===2&&calls.find(m=>m.cmd==='request').url.endsWith(sample)")
  if width==375:
   p.fill('#prefix','https://trial.example/other')
   assert p.is_enabled('#retryTrial') and p.is_enabled('#chooseFilm')
   p.click('#chooseFilm')
   p.evaluate("""searchSource=async i=>i===1?[{url:'https://www.iqiyi.com/v_second.html',title:'搜索选片',img:'https://local.test/logo.svg',platform:1}]:[]""")
   p.fill('#address','搜索选片')
   p.click('#go')
   p.get_by_text('搜索选片',exact=True).click()
   p.wait_for_selector('#trialStatus[data-state=ok]')
   assert '搜索选片' in p.inner_text('#trialTitle')
  count=3 if width==375 else 2
  p.click('#cancelTool')
  p.wait_for_selector('#stationTool',state='hidden')
  p.click('#cancel')
  p.reload()
  assert p.evaluate("n=>config.custom.length===n&&config.probeLimit===10&&config.custom[0].rule.after.stream==='payload.items.0.play'",count)
  p.click('#settings')
  p.select_option('#probeLimit','3')
  p.click('#openStationTool')
  assert not p.locator('#githubTrials,#githubTrialLimit').count()
  p.evaluate("""()=>{
   window.testRuns=[]
   searchGithubStations=async (existing,http,signal,notify)=>{
    const info={repos:1,files:1,duplicates:0,failed:0}
    for(const [i,host] of ['one','one','two','three','four'].entries()){
     const prefix='https://'+host+'.demo.cn/'+i+'?v='
     notify(info,{name:'测试'+i,key:prefix,prefix,updated:1,source:'demo/routes'})
    }
    return info
   }
   analyzeStation=async item=>{
    testRuns.push(item.prefix)
    return [{item:{...item,type:'probe'},label:'测试播放器'}]
   }
   resolveTimed=async()=>({stream:'https://media.test/fixture.mp4',choices:[{primary:true}]})
  }""")
  p.click('#githubAuto')
  until("document.querySelectorAll('.background-trial').length===3")
  assert p.inner_text('#githubTrialState')=='试播进行中'
  assert p.evaluate("new Set(testRuns.map(u=>new URL(u).hostname)).size===3&&testRuns.length===3")
  assert p.evaluate("[...document.querySelectorAll('.background-trial')].every(v=>v.muted&&v.volume===0)")
  p.click('#githubAuto')
  p.locator('#githubHits .trial-badge[data-state=ok]').nth(4).wait_for(timeout=14000)
  assert p.evaluate("!document.querySelector('.background-trial')&&testRuns.length===8")
  assert p.evaluate("n=>new Set(config.custom.map(x=>x.prefix)).size===n&&JSON.parse(localStorage.config).custom.length===n",count+5)
  assert not p.locator('#githubHits button').count()
  assert '本轮已添加 5' in p.inner_text('#githubTrialStatus')
  assert p.inner_text('#githubTrialState')=='试播已完成'
  assert p.evaluate("githubTrialProgress.value===5&&githubTrialProgress.max===5")
  p.evaluate("""window.nextBatch=searchGithubStations
   searchGithubStations=(e,h,s,notify)=>nextBatch(e,h,s,(info,item)=>{
    item.prefix=item.key=item.prefix.replace('.demo.cn','.next.cn')
    notify(info,item)
   });void 0""")
  p.click('#githubAuto')
  until("document.querySelectorAll('.background-trial').length===3")
  p.click('#cancelTool')
  until("!document.querySelector('.background-trial')&&!githubHits.childElementCount")
  p.click('#cancel')
  p.reload()
  assert p.evaluate("n=>config.custom.length===n",count+5)
  assert not errors,errors
  print(width,'film picker, failure, retry, cancellation, playback and persistence passed')
  p.close()
 b.close()
