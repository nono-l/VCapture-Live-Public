package online.vtuder.vcapture;

import android.app.Activity;
import android.graphics.*;
import android.media.*;
import android.os.*;
import android.view.*;
import android.widget.*;

/** Local display only. Never constructs a Publisher or a Broadcast. */
public final class MirrorActivity extends Activity implements TextureView.SurfaceTextureListener {
    private final Handler ui=new Handler(Looper.getMainLooper());
    private TextureView picture;
    private Surface output;
    private Button edit,start;
    private TextView state,code;
    private CheckBox speaker;
    private volatile MirrorSession session;
    private Receiver receiver;
    private boolean androidInput;
    private Thread audio;
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private TextView label(LinearLayout box,int sp,int color){
        TextView t=new TextView(this);t.setTextSize(sp);t.setTextColor(color);t.setGravity(Gravity.CENTER);
        t.setPadding(0,dp(4),0,dp(4));box.addView(t,-1,-2);return t;
    }
    private Button button(String title,View.OnClickListener action){
        Button b=new Button(this);b.setText(title);b.setTextSize(14);b.setTextColor(0xffa0f5df);
        b.setAllCaps(false);b.setBackgroundColor(0xff203343);b.setOnClickListener(action);
        if(title.equals("受信開始"))PressHelp.bind(this,b,()->session==null?"受信開始":"受信停止");
        else PressHelp.bind(this,b,title.isEmpty()?"名前変更":title);
        return b;
    }
    protected void onCreate(Bundle saved){
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        LinearLayout box=new LinearLayout(this);box.setOrientation(LinearLayout.VERTICAL);
        box.setBackgroundColor(0xff10151d);box.setFitsSystemWindows(true);
        box.setPadding(dp(12),dp(8),dp(12),dp(8));setContentView(box);
        LinearLayout bar=new LinearLayout(this);box.addView(bar,-1,dp(48));
        bar.addView(button("‹ 戻る",v->finish()),dp(70),-1);
        edit=button("",v->CastSettings.edit(this,this::name));
        bar.addView(edit,new LinearLayout.LayoutParams(0,-1,1));name();
        state=label(box,14,0xfff5f6ff);
        androidInput=getIntent().getBooleanExtra("android-cast",false);
        state.setText((androidInput?"Android":"iPhone")+" 受信専用 ・ 配信なし\n同じ信頼できる Wi-Fi に接続し、受信開始を押してください。");
        code=label(box,21,0xffffcf7b);code.setVisibility(View.GONE);
        FrameLayout frame=new FrameLayout(this);frame.setBackgroundColor(Color.BLACK);
        picture=new TextureView(this);picture.setSurfaceTextureListener(this);
        frame.addView(picture,-1,-1);box.addView(frame,new LinearLayout.LayoutParams(-1,0,1));
        speaker=new CheckBox(this);speaker.setText("この端末で音を再生する");speaker.setChecked(true);
        speaker.setOnCheckedChangeListener((v,on)->{MirrorSession m=session;if(m!=null)m.audio.enable(on);});
        box.addView(speaker,-1,dp(44));
        start=button("受信開始",v->{if(session==null)begin();else stop("受信を終了しました");});
        start.setEnabled(false);box.addView(start,-1,dp(50));
        picture.setAlpha(0);
    }
    private void name(){edit.setText("接続先　"+CastSettings.name(this)+"　› 変更");}
    private void begin(){
        if(output==null || !output.isValid())return;
        if(Broadcast.active!=null){state.setText("配信を終了してから受信を開始してください");return;}
        MirrorSession m=new MirrorSession(1280,720,androidInput);session=m;
        m.audio.enable(speaker.isChecked());
        picture.setAlpha(0);edit.setEnabled(false);start.setText("受信を終了");
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        try{
            receiver=new Receiver(getApplicationContext(),output,m);receiver.start();
            audio=new Thread(()->listen(m),"Cast local audio");audio.start();tick.run();
        }catch(RuntimeException e){stop("受信を開始できませんでした");}
    }
    private void listen(MirrorSession m){
        AudioTrack track=null;
        try{
            short[] pcm=new short[960];
            int min=AudioTrack.getMinBufferSize(48000,AudioFormat.CHANNEL_OUT_STEREO,AudioFormat.ENCODING_PCM_16BIT);
            track=new AudioTrack.Builder().setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build())
                .setAudioFormat(new AudioFormat.Builder().setSampleRate(48000).setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
                .setBufferSizeInBytes(Math.max(7680,min)).build();
            while(session==m && m.size==null && m.error==null)SystemClock.sleep(50);
            if(session!=m || m.error!=null)return;
            track.play();
            while(session==m && m.error==null){
                if(m.size!=null)m.audio.start();
                m.audio.read(pcm,pcm.length,System.nanoTime());
                int offset=0;
                while(session==m && offset<pcm.length){
                    int n=track.write(pcm,offset,pcm.length-offset,AudioTrack.WRITE_BLOCKING);
                    if(n<=0)throw new IllegalStateException();
                    offset+=n;
                }
            }
        }catch(RuntimeException e){ui.post(()->{if(session==m){speaker.setChecked(false);speaker.setEnabled(false);speaker.setText("この端末で音を再生できません");}});}
        finally{if(track!=null){try{track.pause();track.flush();}catch(Exception ignored){}track.release();}}
    }
    private final Runnable tick=new Runnable(){
        public void run(){
            MirrorSession m=session;if(m==null)return;
            if(m.error!=null){stop(m.error);return;}
            String pin=m.pin,device=m.device;
            code.setVisibility(pin.isEmpty()?View.GONE:View.VISIBLE);code.setText("接続コード　"+pin);
            MirrorSession.Size s=m.size;
            if(s==null)state.setText(device.isEmpty()?"受信を準備中…":m.instructions());
            else{
                state.setText("受信のみ　"+s.w+" × "+s.h+"　"+m.audio.status(System.nanoTime()));
                int w=picture.getWidth(),h=picture.getHeight();
                if(w>0 && h>0){
                    float scale=Math.min((float)w/s.w,(float)h/s.h);
                    Matrix matrix=new Matrix();matrix.setScale(s.w*scale/w,s.h*scale/h,w*.5f,h*.5f);
                    picture.setTransform(matrix);picture.setAlpha(1);
                }
            }
            ui.postDelayed(this,300);
        }
    };
    private void stop(String reason){
        ui.removeCallbacks(tick);
        MirrorSession m=session;session=null;if(m!=null)m.stop(reason);
        if(audio!=null){audio.interrupt();audio=null;}
        if(receiver!=null){receiver.close();receiver=null;}
        picture.setAlpha(0);code.setText("");code.setVisibility(View.GONE);
        state.setText(reason);edit.setEnabled(true);start.setText("受信開始");
        speaker.setEnabled(true);speaker.setText("この端末で音を再生する");
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }
    protected void onStop(){if(session!=null)stop("画面を離れたため受信を終了しました");super.onStop();}
    public void onSurfaceTextureAvailable(SurfaceTexture t,int w,int h){output=new Surface(t);start.setEnabled(true);}
    public boolean onSurfaceTextureDestroyed(SurfaceTexture t){
        if(session!=null)stop("受信を終了しました");
        if(output!=null)output.release();output=null;start.setEnabled(false);return true;
    }
    public void onSurfaceTextureSizeChanged(SurfaceTexture t,int w,int h){}
    public void onSurfaceTextureUpdated(SurfaceTexture t){}
}
