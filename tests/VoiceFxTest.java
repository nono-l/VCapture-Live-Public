package online.vtuder.vcapture;

import java.nio.*;
import java.nio.file.*;
import java.util.*;
import static online.vtuder.vcapture.VoiceSettings.*;

public final class VoiceFxTest {
    static void check(boolean ok,String what){if(!ok)throw new AssertionError(what);}
    static short[] tone(double hz,double level,int n,int rate){
        short[] out=new short[n];for(int i=0;i<n;i++)out[i]=(short)Math.round(32767*level*Math.sin(2*Math.PI*hz*i/rate));return out;
    }
    static short[] noise(double level,int n,int seed){
        Random r=new Random(seed);short[] out=new short[n];for(int i=0;i<n;i++)out[i]=(short)(32767*level*(r.nextDouble()*2-1));return out;
    }
    static short[] run(VoiceFx fx,short[] in,int rate){
        short[] out=new short[in.length];int[] sizes={1024,441,128,777};
        for(int at=0,k=0;at<in.length;k++){
            int n=Math.min(sizes[k%4],in.length-at);short[] b=Arrays.copyOfRange(in,at,at+Math.max(n,1024));
            fx.process(b,n,rate);System.arraycopy(b,0,out,at,n);at+=n;
        }
        return out;
    }
    static double rms(short[] x,int from,int to){double s=0;for(int i=from;i<to;i++)s+=(double)x[i]*x[i];return Math.sqrt(s/(to-from))/32768;}
    static double level(short[] x){return 20*Math.log10(Math.max(1e-9,rms(x,x.length/2,x.length)));}
    static int peak(short[] x){int p=0;for(short v:x)p=Math.max(p,Math.abs((int)v));return p;}
    static double part(short[] x,double hz,int rate){
        double a=0,b=0;int from=x.length/2;
        for(int i=from;i<x.length;i++){double w=.5-.5*Math.cos(2*Math.PI*(i-from)/(x.length-from));a+=w*x[i]*Math.cos(2*Math.PI*hz*i/rate);b+=w*x[i]*Math.sin(2*Math.PI*hz*i/rate);}
        return Math.hypot(a,b);
    }
    static VoiceSettings plain(){return initial().chain(0).tone(0).with(REVERB,0).enabled(true);}
    static VoiceFx with(VoiceSettings s){VoiceFx fx=new VoiceFx();fx.set(s);return fx;}
    static void rate(int rate){
        short[] voice=tone(220,.3,rate*2,rate);
        check(Arrays.equals(run(new VoiceFx(),voice,rate),voice),"off must be bit exact");
        check(Math.abs(level(run(with(plain()),voice,rate))-level(voice))<.05,"plain level");
        for(int c=0;c<CHAINS.length;c++)for(int t=0;t<TONES.length;t++){
            short[] out=run(with(initial().chain(c).tone(t).enabled(true)),tone(300,.99,rate,rate),rate);
            check(peak(out)<=29206,"ceiling "+c+"/"+t+" "+peak(out));
            check(level(out)>-30,"audible "+c+"/"+t);
        }
        // Gates close on a quiet room and open for a voice.
        for(int c=1;c<5;c++)check(level(run(with(initial().chain(c).with(REVERB,0).enabled(true)),noise(.004,rate*2,3),rate))<-60,"gate "+c);
        for(float semi:new float[]{-12,-5,3,12}){
            double hz=300*Math.pow(2,semi/12);short[] out=run(with(plain().with(PITCH,semi)),tone(300,.3,rate*2,rate),rate);
            double best=0,at=0;for(double f=100;f<700;f+=1){double p=part(out,f,rate);if(p>best){best=p;at=f;}}
            check(Math.abs(at-hz)<hz*.01,"pitch "+semi+" "+at);check(Math.abs(level(out)-level(voice))<3,"pitch level "+semi+" "+level(out));
        }
        // Reverb rings after the voice, then silence is truly silent after a reset.
        short[] burst=Arrays.copyOf(tone(500,.5,rate/5,rate),rate*3);
        VoiceFx hall=with(plain().with(REVERB,.42f));short[] ring=run(hall,burst,rate);
        check(rms(ring,rate/2,rate)>1e-4 && rms(ring,rate*5/2,rate*3)<1e-4,"tail");
        hall=with(plain().with(REVERB,.42f));run(hall,Arrays.copyOf(burst,rate/4),rate);hall.reset();
        check(peak(run(hall,new short[rate],rate))==0,"no residual voice");
        // Learn a fan-like room, keep the voice.
        VoiceFx fx=with(plain());fx.learn();run(fx,noise(.03,rate*4,5),rate);
        float[] learned=fx.takeLearned();check(!fx.learning() && learned!=null,"learned");
        VoiceSettings s=plain().learned(learned,fx.learnedRate()).with(ROOM,.7f);
        double before=level(noise(.03,rate*2,6)),after=level(run(with(s),noise(.03,rate*2,6),rate));
        check(after<before-10,"room "+before+" -> "+after);
        check(Math.abs(level(run(with(s),voice,rate))-level(voice))<1,"voice kept");
        check(Math.abs(level(run(with(s.with(ROOM,.02f).learned(new float[VoiceFx.BINS],rate)),voice,rate))-level(voice))<.05,"overlap-add is transparent");
        fx.learn();run(fx,new short[rate*4],rate);check(!fx.learning() && fx.takeLearned()==null,"silence is not a room");
        VoiceSettings again=decode(s.chain(3).tone(5).encode());
        check(again.encode().equals(s.chain(3).tone(5).encode()) && again.on && again.chain==3 && again.hasRoom(),"round trip");
        System.out.printf("PASS %d Hz: bypass, 30 presets below -1 dB, gates, pitch, reverb, reset, room %.1f -> %.1f dB%n",rate,before,after);
    }
    public static void main(String[] args)throws Exception{
        if(args.length>0){
            byte[] raw=Files.readAllBytes(Paths.get(args[0]));short[] in=new short[raw.length/2];
            ByteBuffer.wrap(raw).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(in);
            short[] out=run(with(decode(args[2])),in,48000);
            ByteBuffer b=ByteBuffer.allocate(raw.length).order(ByteOrder.LITTLE_ENDIAN);b.asShortBuffer().put(out);Files.write(Paths.get(args[1]),b.array());return;
        }
        rate(48000);rate(44100);
        for(String bad:new String[]{"","1;1;9;0;1;0;","1;1;1;1;NaN;0;","x"})check(!decode(bad).on,"bad settings stay off");
        check(initial().with(PITCH,99).get(PITCH)==12 && initial().with(PITCH,Float.NaN).get(PITCH)==0,"clamp");
        VoiceFx fx=with(initial().chain(1).tone(3).with(PITCH,2).enabled(true));short[] speech=noise(.2,48000*20,9);
        run(fx,speech,48000);long t=System.nanoTime();run(fx,speech,48000);
        System.out.printf("PASS settings; 20 s with every stage took %d ms%n",(System.nanoTime()-t)/1000000);
    }
}
