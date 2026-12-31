package online.vtuder.vcapture;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Rect;
import android.media.projection.MediaProjectionManager;
import android.net.nsd.*;
import android.os.*;
import android.text.InputType;
import android.util.DisplayMetrics;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.net.*;
import java.security.cert.X509Certificate;
import javax.net.ssl.*;

/** Sends only to a single paired V Capture receiver on the local network. */
@SuppressWarnings("deprecation")
public final class CastSendActivity extends Activity {
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final java.util.Map<String,NsdServiceInfo> devices=new java.util.LinkedHashMap<>();
    private NsdManager nsd;
    private NsdManager.DiscoveryListener scan;
    private LinearLayout options,list;
    private TextView status;
    private CheckBox sound;
    private EditText address;
    private Spinner quality;
    private Button cancel,hide;
    private Broadcast job;
    private volatile SSLSocket pending;
    private volatile int attempt;
    private boolean busy,asked;
    private AlertDialog pairDialog;
    private int dp(int n){return Math.round(getResources().getDisplayMetrics().density*n);}
    private LinearLayout column(){
        LinearLayout body=new LinearLayout(this);body.setOrientation(LinearLayout.VERTICAL);return body;
    }
    private TextView text(LinearLayout parent,String value,int size,int color){
        TextView t=new TextView(this);t.setText(value);t.setTextSize(size);t.setTextColor(color);
        t.setPadding(0,dp(8),0,dp(8));parent.addView(t,-1,-2);return t;
    }
    private Button button(LinearLayout parent,String value,View.OnClickListener on){
        Button b=new Button(this);b.setText(value);b.setAllCaps(false);b.setBackgroundColor(0xff223447);
        b.setTextColor(0xff8eead6);b.setOnClickListener(on);
        if(parent==list)PressHelp.bind(this,b,"送信先");
        else if(value.equals("戻る"))PressHelp.bind(this,b,()->job!=null?"送信停止":busy?"接続を中止":"戻る");
        else PressHelp.bind(this,b,value);
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.topMargin=dp(6);parent.addView(b,p);return b;
    }
    protected void onCreate(Bundle saved){
        super.onCreate(saved);getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        nsd=getSystemService(NsdManager.class);
        ScrollView wrap=new ScrollView(this);wrap.setFitsSystemWindows(true);wrap.setBackgroundColor(0xff10151d);
        LinearLayout root=column();root.setPadding(dp(18),dp(16),dp(18),dp(40));wrap.addView(root);setContentView(wrap);
        text(root,"Android キャスト送信",21,0xffeff6ff);
        status=text(root,"",15,0xff8eead6);
        options=column();root.addView(options);
        text(options,"同じ Wi-Fi の受信端末で「Android 受信」または配信の「Android受信」を開いてください。受信した人は映像と音を配信できます。信頼できる相手にだけ送信してください。",14,0xffd2dcea);
        sound=new CheckBox(this);sound.setText("共有可能なアプリの再生音を送る");sound.setChecked(true);options.addView(sound);
        quality=new Spinner(this);
        quality.setAdapter(new ArrayAdapter<String>(this,android.R.layout.simple_spinner_dropdown_item,
            new String[]{"軽量　360p / 15 fps","標準　540p / 24 fps","高画質　720p / 30 fps"}));
        quality.setSelection(1);options.addView(quality,-1,dp(48));
        button(options,"通知対策の設定　›",v->PrivacyOptions.panel(this));
        text(options,"受信機を選ぶ",16,0xffeff6ff);list=column();options.addView(list);
        button(options,"もう一度探す",v->{stopScan();scan();});
        text(options,"見つからないときは受信側に表示されたアドレスを入力してください。",13,0xffd2dcea);
        address=new EditText(this);address.setHint("例　192.168.1.20:54321");address.setSingleLine(true);
        address.setSaveEnabled(false);address.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);
        options.addView(address);
        
