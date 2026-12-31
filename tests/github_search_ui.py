"""Offline search, deduplication, verification handoff and settings persistence."""
import json, hashlib, os
from pathlib import Path
from playwright.sync_api import sync_playwright
from station_fixture import station_script
custom={'name':'保留站','type':'probe','prefix':'https://keep.demo.cn/?url='}
rows=[{'type':0,'url':url} for url in [
 'https://keep.demo.cn/?url={url}', 'https://jx.937937.online/?url=',
 'https://www.8090g.cn/?url=', 'https://www.8090g.cn/?url={url}']]
text=json.dumps({'parses':rows})
raw=text.encode()
entry={'type':'blob','path':'jsm.json','size':len(raw),
       'sha':hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()}
with sync_playwright() as w:
 b=w.chromium.launch(channel='msedge')
 for width,height in [(375,760),(320,570),(1366,768)]:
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
   const data=url.includes('/search/repositories?')?'{"items":[{"full_name":"demo/config","default_branch":"main"}]}':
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
  assert p.is_checked('#githubHttp') and p.locator('#githubResults li').count()==11
  p.evaluate("data=>Object.assign(window,data)",dict(tree=json.dumps(dict(tree=[entry])),fixture=text))
  assert not p.locator('#githubExamples').count() and p.is_disabled('#githubGo')
  p.fill('#githubQuery','TVBox 配置')
  p.click('#githubGo')
  p.wait_for_selector('#githubHits li')
  assert p.locator('#githubHits li').count()==1
  assert '3 条重复' in p.inner_text('#githubStatus')
  p.click('#githubAuto')
  p.wait_for_function("document.querySelector('#githubAuto').textContent==='自动搜索'")
  assert p.locator('#githubHits li').count()==1
  assert '2 个仓库' in p.inner_text('#githubStatus')
  assert p.evaluate("toolBody.scrollWidth<=toolBody.clientWidth")
  if os.getenv('UI_SHOTS'):p.screenshot(path=f'.work/search-{width}.png')
  p.evaluate("analyzeStation=async item=>[{item,label:'fixture'}];verifyStation=async()=> '640 × 360'")
  p.click('#githubHits button')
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
