package online.vtuder.vcapture;

import java.util.*;

/**
 * Runs an FxChain on mono floating-point audio, top to bottom. set() may be called from any thread and does the
 * slow preparation there. process() belongs to one audio thread, takes blocks of any size and does not allocate.
 */
final class FxEngine {
    static final int FFT=1024,HOP=512,BINS=FFT/2+1;
    final int rate;
    private static final class Plan {FxChain chain;Node[] nodes;float[] room;boolean on;}
    private volatile Plan wanted=new Plan();
    private Plan current;
    private Map<String,Node> pool=new HashMap<>();
    private final Limiter safety;
    private float fade=1;
    volatile float inputPeak,outputPeak;
    private volatile int latency;

    FxEngine(int rate){this.rate=rate;safety=new Limiter();safety.set(-1,1,50,0,1);wanted.nodes=new Node[0];wanted.chain=FxChain.EMPTY;}
    /** Delay added by the list itself, in milliseconds. */
    float latencyMs(){return latency*1000f/rate;}
    synchronized void set(FxChain chain,boolean on,float[] room){
        Plan p=new Plan();p.chain=chain;p.on=on;p.room=room;p.nodes=new Node[chain.slots.size()];
        Map<String,Node> next=new HashMap<>();int delay=Math.round(rate*.001f);
        for(int i=0;i<p.nodes.length;i++){
            FxChain.Slot s=chain.slots.get(i);Impulse impulse=s.type().id.equals("reverb")?Impulse.of(rate,s.get("長さ"),s.get("サイズ")):null;
            String key=s.id+":"+s.kind+(impulse==null?"":":"+impulse.parts);
            Node n=pool.get(key);if(n==null)n=create(s.type().id,impulse);
            n.impulse=impulse;next.put(key,n);p.nodes[i]=n;
            if(s.on)delay+=n.delay(s);
        }
        pool=next;latency=on?delay:0;wanted=p;
    }
    void process(float[] x,int n){
        Plan p=wanted;float peak=0;
        for(int i=0;i<n;i++){float a=Math.abs(x[i]);if(!(a<8))x[i]=a=0;peak=Math.max(peak,a);}
        inputPeak=Math.max(peak,inputPeak*.96f);
        if(p!=current)change(p);
        if(p.on){
            for(int i=0;i<p.nodes.length;i++)if(p.chain.slots.get(i).on){Node step=p.nodes[i];step.range.run(step,x,n);}
            safety.run(x,n);
        }
        float out=0;
        for(int i=0;i<n;i++){
            if(fade<1){fade=Math.min(1,fade+200f/rate);x[i]*=fade;}
            out=Math.max(out,Math.abs(x[i]));
        }
        outputPeak=Math.max(out,outputPeak*.96f);
    }
    private void change(Plan p){
        boolean moved=current==null || current.on!=p.on || current.nodes.length!=p.nodes.length;
        for(int i=0;i<p.nodes.length;i++){
            FxChain.Slot s=p.chain.slots.get(i);Node n=p.nodes[i];
            boolean live=p.on && s.on;
            if(!live && n.used){n.reset();n.range.reset();}
            n.used=live;
            if(!moved)moved=current.nodes[i]!=n || current.chain.slots.get(i).on!=s.on;
            n.room=p.room;n.set(s);
            if(n.range.set(s,n.late()?n.delay(s):0) && live)moved=true;
        }
        if(!p.on)safety.reset();
        // Changing the order cannot be continuous. A 5 ms rise avoids a click.
        if(moved && current!=null)fade=0;
        current=p;
    }
    private static float db(float v){return (float)Math.pow(10,v/20);}
    private float pole(float ms){return (float)(1-Math.exp(-1000./(rate*Math.max(.2f,ms))));}

