package online.vtuder.vcapture;

import android.content.ContentValues;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.webkit.JavascriptInterface;
import java.io.File;
import org.json.JSONArray;

/** One fixed database outside each game's web root. No SQL or filesystem path from the page. */
final class GameData {
    static final String CREATE="CREATE TABLE IF NOT EXISTS saves (scope TEXT NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, PRIMARY KEY(scope,k))";
    static final String USAGE="SELECT COUNT(*),coalesce(sum(length(CAST(v AS BLOB))+length(CAST(k AS BLOB))),0) FROM saves WHERE NOT(scope=? AND k=?)";
    static final String WHERE="scope=? AND k=?";
    private final SQLiteDatabase db;
    GameData(GameArchive game){
        db=SQLiteDatabase.openOrCreateDatabase(new File(game.dir.getParentFile(),"save.sqlite"),null);
        try{db.execSQL(CREATE);}catch(RuntimeException ex){db.close();throw ex;}
    }
    private boolean valid(String scope,String key){
        return db.isOpen() && ("local".equals(scope)||"db".equals(scope)) && key!=null && key.length()<=256 && key.indexOf(0)<0;
    }
    @JavascriptInterface public synchronized String read(String scope,String key){
        if(!valid(scope,key))return null;
        try(Cursor row=db.rawQuery("SELECT v FROM saves WHERE "+WHERE,new String[]{scope,key})){
            return row.moveToFirst()?row.getString(0):null;
        }catch(RuntimeException err){return null;}
    }
    @JavascriptInterface public synchronized boolean write(String scope,String key,String value){
        if(!valid(scope,key) || value==null || value.length()>524288 || value.indexOf(0)>=0)return false;
        int bytes=value.getBytes(java.nio.charset.StandardCharsets.UTF_8).length;
        if(bytes>524288)return false;
        try{
            db.beginTransaction();
            try{
                try(Cursor row=db.rawQuery(USAGE,new String[]{scope,key})){
                    if(!row.moveToFirst() || row.getInt(0)>=1024 || row.getLong(1)+bytes+key.getBytes(java.nio.charset.StandardCharsets.UTF_8).length>4194304)return false;
                }
                ContentValues values=new ContentValues();
                values.put("scope",scope);values.put("k",key);values.put("v",value);
                if(db.insertWithOnConflict("saves",null,values,SQLiteDatabase.CONFLICT_REPLACE)<0)return false;
                db.setTransactionSuccessful();return true;
            }finally{db.endTransaction();}
        }catch(RuntimeException err){return false;}
    }
    @JavascriptInterface public synchronized String keys(String scope){
        if(!valid(scope,""))return "[]";
        try(Cursor rows=db.rawQuery("SELECT k FROM saves WHERE scope=? ORDER BY rowid",new String[]{scope})){
            JSONArray keys=new JSONArray();while(rows.moveToNext())keys.put(rows.getString(0));return keys.toString();
        }catch(RuntimeException err){return "[]";}
    }
    @JavascriptInterface public synchronized boolean remove(String scope,String key){
        if(!valid(scope,key))return false;
        try{db.delete("saves",WHERE,new String[]{scope,key});return true;}catch(RuntimeException err){return false;}
    }
    @JavascriptInterface public synchronized void clearLocal(){
        if(db.isOpen())try{db.delete("saves","scope=?",new String[]{"local"});}catch(RuntimeException ignored){}
    }
    synchronized void close(){db.close();}
}
