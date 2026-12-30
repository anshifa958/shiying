package cn.jiexi.browser;

import android.annotation.SuppressLint;
import android.content.*;
import android.graphics.*;
import android.os.BatteryManager;
import android.util.TypedValue;
import android.view.Gravity;
import android.widget.TextView;

/** Visible alongside the Android fullscreen exit control. */
@SuppressLint("ViewConstructor")
final class BatteryBadge extends TextView {
    private final float density;
    private final Paint ink=new Paint(Paint.ANTI_ALIAS_FLAG);
    private int percent=-1;
    private boolean listening;
    private final BroadcastReceiver receiver=new BroadcastReceiver(){
        @Override public void onReceive(Context context,Intent intent){
            int level=intent.getIntExtra(BatteryManager.EXTRA_LEVEL,-1);
            int scale=intent.getIntExtra(BatteryManager.EXTRA_SCALE,-1);
            int value=scale>0&&level>=0&&level<=scale&&intent.getBooleanExtra(BatteryManager.EXTRA_PRESENT,true)
                    ?Math.round(100f*level/scale):-1;
            if(value==percent)return;
            percent=value;
            setAlpha(value<0?0f:1f);
            setText(value<0?"":value+"%");
            setContentDescription(value<0?null:"电池电量 "+value+"%");
            invalidate();
        }
    };

    BatteryBadge(Context context){
        super(context);
        setAlpha(0f);
        density=getResources().getDisplayMetrics().density;
        setPadding(Math.round(35*density),0,Math.round(8*density),0);
        android.graphics.drawable.GradientDrawable bg=new android.graphics.drawable.GradientDrawable();
        bg.setCornerRadius(14*density);
        bg.setColor(0xc910141e);
        setBackground(bg);
        setGravity(Gravity.LEFT|Gravity.CENTER_VERTICAL);
        setTextSize(TypedValue.COMPLEX_UNIT_SP,12);
        setTextColor(Color.WHITE);
        setSingleLine();
        setIncludeFontPadding(false);
        setShadowLayer(3,0,1,0xb0000000);
        ink.setColor(Color.WHITE);
    }

    @Override public void onVisibilityAggregated(boolean visible){
        super.onVisibilityAggregated(visible);
        listen(visible);
    }

    @Override protected void onDetachedFromWindow(){
        listen(false);
        super.onDetachedFromWindow();
    }

    private void listen(boolean visible){
        if(visible==listening)return;
        // The sticky system broadcast supplies the current value on each reveal.
        if(visible)getContext().registerReceiver(receiver,new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        else getContext().unregisterReceiver(receiver);
        listening=visible;
    }

    @Override protected void onDraw(Canvas canvas){
        if(percent<0)return;
        super.onDraw(canvas);
        canvas.save();
        canvas.translate(8*density,getHeight()/2f);
        canvas.scale(density,density);
        ink.setStyle(Paint.Style.STROKE);
        ink.setStrokeWidth(1.3f);
        canvas.drawRoundRect(1,-5,19,5,2,2,ink);
        ink.setStyle(Paint.Style.FILL);
        canvas.drawRoundRect(20.5f,-2,22,2,.75f,.75f,ink);
        if(percent>0)canvas.drawRoundRect(2.5f,-3.5f,2.5f+15*percent/100f,3.5f,1,1,ink);
        canvas.restore();
    }
}
