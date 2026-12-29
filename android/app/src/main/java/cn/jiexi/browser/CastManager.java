package cn.jiexi.browser;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** UI thread owns the chooser. All AVTransport calls use one queue, including episode changes. */
final class CastManager {
    private MainActivity activity;
    private boolean restoring;
    private final ExecutorService commands=Executors.newSingleThreadExecutor();
    private final ArrayList<Renderer> devices=new ArrayList<>();
    private CastSearch search;
    private int scanId;
    private Renderer device;
    private volatile Renderer.Control link;
    private volatile int session;

    CastManager(MainActivity owner){activity=owner;}
    void attach(MainActivity screen){
        endSearch();
        activity=screen;
        restoring=true;
    }
    void release(MainActivity screen){
        if(activity!=screen)return;
        endSearch();
        if(!screen.isFinishing()&&active()&&CastService.owns(this)){
            activity=null;
            updateService();
            return;
        }
        disconnect();
        commands.shutdown();
    }

    private void event(int token,String type,String text){
        if(activity!=null&&!restoring&&(session==token||scanId==token))
            activity.run("window.castEvent("+token+","+JSONObject.quote(type)+","+JSONObject.quote(text)+")");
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
                task.discover(found->main.post(()->{
                    if(search!=task||scanId!=token)return;
                    devices.add(found);
                    event(token,"device",found.name+"\n"+found.host+"\n"+(device!=null&&device.control.equals(found.control)));
                }));
                main.post(()->{if(search==task)event(token,"done","");});
            }catch(Exception e){
                main.post(()->{if(search==task)event(token,"scanError",e instanceof java.io.IOException?e.getMessage():"搜索失败，请检查局域网权限");});
            }
        });
    }
    // The main thread owns state. One network call chain at a time, even on slow TVs.
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Runnable pollTask=this::poll;
    private final Runnable expired=()->finish("error","投屏连接超时");
    private CastProgress progress;
    private String title,queuedUrl,playingUrl;
    private JSONObject queued,playingData;
    private boolean previous,next,auto,preparing,changing,stopped,awaitingNext;
    private int prepareFailures;
    private int revision,advancedFrom;
    private long startedAt,queuedAt;

    boolean active(){return session!=0&&!stopped;}
    void lifecycle(){
        if(!active())return;
        if(activity!=null&&activity.foreground&&!CastService.owns(this))CastService.attach(activity,this);
        updateService();
    }
    void serviceDenied(){event(session,"warning","系统未允许后台投屏，请保持拾映在前台");}
    void updateService(){
        if(!active()||progress==null)return;
        CastService.update(this,(activity==null||!activity.foreground)&&progress.needsPower(),progress.paused,
            changing||progress.misses>=3,title,device.name,progress.duration,progress.position,
            previous&&!changing,next&&!changing);
    }
    void remoteStop(){finish("closed","");}
    void remotePlay(boolean play){if(active()&&!changing)command(play?"castPlay":"castPause",0);}
    void remoteSeek(long ms){
        if(active()&&!changing&&progress.duration>0)
            command("castSeek",(int)Math.max(0,Math.min(progress.duration-1,ms/1000)));
    }
    void remoteStep(int by){
        if(active()&&!changing&&(by<0?previous:next))event(session,by<0?"previous":"next","");
    }
    private void finish(String type,String text){
        if(session!=0)event(session,type,text);
        disconnect();
    }
    private void options(JSONObject data){
        previous=data.optBoolean("previous");
        next=data.optBoolean("hasNext");
        auto=data.optBoolean("auto");
        if(!auto||!next)clearQueue();
        updateService();
    }
    private void clearQueue(){
        queued=null;queuedUrl=null;preparing=false;prepareFailures=0;
    }
    private void waitForSwitch(){
        revision++;
        main.removeCallbacks(pollTask);
        main.removeCallbacks(expired);
        clearQueue();
        awaitingNext=false;
        changing=true;
        main.postDelayed(expired,60000);
        updateService();
    }
    private void start(int token,String url,JSONObject data,boolean sameDevice){
        if(device==null||!Renderer.castable(url)||data==null){
            finish("error","当前地址不能投屏，请换一条线路");return;
        }
        waitForSwitch();
        stopped=false;
        Renderer.Control old=link;
        Renderer.Control current=device.new Control(url,()->session==token);
        link=current;
        playingUrl=url;
        playingData=data;
        title=data.optString("title","拾映");
        final String label=title;
        int at=data.optInt("position");
        boolean hls=data.optBoolean("hls");
        progress=new CastProgress(data.optInt("duration"),at);
        options(data);
        lifecycle();
        commands.execute(()->{
            if(old!=null)old.stop();
            if(link!=current)return;
            if(sameDevice&&old!=null&&old.taken()){
                main.post(()->{if(link==current)finish("taken","电视已切换到其他内容");});
                return;
            }
            try{
                current.start(label,hls);
                String warning="";
                if(at>2)try{current.seek(at);}catch(Exception unavailable){warning="电视未能跳转到原进度";}
                final String note=warning;
                main.post(()->{
                    if(link!=current)return;
                    if(current.taken()){finish("taken","电视已切换到其他内容");return;}
                    main.removeCallbacks(expired);
                    changing=false;
                    startedAt=SystemClock.elapsedRealtime();
                    event(token,"started",note);
                    updateService();
                    poll();
                });
            }catch(Exception failure){
                main.post(()->{if(link==current)recover("电视未能播放此线路");});
            }
        });
    }
    private void recover(String reason){
        waitForSwitch();
        event(session,progress.playing?"stall":"retry",reason);
    }
    private void later(int delay){
        main.removeCallbacks(pollTask);
        if(active()&&!changing)main.postDelayed(pollTask,delay);
    }
    private void poll(){
        if(!active()||changing)return;
        Renderer.Control current=link;
        int check=revision;
        commands.execute(()->{
            if(current!=link)return;
            try{
                String state=current.state();
                Renderer.Position sample=current.sample(state);
                main.post(()->{
                    if(current==link&&check==revision)observe(state,sample);
                });
            }catch(Exception e){
                main.post(()->{
                    if(current!=link||check!=revision)return;
                    if(current.taken()){finish("taken","电视已切换到其他内容");return;}
                    progress.unavailable();
                    if(progress.misses>=20){finish("error","长时间无法连接电视，已结束投屏");return;}
                    event(session,"unavailable","");
                    updateService();
                    later(progress.misses>=4?5000:1500);
                });
            }
        });
    }
    private void observe(String state,Renderer.Position p){
        long now=SystemClock.elapsedRealtime();
        CastProgress.Result result=progress.observe(state,p,now);
        if(result==CastProgress.Result.END||result==CastProgress.Result.STOP){
            boolean complete=result==CastProgress.Result.END;
            if(complete&&auto&&next){
                if(queued!=null){
                    JSONObject item=queued;
                    String url=queuedUrl;
                    advancedFrom=session;
                    event(session,"advanced",String.valueOf(item.optInt("next")));
                    session=item.optInt("next");
                    start(session,url,item,true);
                }else{
                    waitForSwitch();
                    awaitingNext=true;
                    event(session,"advance","");
                }
            }else{
                stopped=true;
                clearQueue();
                CastService.detach(this);
                event(session,complete?"complete":"stopped","");
                if(activity==null)commands.shutdown();
            }
            return;
        }
        if(result==CastProgress.Result.STALL||(!progress.playing&&!progress.paused&&
           now-startedAt>18000&&("STOPPED".equals(state)||"NO_MEDIA_PRESENT".equals(state)))){
            recover("电视播放卡顿");return;
        }
        boolean ending=progress.duration>0&&progress.duration-p.seconds<=90;
        // Prepare while the resolver is still alive. Refresh long-lived URLs near the end.
        boolean needQueue=queued==null||ending&&now-queuedAt>=180000;
        if(activity!=null&&!restoring&&auto&&next&&!preparing&&p.matches&&"PLAYING".equals(state)&&p.seconds>0&&
           needQueue&&(prepareFailures==0||prepareFailures==1&&ending)){
            preparing=true;
            event(session,"prepare","");
        }
        event(session,"poll",state+"|"+p.seconds+"|"+p.matches+"|"+progress.duration);
        updateService();
        later(ending&&progress.duration-p.seconds<=10?700:1500);
    }
    private void command(String cmd,int seconds){
        if(!active()||changing)return;
        Renderer.Control current=link;
        int token=session,check=++revision;
        main.removeCallbacks(pollTask);
        progress.gap();
        commands.execute(()->{
            if(current!=link)return;
            try{
                switch(cmd){
                case "castPause":current.pause();break;
                case "castPlay":current.play();break;
                case "castSeek":current.seek(seconds);break;
                }
                main.post(()->{
                    if(current!=link||check!=revision)return;
                    if("castSeek".equals(cmd))progress.position=seconds;
                    else{
                        progress.paused="castPause".equals(cmd);
                        event(token,"state",progress.paused?"PAUSED_PLAYBACK":"PLAYING");
                    }
                    updateService();
                    later(350);
                });
            }catch(Exception e){
                main.post(()->{
                    if(current!=link||check!=revision)return;
                    if(current.taken())finish("taken","电视已切换到其他内容");
                    else{event(token,"warning","电视未响应此操作");later(1500);}
                });
            }
        });
    }
    void handle(MainActivity screen,JSONObject message){
        if(activity!=screen)return;
        if("castReady".equals(message.optString("cmd"))){
            restoring=false;
            if(active()&&playingData!=null){
                screen.run("window.restoreCast("+session+","+JSONObject.quote(device.name)+","+
                    JSONObject.quote(playingUrl)+","+playingData+","+progress.position+","+progress.duration+","+
                    progress.paused+","+auto+","+JSONObject.quote(queuedUrl==null?"":queuedUrl)+","+queued+")");
                preparing=false;
                if(awaitingNext)event(session,"advance","");
            }
            return;
        }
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
            advancedFrom=0;
            session=token;
            start(token,url,data,false);return;
        }
        if(cmd.equals("castStop")&&(session==token||advancedFrom==token)){disconnect();return;}
        if(session!=token)return;
        if(cmd.equals("castSwitch")&&device!=null&&data!=null){
            int replacement=data.optInt("next");
            if(replacement<=token)return;
            advancedFrom=0;
            session=replacement;
            start(session,url,data,true);return;
        }
        if(cmd.equals("castOptions")&&data!=null){advancedFrom=0;options(data);return;}
        if(cmd.equals("castDuration")&&progress!=null&&progress.duration<=0){
            progress.duration=Math.max(0,message.optInt("body"));updateService();return;
        }
        if(cmd.equals("castKeep")&&changing&&progress.playing){
            changing=false;
            main.removeCallbacks(expired);
            updateService();later(0);return;
        }
        if(cmd.equals("castSwitching")){waitForSwitch();return;}
        if(cmd.equals("castPrepareFailed")&&preparing){
            preparing=false;
            prepareFailures++;
            return;
        }
        if(cmd.equals("castQueue")&&preparing&&auto&&next&&data!=null&&
           data.optInt("next")>token&&Renderer.castable(url)){
            queued=data;queuedUrl=url;queuedAt=SystemClock.elapsedRealtime();preparing=false;prepareFailures=0;return;
        }
        if(cmd.equals("castPlay")||cmd.equals("castPause")||cmd.equals("castSeek"))
            command(cmd,message.optInt("body"));
    }
    void disconnect(){
        main.removeCallbacks(pollTask);
        main.removeCallbacks(expired);
        clearQueue();
        CastService.detach(this);
        session=advancedFrom=0;
        endSearch();device=null;
        Renderer.Control old=link;
        link=null;
        if(old!=null)commands.execute(old::stop);
        playingData=null;playingUrl=null;
        if(activity!=null)activity.castClosed();
        else commands.shutdown();
    }
}
