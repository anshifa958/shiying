"""Offline search, deduplication, verification handoff and settings persistence."""
import json, hashlib, os
from pathlib import Path
from playwright.sync_api import sync_playwright
from station_fixture import station_script
custom={'name':'保留站','type':'probe','prefix':'https://keep.demo.cn/?url='}
rows=[{'type':0,'url':url} for url in [
 'https://keep.demo.cn/?url={url}', 'https://jx.937937.online/?url=',
 'https://www.8090g.cn/?url=', 'https://www.8090g.cn/?url={url}']]
text=json.dumps({'parses':rows+[{'type':0,'url':f'https://fixture{i}.demo.cn/play?url='} for i in range(30)]})
raw=text.encode()
entry={'type':'blob','path':'jsm.json','size':len(raw),
       'sha':hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()}
with sync_playwright() as w:
 b=w.chromium.launch(channel='msedge')
 for width,height in [(375,760),(320,570),(736,340),(1366,768)]:
  p=b.new_page(viewport={'width':width,'height':height},has_touch=width<600)
  p.set_default_timeout(4000)
  errors=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   f=Path('ui')/r.request.url.split('/')[-1]
   if f.is_file():r.fulfill(path=f)
   else:r.abort()
  p.route('**/*',route)
  p.add_init_script(station_script)
  p.add_init_script("""window.Native={send(s){
   const {cmd,id,url}=JSON.parse(s)
   if(cmd!=='githubRequest')return
   window.searchCalls=(window.searchCalls||0)+1
   const data=url.endsWith('/repos/qist/tvbox')?'{"full_name":"qist/tvbox","default_branch":"master","pushed_at":"2026-05-20T08:00:00Z"}':
     url.includes('/search/repositories?')?'{"items":[{"full_name":"demo/config","default_branch":"main","pushed_at":"2026-01-03T08:00:00Z"}]}':
     url.includes('/git/trees/')?window.tree:window.fixture
   queueMicrotask(()=>reply(id,data,''))
  }}""")
  p.goto('https://local.test/index.html')
  p.evaluate("c=>localStorage.config=JSON.stringify({custom:[c],parallel:false,prefix:c.prefix})",custom)
  p.reload()
  p.click('#settings')
  assert p.locator('#parallel,#presets,.default-badge').count()==0
  p.locator('.custom-row .toggle-station').first.click()
  p.locator('.builtin-row .toggle-station').first.click()
  p.click('#save')
  p.reload()
  p.click('#settings')
  assert p.locator('.station-off').count()==2
  assert p.evaluate("config.custom.length===1&&stationConfig().length===presets.length-1")
  if os.getenv('UI_SHOTS'):p.screenshot(path=f'.work/stations-{width}.png')
  p.click('#openStationTool')
  assert p.is_visible('#githubSearch') and not p.is_visible('#generatorFields')
  assert p.inner_text('.tool-modes button:first-child')=='GitHub 搜索'
  assert not p.locator('#importMode').count()
  assert not p.locator('#githubHttp,#githubLines,#githubQuery,#githubGo,#githubExamples').count()
  assert p.evaluate("stationTool.offsetWidth===innerWidth&&stationTool.offsetHeight===innerHeight&&!window.searchCalls")
  p.evaluate("data=>Object.assign(window,data)",dict(tree=json.dumps(dict(tree=[entry])),fixture=text))
  p.click('#githubAuto')
  p.wait_for_function("document.querySelector('#githubAuto').textContent==='自动搜索'")
  assert p.locator('#githubHits li').count()==31
  assert '2 个仓库' in p.inner_text('#githubStatus')
  assert 'qist/tvbox' in p.locator('#githubHits .source').first.inner_text()
  assert p.evaluate("toolBody.scrollWidth<=toolBody.clientWidth")
  if os.getenv('UI_SHOTS'):p.screenshot(path=f'.work/search-{width}.png')
  p.evaluate("analyzeStation=async item=>[{item,label:'fixture'}];verifyStation=async()=> '640 × 360'")
  for how in ['button','system','escape']:
   play=p.locator('#githubHits button').nth(23)
   play.evaluate("b=>b.scrollIntoView({block:'center'})")
   top=p.evaluate("toolBody.scrollTop")
   assert top>0
   play.click()
   p.wait_for_selector('#submitStation:enabled')
   assert p.inner_text('#cancelTool')=='返回结果'
   if how=='button':p.click('#cancelTool')
   if how=='system':p.evaluate('window.back()')
   if how=='escape':p.keyboard.press('Escape')
   p.wait_for_selector('#githubHits li')
   assert p.evaluate("stationTool.open&&toolDocument.value===''&&searchCalls===8")
   assert abs(p.evaluate("toolBody.scrollTop")-top)<2
   assert play.evaluate("button=>button===document.activeElement")
  p.locator('#githubHits button').first.click()
  p.wait_for_selector('#submitStation:enabled')
  assert json.loads(p.input_value('#toolDocument'))['prefix']==rows[2]['url']
  p.click('#submitStation')
  p.wait_for_selector('#stationTool',state='hidden')
  p.click('#cancel')
  p.reload()
  assert p.evaluate("config.custom.length===2&&config.disabled.length===2")
  p.click('#settings')
  p.locator('.station-off .toggle-station').first.click()
  p.click('#save')
  p.reload()
  assert p.evaluate("config.disabled.length===1&&stationConfig().length===presets.length+1")
  assert not errors,errors
  print(width,'passed')
  p.close()
 b.close()
