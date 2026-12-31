package online.vtuder.vcapture;

import android.app.*;
import android.text.*;
import android.view.*;
import android.widget.*;
import online.vtuder.vcapture.ListenerHistory.Row;

/** The only path from a private record to a live frame is the editable confirmation below. */
final class ListenerMemo {
    private final Activity host;
    private final RoomInbox inbox;
    private final Runnable refresh;
    private final AlertDialog parent;
    ListenerMemo(Activity a,RoomInbox b,AlertDialog owner,Runnable changed){
        host=a;inbox=b;parent=owner;refresh=changed;
    }
    private boolean valid(){return !host.isFinishing() && !host.isDestroyed() && parent!=null && parent.isShowing();}
    private int dp(int n){return Math.round(n*host.getResources().getDisplayMetrics().density);}
    private void message(String text){if(valid())Toast.makeText(host,text,Toast.LENGTH_SHORT).show();}
    private AlertDialog open(AlertDialog.Builder b){
        AlertDialog d=b.create();d.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);d.show();return d;
    }
    private LinearLayout body(){
        LinearLayout g=new LinearLayout(host);g.setOrientation(LinearLayout.VERTICAL);
        g.setPadding(dp(18),dp(6),dp(18),dp(8));return g;
    }
    private ScrollView scroll(View content){ScrollView sc=new ScrollView(host);sc.addView(content);return sc;}
    private TextView label(LinearLayout g,String s){
        TextView t=new TextView(host);t.setText(s);t.setTextColor(0xffa2ebda);t.setTextSize(14);t.setPadding(0,dp(5),0,dp(4));g.addView(t);return t;
    }
    private Button action(LinearLayout g,String text,Runnable run){
        Button b=new Button(host);b.setAllCaps(false);b.setText(text);b.setTextSize(14);
        b.setOnClickListener(v->run.run());g.addView(b,-1,-2);return b;
    }
    private EditText field(LinearLayout g,String value,String hint,int max,boolean single){
        EditText f=new EditText(host);f.setTextSize(16);
        f.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS|(single?0:InputType.TYPE_TEXT_FLAG_MULTI_LINE));
        f.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        f.setSingleLine(single);if(max>0)f.setMaxLines(single?1:5);f.setSaveEnabled(false);
        f.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        if(max>0)f.setFilters(new InputFilter[]{new InputFilter.LengthFilter(max)});
        f.setText(value);f.setHint(hint);
        g.addView(f);return f;
    }
    void people(){page("",0,"",0,"");}
    void edit(String uid,String source){
        if(uid.isEmpty() || !valid())return;
        if(!ListenerNames.ready){message("メモを読み込み中です。少し待ってお試しください");ListenerHistory.prepare(host,refresh);return;}
        ListenerNames.Profile profile=ListenerNames.get(uid);
        boolean demo=uid.startsWith("demo");
        LinearLayout g=body();
        label(g,source+"\n"+(demo?"見本専用":("SHOWROOM ID  "+uid)));
        label(g,"空欄で保存すると消せます。メモは「配信に映す」を押すまで映りません。");
        EditText alias=field(g,profile.alias,"自分用の呼び名（32文字まで）",32,true);
        CheckBox publish=new CheckBox(host);
        publish.setText("配信画面の表示もこの呼び名にする");publish.setTextSize(14);
        publish.setChecked(profile.onAir);g.addView(publish,-1,-2);
        label(g,"オンで保存すると、コメント・ギフトの名前と入室通知の名前を呼び名に置き換えます。コメント本文や自由メモ内の名前はそのままです。");
        EditText note=field(g,profile.note,"自由メモ（300文字まで）",300,false);
        if(!demo)action(g,"枠ごとの履歴を見る",()->page(uid,0,"",0,source));
        action(g,"メモの配信プレビュー",()->preview(note.getText().toString()));
        if(!demo)action(g,"この人の受信履歴を削除",()->open(new AlertDialog.Builder(host)
            .setTitle("この人の全枠の履歴を削除しますか？").setMessage("呼び名と自由メモは残ります。受信一覧は変わりません。")
            .setNegativeButton("戻る",null).setPositiveButton("履歴を削除",(d,i)->
                ListenerHistory.erase(host,uid,ok->message(ok?"履歴を削除しました":"削除できませんでした"))))).setTextColor(0xffffad92);
        AlertDialog dlg=open(new AlertDialog.Builder(host).setTitle("リスナーメモ").setView(scroll(g))
            .setPositiveButton("保存",null).setNegativeButton("戻る",null));
        Button save=dlg.getButton(-1);
        save.setOnClickListener(v->{
            String nick=RoomInbox.clean(alias.getText().toString(),32);
            if(publish.isChecked() && nick.isEmpty()){
                alias.setError("配信に使う呼び名を入力するか、チェックを外してください");alias.requestFocus();return;
            }
            ListenerNames.Profile next=new ListenerNames.Profile(nick,note.getText().toString().trim(),publish.isChecked());
            save.setEnabled(false);
            ListenerHistory.save(host,uid,next,ok->{
                if(!valid())return;
                if(!ok){save.setEnabled(true);message("保存できませんでした");return;}
                dlg.dismiss();refresh.run();message(next.onAir?"保存しました。配信では呼び名を使います":"保存しました");
            });
        });
    }
    private void page(String uid,long frame,String room,int offset,String who){
        boolean people=uid.isEmpty(),frames=!people && frame==0;
        String title=people?"リスナーメモ一覧":frames?"枠の履歴 ｜ 日本時間":"受信明細 ｜ 日本時間";
        LinearLayout g=body();
        if(!people)label(g,who);
        if(ListenerHistory.failed())label(g,"保存できなかった履歴があります。端末の空き容量をご確認ください。");
        TextView status=label(g,"履歴を読み込んでいます…");
        AlertDialog dlg=open(new AlertDialog.Builder(host).setTitle(title).setView(scroll(g)).setNegativeButton("戻る",null));
        ListenerHistory.read(host,uid,frame,room,offset,rows->{
            if(!valid() || !dlg.isShowing())return;
            if(rows==null){status.setText("履歴を読み込めませんでした");return;}
            if(rows.isEmpty()){status.setText("記録はありません。本番の受信開始後から記録されます。");return;}
            status.setText(people?"呼び名または名前を選んで編集":frames?"枠を選ぶと明細を確認できます。時刻はアプリの配信開始時刻です。":"項目を選ぶと配信用の文面を確認できます。");
            int size=ListenerHistory.pageSize();
            for(int i=0;i<Math.min(rows.size(),size);i++){
                Row r=rows.get(i);
                if(people){
                    String alias=ListenerNames.get(r.uid).alias;
                    action(g,(alias.isEmpty()?"":"【"+alias+"】 ")+r.label+"\n"+(r.uid.startsWith("demo")?"見本":"ID "+r.uid),()->{
                        dlg.dismiss();edit(r.uid,r.label);
                    });
                }else if(frames){
                    action(g,r.label,()->open(new AlertDialog.Builder(host).setTitle("枠の記録").setMessage(r.label)
                        .setNegativeButton("戻る",null).setNeutralButton("明細",(d,n)->page(uid,r.frame,r.room,0,who))
                        .setPositiveButton("配信プレビュー",(d,n)->preview(r.share))));
                }else action(g,r.label,()->preview(r.share));
            }
            if(offset>0)action(g,"前の50件",()->{dlg.dismiss();page(uid,frame,room,offset-size,who);});
            if(rows.size()>size)action(g,"次の50件",()->{dlg.dismiss();page(uid,frame,room,offset+size,who);});
        });
    }
    private void preview(String source){
        if(!valid())return;
        LinearLayout g=body();
        label(g,"下の文だけを映します。名前は自動で付きません。枠に収まらない文は最後まで自動で上に流れます。公開してよい内容に編集してください。");
        EditText f=field(g,source,"映したい文章を入力",0,false);
        if(!inbox.available())label(g,"表示するには、合成できる配信で「選んで映す」か「自動で最新を表示」を有効にし、表示停止を解除してください。");
        AlertDialog d=open(new AlertDialog.Builder(host).setTitle("配信プレビュー").setView(scroll(g))
            .setNegativeButton("戻る",null).setPositiveButton("配信に映す",null));
        Button send=d.getButton(-1);send.setEnabled(inbox.available());
        send.setOnClickListener(v->{
            String s=f.getText().toString().trim();
            if(s.isEmpty()){f.setError("映したい文章を入力してください");return;}
            if(!valid() || !inbox.showMemo(s)){message("配信状態と表示設定を確認してください");return;}
            d.dismiss();refresh.run();message("メモを映しました");
        });
    }
}