        button(options,"アドレスで接続",v->{
            try{InetSocketAddress endpoint=CastNetwork.parse(address.getText().toString());int n=startAttempt();if(n>0)connect(n,endpoint);}
            catch(Exception e){status.setText("手入力は 192.168.1.20:54321 の形式です");}
        });
        button(options,"クイック設定に「V キャスト」を追加",v->CastTile.offer(this));
        hide=button(root,"映像を隠す",v->{
            if(job==null)return;
            ScreenPause p=job.tools.sharing;
            if(p!=null && !p.checking)PrivacyOptions.command(job,p.hidden() && !p.resuming());
        });
        hide.setVisibility(View.GONE);
        cancel=button(root,"戻る",v->{if(job!=null)job.stop();else if(busy)reset("接続を取り消しました");else finish();});
        Broadcast active=Broadcast.active;
        if(active!=null && active.castOut!=null){job=active;showJob();}
        else if(active!=null){Toast.makeText(this,"別の配信を終了してください",Toast.LENGTH_LONG).show();finish();}
    }
    private boolean valid(int n){return n==attempt && busy && !isFinishing() && !isDestroyed();}
    private void drawList(){
        list.removeAllViews();
        if(devices.isEmpty())text(list,"自動検出待ち…",14,0xffb6c2d2);
        for(NsdServiceInfo info:devices.values()){
            String name=CastName.valid(info.getServiceName());
            button(list,name==null?"V Capture":name,v->{
                int n=startAttempt();if(n<0)return;
                try{nsd.resolveService(info,new NsdManager.ResolveListener(){
                    public void onResolveFailed(NsdServiceInfo item,int error){fail(n,"アドレスを確認できません。手入力も使えます");}
                    public void onServiceResolved(NsdServiceInfo item){
                        ui.post(()->{
                            if(!valid(n))return;
                            if(item.getHost()==null || item.getPort()<1024 || item.getPort()>65535){fail(n,"受信側のアドレスを手入力してください");return;}
                            connect(n,new InetSocketAddress(item.getHost(),item.getPort()));
                        });
                    }
                });}catch(RuntimeException ex){fail(n,"もう一度接続してください");}
            });
        }
    }
    private void scan(){
        if(scan!=null || busy || job!=null || isFinishing())return;
        devices.clear();drawList();
        scan=new NsdManager.DiscoveryListener(){
            public void onDiscoveryStarted(String t){}
            public void onStartDiscoveryFailed(String t,int e){ui.post(()->{if(scan==this){scan=null;status.setText("自動検出できません。アドレスで接続してください");}});}
            public void onServiceFound(NsdServiceInfo i){ui.post(()->{if(scan==this && devices.size()<30){devices.put(i.getServiceName(),i);drawList();}});}
            public void onServiceLost(NsdServiceInfo i){ui.post(()->{if(scan==this){devices.remove(i.getServiceName());drawList();}});}
            public void onDiscoveryStopped(String t){}
            public void onStopDiscoveryFailed(String t,int e){}
        };
        try{nsd.discoverServices(CastNetwork.TYPE,NsdManager.PROTOCOL_DNS_SD,scan);}
        catch(RuntimeException err){scan=null;status.setText("アドレスを直接入力してください");}
    }
    private void stopScan(){
        if(scan!=null)try{nsd.stopServiceDiscovery(scan);}catch(RuntimeException ignored){}
        scan=null;
    }
    private int startAttempt(){
        if(job!=null || busy || Broadcast.active!=null)return -1;
        stopScan();int n=++attempt;busy=true;options.setVisibility(View.GONE);
        cancel.setText("接続を中止");status.setText("接続先を確認中…");
        ui.postDelayed(()->{if(valid(n) && pending==null)reset("接続できません。アドレスを確認してください");},15000);
        return n;
    }
    private static void close(SSLSocket socket){
        if(socket!=null)new Thread(()->{try{socket.close();}catch(Exception ignored){}},"Close cast").start();
    }
    private void reset(String detail){
        busy=false;attempt++;close(pending);pending=null;
        if(pairDialog!=null){pairDialog.dismiss();pairDialog=null;}
        status.setText(detail);options.setVisibility(View.VISIBLE);hide.setVisibility(View.GONE);cancel.setText("戻る");
        if(!isDestroyed() && !isFinishing())scan();
    }
    private void fail(int n,String message){ui.post(()->{if(valid(n))reset(message);});}
    private void connect(int n,InetSocketAddress endpoint){
        new Thread(()->{
            SSLSocket s=null;
            try{
                InterfaceAddress nic=CastNetwork.local(endpoint.getAddress());
                if(nic==null){fail(n,"同じ Wi-Fi の IPv4 アドレスを入力してください");return;}
                s=(SSLSocket)CastWire.client().getSocketFactory().createSocket();
                s.bind(new InetSocketAddress(nic.getAddress(),0));s.connect(endpoint,5500);CastWire.handshake(s);
                String id=CastWire.fingerprint((X509Certificate)s.getSession().getPeerCertificates()[0]);
                SSLSocket connected=s;
                ui.post(()->{if(!valid(n)){close(connected);return;}pending=connected;confirm(n,id);});
            }catch(Exception e){close(s);fail(n,"接続できません。同じ Wi-Fi と受信画面を確認してください");}
        },"Connect cast").start();
    }
    private void confirm(int n,String id){
        LinearLayout box=column();int pad=dp(20);box.setPadding(pad,0,pad,0);
        text(box,"受信画面と下の機器番号が一致する場合だけ、6桁の接続コードを入力してください。",15,0xfff0f3fa);
        text(box,id,19,0xff8eead6);
        EditText pin=new EditText(this);pin.setSaveEnabled(false);pin.setHint("接続コード");
        pin.setInputType(InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_VARIATION_PASSWORD);
        pin.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        pin.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(6)});box.addView(pin);
        pairDialog=new AlertDialog.Builder(this).setTitle("機器番号を照合").setView(box)
            .setNegativeButton("戻る",(d,i)->reset("接続を中止しました")).setPositiveButton("一致・接続",null)
            .setOnCancelListener(d->reset("接続を中止しました")).create();
        pairDialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);pairDialog.show();
        pairDialog.getButton(-1).setOnClickListener(v->{
            String code=pin.getText().toString();
            if(!code.matches("[0-9]{6}")){pin.setError("6桁の数字です");return;}
            pin.setText("");pairDialog.dismiss();pairDialog=null;
            SSLSocket socket=pending;
            new Thread(()->{
                try{
                    if(!CastWire.pair(new DataInputStream(socket.getInputStream()),new DataOutputStream(socket.getOutputStream()),code)){
                        fail(n,"接続コードが一致しません");return;
                    }
                    ui.post(()->{if(valid(n))authorize();});
                }catch(Exception e){fail(n,"接続の有効時間が切れました。もう一度接続してください");}
            },"Confirm cast").start();
        });
        ui.postDelayed(()->{if(valid(n) && pairDialog!=null)reset("時間切れです。もう一度接続してください");},55000);
    }
    private void authorize(){
        if(!busy || pending==null)return;
        if(sound.isChecked() && checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},60);return;
        }
        if(Build.VERSION.SDK_INT>=33 && !asked && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){
            asked=true;requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},61);return;
        }
        status.setText("共有する画面を選んでください。「アプリ1つ」を推奨します。");
        try{startActivityForResult(getSystemService(MediaProjectionManager.class).createScreenCaptureIntent(),62);}
        catch(RuntimeException e){reset("画面共有を開始できません");}
    }
    public void onRequestPermissionsResult(int code,String[] names,int[] grants){
        super.onRequestPermissionsResult(code,names,grants);
        if(code==60 && (grants.length==0 || grants[0]!=PackageManager.PERMISSION_GRANTED)){
            sound.setChecked(false);reset("再生音の共有には録音の許可が必要です。映像のみで再接続できます");return;
        }
        if(code==60 || code==61)authorize();
    }
    protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code!=62 || pending==null || !busy)return;
        if(result!=RESULT_OK || data==null || Broadcast.active!=null){reset("共有を開始しませんでした");return;}
        try{
            DisplayMetrics d=new DisplayMetrics();
            if(Build.VERSION.SDK_INT>=30){
                d.setTo(getResources().getDisplayMetrics());Rect r=getWindowManager().getMaximumWindowMetrics().getBounds();
                d.widthPixels=r.width();d.heightPixels=r.height();
            }else getWindowManager().getDefaultDisplay().getRealMetrics(d);
            int q=quality.getSelectedItemPosition();
            Encoding e=new Encoding(new int[]{360,540,720}[q],new int[]{15,24,30}[q],new int[]{700,1600,3200}[q],128,1,1,0,"");
            int[] size=e.fit(d.widthPixels,d.heightPixels);
            Commentary mix=new Commentary(false);mix.music=100;mix.duck=false;
            job=new Broadcast(this,Broadcast.SCREEN,size[0],size[1],d.densityDpi,null,null,sound.isChecked(),null,mix,e,size[0],size[1],false,false,false);
            job.castOut=new CastWire.Sender(pending);pending=null;busy=false;attempt++;
            Trace.begin("Android キャスト送信");Broadcast.active=job;showJob();
            startForegroundService(new Intent(this,ProjectionService.class).putExtra("consent",data));
        }catch(Exception e){
            if(job!=null)job.stop();job=null;reset("共有サービスを開始できませんでした");
        }
    }
    private void showJob(){
        options.setVisibility(View.GONE);cancel.setText("キャスト送信を停止");
        ui.removeCallbacks(tick);tick.run();
    }
    private final Runnable tick=new Runnable(){
        public void run(){
            if(job==null || isDestroyed())return;
            if(job.done){
                String detail=job.status;job=null;reset(detail);return;
            }
            ScreenPause guard=job.tools.sharing;
            status.setText((job.live?"キャスト送信中":"送信準備中")+"　"+(guard==null?"":guard.status())+
                "\n送信先はペアリングした端末です。通知を開く前に映像を隠してください。");
            hide.setVisibility(guard==null?View.GONE:View.VISIBLE);
            if(guard!=null){hide.setText(guard.action());hide.setEnabled(!guard.checking);}
            ui.postDelayed(this,400);
        }
    };
    protected void onStart(){super.onStart();if(job!=null)showJob();else scan();}
    protected void onStop(){stopScan();ui.removeCallbacks(tick);super.onStop();}
    protected void onDestroy(){
        attempt++;busy=false;stopScan();close(pending);pending=null;
        if(pairDialog!=null)pairDialog.dismiss();
        ui.removeCallbacksAndMessages(null);super.onDestroy();
    }
    public void onBackPressed(){if(job!=null)moveTaskToBack(true);else if(busy)reset("接続を中止しました");else finish();}
}
