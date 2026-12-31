package online.vtuder.vcapture;

import java.util.Locale;

/** Clocked at encoder output, independent of playback requests and client clocks. */
final class LanStats {
    private static final class Bucket {int video,audio,updates,bytes;long gap,soundGap;}
    private final Bucket[] bins=new Bucket[11];
    private long base,prevV,prevA,second;
    private int goal,rate,width,height,source=-1;
    private Object pick;
    private int windows,slow;
    volatile String studio="";
    private String line="準備中";
    private static final String[] NAMES={"待機","動画","画面","STUDIO","iPhone","USB","Android受信","ゲーム"};
    static long now(){return System.nanoTime()/1000000L;}
    synchronized void configure(int w,int h,int fps,int sampleRate,long time){
        width=w;height=h;goal=fps;rate=sampleRate;reset(time);
    }
    private void reset(long time){
        base=prevV=prevA=time;second=0;bins[0]=new Bucket();line="計測中（10 秒で判定）";
    }
    synchronized void input(int kind,Object selection,boolean fresh,long time){
        if(kind!=source || selection!=pick){
            source=kind;pick=selection;studio="";
            if(goal>0)reset(time);
        }
        if(goal>0 && fresh)advance(time).updates++;
    }
    synchronized void sample(boolean video,int bytes,long time){
        Bucket b=advance(time);
        if(video){b.video++;b.gap=Math.max(b.gap,time-prevV);prevV=time;}
        else{b.audio++;b.soundGap=Math.max(b.soundGap,time-prevA);prevA=time;}
        b.bytes+=bytes;
    }
    private Bucket advance(long time){
        long sec=Math.max(second,(time-base)/1000);
        if(sec-second>12)second=sec-12;
        while(second<sec){
            Bucket b=bins[(int)(second%11)];
            long end=base+1000*(second+1);
            if(b!=null){b.gap=Math.max(b.gap,end-prevV);b.soundGap=Math.max(b.soundGap,end-prevA);}
            second++;
            bins[(int)(second%11)]=new Bucket();
            if(second>=10 && second==sec)evaluate();
        }
        return bins[(int)(second%11)];
    }
    private void evaluate(){
        int v=0,a=0,in=0;long bytes=0,gap=0,sound=0;
        for(long i=second-10;i<second;i++){
            Bucket b=bins[(int)(i%11)];
            v+=b.video;a+=b.audio;in+=b.updates;bytes+=b.bytes;
            gap=Math.max(gap,b.gap);sound=Math.max(sound,b.soundGap);
        }
        int audio=(int)Math.round(a*10240.0/rate);
        boolean late=v<goal*9 || audio<90 || gap>Math.max(250,3000/goal) || sound>300;
        boolean sparse=in<goal*8;
        String result=source==0?"待機中・素材に切り替えてください":late?"生成に遅れあり・解像度や fps を下げて再確認":
            sparse?"出力安定・入力の更新が少なめ":"設定ペースを維持";
        if(source>0){windows++;if(late)slow++;}
        line=String.format(Locale.US,"%s\n出力 %.1f / %d fps　入力更新 %.1f fps\nAAC %d%%　最大間隔 映像 %d / 音声 %d ms\n映像＋音声 %d kbps（直近10秒）",
            result,v/10.,goal,in/10.,audio,gap,sound,Math.round(bytes*.0008));
    }
    synchronized String report(long time){
        if(goal==0)return "エンコーダー準備中";
        advance(time);
        return (source<0?"準備":NAMES[source])+"  "+width+" × "+height+"  "+second+" 秒\n"+line+
            (source==3 && !studio.isEmpty()?"\nSTUDIO "+studio:"")+
            (windows==0?"":"\n遅れを検出した判定 "+slow+" / "+windows+" 回");
    }
}
