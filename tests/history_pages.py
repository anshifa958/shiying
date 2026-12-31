"""Offline history with enough records to exercise multiple pages and filters."""
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as w:
 b=w.chromium.launch(channel='msedge')
 for width,height in [(1366,768),(375,760),(320,580),(736,340)]:
  p=b.new_page(viewport={'width':width,'height':height},has_touch=width<900,is_mobile=width<900)
  p.set_default_timeout(3000)
  errors=[]
  p.on('pageerror',lambda e: errors.append(str(e)))
  def route(r):
   file=Path('ui')/r.request.url.split('/')[-1]
   if file.is_file():r.fulfill(path=file)
   else:r.abort()
  p.route('**/*',route)
  p.add_init_script("window.Native={send(){}}")
  from station_fixture import station_script
  p.add_init_script(station_script)
  p.goto("https://local.test/index.html")
  def seed(n):
   p.evaluate("""n=>{
    const names=['漫长的季节','白夜追凶','人生一串','飞驰人生','繁花','茶馆','银河补习班','山海情','故宫里的大怪兽','寻梦环游记','夏洛特烦恼','宇宙探索编辑部']
    const rows=Array.from({length:n},(_,i)=>({
     name:names[i%12],episode:i%3?null:Math.floor(i/12)+1,id:'unique'+i,
     url:(i%2?'https://www.iqiyi.com/v_':'https://v.qq.com/x/page/')+i+'.html',
     position:i?i*1021%7212:6,duration:7212,time:Date.now()-i*15600000,complete:i%4===2
    }))
    localStorage.setItem('watchHistory.v1',JSON.stringify(rows))
   }""",n)
   p.click('#showHistory')
  def check():
   assert p.locator('#historyDialog').bounding_box()==bounds
   assert p.is_visible('#historySearch') and p.is_visible('#historyTabs')
   assert p.evaluate("""()=>{
    const body=$('historyScroll')
    return [body,historyDialog,...document.querySelectorAll('.history-play')].every(e=>e.scrollWidth<=e.clientWidth+1)
     && body.getBoundingClientRect().bottom<=innerHeight
   }"""),width
  seed(0)
  bounds=p.locator('#historyDialog').bounding_box()
  assert bounds['width']>=min(1100,width*.94) and bounds['height']>=min(822,height*.91)
  check()
  p.click('#historyClose')
  for n in [1,2,12,13]:
   seed(n)
   check()
   if n==1:
    p.click('.remove-watch')
    p.click('#historyAccept')
    assert p.is_visible('#historyEmpty')
    check()
   p.click('#historyClose')
  seed(241)
  check()
  assert p.locator('.history-row').count()==12
  assert p.locator('#historyPage option').count()==21
  p.click('#historyNext')
  assert p.input_value('#historyPage')=='2'
  p.click('#historyManage')
  p.locator('.history-row input').first.check()
  p.click('#historyPrev')
  p.locator('.history-row input').first.check()
  assert p.inner_text('#historyCount')=='已选 2 / 241'
  p.click('#historyNext')
  assert p.locator('.history-row input').first.is_checked()
  p.click('#historyDelete')
  p.click('#historyAccept')
  assert p.evaluate("JSON.parse(localStorage.getItem('watchHistory.v1')).length===239")
  p.fill('#historySearch','白夜追凶')
  p.select_option('#historyPlatform',label='爱奇艺')
  p.click('[data-state=unfinished]')
  check()
  p.click('#historyAll')
  assert p.inner_text('#historyCount')=='已选 20 / 20'
  p.click('#historyNext')
  assert p.locator('.history-row input:checked').count()==8
  p.click('#historyDelete')
  p.click('#historyAccept')
  assert p.locator('#historyEmpty').is_visible()
  assert p.evaluate("JSON.parse(localStorage.getItem('watchHistory.v1')).length===219")
  p.click('#historyReset')
  p.select_option('#historyPage','19')
  assert p.locator('.history-row').count()==3
  p.click('[data-state=complete]')
  assert p.input_value('#historyPage')=='1'
  assert p.locator('.history-time').first.inner_text()=='已看完'
  p.fill('#historySearch','不存在')
  assert p.locator('#historyEmpty').is_visible()
  check()
  assert not errors,errors
  print(width,'history pages OK')
  p.close()
 b.close()
