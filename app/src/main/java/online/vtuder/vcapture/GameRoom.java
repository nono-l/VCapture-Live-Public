package online.vtuder.vcapture;

import android.app.*;
import android.content.*;
import android.graphics.Color;
import android.net.Uri;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.util.ArrayList;
import static online.vtuder.vcapture.SourceSwitch.*;

/** Game selection and controls live outside the captured WebView. */
final class GameRoom {
    static final int PICK=245;
    private final StudioActivity host;
    private final File root;
    private final SwitchPanel panel;
    private Broadcast job;
    private FloatingMixer mixer;
    private Dialog player;
    private AlertDialog menu;
    private GamePage page;
    private WebView view;
    private GameData store;
    private Button send,listen;
    private TextView status;
    private Button nameButton;
    private OverlayLabel gameName;
    private void labelSettings(){
        if(page==null)return;
        GamePage selected=page;
        LinearLayout body=new LinearLayout(host);body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(18),dp(6),dp(18),dp(8));
        EditText title=AvatarEditor.field(host,"空欄で登録名に戻す",gameName.text,80);
        body.addView(title,-1,dp(48));
        Spinner position=new Spinner(host);
        position.setAdapter(new ArrayAdapter<String>(host,android.R.layout.simple_spinner_dropdown_item,OverlayLabel.CORNERS));
        position.setSelection(gameName.where);body.addView(position,-1,dp(48));
        TextView hint=new TextView(host);
        hint.setText("角を選ぶと、ゲームを配信に映している間だけ視聴者に表示します。待機や試し遊びでは表示しません。");
        body.addView(hint);
        AlertDialog dialog=new AlertDialog.Builder(host).setTitle("ゲーム名と表示位置").setView(body)
            .setNegativeButton("キャンセル",null).setPositiveButton("保存",(d,i)->{
                if(page!=selected)return;
                String text=OverlayLabel.clean(title.getText().toString(),80);
                if(text.isEmpty())text=page.item.name;
                int at=position.getSelectedItemPosition();
                gameName=new OverlayLabel(text,at);
                host.getSharedPreferences("game-labels",0).edit().putString(page.item.id,text).putInt(page.item.id+".at",at).apply();
                if(page.feed!=null)page.feed.title=gameName;
                nameButton.setText(at==0?"ゲーム名":"名前●");
            }).create();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);dialog.show();
    }
    private GameComments chat;
    private boolean monitor,ready,loading,choosing,dead,gone;
    private int generation;
    private String result;
    private static final int MINT=0xff83efd1,BG=0xff10151e;
    GameRoom(StudioActivity a,SwitchPanel controls){
        host=a;panel=controls;root=new File(host.getNoBackupFilesDir(),"installed-games");
    }
    boolean occupied(){return loading || choosing;}
    private int dp(int v){return Math.round(host.getResources().getDisplayMetrics().density*v);}
    private Button key(String text,int color,View.OnClickListener on){
        Button b=new Button(host);b.setMinWidth(0);b.setMinimumWidth(0);b.setText(text);
        b.setTextColor(color);b.setBackgroundColor(0xff213045);b.setPadding(dp(5),0,dp(5),0);
        b.setTextSize(13);b.setAllCaps(false);b.setOnClickListener(on);
        if(text.equals("起動中"))PressHelp.bind(host,b,()->current()?"待機に戻す":"配信に映す");
        else PressHelp.bind(host,b,text.startsWith("▶")?"試し遊び":text.equals("削除")?"ゲーム削除":
            text.equals("閉じる")?"ゲームを閉じる":text.isEmpty()?"手元音":text);
        return b;
    }
    private TextView note(String text){
        TextView t=new TextView(host);t.setText(text);t.setTextColor(0xffc4d1e1);t.setTextSize(13);
        t.setPadding(dp(10),dp(9),dp(10),dp(9));return t;
    }
    void bind(Broadcast next){
        if(job==next)return;
        dismissMenu();dismiss();job=next;
    }
    private boolean available(){
        return !dead && host.foreground() && (job==null || job.live && !job.done && !job.show.stopped);
    }
    private void dismissMenu(){if(menu!=null)menu.dismiss();menu=null;}
    void list(){
        if(!available() || occupied())return;
        dismissMenu();
        LinearLayout body=new LinearLayout(host);body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(12),dp(4),dp(12),dp(8));
        body.addView(note(job==null?"登録したゲームは次回も遊べます。配信するには切替配信を開始して「ゲーム」を選びます。":"現在は待機中です。ゲームを開いて「配信に映す」を押すまで、操作は映りません。オンのマイクは届きます。"));
        body.addView(key("＋  ゲームZIPを追加",MINT,v->pick()),-1,dp(48));
        body.addView(note("信頼できる配布元のZIPを選んでください。HTML / JavaScript 形式に対応。PHPは実行しません。"));
        ArrayList<GameArchive> items=GameArchive.list(root);
        boolean installed=false;
        for(GameArchive item:items)if(item.bundled())installed=true;
        if(!installed){
            Button sample=key("星つなぎを追加",MINT,v->{
                if(!available() || occupied())return;
                dismissMenu();
                background(()->{
                    try(InputStream in=host.getAssets().open("Star-Relay-v1.0.0.zip")){
                        return GameArchive.installSample(in,root).name+" を追加しました";
                    }
                });
            });
            sample.setBackgroundColor(0xff21483e);
            body.addView(sample,-1,dp(48));
            body.addView(note("同梱のお試しゲームです。ダウンロード・解凍不要。"));
        }
        for(GameArchive item:items){
            LinearLayout row=new LinearLayout(host);
            Button play=key("▶  "+item.name,Color.WHITE,v->{dismissMenu();open(item);});
            play.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);play.setMaxLines(2);
            row.addView(play,new LinearLayout.LayoutParams(0,dp(56),1));
            row.addView(key("削除",0xffffa196,v->delete(item)),dp(56),dp(56));
            LinearLayout.LayoutParams margin=new LinearLayout.LayoutParams(-1,-2);
            margin.topMargin=dp(5);body.addView(row,margin);
        }
        if(items.isEmpty())body.addView(note("ゲームはまだ登録されていません。"));
        ScrollView scroll=new ScrollView(host);scroll.addView(body);
        menu=new AlertDialog.Builder(host).setTitle("ゲーム一覧　"+items.size()+" 本").setView(scroll).setNegativeButton("戻る",null).show();
    }
    private void delete(GameArchive item){
        new AlertDialog.Builder(host).setTitle("ゲームとセーブを削除しますか？")
            .setMessage(item.name+"\n\nこの端末の登録とセーブを削除します。元のZIPは残ります。")
            .setNegativeButton("戻る",null).setPositiveButton("削除",(d,i)->{
                if(!available() || occupied())return;
                dismissMenu();
                host.getSharedPreferences("game-labels",0).edit().remove(item.id).remove(item.id+".at").apply();
                WebStorage.getInstance().deleteOrigin("https://"+GamePage.origin(item));
                background(()->{
                    File f=item.dir.getParentFile();GameArchive.remove(f);
                    if(f.exists())throw new IOException("削除できませんでした");
                    return "削除しました";
                });
            }).show();
    }
    private void pick(){
        dismissMenu();choosing=true;
        try{
            Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            host.startActivityForResult(i,PICK);
        }catch(RuntimeException e){choosing=false;host.toast("ファイル選択を開けません");}
    }
    void picked(int code,Intent data){
        choosing=false;
        Uri u=code==Activity.RESULT_OK && data!=null?data.getData():null;
        if(u==null || !"content".equals(u.getScheme())){result="追加を取り消しました";resume();return;}
        background(()->{
            try(InputStream stream=host.getContentResolver().openInputStream(u)){
                GameArchive added=GameArchive.install(stream,root);
                return added.name+" を追加しました";
            }
        });
    }
    private interface Work {String run()throws IOException;}
    private void background(Work work){
        loading=true;
        host.toast("ゲーム一覧を更新中…");
        new Thread(()->{
            String message;
            try{message=work.run();}
            catch(IOException e){message=e.getMessage()==null?"ゲームZIPを確認してください":e.getMessage();}
            catch(RuntimeException e){message="ファイルを開けません。ZIPと保存領域を確認してください";}
            final String text=message;
            host.runOnUiThread(()->{loading=false;if(!dead){result=text;resume();}});
        },"Game library").start();
    }
    void resume(){
        if(result!=null && available()){
            host.toast(result);result=null;list();
        }
    }
    private String asset(String path)throws IOException{
        try(InputStream in=host.getAssets().open(path)){return StudioArchive.readText(in,65536);}
    }
    private void open(GameArchive item){
        if(!available())return;
        final int token=++generation;
        ready=gone=false;monitor=job==null;
        try{
            player=new Dialog(host,android.R.style.Theme_Material_NoActionBar);
            player.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE|WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            LinearLayout body=new LinearLayout(host);body.setOrientation(LinearLayout.VERTICAL);body.setFitsSystemWindows(true);body.setBackgroundColor(BG);
            LinearLayout row=new LinearLayout(host);body.addView(row,-1,dp(46));
            row.addView(key("‹ 一覧",Color.WHITE,v->{dismiss();list();}),dp(62),-1);
            listen=key("",MINT,v->{monitor=!monitor;audio();});row.addView(listen,dp(84),-1);
            send=key("起動中",MINT,v->toggle());row.addView(send,new LinearLayout.LayoutParams(0,-1,1));
            row.addView(key("閉じる",Color.WHITE,v->dismiss()),dp(58),-1);
            status=note("");status.setMaxLines(2);
            LinearLayout statusRow=new LinearLayout(host);statusRow.setGravity(Gravity.CENTER_VERTICAL);
            body.addView(statusRow,-1,-2);statusRow.addView(status,new LinearLayout.LayoutParams(0,-2,1));
            SharedPreferences labels=host.getSharedPreferences("game-labels",0);
            gameName=new OverlayLabel(labels.getString(item.id,item.name),labels.getInt(item.id+".at",0));
            nameButton=key("ゲーム名",MINT,v->labelSettings());
            if(gameName.where>0)nameButton.setText("名前●");
            statusRow.addView(nameButton,dp(65),dp(42));
            if(host.avatar!=null){
                statusRow.addView(host.avatar.shortcut(false),dp(68),dp(42));
            }
            if(job!=null){
                status.setPadding(dp(8),dp(2),dp(8),dp(2));status.setTextSize(12);
                status.setSingleLine();status.setEllipsize(android.text.TextUtils.TruncateAt.END);
                chat=new GameComments(host,job.inbox);
                int chatHeight=Math.max(dp(62),Math.round(android.util.TypedValue.applyDimension(android.util.TypedValue.COMPLEX_UNIT_SP,53,host.getResources().getDisplayMetrics())));
                body.addView(chat,-1,chatHeight);
            }
            LinearLayout play=body;
            if(host.avatar!=null && job!=null){
                host.avatar.gamePad=new AvatarPad(host.avatar,body);
                play=host.avatar.gamePad.content;
            }
            view=new WebView(host);play.addView(view,new LinearLayout.LayoutParams(-1,0,1));
            view.setBackgroundColor(Color.BLACK);
            // Software-composited 2D content includes HTML buttons, labels and CSS layers.
            view.setLayerType(View.LAYER_TYPE_SOFTWARE,null);
            StudioEdition.configure(view);
            WebSettings s=view.getSettings();
            s.setGeolocationEnabled(false);
            s.setMediaPlaybackRequiresUserGesture(true);
            view.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
            view.setDownloadListener((url,agent,disposition,type,size)->{});
            view.setOnLongClickListener(v->true);
            store=new GameData(item);
            String script=asset("game-storage.js").replace("__VC_ACTIONS__",item.actions)+"\n"+asset("game-audio.js");
            page=new GamePage(item,script,()->{
                if(token!=generation)return;ready=true;audio();update();
            },()->{
                if(token!=generation)return;
                gone=true;dismiss();host.toast("ゲームを起動できません。HTMLや必要な素材を確認してください");
            });
            view.setWebViewClient(page);view.addJavascriptInterface(store,"GameData");view.addJavascriptInterface(page,"GameSound");
            player.setContentView(body);player.setOnDismissListener(d->{if(token==generation)dispose();});
            if(job!=null){
                mixer=new FloatingMixer(host,player.getWindow(),host.micControl);
                mixer.bind(job);
            }
            player.show();update();view.loadUrl(page.url);
        }catch(Exception e){dismiss();host.toast("ゲームを開けませんでした");}
    }
    private boolean current(){
        return job!=null && page!=null && page.feed!=null && job.desk.route.current().input==page.feed;
    }
    private void audio(){
        listen.setText(monitor?"手元音 入":"手元音 切");
        if(!ready || gone)return;
        boolean live=current() && job.program;
        view.evaluateJavascript("window.vcGameAudio && vcGameAudio("+live+","+monitor+")",null);
    }
    private void toggle(){
        if(!ready || job==null || !available())return;
        if(current()){standby();update();return;}
        if(job.desk.route.current().kind!=HOLD)return;
        GameFeed next=new GameFeed(view,job.width,job.height,job.encoding.fps,job.program);
        next.title=gameName;page.feed=next;panel.showGame(next);audio();update();
    }
    void update(){
        if(player==null || page==null)return;
        boolean selected=current();
        if(!selected && page.feed!=null){page.feed.close();page.feed=null;audio();}
        boolean live=selected && job.desk.route.live()==GAME;
        send.setEnabled(ready && job!=null && job.live && !job.show.stopped);
        send.setText(!ready?"起動中…":job==null?"試し遊び":selected?"待機に戻す":"配信に映す");
        send.setTextColor(selected?Color.WHITE:BG);send.setBackgroundColor(selected?0xffb63843:MINT);
        status.setTextColor(live?MINT:0xffffd18a);
        if(chat!=null)chat.refresh();
        String label=job==null?"配信なし":live?"● ゲーム配信中":selected?"切替中":"待機映像を送信中";
        String meta=job==null?"":"　"+(job.mix.mic.sending()?"マイク入":"マイク切")+"　"+(job.program?"ゲーム音入":"ゲーム音切");
        String line=label+meta+"　"+page.item.name;
        if(!line.contentEquals(status.getText()))status.setText(line);
    }
    private void standby(){
        if(current() && !job.done && !job.show.stopped)panel.hideGame();
        if(page!=null && page.feed!=null){page.feed.close();page.feed=null;audio();}
    }
    void stop(){if(player!=null)dismiss();}
    void destroy(){dead=true;dismissMenu();dismiss();}
    private void dismiss(){
        Dialog old=player;
        if(old!=null){dispose();old.dismiss();}
    }
    private void dispose(){
        if(mixer!=null){mixer.close();mixer=null;}
        generation++;player=null;chat=null;standby();ready=false;
        if(host.avatar!=null)host.avatar.gamePad=null;
        if(view!=null){
            if(view.getParent() instanceof ViewGroup)((ViewGroup)view.getParent()).removeView(view);
            if(!gone){view.removeJavascriptInterface("GameData");view.removeJavascriptInterface("GameSound");view.stopLoading();}
            view.destroy();view=null;
        }
        if(store!=null){store.close();store=null;}
        page=null;
    }
}
