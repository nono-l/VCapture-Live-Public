package online.vtuder.vcapture;

import android.app.*;
import android.content.*;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;

public final class StudioUpdateActivity extends Activity {
    private final Handler ui=new Handler(Looper.getMainLooper());
    private LinearLayout page;
    private TextView current,status;
    private Button choose,rollback,reset;
    private StudioEdition pending;
    private WebView test;
    private boolean importing;
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private TextView line(String label,int size,int color){
        TextView t=new TextView(this);t.setText(label);t.setTextSize(size);t.setTextColor(color);
        t.setPadding(0,dp(9),0,dp(9));t.setLineSpacing(dp(2),1);page.addView(t,-1,-2);return t;
    }
    private Button button(String title,int color,View.OnClickListener action){
        Button b=new Button(this);b.setAllCaps(false);b.setText(title);b.setTextSize(15);b.setBackgroundColor(color);
        b.setTextColor(0xfff5f5f7);b.setOnClickListener(action);
        PressHelp.bind(this,b,title.startsWith("同梱版")?"同梱版":title);
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,dp(50));lp.topMargin=dp(9);
        page.addView(b,lp);return b;
    }
    private void refresh(){
        StudioEdition active=StudioEdition.current(this),old=StudioEdition.previous(this);
        current.setText("使用中　"+active.label());
        choose.setEnabled(!importing);
        rollback.setVisibility(old!=null && !old.id.isEmpty()?View.VISIBLE:View.GONE);
        rollback.setEnabled(!importing);
        if(old!=null)rollback.setText("前の版に戻す　"+old.label());
        reset.setVisibility(active.id.isEmpty()?View.GONE:View.VISIBLE);reset.setEnabled(!importing);
    }
    @Override protected void onCreate(Bundle saved){
        super.onCreate(saved);
        ScrollView sc=new ScrollView(this);sc.setFitsSystemWindows(true);sc.setBackgroundColor(0xff101216);
        page=new LinearLayout(this);page.setOrientation(LinearLayout.VERTICAL);page.setPadding(dp(18),dp(14),dp(18),dp(40));
        sc.addView(page);setContentView(sc);
        button("‹　ホームに戻る",0xff262b36,v->finish());
        line("VERMILION STUDIO",21,0xfffcfcff).setTypeface(Typeface.DEFAULT_BOLD);
        current=line("",16,0xff7beace);
        line("V Capture Live はそのままで、編集機能だけを入れ替えます。「今だけ配信」と「切替配信」の両方に反映されます。",14,0xffdee2ee);
        choose=button("V-ST-wp の ZIP を選ぶ",0xff17624f,v->{
            if(Broadcast.active!=null){status.setText("配信を終了してから更新してください。");return;}
            try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE),81);}
            catch(RuntimeException e){status.setText("ファイル選択を開けませんでした。");}
        });
        rollback=button("前の版に戻す",0xff2c3649,v->confirm(StudioEdition.previous(this),false));
        reset=button("同梱版 "+StudioArchive.BUNDLED+" に戻す",0xff2c3649,v->confirm(StudioEdition.bundled(this),false));
        status=line("作品の ZIP は編集画面の「読込」から開きます。",14,0xffffc08b);
        line("更新にはお手元の WordPress 用プラグイン ZIP を使います。自分で作成したものなど、出所を確認できるものだけを選んでください。ZIP 内の JavaScript が編集画面で動作します。発行元の署名を確認する機能はありません。",14,0xffc2ccdf);
        line("先に作品を ZIP に保存してください。自動保存・設定・SF2 音源は版ごとに分かれます。前の ZIP 版は1つ保持します。配信先とエンコード設定は共通です。",14,0xffc2ccdf);
        refresh();
    }
    @Override protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code!=81 || result!=RESULT_OK || data==null || importing)return;
        Uri uri=data.getData();
        importing=true;refresh();status.setText("ZIP の構成と配信用の処理を確認中…");
        new Thread(()->{
            try{
                StudioEdition e=StudioEdition.prepare(getApplicationContext(),uri);
                ui.post(()->{
                    if(isFinishing() || isDestroyed()){e.discard();return;}
                    pending=e;confirm(e,true);
                });
            }catch(Exception error){
                String msg=error instanceof StudioArchive.Invalid?error.getMessage():"ZIP を読み込めませんでした。形式と端末の空き容量を確認してください。";
                ui.post(()->{if(!isDestroyed())cancel(msg);});
            }
        },"Studio import").start();
    }
    private void confirm(StudioEdition edition,boolean fresh){
        if(edition==null)return;
        new AlertDialog.Builder(this).setTitle("STUDIO "+edition.label())
            .setMessage(fresh?"この ZIP の編集プログラムを端末で実行し、起動と配信用の描画を確認します。信頼できる ZIP だけを使用してください。確認に成功すると切り替わります。":"この版に切り替えます。開く作品は保存済みの ZIP から選択できます。")
            .setNegativeButton("キャンセル",(d,i)->cancel("切り替えを取り消しました。"))
            .setOnCancelListener(d->cancel("切り替えを取り消しました。"))
            .setPositiveButton(fresh?"確認して更新":"切り替える",(d,i)->{if(fresh)probe(edition);else apply(edition);}).show();
    }
    private void apply(StudioEdition edition){
        if(!edition.activate()){cancel("切り替えに失敗しました。配信状態と空き容量を確認してください。");return;}
        pending=null;cancel("切り替えました。ホームから STUDIO を開いてください。");
    }
    private void cancel(String message){
        ui.removeCallbacksAndMessages(null);
        if(test!=null){page.removeView(test);test.destroy();test=null;}
        if(pending!=null){pending.discard();pending=null;}
        importing=false;status.setText(message);refresh();
    }
    private void probe(StudioEdition e){
        status.setText("起動と配信用の描画を確認中…");
        test=new WebView(this);StudioEdition.configure(test);
        test.setAlpha(.01f);test.setEnabled(false);test.setFocusable(false);
        test.setOnTouchListener((v,event)->true);
        // No file, microphone, network publishing or Android bridge is provided to this test page.
        test.setWebViewClient(e.new Client(){
            @Override public void onPageFinished(WebView view,String url){
                if(e==pending && test==view && url.equals(e.url()))poll(e);
            }
            @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail d){
                if(test==v)cancel("起動確認に失敗したため、現在の版を維持しました。");return true;
            }
        });
        page.addView(test,-1,dp(300));test.loadUrl(e.url());
        ui.postDelayed(()->{if(pending==e)cancel("起動を確認できませんでした。現在の版を維持しました。");},30000);
    }
    private void poll(StudioEdition e){
        if(pending!=e || test==null || isFinishing())return;
        test.evaluateJavascript("(()=>{try{return !!(window.vcStart && window.vcTime && window.vcScene && window.vcPlay && window.vcSize() && window.vcFrame(160,90,false).startsWith('/9j/'))}catch(e){return false}})()",r->{
            if(pending!=e || test==null || isFinishing())return;
            if("true".equals(r))apply(e);else ui.postDelayed(()->poll(e),450);
        });
    }
    @Override protected void onDestroy(){
        if(test!=null){page.removeView(test);test.destroy();test=null;}
        if(pending!=null){pending.discard();pending=null;}
        super.onDestroy();
    }
}
