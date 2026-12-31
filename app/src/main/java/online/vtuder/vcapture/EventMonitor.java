package online.vtuder.vcapture;

import android.app.*;
import android.content.*;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.text.TextUtils;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.text.SimpleDateFormat;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

/** Local-only monitor. Its filters never change the broadcast queue or remote. */
final class EventMonitor {
    private static final int BG=0xff101923, PANEL=0xff213043, ACTIVE=0xff215449,
        WHITE=0xfff3f7fd, MUTED=0xffb1bfd2, MINT=0xff94efd9, GOLD=0xffffcf82;
    private static final AtomicBoolean writing=new AtomicBoolean();
    private final Activity host;
    private final RoomInbox inbox;
    private final RoomEvents events;
    private final SimpleDateFormat clock=new SimpleDateFormat("HH:mm:ss.SSS",Locale.JAPAN);
    private final Set<String> types=new LinkedHashSet<>();
    private boolean frozen,unknownOnly;
    private AlertDialog window;
    private ListView list;
    private LinearLayout root;
    private final Rows adapter=new Rows();
    private TextView summary,empty;
    private Button all,unknown,pick,pause,save;
    private RoomEvents.Snapshot view;
    private List<RoomEvents.Row> rows=Collections.emptyList();

    EventMonitor(Activity host,RoomInbox inbox){this.host=host;this.inbox=inbox;events=inbox.monitor;}
    private boolean valid(){return !host.isFinishing()&&!host.isDestroyed();}
    private int dp(int n){return Math.round(n*host.getResources().getDisplayMetrics().density);}
    private LinearLayout line(boolean vertical){
        LinearLayout v=new LinearLayout(host);v.setOrientation(vertical?LinearLayout.VERTICAL:LinearLayout.HORIZONTAL);
        v.setGravity(Gravity.CENTER_VERTICAL);return v;
    }
    private TextView text(String value,int size,int color){
        TextView v=new TextView(host);v.setText(value);v.setTextColor(color);v.setTextSize(size);v.setSaveEnabled(false);return v;
    }
    private void flex(LinearLayout bar,View v,float weight){
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-1,weight);p.setMargins(dp(2),dp(2),dp(2),dp(2));bar.addView(v,p);
    }
    private Button button(LinearLayout bar,String name,float weight,View.OnClickListener click){
        Button b=new Button(host);b.setAllCaps(false);b.setText(name);b.setTextSize(13);b.setTextColor(MINT);
        b.setBackgroundColor(PANEL);b.setPadding(0,0,0,0);b.setOnClickListener(click);flex(bar,b,weight);
        if(name.equals("表示を固定"))PressHelp.bind(host,b,()->frozen?"最新に戻る":"表示を固定");
        else PressHelp.bind(host,b,name);
        return b;
    }
    private void secure(AlertDialog d){d.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);d.show();}
    private void notice(String msg){Toast.makeText(host.getApplicationContext(),msg,Toast.LENGTH_LONG).show();}
    void open(){
        root=line(true);root.setBackgroundColor(BG);root.setPadding(dp(10),dp(6),dp(10),dp(10));
        LinearLayout header=line(false);root.addView(header,-1,dp(48));
        TextView title=text("全イベント受信モニター",16,WHITE);title.setTypeface(Typeface.DEFAULT_BOLD);
        flex(header,title,3.5f);button(header,"閉じる",1,v->window.dismiss());
        LinearLayout filter=line(false);root.addView(filter,-1,dp(48));
        all=button(filter,"すべて",1,v->filter(false,Collections.emptySet()));
        unknown=button(filter,"未対応のみ",1.3f,v->filter(true,Collections.emptySet()));
        pick=button(filter,"t を選択",1.45f,v->choose());
        summary=text("",12,MUTED);summary.setPadding(dp(4),dp(6),dp(4),dp(6));summary.setMaxLines(3);
        summary.setEllipsize(TextUtils.TruncateAt.END);root.addView(summary,-1,-2);
        list=new ListView(host);list.setAdapter(adapter);list.setSaveEnabled(false);
        list.setOnItemClickListener((p,v,i,id)->detail((RoomEvents.Row)v.getTag()));
        list.setOnScrollListener(new AbsListView.OnScrollListener(){
            public void onScroll(AbsListView v,int first,int count,int total){}
            public void onScrollStateChanged(AbsListView v,int state){
                if(state==SCROLL_STATE_TOUCH_SCROLL && !frozen){frozen=true;status();}
            }
        });
        FrameLayout body=new FrameLayout(host);root.addView(body,new LinearLayout.LayoutParams(-1,0,1));
        body.addView(list,-1,-1);
        empty=text("",14,MUTED);empty.setGravity(Gravity.CENTER);body.addView(empty,-1,-1);list.setEmptyView(empty);
        TextView tip=text("行をタップで受信JSONを確認。スクロール中は表示だけを止めます。",12,MUTED);
        tip.setPadding(dp(3),dp(5),dp(3),dp(5));root.addView(tip,-1,-2);
        LinearLayout controls=line(false);root.addView(controls,-1,dp(50));
        pause=button(controls,"表示を固定",1.2f,v->{
            frozen=!frozen;if(!frozen){view=events.snapshot();render();}else status();
        });
        save=button(controls,"解析ZIPを保存",1.6f,v->export());save.setBackgroundColor(ACTIVE);
        button(controls,"消去",.75f,v->clear()).setTextColor(GOLD);
        window=new AlertDialog.Builder(host).setView(root).create();
        window.setOnDismissListener(d->{root.removeCallbacks(tick);view=null;rows=Collections.emptyList();});
        secure(window);window.getWindow().setLayout(-1,-1);
        view=events.snapshot();render();root.postDelayed(tick,400);
    }
    private final Runnable tick=new Runnable(){
        public void run(){
            if(!valid() || !window.isShowing() || view==null)return;
            if(!frozen && events.revision()!=view.version){view=events.snapshot();render();}
            else status();
            root.postDelayed(this,500);
        }
    };
    private void filter(boolean only,Set<String> selected){
        unknownOnly=only;types.clear();types.addAll(selected);render();
    }
    private void render(){
        rows=view.select(types,unknownOnly);adapter.notifyDataSetChanged();list.setSelection(0);
        all.setBackgroundColor(!unknownOnly&&types.isEmpty()?ACTIVE:PANEL);
        unknown.setBackgroundColor(unknownOnly?ACTIVE:PANEL);
        pick.setBackgroundColor(!types.isEmpty()?ACTIVE:PANEL);
        pick.setText(types.isEmpty()?"t を選択":"t 選択中 "+types.size());
        status();
    }
    private void status(){
        String label=types.isEmpty()?(unknownOnly?"未対応のみ":"すべて"):"t = "+TextUtils.join(", ",types);
        long lost=view.received-view.all.size();
        String state=frozen?"表示固定中"+(events.revision()!=view.version?"・新着あり":""):inbox.state;
        summary.setText(state+"　表示 "+rows.size()+" / 保持 "+view.all.size()+" 件"+(lost>0?"　上限で "+lost+" 件削除":"")+"\n"+label);
        pause.setText(frozen?"最新に戻る":"表示を固定");
        empty.setText(view.all.isEmpty()?(frozen?"最新に戻ると新着を確認できます":"イベント待ち\n公開ルームの受信中に届いた通知が並びます。\n見本追加は対象外です。"):"該当するイベントはありません");
        save.setEnabled(!view.all.isEmpty()&&!writing.get());save.setAlpha(save.isEnabled()?1f:.5f);
    }
    private void choose(){
        Map<String,Integer> counts=view.counts();
        for(String k:types)counts.putIfAbsent(k,0);
        if(counts.isEmpty()){notice("イベントを受信すると種類を選べます");return;}
        List<String> keys=new ArrayList<>(counts.keySet());
        String[] names=new String[keys.size()];boolean[] checked=new boolean[keys.size()];
        for(int i=0;i<names.length;i++){
            String t=keys.get(i);names[i]=RoomEvents.label(t)+"  ("+counts.get(t)+")";checked[i]=types.contains(t);
        }
        AlertDialog d=new AlertDialog.Builder(host).setTitle("t を選択（複数可）")
            .setMultiChoiceItems(names,checked,(w,i,on)->checked[i]=on)
            .setNegativeButton("戻る",null).setNeutralButton("すべて",(w,i)->filter(false,Collections.emptySet()))
            .setPositiveButton("適用",(w,i)->{
                Set<String> result=new LinkedHashSet<>();
                for(int n=0;n<checked.length;n++)if(checked[n])result.add(keys.get(n));
                filter(false,result);
            }).create();
        secure(d);
    }
    private void detail(RoomEvents.Row r){
        if(r==null)return;
        ScrollView scroll=new ScrollView(host);
        TextView raw=text(clock.format(new Date(r.at))+"　#"+r.id+"\n端末内のみ・共有用ZIPでは値を伏せます\n\n"+(r.message.isEmpty()?"":r.message+"\n\n")+r.raw+view.nearby(r),14,WHITE);
        raw.setTypeface(Typeface.MONOSPACE);raw.setPadding(dp(14),dp(12),dp(14),dp(20));
        raw.setTextDirection(View.TEXT_DIRECTION_LTR);scroll.addView(raw);
        secure(new AlertDialog.Builder(host).setTitle(RoomEvents.label(r.type)).setView(scroll).setPositiveButton("閉じる",null).create());
    }
    private void clear(){
        secure(new AlertDialog.Builder(host).setTitle("モニターの履歴を消去")
            .setMessage("すべての t の履歴を消去し、この後の受信から記録します。コメント・ギフト・イベントの一覧と保存済みZIPは残ります。")
            .setNegativeButton("戻る",null).setPositiveButton("消去",(d,i)->{
                events.clear();view=events.snapshot();frozen=false;filter(false,Collections.emptySet());
            }).create());
    }
    private void export(){
        final RoomEvents.Snapshot source=view;
        final List<RoomEvents.Row> selected=rows;
        String mode=unknownOnly?"unhandled":types.isEmpty()?"all":"selected";
        String msg="受信順・経過時間・t・項目構造とギフトの一部数値を保存します。t=100を含む場合は、公式画面のAPIの種類と相対時刻も含みます。名前・本文・接続情報・生のJSONは含めません。\n\nダウンロード / VCapture に保存後、共有先を選べます。";
        if(frozen)msg="表示固定時点の履歴です。固定後の新着は含みません。\n\n"+msg;
        AlertDialog.Builder d=new AlertDialog.Builder(host).setTitle("解析用ZIPの保存範囲").setMessage(msg)
            .setNegativeButton("戻る",null).setPositiveButton("全件 "+source.all.size()+"件",(w,i)->write(source,source.all,"all"));
        if(!mode.equals("all")&&!selected.isEmpty())d.setNeutralButton("絞込 "+selected.size()+"件",(w,i)->write(source,selected,mode));
        secure(d.create());
    }
    private void write(RoomEvents.Snapshot source,List<RoomEvents.Row> chosen,String mode){
        if(!writing.compareAndSet(false,true)){notice("保存中です");return;}
        status();
        final String name="VCapture-events-"+new SimpleDateFormat("yyyyMMdd-HHmmss-SSS",Locale.US).format(new Date())+".zip";
        ContentResolver resolver=host.getApplicationContext().getContentResolver();
        new Thread(()->{
            Uri uri=null;boolean done=false;
            try{
                ContentValues values=new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME,name);
                values.put(MediaStore.MediaColumns.MIME_TYPE,"application/zip");
                values.put(MediaStore.MediaColumns.RELATIVE_PATH,Environment.DIRECTORY_DOWNLOADS+"/VCapture/");
                values.put(MediaStore.MediaColumns.IS_PENDING,1);
                uri=resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,values);
                if(uri==null)throw new IOException();
                try(OutputStream out=resolver.openOutputStream(uri,"w")){
                    if(out==null)throw new IOException();
                    EventLog.write(out,source,chosen,mode);
                }
                values.clear();values.put(MediaStore.MediaColumns.IS_PENDING,0);
                if(resolver.update(uri,values,null,null)!=1)throw new IOException();
                done=true;
            }catch(Exception e){
                if(uri!=null)try{resolver.delete(uri,null,null);}catch(Exception ignored){}
            }finally{writing.set(false);}
            final Uri result=done?uri:null;
            host.runOnUiThread(()->{
                if(result==null){notice("ZIPを保存できませんでした。空き容量を確認してください");return;}
                if(!valid()||!window.isShowing()){notice("ダウンロード / VCapture に保存しました");return;}
                secure(new AlertDialog.Builder(host).setTitle(chosen.size()+"件を保存しました")
                    .setMessage("ダウンロード / VCapture\n"+name+"\n\nこのZIPをチャットに添付してください。")
                    .setNegativeButton("閉じる",null).setPositiveButton("共有",(d,i)->{
                        Intent send=new Intent(Intent.ACTION_SEND).setType("application/zip").putExtra(Intent.EXTRA_STREAM,result);
                        send.setClipData(ClipData.newRawUri(name,result));send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        try{host.startActivity(Intent.createChooser(send,"解析用ZIPを共有"));}
                        catch(RuntimeException e){notice("ダウンロードからZIPを選択してください");}
                    }).create());
            });
        },"VCapture event export").start();
    }
    private final class Rows extends BaseAdapter {
        public int getCount(){return rows.size();}
        public RoomEvents.Row getItem(int pos){return rows.get(rows.size()-1-pos);}
        public long getItemId(int pos){return getItem(pos).id;}
        public View getView(int pos,View old,ViewGroup parent){
            LinearLayout box=(LinearLayout)old;
            if(box==null){
                box=line(true);box.setPadding(dp(10),dp(9),dp(10),dp(9));
                for(int i=0;i<2;i++){
                    TextView t=text("",i==0?14:12,i==0?WHITE:MUTED);
                    t.setMaxLines(i==0?2:1);t.setEllipsize(TextUtils.TruncateAt.END);box.addView(t,-1,-2);
                }
            }
            RoomEvents.Row row=getItem(pos);box.setTag(row);box.setBackgroundColor(pos%2==0?0xff192737:0xff14202e);
            TextView header=(TextView)box.getChildAt(0);
            header.setTextColor(RoomEvents.known(row.type)?MINT:GOLD);
            header.setText(clock.format(new Date(row.at))+"　"+RoomEvents.label(row.type));
            TextView detail=(TextView)box.getChildAt(1);
            detail.setMaxLines(row.message.isEmpty()?1:3);
            detail.setText("#"+row.id+"　"+(row.message.isEmpty()?row.keys:row.message));
            return box;
        }
    }
}
