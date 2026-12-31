package online.vtuder.vcapture;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.media.projection.*;
import android.os.*;

public final class ProjectionService extends Service {
    private static final String CHANNEL="capture-screen";
    private static ProjectionService owner;
    private Broadcast job;
    static void end(Broadcast b){
        if(owner!=null && owner.job==b){PrivacyOptions.end(b);owner.stopForeground(STOP_FOREGROUND_REMOVE);owner.stopSelf();}
    }
    private Notification notice(){
        PendingIntent open=PendingIntent.getActivity(this,0,new Intent(this,job.castOut==null?LiveActivity.class:CastSendActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP),PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder n=new Notification.Builder(this,CHANNEL).setSmallIcon(android.R.drawable.presence_video_online)
            .setContentTitle(job.castOut!=null?"V Capture　Android キャスト送信":job.lan!=null?"Wi-Fi テスト・画面共有":"V Capture　画面共有")
            .setOngoing(true).setOnlyAlertOnce(true).setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentText(ScreenActions.summary(job)).setContentIntent(open);
        ScreenActions.add(n,this,job,open);
        return n.build();
    }
    private String last;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final Runnable refresh=new Runnable(){
        public void run(){
            if(job==null || job.done || job.show.stopped)return;
            String value=ScreenActions.summary(job);
            if(!value.equals(last)){last=value;update(job);}
            ui.postDelayed(this,500);
        }
    };
    static boolean microphone(Broadcast b,boolean on){
        ProjectionService s=owner;
        if(s==null || s.job!=b || b.done || b.show.stopped)return false;
        s.foreground(on);return true;
    }
    private void foreground(boolean mic){
        int type=ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION;
        if(Build.VERSION.SDK_INT>=30 && mic)type|=ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
        startForeground(81,notice(),type);
    }
    static void update(Broadcast b){
        if(owner!=null && owner.job==b && !b.done)
            try{owner.getSystemService(NotificationManager.class).notify(81,owner.notice());}catch(RuntimeException ignored){}
    }
    @SuppressWarnings("deprecation")
    public int onStartCommand(Intent intent,int flags,int id){
        if(intent==null){stopSelf();return START_NOT_STICKY;}
        if(ScreenActions.handle(job,intent.getAction()) || intent.getAction()!=null){
            if(job==null)stopSelf();return START_NOT_STICKY;
        }
        job=Broadcast.active;owner=this;
        if(job==null || job.mode!=Broadcast.SCREEN){job=null;stopSelf();return START_NOT_STICKY;}
        try{
            NotificationManager nm=getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel(CHANNEL,"画面配信",NotificationManager.IMPORTANCE_LOW));
            Broadcast current=job;
            if(!PrivacyOptions.start(current,()->current.systemStop("通知抑制を確認できないため画面共有を停止しました"))){
                job.finish("通知対策を開始できません。検知サービスとアクセス設定をご確認ください。");stopSelf();return START_NOT_STICKY;
            }
            foreground(job.mix.mic.wanted());refresh.run();
            Intent token=Build.VERSION.SDK_INT>=33?intent.getParcelableExtra("consent",Intent.class):intent.getParcelableExtra("consent");
            MediaProjection projection=getSystemService(MediaProjectionManager.class).getMediaProjection(Activity.RESULT_OK,token);
            projection.registerCallback(new MediaProjection.Callback(){public void onStop(){current.systemStop("画面共有が終了したため配信を停止しました（端末ロック・共有停止など）");}},new Handler(Looper.getMainLooper()));
            job.start(projection);
        }catch(Exception e){job.finish(Trace.failure(e,"画面共有を開始できませんでした。もう一度許可してください。"));stopSelf();}
        return START_NOT_STICKY;
    }
    public void onDestroy(){
        ui.removeCallbacksAndMessages(null);
        if(owner==this){PrivacyOptions.end(job);owner=null;}
        if(job!=null && !job.done)job.stop();
        super.onDestroy();
    }
    public IBinder onBind(Intent intent){return null;}
}
