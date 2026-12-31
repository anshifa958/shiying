using System;
using System.IO;
using System.Drawing;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading.Tasks;
using System.Collections.Generic;
using CancellationTokenSource=System.Threading.CancellationTokenSource;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

class App : Form {
 const string StartPage="https://app.shiying.invalid/index.html";
 readonly WebView2 ui=new WebView2(), web=new WebView2();
 readonly Button exitVideo=new Button{Visible=false,TabStop=false,AccessibleName="退出全屏",
  FlatStyle=FlatStyle.Flat,BackColor=Color.FromArgb(35,39,46),Cursor=Cursors.Hand};
 readonly JavaScriptSerializer json=new JavaScriptSerializer {MaxJsonLength=16000000};
 readonly StationStore stations=new StationStore(Application.StartupPath);
 readonly HttpClient http=new HttpClient(new HttpClientHandler{AutomaticDecompression=DecompressionMethods.GZip|DecompressionMethods.Deflate,UseCookies=false,AllowAutoRedirect=false}){
  Timeout=TimeSpan.FromSeconds(32),MaxResponseContentBufferSize=7000000};
 int bar;
 WebView2 listing;
 Task listingReady;
 string reader;
 async Task InitListing(){
  listing=new WebView2{Size=new Size(1280,720)};
  Controls.Add(listing);listing.SendToBack();
  await listing.EnsureCoreWebView2Async(ui.CoreWebView2.Environment);
  using(var g=CreateGraphics())listing.ZoomFactor=96.0/g.DpiX;
  var v=listing.CoreWebView2;
  v.IsMuted=true;
  v.Settings.IsWebMessageEnabled=false;
  v.Settings.AreHostObjectsAllowed=false;
  v.PermissionRequested+=(s,e)=>e.State=CoreWebView2PermissionState.Deny;
  v.NewWindowRequested+=(s,e)=>e.Handled=true;
  v.DownloadStarting+=(s,e)=>e.Cancel=true;
  v.NavigationStarting+=(s,e)=>e.Cancel=!e.Uri.StartsWith("https://www.youku.com/ku/web")&&e.Uri!="about:blank";
  reader=File.ReadAllText(Path.Combine(Application.StartupPath,"ui","youku-reader.js"));
 }
 readonly System.Collections.Generic.Dictionary<int,WebView2> probes=new System.Collections.Generic.Dictionary<int,WebView2>();
 void EndProbe(int id,string media){
  WebView2 view;
  if(!probes.TryGetValue(id,out view))return;
  probes.Remove(id);
  view.Dispose();
  if(media!=null)Run("reply("+id+","+json.Serialize(media)+","+(media.Length==0?"'未取得直链'":"''")+")");
 }
 async Task Probe(Command m){
  // Match the desktop player viewport used for testing nested players.
  var size=new Uri(m.url).Host=="yparse.ik9.cc"?new Size(960,540):new Size(1280,720);
  var view=new WebView2{Size=size,TabStop=false,Enabled=false};
  probes.Add(m.id,view);
  try{
   Controls.Add(view);view.SendToBack();
   var env=ui.CoreWebView2.Environment;
   var options=env.CreateCoreWebView2ControllerOptions();
   options.ProfileName="MediaProbe";options.IsInPrivateModeEnabled=true;
   await view.EnsureCoreWebView2Async(env,options);
   if(!probes.ContainsKey(m.id))return;
   using(var g=CreateGraphics())view.ZoomFactor=96.0/g.DpiX;
   var v=view.CoreWebView2;
   v.IsMuted=true;
   v.Settings.IsWebMessageEnabled=false;
   v.Settings.AreHostObjectsAllowed=false;
   v.Settings.AreDefaultScriptDialogsEnabled=false;
   v.Settings.AreBrowserAcceleratorKeysEnabled=false;
   v.PermissionRequested+=(s,e)=>e.State=CoreWebView2PermissionState.Deny;
   v.DownloadStarting+=(s,e)=>e.Cancel=true;
   v.NewWindowRequested+=(s,e)=>e.Handled=true;
   v.NavigationStarting+=(s,e)=>e.Cancel=!Valid(e.Uri)||!e.Uri.StartsWith("https://")||new Uri(e.Uri).Host!=new Uri(m.url).Host;
   v.WebResourceResponseReceived+=(s,e)=>{
    if(!probes.ContainsKey(m.id)||e.Response.StatusCode<200||e.Response.StatusCode>=300)return;
    var url=e.Request.Uri;
    if(!Valid(url)||!url.StartsWith("https://")||e.Request.Method!="GET")return;
    var u=new Uri(url);
    string path=u.AbsolutePath.ToLowerInvariant();
    bool video=path.EndsWith(".m3u8")||path.EndsWith(".mp4")||path.EndsWith("-hls.php");
    // Some MP4 responses use a CDN image path. Only accept partial media responses here.
    if(!video&&!(u.Host.EndsWith(".byteimg.com")&&path.EndsWith(".image")&&e.Response.StatusCode==206))return;
    BeginInvoke(new Action(()=>EndProbe(m.id,url)));
   };
   v.Navigate(m.url);
  }catch(Exception){if(!IsDisposed)EndProbe(m.id,"");}
 }
 FormBorderStyle previous;
 FormWindowState state;
 Rectangle windowedBounds;
 bool full;
 bool exitRequested;
 readonly Timer webIdle=new Timer{Interval=150};
 Point lastPointer;
 int idleTicks;
 [System.Runtime.InteropServices.DllImport("user32.dll")]
 static extern bool SetProcessDPIAware();
 [STAThread] static void Main(){
  SetProcessDPIAware();
  ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
  ServicePointManager.DefaultConnectionLimit=12;
  Application.EnableVisualStyles();
  Application.Run(new App());
 }
 App(){
  Text="拾映"; StartPosition=FormStartPosition.CenterScreen;
  Icon=System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath);
  var area=Screen.PrimaryScreen.WorkingArea;
  Size=new Size((int)(area.Width*0.91),(int)(area.Height*0.94)); MinimumSize=new Size(450,420);
  BackColor=Color.FromArgb(16,18,24);
  ui.Dock=DockStyle.Fill;
  ui.DefaultBackgroundColor=web.DefaultBackgroundColor=BackColor;
  web.Visible=false;
  Controls.Add(ui);Controls.Add(web);web.BringToFront();
  exitVideo.FlatAppearance.BorderSize=0;
  exitVideo.FlatAppearance.MouseOverBackColor=Color.FromArgb(67,74,83);
  exitVideo.Paint+=(sender,e)=>{
   int size=exitVideo.Width;
   e.Graphics.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
   using(var pen=new Pen(Color.White,size*.055f)){
    pen.StartCap=pen.EndCap=System.Drawing.Drawing2D.LineCap.Round;
    float a=size*.33f,b=size*.67f;
    e.Graphics.DrawLine(pen,a,a,b,b);
    e.Graphics.DrawLine(pen,a,b,b,a);
   }
  };
  exitVideo.Click+=ExitVideoFullscreen;
  exitVideo.MouseLeave+=delegate{if(!exitRequested)SetExitVisible(false);};
  webIdle.Tick+=delegate{
   var point=Cursor.Position;
   if(point!=lastPointer){lastPointer=point;idleTicks=0;SetExitVisible(true);}
   else if(++idleTicks==18)SetExitVisible(false);
  };
  FormClosed+=delegate{webIdle.Dispose();};
  Controls.Add(exitVideo);
  Resize+=delegate{PositionWeb();PositionExit();};
  Shown+=Init;
 }
 static bool Valid(string u){
  Uri uri;
  return Uri.TryCreate(u,UriKind.Absolute,out uri)&&(uri.Scheme=="https"||uri.Scheme=="http")&&uri.UserInfo.Length==0;
 }
 async void Init(object s,EventArgs args){
  try{
   var profile=Path.Combine(Application.StartupPath,"Data","WebView");
   try{Directory.CreateDirectory(profile);}
   catch(Exception ex){throw new IOException("无法创建 Data 目录，请将拾映解压到可写文件夹。\n"+ex.Message,ex);}
   var env=await CoreWebView2Environment.CreateAsync(null,profile,new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required"));
   if(!String.Equals(Path.GetFullPath(env.UserDataFolder).TrimEnd('\\'),profile,StringComparison.OrdinalIgnoreCase))
    throw new IOException("WebView2 数据目录被系统重定向，无法以便携模式运行。");
   await ui.EnsureCoreWebView2Async(env);
   await web.EnsureCoreWebView2Async(env);
   var a=ui.CoreWebView2;var b=web.CoreWebView2;
   a.SetVirtualHostNameToFolderMapping("app.shiying.invalid",Path.Combine(Application.StartupPath,"ui"),CoreWebView2HostResourceAccessKind.Deny);
   a.NavigationStarting+=(sender,e)=>e.Cancel=e.Uri!=StartPage;
   a.NewWindowRequested+=(sender,e)=>e.Handled=true;
   a.Settings.IsStatusBarEnabled=false;
   ui.ZoomFactorChanged+=delegate{PositionWeb();};
   a.WebMessageReceived+=Message;
   b.Settings.IsWebMessageEnabled=false;
   b.Settings.AreHostObjectsAllowed=false;
   b.PermissionRequested+=(sender,e)=>e.State=CoreWebView2PermissionState.Deny;
   b.DownloadStarting+=(sender,e)=>e.Cancel=true;
   b.NavigationStarting+=(sender,e)=>e.Cancel=!Valid(e.Uri)&&e.Uri!="about:blank";
   b.SourceChanged+=delegate{if(web.Visible&&Valid(b.Source))Run("visited("+json.Serialize(b.Source)+")");};
   b.NewWindowRequested+=(sender,e)=>{
    e.Handled=true;
    if(Valid(e.Uri)&&web.Visible)b.Navigate(e.Uri);
   };
   a.ContainsFullScreenElementChanged+=delegate{Fullscreen(a.ContainsFullScreenElement);};
   b.ContainsFullScreenElementChanged+=delegate{Fullscreen(b.ContainsFullScreenElement);};
   await a.AddScriptToExecuteOnDocumentCreatedAsync(
    "if(window===window.top&&location.origin==='https://app.shiying.invalid')window.stationFiles="+json.Serialize(stations.Snapshot())+";");
   a.Navigate(StartPage);
#if TEST
   a.IsMuted=true;await Smoke();
#endif
  }catch(Exception e){MessageBox.Show(e.Message,"拾映 · 启动失败");Close();}
 }
 void Fullscreen(bool on){
  if(full==on)return;
  full=on;
  if(on){
   // A maximized window can retain the taskbar work area and invisible resize borders.
   var screen=Screen.FromControl(this).Bounds;
   previous=FormBorderStyle;
   state=WindowState;
   windowedBounds=state==FormWindowState.Normal?Bounds:RestoreBounds;
   WindowState=FormWindowState.Normal;
   FormBorderStyle=FormBorderStyle.None;
   Bounds=screen;
   PositionExit();
   exitVideo.BringToFront();
   // Remote sites have no native bridge. Observe pointer movement in the host instead.
   if(web.CoreWebView2.ContainsFullScreenElement){
    SetExitVisible(true);lastPointer=Cursor.Position;idleTicks=0;webIdle.Start();
   }
  }else{
   webIdle.Stop();
   exitRequested=false;
   exitVideo.Visible=false;
   WindowState=FormWindowState.Normal;
   FormBorderStyle=previous;
   Bounds=windowedBounds;
   WindowState=state;
  }
  PositionWeb();
 }
 void SetExitVisible(bool show){
  if(!full)return;
  exitRequested=show;
  if(!show&&exitVideo.Visible){
   var point=PointToClient(Cursor.Position);
   if(exitVideo.Bounds.Contains(point))return;
  }
  exitVideo.Visible=show;
 }
 void PositionExit(){
  if(!full)return;
  float scale;
  using(var g=CreateGraphics())scale=g.DpiX/96f;
  int size=(int)Math.Round(38*scale);
  if(exitVideo.Width!=size){
   using(var path=new System.Drawing.Drawing2D.GraphicsPath()){
    path.AddEllipse(0,0,size,size);
    exitVideo.Region=new Region(path);
   }
  }
  int margin=(int)Math.Round(16*scale);
  exitVideo.SetBounds(ClientSize.Width-size-margin,margin,size,size);
 }
 async void ExitVideoFullscreen(object sender,EventArgs e){
  if(!full)return;
  var current=web.CoreWebView2.ContainsFullScreenElement?web:ui;
  current.Focus();
  try{
   await current.ExecuteScriptAsync("if(document.fullscreenElement)document.exitFullscreen()");
   if(!IsDisposed&&full&&!current.CoreWebView2.ContainsFullScreenElement)Fullscreen(false);
  }catch(InvalidOperationException){if(!IsDisposed)Fullscreen(false);}
 }
 void PositionWeb(){
  if(!web.Visible)return;
  int top=full?0:bar;
  web.Bounds=new Rectangle(0,top,ClientSize.Width,Math.Max(1,ClientSize.Height-top));
 }
 async void Run(string js){try{if(!IsDisposed)await ui.ExecuteScriptAsync(js);}catch(InvalidOperationException){}}
 class Command {public string cmd{get;set;} public string url{get;set;} public string body{get;set;} public int id{get;set;} public bool inspect{get;set;}}
 readonly Dictionary<int,CancellationTokenSource> requests=new Dictionary<int,CancellationTokenSource>();
 async Task<string> Fetch(Command m,System.Threading.CancellationToken token){
  if(!Valid(m.url))throw new Exception("地址无效");
  var u=new Uri(m.url);
  if(u.Scheme!="https"){
   const string raw="/https://raw.githubusercontent.com/";
   if(m.cmd!="githubRequest"||!String.IsNullOrEmpty(m.body)||!m.url.StartsWith("http://"+u.Authority+raw,StringComparison.Ordinal)||
      m.url.Contains("/../")||!System.Text.RegularExpressions.Regex.IsMatch(m.url.Substring(("http://"+u.Authority+raw).Length),
       @"(?i)\A[a-z0-9_.-]+/[a-z0-9_.-]+/[a-z0-9_.-]+/[a-z0-9_./-]*(?:README|\.(json|txt|md))\z"))
    throw new Exception("仅支持 HTTPS");
   switch(u.Authority){
    case "138.2.69.119:30001":case "158.101.152.90:8123":case "140.238.33.157:3000":
    case "152.67.215.57:8081":case "140.238.17.136:9980":break;
    default:throw new Exception("未知加速线路");
   }
  }
  using(var req=new HttpRequestMessage(String.IsNullOrEmpty(m.body)?HttpMethod.Get:HttpMethod.Post,u)){
   var origin=u.GetLeftPart(UriPartial.Authority);
   if(u.Host=="pbaccess.video.qq.com")origin="https://v.qq.com";
   if(u.Host=="api.bilibili.com")origin="https://www.bilibili.com";
   req.Headers.Referrer=new Uri(origin+"/");
   req.Headers.TryAddWithoutValidation("User-Agent","Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36");
   if(!String.IsNullOrEmpty(m.body)){
    req.Headers.TryAddWithoutValidation("Origin",origin);
    req.Content=new StringContent(m.body,Encoding.UTF8,"application/json");
   }
   using(var res=await http.SendAsync(req,token)){
    if(m.cmd=="githubRequest")res.EnsureSuccessStatusCode();
    int status=(int)res.StatusCode;
    if(m.inspect&&status>=300&&status<400&&res.Headers.Location!=null){
     var target=new Uri(u,res.Headers.Location);
     throw new Exception("HTTP "+status+" "+target.AbsoluteUri);
    }
    if(u.Host=="v.youku.com"&&u.AbsolutePath=="/video"&&res.Headers.Location!=null)
     return new Uri(u,res.Headers.Location).AbsoluteUri;
    var text=Encoding.UTF8.GetString(await res.Content.ReadAsByteArrayAsync());
    if(!res.IsSuccessStatusCode&&!text.TrimStart().StartsWith("{"))throw new Exception("HTTP "+(int)res.StatusCode);
    return text;
   }
  }
 }
 async void Message(object sender,CoreWebView2WebMessageReceivedEventArgs e){
  if(e.Source!=StartPage)return;
  var m=json.Deserialize<Command>(e.TryGetWebMessageAsString());
  var b=web.CoreWebView2;
  switch(m.cmd){
   case "saveStations":
    try{
     stations.Apply(json.Deserialize<StationEdits>(m.body));
     Run("reply("+m.id+",'ok','')");
    }catch(Exception){Run("reply("+m.id+",'','写入站点配置失败')");}
    break;
   case "mediaProbe":
    if(Valid(m.url)&&m.url.StartsWith("https://"))await Probe(m);
    else Run("reply("+m.id+",'','暂时无法检测')");
    break;
   case "cancelProbe":EndProbe(m.id,null);break;
   case "clearCache":
    try{
     await ui.CoreWebView2.Profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.DiskCache);
     Run("cacheCleared(true)");
    }catch(Exception){Run("cacheCleared(false)");}
    break;
   case "ykRead":
   case "ykLoad":
    try{
     if(listingReady==null)listingReady=InitListing();
     await listingReady;
     if(m.cmd=="ykLoad"){
      if(m.url.StartsWith("https://www.youku.com/ku/web"))listing.CoreWebView2.Navigate(m.url);
     }else{
      string payload=await listing.ExecuteScriptAsync("((previous)=>"+reader+")("+int.Parse(m.body)+")");
      Run("reply("+m.id+","+json.Serialize(payload)+",'')");
     }
    }catch(Exception){if(m.id>0)Run("reply("+m.id+",'','优酷加载失败')");}
    break;
   case "ykStop":if(listing!=null&&listing.CoreWebView2!=null)listing.CoreWebView2.Navigate("about:blank");break;
   case "cancelRequest":
    CancellationTokenSource pending;
    if(requests.TryGetValue(m.id,out pending))pending.Cancel();
    break;
   case "githubRequest":
   case "request":
    using(var request=new CancellationTokenSource()){
     requests[m.id]=request;
     string result="",error="";
     try{result=await Fetch(m,request.Token);}catch(Exception ex){error=ex.Message;}
     finally{requests.Remove(m.id);}
     if(!request.IsCancellationRequested)Run("reply("+m.id+","+json.Serialize(result)+","+json.Serialize(error)+")");
    }
    break;
   case "layout":
    bar=int.Parse(m.url);
    web.Visible=bar>0;
    b.IsMuted=!web.Visible;
#if TEST
    b.IsMuted=true;
#endif
    if(!web.Visible)await b.ExecuteScriptAsync("document.querySelectorAll('video,audio').forEach(v=>v.pause())");
    PositionWeb();break;
   case "navigate":if(Valid(m.url))b.Navigate(m.url);break;
   case "clear":b.Navigate("about:blank");break;
   case "back":if(b.CanGoBack)b.GoBack();else Run("noHistory()");break;
   case "reload":b.Reload();break;
  }
 }
