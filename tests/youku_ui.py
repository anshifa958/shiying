"""Exercise the app's Youku bridge and scrolling against a local catalogue fixture."""
from pathlib import Path
from time import monotonic
from playwright.sync_api import sync_playwright

reader = 'previous=>' + Path('ui/youku-reader.js').read_text(encoding='utf8')
catalogue = """<style>
body {margin:0} .s_container_demo {height:calc(100vh - 80px);overflow:auto}
.video-lib-col {height:60px}
</style>
<div class="s_container_demo"><a filtertype="area">地区</a></div>
<script>
const box=document.querySelector('.s_container_demo')
let count=0,attempts=0
function append(n){
 for(let i=0;i<n;i++){
  const id=++count
  box.insertAdjacentHTML('beforeend','<div class="video-lib-col"><a href="/video?s=test'+id+'">'+
   '<img src="https://images.invalid/'+id+'.png"><span class="pack_title_test">电视剧 '+id+'</span></a></div>')
 }
}
append(30)
box.onscroll=()=>{
 if(box.scrollTop+box.clientHeight<box.scrollHeight-1)return
 if(!attempts++ && window.skipFirst)return
 if(count===30){
  box.querySelectorAll('.video-lib-col').forEach(el=>box.append(el.cloneNode(true)))
  count=60
 }else if(count===60)append(30)
 else if(count===90){append(4);box.insertAdjacentText('beforeend','没有更多')}
}
</script>"""


def check(browser, width, height, skip_first=False):
    listing = browser.new_page(viewport={'width':width,'height':height})
    app = browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
    def offline(route):
        path = Path('ui')/route.request.url.split('/')[-1]
        if path.is_file():
            route.fulfill(path=path)
        else:
            route.abort()
    def fixture(route):
        if route.request.resource_type=='document':
            route.fulfill(body=catalogue,content_type='text/html')
        else:
            route.abort()
    app.route('**/*',offline)
    listing.route('**/*',fixture)
    app.add_init_script("""window.outbox=[];window.Native={send(s){
      const m=JSON.parse(s)
      if(m.cmd==='ykLoad'||m.cmd==='ykRead')outbox.push(m)
    }}""")
    from station_fixture import station_script
    app.add_init_script(station_script)
    app.goto('https://local.test/index.html')
    app.locator('#platforms button').nth(2).click()
    for target in (30,60,64):
        if target>30:
            app.evaluate("()=>{void load(true)}")
        start=monotonic()
        while app.evaluate("loadingPage"):
            assert monotonic()-start<16, (width, height, target)
            for m in app.evaluate("outbox.splice(0)"):
                if m['cmd']=='ykLoad':
                    listing.goto(m['url'])
                    listing.evaluate('skip=>window.skipFirst=skip',skip_first)
                    if height>2000:
                        assert listing.evaluate('box.scrollHeight===box.clientHeight')
                else:
                    payload=listing.evaluate(reader,int(m['body']))
                    app.evaluate('([id,data])=>reply(id,JSON.stringify(data),"")',[m['id'],payload])
            app.wait_for_timeout(40)
        assert app.evaluate('rows.length')==target, (width,target,app.evaluate("more.title"))
        assert app.locator('#grid .tile').count()==target
        assert app.evaluate('!manualRetry && facets.length===1')
    assert app.locator('#more').is_hidden()
    assert listing.evaluate('attempts')==(4 if skip_first else 3)
    print(width,height,'retry' if skip_first else 'normal','30 -> 60 -> 64, end OK')
    app.close()
    listing.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='msedge')
        check(browser,1280,2770,True)
        check(browser,1280,720)
        browser.close()
