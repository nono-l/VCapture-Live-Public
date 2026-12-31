package online.vtuder.vcapture;

import android.app.AlertDialog;
import android.graphics.SurfaceTexture;
import android.view.*;
import android.widget.*;

/** Pair and check the picture locally. The confirmation belongs to a single SwitchDesk pick. */
final class MirrorDialog implements TextureView.SurfaceTextureListener {
    private final android.app.Activity host;
    private final Broadcast job;
    private final MirrorSession session;
    private final SourceSwitch.Pick<Object> pick;
    private final TextView device,pin,detail,audioStatus;
    private final AlertDialog dialog;
    private boolean closed;
    private int dp(int n){return Math.round(host.getResources().getDisplayMetrics().density*n);}
    private TextView line(LinearLayout body,int size,int color){
        TextView v=new TextView(host);v.setTextSize(size);v.setTextColor(color);
        v.setPadding(0,dp(4),0,dp(4));body.addView(v,-1,-2);return v;
    }
    MirrorDialog(android.app.Activity a,Broadcast current,MirrorSession input){
        host=a;job=current;session=input;pick=job.desk.route.current();
        LinearLayout box=new LinearLayout(a);box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(21),dp(6),dp(21),dp(8));
        device=line(box,19,0xff7beace);
        pin=line(box,24,0xffffd486);
        detail=line(box,14,0xfff1f5fa);
        TextureView picture=new TextureView(a);picture.setSurfaceTextureListener(this);
        box.addView(picture,-1,Math.min(dp(218),a.getResources().getDisplayMetrics().heightPixels/3));
        CheckBox sound=new CheckBox(a);sound.setText(input.platform()+" の音声も配信する");
        sound.setChecked(input.audio.enabled());
        sound.setOnCheckedChangeListener((v,on)->input.audio.enable(on));box.addView(sound,-1,-2);
        audioStatus=line(box,13,0xff7beace);
        line(box,13,0xffffd486).setText("通知の映像や音にご注意ください。待機中もオンの解説マイクは有効です。");
        ScrollView sc=new ScrollView(a);sc.addView(box);
        dialog=new AlertDialog.Builder(a).setTitle(input.platform()+"  ／  配信は待機中").setView(sc)
            .setNegativeButton("接続を中止",null).setPositiveButton("配信に映す",null).create();
        dialog.setCanceledOnTouchOutside(false);
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        dialog.setOnDismissListener(d->cancel());
        dialog.show();
        PressHelp.bind(host,dialog.getButton(-1),"キャストを映す");
        PressHelp.bind(host,dialog.getButton(-2),"接続を中止");
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            if(!closed && active() && dialog.isShowing()
                    && !host.isFinishing() && session.take()){
                closed=true;dialog.dismiss();
            }
        });
        update();
    }
    private boolean active(){
        return job.live && !job.done && !job.show.stopped && job.desk.route.current()==pick && pick.input==session;
    }
    void cancel(){
        if(closed)return;
        closed=true;
        if(active()){
            session.stop("受信を中止しました");
            job.desk.route.drop(pick);
        }
        if(dialog.isShowing())dialog.dismiss();
    }
    private void set(TextView label,String text){
        if(!text.contentEquals(label.getText()))label.setText(text);
    }
    boolean update(){
        if(closed)return false;
        if(!active() || session.error!=null){
            String reason=session.error;
            cancel();
            if(reason!=null && !job.done && !job.show.stopped && !host.isFinishing())Toast.makeText(host,reason,Toast.LENGTH_LONG).show();
            return false;
        }
        String name=session.device,code=session.pin;
        set(device,name.isEmpty()?"受信を準備中…":"接続先　"+name);
        pin.setVisibility(code.isEmpty()?View.GONE:View.VISIBLE);
        set(pin,code.isEmpty()?"":"接続コード　"+code);
        boolean ready=session.canTake();
        set(audioStatus,session.audio.status(System.nanoTime())+"  ／  確認中は配信に出ません");
        set(detail,ready?"この端末だけのプレビューです。映す画面を確認してください。":
            session.androidInput?session.instructions():
            !code.isEmpty()?"iPhone に上のコードを入力してください。":
            session.connecting?"映像を受信中…":
            "同じ Wi-Fi で、iPhone のコントロールセンター →「画面ミラーリング」→ 上の接続先を選びます。");
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(ready);
        return true;
    }
    public void onSurfaceTextureAvailable(SurfaceTexture t,int w,int h){session.preview=new Surface(t);}
    public boolean onSurfaceTextureDestroyed(SurfaceTexture t){
        Surface old=session.preview;session.preview=null;if(old!=null)old.release();return true;
    }
    public void onSurfaceTextureSizeChanged(SurfaceTexture t,int w,int h){}
    public void onSurfaceTextureUpdated(SurfaceTexture t){}
}
