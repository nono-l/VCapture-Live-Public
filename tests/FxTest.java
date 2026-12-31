package online.vtuder.vcapture;

import java.util.*;

/** Off-device checks of the effector: order, tuning, level, latency, tails, saving and cost. */
public final class FxTest {
    static final int R=48000;
    static void ok(boolean v,String s){if(!v)throw new AssertionError(s);System.out.println("ok  "+s);}
    static float[] tone(double hz,double level,int n){float[] x=new float[n];for(int i=0;i<n;i++)x[i]=(float)(level*Math.sin(2*Math.PI*hz*i/R));return x;}
    /** Something like a plucked string: falling harmonics. */
    static float[] string(double hz,int n){float[] x=new float[n];for(int i=0;i<n;i++)for(int h=1;h<7;h++)x[i]+=(float)(.25/h*Math.sin(2*Math.PI*hz*h*i/R+h));return x;}
    static FxEngine engine(FxChain c){FxEngine e=new FxEngine(R);e.set(c,true,null);return e;}
    static float[] run(FxEngine e,float[] in,int block){
        float[] out=new float[in.length],b=new float[block];
        for(int i=0;i<in.length;i+=block){int n=Math.min(block,in.length-i);System.arraycopy(in,i,b,0,n);e.process(b,n);System.arraycopy(b,0,out,i,n);}
        return out;
    }
    static float[] run(FxChain c,float[] in){return run(engine(c),in,96);}
    static double rms(float[] x,int from,int to){double s=0;for(int i=from;i<to;i++)s+=x[i]*x[i];return Math.sqrt(s/(to-from));}
    static double db(double a,double b){return 20*Math.log10(a/b);}
    /** Level of one frequency, with a Hann window. */
    static double at(float[] x,int from,double hz){double c=0,s=0;int n=x.length-from;for(int i=0;i<n;i++){double w=1-Math.cos(2*Math.PI*i/n),p=2*Math.PI*hz*i/R;c+=x[from+i]*w*Math.cos(p);s+=x[from+i]*w*Math.sin(p);}return 2*Math.hypot(c,s)/n;}
    static double pitch(float[] x,int from,double lo,double hi){double best=0,hz=0;for(double f=lo;f<hi;f*=1.0006){double v=at(x,from,f);if(v>best){best=v;hz=f;}}return hz;}
    static double cents(double a,double b){return 1200*Math.log(a/b)/Math.log(2);}
    static float peak(float[] x){float p=0;for(float v:x)p=Math.max(p,Math.abs(v));return p;}

