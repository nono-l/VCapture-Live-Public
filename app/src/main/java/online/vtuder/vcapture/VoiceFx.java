package online.vtuder.vcapture;

import java.util.Arrays;
import java.util.Random;
import static online.vtuder.vcapture.VoiceSettings.*;

/**
 * Voice effector for the commentary microphone only. Mono PCM is processed in place on the audio thread.
 * room -> pitch -> gain -> gate -> noise -> EQ -> compressor -> lift -> limiter -> formant shelf -> reverb -> ceiling
 */
final class VoiceFx {
    static final int FFT=1024,HOP=512,BINS=FFT/2+1;
    private volatile VoiceSettings wanted=VoiceSettings.initial();
    private VoiceSettings current;
    private int rate;
    private boolean clean=true;
    private float[] x=new float[1024];

    private Room room;
    private Pitch pitch;
    private Dynamics gate,link,lift;
    private Compressor comp;
    private Limiter limiter,safety;
    private Reverb reverb;
    private final Biquad high=new Biquad(),low=new Biquad(),bass=new Biquad(),mid=new Biquad(),treble=new Biquad(),formant=new Biquad();
    private boolean useRoom,usePitch,useGate,useNoise,useLink,useEq,useComp,useLift,useLimit,useFormant,useReverb;
    private float gain=1;

    // Room learning. The dialog starts it and collects the result.
    private volatile boolean learning;
    private volatile float progress;
    private volatile float[] learned;
    private volatile int learnedRate;

    void set(VoiceSettings value){wanted=value;}
    VoiceSettings settings(){return wanted;}
    void learn(){learned=null;progress=0;learning=true;}
    void cancelLearning(){learning=false;}
    boolean learning(){return learning;}
    float progress(){return progress;}
    int learnedRate(){return learnedRate;}
    float[] takeLearned(){float[] result=learned;learned=null;return result;}

    /** Mute, release and bypass must not leave a tail of the earlier voice. */
    void reset(){
        if(clean)return;
        clean=true;
        room.reset();pitch.reset();gate.reset();link.reset();lift.reset();comp.reset();limiter.reset();safety.reset();reverb.reset();
        for(Biquad b:new Biquad[]{high,low,bass,mid,treble,formant})b.reset();
    }
    void process(short[] mono,int n,int sampleRate){
        VoiceSettings s=wanted;
        boolean study=learning;
        if(!s.on && !study){reset();return;}
        if(rate!=sampleRate){
            rate=sampleRate;current=null;
            room=new Room();pitch=new Pitch();gate=new Dynamics();link=new Dynamics();lift=new Dynamics();
            comp=new Compressor();limiter=new Limiter();safety=new Limiter();reverb=new Reverb(rate);
        }
        if(s!=current)configure(s);
        clean=false;
        if(x.length<n)x=new float[n];
        for(int i=0;i<n;i++)x[i]=mono[i]/32768f;
        if(study)room.learn(x,n);
        if(!s.on)return;
        if(useRoom)room.run(x,n);
        if(usePitch)pitch.run(x,n);
        if(gain!=1)for(int i=0;i<n;i++)x[i]*=gain;
        if(useGate)gate.run(x,n);
        if(useNoise){high.run(x,n);low.run(x,n);if(useLink)link.run(x,n);}
        if(useEq){bass.run(x,n);mid.run(x,n);treble.run(x,n);}
        if(useComp)comp.run(x,n);
        if(useLift)lift.run(x,n);
        if(useLimit)limiter.run(x,n);
        if(useFormant)formant.run(x,n);
        if(useReverb)reverb.run(x,n);
        safety.run(x,n);
        for(int i=0;i<n;i++)mono[i]=(short)Math.round(Math.max(-1f,Math.min(1f,x[i]))*32767f);
    }
    private void configure(VoiceSettings s){
        current=s;gain=s.get(GAIN);
        boolean on=s.hasRoom() && s.get(ROOM)>.01f;
        if(on!=useRoom)room.reset();
        useRoom=on;room.set(s);
        on=Math.abs(s.get(PITCH))>=.015f;
        if(on!=usePitch)pitch.reset();
        usePitch=on;pitch.set(s.get(PITCH));
        useGate=s.get(GATE)>-79.5f;
        gate.gate(s.get(GATE),s.get(GATE_ATTACK),s.get(GATE_HOLD),s.get(GATE_RELEASE),s.get(GATE_FLOOR));
        float cut=s.get(NOISE);
        useNoise=cut>.01f;useLink=s.get(NOISE_LINK)>-79.5f;
        // Web Audio low/high pass Q is in dB: 0.7 dB.
        high.pass(true,20+cut*160,1.084,rate);low.pass(false,Math.min(20000-cut*7000,rate*.45f),1.084,rate);
        link.expand(s.get(NOISE_LINK),1.3f+cut*1.7f,8,90);
        useEq=s.get(LOW)!=0 || s.get(MID)!=0 || s.get(HIGH)!=0;
        bass.shelf(false,s.get(LOW_HZ),s.get(LOW),rate);mid.peak(s.get(MID_HZ),s.get(MID_Q),s.get(MID),rate);
        treble.shelf(true,s.get(HIGH_HZ),s.get(HIGH),rate);
        useComp=s.get(COMP_RATIO)>1.02f;
        comp.set(s.get(COMP),s.get(COMP_RATIO),s.get(COMP_KNEE),s.get(COMP_ATTACK),s.get(COMP_RELEASE),s.get(COMP_MAKEUP));
        useLift=s.get(LIFT)>.02f;lift.lift(-15,1+s.get(LIFT)*3,8,80);
        on=s.get(CEILING)<-.05f;
        if(on!=useLimit)limiter.reset();
        useLimit=on;limiter.set(s.get(CEILING),s.get(LOOKAHEAD),s.get(LIMIT_RELEASE));
        useFormant=Math.abs(s.get(FORMANT))>.05f;formant.shelf(true,3200,s.get(FORMANT),rate);
        on=s.get(REVERB)>.004f;
        if(on!=useReverb)reverb.reset();
        useReverb=on;reverb.mix=s.get(REVERB);
        safety.set(-1,3,50);
    }
    private static float db(float v){return (float)Math.pow(10,v/20);}
    private float pole(float ms){return (float)(1-Math.exp(-1000./(rate*Math.max(.5f,ms))));}

