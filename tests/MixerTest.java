package online.vtuder.vcapture;
import java.util.Arrays;
import static online.vtuder.vcapture.SourceSwitch.*;

public class MixerTest {
    static void check(boolean good,String msg){if(!good)throw new AssertionError(msg);}
    static short[] render(Commentary m,int s,int l,int r,int voice,int rate){
        short[] pair=new short[2048],mic=new short[1024];
        for(int i=0;i<1024;i++){pair[i*2]=(short)l;pair[i*2+1]=(short)r;}
        Arrays.fill(mic,(short)voice);
        m.mix(pair,mic,1024,rate,s);
        return pair;
    }
    static void run(int rate)throws Exception{
        Commentary m=new Commentary(true);m.music=100;m.duck=false;
        m.mic.attach(()->new LiveMic.Source(){
            public int read(short[] a)throws Exception{Thread.sleep(3);Arrays.fill(a,(short)4000);return a.length;}
            public void close(){}
        });
        try{
            MicTest.await(m.mic,LiveMic.State.ON);
            Commentary.Meters p=m.meters;
            m.voice=150;m.setLevel(GAME,25);m.master=50;
            short[] a=render(m,GAME,8000,-4000,4000,rate);
            check(a[0]==4000 && a[1]==2500,"stereo and master");
            check(p.mic==6000 && p.input==2000 && p.output==4000,"post-fader levels");
            check(m.inputPeak==8000 && m.peak==4000,"raw signal preserved");
            check(p.fresh(p.sampled+1000) && !p.fresh(p.sampled+500000000),"stale timeout");
            m.master=100;
            check(render(m,VIDEO,8000,8000,4000,rate)[0]==14000,"video");
            m.setLevel(HOLD,0);
            check(render(m,HOLD,8000,8000,4000,rate)[0]==6000 && p.input==0,"standby");
            check(render(m,GAME,8000,8000,4000,rate)[0]==8000 && p.input==2000,"restore game");
            m.master=0;
            check(render(m,GAME,8000,8000,4000,rate)[0]==0 && p.output==0 && p.mic>0,"master mute");
            m.master=100;m.voice=200;m.setLevel(GAME,100);
            a=render(m,GAME,-32768,-32768,-32768,rate);
            check(a[0]<-28000 && a[0]>-32768 && p.output==-a[0] && p.mic==65536 && p.limitedUntil>p.sampled,"limiter");
            m.mic.mute(true);check(render(m,GAME,500,500,30000,rate)[0]==500 && p.mic==0,"mic mute");
            m.mic.mute(false);m.duck=true;m.voice=100;
            for(int k=0;k<65;k++)render(m,GAME,10000,10000,2000,rate);
            check(p.ducking && Math.abs(p.input-3000)<=1,"ducking");
            m.duck=false;
            for(int k=0;k<120;k++)render(m,GAME,10000,10000,0,rate);
            check(!p.ducking && p.input>9990,"restore after duck");
            m.voice=0;m.setLevel(-1,45);
            check(render(m,-1,2000,2000,2000,rate)[0]==900 && p.mic==0,"ordinary input");
            System.out.println("PASS "+rate+" Hz, independent levels, stereo, peak, decay, limiter, mute, duck, source changes");
        }finally{m.mic.close();}
    }
    public static void main(String[] a)throws Exception{run(44100);run(48000);}
}