    public static void main(String[] a){
        // Empty list and switched-off effects.
        float[] in=string(110,R);
        ok(Math.abs(db(rms(run(FxChain.EMPTY,in),R/2,R),rms(in,R/2,R)))<.05,"empty list keeps the level");
        FxEngine off=new FxEngine(R);off.set(FxChain.preset(1),false,null);
        ok(Arrays.equals(Arrays.copyOfRange(run(off,in,96),R/2,R),Arrays.copyOfRange(in,R/2,R)),"OFF passes the input unchanged");
        // Top to bottom.
        FxChain first=FxChain.EMPTY.add("gain","音量",-24).add("limiter","シーリング",-12),swapped=first.move(first.slots.get(1).id,-1);
        float[] loud=tone(200,.9,R);
        double x=rms(run(first,loud),R/2,R),y=rms(run(swapped,loud),R/2,R);
        ok(db(x,y)>8,"the order changes the sound: "+Math.round(db(x,y))+" dB");
        // Every kind, defaults and extremes, any block size.
        Random r=new Random(3);
        for(FxChain.Kind k:FxChain.KINDS){
            for(int v=0;v<4;v++){
                FxChain c=FxChain.EMPTY.add(k.id);int id=c.slots.get(0).id;
                for(int i=0;v>0 && i<k.params.length;i++)c=c.set(id,i,v==1?k.params[i].min:v==2?k.params[i].max:k.params[i].min+r.nextFloat()*(k.params[i].max-k.params[i].min));
                float[] o=run(engine(c),loud,v==3?37:480);
                for(float f:o)if(!(Math.abs(f)<=.8914f))throw new AssertionError(k.id+" variant "+v+": "+f);
            }
        }
        System.out.println("ok  "+FxChain.KINDS.length+" kinds stay finite and below -1 dB at every extreme");
        FxEngine bad=engine(FxChain.preset(6));float[] nan=new float[960];Arrays.fill(nan,Float.NaN);bad.process(nan,960);
        ok(rms(run(bad,in,96),R/2,R)>.01,"recovers after broken input");
        // Bass.
        for(double hz:new double[]{30.87,41.2,55,98}){
            float[] s=tone(hz,.1,2*R),o=run(FxChain.preset(0),s);double g=db(at(o,R,hz),at(s,R,hz)),mid=db(at(run(FxChain.preset(0),tone(400,.1,2*R)),R,400),.1);
            ok(g-mid>-3.5,"bass preset keeps "+hz+" Hz: "+String.format("%.1f dB against 400 Hz",g-mid));
        }
        ok(engine(FxChain.preset(0)).latencyMs()<3,"bass preset delay "+engine(FxChain.preset(0)).latencyMs()+" ms");
        for(double hz:new double[]{41.2,55,73.42,98,196})for(int semi:new int[]{-12,7,12}){
            double want=hz*Math.pow(2,semi/12.);float[] o=run(FxChain.EMPTY.add("pitch","半音",semi),string(hz,3*R));
            double got=pitch(o,R,want*.94,want*1.06);
            if(Math.abs(cents(got,want))>12)throw new AssertionError("pitch "+hz+" "+semi+" -> "+got+" want "+want);
            double drift=rms(o,R,2*R)/rms(string(hz,R),0,R);if(drift<.5 || drift>1.5)throw new AssertionError("pitch level "+hz+" "+semi+" "+drift);
        }
        System.out.println("ok  pitch shift within 12 cents from a low E up");
        for(double hz:new double[]{43,57,112,225}){
            double note=440*Math.pow(2,Math.round(12*Math.log(hz/440)/Math.log(2))/12.);
            float[] o=run(FxChain.EMPTY.add("autotune","スケール",0,"吸いつき",1,"速さ",1),string(hz,3*R));double got=pitch(o,R,note*.95,note*1.05);
            ok(Math.abs(cents(got,note))<12,"key snap "+hz+" -> "+String.format("%.1f (note %.1f)",got,note));
        }
        // Tails, and no leftover after switching off and on.
        float[] click=new float[2*R];click[R/10]=.8f;
        FxChain echo=FxChain.EMPTY.add("delay","タイム",300,"揺れの深さ",0);float[] o=run(echo,click);int hit=R/10+R*3/10;
        ok(peak(Arrays.copyOfRange(o,hit-200,hit+200))>.05,"delay repeats after 300 ms");
        FxChain hall=FxChain.EMPTY.add("reverb","長さ",2);o=run(hall,string(110,R/2));FxEngine e=engine(hall);
        float[] burst=Arrays.copyOf(string(110,R/2),R);ok(rms(run(e,burst,96),R*6/10,R*7/10)>.002,"reverb tail");
        int id=hall.slots.get(0).id;e.set(hall.enable(id,false),true,null);run(e,new float[960],96);e.set(hall,true,null);
        ok(peak(run(e,new float[R/2],96))<1e-6,"no old tail after switching on again");
        // Room and feedback.
        Random q=new Random(5);float[] hum=new float[4*R];for(int i=0;i<hum.length;i++)hum[i]=(float)(q.nextGaussian()*.01);
        FxEngine.RoomStudy study=new FxEngine.RoomStudy(R);study.add(hum,hum.length);
        FxEngine quiet=new FxEngine(R);quiet.set(FxChain.EMPTY.add("room"),true,study.result());double cut=db(rms(run(quiet,hum,96),R,2*R),rms(hum,R,2*R));
        ok(cut<-8,"learned room noise "+Math.round(cut)+" dB");
        float[] ring=tone(2500,.3,4*R);cut=db(rms(run(FxChain.EMPTY.add("howl","速さ",1,"深さ",1),ring),3*R,4*R),rms(ring,3*R,4*R));
        ok(cut<-10,"feedback tone "+Math.round(cut)+" dB");
        // Saving.
        for(int i=0;i<FxChain.PRESETS.length;i++){FxChain c=FxChain.preset(i);if(!FxChain.decode(c.encode()).encode().equals(c.encode()))throw new AssertionError("save "+i);}
        FxChain t=FxChain.preset(2);t=t.enable(t.slots.get(1).id,false);ok(FxChain.decode(t.encode()).encode().equals(t.encode()),"save and load");
        ok(FxChain.decode("fx1|nope,1,2|gain,1,9999|gate,1,x,NaN").encode().startsWith("fx1|gain,1,24.0|gate,1,-36.0"),"damaged save is limited");
        FxChain full=FxChain.EMPTY;for(int i=0;i<30;i++)full=full.add("gain");ok(full.slots.size()==FxChain.LIMIT,"list limit");
        // The broadcast at 44.1 kHz.
        FxEngine.Rate rate=new FxEngine.Rate(R,44100);short[] block=new short[256],part=new short[512];float[] made=new float[44100];int count=0;
        for(int i=0;i+256<=R;i+=256){for(int j=0;j<256;j++)block[j]=(short)(8000*Math.sin(2*Math.PI*441*(i+j)/R));int n=rate.run(block,256,part);for(int j=0;j<n && count<made.length;j++)made[count++]=part[j];}
        ok(Math.abs(count-44100.*(R/256*256)/R)<3,"44.1 kHz sample count");double worst=0;
        for(int i=110;i<count-101;i++)worst=Math.max(worst,Math.abs(made[i]-made[i-100]));ok(worst<30,"44.1 kHz tone is clean");
        // Backing is kept while an instrument plays.
        for(boolean usb:new boolean[]{false,true}){
            Commentary mix=new Commentary(true);mix.instrument=()->usb;mix.mic.attach(()->new LiveMic.Source(){public int read(short[] b){Arrays.fill(b,(short)9000);return b.length;}public void close(){}});
            for(int i=0;i<500 && !mix.mic.sending();i++)try{Thread.sleep(2);}catch(InterruptedException z){}
            short[] mic=new short[480],bed=new short[960],bgm=new short[960];Arrays.fill(mic,(short)9000);mix.bgmVolume=100;
            for(int i=0;i<200;i++){Arrays.fill(bed,(short)0);Arrays.fill(bgm,(short)5000);mix.mix(bed,mic,480,R,-1,bgm);}
            int back=bed[900]-9000;mix.mic.close();ok(usb?back>4800:back<1700,(usb?"instrument leaves the backing at ":"voice lowers the backing to ")+back);
        }
        // Cost of a heavy list.
        FxChain heavy=FxChain.preset(6).add("pitch","半音",-12).add("autotune").add("delay").add("howl");FxEngine h=engine(heavy);float[] ten=new float[10*R];for(int i=0;i<ten.length;i++)ten[i]=(float)(.2*Math.sin(i*.0057)+.01*q.nextGaussian());
        run(h,ten,96);long from=System.nanoTime();run(h,ten,96);double load=(System.nanoTime()-from)/1e9/10;
        ok(load<.25,"heavy list uses "+Math.round(load*1000)/10.+"% of one core here");
        System.out.println("PASS");
    }
}
