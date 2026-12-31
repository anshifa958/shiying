import json
from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as w:
 b=w.chromium.launch(channel="msedge")
 for width,height in [(1366,760),(375,760),(320,570),(736,340)]:
  p=b.new_page(has_touch=width!=1366,viewport={'width':width,'height':height})
  p.set_default_timeout(2600)
  errors=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   file=Path('ui')/r.request.url.split('/')[-1]
   if file.is_file():r.fulfill(path=file)
   else:r.abort()
  p.route('**/*',route)
  p.add_init_script("window.calls=[];window.Native={send(s){calls.push(JSON.parse(s))}}")
  from station_fixture import station_script,simulate_trial
  p.add_init_script(station_script)
  p.goto("https://local.test/index.html")
  def check_header():
   assert p.evaluate("""()=>{
    const rect=id=>$(id).getBoundingClientRect()
    const history=rect('showHistory'),settings=rect('settings')
    return $('bar').scrollWidth<=$('bar').clientWidth && rect('address').width>=90 &&
      (innerWidth>790 || (history.width>=44 && settings.width>=44 &&
       settings.left-history.right>=6 && settings.right<=innerWidth))
   }"""),width
  check_header()
  p.locator('#settings').click()
  assert p.locator('#auto,#parse').count()==0
  assert p.locator('#probeLimit option').all_text_contents()==['3','5','10']
  assert p.input_value('#probeLimit')=='10'
  p.select_option('#probeLimit','3')
  assert not p.locator('#parallel,#presets,.default-badge').count()
  p.click('#cancel')
  assert p.evaluate("[20,30,40,50].every(n=>loadStations({probeLimitVersion:2,probeLimit:n}).probeLimit===10)")
  p.evaluate("""localStorage.config=JSON.stringify({prefix:'https://old.example/api?url=',auto:false,probeLimit:3,parallel:false,type:'json'})""")
  p.reload()
  assert p.evaluate("config.probeLimit===10")
  p.evaluate("open('https://www.iqiyi.com/v_sample.html')")
  check_header()
  assert p.evaluate("mode==='player'&&source.endsWith('v_sample.html')&&stationConfig().length===presets.length+1")
  p.evaluate("home();browse('https://www.iqiyi.com/');visited('https://www.iqiyi.com/v_test.html')")
  assert p.evaluate("mode==='player'&&source.endsWith('v_test.html')")
  p.evaluate("home()")
  p.click('#settings')
  assert p.locator('.custom-row').count()==1
  assert p.evaluate('stationConfig().length===presets.length+1')
  assert p.locator('.builtin-row[data-prefix="https://yparse.ik9.cc/index.php?url="]').count()==1
  p.select_option('#probeLimit','5')
  assert p.locator('#addStation,.builtin-row[data-prefix="add"],#asDefault').count()==0
  def tool(url):
   p.click('#openStationTool')
   p.fill('#prefix',url)
  def add():
   if p.is_visible('#generatorFields'):
    assert not p.is_visible('#toolDocument') and not p.input_value('#toolDocument')
   simulate_trial(p)
   validated=json.loads(p.input_value('#toolDocument'))
   p.click('#submitStation')
   p.wait_for_selector('#stationTool',state='hidden')
   assert p.is_visible('#stationStatus')
   return validated
  tool('https://old.example/api?url=')
  assert p.is_visible('#toolError') and p.is_disabled('#submitStation')
  p.fill('#prefix','http://two.example')
  assert p.is_disabled('#submitStation') and not p.input_value('#toolDocument')
  p.fill('#prefix','https://two.example/api?url={url}')
  p.click('#advancedStation summary')
  p.fill('#stationName','Second')
  assert p.evaluate("toolBody.scrollWidth<=toolBody.clientWidth && stationTool.scrollWidth<=stationTool.clientWidth")
  assert add()==dict(name='Second',prefix='https://two.example/api?url={url}',type='json')
  assert p.evaluate("config.custom.length===2 && config.probeLimit===10")
  assert p.evaluate("""()=>{
    const body=settingsBody.getBoundingClientRect()
    const footer=$('save').parentNode.getBoundingClientRect()
    return body.bottom<=footer.top+1 && footer.bottom<=innerHeight &&
     settingsBody.scrollWidth<=settingsBody.clientWidth && panel.scrollWidth<=panel.clientWidth
  }""")
  tool('https://three.example')
  assert add()==dict(name='three.example',prefix='https://three.example/?url=',type='json')
  p.click('#save')
  p.reload()
  p.click('#settings')
  assert p.locator('.custom-row').count()==3
  assert p.input_value('#probeLimit')=='5'
  p.click('#reset')
  assert p.input_value('#probeLimit')=='10'
  p.click('#cancel')
  p.click('#settings')
  assert p.input_value('#probeLimit')=='5'
  assert p.evaluate("stationConfig().length===presets.length+3 && stationConfig().filter(x=>x.name==='Second').length===1")
  tool('https://discard.example/?url=')
  p.evaluate("window.back()")
  assert not p.is_visible('#stationTool') and p.is_visible('#panel')
  p.click('#closeSettings')
  p.click('#settings')
  assert p.locator('.custom-row').count()==3
  p.locator('.custom-row').nth(1).get_by_text('编辑').click()
  assert p.locator('#stationEditor :is(input,select,textarea)').count()==1
  entry=json.loads(p.input_value('#stationDocument'))
  assert entry['name']=='Second'
  p.fill('#stationDocument','{}')
  p.click('#save')
  assert p.is_visible('#stationError')
  entry['prefix']='https://two.example/new?url='
  p.fill('#stationDocument',json.dumps(entry))
  p.locator('.custom-row').first.get_by_text('禁用').click()
  p.click('#save')
  p.reload()
  assert p.evaluate("!('auto' in JSON.parse(localStorage.config))")
  p.evaluate("open('https://www.iqiyi.com/v_xkt6z3z798.html')")
  p.wait_for_timeout(80)
  assert p.evaluate("stationConfig().length===presets.length+2 && !stationConfig().some(s=>s.prefix.includes('old.example')) && calls.some(x=>x.url.startsWith('https://two.example/new?url='))")
  p.click('#settings')
  p.evaluate("window.prevSession=session")
  p.select_option('#probeLimit','3')
  p.click('#save')
  assert p.evaluate("session===prevSession&&config.probeLimit===3&&!config.parallel")
  p.click('#settings')
  p.locator('.custom-row').nth(1).get_by_text('删除').click()
  p.click('#cancel')
  p.click('#settings')
  assert p.locator('.custom-row').count()==3
  p.locator('.custom-row').first.get_by_text('启用').click()
  p.locator('.custom-row').nth(1).get_by_text('删除').click()
  p.click('#save')
  p.reload()
  assert p.evaluate("config.custom.length===2&&!('prefix' in config)")
  p.evaluate("localStorage.config=JSON.stringify({...config,prefix:'https://jx.wmxz.online/?url=',parallel:true})")
  p.reload()
  assert p.evaluate("config.custom.length===2&&!('prefix' in config)&&!stationConfig().some(x=>x.prefix.includes('wmxz'))")
  p.click('#settings')
  p.locator('.builtin-row .remove-station').first.click()
  assert p.evaluate("document.querySelector('.builtin-row').classList.contains('removed')")
  p.click('#cancel')
  p.click('#settings')
  assert p.evaluate("!document.querySelector('.builtin-row').classList.contains('removed')")
  p.locator('.builtin-row .remove-station').first.click()
  p.click('#save')
  p.reload()
  assert p.evaluate("stationConfig().length===presets.length+1&&!stationConfig().some(x=>x.prefix===initial)")
  p.click('#settings')
  p.locator('.builtin-row .remove-station').first.click()
  assert p.evaluate("!document.querySelector('.builtin-row').classList.contains('removed')")
  p.evaluate("()=>{for(let i=0;i<presets.length;i++)document.querySelectorAll('.builtin-row .remove-station')[i].click()}")
  p.click('#save')
  p.reload()
  assert p.evaluate("stationConfig().length===2")
  p.click('#settings')
  p.click('#reset')
  p.click('#save')
  assert p.evaluate("stationConfig().length===presets.length+2&&!('prefix' in config)")
  p.click('#settings')
  tool('https://rule.example/resolve?url={url}')
  p.click('#advancedStation summary')
  p.select_option('#type','json')
  assert p.input_value('#stationAfter')=='json'
  p.select_option('#stationAfter','custom')
  assert 'stream_url' in p.input_value('#stationRule')
  p.fill('#stationRule','{"stream":"data.url","transforms":["unknown"]}')
  assert p.is_disabled('#submitStation') and p.is_visible('#toolError')
  p.fill('#stationRule','{"stream":"data.url","transforms":["trim"]}')
  p.click('#rulePreview summary')
  p.fill('#ruleSample','{"data":{"url":" /offline-test.mp4 "}}')
  count=p.evaluate("calls.filter(c=>c.cmd==='request').length")
  p.click('#tryRule')
  assert p.inner_text('#ruleResult')=='https://rule.example/offline-test.mp4'
  assert p.evaluate("calls.filter(c=>c.cmd==='request').length")==count
  assert p.evaluate("toolBody.scrollWidth<=toolBody.clientWidth")
  add()
  p.click('#cancel')
  p.reload()
  assert p.evaluate("stationConfig().some(s=>s.kind==='rule'&&s.rule.after.stream==='data.url')")
  assert p.evaluate("!localStorage.config.includes('offline-test')")
  p.click('#settings')
  p.locator('.custom-row').last.get_by_text('编辑').click()
  entry=json.loads(p.input_value('#stationDocument'))
  assert entry.pop('rule')['after']['stream']=='data.url'
  entry['type']='json'
  p.fill('#stationDocument',json.dumps(entry))
  p.click('#save')
  assert p.evaluate("!('rule' in config.custom.at(-1))")
  p.click('#settings')
  tool('https://post.example/resolve')
  p.click('#advancedStation summary')
  assert p.input_value('#ruleSample')==''
  p.select_option('#type','post')
  p.fill('#stationBody','{"input":"{url}","episode":"{episode}"}')
  p.select_option('#stationAfter','text')
  assert add()['rule']['after']=='text'
  p.click('#closeSettings')
  p.reload()
  assert p.evaluate("config.custom.at(-1).rule.after==='text'&&config.custom.at(-1).rule.method==='POST'")
  p.click('#settings')
  p.locator('.custom-row').last.get_by_text('编辑').click()
  p.fill('#stationDocument','{}')
  p.click('#cancel')
  assert p.evaluate("config.custom.at(-1).rule.after==='text'&&config.custom.at(-2).type==='json'")
  p.click('#settings')
  p.click('#openStationTool')
  p.click('#importMode')
  for bad in ['[{}]','{','{"name":"bad","prefix":"https://x.example/","type":"script"}']:
   p.fill('#toolDocument',bad)
   assert p.is_disabled('#submitStation') and p.is_visible('#toolError')
  p.fill('#toolDocument',json.dumps(dict(name='Imported',prefix='https://import.example/?url=',kind='json',id='bad')))
  add()
  assert p.evaluate("config.custom.at(-1).name==='Imported' && !config.custom.at(-1).id")
  tool('https://page.example/play')
  p.click('#advancedStation summary')
  p.select_option('#type','probe')
  add()
  p.reload()
  assert p.evaluate("stationConfig().at(-1).kind==='probe'&&config.custom.at(-1).prefix==='https://page.example/play?url='")
  assert not errors,errors
  print(width,'ok')
  p.close()
 b.close()
