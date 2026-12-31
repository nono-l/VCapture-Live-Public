package online.vtuder.vcapture;

import java.util.Arrays;
import java.util.concurrent.ArrayBlockingQueue;

/** One decoder thread produces 48 kHz stereo. Only the program clock consumes it. */
final class BgmStream {
    private static final int RATE=48000;
    private static final class Block {
        final short[] pcm=new short[2048];
        final BgmOrder song;
        int size;
        Block(BgmOrder index){song=index;}
    }
    private final ArrayBlockingQueue<Block> ready=new ArrayBlockingQueue<>(16);
    private Block writing,playing;
    private int offset,phase,rate,left,right;
    private boolean first;
    volatile BgmOrder song;
    BgmStream(BgmOrder start){song=start;}
    boolean empty(){return playing==null && ready.isEmpty();}
    void begin(BgmOrder index,int hz){
        if(hz<8000 || hz>96000)throw new IllegalArgumentException();
        writing=new Block(index);rate=hz;phase=0;first=true;
    }
    void push(short[] stereo,int frames)throws InterruptedException{
        for(int i=0;i<frames;i++){
            int l=stereo[2*i],r=stereo[2*i+1];
            if(!first)interval(l,r);
            left=l;right=r;first=false;
        }
    }
    private void interval(int l,int r)throws InterruptedException{
        while(phase<RATE){
            float f=phase/(float)RATE;
            writing.pcm[writing.size++]=(short)Math.round(left+(l-left)*f);
            writing.pcm[writing.size++]=(short)Math.round(right+(r-right)*f);
            if(writing.size==writing.pcm.length){
                ready.put(writing);writing=new Block(writing.song);
            }
            phase+=rate;
        }
        phase-=RATE;
    }
    void end()throws InterruptedException{
        if(!first)interval(left,right);
        if(writing.size>0)ready.put(writing);
        writing=null;
    }
    static boolean excluded(int kind){return kind==SourceSwitch.VIDEO || kind==SourceSwitch.STUDIO;}
    boolean read(short[] out,int frames,int kind,boolean paused){
        if(paused || excluded(kind))return false;
        int pos=0,n=frames*2;
        while(pos<n){
            if(playing==null){
                playing=ready.poll();offset=0;
                if(playing==null)break;
                song=playing.song;
            }
            int count=Math.min(n-pos,playing.size-offset);
            System.arraycopy(playing.pcm,offset,out,pos,count);
            offset+=count;pos+=count;
            if(offset==playing.size)playing=null;
        }
        if(pos<n)Arrays.fill(out,pos,n,(short)0);
        return pos>0;
    }
}
