package online.vtuder.vcapture;

import android.app.*;
import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.text.InputFilter;
import android.view.*;
import android.widget.*;
import java.util.*;
import org.json.*;

/** Private references to documents chosen by the user. A live job snapshots the catalog;
 * only its mode flags, selection and gain can change while broadcasting. */
final class BgmSettings {
    static final int PICK=493;
    private static final String HELP="音楽や動画を複数選べます。動画は音声だけを使います。登録すると配信開始時のBGMがオンになります。\n\n待機・画面共有・ゲーム・USB・キャストで共通再生。STUDIOと動画配信中は自動休止し、戻ると続きから流れます。BGMの使用中は待機メロディを止めます。\n\n配信出力専用です。端末のスピーカーでは鳴りません。配信中は画面端の「音」で曲・リスト・音量を変更できます。";
    static final class Song {
        final Uri uri;final String name;
        Song(Uri u,String title){uri=u;name=title;}
    }
    static final class Playlist {
        String name;
        final ArrayList<Song> songs=new ArrayList<>();
        volatile boolean loop=true,single,shuffle;
        Playlist(String title){name=title;}
        String summary(){return name+"　"+songs.size()+" 曲";}
    }
    private final ArrayList<Playlist> lists=new ArrayList<>();
    private final SharedPreferences store;
    private int selected;
    boolean enabled;
    private static SharedPreferences prefs(Context c){return c.getSharedPreferences("common-bgm",Context.MODE_PRIVATE);}
    static int volume(Context c){return prefs(c).getInt("volume",25);}
    static void volume(Context c,int n){prefs(c).edit().putInt("volume",n).apply();}
    Playlist current(){return lists.isEmpty()?null:lists.get(selected);}
    BgmSettings(Context c){
        store=prefs(c);
        try{
            JSONArray data=new JSONArray(store.getString("lists","[]"));
            for(int i=0;i<data.length();i++){
                JSONObject obj=data.getJSONObject(i);
                Playlist p=new Playlist(obj.getString("name"));
                p.loop=obj.optBoolean("loop",true);p.shuffle=obj.optBoolean("shuffle");p.single=obj.optBoolean("single");
                JSONArray titles=obj.getJSONArray("songs");
                for(int j=0;j<titles.length();j++){
                    JSONArray pair=titles.getJSONArray(j);
                    Uri u=Uri.parse(pair.getString(0));
                    if("content".equals(u.getScheme()))p.songs.add(new Song(u,pair.getString(1)));
                }
                if(!p.songs.isEmpty())lists.add(p);
            }
            selected=Math.max(0,Math.min(lists.size()-1,store.getInt("selected",0)));
            enabled=!lists.isEmpty() && store.getBoolean("enabled",false);
        }catch(JSONException e){lists.clear();enabled=false;}
    }
    private void save(){
        JSONArray data=new JSONArray();
        try{
            for(Playlist p:lists){
                JSONArray songs=new JSONArray();
                for(Song s:p.songs)songs.put(new JSONArray().put(s.uri.toString()).put(s.name));
                data.put(new JSONObject().put("name",p.name).put("loop",p.loop).put("single",p.single)
                        .put("shuffle",p.shuffle).put("songs",songs));
            }
        }catch(JSONException e){return;}
        store.edit().putString("lists",data.toString()).putInt("selected",selected).putBoolean("enabled",enabled).apply();
        if(button!=null)label(button);
    }
    private Button button;
    private void label(Button b){
        b.setText(current()==null?"共通BGM　音楽・動画を選ぶ":"共通BGM　"+(enabled?"オン":"オフ")+"　／　"+current().summary());
    }
    Button button(Activity host){
        button=new Button(host);label(button);
        button.setSingleLine();button.setAllCaps(false);button.setEllipsize(android.text.TextUtils.TruncateAt.END);
        button.setOnClickListener(v->show(host,null));
        button.setOnLongClickListener(v->{help(host);return true;});
        return button;
    }
    static void help(Activity a){new AlertDialog.Builder(a).setTitle("共通BGM").setMessage(HELP).setPositiveButton("閉じる",null).show();}
    private static void toast(Activity a,String s){Toast.makeText(a,s,Toast.LENGTH_LONG).show();}
    private void choose(Activity a,boolean create){
        Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE)
            .putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"audio/*","video/*"})
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true).putExtra(Intent.EXTRA_LOCAL_ONLY,true)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        store.edit().putInt("target",create?-1:selected).apply();
        try{a.startActivityForResult(i,PICK);}
        catch(ActivityNotFoundException e){toast(a,"ファイルを開くアプリがありません");}
    }
    private static String title(ContentResolver resolver,Uri uri,int n){
        try(Cursor row=resolver.query(uri,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)){
            if(row!=null && row.moveToFirst()){
                String name=row.getString(0);
                if(name!=null && !name.trim().isEmpty())return name.replace('\n',' ').replace('\r',' ');
            }
        }catch(RuntimeException ignored){}
        return "音源 "+n;
    }
    void result(Activity a,int code,Intent data){
        if(code!=Activity.RESULT_OK || data==null){show(a,null);return;}
        int target=store.getInt("target",-1);
        Playlist p=target<0 || target>=lists.size()?new Playlist("リスト "+(lists.size()+1)):lists.get(target);
        LinkedHashSet<Uri> uris=new LinkedHashSet<>();
        if(data.getData()!=null)uris.add(data.getData());
        ClipData clips=data.getClipData();
        if(clips!=null)for(int i=0;i<clips.getItemCount();i++)uris.add(clips.getItemAt(i).getUri());
        for(Song old:p.songs)uris.remove(old.uri);
        AlertDialog progress=new AlertDialog.Builder(a).setTitle("共通BGM")
            .setMessage("音源を確認中…　"+uris.size()+" 件").setCancelable(false).show();
        ContentResolver resolver=a.getApplicationContext().getContentResolver();
        new Thread(()->{
            ArrayList<Song> additions=new ArrayList<>();
            for(Uri uri:uris){
                if(uri==null || !"content".equals(uri.getScheme()))continue;
                try{resolver.takePersistableUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);}
                catch(RuntimeException e){continue;}
                additions.add(new Song(uri,title(resolver,uri,p.songs.size()+additions.size()+1)));
                int count=additions.size();
                if(count%10==0)a.runOnUiThread(()->{
                    if(progress.isShowing())progress.setMessage("音源を確認中…　"+count+" / "+uris.size());
                });
            }
            a.runOnUiThread(()->{
                if(!additions.isEmpty()){
                    p.songs.addAll(additions);
                    if(!lists.contains(p))lists.add(p);
                    selected=lists.indexOf(p);enabled=true;save();
                }
                if(a.isFinishing() || a.isDestroyed())return;
                progress.dismiss();
                int skipped=uris.size()-additions.size();
                if(skipped>0)toast(a,skipped+" 件の読み取り権限を保存できません。端末のファイルを選んでください");
                else if(additions.isEmpty())toast(a,"新しい音源がありません。同じリスト内の重複は省きます");
                show(a,null);
            });
        },"V Capture audio list").start();
    }
    private void remove(Activity a,Playlist p,int index){
        ArrayList<Song> release=new ArrayList<>();
        if(index<0){release.addAll(p.songs);p.songs.clear();}
        else release.add(p.songs.remove(index));
        if(p.songs.isEmpty()){lists.remove(p);selected=0;enabled=false;}
        save();
        Set<Uri> used=new HashSet<>();
        for(Playlist keep:lists)for(Song s:keep.songs)used.add(s.uri);
        for(Song s:release)if(!used.contains(s.uri))try{
            a.getContentResolver().releasePersistableUriPermission(s.uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);
        }catch(RuntimeException ignored){}
    }
    private void rename(Activity a,Playlist p,Button title){
        EditText name=new EditText(a);name.setText(p.name);name.setSingleLine();name.selectAll();
        name.setFilters(new InputFilter[]{new InputFilter.LengthFilter(40)});
        new AlertDialog.Builder(a).setTitle("リスト名").setView(name).setPositiveButton("保存",(d,i)->{
            String text=name.getText().toString().trim();
            if(!text.isEmpty()){p.name=text;save();title.setText("リスト切替　›　"+p.summary());}
        }).setNegativeButton("キャンセル",null).show();
    }
    private Button action(LinearLayout parent,String name,View.OnClickListener listener){
        Button b=new Button(parent.getContext());b.setText(name);b.setTextSize(14);b.setAllCaps(false);
        b.setOnClickListener(listener);b.setOnLongClickListener(v->{help((Activity)parent.getContext());return true;});
        parent.addView(b,-1,-2);return b;
    }
    private CheckBox option(LinearLayout parent,String name,boolean value){
        CheckBox b=new CheckBox(parent.getContext());b.setText(name);b.setChecked(value);parent.addView(b,-1,-2);return b;
    }
    private void note(LinearLayout parent,String s){
        TextView t=new TextView(parent.getContext());t.setText(s);t.setTextSize(13);parent.addView(t,-1,-2);
    }
    void show(Activity a,Broadcast job){
        if(a.isFinishing() || a.isDestroyed())return;
        BgmPlayer player=job==null?null:job.bgm;
        Playlist p=current();
        ScrollView scroll=new ScrollView(a);
        LinearLayout body=new LinearLayout(a);body.setOrientation(LinearLayout.VERTICAL);
        int pad=Math.round(18*a.getResources().getDisplayMetrics().density);body.setPadding(pad,pad/2,pad,pad);
        scroll.addView(body,-1,-2);
        AlertDialog dlg=new AlertDialog.Builder(a).setTitle("共通BGM").setView(scroll)
            .setPositiveButton("閉じる",null).setNeutralButton("使い方",(d,i)->help(a)).create();
        dlg.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        if(p==null){
            note(body,player==null?HELP:"音源は配信を始める前に「共通BGM」から登録してください。");
            if(player==null)action(body,"音楽・動画でリストを作る",v->{dlg.dismiss();choose(a,true);});
            dlg.show();return;
        }
        Button switcher=action(body,"リスト切替　›　"+p.summary(),v->{
            String[] names=new String[lists.size()];
            for(int i=0;i<lists.size();i++)names[i]=lists.get(i).summary();
            AlertDialog pick=new AlertDialog.Builder(a).setTitle(player==null?"リストを選ぶ":"リストを切り替えて再生").setSingleChoiceItems(names,selected,(d,i)->{
                d.dismiss();if(i==selected)return;
                selected=i;save();if(player!=null)player.select(-1);
                dlg.dismiss();show(a,job);
            }).create();
            pick.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);pick.show();
        });
        if(player!=null){
            note(body,player.status()+"　"+player.caption());
            action(body,player.active()?(player.paused()?"続きから再生":"一時停止"):"再生",v->{player.toggle();dlg.dismiss();});
            action(body,"BGMを停止して待機メロディ設定に戻す",v->{player.off();dlg.dismiss();});
        }
        CheckBox on=option(body,player==null?"配信開始時にBGMを流す":"次回の配信開始時にBGMを流す",enabled);
        on.setOnClickListener(v->{enabled=on.isChecked();save();});
        TextView vol=new TextView(a);body.addView(vol);
        SeekBar gain=new SeekBar(a);gain.setMax(100);
        int value=job==null?volume(a):job.mix.bgmVolume;
        gain.setProgress(value);vol.setText("BGM音量　"+value+"%");gain.setContentDescription("BGM音量");
        gain.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            public void onProgressChanged(SeekBar b,int n,boolean user){
                vol.setText("BGM音量　"+n+"%");if(job!=null)job.mix.bgmVolume=n;
                if(user)volume(a,n);
            }
            public void onStartTrackingTouch(SeekBar b){}
            public void onStopTrackingTouch(SeekBar b){}
        });
        body.addView(gain,-1,pad*3);
        CheckBox one=option(body,"1曲リピート",p.single);
        CheckBox shuffle=option(body,"リスト内シャッフル",p.shuffle);
        CheckBox loop=option(body,"リスト全体をループ",p.loop);
        shuffle.setEnabled(!p.single);loop.setEnabled(!p.single);
        one.setOnClickListener(v->{p.single=one.isChecked();shuffle.setEnabled(!p.single);loop.setEnabled(!p.single);save();});
        shuffle.setOnClickListener(v->{p.shuffle=shuffle.isChecked();save();});
        loop.setOnClickListener(v->{p.loop=loop.isChecked();save();});
        note(body,"1曲リピートが優先です。両方の繰り返しを切ると一巡で終了します。STUDIO・動画の配信中は自動休止します。");
        if(player==null){
            note(body,"音源を追加すると配信開始時のBGMがオンになります。");
            action(body,"＋ このリストに音楽・動画を追加",v->{dlg.dismiss();choose(a,false);});
            action(body,"＋ 別のリストを作る",v->{dlg.dismiss();choose(a,true);});
            action(body,"リスト名を変更",v->rename(a,p,switcher));
            note(body,"曲をタップして順番を変更・削除できます。");
        }else note(body,"曲をタップして切り替えます。リストの編集は配信前に行ってください。");
        for(int n=0;n<p.songs.size();n++){
            final int index=n;
            String name=p.songs.get(n).name;
            action(body,(player!=null && n==player.current()?"▶ ":"")+(n+1)+"　"+name,v->{
                if(player!=null){player.select(index);dlg.dismiss();return;}
                new AlertDialog.Builder(a).setTitle(name).setItems(new String[]{"先頭へ","1つ上へ","1つ下へ","リストから外す"},(d,which)->{
                    if(which==3)remove(a,p,index);
                    else{
                        int to=which==0?0:which==1?Math.max(index-1,0):Math.min(index+1,p.songs.size()-1);
                        p.songs.add(to,p.songs.remove(index));save();
                    }
                    dlg.dismiss();show(a,null);
                }).show();
            });
        }
        if(player==null)action(body,"このリストを削除",v->new AlertDialog.Builder(a).setTitle(p.name+" を削除しますか？")
            .setMessage("端末の音楽・動画ファイルは残ります。").setPositiveButton("削除",(d,i)->{
                remove(a,p,-1);dlg.dismiss();show(a,null);
            }).setNegativeButton("キャンセル",null).show());
        dlg.show();
    }
}
