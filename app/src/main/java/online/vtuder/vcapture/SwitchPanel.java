package online.vtuder.vcapture;

import android.Manifest;
import android.hardware.usb.*;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import java.util.ArrayList;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.*;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.WebView;
import android.widget.*;
import static online.vtuder.vcapture.SourceSwitch.*;

final class SwitchPanel {
    private static final int FILE_RESULT=212,SCREEN_RESULT=213;
    private final StudioActivity host;
    private final WebView web;
    private final TextView status;
    private final LinearLayout bar,preview;
    private final Button change,library;
    private final GameRoom games;
    private final boolean multi;
    private boolean waiting,editing;
    private int generation;
    private final Button[] keys=new Button[8];
    private MirrorDialog pairing;
    private final TextureView monitor;
    private final CastPreview castView;
    private Surface surface;
    private Broadcast job,request;
    private boolean audio;
    private Intent consent;
    private Uri recent;
    SwitchPanel(StudioActivity activity,WebView browser,LinearLayout page,boolean full){
        multi=full;
        host=activity;web=browser;games=new GameRoom(host,this);
        bar=new LinearLayout(host);page.addView(bar,-1,dp(44));
        button(HOLD,"待機",this::hold);
        button(VIDEO,"動画",this::choose);
        button(SCREEN,"画面共有",this::screen);
        button(IPHONE,"iPhone",()->phone(IPHONE));
        button(ANDROID,"Android\n受信",()->phone(ANDROID));
        keys[ANDROID].setSingleLine(false);keys[ANDROID].setMaxLines(2);keys[ANDROID].setIncludeFontPadding(false);
        button(USB,"USB",this::usb);
        button(GAME,"ゲーム",this::game);
        if(!multi)keys[GAME].setVisibility(View.GONE);
        button(STUDIO,"STUDIO",this::studio);
        if(!multi){keys[ANDROID].setVisibility(View.GONE);keys[USB].setVisibility(View.GONE);keys[IPHONE].setVisibility(View.GONE);keys[VIDEO].setVisibility(View.GONE);keys[SCREEN].setVisibility(View.GONE);}
        preview=new LinearLayout(host);preview.setGravity(Gravity.CENTER_VERTICAL);
        if(host.avatar!=null){
            host.avatar.pad=new AvatarPad(host.avatar,page);
            page=host.avatar.pad.content;
        }
        page.addView(preview,-1,dp(62));
        monitor=new TextureView(host);
        castView=new CastPreview(host,monitor,true,this::resizeMonitor);
        preview.addView(castView,dp(102),dp(58));
        monitor.setSurfaceTextureListener(new TextureView.SurfaceTextureListener(){
            public void onSurfaceTextureAvailable(SurfaceTexture t,int w,int h){
                surface=new Surface(t);if(job!=null)job.preview=surface;
            }
            public boolean onSurfaceTextureDestroyed(SurfaceTexture t){
                if(job!=null && job.preview==surface)job.preview=null;
                if(surface!=null)surface.release();surface=null;return true;
            }
            public void onSurfaceTextureSizeChanged(SurfaceTexture t,int w,int h){}
            public void onSurfaceTextureUpdated(SurfaceTexture t){}
        });
        status=new TextView(host);status.setPadding(dp(9),0,dp(6),0);status.setTextSize(12);status.setTextColor(0xffe3e8ec);
        status.setGravity(Gravity.CENTER_VERTICAL);preview.addView(status,new LinearLayout.LayoutParams(0,-1,1));
        status.setOnClickListener(v->{if(job!=null)options();});
        library=new Button(host);library.setText("ゲーム管理");library.setTextSize(13);
        library.setMinWidth(0);library.setPadding(0,0,0,0);library.setTextColor(0xff88f0cd);
        library.setBackgroundColor(0xff26423f);library.setOnClickListener(v->games.list());
        preview.addView(library,dp(90),dp(44));
        change=new Button(host);change.setText("作品変更");change.setTextSize(13);
        change.setMinWidth(0);change.setPadding(0,0,0,0);change.setTextColor(0xff88f0cd);
        change.setBackgroundColor(0xff26423f);change.setOnClickListener(v->changeProject());
        PressHelp.bind(host,library,"ゲーム管理");
        PressHelp.bind(host,change,"作品変更");
        status.setOnLongClickListener(v->PressHelp.show(host,v,job==null?"配信準備":"待機設定"));
        preview.addView(change,dp(78),dp(44));
        bind(null);
    }
    private int dp(int n){return (int)(n*host.getResources().getDisplayMetrics().density+.5f);}
    private void button(int kind,String label,Runnable callback){
        Button key=new Button(host);keys[kind]=key;key.setPadding(0,0,0,0);key.setMinWidth(0);key.setMinimumWidth(0);key.setAllCaps(false);key.setSingleLine();key.setAutoSizeTextTypeUniformWithConfiguration(9,13,1,android.util.TypedValue.COMPLEX_UNIT_SP);key.setText(label);
        key.setOnClickListener(v->{if(job!=null && !job.done && !job.show.stopped)callback.run();});
        PressHelp.bind(host,key,"切替"+label.replace("\n",""));
        bar.addView(key,new LinearLayout.LayoutParams(0,-1,1));
    }
    private void stopPairing(){
        if(pairing!=null){pairing.cancel();pairing=null;}
    }
    boolean previewBack(){return castView.back();}
    private void resizeMonitor(int mode){
        boolean big=mode!=CastPreview.SMALL,controls=mode!=CastPreview.FULL;
        host.showControls(controls);
        bar.setVisibility(controls && job!=null?View.VISIBLE:View.GONE);
        if(!host.rendererGone)web.setVisibility(big?View.GONE:View.VISIBLE);
        status.setVisibility(big?View.GONE:View.VISIBLE);
        change.setVisibility(!big && job!=null?View.VISIBLE:View.GONE);
        preview.setLayoutParams(big?new LinearLayout.LayoutParams(-1,0,1):new LinearLayout.LayoutParams(-1,dp(62)));
        castView.setLayoutParams(new LinearLayout.LayoutParams(big?-1:dp(102),big?-1:dp(58)));
    }
    void bind(Broadcast next){
        castView.select(null);
        stopPairing();
        if(job!=null){
            job.preview=null;
            if(!host.rendererGone)web.evaluateJavascript("window.vcDismissProject && vcDismissProject()",null);
        }
        generation++;waiting=false;editing=false;
        games.bind(next);
        library.setVisibility(multi && next==null?View.VISIBLE:View.GONE);
        job=next;request=null;consent=null;
        change.setVisibility(next==null?View.GONE:View.VISIBLE);
        preview.setVisibility(next==null && !multi?View.GONE:View.VISIBLE);
        bar.setVisibility(next==null?View.GONE:View.VISIBLE);
        castView.setVisibility(next==null?View.GONE:View.VISIBLE);
        if(next==null){
            status.setText("切替配信は「配信者準備中」から始まります。\n長押しで説明（配信中のマイクは消音・解放）");
        }else{job.preview=surface;update();}
    }
    void update(){
        if(job==null)return;
        games.update();
        if(pairing!=null && !pairing.update())pairing=null;
        SwitchDesk desk=job.desk;
        int kind=desk.route.live();
        Pick<Object> now=desk.route.current();
        castView.select(!job.show.stopped && (kind==ANDROID || kind==IPHONE) && now.kind==kind && desk.route.active(now)?now:null);
        if(desk.route.current().kind!=STUDIO && host.feed!=null)host.detach();
        for(int i=0;i<keys.length;i++){
            keys[i].setBackgroundColor(i==kind?0xff7beace:0xff262b36);
            keys[i].setTextColor(i==kind?0xff101216:0xffffffff);
            keys[i].setEnabled(job.live && !job.show.stopped && !waiting && !games.occupied() && !host.choosing());
        }
        change.setEnabled(job.live && !job.show.stopped && !waiting && !games.occupied() && !host.choosing() && !host.rendererGone);
        keys[STUDIO].setText(editing || (!multi && kind==HOLD)?"作品を映す":"STUDIO");
        if(editing && kind==HOLD){
            status.setText(waiting?"準備中に切替中…":StandbyCard.LABELS[desk.card]+(job.mix.mic.sending()?" ・ マイク入":"")+"\n確認後「作品を映す」");
            return;
        }
        Object selected=desk.route.current().input;
        String sound=selected instanceof MirrorSession?((MirrorSession)selected).audio.status(System.nanoTime()):"";
        castView.sound(sound);
        String bottom=kind==HOLD?StandbyCard.LABELS[desk.card]+(desk.melody?"　♫ ON":"　♫ OFF"):
            (kind==IPHONE || kind==ANDROID)?sound+" ・ 再タップで調整":kind==SCREEN?(job.tools.sharing!=null && job.tools.sharing.hidden()?job.tools.sharing.status():"再タップで映像を隠す"):kind==VIDEO?"繰り返し再生 ・ 動画で変更":"作品プレビューのみ";
        if(kind==GAME)bottom="ゲーム画面のみ";
        else if(kind==USB)bottom="「待機」でUSBを切断";
        else if(desk.route.current().kind==USB)bottom="USB接続を許可してください";
        status.setText(desk.status()+"\n"+bottom);
    }
    private void select(int kind,Object value){
        boolean screen=job.desk.route.current().kind==SCREEN;
        job.desk.select(kind,value);
        host.detach();
        if(kind!=HOLD){
            if(editing && !host.rendererGone)web.evaluateJavascript("window.vcDismissProject && vcDismissProject()",null);
            editing=false;
        }
        if(screen)SwitchService.release(job,null);
        if(kind==STUDIO)host.feed=(StudioFeed)value;
        update();
    }
    void showGame(GameFeed next){select(GAME,next);}
    void hideGame(){select(HOLD,null);}
    private void game(){
        if(!multi || job==null || games.occupied())return;
        prepareProject(()->{editing=false;update();games.list();},()->{editing=false;});
    }
    void destroy(){games.destroy();}
    private void changeProject(){
        if(job==null || !job.live || job.done || waiting || host.choosing() || host.rendererGone)return;
        prepareProject(()->web.evaluateJavascript("window.vcChooseProject && vcChooseProject()",ok->{
            if(!"true".equals(ok))host.toast("確認画面を閉じて再度お試しください。メニュー → 読込からも開けます");
        }),()->{});
    }
    void prepareProject(Runnable open,Runnable cancel){
        if(job==null || job.done || waiting || host.rendererGone){cancel.run();return;}
        Broadcast current=job;
        int token=++generation;
        waiting=true;editing=true;
        current.desk.card=0;
        select(HOLD,null);
        SourceSwitch.Pick<Object> pick=current.desk.route.current();
        final long end=SystemClock.elapsedRealtime()+5000;
        Handler handler=new Handler(Looper.getMainLooper());
        Runnable poll=new Runnable(){
            public void run(){
                if(token!=generation){cancel.run();return;}
                if(job!=current || current.done || current.show.stopped || !host.foreground() ||
                        current.desk.route.current()!=pick || SystemClock.elapsedRealtime()>end){
                    waiting=false;cancel.run();update();
                    if(job==current && !current.done && host.foreground())host.toast("準備中の映像を確認できません。もう一度お試しください");
                    return;
                }
                if(!current.desk.holding(pick)){handler.postDelayed(this,40);return;}
                waiting=false;update();open.run();
            }
        };
        poll.run();
    }
    private void hold(){
        if(job.desk.route.current().kind==HOLD){options();return;}
        select(HOLD,null);
    }
    private void options(){
        SwitchDesk d=job.desk;
        LinearLayout body=new LinearLayout(host);body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(22),dp(6),dp(22),dp(10));
        RadioGroup choices=new RadioGroup(host);body.addView(choices);
        for(int i=0;i<StandbyCard.LABELS.length;i++){
            RadioButton r=new RadioButton(host);r.setText(StandbyCard.LABELS[i]);r.setId(i+1);
            choices.addView(r);if(d.card==i)r.setChecked(true);
        }
        CheckBox music=new CheckBox(host);music.setText("待機メロディを流す");music.setChecked(d.melody);body.addView(music);
        TextView tip=new TextView(host);tip.setText("解説マイクは上のマイクボタンで切り替えます。待機中もオンのままなら声が届きます。");body.addView(tip);
        Button effector=new Button(host);effector.setAllCaps(false);effector.setText("エフェクター（USB楽器・マイク）　›");body.addView(effector);
        effector.setOnClickListener(v->new FxDialog(host));
        ScrollView sc=new ScrollView(host);sc.addView(body);
        new AlertDialog.Builder(host).setTitle("待機画面の設定").setView(sc).setNegativeButton("戻る",null)
            .setPositiveButton("反映",(dlg,i)->{d.card=choices.getCheckedRadioButtonId()-1;d.melody=music.isChecked();}).show();
    }
    private void choose(){
        if(recent==null){pick();return;}
        new AlertDialog.Builder(host).setTitle("動画に切り替え").setItems(new String[]{"別の動画を選択","前回の動画を最初から再生"},
            (dlg,n)->{if(job==null)return;if(n==0)pick();else select(VIDEO,recent);}).setNegativeButton("戻る",null).show();
    }
    private void pick(){
        select(HOLD,null);request=job;
        try{host.startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("video/*"),FILE_RESULT);}
        catch(Exception e){request=null;host.toast("動画選択を開けませんでした");}
    }
    private void studio(){
        castView.back();
        if(host.rendererGone){host.toast("配信終了後に編集画面を開き直してください");return;}
        if(job.desk.route.current().kind==STUDIO)return;
        if(job.desk.route.current().kind==SCREEN)select(HOLD,null);
        Broadcast current=job;
        SourceSwitch.Pick<Object> before=job.desk.route.current();
        web.evaluateJavascript("window.vcProjectReady && vcProjectReady()",size->{
            if(job!=current || job.done || job.show.stopped || waiting || host.choosing() || job.desk.route.current()!=before || !host.foreground())return;
            if("\"busy\"".equals(size)){host.toast("作品の読込と確認を終えてから「作品を映す」を押してください");return;}
            if(size==null || !size.matches("\"[0-9]{1,5}x[0-9]{1,5}\"")){host.toast("作品を開いてから選択してください");return;}
            if(editing){
                new AlertDialog.Builder(host).setTitle("この作品を配信に映しますか？")
                    .setMessage("プレビューの映像"+(current.program?"と作品音":"")+"に切り替えます。")
                    .setNegativeButton("準備を続ける",null)
                    .setPositiveButton("作品を映す",(d,i)->{
                        if(job==current && !current.done && !current.show.stopped && host.foreground() && !waiting &&
                            !host.choosing() && current.desk.route.current()==before)publishStudio();
                    }).show();
            }else publishStudio();
        });
    }
    private void publishStudio(){
            select(STUDIO,new StudioFeed(web,job.width,job.height,job.encoding.fps,job.program,job.rehearsal && job.lan==null,host.cache));
    }
    private void phoneSound(MirrorSession m){
        MirrorPcm audio=m.audio;
        LinearLayout box=new LinearLayout(host);box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(22),dp(8),dp(22),dp(12));
        CheckBox send=new CheckBox(host);send.setText(m.platform()+" の音声を配信する");
        send.setChecked(audio.enabled());box.addView(send);
        TextView label=new TextView(host);box.addView(label);
        SeekBar level=new SeekBar(host);level.setMax(100);level.setProgress(audio.level());
        box.addView(level,-1,dp(52));
        TextView note=new TextView(host);note.setText("変更はすぐ反映されます。解説マイクの設定は変わりません。「待機」でミラーリングを終了します。");
        box.addView(note);
        Runnable sync=()->{
            label.setText("配信音量　"+audio.level()+"%");
            level.setEnabled(audio.enabled());
        };
        sync.run();
        send.setOnCheckedChangeListener((v,on)->{audio.enable(on);sync.run();});
        level.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            public void onProgressChanged(SeekBar b,int value,boolean user){if(user){audio.level(value);sync.run();}}
            public void onStartTrackingTouch(SeekBar b){}
            public void onStopTrackingTouch(SeekBar b){}
        });
        ScrollView sc=new ScrollView(host);sc.addView(box);
        new AlertDialog.Builder(host).setTitle(m.platform()+" の音声").setView(sc).setPositiveButton("閉じる",null).show();
    }
    private void phone(int kind){
        Pick<Object> pick=job.desk.route.current();
        if(pick.kind==kind){
            if(job.desk.route.active(pick))phoneSound((MirrorSession)pick.input);
            return;
        }
        // Stop Android projection before a pairing code could be displayed.
        if(job.desk.route.current().kind==SCREEN)select(HOLD,null);
        boolean portrait=job.height>job.width;
        MirrorSession m=new MirrorSession(portrait?720:1280,portrait?1280:720,kind==ANDROID);
        select(kind,m);
        pairing=new MirrorDialog(host,job,m);
    }
    private void usb(){
        Broadcast current=job;
        if(current==null || !current.live || current.done || !host.foreground())return;
        if(current.desk.route.current().kind==USB){
            host.toast("「待機」でUSBを切断してから再選択できます");return;
        }
        // Never project the device list or permission prompt to a shared screen.
        if(current.desk.route.current().kind==SCREEN)select(HOLD,null);
        ArrayList<UsbDevice> devices=new ArrayList<>();
        ArrayList<AudioDeviceInfo> sounds=new ArrayList<>();
        try{
            for(UsbDevice d:host.getSystemService(UsbManager.class).getDeviceList().values()){
                for(int i=0;i<d.getInterfaceCount();i++)if(d.getInterface(i).getInterfaceClass()==UsbConstants.USB_CLASS_VIDEO){
                    devices.add(d);break;
                }
            }
            for(AudioDeviceInfo a:host.getSystemService(AudioManager.class).getDevices(AudioManager.GET_DEVICES_INPUTS)){
                int type=a.getType();
                if(type==AudioDeviceInfo.TYPE_USB_DEVICE || type==AudioDeviceInfo.TYPE_USB_HEADSET ||
                   type==AudioDeviceInfo.TYPE_USB_ACCESSORY)sounds.add(a);
            }
        }catch(RuntimeException e){host.toast("USB機器を確認できません。接続し直してください");return;}
        if(devices.isEmpty()){
            Trace.note("切替 USB ・ UVC機器なし");
            new AlertDialog.Builder(host).setTitle("USB映像が見つかりません")
                .setMessage("UVC対応キャプチャーボードを接続してください。給電とOTG対応ケーブルも確認してください。")
                .setNegativeButton("閉じる",null).setPositiveButton("再検出",(d,i)->{if(job==current)usb();}).show();
            return;
        }
        Pick<Object> original=current.desk.route.current();
        LinearLayout body=new LinearLayout(host);body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(20),dp(12),dp(20),dp(8));
        TextView image=new TextView(host);image.setText("映像入力");body.addView(image);
        ArrayList<String> labels=new ArrayList<>();
        for(UsbDevice d:devices)labels.add((d.getProductName()==null?"UVC":d.getProductName())+"  #"+d.getDeviceId());
        Spinner camera=choices(body,labels);
        TextView sound=new TextView(host);sound.setText(sounds.isEmpty()?"USB音声入力は見つかりませんでした":"音声入力");body.addView(sound);
        ArrayList<String> names=new ArrayList<>();names.add("映像のみ（USB音声なし）");
        for(AudioDeviceInfo a:sounds)names.add("USB音声　"+a.getProductName()+"  #"+a.getId());
        Spinner mic=choices(body,names);mic.setEnabled(!sounds.isEmpty());
        TextView detail=new TextView(host);
        detail.setText("接続中は待機画面を流します。映像が届くと自動で配信に映ります。抜線時は待機に戻ります。\n\n解説マイクは別設定です。端末によってはUSB音声と同時に使えません。");
        body.addView(detail);
        ScrollView scroll=new ScrollView(host);scroll.addView(body);
        new AlertDialog.Builder(host).setTitle("USB入力に切り替え").setView(scroll)
            .setNegativeButton("戻る",null).setPositiveButton("接続して映す",(dialog,i)->{
                if(!validUsb(current,original))return;
                int pos=mic.getSelectedItemPosition();
                AudioDeviceInfo chosen=pos>0?sounds.get(pos-1):null;
                UsbDevice video=devices.get(Math.max(0,camera.getSelectedItemPosition()));
                select(HOLD,null);
                Pick<Object> before=current.desk.route.current();
                try{
                    UsbGrant.request(host,chosen!=null,()->{
                        if(!validUsb(current,before))return;
                        if(host.checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED){
                            host.toast("USB映像にはカメラ権限が必要です。待機を続けます");return;
                        }
                        if(chosen!=null && host.checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
                            host.toast("音声の許可がありません。「映像のみ」で接続できます");return;
                        }
                        select(USB,new UsbFeed(video,chosen));
                    });
                }catch(RuntimeException e){host.toast("入力の許可を確認できません。もう一度お試しください");}
            }).show();
    }
    private boolean validUsb(Broadcast b,Pick<Object> before){
        return job==b && !b.done && b.live && !b.show.stopped && !waiting && !host.isFinishing() &&
            !host.isDestroyed() && !host.choosing() && b.desk.route.current()==before;
    }
    private Spinner choices(LinearLayout body,ArrayList<String> labels){
        Spinner spinner=new Spinner(host);
        ArrayAdapter<String> adapter=new ArrayAdapter<>(host,android.R.layout.simple_spinner_item,labels);
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        spinner.setAdapter(adapter);body.addView(spinner,-1,dp(48));return spinner;
    }
    private void screen(){
        if(job.desk.route.current().kind==SCREEN){
            ScreenPause p=job.tools.sharing;if(p==null || p.checking)return;
            boolean resume=p.hidden() && !p.resuming();
            new AlertDialog.Builder(host).setTitle(p.status()).setMessage("解説マイクは別操作です。「待機」で画面共有を終了します。")
                .setPositiveButton(p.action(),(d,i)->{if(job!=null && job.tools.sharing==p)PrivacyOptions.command(job,resume);})
                .setNegativeButton("戻る",null).show();return;
        }
        CheckBox sound=new CheckBox(host);sound.setText("他のアプリの再生音も配信する");
        LinearLayout controls=new LinearLayout(host);controls.setOrientation(LinearLayout.VERTICAL);
        controls.addView(sound);
        Button privacy=new Button(host);privacy.setText("通知対策の設定　›");privacy.setOnClickListener(v->PrivacyOptions.panel(host));PressHelp.bind(host,privacy,"通知対策の設定　›");controls.addView(privacy);
        new AlertDialog.Builder(host).setTitle("スマホの画面を共有")
            .setMessage("許可の確認中は待機画面になります。通知を映さないため「アプリ1つ」を推奨。画面全体では通知欄を開く前に画面共有ボタンかリモコンから映像を隠してください。端末ロックなどで共有が終了すると待機に戻ります。オンのマイクは待機中も声を送ります。")
            .setView(controls).setNegativeButton("戻る",null).setPositiveButton("共有を選択",(dialog,n)->{
                if(job==null || job.done)return;
                select(HOLD,null);request=job;audio=sound.isChecked();
                if(audio && host.checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
                    host.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},95);
                }else ask();
            }).show();
    }
    void ask(){
        if(job==null || job!=request || job.done)return;
        try{host.startActivityForResult(host.getSystemService(MediaProjectionManager.class).createScreenCaptureIntent(),SCREEN_RESULT);}
        catch(RuntimeException e){request=null;host.toast("画面共有の許可を求められませんでした");}
    }
    boolean result(int code,int result,Intent data){
        if(code==GameRoom.PICK){games.picked(result,data);return true;}
        if(code!=SCREEN_RESULT && code!=FILE_RESULT)return false;
        if(job==null || job!=request || job.done)return true;
        if(result!=Activity.RESULT_OK || data==null){request=null;host.toast("待機画面を続けます");return true;}
        if(code==FILE_RESULT){
            request=null;Uri uri=data.getData();
            if(uri!=null && "content".equals(uri.getScheme())){recent=uri;select(VIDEO,uri);}
        }else{consent=data;if(host.foreground())resume();}
        return true;
    }
    @SuppressWarnings("deprecation")
    void resume(){
        games.resume();
        Intent data=consent;consent=null;
        if(data==null || job==null || job!=request || job.done)return;
        request=null;
        Point size=new Point();
        if(Build.VERSION.SDK_INT>=30){
            Rect r=host.getWindowManager().getMaximumWindowMetrics().getBounds();size.set(r.width(),r.height());
        }else host.getWindowManager().getDefaultDisplay().getRealSize(size);
        int[] fit=job.encoding.fit(size.x,size.y);
        SwitchService.project(job,data,fit[0],fit[1],audio);
    }
    void stop(){
        games.stop();
        stopPairing();
        if(job!=null && job.desk.route.current().kind==STUDIO)select(HOLD,null);
    }
    boolean allowsFiles(){
        if(job==null)return true;
        int kind=job.desk.route.current().kind;
        return kind==HOLD || kind==VIDEO;
    }
}
