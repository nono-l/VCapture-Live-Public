package online.vtuder.vcapture;

import android.content.*;
import android.database.Cursor;
import android.database.sqlite.*;
import android.os.*;
import java.text.SimpleDateFormat;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Consumer;

/** A frame is one local broadcast, even when the room connection retries. All SQL stays off the media/UI threads. */
final class ListenerHistory extends SQLiteOpenHelper {
    static final int VERSION=3;
    static final String OPTIONS="listener-options";
    private static final ExecutorService queue=Executors.newSingleThreadExecutor();
    private static ListenerHistory db;
    private static volatile boolean failed;
    static boolean failed(){return failed;}
    private static final int PAGE=50;
    private static final String CREATE="CREATE TABLE activity (id INTEGER PRIMARY KEY, uid TEXT NOT NULL, room TEXT NOT NULL, frame INTEGER NOT NULL, at INTEGER NOT NULL, kind TEXT NOT NULL, who TEXT NOT NULL, body TEXT NOT NULL, qty INTEGER NOT NULL)";
    private static final String INDEX="CREATE INDEX by_listener ON activity(uid,frame DESC,room,at DESC)";
    // Migrations are incremental. Frame + public room identify the local broadcast.
    private static final String GIFT_KEY="ALTER TABLE activity ADD COLUMN gift_key TEXT NOT NULL DEFAULT ''";
    private static final String PROFILES="CREATE TABLE profiles(uid TEXT PRIMARY KEY NOT NULL, alias TEXT NOT NULL, note TEXT NOT NULL, updated INTEGER NOT NULL)";
    private static final String LAST="CREATE INDEX recent_listener ON activity(uid,id DESC)";
    private static final String ON_AIR="ALTER TABLE profiles ADD COLUMN on_air INTEGER NOT NULL DEFAULT 0";
    private static final String PEOPLE="WITH people AS (SELECT uid FROM profiles UNION SELECT uid FROM activity) SELECT p.uid,COALESCE(a.who,'登録済み'),a.id FROM people p LEFT JOIN activity a ON a.id=(SELECT MAX(z.id) FROM activity z WHERE z.uid=p.uid) ORDER BY a.id DESC,p.uid LIMIT "+(PAGE+1)+" OFFSET ?";
    private static final String FRAMES="SELECT frame,room,MIN(at),MIN(CASE WHEN kind='visit' THEN at END),SUM(kind='comment'),SUM(qty),MIN(CASE WHEN kind='stage' THEN at END) FROM activity WHERE uid=? GROUP BY frame,room ORDER BY frame DESC,room LIMIT "+(PAGE+1)+" OFFSET ?";
    private static final String DETAILS="SELECT at,kind,body,qty FROM activity WHERE uid=? AND frame=? AND room=? ORDER BY at DESC,id DESC LIMIT "+(PAGE+1)+" OFFSET ?";
    private ListenerHistory(Context app){super(app,"listeners.db",null,VERSION);}
    private static SQLiteDatabase open(Context app){
        if(db==null)db=new ListenerHistory(app);
        return db.getWritableDatabase();
    }
    public void onCreate(SQLiteDatabase d){onUpgrade(d,0,VERSION);}
    public void onUpgrade(SQLiteDatabase d,int old,int target){
        if(old<1 && target>=1){d.execSQL(CREATE);d.execSQL(INDEX);}
        if(old<2 && target>=2){d.execSQL(GIFT_KEY);d.execSQL(PROFILES);d.execSQL(LAST);}
        if(old<3 && target>=3)d.execSQL(ON_AIR);
    }
    private static void ui(Runnable callback){new Handler(Looper.getMainLooper()).post(callback);}
    static void prepare(Context c,Runnable changed){
        if(ListenerNames.ready)return;
        Context app=c.getApplicationContext();
        queue.execute(()->{
            Map<String,ListenerNames.Profile> names=new HashMap<>();
            try(Cursor cur=open(app).rawQuery("SELECT uid,alias,note,on_air FROM profiles",null)){
                while(cur.moveToNext())names.put(cur.getString(0),new ListenerNames.Profile(cur.getString(1),cur.getString(2),cur.getInt(3)==1));
            }catch(RuntimeException ex){failed=true;return;}
            ui(()->{ListenerNames.loaded(names);changed.run();});
        });
    }
    static void save(Context c,String uid,ListenerNames.Profile profile,Consumer<Boolean> done){
        Context app=c.getApplicationContext();
        queue.execute(()->{
            try{
                SQLiteDatabase d=open(app);
                if(profile.empty())d.delete("profiles","uid=?",new String[]{uid});
                else {
                    ContentValues fields=new ContentValues();
                    fields.put("alias",profile.alias);fields.put("note",profile.note);fields.put("on_air",profile.onAir?1:0);
                    fields.put("updated",System.currentTimeMillis());
                    if(d.update("profiles",fields,"uid=?",new String[]{uid})==0){
                        fields.put("uid",uid);d.insertOrThrow("profiles",null,fields);
                    }
                }
                ui(()->{ListenerNames.updated(uid,profile);done.accept(true);});
            }catch(RuntimeException ex){ui(()->done.accept(false));}
        });
    }
    static RoomInbox.History session(Context app){
        final long start=System.currentTimeMillis();
        SharedPreferences settings=app.getSharedPreferences(OPTIONS,0);
        return (room,kind,e)->{
            if(!settings.getBoolean("record",true))return;
            queue.execute(()->{
                try{
                    ContentValues v=new ContentValues();
                    v.put("uid",e.uid);v.put("room",room);v.put("frame",start);v.put("at",e.time);
                    v.put("kind",kind);v.put("who",e.listener?e.text:e.name);
                    v.put("body",e.text);v.put("qty",e.count);
                    if(e.gift && e.group.contains("/"))v.put("gift_key",e.group.substring(e.group.indexOf('/')+1));
                    open(app).insertOrThrow("activity",null,v);
                }catch(RuntimeException ex){failed=true;}
            });
        };
    }
    static final class Row {
        final String label,share,uid,room;final long frame;
        Row(String name,String snippet,String id,String source,long t){label=name;share=snippet;uid=id;room=source;frame=t;}
    }
    private static String date(long ms,boolean full){
        SimpleDateFormat f=new SimpleDateFormat(full?"yyyy/MM/dd HH:mm":"HH:mm",Locale.JAPAN);
        f.setTimeZone(TimeZone.getTimeZone("Asia/Tokyo"));return f.format(new Date(ms));
    }
    static String limit(String s,int max){
        return s.codePointCount(0,s.length())>max?s.substring(0,s.offsetByCodePoints(0,max-1))+"…":s;
    }
    // Empty uid lists people, frame == 0 lists their broadcasts, otherwise individual receipts.
    static void read(Context c,String uid,long frame,String room,int offset,Consumer<List<Row>> done){
        Context app=c.getApplicationContext();
        queue.execute(()->{
            List<Row> rows=new ArrayList<>();
            String off=String.valueOf(offset);
            String sql=uid.isEmpty()?PEOPLE:frame==0?FRAMES:DETAILS;
            String[] args=uid.isEmpty()?new String[]{off}:frame==0?new String[]{uid,off}:new String[]{uid,String.valueOf(frame),room,off};
            try(Cursor cur=open(app).rawQuery(sql,args)){
                while(cur.moveToNext()){
                    if(uid.isEmpty()){
                        rows.add(new Row(limit(cur.getString(1),40),"",cur.getString(0),"",0));
                    }else if(frame==0){
                        long start=cur.getLong(0);
                        String source=cur.getString(1),when=date(start,true)+" の枠";
                        String arrival=!cur.isNull(3)?date(cur.getLong(3),false)+" 入室通知":
                            (!cur.isNull(6) && cur.getLong(6)==cur.getLong(2)?date(cur.getLong(2),false)+" 壇上で確認":
                            date(cur.getLong(2),false)+" コメント・ギフトで確認");
                        String counts="コメント "+cur.getLong(4)+"件　ギフト "+cur.getLong(5)+"個";
                        String title=when+"\n"+arrival+"\n"+counts;
                        rows.add(new Row(title+"\n"+source.replace("https://www.showroom-live.com/r/",""),title,uid,source,start));
                    }else{
                        String kind=cur.getString(1),body=cur.getString(2);
                        String text=date(cur.getLong(0),false)+"　"+("gift".equals(kind)?"ギフト "+body+" ×"+cur.getLong(3):
                            "comment".equals(kind)?"コメント "+body:"stage".equals(kind)?"壇上で確認 "+body:"入室通知 "+body);
                        String share=text;
                        if(kind.equals("stage"))share=date(cur.getLong(0),false)+"　壇上で確認 "+ListenerNames.publicName(uid,body);
                        if(kind.equals("visit"))share=date(cur.getLong(0),false)+"　入室通知 "+ListenerNames.publicVisit(uid,body);
                        rows.add(new Row(text,date(frame,true)+" の枠\n"+share,uid,room,frame));
                    }
                }
            }catch(RuntimeException ex){new Handler(Looper.getMainLooper()).post(()->done.accept(null));return;}
            new Handler(Looper.getMainLooper()).post(()->done.accept(rows));
        });
    }
    static void erase(Context c,String uid,Consumer<Boolean> done){
        Context app=c.getApplicationContext();
        queue.execute(()->{
            boolean ok;
            try{open(app).delete("activity","uid=?",new String[]{uid});ok=true;}
            catch(RuntimeException ex){ok=false;}
            final boolean result=ok;
            new Handler(Looper.getMainLooper()).post(()->done.accept(result));
        });
    }
    static int pageSize(){return PAGE;}
}