    private abstract class Node {
        Impulse impulse;float[] room;boolean used;final Range range=new Range();
        /** The whole output, dry part included, comes later by delay(). */
        boolean late(){return false;}
        abstract void set(FxChain.Slot s);
        abstract void run(float[] x,int n);
        void reset(){}
        int delay(FxChain.Slot s){return 0;}
    }
    private Node create(String id,Impulse impulse){
        switch(id){
            case "gain":case "phase":return new Node(){
                float target=1,g=1;
                void set(FxChain.Slot s){target=id.equals("phase")?-1:db(s.get(0));}
                void run(float[] x,int n){for(int i=0;i<n;i++){g+=(target-g)*.004f;x[i]*=g;}}
            };
            case "gate":case "upward":case "expander":return new Node(){
                final Dynamics d=new Dynamics();
                void set(FxChain.Slot s){
                    if(id.equals("gate"))d.gate(s.get(0),s.get(1),s.get(2),s.get(3),s.get(4),s.get(5));
                    else if(id.equals("upward"))d.lift(s.get(0),s.get(1),s.get(2),s.get(3),s.get(4));
                    else d.expand(s.get(0),s.get(1),s.get(2),s.get(3),s.get(4));
                }
                void run(float[] x,int n){d.run(x,n);}
                void reset(){d.reset();}
            };
            case "denoise":return new Node(){
                final Biquad high=new Biquad(),low=new Biquad();final Dynamics link=new Dynamics();boolean linked;float mix;
                void set(FxChain.Slot s){
                    float cut=s.get(0);linked=s.get(1)>=.5f;mix=s.get(3);
                    // Web Audio low/high pass Q is in dB: 0.7 dB.
                    high.pass(true,20+cut*160,1.084,rate);low.pass(false,20000-cut*7000,1.084,rate);
                    link.expand(s.get(2),1.3f+cut*1.7f,8,90,1);
                }
                void run(float[] x,int n){float[] y=copy(x,n);high.run(y,n);low.run(y,n);if(linked)link.run(y,n);blend(x,y,n,mix);}
                void reset(){high.reset();low.reset();link.reset();}
                final float[] own=new float[BLOCK];
                float[] copy(float[] x,int n){System.arraycopy(x,0,own,0,n);return own;}
            };
            case "eq3":return new Node(){
                final Biquad a=new Biquad(),b=new Biquad(),c=new Biquad();
                void set(FxChain.Slot s){a.shelf(false,s.get(0),s.get(1),rate);b.peak(s.get(2),s.get(3),s.get(4),rate);c.shelf(true,s.get(5),s.get(6),rate);}
                void run(float[] x,int n){a.run(x,n);b.run(x,n);c.run(x,n);}
                void reset(){a.reset();b.reset();c.reset();}
            };
            case "compressor":return new Node(){
                final Compressor c=new Compressor();
                void set(FxChain.Slot s){c.set(s.get(0),s.get(1),s.get(4),s.get(2),s.get(3),s.get(5),s.get(6));}
                void run(float[] x,int n){c.run(x,n);}
                void reset(){c.reset();}
            };
            case "limiter":return new Node(){
                final Limiter l=new Limiter();
                void set(FxChain.Slot s){l.set(s.get(0),s.get(1),s.get(2),s.get(3),s.get(4));}
                void run(float[] x,int n){l.run(x,n);}
                void reset(){l.reset();}
                int delay(FxChain.Slot s){return Math.round(s.get(1)*rate/1000);}
                boolean late(){return true;}
            };
            case "lowpass":case "highpass":case "notch":case "bandpass":case "peak":return new Node(){
                final Biquad[] f={new Biquad(),new Biquad(),new Biquad(),new Biquad()};int stages=1;
                void set(FxChain.Slot s){
                    boolean cut=!id.equals("bandpass") && !id.equals("peak");
                    stages=!cut?1:s.get(2)>=48?4:s.get(2)>=24?2:1;
                    for(Biquad b:f){
                        if(id.equals("peak"))b.peak(s.get(0),s.get(1),s.get(2),rate);
                        else if(id.equals("notch") || id.equals("bandpass"))b.band(id.equals("notch"),s.get(0),s.get(1),rate);
                        else b.pass(id.equals("highpass"),s.get(0),Math.pow(10,s.get(1)/20),rate);
                    }
                }
                void run(float[] x,int n){for(int i=0;i<stages;i++)f[i].run(x,n);}
                void reset(){for(Biquad b:f)b.reset();}
            };
            case "room":return new RoomNode();
            case "howl":return new Howl();
            case "reverb":return new Reverb(impulse);
            case "delay":return new Delay();
            case "offset":return new Offset();
            case "deess":return new Deess();
            case "formant":return new Formant();
            case "pitch":return new Shift();
            case "autotune":return new Autotune();
            default:throw new IllegalArgumentException(id);
        }
    }
    static final int BLOCK=4096;
    private static void blend(float[] x,float[] wet,int n,float mix){for(int i=0;i<n;i++)x[i]+=(wet[i]-x[i])*mix;}

