package online.vtuder.vcapture;

import android.app.*;
import android.content.*;
import android.graphics.Color;
import android.net.http.SslError;
import android.text.InputType;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.*;

/** Activity-local official site. No JavaScript bridge, form inspection or stream-key scraping. */
final class ShowroomPortal {
    private static final int DARK=0xff121923,PANEL=0xff23313e,MINT=0xff84f2cd;
    private final Activity host;
    private final StreamVault vault;
    private final Runnable saved;
    private Dialog dialog;
    private WebView browser;
    private LinearLayout content;
    private Button send,key,select,undo,front,poll,liveFront,wide;
    private PortalDesk desk;
    private PortalLayout layout;
    private Button findRoom;
    private PortalRoom rooms;
    private ValueCallback<String> fillRoom;
    private ValueCallback<String> reviewRoom;
    void onRoom(ValueCallback<String> review){reviewRoom=review;}
    void chooseRoom(ValueCallback<String> fill){
        open(null);fillRoom=fill;
        toast("候補を探します。見つからないときは自分の公開ルームを開き、左下のルームボタンを押してください");
    }
    private void foundRoom(String value){
        if(layout!=null)layout.cancel();
        if(fillRoom!=null){
            ValueCallback<String> fill=fillRoom;
            minimize();fill.onReceiveValue(value);
        }else if(reviewRoom!=null)reviewRoom.onReceiveValue(value);
    }
    private TextView info;
    private volatile Broadcast job;
    private Runnable launch;
    private boolean pressed,broken;
    private String note="";
    ShowroomPortal(Activity a,Runnable onSaved){
        host=a;vault=new StreamVault(a,true);
        saved=onSaved;
    }
    static boolean enabled(Context c){
        return c.getSharedPreferences("live-options",Context.MODE_PRIVATE).getBoolean("sr-web",false);
    }
    static ShowroomPolicy.Session session(){
        return url->CookieManager.getInstance().getCookie(url);
    }
    private int dp(int n){return Math.round(n*host.getResources().getDisplayMetrics().density);}
    private void toast(String s){Toast.makeText(host,s,Toast.LENGTH_LONG).show();}
    private Button add(LinearLayout bar,String label,float weight,View.OnClickListener click){
        Button b=new Button(host);b.setAllCaps(false);b.setMinWidth(0);b.setMinimumWidth(0);
        b.setText(label);b.setTextSize(13);b.setTextColor(Color.WHITE);
        b.setBackgroundColor(PANEL);b.setPadding(dp(2),0,dp(2),0);b.setOnClickListener(click);
        PressHelp.bind(host,b,label);
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,-1,weight);lp.setMargins(1,1,1,1);bar.addView(b,lp);return b;
    }
    @SuppressWarnings("deprecation")
    private void create(){
        dialog=new Dialog(host,android.R.style.Theme_Material_NoActionBar);
        Window w=dialog.getWindow();
        w.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        w.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        content=new LinearLayout(host);content.setOrientation(LinearLayout.VERTICAL);
        content.setFitsSystemWindows(true);content.setBackgroundColor(DARK);dialog.setContentView(content);
        LinearLayout top=new LinearLayout(host);content.addView(top,-1,dp(42));
        add(top,"‹ 戻る",1,v->{if(browser!=null && browser.canGoBack())browser.goBack();else minimize();});
        add(top,"公式トップ",1.35f,v->{if(browser!=null){broken=false;note="";browser.loadUrl(ShowroomPolicy.HOME);}});
        add(top,"再読込",1,v->{if(browser!=null){broken=false;note="";browser.reload();}});
        key=add(top,"OBS登録",1.2f,v->register());
        add(top,"しまう",1,v->minimize()).setTextColor(MINT);
        LinearLayout tools=new LinearLayout(host);content.addView(tools,-1,dp(41));
        select=add(tools,"長押し整理",1.14f,null);select.setTextColor(MINT);
        undo=add(tools,"戻す 0/8",1f,null);
        front=add(tools,"OBS前面",.94f,null);
        poll=add(tools,"アンケート\n前面",1.28f,null);
        liveFront=add(tools,"配信ボタン\n前面",1.28f,null);
        wide=add(tools,"PC全体",.88f,null);
        for(Button tool:new Button[]{select,undo,front,poll,liveFront,wide}){
            tool.setMaxLines(2);tool.setIncludeFontPadding(false);
            tool.setAutoSizeTextTypeUniformWithConfiguration(10,13,1,android.util.TypedValue.COMPLEX_UNIT_SP);
        }
        info=new TextView(host);info.setTextSize(12);info.setTextColor(0xffd5e5f0);
        info.setPadding(dp(10),dp(4),dp(10),dp(4));content.addView(info,-1,-2);
        LinearLayout bar=new LinearLayout(host);content.addView(bar,-1,dp(46));
        findRoom=add(bar,"ルーム取得",.52f,null);
        send=add(bar,"",1.25f,v->sendOrStop());
        PressHelp.bind(host,send,()->layout!=null && layout.armed()?"長押し整理":running()?"配信停止":launch==null?"しまう":vault.saved()?"配信開始":"OBS登録");
        dialog.setOnCancelListener(d->minimize());
        createBrowser();
    }
    private void createBrowser(){
        broken=false;
        browser=new WebView(host);browser.setSaveEnabled(false);
        browser.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        desk=new PortalDesk(host,browser);
        content.addView(desk,3,new LinearLayout.LayoutParams(-1,0,1));
        layout=new PortalLayout(host,desk,browser,info,select,undo,front,poll,liveFront,wide,this::paint);
        rooms=new PortalRoom(host,browser,findRoom,this::foundRoom,room->{
            if(fillRoom!=null && dialog!=null && dialog.isShowing() && dialog.getWindow().getDecorView().hasWindowFocus()
                && (layout==null || !layout.armed()))foundRoom(room);
        });
        WebSettings s=browser.getSettings();
        s.setAllowContentAccess(false);s.setAllowFileAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setDomStorageEnabled(true);s.setJavaScriptEnabled(true);
        s.setJavaScriptCanOpenWindowsAutomatically(false);s.setSupportMultipleWindows(false);
        s.setMediaPlaybackRequiresUserGesture(true);s.setSafeBrowsingEnabled(true);
        s.setSupportZoom(true);s.setBuiltInZoomControls(true);s.setDisplayZoomControls(false);
        s.setUseWideViewPort(true);s.setLoadWithOverviewMode(true);
        // The external encoder controls live in the desktop view.
        String ua=s.getUserAgentString();
        s.setUserAgentString(ua.replaceFirst("[(][^)]*[)]","(X11; Linux x86_64)").replace(" Mobile "," "));
        CookieManager.getInstance().setAcceptThirdPartyCookies(browser,false);
        browser.setWebChromeClient(new WebChromeClient(){
            public void onPermissionRequest(PermissionRequest r){r.deny();}
            public boolean onConsoleMessage(ConsoleMessage m){return true;}
        });
        browser.setWebViewClient(new WebViewClient(){
            public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
                if(!r.isForMainFrame() || ShowroomPolicy.page(r.getUrl().toString()))return false;
                toast("アプリ内ではSHOWROOM公式サイトのみ開けます。別のログイン方法をお試しください。");return true;
            }
            public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                if(r.isForMainFrame() && !ShowroomPolicy.page(r.getUrl().toString()))
                    return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",null,new ByteArrayInputStream(new byte[0]));
                Broadcast b=job;
                if(b!=null && b.linked && !b.done && !r.isForMainFrame()){
                    android.net.Uri u=r.getUrl();
                    if("https".equals(u.getScheme()) && "www.showroom-live.com".equalsIgnoreCase(u.getHost()))
                        b.inbox.webRequest(u.getEncodedPath());
                }
                return null;
            }
            public void onPageStarted(WebView v,String url,android.graphics.Bitmap icon){
                if(v!=browser)return;
                if(rooms!=null)rooms.reset(false);
                if(layout!=null)layout.reset();
                if(!ShowroomPolicy.page(url)){v.stopLoading();broken=true;note="公式ページ以外への移動を中止しました";paint();}
            }
            public void doUpdateVisitedHistory(WebView v,String url,boolean reload){
                if(v==browser && !broken && rooms!=null && ShowroomPolicy.page(url))rooms.schedule();
            }
            public void onPageFinished(WebView v,String url){
                if(v==browser && ShowroomPolicy.page(url) && !broken){note="";paint();if(rooms!=null)rooms.schedule();}
            }
            public void onReceivedSslError(WebView v,SslErrorHandler h,SslError err){
                h.cancel();if(v!=browser)return;if(rooms!=null)rooms.reset(true);broken=true;note="証明書の確認に失敗しました。接続を中止しました。";paint();
            }
            public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError e){
                if(v==browser && r.isForMainFrame()){if(rooms!=null)rooms.reset(true);broken=true;note="公式ページを開けません。通信環境を確認して再読込してください。";paint();}
            }
            public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail d){
                if(v==browser){if(rooms!=null)rooms.dispose();rooms=null;if(layout!=null)layout.dispose();layout=null;content.removeView(desk);desk.removeView(v);desk=null;browser=null;v.destroy();minimize();toast("公式ページを開き直してください。");}
                return true;
            }
        });
        browser.loadUrl(ShowroomPolicy.HOME);
    }
    private void register(){
        if(layout!=null)layout.cancel();
        if(running())return;
        EditText field=new EditText(host);field.setSingleLine(true);field.setSaveEnabled(false);
        field.setHint("OBSアクセスキーを貼り付け");
        field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        field.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        AlertDialog box=new AlertDialog.Builder(host).setTitle("OBSアクセスキーの登録")
            .setMessage("公式画面の「外部エンコーダ設定」→「OBS」でコピーしてください。ログイン用パスワードは入力しないでください。"+(vault.saved()?"\n保存済みのOBSアクセスキーを置き換えます。":""))
            .setView(field).setNegativeButton("戻る",null).setPositiveButton("暗号化して保存",null).create();
        box.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);box.show();
        box.getButton(-1).setOnClickListener(v->{
            if(field.getText().toString().trim().isEmpty() || running())return;
            try{
                vault.access(field.getText().toString().trim(),true);
                field.setText("");box.dismiss();saved.run();paint();toast("OBSアクセスキーを保存しました");
            }catch(IOException e){field.setError("OBSアクセスキーを確認してください");}
        });
    }
    private boolean running(){return job!=null && !job.done;}
    private void sendOrStop(){
        if(layout!=null && layout.armed()){layout.cancel();return;}
        if(running()){
            Broadcast target=job;
            new AlertDialog.Builder(host).setTitle("RTMP送信を停止しますか？")
                .setMessage("公開中なら、先に公式画面でライブを終了してください。")
                .setNegativeButton("戻る",null).setPositiveButton("送信停止",(d,i)->target.stop()).show();
            return;
        }
        if(launch==null){minimize();return;}
        if(pressed || broken || Broadcast.active!=null)return;
        if(!vault.saved()){register();return;}
        Runnable task=launch;launch=null;pressed=true;paint();
        try{task.run();}finally{pressed=false;paint();}
    }
    private void paint(){
        if(dialog==null)return;
        boolean on=running(),ready=launch!=null;
        key.setEnabled(!on);
        send.setEnabled(on || !pressed && (!ready || !broken));
        send.setBackgroundColor(on?0xff843d3c:0xff136450);
        send.setText(on?"■　RTMP送信停止":pressed?"開始準備中…":ready?vault.saved()?"配信先を取得して RTMP送信開始":"初回のみ　OBSアクセスキーを登録":"V Capture に戻る");
        String text=on?(job.live?"送信中　公式プレビューで映像と音を確認し「ライブ開始」を押してください。終了も公式画面で行います。":job.status):
            job!=null && job.done?"RTMP送信終了　"+job.status+"　公式画面でライブ終了も確認してください。":
            "www.showroom-live.com でログイン → メニューの「配信する」。"+
                (vault.saved()?"保存済みOBSキーと同じアカウントか確認してください。":"外部エンコーダ設定 → OBS のキーを「OBS登録」へ。");
        String value=note.isEmpty()?text:note;
        if((layout==null || !layout.armed()) && !value.contentEquals(info.getText()))info.setText(value);
    }
    void open(Runnable start){
        if(host.isFinishing() || host.isDestroyed())return;
        if(dialog==null)create();else if(browser==null)createBrowser();
        if(!running())job=null;
        fillRoom=null;launch=start;if(!broken)note="";
        browser.onResume();dialog.show();rooms.show();dialog.getWindow().setLayout(-1,-1);paint();
    }
    void update(Broadcast b){
        if(b!=null && b.linked && b!=job){
            job=b;launch=null;
            if(dialog==null || !dialog.isShowing())open(null);
        }
        if(dialog!=null && dialog.isShowing())paint();
    }
    void minimize(){
        fillRoom=null;if(rooms!=null)rooms.hide();
        if(layout!=null)layout.cancel();
        launch=null;
        if(dialog!=null && dialog.isShowing())dialog.hide();
        if(browser!=null)browser.onPause();
    }
    boolean retained(){return browser!=null;}
    void destroy(){
        fillRoom=null;
        launch=null;
        if(dialog!=null){dialog.setOnCancelListener(null);dialog.dismiss();}
        if(browser!=null){
            if(rooms!=null)rooms.dispose();rooms=null;if(layout!=null)layout.dispose();layout=null;
            browser.stopLoading();content.removeView(desk);desk.removeView(browser);desk=null;browser.destroy();browser=null;
        }
        dialog=null;content=null;job=null;
    }
}
