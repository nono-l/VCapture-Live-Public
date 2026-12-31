package online.vtuder.vcapture;

import android.app.*;
import android.content.*;
import android.graphics.Typeface;
import android.text.*;
import android.view.*;
import android.widget.*;
import java.text.SimpleDateFormat;
import java.util.*;
import online.vtuder.vcapture.RoomInbox.Entry;

/** The compact handle belongs to the protected control UI, never to the outgoing texture. */
final class RoomPanel {
    private static final int BG=0xff161c27,MINT=0xff82ebcf,AMBER=0xffffcf83,WHITE=0xfff4f7ff,MUTED=0xffb7c1d4;
    private final Activity host;
    private final ShowroomPortal portal;
    private final SharedPreferences prefs;
    private final Button handle,hide,site,caption;
    private final LinearLayout bar;
    private boolean fromGame;
    void showBar(boolean show){bar.setVisibility(show?View.VISIBLE:View.GONE);}
    void openFromGame(Broadcast current){
        if(current==null || current.done || !current.live || (window!=null && window.isShowing()))return;
        bind(current);filter=1;completed=false;fromGame=true;open();
    }
    private RoomInbox inbox=new RoomInbox();
    private Broadcast job;
    private int seen=-1;
    private RemoteTools.Title lastTitle;
    private boolean active;
    private AlertDialog window;
    private int filter;
    private boolean completed;
    private TextView heading,info,empty;
    private Button tab,pause,action,remote,trial,memoStop;
    private boolean standalone;
    private String testName="";
    private ListView list;
    private Rows rows;
    private final SimpleDateFormat clock=new SimpleDateFormat("HH:mm:ss",Locale.JAPAN);
    private static SharedPreferences store(Context c){return c.getSharedPreferences("room-reader",Context.MODE_PRIVATE);}
    static RoomInbox.Settings read(Context c){
        SharedPreferences p=store(c);
        return new RoomInbox.Settings(p.getString("room",""),p.getBoolean("on",false),
            p.getInt("display",RoomInbox.PICK),p.getBoolean("gifts",true),p.getBoolean("top",false));
    }
    RoomPanel(Activity a,LinearLayout page,ShowroomPortal portal){
        host=a;this.portal=portal;prefs=store(a);
        ListenerHistory.prepare(a,()->{if(window!=null && window.isShowing())draw();});
        if(portal!=null)portal.onRoom(this::settings);
        bar=row();page.addView(bar,-1,dp(40));
        handle=button("",v->open());
        PressHelp.bind(host,handle,"受信一覧");handle.setGravity(Gravity.CENTER_VERTICAL|Gravity.START);
        handle.setPadding(dp(9),0,dp(3),0);handle.setSingleLine();handle.setEllipsize(TextUtils.TruncateAt.END);
        bar.addView(handle,new LinearLayout.LayoutParams(0,-1,1));
        caption=button("テロップ",v->editCaption());
        bar.addView(caption,dp(75),-1);
        site=button("公式",v->portal.open(null));site.setTextColor(WHITE);
        bar.addView(site,dp(51),-1);
        hide=button("表示停止",v->{inbox.pause(!inbox.paused);draw();});hide.setTextColor(AMBER);
        bar.addView(hide,dp(72),-1);draw();
    }
    void bind(Broadcast b){
        if(b!=job){
            job=b;testName="";if(b!=null)inbox=b.inbox;
            completed=false;filter=0;seen=-1;
        }
        boolean live=job!=null && job.live && !job.done;
        if(window!=null && remote!=null && live){
            String label=job.remote!=null?"接続QR":"リモコン";
            if(!label.contentEquals(remote.getText()))remote.setText(label);
        }
        if(live && job.tools.title!=lastTitle){lastTitle=job.tools.title;seen=-1;}
        if(live!=active || seen!=inbox.revision){active=live;draw();}
    }
    void refresh(){draw();}
    private void draw(){
        seen=inbox.revision;
        caption.setText(job!=null && job.tools.title!=null?"テロップ●":"テロップ");
        caption.setVisibility(host instanceof StudioActivity && active && !job.pass?View.VISIBLE:View.GONE);
        boolean linked=job!=null && !job.done?job.linked:portal!=null && portal.retained();
        site.setVisibility(linked?View.VISIBLE:View.GONE);
        String label=active || inbox.hasItems()?inbox.counts():read(host).enabled?"SHOWROOM　コメント・ギフト　受信設定済み":"SHOWROOM　コメント・ギフト設定";
        if(active && !job.rehearsal && !inbox.settings.enabled)label="SHOWROOM　受信オフ・設定を開く";
        if(active && job.rehearsal && !inbox.hasItems())label="コメント・ギフト　テスト";
        if(inbox.testing())label="他ルーム受信テスト　"+inbox.counts();
        handle.setText("▴  "+label);handle.setContentDescription("コメントとギフトを開く　"+label);
        boolean visible=active && !job.pass && inbox.settings.mode!=RoomInbox.OFF && (job.rehearsal || inbox.settings.enabled);
        hide.setVisibility(visible?View.VISIBLE:View.GONE);hide.setText(inbox.paused?"表示再開":"表示停止");
        if(window==null || !window.isShowing())return;
        Entry projected=inbox.screen.comment;
        memoStop.setVisibility(projected!=null && projected.memo?View.VISIBLE:View.GONE);
        remote.setVisibility(active?View.VISIBLE:View.GONE);
        remote.setText(active && job.remote!=null?"接続QR":"リモコン");
        trial.setVisibility(standalone || (active && job.rehearsal)?View.VISIBLE:View.GONE);
        trial.setText(inbox.testing()?"受信テスト中　変更"+(standalone?"":"・終了"):"他ルーム受信テスト");
        heading.setText((completed?"対応済み一覧　／　":"")+inbox.counts());
        info.setText((inbox.testing()?"受信テスト　"+inbox.state+"　"+(testName.isEmpty()?inbox.probeRoom():testName+"　ID "+inbox.probeRoom()):active?inbox.state:job!=null&&!job.done?"配信準備中":inbox.hasItems()?"受信終了":"本番配信で受信開始")+
            (active && job.pass?"　無変換・合成不可":visible?inbox.paused?"　映像表示停止中":inbox.settings.mode==RoomInbox.AUTO?"　自動表示":"　選択表示":"　映像表示なし")+
            inbox.diagnostics());
        tab.setText(filter==4?"メモ一覧":completed?"未対応へ":"対応済みへ");
        pause.setVisibility(visible?View.VISIBLE:View.GONE);pause.setText(inbox.paused?"表示再開":"表示停止");
        action.setVisibility(standalone || (active && (job.rehearsal || inbox.settings.enabled))?View.VISIBLE:View.GONE);
        action.setText(active && job.rehearsal && !inbox.testing()?"見本追加":"再接続");
        rows.data=inbox.list(completed,filter);
        if(fromGame && filter!=4)Collections.reverse(rows.data);
        if(fromGame && host.getResources().getConfiguration().orientation==android.content.res.Configuration.ORIENTATION_LANDSCAPE){
            info.setVisibility(View.GONE);
        }else info.setVisibility(View.VISIBLE);
        tab.setVisibility(View.VISIBLE);

        empty.setText(filter==4?"入室通知または壇上の名前を取得すると表示します。\n壇上の時刻は最初に確認した時刻です。":"該当する項目はありません");
        if(filter==4){
            Collections.reverse(rows.data);
            heading.setText("リスナー履歴　"+rows.data.size()+"件　日本時間\n"+inbox.stageStatus());
        }
        rows.notifyDataSetChanged();
    }
    private int dp(int n){return Math.round(host.getResources().getDisplayMetrics().density*n);}
    private LinearLayout row(){LinearLayout r=new LinearLayout(host);r.setGravity(Gravity.CENTER_VERTICAL);return r;}
    private LinearLayout column(){LinearLayout r=new LinearLayout(host);r.setOrientation(LinearLayout.VERTICAL);return r;}
    private TextView text(String s,int color,int sp){
        TextView v=new TextView(host);v.setText(s);v.setTextSize(sp);v.setTextColor(color);v.setPadding(dp(5),dp(3),dp(5),dp(3));return v;
    }
    private Button button(String s,View.OnClickListener click){
        Button b=new Button(host);b.setText(s);b.setTextSize(12);b.setAllCaps(false);b.setTextColor(MINT);
        b.setBackgroundColor(0xff23313e);b.setPadding(0,0,0,0);b.setOnClickListener(click);
        if(s.equals("表示停止"))PressHelp.bind(host,b,()->inbox.paused?"表示再開":"表示停止");
        else if(s.equals("対応済みへ"))PressHelp.bind(host,b,()->completed?"未対応へ":"対応済みへ");
        else PressHelp.bind(host,b,s);
        return b;
    }
    private Button add(LinearLayout bar,String s,View.OnClickListener click){
        Button b=button(s,click);LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,-1,1);
        lp.setMargins(1,1,1,1);bar.addView(b,lp);return b;
    }
    private void note(String s){Toast.makeText(host,s,Toast.LENGTH_SHORT).show();}
    private void secure(AlertDialog dialog){
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.show();
    }
    static void probe(Activity host){
        RoomPanel panel=new RoomPanel(host,new LinearLayout(host),null);
        panel.standalone=true;
        panel.inbox.images=new GiftImages<android.graphics.Bitmap>(new java.io.File(host.getCacheDir(),"showroom-gifts"),
            GiftBitmap::decode,panel.inbox::imageReady,GiftImages::download);
        panel.inbox.start(new RoomInbox.Settings("",false,RoomInbox.OFF,false,false),true,false);
        panel.probeDialog();
    }
    private void probeDialog(){
        final RoomInbox target=inbox;
        LinearLayout box=column();box.setPadding(dp(18),dp(10),dp(18),dp(10));
        Button browse=button("配信中のルームをブラウザで選ぶ　›",null);
        browse.setBackgroundColor(0xff225c51);browse.setTextSize(15);box.addView(browse,-1,dp(54));
        box.addView(text("配信中の一覧から選んで受信できます。本番ルームの設定は変わりません。",WHITE,14));
        box.addView(text("URL・数字IDを直接指定する場合",MUTED,12));
        EditText input=new EditText(host);input.setSingleLine();input.setHint("https://www.showroom-live.com/r/…");
        input.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);
        input.setSaveEnabled(false);input.setText(target.probeRoom());box.addView(input);
        box.addView(text("接続後に届いたコメントとギフトを表示します。公式アプリ等で実際に投げた有料ギフトは通常どおり消費されます。切替・終了でテスト一覧は消えます。",AMBER,13));
        if(!standalone)box.addView(text("リモコンやWi-Fi視聴中の端末にも、表示した内容が見えます。",MUTED,13));
        ScrollView sc=new ScrollView(host);sc.addView(box);
        AlertDialog.Builder builder=new AlertDialog.Builder(host).setTitle("他ルーム受信テスト").setView(sc)
            .setNegativeButton("戻る",null).setPositiveButton("受信開始",null);
        if(!standalone && target.testing())builder.setNeutralButton("受信終了",(d,i)->{
            if(target==inbox){target.trial("");filterReset();draw();}
        });
        AlertDialog dlg=builder.create();
        dlg.setOnDismissListener(d->{if(standalone && window==null)target.close();});
        secure(dlg);
        dlg.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN);
        box.setFocusableInTouchMode(true);box.requestFocus();
        RoomPicker.Selection start=(room,name)->{
            if(!dlg.isShowing())return;
            if(target!=inbox || !target.trial(room)){dlg.dismiss();return;}
            testName=name;
            if(standalone && window==null){
                open();
                final AlertDialog bound=window;
                heading.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener(){
                    public void onViewAttachedToWindow(View v){}
                    public void onViewDetachedFromWindow(View v){target.close();}
                });
                heading.post(new Runnable(){public void run(){
                    if(window!=bound || !bound.isShowing() || host.isDestroyed() || host.isFinishing()){target.close();return;}
                    if(seen!=target.revision)draw();
                    heading.postDelayed(this,400);
                }});
            }
            filterReset();draw();dlg.dismiss();
        };
        browse.setOnClickListener(v->new RoomPicker(host,start).show());
        dlg.getButton(-1).setOnClickListener(v->{
            String room=RoomInbox.normalize(input.getText().toString());
            if(room.isEmpty()){input.setError("公開ルームのURLまたは数字IDを確認してください");return;}
            start.choose(room,"");
        });
    }
    private void filterReset(){
        completed=false;
        if(list!=null)list.setSelection(0);
    }
    private void open(){
        if(!standalone && !active && !inbox.hasItems()){settings();return;}
        LinearLayout box=column();box.setBackgroundColor(BG);box.setPadding(dp(8),dp(6),dp(8),dp(6));
        LinearLayout tools=row();box.addView(tools,-1,dp(42));
        if(!standalone)add(tools,"設定",v->settings());
        remote=add(tools,"リモコン",v->{if(active)LanUi.remote(host,job);});
        remote.setTextColor(WHITE);remote.setBackgroundColor(0xff256459);
        action=add(tools,"",v->{if(standalone || active){
            if(!standalone && job.rehearsal && !inbox.testing())inbox.sample();else inbox.restart();draw();
        }});
        pause=add(tools,"",v->{inbox.pause(!inbox.paused);draw();});pause.setTextColor(AMBER);
        PressHelp.bind(host,pause,()->inbox.paused?"表示再開":"表示停止");
        PressHelp.bind(host,action,()->!standalone && active && job!=null && job.rehearsal && !inbox.testing()?"見本追加":"再接続");
        add(tools,standalone?"受信終了":"しまう ▼",v->window.dismiss());
        trial=button("他ルーム受信テスト",v->probeDialog());box.addView(trial,-1,dp(40));
        memoStop=button("メモを隠す",v->{inbox.hideMemo();draw();});
        memoStop.setTextColor(AMBER);memoStop.setVisibility(View.GONE);box.addView(memoStop,-1,dp(40));
        LinearLayout stats=row();box.addView(stats,-1,-2);
        heading=text("",WHITE,13);stats.addView(heading,new LinearLayout.LayoutParams(0,-2,1));
        if(host instanceof StudioActivity && ((StudioActivity)host).avatar!=null){
            Button link=button("リグ連動",v->((StudioActivity)host).avatar.links());
            stats.addView(link,dp(74),dp(44));
        }
        Button events=button("全イベント ›",v->new EventMonitor(host,inbox).open());
        events.setTextColor(MINT);stats.addView(events,dp(106),dp(44));
        info=text("",MUTED,11);box.addView(info);info.setMaxLines(3);
        PressHelp.bind(host,info,"受信状況");
        info.setOnClickListener(v->new AlertDialog.Builder(host).setTitle("受信状況")
            .setMessage(inbox.state+inbox.diagnostics()+"\n\n"+inbox.giftInfo()+"\nJSON は受信メッセージ、一覧はギフト一覧から補った項目です。\n\n「本人」は公式応答にルーム主の情報がある場合に表示します。種類は受信したイベント番号と件数です。")
            .setPositiveButton("閉じる",null).show());
        LinearLayout filters=row();box.addView(filters,-1,dp(40));
        String[] labels={"すべて","コメント","ギフト","イベント","リスナー"};
        Button[] options=new Button[labels.length];
        for(int i=0;i<labels.length;i++){
            int n=i;
            options[i]=add(filters,labels[i],v->{
                filter=n;if(n==4)completed=false;for(int k=0;k<options.length;k++)options[k].setBackgroundColor(filter==k?0xff256459:0xff23313e);
                draw();list.setSelection(0);
            });
            if(filter==i)options[i].setBackgroundColor(0xff256459);
        }
        tab=add(filters,"対応済みへ",v->{if(filter==4){memos().people();return;}completed=!completed;draw();list.setSelection(0);});tab.setTextColor(AMBER);
        tab.setOnLongClickListener(v->{note(filter==4?"呼び名・メモ・これまでの枠の履歴を開きます":"対応済みと未対応の一覧を切り替えます");return true;});
        for(int i=0;i<filters.getChildCount();i++){
            Button b=(Button)filters.getChildAt(i);
            b.setMinWidth(0);b.setMinimumWidth(0);b.setMaxLines(1);
            b.setAutoSizeTextTypeUniformWithConfiguration(8,12,1,android.util.TypedValue.COMPLEX_UNIT_SP);
            if(i==1 || i>=3)((LinearLayout.LayoutParams)b.getLayoutParams()).weight=i==5?1.6f:1.3f;
        }
        list=new ListView(host);rows=new Rows();list.setAdapter(rows);
        box.addView(list,new LinearLayout.LayoutParams(-1,0,1));
        empty=text("該当する項目はありません",MUTED,14);empty.setGravity(Gravity.CENTER);
        box.addView(empty,new LinearLayout.LayoutParams(-1,0,1));list.setEmptyView(empty);
        window=new AlertDialog.Builder(host).setView(box).create();
        window.setOnDismissListener(d->{if(standalone)inbox.close();fromGame=false;window=null;list=null;rows=null;});
        secure(window);
        Window w=window.getWindow();w.setGravity(Gravity.BOTTOM);
        w.setLayout(-1,(int)(host.getResources().getDisplayMetrics().heightPixels*(fromGame?.98f:.87f)));
        draw();
    }
    private ListenerMemo memos(){return new ListenerMemo(host,inbox,window,this::draw);}
    private void memoButton(LinearLayout row,Entry e){
        if(e.uid.isEmpty())return;
        Button b=button("メモ",v->memos().edit(e.uid,e.event?e.text:e.name));
        b.setTextColor(ListenerNames.get(e.uid).empty()?MUTED:AMBER);
        b.setContentDescription("呼び名・メモ・枠ごとの履歴");
        row.addView(b,dp(48),dp(42));
    }
    private final class Rows extends BaseAdapter {
        List<Entry> data=Collections.emptyList();
        public int getCount(){return data.size();}
        public Entry getItem(int position){return data.get(position);}
        public long getItemId(int position){return position;}
        public View getView(int i,View old,ViewGroup parent){
            Entry e=data.get(i);boolean done=completed;
            LinearLayout item=column();item.setPadding(0,dp(5),0,dp(6));item.setBackgroundColor(i%2==0?0xff1d2635:BG);
            if(filter==4){
                TextView stamp=text(RoomInbox.visitClock(e)+"　"+ListenerNames.label(e),MINT,15);
                stamp.setTypeface(Typeface.DEFAULT_BOLD);
                LinearLayout head=row();item.addView(head,-1,-2);
                head.addView(stamp,new LinearLayout.LayoutParams(0,-2,1));
                memoButton(head,e);
                if(!standalone && active){
                    boolean showing=inbox.screen.comment==e;
                    Button project=button(showing?"隠す":"映す",v->{
                        if(!inbox.available()){
                            note(inbox.paused?"「表示再開」を押してください":job!=null && job.pass?"無変換では映像を合成できません":"設定で受信と「選んで映す」を確認してください");
                        }else if(!(showing?inbox.hide(e):inbox.showVisit(e)))note("最新の履歴を選んでください");
                        draw();
                    });
                    project.setTextColor(showing?AMBER:inbox.available()?MINT:MUTED);
                    PressHelp.bind(host,project,"リスナーを映す");
                    head.addView(project,dp(64),dp(44));
                }
                item.addView(text(e.text,WHITE,16));return item;
            }
            LinearLayout line=row();item.addView(line,-1,dp(42));
            TextView name=text((e.gift?"◆ ":"")+ListenerNames.label(e),e.gift?AMBER:MINT,14);name.setTypeface(Typeface.DEFAULT_BOLD);
            name.setMaxLines(2);name.setEllipsize(TextUtils.TruncateAt.END);
            line.addView(name,new LinearLayout.LayoutParams(0,-1,1));
            memoButton(line,e);
            if(!done && inbox.available() && (!e.gift || inbox.settings.gifts)){
                Button view=button("映す",v->{if(!inbox.show(e))note("最新の項目を選んでください");draw();});
                if(inbox.screen.comment==e || inbox.screen.gift==e)view.setText("表示中");
                line.addView(view,dp(58),-1);
            }
            Button mark=button(done?"戻す":"済 ✓",v->{inbox.mark(e,!done);draw();});
            mark.setBackgroundColor(0xff28635b);mark.setTextColor(WHITE);line.addView(mark,dp(60),-1);
            LinearLayout detail=row();item.addView(detail,-1,-2);
            if(e.gift && !e.image.isEmpty() && inbox.images!=null){
                ImageView thumb=new ImageView(host);
                thumb.setScaleType(ImageView.ScaleType.FIT_CENTER);
                thumb.setPadding(dp(4),dp(4),dp(4),dp(4));
                thumb.setImageBitmap((android.graphics.Bitmap)inbox.images.lookup(e.image));
                thumb.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
                detail.addView(thumb,dp(56),dp(56));
            }
            detail.addView(text(e.details(),WHITE,15),new LinearLayout.LayoutParams(0,-2,1));
            item.addView(text(clock.format(new Date(e.time)),MUTED,11));
            return item;
        }
    }
    private CheckBox check(LinearLayout box,String label,boolean value){
        CheckBox c=new CheckBox(host);c.setText(label);c.setChecked(value);c.setTextColor(WHITE);box.addView(c);return c;
    }
    private void editCaption(){
        final Broadcast target=job;
        if(target==null || target.done || !target.live || target.pass)return;
        RemoteTools.Title last=target.tools.title;
        LinearLayout box=column();box.setPadding(dp(16),dp(8),dp(16),dp(8));
        box.addView(text("映像に最大3行を表示。入力中の文字は「反映」を押すまで映りません。切替後も表示を続けます。",MUTED,13));
        EditText field=new EditText(host);
        field.setHint("視聴者へのお知らせ");field.setMinLines(2);field.setMaxLines(3);
        field.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        field.setSaveEnabled(false);field.setFilters(new InputFilter[]{new InputFilter.LengthFilter(90)});
        if(last!=null)field.setText(last.text);
        box.addView(field);
        CheckBox upper=check(box,"上に表示",last!=null && last.top);
        CheckBox large=check(box,"文字を大きくする",last!=null && last.large);
        ScrollView sc=new ScrollView(host);sc.addView(box);
        AlertDialog dlg=new AlertDialog.Builder(host).setTitle("配信テロップ").setView(sc)
            .setNegativeButton("戻る",null).setNeutralButton("非表示",(d,i)->{
                if(job==target && !target.done)target.tools.set(null);
                caption.setText("テロップ");
            }).setPositiveButton("反映",null).create();
        secure(dlg);
        PressHelp.bind(host,dlg.getButton(-1),"反映");
        PressHelp.bind(host,dlg.getButton(-3),"非表示");
        dlg.getButton(-1).setOnClickListener(v->{
            if(job!=target || target.done || target.show.stopped){dlg.dismiss();return;}
            String s=field.getText().toString().trim();
            if(s.isEmpty()){field.setError("表示する文を入力してください");return;}
            if(s.split("\n",-1).length>3){field.setError("改行は2回までです");return;}
            target.tools.set(new RemoteTools.Title(s,upper.isChecked(),large.isChecked()));
            caption.setText("テロップ●");dlg.dismiss();note("テロップを反映しました");
        });
    }
    private void settings(){settings(null);}
    private void settings(String suggested){
        RoomInbox.Settings s=read(host);
        LinearLayout box=column();box.setPadding(dp(16),dp(6),dp(16),dp(8));
        box.addView(text("自分の公開ルーム URL または数字 ID",MINT,14));
        EditText input=new EditText(host);input.setSingleLine(true);input.setTextSize(15);input.setText(suggested==null?s.room:suggested);
        input.setHint("https://www.showroom-live.com/r/…");input.setSaveEnabled(false);
        input.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        input.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        box.addView(input);
        TextView review=text("候補が自分のルームか確認して「保存」を押してください。"+(s.room.isEmpty()?"":
            "\n登録中　"+s.room+"\n受信先を変えるとコメント・ギフトの一覧が消えます。"),AMBER,13);
        review.setVisibility(suggested==null?View.GONE:View.VISIBLE);box.addView(review);
        Button detect=button("公式画面からルームを自動取得",null);
        if(suggested==null)box.addView(detect,-1,dp(43));
        CheckBox enabled=check(box,"本番配信中に受信する",s.enabled || (s.room.isEmpty() && !(active && job.rehearsal)));
        box.addView(text("映像に重ねる内容",MINT,14));
        RadioGroup group=new RadioGroup(host);box.addView(group);
        String[] names={"重ねない（手元だけ）","選んで「映す」／ 10秒","自動で最新を表示 ／ 10秒"};
        for(int i=0;i<3;i++){RadioButton b=new RadioButton(host);b.setId(10+i);b.setText(names[i]);group.addView(b);}
        group.check(s.mode+10);
        CheckBox gifts=check(box,"ギフトも映す（画像・名前・送り主・個数・金額）",s.gifts);
        CheckBox top=check(box,"上に表示（通常は下・テロップ優先）",s.top);
        Button notebooks=button("リスナーメモ一覧を開く",null);box.addView(notebooks,-1,dp(44));
        SharedPreferences opts=host.getSharedPreferences(ListenerHistory.OPTIONS,0);
        CheckBox record=check(box,"本番のリスナー履歴を端末に記録",opts.getBoolean("record",true));
        box.addView(text("IDごとに枠・入室通知・壇上初確認・コメント本文・ギフトを保存します。「リスナー」→「メモ一覧」で確認・削除できます。オフにしても保存済みの履歴は残ります。",MUTED,12));
        box.addView(text("自動では受信した内容がすぐ視聴者に見えます。無変換では映像に合成できません。受信には配信キー不要。URL は共有用の追加情報を除いて保存します。",MUTED,12));
        box.addView(text("同じ人・同じギフトは合算します。「済」で未対応分を消し、次から差分を表示。「対応済みへ」で戻せます。一覧の point を1個の SG 相当額として扱います。無料ギフトと価格不明は別に表示します。",MUTED,12));
        box.addView(text("「リスナー」には入室通知と壇上APIで初めて確認した名前が並びます。壇上の時刻は確認時刻です。履歴から「映す」を押すとその行の本文が約10秒間表示されます。壇上の名前は自動表示されません。",MUTED,12));
        box.addView(text("「イベント」に初訪問などの通知文を表示します。自動表示ではコメントと同様に配信に映ります。リハーサルと Wi-Fi テストの「見本追加」で試せます。ルーム変更で一覧は消えます。",MUTED,12));
        ScrollView sc=new ScrollView(host);sc.addView(box);
        AlertDialog dlg=new AlertDialog.Builder(host).setTitle("SHOWROOM  コメント・ギフト").setView(sc)
            .setNegativeButton("戻る",null).setPositiveButton("保存",null).create();
        secure(dlg);
        notebooks.setOnClickListener(v->new ListenerMemo(host,inbox,dlg,this::draw).people());
        detect.setOnClickListener(v->{
            if(job!=null && !job.done && job.rehearsal){note("テスト終了後に公式画面を開いてください");return;}
            portal.chooseRoom(candidate->{
                if(!dlg.isShowing())return;
                input.setText(candidate);input.setSelection(candidate.length());input.setError(null);
                review.setVisibility(View.VISIBLE);sc.scrollTo(0,0);
            });
        });
        dlg.getButton(-1).setOnClickListener(v->{
            String raw=input.getText().toString().trim(),room=RoomInbox.normalize(raw);
            if(room.isEmpty() && (!raw.isEmpty() || enabled.isChecked())){
                input.setError("自分のルーム URL か数字 ID を入力。テストだけなら受信のチェックを外します。");input.requestFocus();return;
            }
            opts.edit().putBoolean("record",record.isChecked()).apply();
            prefs.edit().putString("room",room).putBoolean("on",enabled.isChecked()).putInt("display",group.getCheckedRadioButtonId()-10)
                .putBoolean("top",top.isChecked()).putBoolean("gifts",gifts.isChecked()).apply();
            if(active)inbox.apply(read(host));
            dlg.dismiss();draw();note("設定を保存しました");
        });
    }
}
