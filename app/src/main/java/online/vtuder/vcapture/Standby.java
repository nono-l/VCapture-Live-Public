package online.vtuder.vcapture;

/** Original 8 bar music-box interlude, 96 BPM, 48 kHz stereo. */
final class Standby {
    private static final int STEP=15000, PERIOD=64*STEP;
    private static final int[] LINE={
        76,0,79,0,81,79,76,0, 74,0,71,0,69,0,0,0,
        72,0,76,0,79,81,83,0, 81,0,79,76,74,0,0,0,
        76,0,79,0,84,83,79,0, 81,0,76,0,74,72,69,0,
        71,0,74,0,76,79,74,0, 72,0,0,0,0,0,0,0
    };
    private static final int[][] CHORDS={
        {48,55,64,67},{43,50,59,62},{45,52,60,64},{41,48,57,60},
        {40,47,55,59},{41,48,57,60},{43,50,59,62},{48,55,64,67}
    };
    private final short[] loop=new short[PERIOD*2];
    private int pos;
    private double level;
    Standby(){
        for(int i=0;i<64;i++){
            if(LINE[i]>0)note(i,LINE[i],3750,.06,.38);
            if(i%8<7 && (i&1)==0)note(i,CHORDS[i/8][i%8/2],2050,(i%4==0?-.26:.26),.54);
        }
    }
    private void note(int tick,int key,double gain,double pan,double decay){
        double step=2*Math.PI*440*Math.pow(2,(key-69)/12.0)/48000;
        for(int i=0;i<96000;i++){
            double t=i/48000.0,p=i*step;
            double e=Math.min(1,t*125)*Math.exp(-t/decay)*Math.min(1,(2-t)*5);
            double v=gain*e*(Math.sin(p)+.18*Math.sin(2*p)+.105*Math.exp(-5*t)*Math.sin(3.007*p));
            int j=((tick*STEP+i)%PERIOD)*2;
            loop[j]+=(short)(v*(1-pan));loop[j+1]+=(short)(v*(1+pan));
        }
    }
    void reset(){pos=0;level=0;}
    void blend(short[] dst,int n,boolean standby,boolean music){
        if(!standby && level==0)return;
        for(int i=0;i<n;i+=2){
            level=standby && music?Math.min(1,level+.001):Math.max(0,level-.001);
            for(int j=i;j<i+2;j++){
                dst[j]=(short)Math.round(dst[j]*(1-level)+level*loop[pos]);
                pos=(pos+1)%loop.length;
            }
        }
        if(level==0)pos=0;
    }
}
