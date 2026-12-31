package online.vtuder.vcapture;

import android.content.*;
import android.media.projection.*;
import android.net.Uri;
import android.os.*;
import java.io.*;

/** Only the live session is held by the service. No activity or secret goes into a saved state. */
final class Broadcast {
    static final int FILE=0,SCREEN=1,USB=2,STUDIO=3,SWITCH=4,CAST=5,ANDROID_CAST=6;
    final BgmPlayer bgm;
    CastWire.Sender castOut;
    volatile AvatarEngine avatar;
    final RoomInbox inbox=new RoomInbox();
    final GiftImages<android.graphics.Bitmap> gifts;
    void onAir(){
        if(live)return;
        if(!rehearsal)inbox.history=ListenerHistory.session(app);
        try{inbox.start(RoomPanel.read(app),rehearsal,pass);}
        catch(RuntimeException ignored){Trace.note("コメント受信の初期化に失敗");}
        if(linked)status="RTMP送信中・公開は公式画面で確認";
        live=true;
    }
    LanServer lan;
    final LivePreview mirror;
    volatile LanServer remote;
    volatile RemoteDesk controls;
    synchronized boolean reserve(LanServer server){
        if(!live || done || show.stopped || remote!=null)return false;
        tools.pass=pass;
        controls=new RemoteDesk(inbox,mirror,rehearsal,key->{
            android.graphics.Bitmap bitmap=gifts.lookup(key);
            if(bitmap==null)return null;
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            return bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out)?out.toByteArray():null;
        },tools);
        remote=server;return true;
    }
    synchronized void disconnectRemote(LanServer server){
        if(server==null || server!=remote)return;
        remote=null;server.close();controls.close();controls=null;
    }
    SwitchDesk desk;
    StudioFeed studio;
    static volatile Broadcast active;
    final int mode,width,height,density,inputWidth,inputHeight;
    final Context app;
    final Uri uri;
    final Input usb;
    final boolean program,rehearsal,linked;
    final Show show=new Show();
    final Commentary mix;
    final Encoding encoding;
    volatile String encodingInfo;
    final Handler main=new Handler(Looper.getMainLooper());
    Publisher.Endpoint address;
    private final ShowroomAccess lookup;
    volatile boolean live,done;
    volatile int cycle;
    volatile long pos;
    volatile android.view.Surface preview;
    final RemoteTools tools;
    java.lang.ref.WeakReference<MicControl> localMic;
    volatile boolean listen,pass;
    volatile String status="準備中…";
    volatile MediaProjection projection;
    private volatile boolean launched;
    private volatile String stopReason;
    void systemStop(String why){
        if(done || show.stopped)return;
        stopReason=why;Trace.note(why);stop();
    }
    private void micChanged(){
        if(done || show.stopped || active!=this)return;
        LiveMic mic=mix.mic;
        Trace.note(mic.status());
        if(mic.state()==LiveMic.State.OFF || mic.state()==LiveMic.State.FAILED){
            if(!MicControl.service(this,false))Trace.note("マイク解除後の通知更新を保留");
            if(mic.state()==LiveMic.State.FAILED)
                android.widget.Toast.makeText(app,"マイクを使えません。配信を続けます。「再試行」で再接続できます",android.widget.Toast.LENGTH_LONG).show();
        }
        if(mode==SCREEN)ProjectionService.update(this);
    }
    String capKey;
    int minimum=48;
    boolean retryLower;
    void rememberLimit(int value){
        if(capKey==null || value>=encoding.kbps || value<minimum)return;
        SharedPreferences prefs=app.getSharedPreferences("live-options",Context.MODE_PRIVATE);
        prefs.edit().putInt(capKey,Math.min(value,prefs.getInt(capKey,encoding.kbps))).apply();
    }
    Broadcast(Context context,int type,int w,int h,int dpi,Uri file,Input camera,boolean source,
              Publisher.Endpoint endpoint,Commentary controls,Encoding options,int inputW,int inputH,boolean sr,boolean probe,boolean obs){
        inputWidth=inputW;inputHeight=inputH;show.net.setShowroom(sr,probe);
        app=context.getApplicationContext();
        gifts=new GiftImages<>(new File(app.getCacheDir(),"showroom-gifts"),GiftBitmap::decode,inbox::imageReady,GiftImages::download);
        inbox.images=gifts;
        mode=type;width=w;height=h;density=dpi;uri=file;usb=camera;
        program=source;address=endpoint;mix=controls;encoding=options;
        bgm=mode==FILE || mode==STUDIO?null:new BgmPlayer(app,mix);
        tools=new RemoteTools(r->main.post(r),mix,on->MicControl.remote(this,on),
            ()->this==active && live && !done && !show.stopped);
        mirror=new LivePreview(options.interval);show.net.mirror=mirror;
        lookup=obs?new ShowroomAccess():null;
        mix.mic.listen(()->main.post(this::micChanged));
        rehearsal=endpoint==null && !obs;if(rehearsal)show.net.rehearse();
        linked=ShowroomPolicy.linked(obs,ShowroomPortal.enabled(app),rehearsal);
        if(linked && app.getSharedPreferences("live-options",Context.MODE_PRIVATE).getBoolean("sr-session",false))
            inbox.session=ShowroomPortal.session();
    }
    synchronized void start(MediaProjection projection){
        if(launched || done){if(projection!=null)projection.stop();return;}
        this.projection=projection;launched=true;
        new Thread(this::run,"V Capture live").start();
    }
    synchronized void stop(){
        if(done)return;
        if(bgm!=null)bgm.close();
        if(castOut!=null)new Thread(castOut::close,"Stop cast").start();
        status="停止中…";disconnectRemote(remote);mix.mic.close();show.cancel();if(lan!=null)lan.close();if(lookup!=null)lookup.cancel();
        if(!launched)finish("配信をキャンセルしました");
    }
    synchronized void finish(String text){
        if(done)return;
        if(bgm!=null)bgm.close();
        if(castOut!=null)new Thread(castOut::close,"Close cast").start();
        inbox.onReaction=null;inbox.onProjection=null;if(avatar!=null)avatar.ended(this);
        disconnectRemote(remote);mix.mic.close();inbox.close();address=null;status=stopReason==null?text:stopReason;live=false;done=true;
        if(active==this)active=null;
        if(desk!=null)main.post(()->SwitchService.end(this));
        if(mode==SCREEN)main.post(()->{
            if(projection!=null)projection.stop();
            ProjectionService.end(this);
        });
    }
    private void run(){
        String result="最後まで配信しました";
        boolean failed=false;
        try(AudioDesk desk=new AudioDesk(mix)){
            if(show.stopped)return;
            if(lan!=null){
                if(!rehearsal || pass || encoding.kbps>8000)throw new Trace.Fault("Wi-Fi テストは再圧縮あり・映像 8000 kbps 以下でお試しください");
                Trace.step("Wi-Fi テスト・視聴ページの準備");
                lan.open(name->app.getAssets().open(name),encoding.interval);
                show.net.tap=lan;
            }
            if(castOut!=null){
                if(!rehearsal || mode!=SCREEN || lan!=null || linked)throw new Trace.Fault("キャスト送信設定を確認してください");
                show.net.tap=castOut;castOut.watch();
            }
            if(this.desk!=null)this.desk.prepare();
            if(show.stopped)return;
            if(lookup!=null){
                status="SHOWROOM 配信先を取得中…";
                Trace.step("SHOWROOM OBS 配信先取得（HTTPS）");
                String access;
                try{access=new StreamVault(app,true).access("",false);}
                catch(IOException e){throw new Trace.Fault("OBSアクセスキーを読み込めません。再入力してください。");}
                if(show.stopped)return;
                address=lookup.fetch(access);
                if(show.stopped)return;
                Trace.note("✓ SHOWROOM 配信先取得成功  "+(address.tls?"RTMPS":"RTMP"));
            }
            Trace.step("音声入力の準備");status="音声を準備中…";desk.studio=program?studio:null;
            desk.switcher=this.desk;desk.privacy=tools;
            if(bgm!=null && castOut==null){desk.bgm=bgm;bgm.start();}
            desk.prepare(app,uri,projection,mode!=STUDIO && this.desk==null && program,encoding.aac);
            show.net.setEncodingRates(pass?0:encoding.kbps,encoding.aac);
            status=rehearsal?"リハーサル準備中…":"映像と配信先を準備中…";
            if(mode==FILE && pass){
                Trace.step("MP4 無変換・ファイルを開く");
                ParcelFileDescriptor fd=app.getContentResolver().openFileDescriptor(uri,"r");
                if(fd==null)throw new FileNotFoundException();
                Trace.step("MP4 無変換・映像トラック解析");
                try(Movie movie=new Movie(new ParcelFileDescriptor.AutoCloseInputStream(fd))){
                    encodingInfo="映像は元のまま  "+movie.width+" × "+movie.height+"  /  AAC "+encoding.aac+" kbps";
                    show.run(address,movie,desk,mix,(time,round)->{pos=time;cycle=round;if(!linked)status="配信中";onAir();});
                }
            }else{
                Realtime.run(this,desk);
            }
        }catch(Exception caught){
            if(!show.stopped){
                failed=true;
                Exception e=show.net.original(caught);
                if(e instanceof android.media.MediaCodec.CodecException)EncoderSetup.codecError(e);
                String known=(e instanceof AudioDesk.Problem || e instanceof Movie.Unsupported ||
                    e instanceof EncoderSetup.Failure || e instanceof Publisher.Rejected)?e.getMessage():null;
                result=Trace.failure(e,known);
                Publisher.Uplink u=show.net.uplink;
                if(capKey!=null && !(e instanceof Publisher.Rejected) && u.suggested>0 && u.suggested<u.target){
                    int next=Math.max(minimum,u.suggested);
                    if(next<u.target){
                        rememberLimit(next);
                        String msg="送信遅延のため次回の映像上限を "+next+" kbps に変更";
                        Trace.note(msg);result+="\n"+msg;
                    }
                }
                if(!rehearsal && !show.net.attempted)Trace.note("RTMP 接続前に停止");
            }
        }finally{
            if(lan!=null)lan.close();
            show.net.close();
            Trace.note((failed?"異常終了":show.stopped?"停止":"完了")+"  "+show.net.totals());
            if(lan!=null){
                String report=lan.report();Trace.note("Wi-Fi テスト終了  "+report);
                finish((failed?result:"Wi-Fi テスト終了")+"\n"+report);
            }else if(castOut!=null)finish(failed?"キャストを終了しました。受信端末の状態をご確認ください。\n"+result:"キャスト送信を終了しました");
            else if(rehearsal && (show.stopped || result.equals("最後まで配信しました")))finish("リハーサル終了　外部送信なし");
            else finish(show.stopped?(linked?"RTMP送信終了・公式のライブ終了も確認してください":"配信を停止しました"):result);
        }
    }
}
