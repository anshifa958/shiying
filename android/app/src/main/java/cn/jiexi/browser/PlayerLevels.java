package cn.jiexi.browser;

import android.content.Context;
import android.media.AudioManager;
import android.os.Build;
import android.provider.Settings;
import android.view.WindowManager;
import org.json.JSONObject;

/** Same gesture scale and window-only brightness as QingYing's PlayerLevels. */
final class PlayerLevels {
    private static final int MUSIC=AudioManager.STREAM_MUSIC;
    private final MainActivity owner;
    private final AudioManager audio;
    private boolean visible,light;
    private int gesture,low,high,requested;
    private float original=-2,level,previous;

    PlayerLevels(MainActivity activity){
        owner=activity;
        audio=(AudioManager)owner.getSystemService(Context.AUDIO_SERVICE);
    }

    private static float clamp(float value){return Math.max(0,Math.min(1,value));}

    private float beginVolume(){
        if(audio==null||audio.isVolumeFixed())throw new IllegalStateException();
        low=Build.VERSION.SDK_INT>=28?audio.getStreamMinVolume(MUSIC):0;
        high=audio.getStreamMaxVolume(MUSIC);
        if(high<=low)throw new IllegalStateException();
        requested=audio.getStreamVolume(MUSIC);
        return clamp((requested-low)/(float)(high-low));
    }
    private int slideVolume(){
        // A device may cap the requested volume. Show its actual value without retrying each frame.
        int target=low+Math.round(level*(high-low));
        if(requested!=target){
            requested=target;
            audio.setStreamVolume(MUSIC,target,0);
        }
        return Math.round(100*clamp((audio.getStreamVolume(MUSIC)-low)/(float)(high-low)));
    }
    private void update(int id,boolean brightness,int percent){
        owner.run("window.systemLevel&&window.systemLevel("+id+","+brightness+","+percent+")");
    }
    void resume(){visible=true;}
    void pause(){visible=false;restore();}
    void restore(){
        gesture=0;
        if(original< -1)return;
        WindowManager.LayoutParams attrs=owner.getWindow().getAttributes();
        attrs.screenBrightness=original;
        owner.getWindow().setAttributes(attrs);
        original=-2;
    }
    void handle(JSONObject message){
        String cmd=message.optString("cmd");
        if(cmd.equals("levelRestore")){restore();return;}
        if(!visible)return;
        int id=message.optInt("id");
        boolean brightness="light".equals(message.optString("url"));
        float value=(float)message.optDouble("body",0);
        if(!Float.isFinite(value))return;
        try{
            switch(cmd){
            case "levelStart":
                light=brightness;
                previous=0;
                if(light){
                    float current=owner.getWindow().getAttributes().screenBrightness;
                    if(current<0)current=Settings.System.getInt(owner.getContentResolver(),
                        Settings.System.SCREEN_BRIGHTNESS,128)/255f;
                    level=clamp(current);
                }else level=beginVolume();
                gesture=id;
                return;
            case "levelMove":
                if(id<=0||gesture!=id||light!=brightness)return;
                level=clamp(level+(value-previous)*1.6f);
                previous=value;
                if(light){
                    WindowManager.LayoutParams attrs=owner.getWindow().getAttributes();
                    if(original< -1)original=attrs.screenBrightness;
                    attrs.screenBrightness=Math.max(.025f,level);
                    owner.getWindow().setAttributes(attrs);
                    update(id,true,Math.round(attrs.screenBrightness*100));
                }else{
                    update(id,false,slideVolume());
                }
                return;
            case "levelEnd":
                if(id==gesture)gesture=0;
            }
        }catch(RuntimeException denied){
            gesture=0;
            update(id,brightness,-1);
        }
    }
}
