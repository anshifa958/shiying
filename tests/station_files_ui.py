"""Offline upgrade, migration and file ownership test with the native file bridge mocked."""
import json
from playwright.sync_api import sync_playwright
from station_fixture import builtins,simulate_trial
from pathlib import Path

with sync_playwright() as pw:
 b=pw.chromium.launch(channel='msedge')
 p=b.new_page()
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 def local(route):
  file=Path('ui')/route.request.url.split('/')[-1]
  if file.is_file():route.fulfill(path=file)
  else:route.abort()
 p.route('**/*',local)
 p.add_init_script("window.shipped="+json.dumps(builtins)+r""";
 const old='https://a.example/?url='
 if(!localStorage.config)localStorage.config=JSON.stringify({
   parallel:true,prefix:old,removed:[shipped[0]&&JSON.parse(shipped[0].text).prefix],
   custom:[{name:'A',type:'json',prefix:old},{name:'B',prefix:'https://b.example/?url=',type:'json'}]
 })
 window.files=JSON.parse(localStorage.testFiles||'{}')
 window.stationFiles={builtins:shipped.concat(JSON.parse(localStorage.newPresets||'[]')),
   custom:Object.entries(files).map(([id,text])=>({id,text}))}
 window.ops=[]
 window.Native={send(message){
  const {cmd,id,body}=JSON.parse(message)
  if(cmd!=='saveStations')return
  const changes=JSON.parse(body)
  ops.push(changes)
  if(localStorage.failSave==='1')return queueMicrotask(()=>reply(id,'','rejected'))
  for(const entry of changes.put)files[entry.id]=entry.text
  for(const key of changes.remove)delete files[key]
  localStorage.testFiles=JSON.stringify(files)
  queueMicrotask(()=>reply(id,'ok',''))
 }}
 """)
 p.goto('https://local.test/index.html')
 p.wait_for_function("!$('settings').disabled")
 assert p.evaluate("Object.keys(files).length===2&&!JSON.parse(localStorage.config).custom")
 ids=p.evaluate('config.custom.map(s=>s.id)')
 assert len(set(ids))==2
 p.evaluate("""localStorage.newPresets=JSON.stringify([
 {id:'added',text:JSON.stringify({name:'新增',prefix:'https://new.example/api',kind:'rule',rule:{version:1,method:'POST',body:{link:'{url}'},after:'text'}})},
 {id:'clash',text:JSON.stringify({name:'同址预置',prefix:config.custom[0].prefix,kind:'json'})},
 {id:'broken',text:'{'}])""")
 p.reload()
 assert p.evaluate("stationConfig().some(s=>s.name==='新增'&&s.rule.after==='text')")
 assert p.evaluate("stationConfig().filter(s=>s.prefix===config.custom[0].prefix).length===1&&config.custom.length===2")
 assert p.evaluate("!stationConfig().some(s=>s.prefix===initial)&&stationWarnings.includes('broken.json')")
 p.click('#settings')
 p.locator('.custom-row').first.get_by_text('编辑').click()
 entry=json.loads(p.input_value('#stationDocument'))
 entry.update(name='A-new',id='untrusted')
 p.fill('#stationDocument',json.dumps(entry))
 p.click('#save')
 assert p.evaluate("ops[0].put.map(s=>s.id)")==[ids[0]]
 assert p.evaluate("ops[0].remove.length===0")
 p.reload()
 assert p.evaluate("config.custom[0].name==='A-new'")
 p.click('#settings')
 p.locator('.custom-row').last.get_by_text('删除').click()
 p.click('#save')
 assert p.evaluate("ops[0].remove")==[ids[1]]
 assert p.evaluate("ops[0].put.length===0")
 p.reload()
 assert p.evaluate("config.custom.length===1&&Object.keys(files).length===1")
 p.click('#settings')
 p.select_option('#probeLimit','3')
 p.locator('.custom-row').first.get_by_text('删除').click()
 p.click('#openStationTool')
 p.click('#generateMode')
 p.fill('#prefix','https://a.example/?url=')
 assert p.is_disabled('#submitStation')
 p.fill('#prefix','https://newfile.example/path')
 simulate_trial(p)
 p.evaluate("localStorage.failSave='1'")
 p.click('#submitStation')
 p.wait_for_selector('#toolError')
 assert p.evaluate("config.custom.length===1&&Object.keys(files).length===1")
 p.evaluate("localStorage.failSave='0'")
 p.click('#submitStation')
 p.wait_for_selector('#stationTool',state='hidden')
 assert p.evaluate("ops.at(-1).put.length===1 && !ops.at(-1).remove.length && config.probeLimit===10")
 assert p.input_value('#probeLimit')=='3' and p.locator('.custom-row').count()==1
 p.click('#cancel')
 p.reload()
 assert p.evaluate("config.custom.length===2&&Object.keys(files).length===2&&config.probeLimit===10")
 assert p.evaluate("config.custom.at(-1).name==='newfile.example'")
 p.evaluate("localStorage.clear();localStorage.failSave='1'")
 p.reload()
 p.wait_for_function("!$('settings').disabled")
 assert p.evaluate("JSON.parse(localStorage.config).custom.length===2&&!localStorage.testFiles")
 assert not errors,errors
 print('Legacy migration, per-file update/delete, added preset, same endpoint, malformed file and failed migration passed')
 b.close()
