package cn.jiexi.browser;

/** Only matching, recent TV samples may confirm an ending or a stall. */
final class CastProgress {
    enum Result { CONTINUE, END, STOP, STALL }
    int duration,position,misses;
    boolean paused,playing;
    private int last=-1;
    private long since,previous=-1,tailAt=-1,finalFrameAt=-1;
    private boolean reported;
    private String lastState="";

    CastProgress(int duration,int position){
        this.duration=Math.max(0,duration);
        this.position=Math.max(0,position);
    }
    void gap(){tailAt=finalFrameAt=previous=-1;last=-1;}
    void unavailable(){gap();misses++;}
    boolean needsPower(){return !paused&&misses<4;}
    static boolean stopped(String state){
        return "STOPPED".equals(state)||"NO_MEDIA_PRESENT".equals(state);
    }
    private boolean atTail(int seconds){
        return seconds>0&&duration>0&&seconds>=duration-Math.min(5,duration*.2)&&seconds<=duration+1;
    }
    Result observe(String state,Renderer.Position p,long now){
        misses=0;
        if(previous<0||now-previous>5500)gap();
        boolean recent=previous>=0;
        previous=now;
        if(tailAt>=0&&now-tailAt>5500)tailAt=-1;
        if(stopped(state)){
            if(!playing)return Result.CONTINUE;
            // Some receivers only report the final timestamp together with STOPPED.
            boolean finalSample=recent&&p.matches&&atTail(p.seconds)&&position>=duration-10&&position<=duration+1;
            boolean complete=!paused&&(tailAt>=0||finalSample);
            gap();
            return complete?Result.END:Result.STOP;
        }
        boolean moving="PLAYING".equals(state);
        if(moving)playing=true;
        paused=state.startsWith("PAUSED");
        if(p.duration>0&&p.matches)duration=p.duration;
        boolean nearEnd=moving&&p.matches&&atTail(p.seconds);
        // Receivers may reset the clock or briefly enter TRANSITIONING before STOPPED.
        // Never extend the evidence window with these transient samples.
        boolean transientEnd=tailAt>=0&&!paused&&(moving||"TRANSITIONING".equals(state))&&
            (p.seconds<=0||atTail(p.seconds));
        if(nearEnd)tailAt=now;
        else if(!transientEnd)tailAt=-1;
        if(p.seconds>=0&&!(transientEnd&&p.seconds==0))position=p.seconds;
        // A few receivers remain PLAYING on the final frame indefinitely.
        if(nearEnd&&p.seconds>=duration-1){
            if(finalFrameAt<0)finalFrameAt=now;
            else if(now-finalFrameAt>=3500){gap();return Result.END;}
        }else finalFrameAt=-1;
        if(!p.matches||p.seconds<0||nearEnd||(!moving&&!"TRANSITIONING".equals(state))){
            last=-1;
        }else if(last!=position||!lastState.equals(state)){
            last=position;lastState=state;since=now;reported=false;
        }else if(!reported&&now-since>=(moving?9000:15000)){
            reported=true;
            return Result.STALL;
        }
        return Result.CONTINUE;
    }
}
