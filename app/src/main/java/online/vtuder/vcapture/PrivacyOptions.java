package online.vtuder.vcapture;

import android.app.*;
import android.content.*;
import android.widget.*;
import android.os.SystemClock;

final class PrivacyOptions {
    static SharedPreferences prefs(Context c){return c.getSharedPreferences("screen-sharing",0);}
    static ScreenPause create(Context c){
        SharedPreferences p=prefs(c);
        return new ScreenPause(p.getBoolean("fun",true),p.getInt("mask",0),p.getBoolean("arrival",false),p.getBoolean("panel",false));
    }
    static void signal(boolean shade){
        Broadcast job=Broadcast.active;
        if(job==null || job.done || job.show.stopped)return;
        ScreenPause g=job.tools.sharing;
        if(g!=null)g.detect(shade);
    }
    private static boolean ready(boolean arrival,boolean panel){
        return (!arrival || ArrivalWatch.current!=null) && (!panel || PanelWatch.current!=null);
    }
    private static CheckBox option(Activity a,LinearLayout body,SharedPreferences p,boolean shade){
        String key=shade?"panel":"arrival";
        CheckBox box=new CheckBox(a);
        box.setText(shade?"通知パネルの操作を検知して隠す":"通知が届いたら隠す");
        box.setChecked(p.getBoolean(key,false));body.addView(box);
        Button access=new Button(a);access.setText(shade?"ユーザー補助の設定":"通知へのアクセス設定");
        access.setOnClickListener(v->new AlertDialog.Builder(a).setTitle(access.getText())
            .setMessage((shade?"「V Capture 通知パネルの検知」を有効にすると、システム画面の変化やスクロールのイベントを受け取ります。画面の内容は取得せず、操作の代行もしません。":"「V Capture 通知到着の検知」を許可すると、Android から通知の内容を含む情報が渡されます。自分の通知かどうかだけを判定し、送信者や本文を読み取りません。")+
                " 自動遮蔽をオンにした画面共有中だけ使います。検知した情報の保存・外部送信はありません。権限はオフにした後も端末設定で解除するまで残ります。")
            .setNegativeButton("キャンセル",null).setPositiveButton("同意して設定へ",(d,i)->{
                try{a.startActivity(new Intent(shade?android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS:android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));}
                catch(Exception e){Toast.makeText(a,"端末の設定から開いてください",Toast.LENGTH_LONG).show();}
            }).show());body.addView(access);return box;
    }
    static void panel(Activity a){
        SharedPreferences p=prefs(a);
        LinearLayout body=new LinearLayout(a);body.setOrientation(LinearLayout.VERTICAL);
        int pad=(int)(18*a.getResources().getDisplayMetrics().density);
        body.setPadding(pad,pad/2,pad,pad);
        TextView intro=new TextView(a);
        intro.setText("「アプリ1つ」を選ぶと他のアプリやシステム通知を共有しません。画面全体の共有では、通知欄を引き下げる前に必ず映像を隠してください。");
        body.addView(intro);
        CheckBox arrival=option(a,body,p,false),panel=option(a,body,p,true);
        TextView hints=new TextView(a);hints.setText("自動遮蔽は映像と端末音を約0.75秒遅らせ、検知時に破棄します。高画質設定では解像感が落ちる場合があります。手動で再開するまで隠します。解説マイクは継続します。通知の更新や他のシステム表示でも隠れます。機種によっては通知欄の検知が遅れたり、反応しないことがあります。事前にテストしてください。");body.addView(hints);
        CheckBox quiet=new CheckBox(a);quiet.setText("通知のポップアップを抑える");
        quiet.setChecked(p.getBoolean("quiet",false));body.addView(quiet);
        TextView info=new TextView(a);
        info.setText("画面共有中だけ端末のサイレント モードを使用します。着信・通知音にも影響します。アラームや例外通知が出る場合があります。通知本文は読みません。");body.addView(info);
        Button access=new Button(a);access.setText("サイレント モードのアクセス設定");
        access.setOnClickListener(v->QuietMode.settings(a));body.addView(access);
        TextView mask=new TextView(a);mask.setText("通知バナー対策（共有映像の上部を常に黒くします）");body.addView(mask);
        Spinner crop=new Spinner(a);
        crop.setAdapter(new ArrayAdapter<String>(a,android.R.layout.simple_spinner_dropdown_item,new String[]{"オフ","上部 25% を隠す","上部 40% を隠す"}));
        crop.setSelection(p.getInt("mask",0)==40?2:p.getInt("mask",0)==25?1:0);body.addView(crop);
        CheckBox fun=new CheckBox(a);fun.setText("「映像を隠す」で冗談の文面を出す");fun.setChecked(p.getBoolean("fun",true));body.addView(fun);
        TextView sample=new TextView(a);sample.setTextColor(0xff89e8d2);
        sample.setText(fun.isChecked()?ScreenPause.FUN:ScreenPause.SHORT);body.addView(sample);
        fun.setOnCheckedChangeListener((v,on)->sample.setText(on?ScreenPause.FUN:ScreenPause.SHORT));
        ScrollView view=new ScrollView(a);view.addView(body);
        AlertDialog d=new AlertDialog.Builder(a).setTitle("Android 画面共有・通知対策").setView(view)
            .setNegativeButton("キャンセル",null).setPositiveButton("次の共有から適用",null).show();
        d.getButton(-1).setOnClickListener(v->{
            if(!ready(arrival.isChecked(),panel.isChecked())){
                Toast.makeText(a,"チェックした検知機能のアクセスを許可してから保存してください",Toast.LENGTH_LONG).show();return;
            }
            if(quiet.isChecked() && !QuietMode.allowed(a)){
                Toast.makeText(a,"アクセス設定で V Capture Live を許可してください",Toast.LENGTH_LONG).show();return;
            }
            int n=crop.getSelectedItemPosition();
            p.edit().putBoolean("arrival",arrival.isChecked()).putBoolean("panel",panel.isChecked()).putBoolean("quiet",quiet.isChecked()).putBoolean("fun",fun.isChecked()).putInt("mask",n==2?40:n==1?25:0).apply();
            d.dismiss();
        });
    }
    static String summary(Context c){
        SharedPreferences settings=prefs(c);
        int mask=settings.getInt("mask",0);
        return "通知対策　"+(settings.getBoolean("arrival",false)?"到着 ON・":"")+(settings.getBoolean("panel",false)?"パネル ON・":"")+(settings.getBoolean("quiet",false)?"抑制 ON":"抑制 OFF")+(mask==0?"":"・上部 "+mask+"%")+"　›";
    }
    static boolean start(Broadcast b,Runnable onFailure){
        ScreenPause guard=create(b.app);
        if(!ready(guard.arrival,guard.panel) || !QuietMode.begin(b.app))return false;
        guard.checking=prefs(b.app).getBoolean("quiet",false);
        b.tools.sharing=guard;
        if(guard.checking)b.main.postDelayed(new Runnable(){
            public void run(){
                if(b.done || b.show.stopped || b.tools.sharing!=guard)return;
                if(!QuietMode.effective(b.app)){
                    guard.hide();onFailure.run();return;
                }
                guard.checking=false;
                b.main.postDelayed(this,1200);
            }
        },1500);
        return true;
    }
    static void end(Broadcast b){
        if(b==null || b.tools.sharing==null)return;
        b.tools.sharing.hide();b.tools.sharing=null;
        if(Broadcast.active==null || Broadcast.active==b)QuietMode.clear(b.app);
    }
    static void command(Broadcast b,boolean resume){
        if(b==null || b.done || b.show.stopped)return;
        ScreenPause guard=b.tools.sharing;
        if(guard==null || guard.checking)return;
        if(resume && !ready(guard.arrival,guard.panel)){
            guard.hide();Toast.makeText(b.app,"検知サービスが停止中です。アクセス設定を確認してください",Toast.LENGTH_LONG).show();return;
        }
        if(!resume)guard.hide();
        else{
            int version=guard.request(SystemClock.elapsedRealtime());
            if(version<0)return;
            b.main.postDelayed(()->{
                if(b.done || b.show.stopped || b.tools.sharing!=guard)return;
                if(!ready(guard.arrival,guard.panel) || b.app.getSystemService(KeyguardManager.class).isKeyguardLocked())guard.hide();
                else guard.finish(version,SystemClock.elapsedRealtime());
                if(b.mode==Broadcast.SCREEN)ProjectionService.update(b);
            },5000);
        }
        if(b.mode==Broadcast.SCREEN)ProjectionService.update(b);
    }
}
