package online.vtuder.vcapture;
import java.util.*;
import static online.vtuder.vcapture.SourceSwitch.*;
import android.content.Context;

class BgmSettings {
    static class Song {String name="sample";int uri;Song(int id){uri=id;}}
    static class Playlist {
        String name="list";
        ArrayList<Song> songs=new ArrayList<>();
        volatile boolean single,loop,shuffle;
        Playlist(int... ids){for(int id:ids)songs.add(new Song(id));}
    }
    Playlist p=new Playlist(1,2);
    boolean enabled=true;
    BgmSettings(Context c){}
    Playlist current(){return p;}
    static int volume(Context c){return 25;}
}
class Trace {static void note(String n){}}
class AudioDesk implements AutoCloseable {
    static final java.util.concurrent.atomic.AtomicInteger live=new java.util.concurrent.atomic.AtomicInteger();
    private int id,n;
    AudioDesk(Commentary c){live.incrementAndGet();}
    boolean openMusic(Context c,int file){id=file;return file>0;}
    int rate(){return 48000;}
    void rewind(){n=0;}
    int musicBlock(short[] out){
        if(n++==0){Arrays.fill(out,(short)(1000*id));return 1024;}
        return 0;
    }
    public void close(){live.decrementAndGet();}
}
public final class BgmTest {
    static final Random rnd=new Random(19);
    static void queue(int hz)throws Exception{
        BgmOrder order=BgmOrder.start(3,0,false,rnd);
        BgmStream q=new BgmStream(order);
        q.begin(order,hz);
        short[] pairs=new short[hz/5];
        for(int i=0;i<pairs.length;i+=2){pairs[i]=(short)(i/2);pairs[i+1]=(short)(-i/2);}
        q.push(pairs,hz/10);q.end();
        short[] buf=new short[2048];
        int pos=0;
        for(int kind:new int[]{HOLD,USB,IPHONE,ANDROID,SCREEN,GAME,-1}){
            assert !q.read(buf,512,STUDIO,false) && !q.read(buf,512,VIDEO,false);
            assert !q.read(buf,512,kind,true);
            int count=kind<0?600:700;
            assert q.read(buf,count,kind,false);
            for(int i=0;i<count;i++){
                double sample=Math.min(hz/10-1,(pos+i)*hz/48000.0);
                assert Math.abs(buf[i*2]-sample)<=.51 && Math.abs(buf[2*i+1]+sample)<=.51;
            }
            pos+=count;
        }
        assert q.empty() && !q.read(buf,1024,HOLD,false);
    }
    static void order(){
        for(int n=1;n<=40;n++){
            BgmOrder start=BgmOrder.start(n,-1,false,rnd);
            for(int i=0;i<n;i++){assert start.index==i;start=start.next(false,false,false,rnd);}
            assert start==null;
            BgmOrder q=BgmOrder.start(n,n-1,true,rnd);assert q.index==n-1;
            for(int pass=0;pass<50;pass++){
                Set<Integer> played=new HashSet<>();
                for(int i=0;i<n;i++){
                    int old=q.index;assert played.add(old);
                    assert q.next(true,false,true,rnd)==q;
                    q=q.next(false,true,true,rnd);assert n==1 || q.index!=old;
                }
            }
        }
    }
    static void mix()throws Exception{
        Commentary m=new Commentary(false);m.setLevel(GAME,50);m.master=50;
        short[] buf=new short[2048],voice=new short[1024],track=new short[2048];
        Arrays.fill(buf,(short)8000);Arrays.fill(track,(short)12000);
        m.mix(buf,voice,1024,48000,GAME,track);
        assert buf[0]==3500 && m.meters.bgm==3000 && m.meters.input==4000 && m.meters.output==3500;
        m.setLevel(GAME,0);m.mix(buf,voice,1024,48000,GAME,track);
        assert buf[0]==1500 && m.meters.input==0;
        m.bgmVolume=0;m.mix(buf,voice,1024,48000,GAME,track);
        assert buf[0]==0 && m.meters.bgm==0;
        m.bgmVolume=m.master=100;m.setLevel(GAME,100);
        Arrays.fill(buf,Short.MAX_VALUE);m.mix(buf,voice,1024,48000,GAME,track);
        assert buf[0]>28000 && buf[0]<Short.MAX_VALUE;
        m.master=0;m.mix(buf,voice,1024,48000,GAME,track);
        assert buf[0]==0 && m.meters.output==0;
    }
    static void expect(BgmPlayer player,int id)throws Exception{
        short[] data=new short[2048];int t=0;
        while(!player.read(data,1024,GAME)){if(++t==1000)throw new AssertionError(player.status());Thread.sleep(1);}
        for(short sample:data)assert sample==id*1000;
    }
    static void worker()throws Exception{
        BgmPlayer b=new BgmPlayer(new Context(),new Commentary(false));
        try{
            b.start();Thread.sleep(25);
            short[] buf=new short[2048];assert !b.read(buf,1024,VIDEO);
            assert b.status().equals("自動休止");
            expect(b,1);b.toggle();assert !b.read(buf,1024,GAME);
            b.toggle();expect(b,2);Thread.sleep(8);assert !b.read(buf,1024,HOLD);assert !b.active();
            b.library.p=new BgmSettings.Playlist(3,4);b.library.p.loop=true;b.select(-1);
            for(int i=0;i<42;i++)expect(b,3+i%2);
            b.next();expect(b,3);b.library.p.single=true;b.select(1);
            for(int i=0;i<20;i++)expect(b,4);
            b.library.p=new BgmSettings.Playlist(0,1,2);b.select(0);expect(b,1);
            b.library.p=new BgmSettings.Playlist(0,0);b.library.p.loop=true;b.select(0);
            for(int i=0;b.active() && i<1000;i++){b.read(buf,1024,USB);Thread.sleep(1);}
            assert b.status().equals("読込失敗");
            b.library.p=new BgmSettings.Playlist(1);b.library.p.loop=true;b.select(0);Thread.sleep(20);
        }finally{b.close();}
        for(int i=0;i<1000 && AudioDesk.live.get()>0;i++)Thread.sleep(1);
        assert AudioDesk.live.get()==0;
    }
    public static void main(String[] args)throws Exception{
        for(int hz:new int[]{8000,16000,22050,24000,32000,44100,48000,96000})queue(hz);
        order();mix();worker();
        System.out.println("BGM PCM, pause/resume, shuffle, list switch, repeat, skip, stop, mixer and worker cleanup OK");
    }
}
