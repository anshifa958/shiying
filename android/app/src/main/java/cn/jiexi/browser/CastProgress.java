package cn.jiexi.browser;

/** Only matching, recent TV samples may confirm an ending or a stall. */
final class CastProgress {
    enum Result { CONTINUE, END, STOP, STALL }
    int duration,position,misses;
    boolean paused,playing;
    private int last=-1;
    private long since,previous=-1;
    private boolean nearEnd,reported;
    private String lastState="";

    CastProgress(int duration,int position){
        this.duration=Math.max(0,duration);
        this.position=Math.max(0,position);
    }
    void gap(){nearEnd=false;last=-1;previous=-1;}
    void unavailable(){gap();misses++;}
    boolean needsPower(){return !paused&&misses<4;}
    Result observe(String state,Renderer.Position p,long now){
        misses=0;
        if(previous<0||now-previous>5500)gap();
        previous=now;
        if("STOPPED".equals(state)||"NO_MEDIA_PRESENT".equals(state)){
            if(!playing)return Result.CONTINUE;
            boolean complete=nearEnd&&!paused;
            gap();
            return complete?Result.END:Result.STOP;
        }
        boolean moving="PLAYING".equals(state);
        if(moving)playing=true;
        paused=state.startsWith("PAUSED");
        if(p.duration>0&&p.matches)duration=p.duration;
        if(p.seconds>=0)position=p.seconds;
        nearEnd=moving&&p.matches&&p.seconds>0&&duration>0&&
            p.seconds>=duration-Math.min(5,duration*.2)&&p.seconds<=duration+1;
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