    /** RBJ filters as defined for Web Audio, transposed direct form II. */
    static final class Biquad {
        private double b0=1,b1,b2,a1,a2,z1,z2;
        void reset(){z1=z2=0;}
        private void set(double b0,double b1,double b2,double a0,double a1,double a2){
            this.b0=b0/a0;this.b1=b1/a0;this.b2=b2/a0;this.a1=a1/a0;this.a2=a2/a0;
        }
        void pass(boolean high,double hz,double q,int rate){
            double w=2*Math.PI*hz/rate,c=Math.cos(w),a=Math.sin(w)/(2*q),b=high?1+c:1-c;
            set(b/2,high?-b:b,b/2,1+a,-2*c,1-a);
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
        private float threshold,power,floor,up,down,detectUp,detectDown,env,g=1;
        private int kind,hold,left;
        void reset(){env=0;g=1;left=0;}
        private void times(float attack,float release){up=pole(attack);down=pole(Math.max(5,release));detectUp=pole(8);detectDown=pole(80);}
        void gate(float thr,float attack,float holdMs,float release,float floor){
            kind=0;threshold=db(thr);hold=Math.round(holdMs*rate/1000);this.floor=floor;times(attack,release);
        }
        void expand(float thr,float ratio,float attack,float release){kind=1;threshold=db(thr);power=ratio-1;times(attack,release);}
        void lift(float thr,float ratio,float attack,float release){kind=2;threshold=db(thr);power=1/ratio-1;times(attack,release);}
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
                x[i]*=g;
            }
            if(env<1e-15f)env=0;
        }
    }
    /** Web Audio compressor curve, including its automatic make-up gain. */
    private final class Compressor {
        private double thr,kneeEnd,kneeY,slope,k,make;
        private double shape=1,g=1;
        private float attack,release,relax;
        void reset(){shape=g=1;}
        private double knee(double v,double k){return v<thr?v:thr+(1-Math.exp(-k*(v-thr)))/k;}
        void set(float t,float ratio,float kneeDb,float atk,float rel,float makeup){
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
        private double curve(double v){return v<thr?v:v<kneeEnd?knee(v,k):kneeY*Math.pow(v/kneeEnd,slope);}
        void run(float[] x,int n){
            for(int i=0;i<n;i++){
                double a=Math.abs(x[i]),want=a<=thr?1:curve(a)/a;
                shape+=(want-shape)*(want<shape?1:relax);
                g+=(shape-g)*(shape<g?attack:release);
                x[i]*=(float)(g*make);
            }
        }
    }
    /** Look-ahead peak limiter. Reduction is held until the peak has left the delay line. */
    private final class Limiter {
        private final float[] delay=new float[1024];
        private int w,look,held;
        private float ceil=1,release,g=1;
        void reset(){Arrays.fill(delay,0);w=held=0;g=1;}
        void set(float ceiling,float ahead,float rel){ceil=db(ceiling);look=Math.min(1023,Math.round(ahead*rate/1000));release=pole(rel);}
        void run(float[] x,int n){
            for(int i=0;i<n;i++){
                float peak=Math.abs(x[i]),need=peak>ceil?ceil/peak:1;
                if(need<1)held=look;
                if(need<g)g=need;
                else if(held>0)held--;
                else g+=(1-g)*release;
                delay[w]=x[i];
                x[i]=Math.max(-ceil,Math.min(ceil,delay[(w-look)&1023]*g));
                w=(w+1)&1023;
            }
        }
    }
    /**
     * Two delay taps sweep half a grain apart, so one is silent whenever it jumps. The jump lands where the
     * waveform matches the audible tap, which keeps a sung or spoken note steady. About 22 ms of delay.
     */
    private static final class Pitch {
        private static final int SIZE=8192,GRAIN=1536,SEARCH=640,SPAN=640;
        private final float[] ring=new float[SIZE];
        private final int[] offset=new int[2];
        private int w;
        private double phase,step;
        void reset(){Arrays.fill(ring,0);offset[0]=offset[1]=0;w=0;phase=0;}
        void set(float semitones){step=(1-Math.pow(2,semitones/12.))/GRAIN;}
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
            for(int o=0;o<SEARCH;o+=4){float m=match(start+o,with,8);if(m>score){score=m;best=o;}}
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
    /** In-place radix-2 transform with fixed tables. No allocation while streaming. */
    private static final class Fourier {
        private static final float[] COS=new float[FFT/2],SIN=new float[FFT/2];
        static{for(int i=0;i<FFT/2;i++){COS[i]=(float)Math.cos(2*Math.PI*i/FFT);SIN[i]=(float)Math.sin(2*Math.PI*i/FFT);}}
        static void run(float[] re,float[] im,boolean inverse){
            for(int i=1,j=0;i<FFT;i++){
                int bit=FFT>>1;
                for(;(j&bit)!=0;bit>>=1)j^=bit;
                j^=bit;
                if(i<j){float t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t;}
            }
            for(int len=2;len<=FFT;len<<=1){
                int half=len/2,stride=FFT/len;
                for(int i=0;i<FFT;i+=len)for(int k=0;k<half;k++){
                    float c=COS[k*stride],s=inverse?SIN[k*stride]:-SIN[k*stride];
                    int a=i+k,b=a+half;
                    float r=re[b]*c-im[b]*s,m=re[b]*s+im[b]*c;
                    re[b]=re[a]-r;im[b]=im[a]-m;re[a]+=r;im[a]+=m;
                }
            }
            if(inverse)for(int i=0;i<FFT;i++){re[i]/=FFT;im[i]/=FFT;}
        }
    }
    /** Learns the steady room or TV spectrum and subtracts it. Adds 1024 samples of delay only while in use. */
    private final class Room {
        private final float[] window=new float[FFT],noise=new float[BINS],smooth=new float[BINS];
        private final float[] in=new float[FFT],sum=new float[FFT],out=new float[HOP],re=new float[FFT],im=new float[FFT];
        private final float[] tape=new float[FFT];
        private final double[] total=new double[BINS];
        private int at,tapeAt,frames;
        private float amount;
        Room(){for(int i=0;i<FFT;i++)window[i]=(float)Math.sqrt(.5-.5*Math.cos(2*Math.PI*i/FFT));}
        void reset(){Arrays.fill(in,0);Arrays.fill(sum,0);Arrays.fill(out,0);Arrays.fill(smooth,1);at=0;}
        void set(VoiceSettings s){amount=s.get(ROOM);for(int k=0;k<BINS;k++)noise[k]=s.room(k,rate);}
        private void spectrum(float[] src){for(int i=0;i<FFT;i++){re[i]=src[i]*window[i];im[i]=0;}Fourier.run(re,im,false);}
        void run(float[] x,int n){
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
                float g=mag<1e-9f?floor:Math.max(floor,1-alpha*noise[k]/mag);
                // Falling gains are eased to avoid isolated chirps.
                g=smooth[k]=Math.max(g,smooth[k]*.55f);
                re[k]*=g;im[k]*=g;
                if(k>0 && k<FFT/2){re[FFT-k]=re[k];im[FFT-k]=-im[k];}
            }
            Fourier.run(re,im,true);
            for(int i=0;i<FFT;i++)sum[i]+=re[i]*window[i];
            System.arraycopy(sum,0,out,0,HOP);
            System.arraycopy(sum,HOP,sum,0,HOP);Arrays.fill(sum,HOP,FFT,0);
            System.arraycopy(in,HOP,in,0,HOP);
        }
        void learn(float[] x,int n){
            int goal=3*rate/FFT;
            if(progress==0){Arrays.fill(total,0);tapeAt=frames=0;}
            for(int i=0;i<n;i++){
                tape[tapeAt++]=x[i];
                if(tapeAt<FFT)continue;
                tapeAt=0;spectrum(tape);
                for(int k=0;k<BINS;k++)total[k]+=Math.sqrt(re[k]*re[k]+im[k]*im[k]);
                if(++frames==goal){
                    float[] result=new float[BINS];float peak=0;
                    for(int k=0;k<BINS;k++){result[k]=(float)(total[k]/goal);peak=Math.max(peak,result[k]);}
                    learnedRate=rate;learned=peak>1e-4f?result:null;learning=false;progress=1;return;
                }
            }
            progress=Math.max(1e-4f,(float)frames/goal);
        }
    }
    /** The effector's 1.8 s decaying-noise hall as a partitioned convolution. */
    private static final class Reverb {
        private final int parts;
        private final float[] hr,hi,xr,xi;
        private final float[] in=new float[FFT],out=new float[HOP],re=new float[FFT],im=new float[FFT];
        private int at,head;
        float mix;
        Reverb(int rate){
            int length=(int)(rate*1.8);
            parts=(length+HOP-1)/HOP;
            hr=new float[parts*BINS];hi=new float[parts*BINS];xr=new float[parts*BINS];xi=new float[parts*BINS];
            float[] impulse=new float[parts*HOP];
            Random random=new Random(20261231);double power=0;
            for(int i=0;i<length;i++){
                impulse[i]=(float)((random.nextDouble()*2-1)*Math.pow(1-(double)i/length,2.2));
                power+=impulse[i]*impulse[i];
            }
            // Same level as a normalized ConvolverNode.
            float scale=(float)(.00125*44100/rate/Math.sqrt(power/length));
            for(int p=0;p<parts;p++){
                Arrays.fill(re,0);Arrays.fill(im,0);
                for(int i=0;i<HOP;i++)re[i]=impulse[p*HOP+i]*scale;
                Fourier.run(re,im,false);
                System.arraycopy(re,0,hr,p*BINS,BINS);System.arraycopy(im,0,hi,p*BINS,BINS);
            }
        }
        void reset(){Arrays.fill(in,0);Arrays.fill(out,0);Arrays.fill(xr,0);Arrays.fill(xi,0);at=head=0;}
        void run(float[] x,int n){
            for(int i=0;i<n;i++){
                in[HOP+at]=x[i];x[i]=x[i]*(1-mix)+out[at]*mix;
                if(++at==HOP){at=0;block();}
            }
        }
        private void block(){
            System.arraycopy(in,0,re,0,FFT);Arrays.fill(im,0);Fourier.run(re,im,false);
            System.arraycopy(re,0,xr,head*BINS,BINS);System.arraycopy(im,0,xi,head*BINS,BINS);
            Arrays.fill(re,0);Arrays.fill(im,0);
            for(int p=0;p<parts;p++){
                int a=((head-p+parts)%parts)*BINS,b=p*BINS;
                for(int k=0;k<BINS;k++){
                    float r=xr[a+k],m=xi[a+k],c=hr[b+k],d=hi[b+k];
                    re[k]+=r*c-m*d;im[k]+=r*d+m*c;
                }
            }
            for(int k=1;k<FFT/2;k++){re[FFT-k]=re[k];im[FFT-k]=-im[k];}
            Fourier.run(re,im,true);
            System.arraycopy(re,HOP,out,0,HOP);System.arraycopy(in,HOP,in,0,HOP);
            head=(head+1)%parts;
        }
    }
}
