package online.vtuder.vcapture;

/** Main-thread commands and the render/audio threads share this per-projection state. */
final class ScreenPause {
    static final String FUN="今通知を開いてます、見られて困るエロイプのお誘いとかあるかもしれないので見せられないよ！";
    static final String SHORT="通知を確認しています。少々お待ちください。";
    final String message;
    final int mask;
    final boolean arrival,panel;
    static final int DELAY_MS=750;
    private volatile int epoch;
    private volatile String reason="";
    int epoch(){return epoch;}
    boolean delayed(){return arrival || panel;}
    synchronized void detect(boolean shade){
        if(shade?!panel:!arrival)return;
        reason=shade?"システム表示を検知":"通知を検知";
        hide();
    }
    // PCM is delayed before microphone mixing. No pre-hide samples survive a state change.
    private short[] pcm;
    private int pos,audioEpoch=-1;
    void audio(short[] data,int n,int rate){
        int tag=epoch;
        if(hidden()){pcm=null;java.util.Arrays.fill(data,0,n,(short)0);return;}
        if(!delayed())return;
        int count=rate*2*DELAY_MS/1000;
        if(pcm==null || tag!=audioEpoch || pcm.length!=count){
            pcm=new short[count];pos=0;audioEpoch=tag;
        }
        for(int i=0;i<n;i++){
            short original=data[i];data[i]=pcm[pos];pcm[pos]=original;
            if(++pos==count)pos=0;
        }
        if(tag!=epoch || hidden())java.util.Arrays.fill(data,0,n,(short)0);
    }
    final String id=java.util.UUID.randomUUID().toString();
    volatile boolean checking;
    private volatile boolean submitted;
    synchronized void submitted(){if(hidden && !checking)submitted=true;}
    boolean confirmed(){return hidden && submitted;}
    private volatile boolean hidden;
    private volatile long until;
    private int generation;
    ScreenPause(boolean fun,int mask){this(fun,mask,false,false);}
    ScreenPause(boolean fun,int mask,boolean arrival,boolean panel){
        this.arrival=arrival;this.panel=panel;
        message=fun?FUN:SHORT;
        this.mask=mask==25 || mask==40?mask:0;
    }
    boolean hidden(){return hidden || checking;}
    boolean resuming(){return until!=0;}
    synchronized void hide(){hidden=true;until=0;generation++;epoch++;}
    synchronized int request(long now){
        if(!hidden || until!=0)return -1;
        until=now+5000;
        return ++generation;
    }
    synchronized boolean finish(int token,long now){
        if(generation!=token || until==0 || now<until)return false;
        submitted=false;reason="";epoch++;hidden=false;until=0;return true;
    }
    String action(){return resuming()?"再開取消":hidden?"5秒後に戻す":"映像を隠す";}
    String status(){return resuming()?"再開待ち・通知欄を閉じてください":hidden?(submitted?(reason.isEmpty()?"":reason+"・")+"映像・端末音を停止中":"非表示に切替中"):mask!=0?"上部 "+mask+"% 非表示":delayed()?"画面共有中・自動遮蔽 ON":"画面共有中";}
}
