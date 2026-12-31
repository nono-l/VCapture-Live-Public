package online.vtuder.vcapture;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.hardware.usb.*;
import android.media.*;
import android.media.projection.*;
import android.net.Uri;
import android.os.*;
import android.text.*;
import android.view.*;
import android.widget.*;
import java.util.*;
import java.io.IOException;
import static online.vtuder.vcapture.Broadcast.*;

public final class LiveActivity extends Activity implements Input.Listener {
    private static final int BG=0xff101216,PANEL=0xff21262f,TEXT=0xfff6f6f6,SUB=0xffb2bdca,RED=0xffff674d,MINT=0xff7beace;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private final String[] modes={"動画","画面共有","USB入力","","","iPhone","Android受信"};
    private static boolean cast(int n){return n==CAST || n==ANDROID_CAST;}
    private String phoneName(){return mode==ANDROID_CAST?"Android":"iPhone";}
    private int phoneSource(){return mode==ANDROID_CAST?SourceSwitch.ANDROID:SourceSwitch.IPHONE;}
    private final int[] sources={FILE,SCREEN,USB,CAST,ANDROID_CAST};
    private MirrorDialog pairing;
    private Button reconnect,privacy,cover;
    private boolean offerCast;
    private CheckBox portrait;
    private final Button[] tabs=new Button[modes.length];
    private int mode;
    private Encoding encoding;
    private CheckBox showroom,probe,saver,adaptive;
    private Button restoreLimit;
    private SharedPreferences liveOptions;
    private String capKey(){return showroom.isChecked()?(saver.isChecked()?"limit-saver":"limit-showroom"):"limit-live";}
    private Encoding preset(){return showroom.isChecked()?(saver.isChecked()?Encoding.saver():Encoding.showroom()):encoding;}
    private Encoding effective(){
        Encoding e=preset();
        return e.limited(liveOptions.getInt(capKey(),e.kbps));
    }
    private TextView encodeInfo;
    private void describe(){
        boolean copy=mode==FILE && pass.isChecked();
        Encoding e=effective();
        boolean reduced=e.kbps<preset().kbps && !copy;
        show(restoreLimit,reduced);
        restoreLimit.setText("自動で下げた上限を "+preset().kbps+" kbps に戻す");
        adaptive.setEnabled(!copy && e.kbps>48);
        adaptive.setText(copy?"無変換のため自動調整なし":e.kbps<=48?"映像は下限の48 kbps":"送信が詰まったら映像だけ自動で下げる");
        String base=showroom.isChecked()?"640 × 360　8 fps　Main / CBR "+e.kbps+" kbps\nキー 2 秒　AAC "+e.aac+" kbps　縦動画は左右に余白":
            e.summary(true,copy)+(copy?"":"\nH.264  /  キー "+e.interval+" 秒  /  AAC "+e.aac+" kbps");
        encodeInfo.setText(base+(copy?"\n元動画の通信量で送ります。":("\n"+e.estimate()))+
            (reduced?"\n前回下げた上限を使用中。戻すには上のボタンを押します。":""));
    }
    private LinearLayout config,captionBox,page;
    private ScrollView scroll;
    private TextView status,tip,timer,meter,capStatus,sourceNote,blank;
    private final MicControl micControl=new MicControl(this);
    private Button select,start,mute,rehearse;
    private boolean offline,qrShown;
    private LanServer lanChoice;
    private Button lanView;
    private RoomPanel comments;
    private ShowroomPortal portal;
    private CheckBox program,mic,loop,duck,listen,pass,top,large;
    private SeekBar music,voice;
    private EditText url,key,title;
    private StreamVault vault,obsVault;
    private CheckBox useObs;
    private EditText obsKey;
    private TextView obsState;
    private Button obsDelete;
    private AlertDialog testDialog;
    private ShowroomAccess testing;
    private TextView savedState;
    private Button deleteKey;
    private CheckBox combined;
    private static final class Bullets extends android.text.method.PasswordTransformationMethod {
        @Override public CharSequence getTransformation(CharSequence input,View view){
            return new CharSequence(){
                public int length(){return input.length();}
                public char charAt(int i){return '●';}
                public CharSequence subSequence(int a,int b){return new String(new char[b-a]).replace('\0','●');}
                public String toString(){return subSequence(0,length()).toString();}
            };
        }
    }
    private TextureView texture;
    private CastPreview castView;
    private int restoreScroll;
    private void sizePreview(int size){
        if(size!=CastPreview.SMALL)restoreScroll=scroll.getScrollY();
        int side=size==CastPreview.SMALL?dp(16):0;
        page.setPadding(side,dp(16),side,dp(44));
        fitPreview();
    }
    private void fitPreview(){
        int height=castView.expanded()?Math.max(1,scroll.getHeight()-scroll.getPaddingTop()-scroll.getPaddingBottom()):dp(185);
        ViewGroup.LayoutParams lp=castView.getLayoutParams();
        if(lp.height!=height){lp.height=height;castView.setLayoutParams(lp);}
        castView.getViewTreeObserver().addOnGlobalLayoutListener(new ViewTreeObserver.OnGlobalLayoutListener(){
            public void onGlobalLayout(){
                castView.getViewTreeObserver().removeOnGlobalLayoutListener(this);
                scroll.scrollTo(0,castView.expanded()?castView.getTop():restoreScroll);
            }
        });
    }
    private Surface screen;
    private Input usb;
    private boolean connected,visible,asking,notificationsAsked;
    private Uri file;
    private String fileName="";
    private RemoteTools.Title caption;
    private Broadcast job;
    private FloatingMixer mixer;
    private BgmSettings bgmSettings;
    private Button bgmButton;
    private SeekBar bgmVolume;
    private LinearLayout bgmLine;
    private MediaPlayer local;
    private int lastRound=-1;
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private GradientDrawable bg(int c){GradientDrawable g=new GradientDrawable();g.setColor(c);g.setCornerRadius(dp(12));return g;}
    private LinearLayout group(boolean row){LinearLayout g=new LinearLayout(this);g.setOrientation(row?0:1);g.setGravity(Gravity.CENTER_VERTICAL);return g;}
    private <T extends View>T add(LinearLayout g,T v,int gap,int height){
        LinearLayout.LayoutParams l=new LinearLayout.LayoutParams(-1,height==0?-2:dp(height));l.topMargin=dp(gap);g.addView(v,l);return v;
    }
    private void part(LinearLayout row,View v,float weight){
        LinearLayout.LayoutParams l=new LinearLayout.LayoutParams(0,dp(48),weight);if(row.getChildCount()>0)l.leftMargin=dp(6);row.addView(v,l);
    }
    private TextView text(String s,int n,int color){
        TextView t=new TextView(this);t.setTextSize(n);t.setText(s);t.setTextColor(color);if(n>15)t.setTypeface(Typeface.DEFAULT_BOLD);return t;
    }
    private Button btn(String s,View.OnClickListener on){
        Button b=new Button(this);b.setText(s);b.setAllCaps(false);b.setTextColor(TEXT);b.setTextSize(13);b.setBackground(bg(PANEL));
        b.setPadding(dp(3),0,dp(3),0);b.setMinWidth(0);b.setMinimumWidth(0);b.setTypeface(Typeface.DEFAULT_BOLD);b.setOnClickListener(on);PressHelp.bind(this,b,s);return b;
    }
    private EditText field(LinearLayout g,String hint,boolean hidden){
        EditText e=new EditText(this);e.setHint(hint);e.setTextSize(14);e.setTextColor(TEXT);e.setHintTextColor(SUB);e.setBackground(bg(PANEL));
        e.setPadding(dp(14),dp(9),dp(12),dp(9));e.setSingleLine();e.setSaveEnabled(false);e.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        e.setInputType(InputType.TYPE_CLASS_TEXT|(hidden?InputType.TYPE_TEXT_VARIATION_PASSWORD:InputType.TYPE_TEXT_VARIATION_URI)|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        e.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        if(hidden)e.setTransformationMethod(new Bullets());
        return add(g,e,8,50);
    }
    private CheckBox check(LinearLayout g,String label,boolean value){
        CheckBox b=new CheckBox(this);b.setText(label);b.setTextColor(TEXT);b.setTextSize(14);b.setChecked(value);return add(g,b,0,43);
    }
    private SeekBar gain(String name,int initial,boolean isVoice){
        LinearLayout row=add(page,group(true),3,46);TextView label=text(name,13,SUB);row.addView(label,dp(87),-2);
        SeekBar bar=new SeekBar(this);bar.setMax(isVoice?200:100);bar.setProgress(initial);part(row,bar,1);
        TextView value=text(initial+"%",14,TEXT);value.setGravity(Gravity.END);row.addView(value,dp(55),-2);
        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            public void onProgressChanged(SeekBar b,int n,boolean user){
                value.setText(n+"%");
                if(b==bgmVolume){
                    if(user){BgmSettings.volume(LiveActivity.this,n);if(running())job.mix.bgmVolume=n;}
                    return;
                }
                if(running()){if(isVoice)job.mix.voice=n;else job.mix.music=n;}
            }
            public void onStartTrackingTouch(SeekBar b){}
            public void onStopTrackingTouch(SeekBar b){}
        });return bar;
    }
    private void toast(String msg){Toast.makeText(this,msg,Toast.LENGTH_LONG).show();}
    private boolean running(){return job!=null && !job.done;}
    private void show(View view,boolean on){view.setVisibility(on?View.VISIBLE:View.GONE);}
    protected void onCreate(Bundle saved){
        super.onCreate(saved);getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        SharedPreferences history=getSharedPreferences("live-diagnostics",MODE_PRIVATE);
        Trace.attach(history.getString("rows",""),v->history.edit().putString("rows",v).apply());
        vault=new StreamVault(this);
        com.serenegiant.utils.UVCUtils.init(getApplication());
        scroll=new ScrollView(this);scroll.setFitsSystemWindows(true);scroll.setBackgroundColor(BG);
        page=group(false);page.setPadding(dp(16),dp(16),dp(16),dp(44));scroll.addView(page);setContentView(scroll);
        mixer=new FloatingMixer(this,getWindow(),micControl);
        LinearLayout head=add(page,group(true),0,45);
        Button back=btn("‹",v->back());back.setTextSize(25);back.setContentDescription("戻る");head.addView(back,dp(44),dp(42));
        part(head,text("  V Capture   LIVE",20,TEXT),1);
        timer=text("00:00:00",15,MINT);timer.setTypeface(Typeface.MONOSPACE);head.addView(timer);
        portal=new ShowroomPortal(this,()->{obsKey.setText("");refreshObs();});
        comments=new RoomPanel(this,page,portal);
        config=add(page,group(false),8,0);
        LinearLayout row=add(config,group(true),0,48);
        for(int n:sources){
            Button tab=tabs[n]=btn(modes[n],v->switchTo(n));tab.setMaxLines(1);
            tab.setAutoSizeTextTypeUniformWithConfiguration(9,13,1,android.util.TypedValue.COMPLEX_UNIT_SP);
            part(row,tab,n==ANDROID_CAST?1.65f:n==SCREEN?1.2f:1);
        }
        select=add(config,btn("動画を選択",v->select()),10,46);
        sourceNote=add(config,text("",13,SUB),9,0);
        privacy=add(config,btn(PrivacyOptions.summary(this),v->PrivacyOptions.panel(this)),6,46);
        privacy.setTextColor(MINT);
        portrait=check(config,"キャストを縦長の配信枠で映す",false);
        program=check(config,"作品音を送る",true);mic=check(config,"解説マイクを使う（配信途中でも変更可）",false);
        loop=check(config,"終了したら先頭から繰り返す",true);
        pass=check(config,"映像を再圧縮しない（テロップなし）",false);
        encoding=EncoderSetup.read(this,true);
        SharedPreferences prefs=getSharedPreferences("live-options",MODE_PRIVATE);
        liveOptions=prefs;
        showroom=check(config,"SHOWROOM 互換モード",prefs.getBoolean("showroom",false));
        saver=check(config,"さらに節約（映像48＋音声32 kbps）",false);
        saver.setOnCheckedChangeListener((b,on)->describe());
        probe=check(config,"切断診断（配信許可後に2秒待つ）",false);
        adaptive=check(config,"送信が詰まったら映像だけ自動で下げる",prefs.getBoolean("adapt",true));
        adaptive.setOnCheckedChangeListener((b,on)->prefs.edit().putBoolean("adapt",on).apply());
        restoreLimit=add(config,btn("",v->{prefs.edit().remove(capKey()).apply();describe();}),3,44);
        Button codecs=add(config,btn("配信エンコード設定　›",v->new EncodingDialog(this,true,mode==FILE && pass.isChecked(),e->{
            boolean reset=encoding.edge!=e.edge || encoding.fps!=e.fps;
            encoding=e;describe();
            if(reset && usb!=null){closeUsb();status.setText("入力条件を変更しました。USB を再接続してください。");}
        })),7,48);
        codecs.setTextColor(MINT);
        encodeInfo=add(config,text("",13,SUB),7,0);
        add(config,text("自動で下げた上限は次回も使用します。回線が回復しても自動では上げません。",12,SUB),4,0);
        showroom.setOnCheckedChangeListener((button,on)->{
            prefs.edit().putBoolean("showroom",on).apply();
            if(on)pass.setChecked(false);
            portrait.setEnabled(!on);pass.setEnabled(!on);show(codecs,!on);show(probe,on && !getIntent().getBooleanExtra("studio-settings",false));show(saver,probe.getVisibility()==View.VISIBLE);
            if(!on)probe.setChecked(false);
            if(usb!=null){closeUsb();switchTo(USB);status.setText("設定変更のため USB を再接続してください");}
            describe();
        });
        portrait.setEnabled(!showroom.isChecked());pass.setEnabled(!showroom.isChecked());show(codecs,!showroom.isChecked());show(probe,showroom.isChecked());show(saver,showroom.isChecked());
        Button guide=add(config,btn("配信設定ガイド　／　画質と fps の選び方　›",v->StreamGuide.open(this)),8,47);
        guide.setTextColor(MINT);
        if(getIntent().getBooleanExtra("studio-settings",false)){
            Button edge=add(config,btn("アクションボタンの位置",v->AvatarPad.choose(this,(Button)v)),8,47);
            edge.setText("アクションボタンの位置　"+AvatarPad.EDGES[AvatarPad.edge(getSharedPreferences("avatar-controls",0))]+"　›");
        }
        add(config,text("配信先",16,TEXT),10,0);
        useObs=check(config,"SHOWROOM の OBSアクセスキーを使う",prefs.getBoolean("obs-lookup",false));
        LinearLayout obsPanel=add(config,group(false),0,0);
        obsVault=new StreamVault(this,true);
        CheckBox linked=check(obsPanel,"アプリ内で公式配信画面と連携",ShowroomPortal.enabled(this));
        CheckBox login=check(obsPanel,"コメント受信にもログイン状態を使う",prefs.getBoolean("sr-session",false));
        show(login,linked.isChecked());
        login.setOnCheckedChangeListener((b,on)->prefs.edit().putBoolean("sr-session",on).apply());
        linked.setOnCheckedChangeListener((b,on)->{
            prefs.edit().putBoolean("sr-web",on).apply();show(login,on);
            if(!on){portal.destroy();comments.refresh();}
        });
        Button site=add(obsPanel,btn("SHOWROOM 公式でログイン・OBS登録",v->{
            linked.setChecked(true);
            boolean ready=!getIntent().getBooleanExtra("studio-settings",false) &&
                (cast(mode) || mode==SCREEN || mode==FILE && file!=null || mode==USB && connected);
            if(ready && obsKey.length()==0){
                portal.open(()->{lanChoice=null;offline=false;requestStart();});
            }else portal.open(null);
        }),5,46);site.setTextColor(MINT);
        add(obsPanel,text("連携時は公式画面の「配信する」→ RTMP送信 → プレビュー確認 → 公式の「ライブ開始」。アカウントを切り替えたらOBSキーを登録し直してください。ログアウトは公式メニューから。",12,SUB),4,0);
        add(obsPanel,text("SHOWROOMの「外部エンコーダ設定」→「OBS」からアクセスキーをコピーします。配信開始ごとにSHOWROOMへHTTPSで問い合わせます。",13,SUB),2,0);
        obsKey=field(obsPanel,"OBSアクセスキー",true);
        obsState=add(obsPanel,text("",13,MINT),6,0);
        LinearLayout obsActions=add(obsPanel,group(true),8,48);
        part(obsActions,btn("アクセスキーを保存",v->{
            try{prepareObs();toast("OBSアクセスキーを保存しました");}
            catch(IOException ex){destinationError(ex);}
        }),2);
        obsDelete=btn("削除",v->new AlertDialog.Builder(this).setTitle("OBSアクセスキーを削除しますか？")
            .setMessage("手入力の配信先は残ります。").setNegativeButton("戻る",null)
            .setPositiveButton("削除",(dialog,which)->{
                try{obsVault.delete();obsKey.setText("");toast("OBSアクセスキーを削除しました");}
                catch(Exception ignored){toast("削除できませんでした");}
                refreshObs();
            }).show());
        part(obsActions,obsDelete,1);
        Button test=add(obsPanel,btn("取得テスト（配信なし）",v->testObs()),8,46);test.setTextColor(MINT);
        add(obsPanel,text("保存時と配信開始時にアクセスキーを端末内で暗号化します。取得したURLと配信用キーは保存しません。配信先がRTMPの場合、配信通信は暗号化されません。",12,SUB),6,0);
        refreshObs();
        LinearLayout manual=add(config,group(false),0,0);
        url=field(manual,"rtmps://サーバー名/アプリ名",false);
        key=field(manual,"ストリームキー",true);
        combined=check(manual,"キー込みURLを使う（伏せ字で入力）",false);
        combined.setOnCheckedChangeListener((b,on)->{
            url.setText("");key.setText("");show(url,!on);refreshDestination();
        });
        savedState=add(manual,text("",13,MINT),5,0);
        LinearLayout keys=add(manual,group(true),8,48);
        part(keys,btn("配信先を保存",v->{
            try{endpoint();toast("配信先とキーを保存済みです");}
            catch(IOException e){destinationError(e);}
        }),2);
        deleteKey=btn("削除",v->new AlertDialog.Builder(this).setTitle("配信先とキーを削除しますか？")
            .setMessage("再度配信するには入力が必要です。").setNegativeButton("戻る",null)
            .setPositiveButton("削除",(d,i)->{
                try{vault.delete();resetFields();toast("削除しました");}
                catch(Exception ex){refreshDestination();toast("削除できませんでした");}
            }).show());
        part(keys,deleteKey,1);refreshDestination();
        add(manual,text("配信開始時にも端末内に暗号化して保存します。RTMP は通信が暗号化されません。",12,SUB),7,0);
        useObs.setOnCheckedChangeListener((box,on)->{
            // Never transfer field contents or reuse credentials across destination types.
            resetFields();obsKey.setText("");refreshObs();
            if(!on){portal.destroy();comments.refresh();}
            show(obsPanel,on);show(manual,!on);
            prefs.edit().putBoolean("obs-lookup",on).apply();
        });
        show(obsPanel,useObs.isChecked());show(manual,!useObs.isChecked());
        bgmSettings=new BgmSettings(this);
        bgmButton=add(config,bgmSettings.button(this),10,48);
        rehearse=add(config,btn("リハーサル　／　外部送信なし",v->{lanChoice=null;offline=true;requestStart();}),12,46);
        rehearse.setTextColor(MINT);
        Button lanStart=add(config,btn("Wi-Fi テスト　／　別のスマホで見る",v->{
            if(mode==FILE && pass.isChecked()){toast("性能を測るには「無変換」をオフにしてください");return;}
            if(effective().kbps>8000){toast("Wi-Fi テストは映像 8000 kbps 以下でお試しください");return;}
            LanUi.choose(this,server->{lanChoice=server;offline=true;requestStart();});
        }),8,48);lanStart.setTextColor(MINT);
        texture=new TextureView(this);
        CastPreview preview=castView=add(page,new CastPreview(this,texture,false,this::sizePreview),14,185);
        scroll.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{
            if(castView.expanded() && (b-t!=ob-ot || r-l!=or-ol)){
                fitPreview();
            }
        });
        blank=text("",14,SUB);blank.setGravity(Gravity.CENTER);blank.setBackgroundColor(0xff080b10);preview.addView(blank,-1,-1);
        texture.setSurfaceTextureListener(new TextureView.SurfaceTextureListener(){
            public void onSurfaceTextureAvailable(SurfaceTexture t,int w,int h){screen=new Surface(t);bind();}
            public boolean onSurfaceTextureDestroyed(SurfaceTexture t){
                if(running())job.preview=null;
                if(local!=null)local.setSurface(null);
                if(connected && !running())usb.preview(null);
                if(screen!=null)screen.release();screen=null;return true;
            }
            public void onSurfaceTextureSizeChanged(SurfaceTexture t,int w,int h){}
            public void onSurfaceTextureUpdated(SurfaceTexture t){}
        });
        status=add(page,text("",14,MINT),10,0);
        cover=add(page,btn("映像を隠す",v->{
            if(!running() || mode!=SCREEN)return;
            ScreenPause p=job.tools.sharing;
            if(p!=null)PrivacyOptions.command(job,p.hidden() && !p.resuming());
        }),8,46);show(cover,false);
        reconnect=add(page,btn("キャスト接続",v->{
            if(!running() || !cast(mode) || !job.live)return;
            if(job.desk.route.current().kind==phoneSource())job.desk.select(SourceSwitch.HOLD,null);
            else connectPhone();
        }),8,46);show(reconnect,false);
        lanView=add(page,btn("視聴用 QR ・ ファイル受信 ・ 結果",v->{if(job!=null)LanUi.show(this,job.lan);}),8,46);
        show(lanView,false);
        LinearLayout actions=add(page,group(true),10,50);
        start=btn("●　配信開始",v->{
            if(running()){job.stop();return;}
            if(asking || Broadcast.active!=null)return;
            lanChoice=null;offline=false;
            if(useObs.isChecked() && ShowroomPortal.enabled(this)){
                if(mode==FILE && file==null){toast("先に動画を選択してください");return;}
                if(mode==USB && !connected){toast("先にUSBを接続してください");return;}
                if(obsKey.length()!=0)try{prepareObs();}catch(IOException e){destinationError(e);return;}
                portal.open(this::requestStart);
            }else requestStart();
        });
        start.setTextSize(16);start.setBackground(bg(RED));start.setTextColor(BG);part(actions,start,3);
        mute=btn("マイク切",v->micControl.tap(job));part(actions,mute,2);
        mute.setOnLongClickListener(v->{micControl.hold(job);return true;});
        PressHelp.bind(this,start,()->!running()?"配信開始":job.lan!=null || job.rehearsal?"テスト終了":"配信停止");
        PressHelp.bind(this,select,()->cast(mode)?"名前変更":mode==USB?"USB 接続":"動画を選択");
        PressHelp.bind(this,privacy,"通知対策の設定　›");
        PressHelp.bind(this,restoreLimit,"上限");
        PressHelp.bind(this,obsDelete,"OBS削除");
        PressHelp.bind(this,deleteKey,"配信先削除");
        Button log=add(page,btn("診断ログを見る・コピー",v->diagnostics()),8,46);log.setTextColor(MINT);
        add(page,text("音声ミキサー",18,TEXT),19,0);
        meter=add(page,text("入力音  —　　　マイク  —",13,MINT),8,0);
        music=gain("入力音",80,false);voice=gain("解説マイク",100,true);
        Button effector=add(page,btn("エフェクター（USB楽器・マイク）　›",v->new FxDialog(this)),3,46);effector.setTextColor(MINT);
        bgmVolume=gain("BGM",BgmSettings.volume(this),false);bgmLine=(LinearLayout)bgmVolume.getParent();
        duck=check(page,"話している間、入力音を自動で下げる",true);
        listen=check(page,"端末で作品音を聴く（イヤホン推奨）",false);
        captionBox=add(page,group(false),12,0);add(captionBox,text("テロップ",18,TEXT),0,0);
        capStatus=add(captionBox,text("非表示　•　「反映」で配信映像に表示",13,MINT),6,0);
        title=field(captionBox,"例　作者と観る上映会 ｜ 制作を解説中",false);
        title.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE);title.setSingleLine(false);
        title.setMaxLines(3);title.setFilters(new InputFilter[]{new InputFilter.LengthFilter(90)});title.getLayoutParams().height=dp(84);
        top=check(captionBox,"上に表示（通常は下）",false);large=check(captionBox,"文字を大きくする",false);
        LinearLayout capButtons=add(captionBox,group(true),0,48);
        Button apply=btn("反映",v->applyTitle(true));apply.setTextColor(MINT);part(capButtons,apply,1);
        part(capButtons,btn("非表示",v->applyTitle(false)),1);
        add(captionBox,text("最大3行。長いテロップは末尾を省略します。",12,SUB),7,0);
        tip=add(page,text("",13,SUB),15,0);
        pass.setOnCheckedChangeListener((b,val)->{show(captionBox,!val || mode!=FILE);describe();});
        duck.setOnCheckedChangeListener((b,val)->{if(running())job.mix.duck=val;});
        listen.setOnCheckedChangeListener((b,val)->{if(running())job.listen=val;volume();});
        Broadcast existing=Broadcast.active;
        if(existing!=null && existing.mode==SCREEN && existing.castOut==null){
            job=existing;mode=SCREEN;music.setProgress(job.mix.music);voice.setProgress(job.mix.voice);duck.setChecked(job.mix.duck);
            caption=job.tools.title;
            if(caption!=null){title.setText(caption.text);top.setChecked(caption.top);large.setChecked(caption.large);applyTitle(true);}
            activeUI();
        }else if(getIntent().getBooleanExtra("studio-settings",false)){
            switchTo(FILE);
            show(row,false);show(select,false);show(program,false);show(mic,false);
            show(loop,false);show(pass,false);show(rehearse,false);show(lanStart,false);show(probe,false);show(saver,false);
            sourceNote.setText("配信先を保存し、左上の ‹ で戻ります。音声とタイマーは配信開始前に選べます。");
            for(int i=page.indexOfChild(preview);i<page.getChildCount();i++){
                View child=page.getChildAt(i);
                show(child,child==log || child==status);
            }
            status.setText("設定後は編集画面で配信を開始してください。");
            add(page,btn("編集に戻る",v->finish()),10,48);
        }else switchTo(FILE);
    }
    private void applyTitle(boolean display){
        caption=display?new RemoteTools.Title(title.getText().toString(),top.isChecked(),large.isChecked()):null;
        if(caption!=null && caption.text.isEmpty())caption=null;
        if(running())job.tools.set(caption);
        if(display && caption!=null) {
            title.clearFocus();
            getSystemService(android.view.inputmethod.InputMethodManager.class).hideSoftInputFromWindow(title.getWindowToken(),0);
        }
        capStatus.setText(caption==null?"非表示":(caption.top?"上段　":"下段　")+caption.text);
    }
    private void switchTo(int n){
        if(running() || asking)return;
        if(n!=USB)closeUsb();
        mode=n;describe();
        show(bgmLine,n!=FILE);show(bgmButton,n!=FILE || getIntent().getBooleanExtra("studio-settings",false));
        for(int i:sources){tabs[i].setBackground(bg(n==i?0xff23483e:PANEL));tabs[i].setTextColor(i==n?MINT:TEXT);}
        show(select,n!=SCREEN);show(rehearse,n!=SCREEN);show(loop,n==FILE);show(listen,n==FILE);show(pass,n==FILE);
        show(captionBox,n!=FILE || !pass.isChecked());show(blank,true);
        show(privacy,n==SCREEN);show(portrait,cast(n));program.setChecked(n==FILE || cast(n));
        program.setText(cast(n)?phoneName()+" の音声を送る":n==FILE?"作品の音声を送る":n==USB?"USB の音声も送る":"他のアプリの再生音も送る");
        select.setText(cast(n)?"接続先　"+CastSettings.name(this)+"　› 名前を変更":n==USB?(usb==null?"USB を接続":"USB を切断"):file==null?"動画を選択":fileName+"　›");
        sourceNote.setText(cast(n)?(n==ANDROID_CAST?"もう1台の V Capture で「Android 送信」を選びます。":"")+"同じ Wi-Fi で受信。開始後は待機映像を送り、プレビューを確認してから「配信に映す」を押します。待機中もオンのマイクは届きます。SHOWROOM 互換時は横枠です。":n==FILE?"スタジオから書き出した MP4 を選択。音声は 44.1 / 48 kHz に対応。":
          n==USB?"iPhone の HDMI 出力を UVC ボードに接続します。USB音と内蔵マイクの同時利用は端末により異なります。":
          "通知を映さないため「アプリ1つ」を推奨。画面全体では通知欄を開く前に本体かリモコンで「映像を隠す」を押してください。解説マイクは別操作です。");
        blank.setText(cast(n)?"配信開始後に "+phoneName()+" を接続":n==FILE?"配信開始後に動画を表示":n==USB?"USB 入力を待っています":"共有する画面は開始時に選択");
        tip.setText(n==SCREEN?"配信中は別のアプリに移れます。停止は通知またはこの画面から。再生音は録音を許可したアプリのみです。":"配信中はこの画面を開いたままにします。別のアプリに移ると配信が終了します。");
        status.setText("配信待機　／　"+modes[n]);show(mute,false);
    }
    private void connectPhone(){
        if(!running() || !job.live || pairing!=null || job.show.stopped)return;
        boolean tall=job.height>job.width;
        MirrorSession m=new MirrorSession(tall?720:1280,tall?1280:720,mode==ANDROID_CAST);
        m.audio.enable(job.program);
        job.desk.select(phoneSource(),m);
        pairing=new MirrorDialog(this,job,m);
    }
    private void select(){
        if(cast(mode)){
            CastSettings.edit(this,()->select.setText("接続先　"+CastSettings.name(this)+"　› 名前を変更"));return;
        }
        if(mode==FILE){
            Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("video/*").addCategory(Intent.CATEGORY_OPENABLE);
            try{startActivityForResult(i,20);}catch(Exception e){toast("動画を選択できません");}
        }else if(usb!=null){closeUsb();switchTo(USB);}
        else if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{Manifest.permission.CAMERA},10);
        else connect();
    }
    private void connect(){
        List<UsbDevice> items=new ArrayList<>();List<String> names=new ArrayList<>();
        for(UsbDevice d:getSystemService(UsbManager.class).getDeviceList().values()){
            for(int i=0;i<d.getInterfaceCount();i++)if(d.getInterface(i).getInterfaceClass()==14){
                items.add(d);names.add(d.getProductName()+"   #"+d.getDeviceId());break;
            }
        }
        if(items.isEmpty()){Trace.note("USB 検出：UVC機器なし");toast("UVC機器が見つかりません。給電・OTG・ケーブルを確認してください。");return;}
        if(items.size()==1)open(items.get(0));else new AlertDialog.Builder(this).setTitle("USB 映像を選択")
            .setItems(names.toArray(new String[0]),(d,i)->open(items.get(i))).show();
    }
    private void open(UsbDevice d){
        Trace.step("USB 接続・UVCプレビュー準備");usb=new Input(this,d,effective(),this);select.setText("USB を切断");status.setText("接続中…");
    }
    public void ready(Input i){
        if(i!=usb)return;connected=true;bind();show(blank,false);
        Trace.note("USB 準備完了 "+i.size.width+" × "+i.size.height+" / "+i.size.fps+" fps");
        status.setText("USB　"+i.size.width+" × "+i.size.height+"　"+i.size.fps+" fps");
    }
    public void failed(Input i,String why){
        if(i!=usb)return;
        String detail=why.contains("許可")?"権限なし":why.contains("外れ")?"機器の切断":
            why.contains("タイムアウト")?"プレビュー起動タイムアウト":why.contains("MJPEG")?"非対応の映像モード":"接続エラー";
        Trace.note("× USB "+detail);
        if(running())job.stop();else closeUsb();toast(why);status.setText(why);
    }
    private void closeUsb(){
        if(usb!=null)usb.close();usb=null;connected=false;
        if(mode==USB){select.setText("USB を接続");show(blank,true);}
    }
    private void bind(){
        if(running()){
            if(mode!=SCREEN)job.preview=screen;
            if(local!=null)local.setSurface(screen);
        }else if(connected)usb.preview(screen);
    }
    private void refreshObs(){
        boolean saved=obsVault.saved();
        obsDelete.setEnabled(saved);obsDelete.setAlpha(saved?1f:0.4f);
        obsKey.setHint(saved?"変更時だけ新しいアクセスキーを入力":"OBSアクセスキー");
        obsState.setText(saved?"● 保存済み　空欄で毎回配信先を自動取得":"未保存　外部エンコーダーのストリームキーとは別です");
    }
    private void prepareObs()throws IOException{
        String text=obsKey.getText().toString().trim();
        if(text.isEmpty() && obsVault.saved())return;
        obsVault.access(text,true);
        obsKey.setText("");obsKey.clearFocus();refreshObs();
        getSystemService(android.view.inputmethod.InputMethodManager.class).hideSoftInputFromWindow(obsKey.getWindowToken(),0);
    }
    private void testObs(){
        if(testing!=null || running())return;
        final String access;
        final boolean entered=!obsKey.getText().toString().trim().isEmpty();
        try{access=obsVault.access(obsKey.getText().toString(),false);}
        catch(IOException e){destinationError(e);return;}
        final ShowroomAccess request=new ShowroomAccess();
        testing=request;
        final AlertDialog dialog=new AlertDialog.Builder(this).setTitle("SHOWROOM 取得テスト")
            .setMessage("配信先を確認中…  映像と音声は送信しません。")
            .setNegativeButton("中止",null).create();
        testDialog=dialog;
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.setOnDismissListener(d->{
            if(testing==request){testing=null;request.cancel();}
            if(testDialog==dialog)testDialog=null;
        });
        dialog.show();
        new Thread(()->{
            String detail;
            try{
                Publisher.Endpoint result=request.fetch(access);
                detail="配信先を取得できました（"+(result.tls?"RTMPS":"RTMP")+"）。配信は開始していません。"+
                    (entered?"このキーを使うには「アクセスキーを保存」を押してください。":"本番でも開始時に再取得します。");
            }catch(Trace.Fault fault){detail=fault.getMessage();}
            final String message=detail;
            handler.post(()->{
                if(testing!=request || isFinishing() || isDestroyed() || !dialog.isShowing())return;
                testing=null;
                dialog.setMessage(message);
                dialog.getButton(DialogInterface.BUTTON_NEGATIVE).setText("閉じる");
            });
        },"SHOWROOM check").start();
    }
    private void refreshDestination(){
        boolean saved=vault.saved();
        deleteKey.setEnabled(saved);deleteKey.setAlpha(saved?1f:0.4f);
        savedState.setText(saved?"● 配信先とキーは保存済み　空欄のまま再利用できます":"未保存　保存したキーは再表示できません");
        url.setHint(saved?"配信先の変更時のみ入力":"rtmps://サーバー名/アプリ名");
        key.setHint(combined.isChecked()?"キー込みURL":saved?"キーの変更時のみ入力":"ストリームキー");
    }
    private void resetFields(){
        url.setText("");key.setText("");combined.setChecked(false);refreshDestination();
        url.clearFocus();key.clearFocus();
        getSystemService(android.view.inputmethod.InputMethodManager.class).hideSoftInputFromWindow(key.getWindowToken(),0);
    }
    private Publisher.Endpoint endpoint()throws IOException{
        if(useObs.isChecked()){prepareObs();return null;}
        String server=url.getText().toString().trim(),token=key.getText().toString().trim();
        if(combined.isChecked()){server=token;token="";}
        else if(!server.isEmpty() && token.isEmpty())throw new IOException("URLを入力した場合はキーも入力してください。キー込みURLは専用のチェックを入れてください。");
        Publisher.Endpoint ep=vault.use(server,token);
        resetFields();return ep;
    }
    private void destinationError(IOException e){
        Trace.step("配信先の設定");Trace.failure(e,e.getMessage());
        status.setText(e.getMessage());toast(e.getMessage());
    }
    private void diagnostics(){
        ScrollView box=new ScrollView(this);box.setBackgroundColor(BG);
        TextView t=text("",13,TEXT);t.setTypeface(Typeface.MONOSPACE);t.setTextIsSelectable(true);
        t.setPadding(dp(14),dp(12),dp(14),dp(12));box.addView(t);
        AlertDialog dlg=new AlertDialog.Builder(this).setTitle("配信診断ログ  ／  直近160行")
            .setView(box).setPositiveButton("閉じる",null).setNegativeButton("全消去",null)
            .setNeutralButton("直近分をコピー",null).create();
        dlg.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dlg.show();
        dlg.getButton(DialogInterface.BUTTON_NEUTRAL).setOnClickListener(v->{
            String data=Trace.latest();
            if(!data.isEmpty()){
                getSystemService(android.content.ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("V Capture Live",data));
                toast("直近の診断ログをコピーしました");
            }
        });
        dlg.getButton(DialogInterface.BUTTON_NEGATIVE).setOnClickListener(v->new AlertDialog.Builder(this).setMessage("診断ログをすべて消去しますか？")
            .setPositiveButton("消去",(d,i)->Trace.clear()).setNegativeButton("戻る",null).show());
        Runnable refresh=new Runnable(){
            String last;
            public void run(){
                String data=Trace.snapshot();
                if(!data.equals(last)){
                    last=data;t.setText(data.isEmpty()?"まだ記録はありません":data);
                    box.post(()->box.fullScroll(View.FOCUS_DOWN));
                }
                handler.postDelayed(this,750);
            }
        };
        dlg.setOnDismissListener(d->handler.removeCallbacks(refresh));refresh.run();
    }
    private void requestStart(){
        if(asking || running())return;
        Trace.begin(modes[mode]+(lanChoice!=null?" Wi-Fi テスト":offline?"  リハーサル・外部送信なし":"  配信")+"  Android API "+Build.VERSION.SDK_INT);
        if(mode==FILE && file==null){Trace.note("動画未選択");toast("動画を選択してください");return;}
        if(mode==USB && (!connected || usb.lastFrame==0 || SystemClock.elapsedRealtime()-usb.lastFrame>2200)){
            Trace.note("USB映像が未接続または未到着");toast("USB 映像を確認してから開始してください");return;
        }
        try{if(!offline){endpoint();Trace.note(useObs.isChecked()?"SHOWROOM OBS 自動取得を選択":"配信設定の確認完了");}}catch(IOException e){destinationError(e);return;}
        if((mic.isChecked() || mode!=FILE && !cast(mode) && program.isChecked()) && checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
            Trace.step("マイク権限の確認");requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},11);return;
        }
        if(mode==SCREEN && Build.VERSION.SDK_INT>=33 && !notificationsAsked && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){
            notificationsAsked=true;requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},12);return;
        }
        if(mode==SCREEN){
            asking=true;
            Trace.step("画面共有の許可");try{startActivityForResult(getSystemService(MediaProjectionManager.class).createScreenCaptureIntent(),21);}
            catch(Exception e){asking=false;toast(Trace.failure(e,"画面の共有を開始できません"));}
        }else begin(null);
    }
    public void onRequestPermissionsResult(int request,String[] names,int[] grants){
        super.onRequestPermissionsResult(request,names,grants);
        if(request==191){if(grants.length==0 || grants[0]!=PackageManager.PERMISSION_GRANTED)toast("解説マイクをオンにするにはマイク権限が必要です");return;}
        if(request==MicControl.REQUEST){micControl.result(job,grants);return;}
        if(request==12){requestStart();return;}
        if(grants.length==0 || grants[0]!=PackageManager.PERMISSION_GRANTED){Trace.note(request==11?"マイク権限なし":"カメラ権限なし");toast("権限が許可されませんでした");return;}
        if(request==10 && mode==USB)connect();else if(request==11)requestStart();
    }
    protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);asking=false;
        if(request==BgmSettings.PICK){bgmSettings.result(this,result,data);return;}
        if(result!=RESULT_OK || data==null){if(request==21)Trace.note("画面共有をキャンセル");return;}
        if(request==20 && data.getData()!=null){
            file=data.getData();fileName="選択済みの動画";
            try(android.database.Cursor c=getContentResolver().query(file,new String[]{"_display_name"},null,null,null)){
                if(c!=null && c.moveToFirst())fileName=c.getString(0);
            }catch(Exception ignored){}
            select.setText(fileName+"　›");status.setText("動画を選択しました");
        }else if(request==21 && mode==SCREEN)begin(data);
    }
    @SuppressWarnings("deprecation")
    private void begin(Intent token){
        if(Broadcast.active!=null){toast("配信が終了するまでお待ちください");return;}
        try{
            Trace.step("配信準備");Publisher.Endpoint ep=offline?null:endpoint();
            android.util.DisplayMetrics metrics=new android.util.DisplayMetrics();
            metrics.setTo(getResources().getDisplayMetrics());
            if(Build.VERSION.SDK_INT>=30){Rect rect=getWindowManager().getMaximumWindowMetrics().getBounds();metrics.widthPixels=rect.width();metrics.heightPixels=rect.height();}
            else getWindowManager().getDefaultDisplay().getRealMetrics(metrics);
            int w=metrics.widthPixels,h=metrics.heightPixels;
            if(cast(mode)){
                boolean tall=portrait.isChecked() && !showroom.isChecked();
                w=tall?720:1280;h=tall?1280:720;
            }else if(mode==USB){w=usb.size.width;h=usb.size.height;usb.preview(null);}
            else{
                if(mode==FILE){
                    Trace.step("動画のサイズ・回転情報の取得");try(MediaMetadataRetriever md=new MediaMetadataRetriever()){
                        md.setDataSource(this,file);
                        w=Integer.parseInt(md.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH));
                        h=Integer.parseInt(md.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT));
                        String rotation=md.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION);
                        if("90".equals(rotation) || "270".equals(rotation)){int swap=w;w=h;h=swap;}
                    }
                }
            }
            Encoding options=effective();
            boolean sr=showroom.isChecked();
            int inputW=w,inputH=h;
            if(mode!=FILE || !pass.isChecked()){
                int[] scaled=options.fit(w,h);
                inputW=scaled[0];inputH=scaled[1];
                w=sr?options.longEdge():inputW;h=sr?options.edge:inputH;
                if(sr)Trace.note("SHOWROOM 互換 ON  入力 "+inputW+" × "+inputH+" → 横画面・全体表示");
            }
            Trace.note("出力 "+(mode==FILE && pass.isChecked()?"H.264 無変換 "+w+" × "+h:options.details(w,h,options.fps))+" / AAC "+options.aac+" kbps");
            if(mode!=FILE || !pass.isChecked())Trace.note("H.264 "+(options.codec.isEmpty()?"自動":options.codec)+" / GOP "+options.interval+"秒 / "+new String[]{"自動","Baseline","Main","High"}[options.profile]);
            Trace.note("入力音="+program.isChecked()+" マイク="+mic.isChecked()+" ループ="+(mode==FILE && loop.isChecked()));
            Trace.step(mode==SCREEN?"画面共有サービスの起動":"入力の準備");
            Commentary mix=new Commentary(mic.isChecked());mix.loop=mode==FILE && loop.isChecked();
            mix.music=music.getProgress();mix.voice=voice.getProgress();mix.duck=duck.isChecked();
            job=new Broadcast(this,mode,w,h,metrics.densityDpi,mode==FILE?file:null,mode==USB?usb:null,program.isChecked(),ep,mix,options,inputW,inputH,sr,probe.isChecked(),!offline && useObs.isChecked());
            if(cast(mode)){job.desk=new SwitchDesk(job,0);offerCast=true;}
            if(offline)job.lan=lanChoice;lanChoice=null;
            job.pass=mode==FILE && pass.isChecked();job.listen=listen.isChecked();job.tools.set(caption);
            if(!offline && !job.pass && adaptive.isChecked() && options.kbps>48){
                job.capKey=capKey();job.show.net.uplink.enabled=true;
            }
            Broadcast.active=job;activeUI();
            if(mode==SCREEN)startForegroundService(new Intent(this,ProjectionService.class).putExtra("consent",token));
            else{if(job.pass)startLocal();job.start(null);}
        }catch(Exception e){
            if(running())job.stop();
            String why=Trace.failure(e,null);status.setText(why);toast(why);
            Trace.note("配信先への接続前に停止");
        }
    }
    private void activeUI(){
        comments.bind(job);
        show(config,false);show(mute,true);micControl.update(mute,job);show(blank,mode==SCREEN);
        if(mode==SCREEN)blank.setText("配信操作画面は保護されています\n説明したいアプリに切り替えてください");
        qrShown=false;show(lanView,job.lan!=null);
        start.setText(job.linked?"■　RTMP送信停止":job.lan!=null?"■　テスト終了":job.rehearsal?"■　リハーサル終了":"■　配信停止");start.setBackground(bg(0xfffae6df));bind();
        timer.setTextColor(job.rehearsal?MINT:RED);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        scroll.post(()->scroll.scrollTo(0,0));
    }
    private void volume(){
        if(local!=null)try{float v=listen.isChecked()?1:0;local.setVolume(v,v);}catch(Exception ignored){}
    }
    private boolean playerReady;
    private void startLocal(){
        try{
            local=new MediaPlayer();local.setDataSource(this,file);local.setSurface(screen);volume();
            local.setOnPreparedListener(p->playerReady=true);
            local.setOnErrorListener((p,a,b)->{playerReady=false;return true;});local.prepareAsync();
        }catch(Exception e){closeLocal();}
    }
    private void closeLocal(){if(local!=null)local.release();local=null;playerReady=false;lastRound=-1;}
    private void update(){
        mixer.bind(job);
        if(job!=null && job.live && !job.done){
            if(music.getProgress()!=job.mix.music)music.setProgress(job.mix.music);
            if(voice.getProgress()!=job.mix.voice)voice.setProgress(job.mix.voice);
            if(duck.isChecked()!=job.mix.duck)duck.setChecked(job.mix.duck);
        }
        comments.bind(job);
        if(bgmVolume!=null && !bgmVolume.isPressed()){
            int value=running()?job.mix.bgmVolume:BgmSettings.volume(this);
            if(value!=bgmVolume.getProgress())bgmVolume.setProgress(value);
        }
        if(job==null){
            if(mode==SCREEN){
                String next=PrivacyOptions.summary(this);
                if(!next.contentEquals(privacy.getText()))privacy.setText(next);
            }
            return;
        }
        ScreenPause g=job.tools.sharing;
        show(cover,mode==SCREEN && g!=null && !job.done);
        if(mode==SCREEN && g!=null){
            cover.setEnabled(!g.checking);
            String label=g.checking?"通知対策を確認中":g.action()+"　／　"+g.status();
            if(!label.contentEquals(cover.getText()))cover.setText(label);
        }
        portal.update(job);
        RemoteTools.Title current=job.tools.title;
        if(caption!=current){
            boolean editing=title.hasFocus() || !title.getText().toString().equals(caption==null?"":caption.text);
            caption=current;
            capStatus.setText(current==null?"非表示":(current.top?"上段　":"下段　")+current.text);
            if(current!=null && !editing){
                title.setText(current.text);top.setChecked(current.top);large.setChecked(current.large);
            }
        }
        if(pairing!=null && !pairing.update())pairing=null;
        if(job.done){
            castView.select(null);offerCast=false;show(reconnect,false);
            show(lanView,false);closeLocal();String result=job.status;job=null;offline=false;start.setBackground(bg(RED));start.setText("●　配信開始");
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            show(config,true);boolean source=program.isChecked();switchTo(mode);program.setChecked(source);
            if(mode==USB)closeUsb();
            status.setText(result);scroll.post(()->scroll.scrollTo(0,Math.max(0,status.getTop()-dp(20))));toast(result);meter.setText("入力音  —　　　マイク  —");timer.setText("00:00:00");timer.setTextColor(MINT);return;
        }
        long t=job.mix.elapsed/1000000;
        timer.setText(String.format(Locale.US,"%02d:%02d:%02d",t/3600,t/60%60,t%60));
        if(job.lan!=null && !qrShown && job.live)qrShown=LanUi.show(this,job.lan);
        if(cast(mode) && job.live && !job.show.stopped){
            SourceSwitch.Pick<Object> selected=job.desk.route.current();
            castView.select(selected.kind==phoneSource() && job.desk.route.active(selected)?selected:null);
            if(offerCast){offerCast=false;connectPhone();}
            show(reconnect,true);
            reconnect.setText(job.desk.route.current().kind==phoneSource()?phoneName()+" を切断して待機":phoneName()+" を再接続");
        }
        status.setText((job.lan!=null?"Wi-Fi テスト":job.rehearsal?"リハーサル・外部送信なし":job.status)+"　／　"+modes[mode]+(cast(mode)?"　"+job.desk.status():"")+(mode==FILE && job.live?"　"+(job.cycle+1)+" 周目":"")+(job.encodingInfo==null?"":"\n"+job.encodingInfo)+
            (job.lan!=null?"\n"+job.lan.report():"")+
            (job.live && !job.rehearsal?"\n"+job.show.net.uplink.status():""));
        micControl.update(mute,job);
        meter.setText(FloatingMixer.status(job));
        if(playerReady && local!=null && job.live)try{
            if(lastRound!=job.cycle || Math.abs(local.getCurrentPosition()-job.pos/1000)>1250){
                local.seekTo(job.pos/1000,MediaPlayer.SEEK_CLOSEST);lastRound=job.cycle;
            }
            if(!local.isPlaying())local.start();
        }catch(Exception e){closeLocal();}
    }
    private final Runnable tick=new Runnable(){public void run(){if(visible){update();handler.postDelayed(this,250);}}};
    protected void onStart(){super.onStart();visible=true;handler.removeCallbacks(tick);tick.run();}
    protected void onResume(){super.onResume();micControl.resume(job);}
    protected void onPause(){micControl.pause();super.onPause();}
    protected void onStop(){
        micControl.stop();
        if(pairing!=null){pairing.cancel();pairing=null;}
        visible=false;handler.removeCallbacks(tick);
        if(running() && mode!=SCREEN){job.stop();closeLocal();}
        if(usb!=null && !running())closeUsb();
        super.onStop();
    }
    protected void onDestroy(){
        if(mixer!=null)mixer.close();
        if(portal!=null)portal.destroy();
        if(testing!=null){testing.cancel();testing=null;}
        if(testDialog!=null)testDialog.dismiss();
        handler.removeCallbacksAndMessages(null);
        if(running() && (mode!=SCREEN || isFinishing()))job.stop();
        closeLocal();closeUsb();super.onDestroy();
    }
    private void back(){
        if(castView!=null && castView.back())return;
        if(!running()){finish();return;}
        new AlertDialog.Builder(this).setMessage("配信を停止して戻りますか？").setNegativeButton("続ける",null)
            .setPositiveButton("停止",(d,i)->{if(job!=null)job.stop();}).show();
    }
    public void onBackPressed(){back();}
}
