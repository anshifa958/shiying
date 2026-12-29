package cn.jiexi.browser;

import android.app.*;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.MediaMetadata;
import android.media.VolumeProvider;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.*;
import static android.media.session.PlaybackState.*;

/** Lives only for an explicitly selected TV. Never restores a cast on process restart. */
public final class CastService extends Service {
    private static final String CHANNEL="tv_cast";
    private static final int ID=149;
    // Retain the live transport, not a destroyed Activity. Nothing is written to disk.
    private static CastManager owner;
    static CastManager connect(MainActivity activity){
        if(owner==null||!owner.active())return new CastManager(activity);
        owner.attach(activity);
        return owner;
    }
    private static CastService service;
    private PowerManager.WakeLock cpu;
    private MediaSession transport;
    private String lastTitle,lastDevice;
    private int lastDuration=-1,lastButtons=-1;
    private long renewed;
    private static boolean starting;
    static void attach(MainActivity a,CastManager cast){
        if(service!=null||starting){owner=cast;cast.updateService();return;}
        if(!a.foreground)return;
        owner=cast;
        starting=true;
        try{a.startForegroundService(new Intent(a,CastService.class));}
        catch(RuntimeException unavailable){starting=false;owner=null;cast.serviceDenied();}
    }
    static boolean owns(CastManager cast){return owner==cast&&(service!=null||starting);}
    static void update(CastManager cast,boolean needed,boolean paused,boolean buffering,
                       String title,String device,int duration,int at,boolean previous,boolean next){
        if(owner!=cast||service==null)return;
        service.power(needed);
        service.publish(paused,buffering,title,device,duration,at,previous,next);
    }
    private void publish(boolean paused,boolean buffering,String title,String device,int duration,
                         int at,boolean previous,boolean next){
        if(!title.equals(lastTitle)||!device.equals(lastDevice)||lastDuration!=duration){
            transport.setMetadata(new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE,title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST,device)
                .putLong(MediaMetadata.METADATA_KEY_DURATION,duration>0?duration*1000L:-1).build());
            lastTitle=title;lastDevice=device;lastDuration=duration;
        }
        long actions=ACTION_PLAY|ACTION_PAUSE|ACTION_PLAY_PAUSE|ACTION_STOP;
        if(duration>1)actions|=ACTION_SEEK_TO;
        if(previous)actions|=ACTION_SKIP_TO_PREVIOUS;
        if(next)actions|=ACTION_SKIP_TO_NEXT;
        int state=buffering?STATE_BUFFERING:paused?STATE_PAUSED:STATE_PLAYING;
        transport.setPlaybackState(new PlaybackState.Builder().setActions(actions)
            .setState(state,at*1000L,state==STATE_PLAYING?1f:0f).build());
        if(!transport.isActive())transport.setActive(true);
        // Older System UI reads notification buttons instead of PlaybackState actions.
        int buttons=(paused?1:0)|(previous?2:0)|(next?4:0);
        if(Build.VERSION.SDK_INT<33&&buttons!=lastButtons){
            lastButtons=buttons;
            getSystemService(NotificationManager.class).notify(ID,notification(paused,previous,next));
        }
    }
    private void power(boolean needed){
        if(cpu==null)return;
        if(!needed){
            if(cpu.isHeld())cpu.release();
            return;
        }
        long now=SystemClock.elapsedRealtime();
        if(!cpu.isHeld()||now-renewed>=60000){
            // A lost session must not leave an unbounded lock behind.
            cpu.acquire(120000);renewed=now;
        }
    }
    static void detach(CastManager cast){
        if(owner!=cast)return;
        owner=null;
        if(service!=null){
            CastService old=service;service=null;
            old.power(false);old.transport.setActive(false);
            old.stopForeground(STOP_FOREGROUND_REMOVE);old.stopSelf();
        }
    }
    @Override public void onCreate(){
        super.onCreate();
        NotificationChannel ch=new NotificationChannel(CHANNEL,"电视投屏",NotificationManager.IMPORTANCE_LOW);
        ch.setSound(null,null);ch.enableVibration(false);ch.setShowBadge(false);
        getSystemService(NotificationManager.class).createNotificationChannel(ch);
        cpu=getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"ShiYing:Cast");
        cpu.setReferenceCounted(false);
        // This is remote playback. Do not claim audio focus or play sound on the phone.
        transport=new MediaSession(this,"ShiYingCast");
        transport.setPlaybackToRemote(new VolumeProvider(VolumeProvider.VOLUME_CONTROL_FIXED,1,1){});
        transport.setCallback(new MediaSession.Callback(){
            private CastManager current(){return service==CastService.this?owner:null;}
            @Override public void onPlay(){CastManager c=current();if(c!=null)c.remotePlay(true);}
            @Override public void onPause(){CastManager c=current();if(c!=null)c.remotePlay(false);}
            @Override public void onSeekTo(long ms){CastManager c=current();if(c!=null)c.remoteSeek(ms);}
            @Override public void onSkipToPrevious(){CastManager c=current();if(c!=null)c.remoteStep(-1);}
            @Override public void onSkipToNext(){CastManager c=current();if(c!=null)c.remoteStep(1);}
            @Override public void onStop(){CastManager c=current();if(c!=null)c.remoteStop();}
        },new Handler(Looper.getMainLooper()));
    }
    private Notification.Action action(int icon,String text,String name){
        PendingIntent target=PendingIntent.getService(this,ID,new Intent(this,CastService.class).setAction(name),
            PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Action.Builder(icon,text,target).build();
    }
    private Notification notification(boolean paused,boolean previous,boolean next){
        Intent open=new Intent(this,MainActivity.class).setAction(Intent.ACTION_MAIN)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent dashboard=PendingIntent.getActivity(this,ID,open,
            PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        transport.setSessionActivity(dashboard);
        Notification.MediaStyle style=new Notification.MediaStyle().setMediaSession(transport.getSessionToken());
        Notification.Builder status=new Notification.Builder(this,CHANNEL)
            .setSmallIcon(android.R.drawable.ic_media_play).setContentTitle("正在投屏")
            .setContentText("拾映正在保持与电视的连接").setShowWhen(false)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setOngoing(true).setOnlyAlertOnce(true)
            .setContentIntent(dashboard).setCategory(Notification.CATEGORY_TRANSPORT);
        if(Build.VERSION.SDK_INT<33){
            if(previous)status.addAction(action(android.R.drawable.ic_media_previous,"上一集","previous"));
            status.addAction(paused?action(android.R.drawable.ic_media_play,"播放","play"):
                action(android.R.drawable.ic_media_pause,"暂停","pause"));
            if(next)status.addAction(action(android.R.drawable.ic_media_next,"下一集","next"));
            int stop=1+(previous?1:0)+(next?1:0);
            style.setShowActionsInCompactView(stop>1?new int[]{0,1,2}:new int[]{0,1});
        }
        return status.addAction(action(android.R.drawable.ic_menu_close_clear_cancel,"结束投屏","stop"))
            .setStyle(style).build();
    }
    @Override public int onStartCommand(Intent intent,int flags,int id){
        starting=false;
        CastManager cast=owner;
        if(cast==null||!cast.active()){stopSelf(id);return START_NOT_STICKY;}
        if(intent!=null&&"stop".equals(intent.getAction())){
            cast.remoteStop();stopSelf(id);return START_NOT_STICKY;
        }
        if(intent!=null&&intent.getAction()!=null){
            if(service==this){
                switch(intent.getAction()){
                    case "play":cast.remotePlay(true);break;
                    case "pause":cast.remotePlay(false);break;
                    case "previous":cast.remoteStep(-1);break;
                    case "next":cast.remoteStep(1);break;
                }
            }
            return START_NOT_STICKY;
        }
        Notification status=notification(false,false,false);
        try{
            if(Build.VERSION.SDK_INT>=29)startForeground(ID,status,ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
                |ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(ID,status);
        }catch(RuntimeException denied){owner=null;cast.serviceDenied();stopSelf(id);return START_NOT_STICKY;}
        service=this;cast.updateService();
        return START_NOT_STICKY;
    }
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public void onDestroy(){
        power(false);
        transport.setCallback(null);transport.release();
        if(service==this){service=null;owner=null;}
        super.onDestroy();
    }
}
