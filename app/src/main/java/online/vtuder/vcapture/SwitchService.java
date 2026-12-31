package online.vtuder.vcapture;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.media.projection.*;
import android.os.*;
import static online.vtuder.vcapture.SourceSwitch.*;

/** Foreground upload remains live while the system picker or a shared app is visible. */
public final class SwitchService extends Service {
    private static final int ID=85;
    private static final String CHANNEL="vcapture-live-switch";
    private static SwitchService owner;
    private Broadcast job;
    private MediaProjection token;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private PendingIntent action(String name,int id){
        return PendingIntent.getService(this,id,new Intent(this,SwitchService.class).setAction(name),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    }
    private Notification notice(){
        Intent open=new Intent(this,StudioActivity.class).putExtra("switch",job.mode==Broadcast.SWITCH).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent launch=PendingIntent.getActivity(this,85,open,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b=new Notification.Builder(this,CHANNEL).setSmallIcon(android.R.drawable.presence_video_online)
            .setContentTitle(job.lan!=null?"Wi-Fi テスト・配信中":job.rehearsal?"リハーサル・外部送信なし":job.mode==Broadcast.STUDIO?"V Capture　今だけ配信":"V Capture　切替配信")
            .setContentText(job.desk.status()+"　"+job.mix.mic.status())
            .setOngoing(true).setOnlyAlertOnce(true)
            .setContentIntent(launch);
        if(job.tools.sharing!=null){
            b.setContentText(ScreenActions.summary(job)).setVisibility(Notification.VISIBILITY_PRIVATE);
            ScreenActions.add(b,this,job,launch);
            return b.build();
        }
        b.addAction(new Notification.Action.Builder(null,"待機画面",action("hold",86)).build());
        if(job.mix.mic.capturing())b.addAction(new Notification.Action.Builder(null,job.mix.mic.sending()?"ミュート":"ミュート解除",
            action(job.mix.mic.sending()?"mute":"unmute",87)).build());
        return b.addAction(new Notification.Action.Builder(null,"配信停止",action("end",88)).build()).build();
    }
    static boolean microphone(Broadcast b,boolean on){
        SwitchService s=owner;
        if(s==null || s.job!=b || b.done || b.show.stopped)return false;
        s.foreground(s.token!=null,on);s.last=null;return true;
    }
    private void foreground(boolean projection){foreground(projection,job.mix.mic.wanted());}
    private void foreground(boolean projection,boolean mic){
        int type=projection?ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION:ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC;
        if(!projection && activeUsb!=null && job.desk.route.current().input==activeUsb){
            type=ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE;
            mic|=usbAudio;
        }
        if(mic && Build.VERSION.SDK_INT>=30)type|=ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
        startForeground(ID,notice(),type);
    }
    private UsbFeed activeUsb;
    private boolean usbAudio;
    static boolean beginUsb(Broadcast b,UsbFeed feed,boolean audio){
        SwitchService s=owner;
        if(s==null || s.job!=b || b.done || b.show.stopped || b.desk.route.current().input!=feed)
            throw new IllegalStateException();
        s.activeUsb=feed;s.usbAudio=audio;
        try{s.foreground(false);}
        catch(RuntimeException e){
            s.usbAudio=false;
            try{s.foreground(false);}
            catch(RuntimeException failed){s.activeUsb=null;throw failed;}
        }
        s.last=null;return s.usbAudio;
    }
    static void endUsb(Broadcast b,UsbFeed feed){
        SwitchService s=owner;
        if(s==null || s.job!=b || s.activeUsb!=feed)return;
        s.activeUsb=null;s.usbAudio=false;s.last=null;
        if(!b.done && !b.show.stopped)try{s.foreground(s.token!=null);}
        catch(RuntimeException e){Trace.note("USB終了後の通知更新を保留");}
    }
    private String last;
    private final Runnable refresh=new Runnable(){
        public void run(){
            if(job==null || job.done)return;
            String status=job.desk.status()+ScreenActions.summary(job);
            if(!status.equals(last)){
                last=status;
                try{getSystemService(NotificationManager.class).notify(ID,notice());}catch(RuntimeException ignored){}
            }
            ui.postDelayed(this,500);
        }
    };
    public int onStartCommand(Intent intent,int flags,int id){
        if(intent==null){stopSelf();return START_NOT_STICKY;}
        String cmd=intent.getAction();
        if(cmd!=null){
            if(job==null || job.done){stopSelf();return START_NOT_STICKY;}
            if(ScreenActions.handle(job,cmd)){last=null;return START_NOT_STICKY;}
            if("end".equals(cmd))job.stop();
            if("mute".equals(cmd) || "unmute".equals(cmd))job.mix.mic.mute("mute".equals(cmd));
            if("hold".equals(cmd)){job.desk.select(HOLD,null);release(job,null);}
            return START_NOT_STICKY;
        }
        Broadcast current=Broadcast.active;
        if(current==null || current.desk==null || current.done){stopSelf();return START_NOT_STICKY;}
        job=current;owner=this;
        try{
            getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel(CHANNEL,"切替配信",NotificationManager.IMPORTANCE_LOW));
            foreground(false);job.start(null);refresh.run();
        }catch(Exception e){job.finish("配信を開始できません。通知とマイクの設定をご確認ください。");stopSelf();}
        return START_NOT_STICKY;
    }
    static void project(Broadcast b,Intent data,int w,int h,boolean sound){
        SwitchService s=owner;
        if(s==null || b!=s.job || b.done || b.show.stopped)return;
        try{
            if(!PrivacyOptions.start(b,()->{
                b.desk.select(HOLD,null);b.desk.note="通知抑制を確認できず待機に戻りました";release(b,null);
            })){
                b.desk.note="通知対策の検知サービスとアクセスを確認してください";return;
            }
            s.foreground(true);
            MediaProjection p=s.getSystemService(MediaProjectionManager.class).getMediaProjection(Activity.RESULT_OK,data);
            if(p==null)throw new IllegalStateException();
            s.token=p;
            p.registerCallback(new MediaProjection.Callback(){
                public void onStop(){
                    if(owner!=s || s.token!=p)return;
                    b.desk.select(HOLD,null);b.desk.note="画面共有終了・待機中";Trace.note("Androidの画面共有が終了・待機へ切替");
                    release(b,p);
                }
            },s.ui);
            b.desk.select(SCREEN,new SwitchDesk.Share(p,w,h,sound));
        }catch(Exception e){
            b.desk.select(HOLD,null);b.desk.note="画面共有を開始できません";
            release(b,null);
        }
    }
    static void release(Broadcast b,MediaProjection expected){
        SwitchService s=owner;
        if(s==null || s.job!=b || (expected!=null && s.token!=expected))return;
        PrivacyOptions.end(b);s.last=null;
        MediaProjection old=s.token;s.token=null;
        if(old!=null)try{old.stop();}catch(Exception ignored){}
        if(!b.done && !b.show.stopped)try{s.foreground(false);}catch(Exception ignored){
            b.systemStop("画面共有終了後のバックグラウンド配信をAndroidが許可しませんでした");
        }
    }
    static void end(Broadcast b){
        SwitchService s=owner;
        if(s!=null && s.job==b){
            release(b,null);s.ui.removeCallbacksAndMessages(null);
            s.stopForeground(STOP_FOREGROUND_REMOVE);s.stopSelf();
        }
    }
    public void onTimeout(int startId,int type){if(job!=null)job.systemStop("Androidのバックグラウンド実行時間の上限で配信を終了しました");stopSelf();}
    public void onDestroy(){
        if(job!=null){if(!job.done)job.stop();release(job,null);}
        ui.removeCallbacksAndMessages(null);
        if(owner==this)owner=null;
        super.onDestroy();
    }
    public IBinder onBind(Intent i){return null;}
}
