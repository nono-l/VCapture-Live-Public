package online.vtuder.vcapture;

/** A held texture must never be sampled before its ENTIRE quarantine has elapsed. */
final class FrameDelay {
    private final long[] times;
    private int next,used;
    final int slots;
    FrameDelay(int fps){
        slots=Math.max(3,(Math.min(60,fps)*ScreenPause.DELAY_MS+999)/1000+3);
        times=new long[slots];
    }
    void reset(){next=used=0;}
    int index(){return next;}
    int push(long now){
        times[next]=now;next=(next+1)%slots;
        if(used<slots)used++;
        for(int k=1;k<=used;k++){
            int i=(next+slots-k)%slots;
            if(now-times[i]>=ScreenPause.DELAY_MS)return i;
        }
        return -1;
    }
}
