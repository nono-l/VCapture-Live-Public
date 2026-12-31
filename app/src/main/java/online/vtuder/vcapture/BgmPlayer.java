package online.vtuder.vcapture;

import android.content.Context;
import java.util.Random;

/** Decode on a replaceable worker. The AAC thread never opens files or waits for a decoder. */
final class BgmPlayer {
    final BgmSettings library;
    private final Context app;
    private volatile Session session;
    private volatile boolean paused,blocked,playing;
    private boolean closed,started;
    private final Random random=new Random();

    BgmPlayer(Context context,Commentary mix){
        app=context;library=new BgmSettings(app);
        mix.bgmVolume=BgmSettings.volume(app);
    }
    synchronized void start(){
        if(closed || started)return;
        started=true;
        if(library.enabled)select(-1);
    }
    synchronized void close(){closed=true;off();}
    synchronized void off(){
        Session old=session;
        session=null;paused=false;playing=false;
        if(old!=null)old.interrupt();
    }
    synchronized void select(int index){
        BgmSettings.Playlist p=library.current();
        if(p==null || p.songs.isEmpty())return;
        launch(p,BgmOrder.start(p.songs.size(),index,p.shuffle && !p.single,random));
    }
    private void launch(BgmSettings.Playlist p,BgmOrder song){
        if(closed || !started)return;
        off();
        Session worker=new Session(p,song);session=worker;worker.start();
    }
    synchronized void next(){
        Session s=session;
        if(!active()){select(-1);return;}
        launch(s.list,s.stream.song.next(false,true,s.list.shuffle && !s.list.single,random));
    }
    synchronized void toggle(){
        if(!active())select(-1);
        else paused=!paused;
    }
    boolean active(){Session s=session;return s!=null && !s.ended;}
    boolean paused(){return paused;}
    int current(){Session s=session;return s==null?-1:s.stream.song.index;}
    String status(){
        Session s=session;
        if(library.current()==null)return "未選択";
        if(s==null)return "オフ";
        if(s.ended)return s.failed?"読込失敗":"終了";
        if(paused)return "一時停止";
        if(blocked)return "自動休止";
        return playing?"再生中":"読込中";
    }
    String caption(){
        Session s=session;
        if(s==null)return library.current()==null?"配信前に音源を登録":library.current().name;
        return s.list.name+"  /  "+s.list.songs.get(s.stream.song.index).name;
    }
    boolean read(short[] dst,int frames,int source){
        blocked=BgmStream.excluded(source);
        Session s=session;
        if(s==null || s.ended)return false;
        boolean data=s.stream.read(dst,frames,source,paused);
        if(s!=session)return false;
        if(s.finished && s.stream.empty())s.ended=true;
        playing=data;
        return data;
    }
    private final class Session extends Thread {
        final BgmStream stream;
        final BgmSettings.Playlist list;
        volatile boolean failed,finished,ended;
        Session(BgmSettings.Playlist p,BgmOrder song){super("V Capture BGM");stream=new BgmStream(song);list=p;}
        boolean cancelled(){return session!=this || isInterrupted();}
        public void run(){
            BgmOrder order=stream.song;
            int errors=0;
            short[] pcm=new short[2048];
            try{
                while(order!=null && !cancelled()){
                    int index=order.index;
                    try(AudioDesk track=new AudioDesk(new Commentary(false))){
                        if(!track.openMusic(app,list.songs.get(index).uri))throw new java.io.IOException();
                        do{
                            stream.begin(order,track.rate());
                            long total=0;
                            while(!cancelled()){
                                int frames=track.musicBlock(pcm);
                                if(frames==0)break;
                                stream.push(pcm,frames);total+=frames;
                            }
                            if(cancelled())return;
                            if(total==0)throw new java.io.IOException();
                            stream.end();errors=0;
                            order=order.next(list.single,list.loop,list.shuffle,random);
                            if(order==null || order.index!=index)break;
                            track.rewind();
                        }while(!cancelled());
                    }catch(InterruptedException quit){return;}
                    catch(Exception e){
                        if(cancelled())return;
                        Trace.note("BGM "+(index+1)+" 曲目を再生できません。音源を確認してください");
                        if(++errors>=list.songs.size() || list.single || order==null){failed=true;return;}
                        order=order.next(false,list.loop,list.shuffle,random);
                        if(order==null)failed=true;
                    }
                }
            }finally{finished=true;}
        }
    }
}
