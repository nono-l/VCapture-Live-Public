package online.vtuder.vcapture;

/** The program clock and gains survive changes of microphone. */
final class Commentary {
    final LiveMic mic;
    final VoiceFx effects=new VoiceFx();
    volatile boolean duck=true,loop;
    volatile int voice=100,music=80,peak,inputPeak;
    volatile long elapsed;
    private float attenuation=1f;
    private int hold;
    Commentary(boolean enabled){mic=new LiveMic(enabled);}
    void mix(short[] stereo,short[] mono,int frames,int rate){
        int max=0;
        boolean active=mic.sending() && voice>0;
        if(active)effects.process(mono,frames,rate);else {hold=0;effects.reset();}
        if(active)for(int i=0;i<frames;i++)max=Math.max(max,Math.abs((int)mono[i]));
        peak=max;
        if(max>1100)hold=rate/3;
        float target=active && duck && hold>0?.30f:1f;
        hold=Math.max(0,hold-frames);
        float voiceGain=active?voice*.01f:0, musicGain=music*.01f;
        for(int i=0;i<frames;i++){
            attenuation+=(target-attenuation)*(target<attenuation?55:5)/rate;
            float mic=voiceGain*mono[i],bed=musicGain*attenuation;
            for(int j=2*i;j<2*i+2;j++){
                float v=stereo[j]*bed+mic;
                if(Math.abs(v)>28000){
                    float excess=Math.abs(v)-28000;
                    v=Math.copySign(28000+4700*excess/(4700+excess),v);
                }
                stereo[j]=(short)Math.round(v);
            }
        }
    }
}
