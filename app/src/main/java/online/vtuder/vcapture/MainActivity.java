package online.vtuder.vcapture;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.hardware.usb.*;
import android.media.*;
import android.net.Uri;
import android.os.*;
import android.text.InputType;
import android.view.*;
import android.widget.*;
import com.serenegiant.utils.UVCUtils;
import java.io.*;
import java.util.*;
import java.text.SimpleDateFormat;

public class MainActivity extends Activity implements Input.Listener {
    private static final int BG=0xff101216,PANEL=0xff1d2128,INK=0xfff4f4f5,MUTED=0xffa8b1c0,RED=0xffff6048,MINT=0xff75e7c5;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private TextView badge,status,clock,empty,info,level,draftCount;
    private Button usb,record,quality,sound;
    private LinearLayout takes;
    private TextureView texture;
    private Surface preview;
    private Input input;
    private boolean ready,stopped,closing,saving,muted,finishingTake;
    private Recorder recorder;
    private Encoding encoding;
    private TextView encodeInfo;
    private Project pending;
    private long from,to;
    private int shift;
    private boolean cover;
    private File root;

    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private GradientDrawable bg(int c,int radius){
        GradientDrawable d=new GradientDrawable();d.setColor(c);d.setCornerRadius(dp(radius));return d;
    }
    private LinearLayout box(boolean horizontal){
        LinearLayout v=new LinearLayout(this);v.setOrientation(horizontal?0:1);v.setGravity(Gravity.CENTER_VERTICAL);return v;
    }
    private TextView label(String s,int size,int color,boolean bold){
        TextView t=new TextView(this);t.setText(s);t.setTextSize(size);t.setTextColor(color);
        t.setIncludeFontPadding(false);if(bold)t.setTypeface(Typeface.DEFAULT_BOLD);return t;
    }
    private Button button(String s,int color,View.OnClickListener action){
        Button b=new Button(this);b.setAllCaps(false);b.setText(s);b.setTextSize(14);
        b.setTypeface(Typeface.DEFAULT_BOLD);b.setTextColor(INK);b.setBackground(bg(color,13));
        b.setMinHeight(0);b.setMinimumHeight(0);b.setMinWidth(0);b.setMinimumWidth(0);
        b.setPadding(dp(6),dp(6),dp(6),dp(6));b.setOnClickListener(action);PressHelp.bind(this,b,s);return b;
    }
    private void add(LinearLayout parent,View v,int margin,int height){
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,height<0?-2:dp(height));
        p.topMargin=dp(margin);parent.addView(v,p);
    }
    private void col(LinearLayout parent,View v,float weight,int left){
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,weight);
        p.leftMargin=dp(left);parent.addView(v,p);
    }
    private void toast(String s){Toast.makeText(this,s,Toast.LENGTH_LONG).show();}
    private void note(String s){status.setText(s);}
    private void enabled(View v,boolean b){v.setEnabled(b);v.setAlpha(b?1f:0.45f);}
    private String fmt(long us){return String.format(Locale.US,"%02d:%02d.%d",us/60000000,(us/1000000)%60,(us/100000)%10);}
    private void build(){
        ScrollView scroll=new ScrollView(this);scroll.setBackgroundColor(BG);
        scroll.setFitsSystemWindows(true);
        LinearLayout page=box(false);page.setPadding(dp(18),dp(16),dp(18),dp(36));
        scroll.addView(page);setContentView(scroll);
        LinearLayout bar=box(true);
        TextView logo=label("V",23,BG,true);logo.setBackground(bg(RED,10));logo.setGravity(Gravity.CENTER);
        bar.addView(logo,dp(38),dp(38));col(bar,label("V Capture",23,INK,true),1,10);
        badge=label("OFFLINE",11,MUTED,true);badge.setLetterSpacing(.10f);bar.addView(badge);add(page,bar,0,-1);
        add(page,label("ボタンを長押しすると説明を読めます",12,MUTED,false),6,-2);
        Button live=button("ライブ配信　動画・画面・USB・キャスト  ›",0xff21453f,v->{
            if(busy())return;
            if(input!=null)disconnect("配信画面で USB を選択してください");
            startActivity(new Intent(this,LiveActivity.class));
        });live.setTextColor(MINT);add(page,live,16,47);
        Button mirror=button("iPhone キャスト受信　／　配信なし  ›",0xff223652,v->{
            if(busy())return;
            if(Broadcast.active!=null){toast("配信終了後に受信できます");return;}
            if(input!=null)disconnect("USB を切断しました");
            startActivity(new Intent(this,MirrorActivity.class));
        });mirror.setTextColor(0xffa3e7ff);add(page,mirror,8,48);
        LinearLayout cast=box(true);
        Button receive=button("Android 受信",0xff223652,v->{
            if(busy())return;
            if(Broadcast.active!=null){toast("配信終了後に受信できます");return;}
            if(input!=null)disconnect("USB を切断しました");
            startActivity(new Intent(this,MirrorActivity.class).putExtra("android-cast",true));
        });
        Button send=button("Android 送信",0xff21453f,v->{
            if(busy())return;
            if(Broadcast.active!=null && Broadcast.active.castOut==null){toast("配信終了後に送信できます");return;}
            if(input!=null)disconnect("USB を切断しました");
            startActivity(new Intent(this,CastSendActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP));
        });
        receive.setTextColor(0xffa3e7ff);send.setTextColor(MINT);
        col(cast,receive,1,0);col(cast,send,1,8);add(page,cast,8,48);
        Button multi=button("切替配信　動画・画面・キャスト・USB・STUDIO ›",0xff223652,v->{
            if(busy())return;
            if(input!=null)disconnect("USB を切断しました");
            startActivity(new Intent(this,StudioActivity.class).putExtra("switch",true));
        });multi.setTextColor(0xffb3daff);add(page,multi,8,48);
        Button studio=button("VERMILION STUDIO　 /　 編集・今だけ配信   ›",0xff492831,v->{
            if(busy())return;
            if(input!=null)disconnect("USB を切断しました");
            startActivity(new Intent(this,StudioActivity.class));
        });studio.setTextColor(0xffffc5bd);add(page,studio,8,48);
        Button roomProbe=button("SHOWROOM　他ルーム受信テスト  ›",PANEL,v->{
            if(busy())return;
            if(Broadcast.active!=null){toast("配信終了後、またはリハーサルのコメント一覧からお試しください");return;}
            RoomPanel.probe(this);
        });roomProbe.setTextColor(MINT);add(page,roomProbe,8,46);
        Button versions=button("STUDIO の更新　 /　 ZIP から入れ替え   ›",PANEL,v->{
            if(busy())return;
            if(Broadcast.active!=null){toast("配信終了後に更新してください");return;}
            startActivity(new Intent(this,StudioUpdateActivity.class));
        });versions.setTextColor(0xffb3daff);add(page,versions,8,46);
        Button effector=button("エフェクター　/　USBでベースやマイクを鳴らす   ›",PANEL,v->{
            if(input!=null || recorder!=null){toast("USB映像の接続を終了してからお使いください");return;}
            new FxDialog(this);
        });effector.setTextColor(MINT);add(page,effector,8,46);
        Button guide=button("スマホ回線で画質を保つコツ   ›",PANEL,v->StreamGuide.open(this));
        guide.setTextColor(MINT);add(page,guide,8,46);
        FrameLayout stage=new FrameLayout(this){
            protected void onMeasure(int w,int h){
                int width=MeasureSpec.getSize(w);
                super.onMeasure(w,MeasureSpec.makeMeasureSpec(Math.min(dp(320),width*9/16),MeasureSpec.EXACTLY));
            }
        };
        stage.setBackground(bg(0xff050609,16));stage.setClipToOutline(true);
        texture=new TextureView(this);texture.setOpaque(false);
        stage.addView(texture,new FrameLayout.LayoutParams(-1,-1,Gravity.CENTER));
        texture.setSurfaceTextureListener(new TextureView.SurfaceTextureListener(){
            public void onSurfaceTextureAvailable(SurfaceTexture t,int w,int h){
                preview=new Surface(t);resize();if(ready)input.preview(preview);
            }
            public void onSurfaceTextureSizeChanged(SurfaceTexture t,int w,int h){resize();}
            public void onSurfaceTextureUpdated(SurfaceTexture t){}
            public boolean onSurfaceTextureDestroyed(SurfaceTexture t){
                if(ready)input.preview(null);if(preview!=null)preview.release();preview=null;return true;
            }
        });
        empty=label("HDMI  →  USB\n\nキャプチャーボードを接続",15,MUTED,false);
        empty.setBackgroundColor(0xff090b0f);empty.setGravity(Gravity.CENTER);stage.addView(empty,-1,-1);
        clock=label("00:00.0",15,INK,true);clock.setTypeface(Typeface.MONOSPACE,1);clock.setBackground(bg(0xb0181b20,7));
        clock.setPadding(dp(9),dp(5),dp(9),dp(5));
        FrameLayout.LayoutParams cp=new FrameLayout.LayoutParams(-2,-2,Gravity.END|Gravity.BOTTOM);
        cp.setMargins(0,0,dp(10),dp(10));stage.addView(clock,cp);
        add(page,stage,18,-1);
        LinearLayout meta=box(true);info=label("USB VIDEO  /  UVC",12,MUTED,true);
        level=label("音声待機",12,MINT,false);col(meta,info,1,0);meta.addView(level);add(page,meta,11,-1);
        LinearLayout options=box(true);
        encoding=EncoderSetup.read(this,false);
        quality=button("録画エンコード設定",PANEL,v->new EncodingDialog(this,false,false,e->{
            boolean reset=e.edge!=encoding.edge || e.fps!=encoding.fps;
            encoding=e;encodeInfo.setText(e.summary(false,false));
            if(input!=null && reset)disconnect("入力条件を変更しました。「USB 接続」を押してください。");
        }));quality.setTextColor(MINT);
        sound=button("音声   USB",PANEL,v->{muted=!muted;sound.setText(muted?"音声   なし":"音声   USB");});
        col(options,quality,1,0);col(options,sound,1,10);add(page,options,16,48);
        encodeInfo=label(encoding.summary(false,false),13,MUTED,false);add(page,encodeInfo,9,-1);
        LinearLayout actions=box(true);
        usb=button("USB 接続",0xff343a44,v->{if(input!=null)disconnect("接続を終了しました");else connect();});
        record=button("●   録画開始",RED,v->{if(recorder!=null)stopTake();else recordPressed();});
        record.setTextColor(0xff23110e);record.setTextSize(16);
        col(actions,usb,2,0);col(actions,record,3,10);
        for(int i=0;i<2;i++)actions.getChildAt(i).getLayoutParams().height=dp(54);
        for(int i=0;i<2;i++)options.getChildAt(i).getLayoutParams().height=dp(48);
        add(page,actions,10,54);
        status=label("「USB 接続」で機器を選び、映像を確認してください。",13,MUTED,false);
        status.setLineSpacing(dp(3),1);add(page,status,13,-1);
        add(page,new View(this){{setBackgroundColor(0xff303640);}},22,1);
        LinearLayout header=box(true);col(header,label("録画した素材",19,INK,true),1,0);draftCount=label("",12,MUTED,false);header.addView(draftCount);
        add(page,header,21,-1);takes=box(false);add(page,takes,3,-1);
        Button demo=button("12秒のテスト素材で加工を試す",PANEL,v->{
            if(busy())return;
            saving=true;controls();
            new Thread(()->{
                File dest=new File(root,Long.toString(System.currentTimeMillis()));
                try{
                    Project p=Demo.create(dest,name->getAssets().open(name));
                    ui.post(()->{saving=false;controls();refresh();if(!stopped && !isFinishing())edit(p);});
                }catch(Exception e){
                    removeDraft(dest);ui.post(()->{saving=false;controls();toast("テスト素材の作成に失敗しました");});
                }
            },"Demo").start();
        });
        add(page,demo,16,48);
        TextView help=label("使い方と保存について   ›",14,MINT,true);help.setOnClickListener(v->help());add(page,help,16,44);
        add(page,label("VERMILION STUDIO   /   PROJECT ZIP      •      v0.8.34",10,MUTED,false),6,-1);
    }
    private void help(){
        new AlertDialog.Builder(this).setTitle("V Capture").setMessage("1　HDMIをUVC対応ボードに入力し、AndroidのUSB端子につなぎます。映像の権限とUSB接続を許可します。\n\n2　USB音声を録るにはマイク権限が必要です。USB入力を確認できないときは「音声　なし」で録画できます。\n\n3　録画中は画面を開いたままにします。別アプリに移ると録画を終了します。\n\n4　録画一覧で「加工・保存」を選び、ZIPを保存します。VERMILION STUDIOでプロジェクトとして読み込みます。\n\n録画はアプリ内に残ります。削除は各素材の「…」から。アンインストール前にZIPを保存してください。\n\nUVCAndroid 1.0.13 / UVCCamera / libcommon\nライセンスはAPK内の assets に収録。").setPositiveButton("閉じる",null).show();
    }
    protected void onCreate(Bundle state){
        super.onCreate(state);UVCUtils.init(getApplication());
        if(Broadcast.active==null)QuietMode.clear(this);
        root=new File(getFilesDir(),"takes");root.mkdirs();build();
        if(state!=null && state.containsKey("pending")){
            try{pending=Project.read(new File(root,state.getString("pending")));from=state.getLong("from");
                to=state.getLong("to");cover=state.getBoolean("cover");shift=state.getInt("shift");}catch(Exception ignored){}
        }
        refresh();controls();
    }
    protected void onSaveInstanceState(Bundle b){
        if(pending!=null){b.putString("pending",pending.dir.getName());b.putLong("from",from);b.putLong("to",to);b.putInt("shift",shift);b.putBoolean("cover",cover);}
        super.onSaveInstanceState(b);
    }
    private void resize(){
        if(!ready || texture.getWidth()==0 || texture.getHeight()==0)return;
        float w=texture.getWidth(),h=texture.getHeight(),ratio=(float)input.size.width/input.size.height;
        Matrix m=new Matrix();m.setScale(Math.min(1,h*ratio/w),Math.min(1,w/ratio/h),w/2,h/2);
        texture.setTransform(m);
    }
    private boolean frames(){return ready && input.lastFrame>0 && SystemClock.elapsedRealtime()-input.lastFrame<1800;}
    private void controls(){
        boolean r=recorder!=null;
        enabled(usb,!r && !saving); enabled(quality,!r && !saving);enabled(sound,!r && !saving);
        enabled(record,!saving && !finishingTake && (r || frames()));
        usb.setText(input==null?"USB 接続":ready?"切断":"キャンセル");
        record.setText(r?(finishingTake?"保存中…":"■   録画停止"):"●   録画開始");
        badge.setText(r?"● REC":frames()?"● LIVE":input!=null?"WAIT":"OFFLINE");
        badge.setTextColor(r?RED:frames()?MINT:MUTED);
        empty.setVisibility(frames()?View.GONE:View.VISIBLE);
        empty.setText(input==null?"HDMI  →  USB\n\nキャプチャーボードを接続":"映像を待っています");
        if(r && recorder.codecName!=null)encodeInfo.setText(recorder.codecName);
        clock.setText(r?fmt(recorder.elapsed):"00:00.0");
        level.setText(muted?"無音":r?(recorder.level==0?"−∞ dB":String.format(Locale.US,"%+.0f dB",20*Math.log10(recorder.level/32768.0))):"USB 音声");
        if(input!=null || saving) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }
    private final Runnable tick=new Runnable(){public void run(){controls();if(!stopped)ui.postDelayed(this,250);}};
    protected void onStart(){super.onStart();stopped=false;ui.removeCallbacks(tick);tick.run();}
    protected void onStop(){
        stopped=true;ui.removeCallbacks(tick);
        if(input!=null)disconnect("画面を離れたため接続を終了しました");
        super.onStop();
    }
    private void disconnect(String why){
        if(recorder!=null){closing=true;stopTake();note(why);return;}
        if(input!=null)input.close();input=null;ready=false;closing=false;
        info.setText("USB VIDEO  /  UVC");note(why);controls();
    }
    private void connect(){
        if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED){
            requestPermissions(new String[]{Manifest.permission.CAMERA},10);return;
        }
        List<UsbDevice> devices=new ArrayList<>();
        for(UsbDevice d:getSystemService(UsbManager.class).getDeviceList().values()){
            for(int i=0;i<d.getInterfaceCount();i++)if(d.getInterface(i).getInterfaceClass()==14){devices.add(d);break;}
        }
        if(devices.isEmpty()){note("UVC機器が見つかりません。OTG設定・データ通信対応ケーブル・給電を確認してください。");return;}
        if(devices.size()==1){open(devices.get(0));return;}
        String[] names=new String[devices.size()];
        for(int i=0;i<names.length;i++)names[i]=devices.get(i).getProductName()+"   #"+devices.get(i).getDeviceId();
        new AlertDialog.Builder(this).setTitle("映像入力").setItems(names,(d,i)->open(devices.get(i))).show();
    }
    private void open(UsbDevice d){
        input=new Input(this,d,encoding,this);note("USBへのアクセスを許可してください。");controls();
    }
    public void ready(Input i){
        if(input!=i)return;
        ready=true;resize();input.preview(preview);
        info.setText(i.size.width+" × "+i.size.height+"   /   "+i.size.fps+" fps   "+(i.size.type==7?"MJPEG":"YUY2"));
        note("映像を確認して録画を開始してください。");controls();
        ui.postDelayed(()->{if(input==i && !frames())note("映像が届きません。切断し、解像度を変えて再接続してください。");},4500);
    }
    public void failed(Input i,String reason){if(input==i)disconnect(reason);}
    public void onRequestPermissionsResult(int n,String[] names,int[] results){
        super.onRequestPermissionsResult(n,names,results);
        if(results.length==0 || results[0]!=PackageManager.PERMISSION_GRANTED){
            note(n==10?"UVCの使用にはカメラ権限が必要です。":"USB音声にはマイク権限が必要です。無音録画も選べます。");return;
        }
        if(n==10)connect();else if(n==11)recordPressed();
    }
    private void recordPressed(){
        if(!frames() || recorder!=null)return;
        if(muted){begin(null);return;}
        if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},11);return;
        }
        List<AudioDeviceInfo> inputs=new ArrayList<>();
        for(AudioDeviceInfo a:getSystemService(AudioManager.class).getDevices(AudioManager.GET_DEVICES_INPUTS))
            if(a.getType()==AudioDeviceInfo.TYPE_USB_DEVICE || a.getType()==AudioDeviceInfo.TYPE_USB_HEADSET || a.getType()==AudioDeviceInfo.TYPE_USB_ACCESSORY)inputs.add(a);
        if(inputs.isEmpty()){note("USB音声入力がありません。「音声   USB」をタップして無音に切り替えられます。");return;}
        if(inputs.size()==1){begin(inputs.get(0));return;}
        String[] names=new String[inputs.size()];
        for(int i=0;i<names.length;i++)names[i]=inputs.get(i).getProductName()+"   #"+inputs.get(i).getId();
        new AlertDialog.Builder(this).setTitle("USB音声入力").setItems(names,(d,i)->begin(inputs.get(i))).show();
    }
    private void begin(AudioDeviceInfo a){
        if(!frames() || recorder!=null || stopped)return;
        File dir=new File(root,Long.toString(System.currentTimeMillis()));
        if(root.getUsableSpace()<100*1024*1024 || !dir.mkdir()){note("録画を開始できません。空き容量を確認してください。");return;}
        recorder=new Recorder(input.renderer,input.size,dir,a,encoding);Recorder session=recorder;
        note(a==null?"無音で録画中です。":"USB音声   /   "+a.getProductName());
        controls();new Thread(()->{
            session.run();
            ui.post(()->{
                recorder=null;finishingTake=false;encodeInfo.setText(encoding.summary(false,false));
                if(closing)disconnect("USB 接続終了");
                if(session.project==null || session.project.duration==0)removeDraft(dir);
                note(session.warning.isEmpty()?"録画を保存しました。「加工・保存」からZIPを書き出せます。":session.warning);
                refresh();controls();
            });
        },"AVC").start();
    }
    private void stopTake(){finishingTake=true;recorder.stop();controls();}
    private void removeDraft(File dir){
        File[] fs=dir.listFiles();if(fs!=null)for(File f:fs)f.delete();dir.delete();
    }
    private void refresh(){
        takes.removeAllViews();File[] fs=root.listFiles();int count=0;
        if(fs!=null){
            Arrays.sort(fs,Collections.reverseOrder());
            for(File f:fs)try{
                Project p=Project.read(f);
                String date=new SimpleDateFormat("MM/dd  HH:mm:ss",Locale.JAPAN).format(new Date(Long.parseLong(f.getName())));
                LinearLayout row=box(true);row.setBackground(bg(PANEL,14));row.setPadding(dp(12),dp(14),dp(8),dp(14));
                LinearLayout data=box(false);add(data,label(fmt(p.duration)+"    "+p.lengths.size()+" 本",16,INK,true),0,-1);
                add(data,label(date+"  ·  "+(new File(f,"test").exists()?"DEMO":p.channels==0?"無音":"USB"),12,MUTED,false),5,-1);col(row,data,1,0);
                Button edit=button("加工・保存",0xff303740,v->{if(!busy())edit(p);});edit.setTextColor(MINT);row.addView(edit,dp(98),dp(44));
                Button more=button("…",PANEL,v->{if(!busy())new AlertDialog.Builder(this).setTitle("録画を削除しますか？")
                    .setMessage(date+" のアプリ内素材を削除します。保存済みのZIPは残ります。").setNegativeButton("戻る",null)
                    .setPositiveButton("削除",(d,i)->{removeDraft(f);refresh();}).show();});more.setContentDescription("素材を削除");row.addView(more,dp(38),dp(44));
                add(takes,row,10,-1);count++;
            }catch(Exception ignored){}
        }
        if(count==0)add(takes,label("録画を停止すると、ここに素材が表示されます。",13,MUTED,false),12,-1);
        draftCount.setText(String.format(Locale.JAPAN,"%d 件   /   空き %.1f GB",count,root.getUsableSpace()/1e9));
    }
    private boolean busy(){
        if(recorder!=null || saving){toast("録画・保存が終わってから操作してください");return true;}return false;
    }
    private EditText field(LinearLayout group,String name,boolean signed){
        LinearLayout row=box(true);col(row,label(name,14,INK,false),1,0);
        EditText f=new EditText(this);f.setSingleLine();f.setText("0");f.setSelectAllOnFocus(true);
        f.setGravity(Gravity.END);f.setInputType(InputType.TYPE_CLASS_NUMBER|(signed?InputType.TYPE_NUMBER_FLAG_SIGNED:InputType.TYPE_NUMBER_FLAG_DECIMAL));
        row.addView(f,dp(100),dp(52));add(group,row,0,-1);return f;
    }
    private void edit(Project p){
        ScrollView sc=new ScrollView(this);LinearLayout body=box(false);sc.addView(body);
        body.setPadding(dp(22),dp(10),dp(22),dp(10));add(body,label(fmt(p.duration)+"   /   "+p.w+" × "+p.h+"   /   "+p.lengths.size()+" 本",14,MINT,true),0,-1);
        add(body,label("カットする秒数を指定してください。元の録画は残ります。",13,MUTED,false),12,-1);
        EditText head=field(body,"先頭をカット（秒）",false),tail=field(body,"末尾をカット（秒）",false);
        TrimPreview trimmer=new TrimPreview(this,p,head,tail);
        LinearLayout.LayoutParams trimParams=new LinearLayout.LayoutParams(-1,-2);trimParams.topMargin=dp(10);body.addView(trimmer,1,trimParams);
        EditText audio=p.channels>0?field(body,"音声の遅延（ms）",true):null;
        if(audio!=null)add(body,label("−2000 〜 2000　負の値で音を早めます。",12,MUTED,false),3,-1);
        RadioGroup layout=new RadioGroup(this);
        for(String name:new String[]{"全体表示（余白は黒）","縦画面いっぱい（中央を切り抜き）"}){
            RadioButton b=new RadioButton(this);b.setId(View.generateViewId());b.setText(name);b.setTextSize(14);layout.addView(b,-1,dp(46));
        }
        layout.check(layout.getChildAt(0).getId());add(body,layout,14,-1);
        add(body,label("720 × 1280   /   編集用プロジェクト ZIP\nカットはタイムラインに反映されます。端の動画素材には範囲外の映像も残ります。",12,MUTED,false),10,-1);
        AlertDialog dlg=new AlertDialog.Builder(this).setTitle("スタジオ用に加工").setView(sc).setNegativeButton("戻る",null).setPositiveButton("ZIP を保存",null).show();
        dlg.setOnDismissListener(d->trimmer.dispose());
        dlg.getButton(-1).setOnClickListener(v->{
            try{
                from=Math.round(Double.parseDouble(head.getText().toString())*1e6);
                to=p.duration-Math.round(Double.parseDouble(tail.getText().toString())*1e6);
                shift=audio==null?0:Integer.parseInt(audio.getText().toString());
                if(from<0 || to>p.duration || to-from<100000 || shift< -2000 || shift>2000)throw new IllegalArgumentException();
            }catch(Exception e){toast("カット後は0.1秒以上、音声の遅延は±2000ms以内で指定してください");return;}
            cover=layout.getCheckedRadioButtonId()==layout.getChildAt(1).getId();pending=p;dlg.dismiss();
            Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/zip")
                .putExtra(Intent.EXTRA_TITLE,"VCapture_"+p.dir.getName()+".zip");
            try{startActivityForResult(intent,40);}catch(ActivityNotFoundException e){toast("保存先の選択画面を開けませんでした");}
        });
    }
    protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code!=40 || result!=RESULT_OK || pending==null || data==null || data.getData()==null)return;
        Project p=pending;pending=null;Uri uri=data.getData();saving=true;controls();
        note("ZIP を作成しています。画面を開いたままお待ちください。");
        new Thread(()->{
            String msg="保存しました。VERMILION STUDIOでプロジェクトZIPを開いてください。";
            try(OutputStream out=getContentResolver().openOutputStream(uri,"wt")){
                if(out==null)throw new IOException("保存先を開けません");
                p.export(out,from,to,cover,shift);
            }catch(Exception e){msg="保存失敗。元の録画は残っています。 "+e;}
            String resultText=msg;
            ui.post(()->{saving=false;controls();refresh();note(resultText);toast(resultText);});
        },"ZIP").start();
    }
}
