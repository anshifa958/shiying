package cn.jiexi.browser;

import android.app.Activity;
import android.content.*;
import android.content.pm.ActivityInfo;
import android.net.Uri;
import android.os.Bundle;
import android.view.*;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextClock;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;

public class MainActivity extends Activity {
    static final String ROOT="https://app.shiying.invalid/";
    static final String UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36";
    WebView ui,web,listing;
    volatile boolean foreground;
    private boolean rebuilding;
    // Several WebViews can share a renderer. Rebuild the screen once and leave
    // the independent foreground transport attached to the TV.
    private class CastWebClient extends WebViewClient {
        @Override public boolean onRenderProcessGone(WebView view,RenderProcessGoneDetail detail){
            if(rebuilding)return true;
            if(!cast.active()||isFinishing()||isDestroyed())return false;
            rebuilding=true;
            recreate();
            return true;
        }
    }
    final android.util.SparseArray<WebView> probes=new android.util.SparseArray<>();
    void endProbe(int id,String media){
        WebView v=probes.get(id);
        if(v==null)return;
        probes.remove(id);
        frame.removeView(v);
        if(!rebuilding)v.stopLoading();
        v.destroy();
        if(media!=null)run("reply("+id+","+JSONObject.quote(media)+",'')");
    }
    void probe(int id,String page){
        if(!valid(page)||!page.startsWith("https://")){
            run("reply("+id+",'','暂时无法检测')");
            return;
        }
        WebView view=new WebView(this);
        probes.put(id,view);
        WebSettings settings=view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportMultipleWindows(true);
        settings.setUserAgentString(UA);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setUseWideViewPort(true);
        view.setFocusable(false);
        view.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        view.setWebChromeClient(new WebChromeClient());
        view.setDownloadListener((a,b,c,d,e)->{});
        view.setWebViewClient(new CastWebClient(){
            // ik9's embedded player shrinks with display density and rejects a narrow layout.
            private void sizePlayer(WebView v,String url){
                if(probes.get(id)!=v||!"yparse.ik9.cc".equals(Uri.parse(url).getHost()))return;
                v.evaluateJavascript("(()=>{if(!document.head||document.getElementById('sy-ik9'))return;"+
                    "const style=document.createElement('style');style.id='sy-ik9';"+
                    "style.textContent='iframe{min-width:'+Math.ceil(960*devicePixelRatio)+'px!important}';"+
                    "document.head.appendChild(style)})()",null);
            }
            @Override public void onPageCommitVisible(WebView v,String url){sizePlayer(v,url);}
            @Override public void onPageFinished(WebView v,String url){sizePlayer(v,url);}
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
                Uri uri=r.getUrl();
                return !"https".equals(uri.getScheme())||
                    (r.isForMainFrame()&&!Uri.parse(page).getHost().equals(uri.getHost()));
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                Uri uri=r.getUrl();
                String path=uri.getPath(),host=uri.getHost();
                if(!"https".equals(uri.getScheme())||host==null||uri.getUserInfo()!=null||
                   path==null||r.isForMainFrame()||!"GET".equals(r.getMethod()))return null;
                path=path.toLowerCase(java.util.Locale.ROOT);
                if(path.endsWith(".m3u8")||path.endsWith(".mp4")||path.endsWith("-hls.php")||
                   (host.endsWith(".byteimg.com")&&path.endsWith(".image")&&r.getRequestHeaders().containsKey("Range"))){
                    runOnUiThread(()->endProbe(id,uri.toString()));
                    return new WebResourceResponse("text/plain","UTF-8",null);
                }
                return null;
            }
        });
        frame.addView(view,0,new FrameLayout.LayoutParams(-1,-1));
        view.loadUrl(page);
    }
    void cancelProbes(){
        while(probes.size()>0){
            int id=probes.keyAt(0);
            endProbe(id,null);
            run("reply("+id+",'','已取消')");
        }
    }
    CastManager cast;
    PlayerLevels levels;
    String reader;
    void loadListing(String url){
        if(!url.startsWith("https://www.youku.com/ku/web"))return;
        if(listing==null){
            try(InputStream in=getAssets().open("youku-reader.js")){
                reader=new java.util.Scanner(in,"UTF-8").useDelimiter("\\A").next();
            }catch(IOException e){return;}
            listing=new WebView(this);
            WebSettings s=listing.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setAllowFileAccess(false);s.setAllowContentAccess(false);
            s.setUserAgentString(UA);
            s.setUseWideViewPort(true);
            listing.setWebViewClient(new CastWebClient(){
                @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
                    return r.isForMainFrame()&&!r.getUrl().toString().startsWith("https://www.youku.com/ku/web");
                }
            });
            frame.addView(listing,0,new FrameLayout.LayoutParams(-1,-1));
        }
        listing.loadUrl(url);
    }
    View fullscreen;
    int orientationBeforeFullscreen;
    LinearLayout fullscreenActions;
    boolean websiteFullscreen;
    final Runnable hideWebsiteExit=()->{
        if(websiteFullscreen&&fullscreenActions!=null)fullscreenActions.setVisibility(View.GONE);
    };
    void showWebsiteExit(){
        fullscreenActions.removeCallbacks(hideWebsiteExit);
        fullscreenActions.setVisibility(View.VISIBLE);
        fullscreenActions.postDelayed(hideWebsiteExit,2600);
    }
    @Override public boolean dispatchTouchEvent(MotionEvent event){
        // Wait until the touch target is chosen before showing a previously hidden button.
        boolean handled=super.dispatchTouchEvent(event);
        if(websiteFullscreen&&fullscreenActions!=null&&event.getActionMasked()==MotionEvent.ACTION_UP)showWebsiteExit();
        return handled;
    }
    WebChromeClient.CustomViewCallback callback;
    FrameLayout frame;
    // Allow all 11 presets and a custom station to start alongside probes and catalog requests.
    final ExecutorService workers=Executors.newFixedThreadPool(24);
    static final class PendingRequest {
        volatile HttpURLConnection connection;
        volatile boolean cancelled;
        void cancel(){
            cancelled=true;
            HttpURLConnection current=connection;
            if(current!=null)current.disconnect();
        }
    }
    final ConcurrentMap<Integer,PendingRequest> requests=new ConcurrentHashMap<>();

    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        cast=CastService.connect(this);
        levels=new PlayerLevels(this);
        frame=new FrameLayout(this);
        frame.setBackgroundColor(0xff101218);
        setContentView(frame);
        frame.setOnApplyWindowInsetsListener((v,insets)->{
            if(fullscreen!=null){
                v.setPadding(0,0,0,0);
                positionFullscreenActions(insets);
            }else v.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),
                         insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
        ui=make(); web=make();
        if(android.os.Build.VERSION.SDK_INT>=33)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0,this::onBackPressed);
        web.setVisibility(View.GONE);
        web.getSettings().setSupportMultipleWindows(false);
        web.getSettings().setUseWideViewPort(true);
        web.getSettings().setLoadWithOverviewMode(true);
        web.getSettings().setBuiltInZoomControls(true);
        web.getSettings().setDisplayZoomControls(false);
        web.setWebViewClient(new CastWebClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest req){
                return !valid(req.getUrl().toString());
            }
            @Override public void doUpdateVisitedHistory(WebView v,String url,boolean reload){
                if(valid(url)&&web.getVisibility()==View.VISIBLE)run("visited("+JSONObject.quote(url)+")");
            }
        });
        ui.setWebViewClient(new CastWebClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                String u=r.getUrl().toString();
                if(!u.startsWith(ROOT))return null;
                String path=u.substring(ROOT.length());
                if(path.matches("[a-zA-Z0-9.]+\\.(html|css|js|svg)")){
                    String mime=path.endsWith(".svg")?"image/svg+xml":
                        path.endsWith(".js")?"application/javascript":path.endsWith(".css")?"text/css":"text/html";
                    try{return new WebResourceResponse(mime,"utf-8",getAssets().open(path));}
                    catch(IOException ignored){}
                }
                return new WebResourceResponse("text/plain","utf-8",null);
            }
        });
        ui.addJavascriptInterface(new Bridge(),"Native");
        ui.loadUrl(ROOT+"index.html");
    }
    WebView make(){
        WebView view=new WebView(this);
        view.setBackgroundColor(0xff101218);
        WebSettings settings=view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        view.setWebChromeClient(new WebChromeClient(){
            @Override public void onShowCustomView(View v,CustomViewCallback cb){
                if(fullscreen!=null){cb.onCustomViewHidden();return;}
                orientationBeforeFullscreen=getRequestedOrientation();
                fullscreen=v;callback=cb;
                frame.setPadding(0,0,0,0);
                frame.addView(v,new FrameLayout.LayoutParams(-1,-1));
                websiteFullscreen=view==web;
                addFullscreenActions();

                setVideoFullscreenBars(true);
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            }
            @Override public void onHideCustomView(){exitFull();}
        });
        frame.addView(view,new FrameLayout.LayoutParams(-1,-1));
        return view;
    }
    void addFullscreenActions(){
        float scale=getResources().getDisplayMetrics().density;
        fullscreenActions=new LinearLayout(this);
        fullscreenActions.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        fullscreenActions.setGravity(Gravity.CENTER_VERTICAL);
        TextClock systemClock=new TextClock(this);
        systemClock.setTextColor(0xffffffff);
        systemClock.setTextSize(13);
        systemClock.setGravity(Gravity.CENTER);
        systemClock.setSingleLine();
        systemClock.setIncludeFontPadding(false);
        int horizontal=Math.round(9*scale);
        systemClock.setPadding(horizontal,0,horizontal,0);
        android.graphics.drawable.GradientDrawable background=new android.graphics.drawable.GradientDrawable();
        background.setCornerRadius(14*scale);
        background.setColor(0xc910141e);
        systemClock.setBackground(background);
        LinearLayout.LayoutParams time=new LinearLayout.LayoutParams(-2,-2);
        time.rightMargin=Math.round(4*scale);
        systemClock.setMinHeight(Math.round(28*scale));
        fullscreenActions.addView(systemClock,time);

        android.widget.TextView close=new android.widget.TextView(MainActivity.this);
        close.setContentDescription("退出全屏");
        close.setText("×");
        close.setTextSize(android.util.TypedValue.COMPLEX_UNIT_DIP,28);
        close.setTextColor(0xffffffff);
        close.setGravity(Gravity.CENTER);
        close.setIncludeFontPadding(false);
        android.graphics.drawable.GradientDrawable circle=new android.graphics.drawable.GradientDrawable();
        circle.setShape(android.graphics.drawable.GradientDrawable.OVAL);
        circle.setColor(0xcb23272e);
        int size=Math.round(48*scale),pad=Math.round(4*scale);
        close.setBackground(new android.graphics.drawable.InsetDrawable(circle,pad));
        close.setOnClickListener(button->exitFull());
        fullscreenActions.addView(close,new LinearLayout.LayoutParams(size,size));
        frame.addView(fullscreenActions,new FrameLayout.LayoutParams(-2,-2,Gravity.TOP|Gravity.RIGHT));
        positionFullscreenActions(frame.getRootWindowInsets());
        if(websiteFullscreen)showWebsiteExit();
    }
    void positionFullscreenActions(WindowInsets insets){
        if(fullscreenActions==null)return;
        int top=0,right=0;
        if(insets!=null&&android.os.Build.VERSION.SDK_INT>=28){
            DisplayCutout cutout=insets.getDisplayCutout();
            if(cutout!=null){
                top=cutout.getSafeInsetTop();
                right=cutout.getSafeInsetRight();
            }
        }
        int margin=Math.round(10*getResources().getDisplayMetrics().density);
        FrameLayout.LayoutParams params=(FrameLayout.LayoutParams)fullscreenActions.getLayoutParams();
        if(params.topMargin!=top+margin||params.rightMargin!=right+margin){
            params.topMargin=top+margin;
            params.rightMargin=right+margin;
            fullscreenActions.setLayoutParams(params);
        }
    }
    void setVideoFullscreenBars(boolean on){
        if(android.os.Build.VERSION.SDK_INT>=30){
            WindowInsetsController systemBars=getWindow().getInsetsController();
            if(systemBars!=null){
                if(on){
                    systemBars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                    systemBars.hide(WindowInsets.Type.systemBars());
                }else systemBars.show(WindowInsets.Type.systemBars());
            }
        }else getWindow().getDecorView().setSystemUiVisibility(on?5894:View.SYSTEM_UI_FLAG_VISIBLE);
        frame.requestApplyInsets();
    }
    void exitFull(){
        if(fullscreen==null)return;
        websiteFullscreen=false;
        if(fullscreenActions!=null){
            fullscreenActions.removeCallbacks(hideWebsiteExit);
            frame.removeView(fullscreenActions);
            fullscreenActions=null;
        }
        frame.removeView(fullscreen);
        fullscreen=null;
        setRequestedOrientation(orientationBeforeFullscreen);
        setVideoFullscreenBars(false);
        callback.onCustomViewHidden();
    }
    static boolean valid(String url){
        return url!=null&&(url.startsWith("https://")||url.startsWith("http://"))&&Uri.parse(url).getHost()!=null;
    }
    void run(String js){
        if(!rebuilding&&!isDestroyed()&&!isFinishing())ui.evaluateJavascript(js,null);
    }
    final class Bridge {
        private final StationStore stations=new StationStore(MainActivity.this);
        @JavascriptInterface public String stationFiles(){return stations.snapshot();}
        @JavascriptInterface public boolean isForeground(){return foreground;}
        @JavascriptInterface public boolean supportsCast(){return true;}
        @JavascriptInterface public boolean supportsSystemLevels(){return true;}
        @JavascriptInterface public void send(String msg){
            try{
                JSONObject m=new JSONObject(msg);
                String cmd=m.optString("cmd"),url=m.optString("url");
                if("saveStations".equals(cmd)){
                    int id=m.optInt("id");
                    String error="";
                    try{stations.apply(m.getString("body"));}
                    catch(Exception ex){error="写入站点配置失败";}
                    String reply="reply("+id+",'ok',"+JSONObject.quote(error)+")";
                    runOnUiThread(()->run(reply));
                }else if("cancelRequest".equals(cmd)){
                    PendingRequest pending=requests.remove(m.optInt("id"));
                    if(pending!=null)pending.cancel();
                }else if("request".equals(cmd)||"githubRequest".equals(cmd)){
                    int id=m.optInt("id");
                    PendingRequest pending=new PendingRequest();
                    requests.put(id,pending);
                    workers.submit(()->{
                        if(pending.cancelled)return;
                        String data="",err="";
                        try{data=fetch(url,m.optString("body"),pending,"githubRequest".equals(cmd),m.optBoolean("inspect"));}
                        catch(Exception e){err=e.getMessage()==null?"网络请求失败":e.getMessage();}
                        if(!requests.remove(id,pending))return;
                        String js="reply("+id+","+JSONObject.quote(data)+","+JSONObject.quote(err)+")";
                        runOnUiThread(()->run(js));
                    });
                }else runOnUiThread(()->{
                    if(rebuilding)return;
                    if(cmd.startsWith("level")){if(!isDestroyed()&&!isFinishing())levels.handle(m);return;}
                    if(cmd.startsWith("cast")){if(!isDestroyed()&&!isFinishing())cast.handle(MainActivity.this,m);return;}
                    switch(cmd){
                    case "playerControls":
                        if(fullscreenActions!=null&&!websiteFullscreen)fullscreenActions.setVisibility(m.optBoolean("body")?View.VISIBLE:View.GONE);
                        break;
                    case "mediaProbe":probe(m.optInt("id"),url);break;
                    case "cancelProbe":endProbe(m.optInt("id"),null);break;
                    case "ykLoad":loadListing(url);break;
                    case "ykStop":if(listing!=null)listing.loadUrl("about:blank");break;
                    case "ykRead":
                        int id=m.optInt("id");
                        if(listing==null)run("reply("+id+",'','优酷加载失败')");
                        else listing.evaluateJavascript("((previous)=>"+reader+")("+m.optInt("body")+")",
                                result->run("reply("+id+","+JSONObject.quote(result)+",'')"));
                        break;
                    case "layout":
                        int top=Integer.parseInt(url);
                        FrameLayout.LayoutParams layout=new FrameLayout.LayoutParams(-1,-1);
                        layout.topMargin=Math.max(0,top);
                        web.setLayoutParams(layout);
                        if(top>0){web.onResume();web.setVisibility(View.VISIBLE);}
                        else{
                            web.evaluateJavascript("document.querySelectorAll('video,audio').forEach(v=>v.pause())",null);
                            web.onPause();web.setVisibility(View.GONE);
                        }
                        break;
                    case "navigate":if(valid(url))web.loadUrl(url);break;
                    case "reload":web.reload();break;
                    case "clear":web.loadUrl("about:blank");web.clearHistory();break;
                    case "back":if(web.canGoBack())web.goBack();else run("noHistory()");break;
                    case "exit":finish();break;
                    }
                });
            }catch(Exception ignored){}
        }
    }
    static String fetch(String url,String post,PendingRequest pending,boolean github,boolean inspect)throws IOException{
        URL u=new URL(url);
        if(u.getUserInfo()!=null)throw new IOException("地址无效");
        if(!u.getProtocol().equals("https")){
            String raw="http://"+u.getAuthority()+"/https://raw.githubusercontent.com/";
            if(!github||!post.isEmpty()||!url.startsWith(raw)||url.contains("/../")||
               !url.substring(raw.length()).matches("(?i)[a-z0-9_.-]+/[a-z0-9_.-]+/[a-z0-9_.-]+/[a-z0-9_./-]*(?:README|[.](json|txt|md))"))
                throw new IOException("仅支持 HTTPS");
            switch(u.getAuthority()){
                case "138.2.69.119:30001":case "158.101.152.90:8123":case "140.238.33.157:3000":
                case "152.67.215.57:8081":case "140.238.17.136:9980":break;
                default:throw new IOException("未知加速线路");
            }
        }
        HttpURLConnection c=(HttpURLConnection)u.openConnection();
        String origin=u.getProtocol()+"://"+u.getAuthority();
        if(u.getHost().equals("pbaccess.video.qq.com"))origin="https://v.qq.com";
        if(u.getHost().equals("api.bilibili.com"))origin="https://www.bilibili.com";
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(10000);c.setReadTimeout(30000);
        c.setRequestProperty("User-Agent",UA);
        c.setRequestProperty("Referer",origin+"/");
        try{
            pending.connection=c;
            if(pending.cancelled)throw new InterruptedIOException();
            if(!post.isEmpty()){
                c.setRequestMethod("POST");c.setDoOutput(true);
                c.setRequestProperty("Content-Type","application/json; charset=utf-8");
                c.setRequestProperty("Origin",origin);
                try(OutputStream out=c.getOutputStream()){out.write(post.getBytes(StandardCharsets.UTF_8));}
            }
            int status=c.getResponseCode();
            if(github&&(status<200||status>=300))throw new IOException("HTTP "+status);
            if(inspect&&status>=300&&status<400&&c.getHeaderField("Location")!=null)
                throw new IOException("HTTP "+status+" "+new URL(u,c.getHeaderField("Location")));
            if(u.getHost().equals("v.youku.com")&&u.getPath().equals("/video")&&c.getHeaderField("Location")!=null)
                return new URL(u,c.getHeaderField("Location")).toString();
            try(InputStream in=status>=400?c.getErrorStream():c.getInputStream()){
                if(in==null)throw new IOException("HTTP "+status);
                ByteArrayOutputStream out=new ByteArrayOutputStream();
                byte[] buf=new byte[16384];int n;
                while((n=in.read(buf))!=-1){
                    if(pending.cancelled)throw new InterruptedIOException();
                    if(out.size()+n>7000000)throw new IOException("数据过大");
                    out.write(buf,0,n);
                }
                String text=out.toString("UTF-8");
                if(status>=300&&!text.trim().startsWith("{"))throw new IOException("HTTP "+status);
                return text;
            }
        }finally{c.disconnect();}
    }
    @Override public void onBackPressed(){if(fullscreen!=null)exitFull();else run("window.back()");}
    @Override protected void onPause(){
        foreground=false;
        levels.pause();
        cast.lifecycle();
        super.onPause();
        if(rebuilding)return;
        // Only the local UI and its URL resolvers are needed for remote playback.
        if(!cast.active())castClosed();
        web.onPause();
        run("document.querySelector('video').pause()");
    }
    void castClosed(){
        if(rebuilding||foreground||isDestroyed()||isFinishing())return;
        cancelProbes();
        ui.onPause();
    }
    @Override protected void onResume(){
        super.onResume();
        if(rebuilding)return;
        foreground=true;
        ui.onResume();levels.resume();cast.lifecycle();
        if(web.isShown())web.onResume();
    }
    @Override protected void onDestroy(){
        cast.release(this);cancelProbes();workers.shutdownNow();frame.removeAllViews();ui.destroy();web.destroy();if(listing!=null)listing.destroy();super.onDestroy();
    }
}
