"""Offline search, deduplication, background verification and settings persistence."""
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
   const repo={full_name:"demo/config",default_branch:"main",pushed_at:new Date(Date.now()-86400000).toISOString()}
   const data=url.includes('/search/repositories?')?JSON.stringify({total_count:11,
     items:new URL(url).searchParams.get('page')==='1'?Array(10).fill(repo):[repo]}):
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
  back=p.locator('#cancelTool').bounding_box()
  assert p.inner_text('#cancelTool')=='返回'
  assert back['y']<25 and width-32<back['x']+back['width']<=width
  assert p.is_hidden('#toolActions')
  assert p.inner_text('.tool-modes button:first-child')=='GitHub 搜索'
  assert not p.locator('#importMode').count()
  assert not p.locator('#githubHttp,#githubLines,#githubQuery,#githubGo,#githubExamples').count()
  assert p.evaluate("stationTool.offsetWidth===innerWidth&&stationTool.offsetHeight===innerHeight&&!window.searchCalls")
  p.evaluate("data=>Object.assign(window,data)",dict(tree=json.dumps(dict(tree=[entry])),fixture=text))
  assert not p.locator('#githubTrials,#githubTrialLimit').count()
  # Hold workers so both queued and running rows can be inspected.
  p.evaluate("""()=>{
   window.gate=new Promise(resolve=>window.release=resolve)
   window.samples=[]
   analyzeStation=async (item,film)=>{
    await gate
    const host=new URL(item.prefix).hostname
    if(host==='fixture1.demo.cn')return [{item:{...item,prefix:presets[0]},preset:true}]
    if(host==='fixture0.demo.cn')samples.push(film.url)
    else if(host!=='www.8090g.cn')throw Object.assign(Error('拒绝访问'),{stopTrial:true})
    return [{item:{...item,type:'probe'},label:'测试'}]
   }
   verifyStation=async item=>{
    if(item.prefix.includes('fixture0.'))throw Object.assign(Error('超时'),{probeTimeout:true})
    return '640 × 360'
   }
  }""")
  p.click('#githubAuto')
  p.wait_for_function("document.querySelector('#githubAuto').textContent==='自动搜索'")
  assert p.locator('#githubHits li').count()==31
  assert p.inner_text('#githubTrialState')=='试播进行中'
  assert p.evaluate('githubTrialProgress.max===31&&githubTrialProgress.value===0')
  assert '1 个仓库' in p.inner_text('#githubStatus')
  assert 'demo/config' in p.locator('#githubHits .source').first.inner_text()
  assert p.is_visible('#githubMore')
  p.click('#githubMore')
  p.wait_for_function("document.querySelector('#githubAuto').textContent==='自动搜索'")
  assert p.is_hidden('#githubMore') and p.locator('#githubHits li').count()==31
  assert '新增 0 个' in p.inner_text('#githubStatus')
  assert p.evaluate("toolBody.scrollWidth<=toolBody.clientWidth")
  if os.getenv('UI_SHOTS'):p.screenshot(path=f'.work/search-{width}.png')
  assert not p.locator('#githubHits :is(button,a,[tabindex]),#submitStation').count()
  assert p.locator('#githubHits .trial-badge').count()==31
  p.locator('#githubHits .trial-badge').nth(23).click()
  assert p.is_visible('#githubSearch') and p.evaluate('toolBody.scrollTop>0')
  assert p.locator('#cancelTool').bounding_box()==back
  p.evaluate('release()')
  p.wait_for_selector('#githubTrialStatus[data-state=complete]')
  assert p.evaluate('samples.length===4&&new Set(samples).size===4')
  assert p.locator('#githubHits li').count()==30 and 'fixture1.demo.cn' not in p.inner_text('#githubHits')
  assert p.locator('#githubHits .trial-badge[data-state=ok]').count()==1
  assert p.locator('#githubHits .trial-badge[data-state=error]').count()==29
  assert p.evaluate('githubTrialProgress.max===30&&githubTrialProgress.value===30')
  assert '本轮已添加 1' in p.inner_text('#githubTrialCounts')
  assert '四个平台' in p.inner_text('#githubHits') and '拒绝访问' in p.inner_text('#githubHits')
  p.locator('#githubHits .trial-badge[data-state=error]').first.click()
  assert p.is_visible('#githubSearch') and p.evaluate('samples.length===4')
  p.click('#githubAuto')
  p.wait_for_function("document.querySelector('#githubAuto').textContent==='自动搜索'")
  assert p.locator('#githubHits li').count()==29 and '已添加' not in p.inner_text('#githubHits')
  assert '8090g.cn' not in p.inner_text('#githubHits')
  if width==375:
   p.click('#generateMode')
   p.fill('#prefix','https://timeout.demo.cn/?url=')
   p.evaluate("""()=>{
    samples.length=0
    analyzeStation=async (item,film)=>{samples.push(film.url);return [{item,label:'测试'}]}
    verifyStation=async()=>{throw Object.assign(Error('超时'),{probeTimeout:true})}
   }""")
   p.click('#retryTrial')
   assert p.inner_text('#retryTrial')=='继续验证' and p.evaluate('samples.length===4')
   p.click('#retryTrial')
   assert p.evaluate('samples.length===12&&new Set(samples).size===12')
   assert p.locator('#trialReasons li').count()==12
   p.evaluate("""()=>{
    analyzeStation=(item,film,signal)=>new Promise((resolve,reject)=>{
     signal.addEventListener('abort',()=>{window.manualCancelled=true;reject(Error('cancelled'))},{once:true})
    })
   }""")
   p.click('#retryTrial')
   p.click('#githubMode')
  p.click('#cancelTool')
  assert not p.is_visible('#stationTool')
  if width==375:assert p.evaluate('window.manualCancelled')
  p.click('#cancel')
  p.reload()
  assert p.evaluate("config.custom.length===2&&config.disabled.length===2")
  p.click('#settings')
  p.locator('.station-off .toggle-station').first.click()
  p.click('#save')
  p.reload()
  assert p.evaluate("config.disabled.length===1&&stationConfig().length===presets.length+1")
  if width==375:
   p.evaluate("""()=>{
    window.activeTrials=0
    searchGithubStations=async (existing,http,signal,notify)=>{
     const info={repos:1,files:1,duplicates:0,failed:0}
     for(let i=0;i<13;i++){
      const prefix='https://test'+i+'.demo.cn/?film='
      notify(info,{name:'演示'+i,prefix,key:prefix,updated:1,source:'demo/config'})
     }
     return info
    }
    analyzeStation=(item,film,signal)=>new Promise((resolve,reject)=>{
     activeTrials++
     signal.addEventListener('abort',()=>{activeTrials--;reject(Error('cancelled'))},{once:true})
    })
   }""")
   p.click('#settings')
   for limit in [10,5,3]:
    p.select_option('#probeLimit',str(limit))
    p.click('#openStationTool')
    p.click('#githubAuto')
    assert p.evaluate('activeTrials')==limit
    assert p.locator('#githubHits .trial-badge[data-state=busy]').count()==limit
    assert p.inner_text('#githubTrialState')=='试播进行中'
    assert p.evaluate('githubTrialProgress.max===13&&githubTrialProgress.value===0')
    assert p.locator('#githubHits .trial-badge',has_text='排队中').count()==13-limit
    if limit==10:p.click('#cancelTool')
    if limit==5:p.evaluate('window.back()')
    if limit==3:p.keyboard.press('Escape')
    p.wait_for_selector('#githubHits li',state='detached')
    assert p.evaluate('activeTrials')==0
   p.click('#cancel')
  assert not errors,errors
  print(width,'passed')
  p.close()
 b.close()
