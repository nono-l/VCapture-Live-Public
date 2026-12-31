package online.vtuder.vcapture;

import java.util.concurrent.atomic.AtomicIntegerArray;

/** The program clock and gains survive changes of microphone. */
final class Commentary {
    final LiveMic mic;
    volatile boolean duck=true,loop;
    volatile int bgmVolume=25,voice=100,music=80,master=100,peak,inputPeak;
    volatile long elapsed;
    /** An instrument is played along with the backing, so it must not push it down. */
    volatile java.util.function.BooleanSupplier instrument=()->false;
    private float attenuation=1f;
    private int hold;
    // Zero is "follow the original input slider". Store a real mute as 1.
    private final AtomicIntegerArray levels=new AtomicIntegerArray(8);
    int level(int source){
        int saved=source<0?0:levels.get(source);
        return saved==0?music:saved-1;
    }
    void setLevel(int source,int value){
        value=Math.max(0,Math.min(100,value));
        if(source<0)music=value;else levels.set(source,value+1);
    }
    static final class Meters {
        volatile int bgm,mic,input,output,source=-1;
        volatile boolean ducking;
        volatile long sampled,limitedUntil;
        boolean fresh(long now){return sampled!=0 && now-sampled<450000000L;}
        // Instant attack. Decay by about 24 dB per second at normal block sizes.
        void push(int a,int b,int c,int kind,boolean lower,boolean limit,int frames,int rate){
            float decay=rate/(rate+2.8f*frames);
            mic=Math.max(a,(int)(mic*decay));
            input=kind==source?Math.max(b,(int)(input*decay)):b;
            output=Math.max(c,(int)(output*decay));
            source=kind;ducking=lower;
            long now=System.nanoTime();
            if(limit)limitedUntil=now+850000000L;
            sampled=now;
        }
    }
    final Meters meters=new Meters();
    Commentary(boolean enabled){mic=new LiveMic(enabled);}
    void mix(short[] stereo,short[] mono,int frames,int rate){mix(stereo,mono,frames,rate,-1);}
    void mix(short[] stereo,short[] mono,int frames,int rate,int source){
        mix(stereo,mono,frames,rate,source,null);
    }
    void mix(short[] stereo,short[] mono,int frames,int rate,int source,short[] backing){
        float bgmGain=bgmVolume*.01f;
        int bgmPeak=0;
        int max=0,micLevel=voice,programLevel=level(source),outLevel=master;
        boolean active=mic.sending() && micLevel>0;
        if(!active)hold=0;
        if(active)for(int i=0;i<frames;i++)max=Math.max(max,Math.abs((int)mono[i]));
        peak=max;
        if(max>1100)hold=rate/3;
        float target=active && duck && hold>0 && !instrument.getAsBoolean()?.30f:1f;
        hold=Math.max(0,hold-frames);
        float voiceGain=active?micLevel*.01f:0, musicGain=programLevel*.01f,finalGain=outLevel*.01f;
        int raw=0,input=0,output=0;
        boolean limited=false;
        for(int i=0;i<frames;i++){
            attenuation+=(target-attenuation)*(target<attenuation?55:5)/rate;
            float mic=voiceGain*mono[i],bed=musicGain*attenuation;
            for(int j=2*i;j<2*i+2;j++){
                raw=Math.max(raw,Math.abs((int)stereo[j]));
                float program=stereo[j]*bed;
                input=Math.max(input,Math.round(Math.abs(program)));
                float bgm=backing==null?0:backing[j]*bgmGain*attenuation;
                bgmPeak=Math.max(bgmPeak,Math.round(Math.abs(bgm)));
                float v=(program+mic+bgm)*finalGain;
                if(Math.abs(v)>28000){
                    limited=true;
                    float excess=Math.abs(v)-28000;
                    v=Math.copySign(28000+4700*excess/(4700+excess),v);
                }
                stereo[j]=(short)Math.round(v);
                output=Math.max(output,Math.abs((int)stereo[j]));
            }
        }
        inputPeak=raw;
        meters.push(Math.round(max*voiceGain),input,output,source,attenuation<.95f,limited,frames,rate);
        meters.bgm=backing==null || bgmGain==0?0:Math.max(bgmPeak,(int)(meters.bgm*rate/(rate+2.8f*frames)));
        if(!active)meters.mic=0;
        if(programLevel==0)meters.input=0;
        if(outLevel==0)meters.output=0;
    }
}
