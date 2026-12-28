package cn.jiexi.browser;

import org.json.JSONObject;
import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** UI thread owns the chooser. All AVTransport calls use one queue, including episode changes. */
final class CastManager {
    private final MainActivity activity;
    private final ExecutorService commands=Executors.newSingleThreadExecutor();
    private final ArrayList<Renderer> devices=new ArrayList<>();
    private CastSearch search;
    private int scanId;
    private Renderer device;
    private volatile Renderer.Control link;
    private volatile int session;

    CastManager(MainActivity owner){activity=owner;}

    private void event(int token,String type,String text){
        activity.runOnUiThread(()->{
            if(session==token||scanId==token)activity.run("window.castEvent("+token+","+JSONObject.quote(type)+","+JSONObject.quote(text)+")");
        });
    }
    private void endSearch(){
        if(search!=null){search.close();search=null;}
        scanId=0;devices.clear();
    }
    private void scan(int token){
        endSearch();
        scanId=token;
        CastSearch task=new CastSearch(activity);
        search=task;
        activity.workers.execute(()->{
            try{
                task.discover(found->activity.runOnUiThread(()->{
                    if(search!=task||scanId!=token)return;
                    devices.add(found);
                    event(token,"device",found.name+"\n"+found.host+"\n"+(device!=null&&device.control.equals(found.control)));
                }));
                event(token,"done","");
            }catch(Exception e){
                event(token,"scanError",e instanceof java.io.IOException?e.getMessage():"搜索失败，请检查局域网权限");
            }
        });
    }
    private void start(int token,String url,JSONObject data){
        if(device==null||!Renderer.castable(url)||data==null){
            event(token,"error","当前地址不能投屏，请换一条线路");return;
        }
        Renderer.Control previous=link;
        Renderer.Control current=device.new Control(url,()->session==token);
        link=current;
        String title=data.optString("title","拾映");
        int at=data.optInt("position");
        boolean hls=data.optBoolean("hls");
        commands.execute(()->{
            if(previous!=null)previous.stop();
            if(link!=current)return;
            try{
                current.start(title,hls);
                boolean seeked=true;
                if(at>2)try{current.seek(at);}catch(Exception unavailable){seeked=false;}
                if(link==current)event(token,"started",seeked?"":"电视未能跳转到原进度");
            }catch(Exception failure){
                if(link==current)event(token,"error","电视未能播放此线路，请换一条线路或检查电视支持的格式");
            }
        });
    }
    void handle(JSONObject message){
        int token=message.optInt("id");
        if(token<=0)return;
        String cmd=message.optString("cmd"),url=message.optString("url");
        JSONObject data=message.optJSONObject("body");
        if(cmd.equals("castScan")){scan(token);return;}
        if(cmd.equals("castCancelScan")){if(scanId==token)endSearch();return;}
        if(cmd.equals("castStart")){
            int index=data==null?-1:data.optInt("index",-1);
            if(scanId!=token||index<0||index>=devices.size())return;
            device=devices.get(index);
            endSearch();
            session=token;
            start(token,url,data);return;
        }
        if(session!=token)return;
        if(cmd.equals("castStop")){disconnect();return;}
        if(cmd.equals("castSwitch")&&device!=null&&data!=null){
            int next=data.optInt("next");
            if(next<=token)return;
            session=next;
            start(next,url,data);return;
        }
        Renderer.Control active=link;
        if(active==null)return;
        commands.execute(()->{
            if(active!=link)return;
            try{
                switch(cmd){
                case "castPause":active.pause();event(token,"state","PAUSED_PLAYBACK");break;
                case "castPlay":active.play();event(token,"state","PLAYING");break;
                case "castSeek":active.seek(message.optInt("body"));event(token,"seeked","");break;
                case "castPoll":
                    String state=active.state();
                    Renderer.Position p=active.position();
                    event(token,"poll",state+"|"+p.seconds+"|"+p.matches);
                    break;
                }
            }catch(Exception e){
                if(active.taken())event(token,"taken","电视已切换到其他内容");
                else if(cmd.equals("castPoll"))event(token,"unavailable","");
                else event(token,"warning","电视未响应此操作");
            }
        });
    }
    void disconnect(){
        session=0;
        endSearch();devices.clear();device=null;
        Renderer.Control old=link;
        link=null;
        if(old!=null)commands.execute(old::stop);
    }
    void close(){disconnect();commands.shutdown();}
}