#if TEST
async Task Smoke(){
  await Task.Delay(2100);
  var folder=Path.GetFullPath(Path.Combine(Application.StartupPath,@"..\..\.work"));
  Func<string,Task<string>> js=ui.ExecuteScriptAsync;
  var selection=Environment.GetEnvironmentVariable("SHIYING_MEDIA_TEST");
  if(!String.IsNullOrEmpty(selection)){
   var log=Path.Combine(folder,"media-"+selection.Split(',')[0]+".log");
   File.WriteAllText(log,"");
   await js(@"window.mediaSeen=[];window.realProbe=readMediaPage;
    readMediaPage=async (...args)=>{const d=await realProbe(...args);mediaSeen.push(new URL(d.stream_url).hostname);return d};
    window.realFrame=firstFrame;firstFrame=(url,signal)=>{mediaSeen.push(new URL(url).hostname);return realFrame(url,signal)}");
   foreach(string key in selection.Split(',')){
    var src=key[0]=='q'?"sample":"'https://www.iqiyi.com/v_xkt6z3z798.html'";
    var lineIndex=int.Parse(key.Substring(1));
    await js("stop();mediaSeen=[];series=[];selected=0;requestedEpisode=null;source="+src+";nameHint=source===sample?'漫长的季节':'狂飙';data={};stationCache=new Map();config.disabled="+(lineIndex<0?"[]":"presets.filter((p,i)=>i!=="+lineIndex+")")+";resolveVideo();void 0");
    for(int i=0;i<(lineIndex<0?165:90);i++){
     await Task.Delay(500);
     if(lineIndex<0&&await js("$('progress').textContent.includes('检测完成')")!="true")continue;
     if(await js("($('video').currentTime>1&&$('message').textContent==='')||$('message').textContent.includes('没有直链')")=="true")break;
    }
    File.AppendAllText(log,key+" "+await js("[mediaSeen.slice(0,5),$('video').currentTime,$('hint').textContent,$('message').textContent,$('unavailable').textContent,Array.from(document.querySelectorAll('.station-head')).map(x=>x.innerText),$('progress').textContent,Array.from(document.querySelectorAll('.route.bad small')).map(x=>x.innerText).slice(0,3)]")+Environment.NewLine);
   }
   await js("stop()");
   Close();return;
  }
  if(File.Exists(Path.Combine(folder,"display.test"))){
   var log=Path.Combine(folder,"display.log");
   File.WriteAllText(log,Screen.FromControl(this).Bounds+" work="+Screen.FromControl(this).WorkingArea+Environment.NewLine);
   await js(@"window.sent=[];window.originalSend=send;send=(cmd,url,...rest)=>{if(cmd==='request'){sent.push(new URL(url).hostname);return}originalSend(cmd,url,...rest)};
    config.disabled=[];rows=[{title:'测试',url:'https://www.iqiyi.com/v_sample.html'}];start(rows[0].url)");
   await Task.Delay(250);
   File.AppendAllText(log,await js("[sent.length,new Set(sent).size,$('progress').textContent]")+Environment.NewLine);
   await js(@"stop();send=originalSend;const testVideo=$('video'),board=document.createElement('canvas');
    board.width=1280;board.height=720;testVideo.srcObject=board.captureStream(10);testVideo.play();
    setInterval(()=>{const pen=board.getContext('2d');pen.fillStyle='#23768d';pen.fillRect(0,0,1280,720)},100);
    $('message').textContent='';$('title').textContent='全屏测试';
    series=Array.from({length:36},(_,i)=>({label:'第 '+(i+1)+' 集',url:'test'+i}));resolveVideo=()=>controls({});controls({});
    window.lastPointer=[];document.addEventListener('pointermove',e=>{lastPointer=[performance.now(),e.target.id,e.clientX,e.clientY]})");
   await Task.Delay(1200);
   foreach(bool maximized in new[]{true,false}){
    WindowState=maximized?FormWindowState.Maximized:FormWindowState.Normal;
    await Task.Delay(650);
    for(int i=0;i<3;i++){
     if(i==1){
      await js("selected=0;controls({});$('expand').click()");
      await Task.Delay(750);
     }
     if(i==2){
      await Task.Delay(3000);
      File.AppendAllText(log,"Idle "+await js("[$('screen').className,getComputedStyle($('overlay')).visibility,getComputedStyle($('exitFull')).visibility,lastPointer,performance.now()]")+Environment.NewLine);
      if(maximized)await js("$('video').dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'mouse',clientX:320,clientY:240}))");
      else await js("$('video').pause()");
      await Task.Delay(250);
      File.AppendAllText(log,"Interaction "+await js("[getComputedStyle($('overlay')).visibility,document.elementFromPoint(innerWidth-34,34).closest('button')?.id]")+Environment.NewLine);
      if(!maximized)await js("$('video').play()");
      File.AppendAllText(log,"Next "+await js("$('next').click();$('pick').click();[selected,$('episodeGrid').childElementCount,$('episodeGrid').querySelector('.active').textContent]")+Environment.NewLine);
      File.AppendAllText(log,"Last "+await js("$('episodeGrid').lastChild.click();[selected,$('next').hidden,$('episodePanel').hidden,document.fullscreenElement?.id]")+Environment.NewLine);
      await js("$('exitFull').click()");
      await Task.Delay(550);
     }
     var info=await js("[!!document.fullscreenElement,window.err,innerWidth,innerHeight,devicePixelRatio,$('video').getBoundingClientRect().toJSON(),$('video').paused,$('video').currentTime]");
     File.AppendAllText(log,WindowState+" "+FormBorderStyle+" "+Bounds+" "+ClientSize+" "+info+Environment.NewLine);
     if(!maximized&&i<2)using(var f=File.Create(Path.Combine(folder,"display"+i+".png")))await ui.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,f);
    }
   }
   Close();return;
  }
  if(!File.Exists(Path.Combine(folder,"playback.test"))){
   string log=Path.Combine(folder,"shelf.log");
   File.WriteAllText(log,"");
   foreach(string expr in File.ReadAllLines(Path.Combine(folder,"shelf.steps"))){
    string[] a=expr.Split('~');
    await js(a[1]+";void 0");
    for(int i=0;i<72;i++){
     await Task.Delay(250);
     if(await js("!loadingPage&&!$('notice').textContent.includes('正在')")=="true")break;
    }
    await Task.Delay(a[0]==""?180:1100);
    string outp=await js("[mode,site,channel,rows.length,rows[0]?.title,facets.map(f=>f.name),query,!!nextPage,$('notice').textContent,document.querySelectorAll('.tile').length,Array.from(document.querySelectorAll('img')).filter(i=>i.naturalWidth>0).length,Math.ceil($('webTools').getBoundingClientRect().bottom*devicePixelRatio),scrollY]");
    File.AppendAllText(log,expr+" "+outp+" top="+web.Top+Environment.NewLine);
    if(a[0]!="")using(var f=File.Create(Path.Combine(folder,a[0]+".png")))await ui.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,f);
   }
   Close();return;
  }
  string[] steps={"$('address').value='漫长的季节';$('go').click()","$('grid').firstChild?.click()","window.lastRoute=$('hint').textContent;$('video').onerror?.()","document.querySelector('.route.ok')?.click()","$('episodes').children[1]?.click()","window.back()"};
  int n=0;
  foreach(string expr in steps){
   await js(expr+";void 0");
   for(int i=0;i<36;i++){
    await Task.Delay(500);
    if(await js("mode==='player'?($('video').currentTime>0&&document.querySelectorAll('.route.ok').length>0&&$('message').textContent===''):rows.length>0&&!$('notice').textContent")=="true")break;
   }
   await Task.Delay(n==1?3000:850);
   string outp=await js("[mode,rows.length,rows[0]?.title,$('platforms').innerText,$('notice').textContent,$('title').textContent,$('episodes').children.length,$('message').textContent,$('video').currentTime,$('hint').textContent,$('progress').textContent,$('unavailable').textContent,Array.from(document.querySelectorAll('.station-head')).map(e=>e.innerText),document.querySelectorAll('.route.playing').length]");
   File.AppendAllText(Path.Combine(folder,"routes.log"),expr+" "+outp+Environment.NewLine);
   if(n<3)using(var f=File.Create(Path.Combine(folder,"test"+n+".png")))await ui.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,f);
   n++;
  }
  Close();
 }

#endif
}
