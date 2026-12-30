const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {tmpdir} = require('node:os')
const {pathToFileURL} = require('node:url')
const {spawnSync} = require('node:child_process')

const chrome = [process.env.CHROME_BIN,'/usr/bin/google-chrome','/usr/bin/chromium-browser']
 .find(file=>file && fs.existsSync(file))
const read = file=>fs.readFileSync(path.join(__dirname,'../ui',file),'utf8')

// Use the real markup, styles and card renderers, with local fixture data and no network.
function checkSizes(markup,renderers){
 const frame=document.createElement('iframe')
 document.body.append(frame)
 const doc=frame.contentDocument
 doc.open()
 doc.write(markup)
 doc.close()
 const $=id=>doc.getElementById(id)
 const script=doc.createElement('script')
 script.textContent=renderers
 doc.body.append(script)
 const rect=node=>node.getBoundingClientRect()
 const fits=node=>node.scrollWidth<=node.clientWidth+1
 for(const [w,h] of [[240,540],[280,640],[320,570],[360,780],[375,760],[740,280],[736,340],[820,900],[1366,768]]){
  frame.width=w
  frame.height=h
  function check(ok,detail){
   if(!ok)throw Error(w+'x'+h+' '+detail)
  }
  for(const back of [false,true]){
   $('back').hidden=!back
   check(fits($('bar'))&&rect($('address')).width>=90,'search')
   if(w<=790)check(rect($('settings')).width>=44&&rect($('showHistory')).width>=44,'targets')
  }
  check(rect(doc.querySelector('.year')).right<=rect(doc.querySelector('.badge')).left+1,'cover')
  $('showHistory').click()
  check($('historyDialog').open && fits($('historyDialog')),'history dialog')
  for(const selector of ['.remove-watch','input']){
   const row=doc.querySelector('.history-row')
   const action=rect(row.querySelector(selector))
   check(rect(row.querySelector('.history-item')).right<=action.left+1,'history action')
   check(fits(row.querySelector('.history-play'))&&action.right<=rect(row).right+1,'progress')
   $('historyManage').click()
  }
  $('historyDialog').close()
  $('panel').showModal()
  check(fits($('panel'))&&fits($('settingsBody')),'settings')
  $('panel').close()
 }
}

test('responsive header, covers, history and settings at nine window sizes',
 {skip:!chrome && 'set CHROME_BIN to run the browser test'},()=>{
 const tmp=fs.mkdtempSync(path.join(tmpdir(),'shiying-layout-'))
 try{
  const markup=read('index.html').replace(/<meta http-equiv=[^>]+>|<link [^>]+>|<script [^>]+><\/script>/g,'')
   .replace('</head>','<style>'+read('style.css')+'</style></head>')
  const app=read('app.js')
  const renderers=[
   '(function(){',
   'const $=id=>document.getElementById(id),sites=[["测试平台"],["平台二"]],term="",site=0,mode="start",playerToken=1',
   'const layout=()=>{},official=url=>url,videoSite=url=>Number(url)%2',
   'const localStorage={getItem:()=>JSON.stringify(Array.from({length:13},(_,i)=>({id:i+1,url:String(i),name:"很长的标题".repeat(15),position:45678,duration:98765,time:Date.now()})))}',
   app.slice(app.indexOf('function el('),app.indexOf('function buttons(')),
   app.slice(app.indexOf('function renderCards('),app.indexOf('function measureHeader(')),
   read('watch.js'),
   '$("start").className="library";$("stationEditor").hidden=false',
   'renderCards([{year:"2026",badge:"高清更新".repeat(10),title:"示例",img:"data:,"}])',
   'bindWatchHistory()',
   '})()'
  ].join('\n')
  const fixture=path.join(tmp,'test.html')
  fs.writeFileSync(fixture,'<!doctype html><body><script>try{('+checkSizes+')('+
   JSON.stringify(markup)+','+JSON.stringify(renderers)+');document.body.textContent="OK"}'+
   'catch(e){document.body.textContent=e.stack}</script>')
  const run=spawnSync(chrome,['--headless','--hide-scrollbars','--disable-gpu','--no-first-run','--disable-background-networking',
   '--user-data-dir='+tmp,'--dump-dom',pathToFileURL(fixture).href],{encoding:'utf8',timeout:30000})
  assert.equal(run.status,0,run.error?.message||run.stderr.slice(-900))
  assert.match(run.stdout,/<body>OK<\/body>/,run.stdout.slice(-1000))
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})
