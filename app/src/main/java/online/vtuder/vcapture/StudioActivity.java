package online.vtuder.vcapture;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.util.Locale;

/** APK-only browser. Starting a network broadcast always takes an explicit native action. */
public final class StudioActivity extends Activity {
    private StudioEdition edition;
    private StudioHubs hubs;
    private static final int BG=0xff101216,TEXT=0xfff5f5f6,MINT=0xff7beace,RED=0xffff715e;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private WebView web;
    private SwitchPanel panel;
    AvatarPanel avatar;
    private LinearLayout header;
    void showControls(boolean show){
        header.setVisibility(show?View.VISIBLE:View.GONE);
        comments.showBar(show);
        if(avatar!=null && avatar.pad!=null)avatar.pad.controls(show);
    }
    void gameComments(){comments.openFromGame(job);}
    private RoomPanel comments;
    private ShowroomPortal portal;
    private boolean multi,notified;
    boolean foreground(){return visible && !isFinishing() && !rendererGone;}
    private String idle(){return multi?"切替配信":"STUDIO  "+edition.version;}
    private String action(){return multi?"配信準備":"今だけ配信";}
    private StudioFiles files;
    private Button go,settings;
    private TextView state;
    private BgmSettings bgmSettings;
    private Broadcast job;
    private FloatingMixer mixer;
    volatile StudioFeed feed;
    StudioCache cache;
    final MicControl micControl=new MicControl(this);
    private boolean visible,qrShown;
    boolean rendererGone;
    private int minutes=3;
    private long until;
    private final Runnable refresh=new Runnable(){
        public void run(){
            mixer.bind(job);comments.bind(job);if(visible)portal.update(job);
            if(job==null)return;
            if(job.done){
                String result=job.status;boolean lan=job.lan!=null;
                detach();if(panel!=null)panel.bind(null);if(avatar!=null)avatar.bind(null);job=null;
                state.setText(idle());settings.setText("配信設定");settings.setContentDescription("配信設定");settings.setTextColor(TEXT);settings.setEnabled(true);
                go.setText(action());go.setBackgroundColor(RED);
                getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                if(visible && lan && !isFinishing())new AlertDialog.Builder(StudioActivity.this).setTitle("テスト結果").setMessage(result).setPositiveButton("閉じる",null).show();
                else if(visible)toast(result);
                return;
            }
            if(job.live && until==0 && minutes>0)until=SystemClock.elapsedRealtime()+minutes*60000L;
            long seconds=until==0?job.mix.elapsed/1000000:Math.max(0,(until-SystemClock.elapsedRealtime()+999)/1000);
            if(until!=0 && seconds==0 && !job.show.stopped){Trace.note("タイマーで停止");stopNow();}
            if(job.live && visible && !qrShown && job.lan!=null)qrShown=LanUi.show(StudioActivity.this,job.lan);
            String label=job.show.stopped?"停止中":!job.live?"準備中":job.lan!=null?"Wi-Fi・QR":job.rehearsal?"試運転":job.linked?"RTMP送信":"● LIVE";
            StudioFeed f=feed;int saved=f==null?-1:f.saved();
            state.setText(label+String.format(Locale.US,"  %02d:%02d",seconds/60,seconds%60)+(saved<0?"":saved>=100?"  絵 保存済":"  絵 "+saved+"%"));
            micControl.update(settings,job);
            if(panel!=null)panel.update();
            ui.postDelayed(this,200);
        }
    };
    private int dp(int v){return Math.round(v*getResources().getDisplayMetrics().density);}
    void toast(String msg){Toast.makeText(this,msg,Toast.LENGTH_LONG).show();}
    boolean busy(){return job!=null && !panel.allowsFiles();}
    boolean choosing(){return files!=null && files.choosing();}
    void preparePicker(boolean project,Runnable open,Runnable cancel){
        if(job==null || job.done){open.run();return;}
        if(!job.live || job.show.stopped){toast("配信の開始・停止が完了してから開いてください");cancel.run();return;}
        if(project || !panel.allowsFiles())panel.prepareProject(open,cancel);
        else open.run();
    }
    private Button add(LinearLayout bar,String name,int width,View.OnClickListener f){
        Button b=new Button(this);b.setText(name);b.setOnClickListener(f);b.setTextColor(TEXT);
        b.setBackgroundColor(0xff222630);b.setPadding(0,0,0,0);b.setTextSize(13);b.setAllCaps(false);
        bar.addView(b,dp(width),-1);return b;
    }
    protected void onCreate(Bundle saved){
        super.onCreate(saved);multi=getIntent().getBooleanExtra("switch",false);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        cache=new StudioCache(getCacheDir());edition=StudioEdition.current(this);
        SharedPreferences history=getSharedPreferences("live-diagnostics",MODE_PRIVATE);
        Trace.attach(history.getString("rows",""),v->history.edit().putString("rows",v).apply());
        LinearLayout page=new LinearLayout(this);page.setOrientation(LinearLayout.VERTICAL);
        page.setBackgroundColor(BG);page.setFitsSystemWindows(true);setContentView(page);
        mixer=new FloatingMixer(this,getWindow(),micControl);
        LinearLayout bar=header=new LinearLayout(this);page.addView(bar,-1,dp(46));
        Button back=add(bar,"‹",40,v->onBackPressed());back.setTextSize(25);back.setContentDescription("閉じる");
        state=new TextView(this);state.setTextSize(12);state.setTextColor(MINT);state.setGravity(Gravity.CENTER);
        state.setText(idle());bar.addView(state,new LinearLayout.LayoutParams(0,-1,1));
        state.setOnClickListener(v->info());
        if(multi){avatar=new AvatarPanel(this);bar.addView(avatar.shortcut(true),dp(66),dp(43));}
        settings=add(bar,"配信設定",76,v->{
            if(job==null)startActivity(new Intent(this,LiveActivity.class).putExtra("studio-settings",true));
            else micControl.tap(job);
        });
        PressHelp.bind(this,back,"‹");
        PressHelp.bind(this,state,"状況");
        settings.setOnLongClickListener(v->{
            if(job==null)return PressHelp.show(this,v,"配信設定");
            micControl.hold(job);return true;
        });
        go=add(bar,action(),98,v->{if(job==null)dialog();else stopNow();});
        go.setTextColor(BG);go.setBackgroundColor(RED);
        PressHelp.bind(this,go,()->job==null?action():job.rehearsal || job.lan!=null?"テスト終了":"配信停止");
        portal=new ShowroomPortal(this,()->{});
        comments=new RoomPanel(this,page,portal);
        web=new WebView(this);web.setBackgroundColor(BG);web.setSaveEnabled(false);
        panel=new SwitchPanel(this,web,page,multi);
        LinearLayout workspace=avatar==null?page:avatar.pad.content;
        workspace.addView(web,new LinearLayout.LayoutParams(-1,0,1));
        StudioEdition.configure(web);
        if(edition.id.isEmpty()){
            hubs=new StudioHubs(this,web);web.addJavascriptInterface(hubs,"StudioHubs");
        }
        web.setWebViewClient(edition.new Client(){
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest r){
                if(hubs!=null){
                    WebResourceResponse local=hubs.response(r);
                    if(local!=null)return local;
                }
                return super.shouldInterceptRequest(view,r);
            }
            public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail d){
                rendererGone=true;
                if(panel!=null && job!=null && !job.done){
                    panel.stop();detach();files.close();
                    ((ViewGroup)v.getParent()).removeView(v);v.destroy();
                    TextView warning=new TextView(StudioActivity.this);
                    warning.setText("STUDIO の動作が停止しました。"+(multi?"動画・画面共有・待機に切り替えられます。":"待機画面を送っています。")+"配信終了後に開き直してください。");
                    warning.setPadding(dp(20),dp(20),dp(20),dp(20));page.addView(warning,-1,-2);
                    return true;
                }
                stopNow();toast("編集画面が停止しました。再度開き、復元データを確認してください。");finish();return true;
            }
        });
        files=new StudioFiles(this,web);web.setWebChromeClient(files);
        web.addJavascriptInterface(files,"StudioHost");
        web.loadUrl(edition.url());
        if(Broadcast.active!=null && Broadcast.active.desk!=null && Broadcast.active.mode==(multi?Broadcast.SWITCH:Broadcast.STUDIO)){
            job=Broadcast.active;minutes=(int)(job.desk.limitUs/60000000L);
            // Reattaching the controls must not tear down an ongoing projection.
            if(job.desk.route.current().kind==SourceSwitch.STUDIO || job.desk.route.current().kind==SourceSwitch.GAME)job.desk.select(SourceSwitch.HOLD,null);
            if(avatar!=null)avatar.bind(job);
            panel.bind(job);go.setText("■ 停止");micControl.update(settings,job);refresh.run();
        }
    }
    private void info(){
        if(job!=null && job.lan!=null){LanUi.show(this,job.lan);return;}
        String text=job==null && multi?"STUDIO "+edition.label()+"\n最初は待機画面を送ります。「動画」は端末の動画、「画面共有」はこの端末、「Android受信」は別のAndroid、「iPhone」は同じWi-FiのiPhone画面と音声、「USB」はキャプチャーボード、「STUDIO」は作品のみ。「ゲーム」はZIPを追加して、試し遊びの後に「配信に映す」で切り替えます。「待機」を再度押すと文言とメロディを設定できます。配信停止は上部の停止ボタンまたは通知から。":job==null?"VERMILION STUDIO "+edition.label()+"\n「メニュー」→「読込」→「プロジェクトを開く」でZIPを選択。終了前に「保存」でZIPを端末に保存してください。\n\n「今だけ配信」で作品だけを送信します。配信中のシークや変更もそのまま反映されます。":
            (job.rehearsal?"リハーサル（外部送信なし）":"配信状況")+"\n"+job.status+"\n"+(job.encodingInfo==null?"":job.encodingInfo)+"\n"+
            (job.rehearsal?"":job.show.net.uplink.status())+"\n"+FloatingMixer.status(job)+
            (feed==null?"":"\n"+feed.summary()+(feed.saved()<0?"":"\n作品の絵の保存 "+feed.saved()+"%"));
        new AlertDialog.Builder(this).setTitle("STUDIO").setMessage(text).setPositiveButton("閉じる",null)
            .setNeutralButton("ライセンス",(d,i)->licenses()).show();
    }
    private void licenses(){
        StringBuilder content=new StringBuilder();
        for(String name:new String[]{"NOTICE.txt","GPL-2.txt"})try(BufferedReader r=new BufferedReader(new InputStreamReader(getAssets().open("studio/"+name),"UTF-8"))){
            String line;while((line=r.readLine())!=null)content.append(line).append('\n');
        }catch(IOException ignored){}
        new AlertDialog.Builder(this).setTitle("VERMILION STUDIO").setMessage(content).setPositiveButton("閉じる",null).show();
    }
    private void dialog(){
        if(rendererGone){toast("編集画面を開き直してください");return;}
        if(Broadcast.active!=null){toast("ほかの配信が終了するまでお待ちください");return;}
        if(!notified && Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){
            notified=true;requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},94);return;
        }
        SharedPreferences prefs=getSharedPreferences("live-options",MODE_PRIVATE);
        boolean obs=prefs.getBoolean("obs-lookup",false),sr=prefs.getBoolean("showroom",false);
        String cap=sr?"limit-showroom":"limit-live";
        Encoding base=sr?Encoding.showroom():EncoderSetup.read(this,true);
        Encoding enc=base.limited(prefs.getInt(cap,base.kbps));
        LinearLayout body=new LinearLayout(this);body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(21),dp(10),dp(21),dp(10));
        ScrollView scroll=new ScrollView(this);scroll.addView(body);
        TextView note=new TextView(this);note.setTextColor(TEXT);
        note.setText((obs?"SHOWROOM ・ OBSアクセスキー":"保存済みの手動配信先")+"\n"+enc.summary(true,false)+" ／ AAC "+enc.aac+" kbps\n\n作品だけを送ります。再生・停止・シークや編集結果はすぐ反映されます。停止中の絵も配信されます。リハーサルでは絵がそろうまで繰り返し再生し、本番で再利用します。\n\n自動停止までの時間");
        if(multi)note.setText((obs?"SHOWROOM ・ OBSアクセスキー":"保存済みの手動配信先")+"\n"+enc.summary(true,false)+" ／ AAC "+enc.aac+" kbps\n\n「配信者準備中」で開始します。動画・画面共有・iPhone・Android受信・USB・ゲーム・STUDIO は配信中に選びます。キャスト音声は接続時に選択できます。解説マイクは待機中も有効です。\n\n自動停止までの時間");
        body.addView(note);
        if(avatar!=null && avatar.model.enabled)note.setText("VTuber 表示オン　／　待機中も映ります\n"+note.getText());
        CheckBox vertical=new CheckBox(this);vertical.setText("縦画面で配信（通常は横）");
        CheckBox music=new CheckBox(this);music.setText("待機メロディを流す");music.setChecked(true);
        Spinner limit=new Spinner(this);int[] times={1,3,5,10,15,30,0};
        limit.setAdapter(new ArrayAdapter<String>(this,android.R.layout.simple_spinner_dropdown_item,new String[]{"1 分","3 分","5 分","10 分","15 分","30 分","手動で停止"}));
        limit.setSelection(multi?6:1);body.addView(limit,-1,dp(48));
        if(multi && !sr)body.addView(vertical);body.addView(music);
        if(multi){
            music.setText("待機メロディを流す（共通BGMが優先）");
            bgmSettings=new BgmSettings(this);
            body.addView(bgmSettings.button(this),-1,dp(48));
        }
        CheckBox audio=new CheckBox(this);audio.setText(multi?"動画・ゲーム・STUDIO の音を送る":"作品の音を送る");audio.setChecked(true);body.addView(audio);
        CheckBox mic=new CheckBox(this);mic.setText("解説マイクを使う（配信中も切替可）");body.addView(mic);
        Button effector=new Button(this);effector.setAllCaps(false);effector.setText("エフェクター（USB楽器・マイク）　›");body.addView(effector);
        effector.setOnClickListener(v->new FxDialog(this));
        TextView warning=new TextView(this);warning.setTextColor(0xffffb387);
        warning.setText("リハーサルは外部送信なし。自動停止の対象はこのアプリからの送信です。公開範囲やアーカイブは配信先で確認してください。「作品変更」で準備中になり、ファイル選択中も配信を続けます。通常のアプリ切替では停止します。");
        if(multi)warning.setText("リハーサルは外部送信なし。アプリを離れても配信は継続します。終了は上部または通知の「配信停止」で。画面共有の終了だけでは待機に戻ります。");
        warning.append("\n別の作品を開くときは「作品変更」→ 読込・確認 →「作品を映す」。準備中もオンのマイクとタイマーは継続します。");
        warning.append("\n上のマイクボタンをタップで入／切、長押しで消音。イヤホン推奨です。");
        if(multi)warning.append("\n長時間の配信は「手動で停止」を選択。ロックで画面共有が終了すると待機に戻ります。待機・動画などのバックグラウンド送信には Android 15 以降で原則 24 時間に計 6 時間の制限があります。");
        body.addView(warning);
        LanServer[] choice={null};
        Button test=new Button(this);test.setText("Wi-Fi テスト ／ 別のスマホで見る");
        PressHelp.bind(this,test,"Wi-Fi テスト　／　別のスマホで見る");body.addView(test,0);
        DialogInterface.OnClickListener action=(d,which)->{
            boolean offline=which==DialogInterface.BUTTON_NEUTRAL;
            if(mic.isChecked() && checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
                requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},91);return;
            }
            if(!offline && !new StreamVault(this,obs).saved()){toast("先に「配信設定」で配信先を保存してください");return;}
            minutes=times[limit.getSelectedItemPosition()];
            ValueCallback<String> launch=size->{
                if(!visible || job!=null || Broadcast.active!=null || rendererGone || isFinishing())return;
                if(size==null || !size.matches("\"[0-9]{1,5}x[0-9]{1,5}\"")){toast("作品のプレビューが表示されてから開始してください");return;}
                String[] wh=size.replace("\"","").split("x");
                int[] fit=enc.fit(Integer.parseInt(wh[0]),Integer.parseInt(wh[1]));
                int w=sr?enc.longEdge():fit[0],h=sr?enc.edge:fit[1];
                Trace.begin((multi?"切替配信 STUDIO ":"STUDIO ")+edition.version+"  "+(choice[0]!=null?"Wi-Fi テスト":offline?"リハーサル・外部送信なし":"配信"));
                try{
                    Publisher.Endpoint ep=offline || obs?null:new StreamVault(this).use("","");
                    Commentary mix=new Commentary(mic.isChecked());
                    mix.music=100;
                    Trace.note((multi?"出力固定 ":"作品のみ ")+enc.details(w,h,enc.fps)+"  作品音="+audio.isChecked()+" マイク="+mix.mic.wanted()+" タイマー分="+minutes);
                    job=new Broadcast(this,multi?Broadcast.SWITCH:Broadcast.STUDIO,w,h,getResources().getDisplayMetrics().densityDpi,null,null,audio.isChecked(),ep,mix,enc,w,h,sr,false,!offline && obs);
                    if(offline)job.lan=choice[0];qrShown=false;
                    job.desk=new SwitchDesk(job,minutes);job.desk.melody=music.isChecked();
                    if(!multi){
                        feed=new StudioFeed(web,w,h,enc.fps,job.program,offline && job.lan==null,cache);
                        job.desk.select(SourceSwitch.STUDIO,feed);
                    }
                    if(avatar!=null)avatar.bind(job);
                    panel.bind(job);
                    if(!offline && prefs.getBoolean("adapt",true) && enc.kbps>48){job.capKey=cap;job.show.net.uplink.enabled=true;}
                    Broadcast.active=job;until=0;go.setText("■ 停止");micControl.update(settings,job);
                    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    try{startForegroundService(new Intent(this,SwitchService.class));}
                    catch(RuntimeException e){job.finish("配信サービスを起動できませんでした");}
                    refresh.run();
                }catch(IOException e){toast("配信設定で配信先を保存し直してください");}
            };
            if(multi)launch.onReceiveValue(vertical.isChecked()?"\"9x16\"":"\"16x9\"");
            else web.evaluateJavascript("window.vcSize && vcSize()",launch);
        };
        boolean linked=obs && ShowroomPortal.enabled(this);
        AlertDialog prompt=new AlertDialog.Builder(this).setTitle(multi?"切替配信":"今だけ配信").setView(scroll)
            .setPositiveButton(linked?"公式画面へ":"配信開始",(d,which)->{
                if(linked)portal.open(()->action.onClick(d,which));else action.onClick(d,which);
            })
            .setNeutralButton("リハーサル",action).setNegativeButton("戻る",null).show();
        test.setOnClickListener(v->{
            if(enc.kbps>8000){toast("Wi-Fi テストは映像 8000 kbps 以下でお試しください");return;}
            LanUi.choose(this,s->{
                if(!prompt.isShowing())return;
                prompt.dismiss();choice[0]=s;action.onClick(prompt,DialogInterface.BUTTON_NEUTRAL);
            });
        });
    }
    public void onRequestPermissionsResult(int code,String[] permissions,int[] result){
        super.onRequestPermissionsResult(code,permissions,result);
        if(code==191){if(result.length==0 || result[0]!=PackageManager.PERMISSION_GRANTED)toast("解説マイクをオンにするにはマイク権限が必要です");return;}
        if(code==MicControl.REQUEST){micControl.result(job,result);return;}
        if(code==94 && !isFinishing()){dialog();return;}
        if(code==95 && panel!=null){
            if(result.length>0 && result[0]==PackageManager.PERMISSION_GRANTED)panel.ask();
            else toast("音声の許可がないため待機を続けます。再生音なしでも画面共有できます。");
        }
        if(code==91)toast("もう一度「"+action()+"」でマイク設定を確認してください");
    }
    void detach(){
        if(feed!=null){Trace.note("STUDIO "+feed.summary());feed.close();feed=null;if(!rendererGone)web.evaluateJavascript("window.vcStop && vcStop()",null);}
    }
    private void stopNow(){if(job!=null && !job.done)job.stop();detach();}
    protected void onActivityResult(int code,int result,Intent data){super.onActivityResult(code,result,data);
        if(code==BgmSettings.PICK){
            if(bgmSettings==null)bgmSettings=new BgmSettings(this);
            bgmSettings.result(this,result,data);return;
        }
        if(code==AvatarPanel.PICK && avatar!=null){avatar.result(result,data);return;}if(panel==null || !panel.result(code,result,data))files.result(code,result,data);}
    protected void onResume(){super.onResume();visible=true;if(avatar!=null)avatar.pads();micControl.resume(job);comments.bind(job);if(!rendererGone)web.onResume();if(panel!=null)panel.resume();}
    protected void onPause(){micControl.pause();visible=false;super.onPause();}
    protected void onStop(){
        micControl.stop();
        // The system document picker covers this activity. The encoder stays with the service.
        if(multi || choosing())panel.stop();else stopNow();
        if(!rendererGone)web.onPause();super.onStop();
    }
    public void onBackPressed(){
        if(panel!=null && panel.previewBack())return;
        if(job!=null){
            if(multi || job.desk!=null)new AlertDialog.Builder(this).setTitle("配信を終了しますか？").setNegativeButton("続ける",null)
                .setPositiveButton("配信停止",(d,i)->stopNow()).show();
            else stopNow();return;
        }
        new AlertDialog.Builder(this).setTitle("編集を終了しますか？").setMessage("必要な変更はメニューからZIPに保存しておいてください。")
            .setNegativeButton("編集に戻る",null).setPositiveButton("終了",(d,i)->finish()).show();
    }
    protected void onDestroy(){
        if(mixer!=null)mixer.close();
        if(avatar!=null)avatar.destroy();
        if(panel!=null)panel.destroy();
        if(hubs!=null){hubs.close();if(!rendererGone)web.removeJavascriptInterface("StudioHubs");}
        if(portal!=null)portal.destroy();
        if((multi || choosing()) && !isFinishing() && job!=null && !job.done){
            if(panel!=null)panel.bind(null);
            detach();
        }else stopNow();
        ui.removeCallbacksAndMessages(null);files.close();cache.close();
        if(web.getParent()!=null){
            ((ViewGroup)web.getParent()).removeView(web);
            if(!rendererGone)web.removeJavascriptInterface("StudioHost");web.destroy();
        }
        super.onDestroy();
    }
}
