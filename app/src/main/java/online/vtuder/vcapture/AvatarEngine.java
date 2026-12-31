package online.vtuder.vcapture;

import android.content.*;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.util.AtomicFile;
import java.io.*;
import java.util.concurrent.*;

/** One decoder/render worker, independent of input selection and Android Activities.
 * Only fully rendered frames cross the front/back boundary. */
final class AvatarEngine {
    final Context app;
    final SharedPreferences prefs;
    final AtomicFile saved;
    private final ScheduledThreadPoolExecutor worker=new ScheduledThreadPoolExecutor(1,r->new Thread(r,"VTuber"));
    volatile boolean enabled,preview,flip,blink,lip,idle,react,autoActions,loading,closed;
    volatile int pose,face,fps,sensitivity;
    volatile float x,y,size;
    volatile AvatarRig rig;
    volatile ProjectionActions links;
    void setLinks(int[] selected){
        ProjectionActions next=new ProjectionActions(selected);
        SharedPreferences.Editor editor=prefs.edit();
        for(int i=0;i<ProjectionActions.TYPES.length;i++)editor.putInt("projectionAction"+i,next.get(i));
        editor.apply();links=next;
    }
    volatile String error="",reaction="";
    private volatile Broadcast job;
    private volatile int cue;
    private volatile long until,lastTalk;
    private volatile float envelope;
    private long start;
    private boolean scheduled;
    final Object frames=new Object();
    Bitmap frame,back;
    int generation;
    AvatarEngine(Context context){
        app=context.getApplicationContext();
        prefs=app.getSharedPreferences("avatar-controls",0);
        int[] selected=new int[ProjectionActions.TYPES.length];
        for(int i=0;i<selected.length;i++)selected[i]=prefs.getInt("projectionAction"+i,0);
        links=new ProjectionActions(selected);
        saved=new AtomicFile(new File(app.getNoBackupFilesDir(),"vtuber-project.zip"));
        x=prefs.getFloat("x",1);y=prefs.getFloat("y",1);size=prefs.getFloat("size",.62f);
        flip=prefs.getBoolean("flip",false);blink=prefs.getBoolean("blink",true);
        lip=prefs.getBoolean("lip",true);idle=prefs.getBoolean("idle",true);
        react=prefs.getBoolean("react",true);fps=prefs.getInt("fps",8);
        autoActions=prefs.getBoolean("autoActions",false);
        sensitivity=prefs.getInt("gain",100);
        worker.setKeepAliveTime(3,TimeUnit.SECONDS);worker.allowCoreThreadTimeOut(true);
    }
    void save(){
        prefs.edit().putFloat("x",x).putFloat("y",y).putFloat("size",size).putBoolean("flip",flip)
            .putBoolean("blink",blink).putBoolean("lip",lip).putBoolean("idle",idle).putBoolean("react",react)
            .putBoolean("autoActions",autoActions).putInt("fps",fps).putInt("gain",sensitivity).apply();
    }
    static RectF box(float width,float height,float aspect,float x,float y,float size){
        float h=Math.min(height*size,width/aspect),w=h*aspect;
        float left=(width-w)*x,top=(height-h)*y;
        return new RectF(left,top,left+w,top+h);
    }
    void attach(Broadcast b){
        job=b;b.avatar=this;lastTalk=SystemClock.elapsedRealtime();
        b.inbox.onReaction=e->{
            if(b==job && enabled && !closed && react && !b.done && (!e.event || e.text.contains("初訪問") || e.text.contains("初見") || e.text.contains("初入室") || e.text.contains("1回目")))signal(AvatarMotion.classify(e.event,e.gift,e.price,e.count),!links.replacesReceipt(b.inbox,e));
        };
        b.inbox.onProjection=(entry,manual)->{
            if(b!=job || b.done || closed || !enabled || loading)return;
            AvatarRig current=rig;int move=links.forEntry(entry);
            if(move>0 && current!=null && current.action.start(move,SystemClock.elapsedRealtime(),manual))wake();
        };
        wake();
    }
    void ended(Broadcast b){
        if(job==b){job=null;cue=0;until=0;envelope=0;}
    }
    void close(){
        closed=true;preview=false;enabled=false;worker.shutdownNow();
    }
    synchronized void testCue(int value){until=0;signal(value,true);}
    synchronized void signal(int value,boolean limbs){
        long now=SystemClock.elapsedRealtime();
        if(now<until && cue>value)return;
        cue=value;until=now+(value>=3?3000:1900);
        AvatarRig current=rig;int next=AvatarAction.automatic(value);
        if(limbs && next!=0 && current!=null && react && autoActions && pose==0)current.action.start(next,now,false);
    }
    void cancelAuto(){
        AvatarRig current=rig;
        if(current!=null)current.action.cancelAutomatic(SystemClock.elapsedRealtime());
    }
    void setReaction(boolean on){react=on;cue=0;until=0;if(!on)cancelAuto();}
    void playAction(int n){
        AvatarRig current=rig;
        if(current!=null && current.action.start(n,SystemClock.elapsedRealtime(),true))wake();
    }
    synchronized void wake(){
        if(!closed && !scheduled && rig!=null && (preview || enabled && job!=null)){
            scheduled=true;worker.execute(this::run);
        }
    }
    private void run(){
        try{
            if(!closed && (preview || enabled && job!=null))render();
        }catch(RuntimeException|OutOfMemoryError e){
            error="描画を停止しました。リグを切り替えてください";enabled=false;rig=null;
        }
        synchronized(this){
            scheduled=false;
            if(!closed && rig!=null && (preview || enabled && job!=null)){
                scheduled=true;worker.schedule(this::run,1000/Math.max(8,fps),TimeUnit.MILLISECONDS);
            }
        }
    }
    void commit(AvatarRig current,AvatarLook choice){
        if(closed || loading || rig!=current)return;
        prefs.edit().putString(current.styleKey,choice.style.encode()).apply();
        current.look=choice;wake();
    }
    void previewLook(AvatarRig current,AvatarLook choice,java.util.function.Consumer<Bitmap> done){
        if(closed || current!=rig)return;
        worker.execute(()->{
            if(closed || current!=rig)return;
            Bitmap frame=null;
            try{
                frame=buffer(current);
                current.render(frame,0,pose,face,0,false,false,false,flip,choice);
            }catch(RuntimeException|OutOfMemoryError ex){frame=null;}
            done.accept(frame);
        });
    }
    private static Bitmap buffer(AvatarRig model){
        float scale=Math.min(576f/model.h,480f/model.w);
        return Bitmap.createBitmap(Math.round(model.w*scale),Math.round(model.h*scale),Bitmap.Config.ARGB_8888);
    }
    private void render(){
        AvatarRig model=rig;if(model==null)return;
        long now=SystemClock.elapsedRealtime();
        Broadcast b=job;boolean mic=b!=null && !b.done && b.mix.mic.sending() && b.mix.voice>0;
        envelope=AvatarMotion.level(mic,mic?b.mix.peak:0,sensitivity,envelope);
        int mouth=AvatarMotion.mouth(envelope);
        if(mouth>0 || !mic)lastTalk=now;
        int which=react && now<until?cue:react && mic && now-lastTalk>20000?5:0;
        int p=pose,faceIndex=face;
        if(which!=0){
            if(p==0)p=model.choice(model.poses,AvatarMotion.pose(which));
            if(faceIndex==0 && (which==3 || which==4))faceIndex=model.choice(model.faces,"笑顔");
        }
        model.action.sample(now);
        String gesture=model.action.label(now);
        reaction=gesture.isEmpty()?AvatarMotion.label(which):gesture;
        if(back==null)back=buffer(model);
        model.render(back,(now-start)*.001f,p,faceIndex,mouth,idle,blink,lip,flip);
        synchronized(frames){Bitmap tmp=frame;frame=back;back=tmp;generation++;}
    }
    // A replacement is committed only after validation and an off-air first frame.
    synchronized void load(Uri uri,boolean reset){
        if(loading || closed)return;
        loading=true;error="";
        worker.execute(()->{
            try{
                byte[] bytes=null;AvatarRig model;
                if(uri!=null){
                    try(InputStream in=app.getContentResolver().openInputStream(uri)){
                        if(in==null)throw new IOException("ZIPを開けません");
                        bytes=AvatarRig.read(in,AvatarRig.MAX);
                    }
                    model=AvatarRig.load(new ByteArrayInputStream(bytes));
                }else{
                    try(InputStream in=!reset && saved.getBaseFile().exists()?saved.openRead():app.getAssets().open(AvatarRig.SAMPLE)){
                        model=AvatarRig.load(in);
                    }
                }
                String encoded=prefs.getString(model.styleKey,"");
                if(encoded.isEmpty() && AvatarRig.BUNDLED.equals(model.styleKey))encoded=prefs.getString(AvatarRig.OLD,"");
                if(!encoded.isEmpty())model.look=new AvatarLook(model,new AvatarLook.Style(encoded));
                Bitmap first=buffer(model);model.render(first,0,0,0,0,idle,blink,lip,flip);
                if(closed)return;
                if(bytes!=null){
                    FileOutputStream out=saved.startWrite();
                    try{out.write(bytes);saved.finishWrite(out);}
                    catch(IOException e){saved.failWrite(out);throw e;}
                }else if(reset)saved.delete();
                pose=face=cue=0;until=0;envelope=0;start=lastTalk=SystemClock.elapsedRealtime();
                synchronized(frames){back=null;frame=first;generation++;rig=model;}
            }catch(Exception|OutOfMemoryError|StackOverflowError e){
                error=e instanceof IOException && e.getMessage()!=null && e.getMessage().matches(".*[ぁ-んァ-ヶ一-龯].*")?
                    e.getMessage():"リグの読込に失敗しました。ZIPと空きメモリを確認してください";
            }finally{loading=false;wake();}
        });
    }
}