    /** Works on a copy of the sound. A step that adds returns only what is added. */
    private abstract class Layer extends Node {
        private final float[] send=new float[BLOCK];
        final boolean adds;
        Layer(boolean adds){this.adds=adds;}
        abstract void work(float[] x,int n);
        void run(float[] x,int n){
            System.arraycopy(x,0,send,0,n);work(send,n);
            if(adds)for(int i=0;i<n;i++)x[i]+=send[i];
            else System.arraycopy(send,0,x,0,n);
        }
    }
    /**
     * Gives a step only the chosen range. Fourth-order Linkwitz-Riley splits, so the three parts add up to a flat
     * response. The part outside waits when the step delays its whole output, otherwise the joins would cancel.
     */
    private final class Range {
        private final Biquad[] f=new Biquad[9];private final float[] low=new float[BLOCK],high=new float[BLOCK],late=new float[2048];
        private boolean below,above;private int wait,w;
        Range(){for(int i=0;i<f.length;i++)f[i]=new Biquad();}
        /** True when the split itself changed, not just its frequency. */
        boolean set(FxChain.Slot s,int delay){
            boolean b=s.low()>FxChain.LOWEST,a=s.high()<FxChain.HIGHEST,changed=a!=above || b!=below || delay!=wait;
            double lo=s.low(),hi=b?Math.max(s.high(),lo*1.2):s.high(),q=Math.sqrt(.5);
            for(int i=0;i<2;i++){
                f[i].pass(false,lo,q,rate);f[2+i].pass(true,lo,q,rate);
                f[4+i].pass(false,hi,q,rate);f[6+i].pass(true,hi,q,rate);
            }
            f[8].all(hi,q,rate);
            below=b;above=a;wait=delay;if(changed)reset();return changed;
        }
        void reset(){for(Biquad b:f)b.reset();Arrays.fill(late,0);w=0;}
        void run(Node step,float[] x,int n){
            if(!below && !above){step.run(x,n);return;}
            Arrays.fill(low,0,n,0);Arrays.fill(high,0,n,0);
            if(below){
                System.arraycopy(x,0,low,0,n);f[0].run(low,n);f[1].run(low,n);f[2].run(x,n);f[3].run(x,n);
                if(above)f[8].run(low,n);
            }
            if(above){System.arraycopy(x,0,high,0,n);f[6].run(high,n);f[7].run(high,n);f[4].run(x,n);f[5].run(x,n);}
            step.run(x,n);
            for(int i=0;i<n;i++){late[w]=low[i]+high[i];x[i]+=late[(w-wait)&2047];w=(w+1)&2047;}
        }
    }
    private final class Offset extends Layer {
        private final float[] line=new float[1<<17];private int w,time;private float amount;
        Offset(){super(false);}
        void set(FxChain.Slot s){amount=s.get(0);time=Math.min(line.length-1,Math.round(s.get(1)*rate/1000));}
        void work(float[] x,int n){
            for(int i=0;i<n;i++){line[w]=x[i];x[i]+=(line[(w-time)&(line.length-1)]-x[i])*amount;w=(w+1)&(line.length-1);}
        }
        void reset(){Arrays.fill(line,0);}
        int delay(FxChain.Slot s){return s.get(0)>.95f && s.everywhere()?Math.round(s.get(1)*rate/1000):0;}
    }
    private final class Delay extends Layer {
        private final float[] line=new float[1<<17];private int w;
        private final Biquad low=new Biquad(),high=new Biquad();
        private float amount,target,time=-1,feedback,drive,depth;private double phase,speed;
        Delay(){super(true);}
        void set(FxChain.Slot s){
            amount=s.get(0)*.9f;target=s.get(1)*rate/1000;feedback=s.get(2)*.92f;
            low.pass(true,s.get(3),1.084,rate);high.pass(false,s.get(4),1.084,rate);
            drive=s.get(5)*18;depth=s.get(6)*.006f*rate;speed=2*Math.PI*s.get(7)/rate;if(time<0)time=target;
        }
        void work(float[] x,int n){
            for(int i=0;i<n;i++){
                time+=(target-time)*.0004f;phase+=speed;if(phase>2*Math.PI)phase-=2*Math.PI;
                float d=Math.max(1,time+depth*(float)Math.sin(phase));int whole=(int)d;float f=d-whole;
                float a=line[(w-whole)&(line.length-1)],b=line[(w-whole-1)&(line.length-1)],y=a+(b-a)*f;
                float v=Math.max(-1,Math.min(1,y));if(drive>.02f)v=(1+drive)*v/(1+drive*Math.abs(v));
                line[w]=low.step(x[i])+high.step(v)*feedback;w=(w+1)&(line.length-1);
                x[i]=y*amount;
            }
        }
        void reset(){Arrays.fill(line,0);low.reset();high.reset();}
    }
    private final class Deess extends Layer {
        private final Compressor c=new Compressor();
        Deess(){super(false);}
        void set(FxChain.Slot s){c.set(s.get(1),s.get(2),6,s.get(3),s.get(4),0,s.get(0));c.plain();}
        void work(float[] x,int n){c.run(x,n);}
        void reset(){c.reset();}
    }
    private final class Formant extends Layer {
        private final Biquad[] f={new Biquad(),new Biquad(),new Biquad()};private float mix;private final float[] wet=new float[BLOCK];
        Formant(){super(false);}
        void set(FxChain.Slot s){
            float scale=.72f+s.get(7)*.56f,gain=s.get(0);mix=s.get(8);float[] share={1,.7f,.45f};
            for(int i=0;i<3;i++)f[i].peak(s.get(1+i)*scale,s.get(4+i),gain*share[i],rate);
        }
        void work(float[] x,int n){System.arraycopy(x,0,wet,0,n);for(Biquad b:f)b.run(wet,n);blend(x,wet,n,mix);}
        void reset(){for(Biquad b:f)b.reset();}
    }
    private final class Shift extends Layer {
        private final Pitch p=new Pitch();private float mix;private final float[] wet=new float[BLOCK];
        Shift(){super(false);}
        void set(FxChain.Slot s){p.ratio(Math.pow(2,(s.get(0)+s.get(1)/100)/12));mix=s.get(2);}
        void work(float[] x,int n){if(p.idle())return;System.arraycopy(x,0,wet,0,n);p.run(wet,n);blend(x,wet,n,mix);}
        void reset(){p.reset();}
        int delay(FxChain.Slot s){return s.get(0)==0 && s.get(1)==0 || s.get(2)<.95f?0:Pitch.TYPICAL;}
    }
    /** Follows a single voice or note and moves it to the nearest note of the key. */
    private final class Autotune extends Node {
        private final Pitch p=new Pitch();private final Biquad low=new Biquad();
        private final float[] tape=new float[1024],wet=new float[BLOCK];
        private final int[][] scales={{0,1,2,3,4,5,6,7,8,9,10,11},{0,2,4,5,7,9,11},{0,2,3,5,7,8,10}};
        private int at,skip,fresh,key,scale;private float strength,speed,mix;private double ratio=1;
        void set(FxChain.Slot s){key=Math.round(s.get(0));scale=Math.round(s.get(1));strength=s.get(2);speed=.05f+s.get(3)*.55f;mix=s.get(4);low.pass(false,1500,1,rate);}
        void run(float[] x,int n){
            System.arraycopy(x,0,wet,0,n);
            for(int i=0;i<n;i++){
                float v=low.step(x[i]);
                if(++skip<4)continue;
                skip=0;tape[at]=v;at=(at+1)&1023;
                if(++fresh==256){fresh=0;follow();}
            }
            p.run(wet,n);blend(x,wet,n,mix);
        }
        private void follow(){
            double hz=detect(),target=1;
            if(hz>0){
                double note=69+12*Math.log(hz/440)/Math.log(2),best=note;double near=99;
                for(int m=(int)note-3;m<note+4;m++)for(int step:scales[scale])if(((m-key)%12+12)%12==step && Math.abs(m-note)<near){near=Math.abs(m-note);best=m;}
                target=Math.pow(2,(best-note)*strength/12);
            }
            ratio+=(target-ratio)*(hz>0?speed:.08);p.ratio(ratio);
        }
        /** Normalized autocorrelation, 40 to 1100 Hz. */
        private double detect(){
            int span=512;double fs=rate/4.,top=0;double[] score=scores;
            int lo=(int)(fs/1100),hi=Math.min(330,(int)(fs/40)+2);
            for(int lag=lo;lag<=hi;lag++){
                float cross=0,power=1e-7f;
                for(int j=0;j<span;j++){float a=tape[(at-1-j)&1023],b=tape[(at-1-j-lag)&1023];cross+=a*b;power+=a*a+b*b;}
                score[lag]=2*cross/power;if(lag>lo)top=Math.max(top,score[lag]);
            }
            if(top<.8)return 0;
            for(int lag=lo+1;lag<hi;lag++)if(score[lag]>top*.93 && score[lag]>=score[lag-1] && score[lag]>=score[lag+1]){
                double a=score[lag-1],b=score[lag],c=score[lag+1],d=a-2*b+c;
                return fs/(lag+(d==0?0:.5*(a-c)/d));
            }
            return 0;
        }
        private final double[] scores=new double[340];
        void reset(){p.reset();low.reset();Arrays.fill(tape,0);ratio=1;p.ratio(1);}
        int delay(FxChain.Slot s){return s.get(4)<.95f?0:Pitch.TYPICAL;}
    }
    /** RBJ filters as defined for Web Audio, transposed direct form II. */
    static final class Biquad {
        private double b0=1,b1,b2,a1,a2,z1,z2;
        void reset(){z1=z2=0;}
        private void set(double b0,double b1,double b2,double a0,double a1,double a2){
            this.b0=b0/a0;this.b1=b1/a0;this.b2=b2/a0;this.a1=a1/a0;this.a2=a2/a0;
        }
        void pass(boolean high,double hz,double q,int rate){
            double w=2*Math.PI*Math.min(hz,rate*.45)/rate,c=Math.cos(w),a=Math.sin(w)/(2*q),b=high?1+c:1-c;
            set(b/2,high?-b:b,b/2,1+a,-2*c,1-a);
        }
        void band(boolean notch,double hz,double q,int rate){
            double w=2*Math.PI*Math.min(hz,rate*.45)/rate,c=Math.cos(w),a=Math.sin(w)/(2*q);
            if(notch)set(1,-2*c,1,1+a,-2*c,1-a);else set(a,0,-a,1+a,-2*c,1-a);
        }
        void all(double hz,double q,int rate){
            double w=2*Math.PI*Math.min(hz,rate*.45)/rate,c=Math.cos(w),a=Math.sin(w)/(2*q);
            set(1-a,-2*c,1+a,1+a,-2*c,1-a);
        }
        void peak(double hz,double q,double gain,int rate){
            double w=2*Math.PI*hz/rate,c=Math.cos(w),a=Math.sin(w)/(2*q),g=Math.pow(10,gain/40);
            set(1+a*g,-2*c,1-a*g,1+a/g,-2*c,1-a/g);
        }
        void shelf(boolean high,double hz,double gain,int rate){
            double w=2*Math.PI*hz/rate,c=high?-Math.cos(w):Math.cos(w),g=Math.pow(10,gain/40);
            double r=Math.sin(w)*Math.sqrt(2*g),sign=high?-1:1;
            set(g*(g+1-(g-1)*c+r),sign*2*g*(g-1-(g+1)*c),g*(g+1-(g-1)*c-r),g+1+(g-1)*c+r,sign*-2*(g-1+(g+1)*c),g+1+(g-1)*c-r);
        }
        float step(float v){
            double y=b0*v+z1;z1=b1*v-a1*y+z2;z2=b2*v-a2*y;return (float)y;
        }
        void run(float[] x,int n){
            for(int i=0;i<n;i++){
                double v=x[i],y=b0*v+z1;
                z1=b1*v-a1*y+z2;z2=b2*v-a2*y;x[i]=(float)y;
            }
            if(Math.abs(z1)<1e-20)z1=0;
            if(Math.abs(z2)<1e-20)z2=0;
        }
    }
    /** Gate, downward expander and upward compressor share one detector. */
    private final class Dynamics {
        private float mix=1,threshold,power,floor,up,down,detectUp,detectDown,env,g=1;
        private int kind,hold,left;
        void reset(){env=0;g=1;left=0;}
        private void times(float attack,float release){up=pole(attack);down=pole(Math.max(5,release));detectUp=pole(8);detectDown=pole(80);}
        void gate(float thr,float attack,float holdMs,float release,float floor,float mix){
            this.mix=mix;kind=0;threshold=db(thr);hold=Math.round(holdMs*rate/1000);this.floor=floor;times(attack,release);
        }
        void expand(float thr,float ratio,float attack,float release,float mix){this.mix=mix;kind=1;threshold=db(thr);power=ratio-1;times(attack,release);}
        void lift(float thr,float ratio,float attack,float release,float mix){this.mix=mix;kind=2;threshold=db(thr);power=1/ratio-1;times(attack,release);}
        void run(float[] x,int n){
            for(int i=0;i<n;i++){
                float a=Math.abs(x[i]),target=1;
                env+=(a-env)*(a>env?detectUp:detectDown);
                if(kind==0){
                    if(env>threshold)left=hold;
                    else if(left>0)left--;
                    else target=floor;
                }else if(env<threshold)target=Math.min(6,(float)Math.pow(Math.max(1e-4f,env/threshold),power));
                g+=(target-g)*(target>g?up:down);
                x[i]*=1-mix+g*mix;
            }
            if(env<1e-15f)env=0;
        }
    }
    /** Web Audio compressor curve, including its automatic make-up gain. */
    private final class Compressor {
        private double thr,kneeEnd,kneeY,slope,k,make;
        private double shape=1,g=1;
        private float mix=1,attack,release,relax;
        void reset(){shape=g=1;}
        private double knee(double v,double k){return v<thr?v:thr+(1-Math.exp(-k*(v-thr)))/k;}
        void set(float t,float ratio,float kneeDb,float atk,float rel,float makeup,float mix){
            this.mix=mix;
            thr=db(t);kneeEnd=db(t+kneeDb);slope=1/ratio;attack=pole(atk);release=pole(rel);relax=pole(2.5f);
            double lo=.1,hi=10000;k=5;
            for(int i=0;i<40 && kneeDb>.01f;i++){
                k=Math.sqrt(lo*hi);
                double a=kneeEnd,b=a*1.001,local=Math.log(knee(b,k)/knee(a,k))/Math.log(b/a);
                if(local<slope)hi=k;else lo=k;
            }
            kneeY=kneeDb>.01f?knee(kneeEnd,k):thr;
            make=Math.pow(1/curve(1),.6)*db(makeup);
        }
        /** No automatic make-up. Used where one band is only pushed down. */
        void plain(){make=1;}
        private double curve(double v){return v<thr?v:v<kneeEnd?knee(v,k):kneeY*Math.pow(v/kneeEnd,slope);}
        void run(float[] x,int n){
            for(int i=0;i<n;i++){
                double a=Math.abs(x[i]),want=a<=thr?1:curve(a)/a;
                shape+=(want-shape)*(want<shape?1:relax);
                g+=(shape-g)*(shape<g?attack:release);
                x[i]*=(float)(1-mix+g*make*mix);
            }
        }
    }
    /** Look-ahead peak limiter. Reduction is held until the peak has left the delay line. */
    private final class Limiter {
        private final float[] delay=new float[1024];
        private int w,look,held;
        private float ceil=1,release,make=1,mix=1,g=1;
        void reset(){Arrays.fill(delay,0);w=held=0;g=1;}
        void set(float ceiling,float ahead,float rel,float makeup,float mix){make=db(makeup);this.mix=mix;ceil=db(ceiling);look=Math.min(1023,Math.round(ahead*rate/1000));release=pole(rel);}
        void run(float[] x,int n){
            for(int i=0;i<n;i++){
                float peak=Math.abs(x[i]),need=peak>ceil?ceil/peak:1;
                if(need<1)held=look;
                if(need<g)g=need;
                else if(held>0)held--;
                else g+=(1-g)*release;
                delay[w]=x[i];
                float d=delay[(w-look)&1023],y=Math.max(-ceil,Math.min(ceil,d*g))*make;
                x[i]=d*(1-mix)+y*mix;
                w=(w+1)&1023;
            }
        }
    }
    /**
     * Two delay taps sweep half a grain apart, so one is silent whenever it jumps. The jump lands where the
     * waveform matches the audible tap, which keeps a sung or spoken note steady. The search is long enough for a bass low E.
     */
    private static final class Pitch {
        private static final int SIZE=8192,GRAIN=1536,SEARCH=1240,SPAN=1240,TYPICAL=1250;
        private final float[] ring=new float[SIZE];
        private final int[] offset=new int[2];
        private int w;
        private double phase,step;
        void reset(){Arrays.fill(ring,0);offset[0]=offset[1]=0;w=0;phase=0;}
        void ratio(double r){step=(1-Math.max(.5,Math.min(2,r)))/GRAIN;}
        boolean idle(){return Math.abs(step*GRAIN)<1e-5;}
        private double delay(double p,int tap){return 1+p*GRAIN+offset[tap];}
        private float at(double d){
            int whole=(int)d;float f=(float)(d-whole);
            float a=ring[(w-whole)&(SIZE-1)],b=ring[(w-whole-1)&(SIZE-1)];
            return a+(b-a)*f;
        }
        private float match(int from,int with,int stride){
            float cross=0,power=1e-9f;
            for(int j=0;j<SPAN;j+=stride){
                float a=ring[(w-from-j)&(SIZE-1)];
                cross+=a*ring[(w-with-j)&(SIZE-1)];power+=a*a;
            }
            return cross/(float)Math.sqrt(power);
        }
        private void align(int tap,double p,double audible){
            int with=(int)audible,start=1+(int)(p*GRAIN),best=0;float score=-1e9f;
            for(int o=0;o<SEARCH;o+=4){float m=match(start+o,with,8);if(m>score+Math.abs(score)*.01f){score=m;best=o;}}
            int middle=best;score=-1e9f;
            for(int o=Math.max(0,middle-4);o<=middle+4;o++){float m=match(start+o,with,2);if(m>score){score=m;best=o;}}
            offset[tap]=best;
        }
        void run(float[] x,int n){
            for(int i=0;i<n;i++){
                ring[w]=x[i];
                double other=phase<.5?phase+.5:phase-.5;
                float fade=.5f-.5f*(float)Math.cos(2*Math.PI*phase);
                x[i]=at(delay(phase,0))*fade+at(delay(other,1))*(1-fade);
                double before=phase;
                phase+=step;if(phase>=1)phase-=1;else if(phase<0)phase+=1;
                double next=phase<.5?phase+.5:phase-.5;
                if(Math.abs(phase-before)>.5)align(0,phase,delay(next,1));
                else if(Math.abs(next-other)>.5)align(1,next,delay(phase,0));
                w=(w+1)&(SIZE-1);
            }
        }
    }
    /** In-place radix-2 transform with fixed tables. */
    private static final class Fourier {
        private final int size;private final float[] cos,sin;
        Fourier(int size){
            this.size=size;cos=new float[size/2];sin=new float[size/2];
            for(int i=0;i<size/2;i++){cos[i]=(float)Math.cos(2*Math.PI*i/size);sin[i]=(float)Math.sin(2*Math.PI*i/size);}
        }
        void run(float[] re,float[] im,boolean inverse){
            for(int i=1,j=0;i<size;i++){
                int bit=size>>1;
                for(;(j&bit)!=0;bit>>=1)j^=bit;
                j^=bit;
                if(i<j){float t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t;}
            }
            for(int len=2;len<=size;len<<=1){
                int half=len/2,stride=size/len;
                for(int i=0;i<size;i+=len)for(int k=0;k<half;k++){
                    float c=cos[k*stride],s=inverse?sin[k*stride]:-sin[k*stride];
                    int a=i+k,b=a+half;
                    float r=re[b]*c-im[b]*s,m=re[b]*s+im[b]*c;
                    re[b]=re[a]-r;im[b]=im[a]-m;re[a]+=r;im[a]+=m;
                }
            }
            if(inverse)for(int i=0;i<size;i++){re[i]/=size;im[i]/=size;}
        }
    }
    /** Learns the steady room or TV spectrum and subtracts it, 1024 samples late. */
    private final class RoomNode extends Node {
        private final float[] window=window(),smooth=new float[BINS];
        private final float[] in=new float[FFT],sum=new float[FFT],out=new float[HOP],re=new float[FFT],im=new float[FFT];
        private int at;
        private float amount;
        void reset(){Arrays.fill(in,0);Arrays.fill(sum,0);Arrays.fill(out,0);Arrays.fill(smooth,1);at=0;}
        void set(FxChain.Slot s){amount=s.get(0);}
        private void spectrum(float[] src){for(int i=0;i<FFT;i++){re[i]=src[i]*window[i];im[i]=0;}SMALL.run(re,im,false);}
        void run(float[] x,int n){
            if(room==null)return;
            for(int i=0;i<n;i++){
                in[HOP+at]=x[i];x[i]=out[at];
                if(++at==HOP){at=0;hop();}
            }
        }
        private void hop(){
            spectrum(in);
            float alpha=1+amount*2.2f,floor=.06f+(1-amount)*.22f;
            for(int k=0;k<BINS;k++){
                float mag=(float)Math.sqrt(re[k]*re[k]+im[k]*im[k]);
                float g=mag<1e-9f?floor:Math.max(floor,1-alpha*room[k]/mag);
                // Falling gains are eased to avoid isolated chirps.
                g=smooth[k]=Math.max(g,smooth[k]*.55f);
                re[k]*=g;im[k]*=g;
                if(k>0 && k<FFT/2){re[FFT-k]=re[k];im[FFT-k]=-im[k];}
            }
            SMALL.run(re,im,true);
            for(int i=0;i<FFT;i++)sum[i]+=re[i]*window[i];
            System.arraycopy(sum,0,out,0,HOP);
            System.arraycopy(sum,HOP,sum,0,HOP);Arrays.fill(sum,HOP,FFT,0);
            System.arraycopy(in,HOP,in,0,HOP);
        }
        int delay(FxChain.Slot s){return room==null?0:FFT;}
        boolean late(){return true;}
    }
    /** Averages three seconds of a quiet room for the "room" step. */
    static final class RoomStudy {
        private final float[] tape=new float[FFT],re=new float[FFT],im=new float[FFT],result=new float[BINS],window=window();
        private final int goal,rate;private int at;private float env;private volatile float loud;private volatile int frames;
        RoomStudy(int rate){goal=3*rate/FFT;this.rate=rate;}
        /** Where a gate stays closed for everything heard so far, in dB. Follows the level like the gate does. */
        float threshold(){return Math.max(-80,Math.min(0,Math.round(2*(20*(float)Math.log10(Math.max(1e-5f,loud))+4))*.5f));}
        float progress(){return (float)frames/goal;}
        void add(float[] x,int n){
            for(int i=0;i<n && frames<goal;i++){
                float a=Math.abs(x[i]);env+=(a-env)*(a>env?125f:12.5f)/rate;if(env>loud)loud=env;
                tape[at++]=x[i];if(at<FFT)continue;
                at=0;for(int k=0;k<FFT;k++){re[k]=tape[k]*window[k];im[k]=0;}
                SMALL.run(re,im,false);
                for(int k=0;k<BINS;k++)result[k]+=(float)Math.sqrt(re[k]*re[k]+im[k]*im[k])/goal;
                frames++;
            }
        }
        /** Null when nothing but silence arrived. */
        float[] result(){float peak=0;for(float v:result)peak=Math.max(peak,v);return peak>1e-4f?result.clone():null;}
    }
    private static float[] window(){float[] w=new float[FFT];for(int i=0;i<FFT;i++)w[i]=(float)Math.sqrt(.5-.5*Math.cos(2*Math.PI*i/FFT));return w;}
    private static final Fourier SMALL=new Fourier(FFT);
    /** Decaying noise, prepared away from the audio thread and shared by reverbs with the same length and size. */
    private static final class Impulse {
        final int parts;final float[] re,im;
        private static String lastKey;private static Impulse last;
        static synchronized Impulse of(int rate,float decay,float size){
            String key=rate+"/"+decay+"/"+size;
            if(!key.equals(lastKey)){last=new Impulse(rate,decay,size);lastKey=key;}
            return last;
        }
        private Impulse(int rate,float decay,float size){
            int length=(int)(rate*Math.min(4,.38+decay*(.55+size*.72)));double curve=3.35-size*1.95,power=0;
            parts=(length+HOP-1)/HOP;re=new float[parts*BINS];im=new float[parts*BINS];
            float[] h=new float[parts*HOP],r=new float[FFT],m=new float[FFT];Random random=new Random(20261231);
            for(int i=0;i<length;i++){h[i]=(float)((random.nextDouble()*2-1)*Math.pow(1-(double)i/length,curve));power+=h[i]*h[i];}
            // Same level as a normalized ConvolverNode.
            float scale=(float)(.00125*44100/rate/Math.sqrt(power/length));
            for(int p=0;p<parts;p++){
                Arrays.fill(r,0);Arrays.fill(m,0);
                for(int i=0;i<HOP;i++)r[i]=h[p*HOP+i]*scale;
                SMALL.run(r,m,false);System.arraycopy(r,0,re,p*BINS,BINS);System.arraycopy(m,0,im,p*BINS,BINS);
            }
        }
    }
    /** Partitioned convolution. The direct sound is never delayed. */
    private final class Reverb extends Layer {
        private final int parts;private final float[] xr,xi,in=new float[FFT],out=new float[HOP],re=new float[FFT],im=new float[FFT],line=new float[8192];
        private final Biquad low=new Biquad(),high=new Biquad(),damp=new Biquad();
        private int at,head,w,wait;private float amount;
        Reverb(Impulse i){super(true);parts=i.parts;xr=new float[parts*BINS];xi=new float[parts*BINS];}
        void set(FxChain.Slot s){
            amount=s.get(0)*.85f;
            // The block size already adds 512 samples.
            wait=Math.max(0,Math.min(8191,Math.round(s.get(2)*rate/1000)-HOP));
            low.pass(true,s.get(5),1.084,rate);high.pass(false,s.get(6),1.084,rate);damp.pass(false,1800*Math.pow(14000./1800,s.get(3)),1.084,rate);
        }
        void work(float[] x,int n){
            low.run(x,n);high.run(x,n);damp.run(x,n);
            for(int i=0;i<n;i++){
                line[w]=x[i];in[HOP+at]=line[(w-wait)&8191];w=(w+1)&8191;x[i]=out[at]*amount;
                if(++at==HOP){at=0;block();}
            }
        }
        private void block(){
            System.arraycopy(in,0,re,0,FFT);Arrays.fill(im,0);SMALL.run(re,im,false);
            System.arraycopy(re,0,xr,head*BINS,BINS);System.arraycopy(im,0,xi,head*BINS,BINS);
            Arrays.fill(re,0);Arrays.fill(im,0);
            float[] hr=impulse.re,hi=impulse.im;
            for(int p=0;p<parts;p++){
                int a=((head-p+parts)%parts)*BINS,b=p*BINS;
                for(int k=0;k<BINS;k++){
                    float r=xr[a+k],m=xi[a+k],c=hr[b+k],d=hi[b+k];
                    re[k]+=r*c-m*d;im[k]+=r*d+m*c;
                }
            }
            for(int k=1;k<FFT/2;k++){re[FFT-k]=re[k];im[FFT-k]=-im[k];}
            SMALL.run(re,im,true);
            System.arraycopy(re,HOP,out,0,HOP);System.arraycopy(in,HOP,in,0,HOP);
            head=(head+1)%parts;
        }
        void reset(){for(float[] f:new float[][]{in,out,xr,xi,line})Arrays.fill(f,0);low.reset();high.reset();damp.reset();}
    }
    /** Looks for narrow peaks that stay, and places up to six notches on them. */
    private final class Howl extends Node {
        private static final int N=4096,MAX=6;
        private final Fourier fourier=new Fourier(N);
        private final float[] tape=new float[N],re=new float[N],im=new float[N],smooth=new float[N/2],level=new float[N/2],sorted=new float[N/2];
        private final Biquad[] notch=new Biquad[MAX];
        private final double[] hz=new double[MAX];private final int[] pending=new int[MAX],miss=new int[MAX];private final boolean[] live=new boolean[MAX],used=new boolean[MAX];
        private int at,fresh;private float speed,depth,hold;
        Howl(){for(int i=0;i<MAX;i++)notch[i]=new Biquad();}
        void set(FxChain.Slot s){speed=s.get(0);depth=s.get(1);hold=s.get(2);for(int i=0;i<MAX;i++)if(live[i])place(i,hz[i]);}
        private void place(int i,double f){hz[i]=f;live[i]=true;miss[i]=0;notch[i].band(true,f,14+depth*26,rate);}
        private void free(int i){live[i]=false;pending[i]=miss[i]=0;hz[i]=0;notch[i].reset();}
        void reset(){for(int i=0;i<MAX;i++)free(i);Arrays.fill(tape,0);Arrays.fill(smooth,0);}
        void run(float[] x,int n){
            for(int i=0;i<n;i++){tape[at]=x[i];at=(at+1)&(N-1);if(++fresh>=rate/60){fresh=0;look();}}
            for(int i=0;i<MAX;i++)if(live[i])notch[i].run(x,n);
        }
        private void look(){
            int count=Math.round(2+depth*4);
            if(depth<.03f){for(int i=0;i<MAX;i++)if(live[i])free(i);return;}
            for(int i=0;i<N;i++){double p=2*Math.PI*i/N;re[i]=tape[(at+i)&(N-1)]*(float)(.42-.5*Math.cos(p)+.08*Math.cos(2*p));im[i]=0;}
            fourier.run(re,im,false);
            int lo=180*N/rate,hi=8000*N/rate;
            for(int k=0;k<N/2;k++){
                smooth[k]=smooth[k]*.55f+.45f*(float)Math.sqrt(re[k]*re[k]+im[k]*im[k])/N;
                level[k]=20*(float)Math.log10(smooth[k]+1e-9f);
            }
            System.arraycopy(level,lo,sorted,0,hi-lo);Arrays.sort(sorted,0,hi-lo);
            float floor=Math.max(-58+(1-depth)*14,sorted[(hi-lo)/2]+9+(1-depth)*10);
            Arrays.fill(used,false);
            for(int found=0;found<count;found++){
                int best=-1;
                for(int k=lo+2;k<hi-2;k++)if(level[k]>=floor && level[k]>level[k-1] && level[k]>level[k+1] && level[k]>level[k-2] && level[k]>level[k+2] && (best<0 || level[k]>level[best]))best=k;
                if(best<0)break;
                double f=(double)best*rate/N;for(int k=(int)(best/1.08);k<=best*1.08 && k<N/2;k++)level[k]=-200;
                int slot=-1;
                for(int i=0;i<count;i++)if((live[i] || pending[i]>0) && !used[i] && Math.max(hz[i]/f,f/hz[i])<1.08)slot=i;
                for(int i=0;slot<0 && i<count;i++)if(!live[i] && pending[i]==0 && !used[i])slot=i;
                if(slot<0)continue;
                used[slot]=true;pending[slot]++;miss[slot]=0;hz[slot]=f;
                if(live[slot] || pending[slot]>=Math.round(16-speed*12))place(slot,f);
            }
            for(int i=0;i<MAX;i++){
                if(i>=count){if(live[i] || pending[i]>0)free(i);continue;}
                if(used[i])continue;
                miss[i]++;
                if(live[i]?miss[i]>40+hold*140:miss[i]>6)free(i);
            }
        }
    }
    /** Turns a loudspeaker down while the sound never pauses, as feedback does and speech does not. */
    static final class Calm {
        private final int block;private int at,steady;private float power,gain=1,g=1;
        Calm(int rate){block=rate/100;}
        void run(float[] x,int n){
            for(int i=0;i<n;i++){
                power+=x[i]*x[i];g+=(gain-g)*.002f;x[i]*=g;
                if(++at<block)continue;
                steady=power/block>1.5e-4f*gain*gain?Math.min(90,steady+1):Math.max(0,steady-5);at=0;power=0;
                gain=steady>60?Math.max(.01f,gain*.93f):Math.min(1,gain*1.0006f);
            }
        }
    }
    /** Four-point interpolation, only needed when a 44.1 kHz video sets the broadcast rate. */
    static final class Rate {
        private final double step;private double at=0;private final float[] h=new float[4];
        Rate(int from,int to){step=(double)from/to;}
        int run(short[] in,int n,short[] out){
            if(step==1){System.arraycopy(in,0,out,0,n);return n;}
            int made=0;
            for(int i=0;i<n;i++){
                h[0]=h[1];h[1]=h[2];h[2]=h[3];h[3]=in[i];
                while(at<1 && made<out.length){
                    float t=(float)at,a=h[1],b=.5f*(h[2]-h[0]),c=h[0]-2.5f*h[1]+2*h[2]-.5f*h[3],d=.5f*(h[3]-h[0])+1.5f*(h[1]-h[2]);
                    out[made++]=(short)Math.round(Math.max(-32768,Math.min(32767,((d*t+c)*t+b)*t+a)));at+=step;
                }
                at-=1;
            }
            return made;
        }
    }
}
