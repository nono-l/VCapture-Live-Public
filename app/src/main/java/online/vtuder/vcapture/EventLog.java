package online.vtuder.vcapture;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.*;
import org.json.*;

/** Only emit a structural description. Never serialize received objects directly. */
final class EventLog {
    private static final Set<String> GIFT=new HashSet<>(Arrays.asList("g","gift_id","n","num","point","price","gift_price","unit_price"));
    private static final Set<String> SAFE=new HashSet<>(Arrays.asList(
        "t","tt","m","me","c","ac","cm","u","g","n","at","av","id","user_id","name","user_name","nickname","avatar_id","avatar_url",
        "room_id","room_name","room_url_key","live_id","live_status","message","comment","text","title","body","url","image",
        "gift","gift_info","gift_id","gift_name","gift_image","gift_price","gift_count","gift_type","unit_price","price","point",
        "num","count","free","type","event","event_id","event_type","event_name","notification","notification_type","notice",
        "data","items","list","result","info","value","status","action","level","rank","ranking","total","total_point","score",
        "time","timestamp","created_at","start_at","end_at","updated_at","is_owner","is_follow","is_following","is_fan",
        "fan_level","fan_name","follower_count","audience_count","viewer_count","visitors","badge","color","animation","is_live"));
    private static final Set<String> WORDS=new HashSet<>(Arrays.asList(
        "user","avatar","comment","message","display","room","live","gift","event","follow","follower","fan","level",
        "ranking","rank","point","score","audience","viewer","visit","visitor","entry","join","bonus","reward","badge",
        "notification","notice","telop","campaign","challenge","support","target","goal","animation","title","image",
        "type","status","name","text","color","data","count","num","id","info","list","url","total","is","new",
        "change","update","up","start","end","at","time","current","next","last","before","after","result","mode"));
    private static boolean structural(String k){
        if(SAFE.contains(k))return true;
        if(k.length()>48 || !k.matches("[a-z]+(_[a-z]+){0,5}"))return false;
        for(String word:k.split("_"))if(!WORDS.contains(word))return false;
        return true;
    }
    // Keep aliases stable within this one ZIP, with no dictionary of raw keys in the file.
    private final Map<String,String> aliases;
    private EventLog(Map<String,String> aliases){this.aliases=aliases;}
    private String keyOf(String k){
        if(structural(k))return k;
        String alias=aliases.get(k);
        if(alias!=null)return alias;
        if(aliases.size()>=4096 || k.length()>96){truncated=true;return "#more_"+(++overflow);}
        alias="#"+(aliases.size()+1);aliases.put(k,alias);return alias;
    }
    private int left=384,overflow;
    private boolean truncated;
    private Object shape(Object v,int depth,boolean gift)throws JSONException{
        if(depth>=8 || --left<0){truncated=true;return "<limit>";}
        if(v instanceof JSONObject){
            JSONObject src=(JSONObject)v,out=new JSONObject();
            Iterator<?> it=src.keys();
            while(it.hasNext()){
                if(left<=0){truncated=true;break;}
                String k=(String)it.next();
                String key=keyOf(k);
                Object value=src.opt(k);
                if(depth==0 && gift && GIFT.contains(k) && (value instanceof String || value instanceof Number)
                        && value.toString().matches("[0-9]{1,9}")){
                    out.put(key,Long.parseLong(value.toString()));left--;
                }else out.put(key,shape(value,depth+1,gift));
            }
            return out;
        }
        if(v instanceof JSONArray){
            JSONArray src=(JSONArray)v,out=new JSONArray();
            for(int i=0;i<src.length();i++){
                if(i==12 || left<=0){truncated=true;break;}
                out.put(shape(src.opt(i),depth+1,gift));
            }
            return out;
        }
        if(v==null || v==JSONObject.NULL)return "<null>";
        return v instanceof Boolean?"<boolean>":v instanceof Number?"<number>":"<string>";
    }
    private JSONObject describe(RoomEvents.Row r)throws JSONException{
        JSONObject line=new JSONObject().put("seq",r.id).put("elapsed_ms",r.ms).put("t",r.type);
        if(!r.type.equals(RoomEvents.INVALID)){
            try{
                JSONObject obj=new JSONObject(r.raw);
                line.put("fields",shape(obj,0,r.type.equals("2")));
                if(truncated)line.put("truncated",true);
            }catch(JSONException | RuntimeException | StackOverflowError ex){line.put("unreadable",true);}
        }
        return line;
    }
    static void write(OutputStream stream,RoomEvents.Snapshot snapshot,List<RoomEvents.Row> chosen,String filter)throws IOException,JSONException{
        if(chosen.isEmpty())throw new IOException("empty");
        try(ZipOutputStream zip=new ZipOutputStream(new BufferedOutputStream(stream))){
            zip.putNextEntry(new ZipEntry("events.jsonl"));
            JSONObject counts=new JSONObject();
            Map<String,String> aliases=new HashMap<>();
            for(RoomEvents.Row r:chosen){
                counts.put(r.type,counts.optInt(r.type,0)+1);
                String row=new EventLog(aliases).describe(r).toString();
                zip.write(row.getBytes(StandardCharsets.UTF_8));zip.write(10);
            }
            zip.closeEntry();
            JSONObject summary=new JSONObject().put("format","VCapture-events-1").put("app","0.8.34")
                .put("received",snapshot.received).put("retained",snapshot.all.size()).put("evicted",snapshot.received-snapshot.all.size())
                .put("filter",filter).put("exported",chosen.size()).put("counts",counts);
            if(counts.has("100")){
                JSONArray api=new JSONArray();
                for(RoomEvents.Api a:snapshot.calls)
                    api.put(new JSONObject().put("elapsed_ms",a.ms).put("api",a.label));
                summary.put("web_requests",api).put("web_total",snapshot.observed);
            }
            zip.putNextEntry(new ZipEntry("summary.json"));zip.write(summary.toString(2).getBytes(StandardCharsets.UTF_8));zip.closeEntry();
            zip.putNextEntry(new ZipEntry("README.txt"));
            zip.write(("V Capture Live　解析用ログ（共有用）\n"+
                "events.jsonl は古い順。seq は受信順、elapsed_ms は最初の記録からの経過時間、t はイベント種別です。\n"+
                "t=100を含むとき、summary.json の web_requests はアプリ内公式画面で観測した API 要求の種類と同じ基準の経過時間です。最新1024件、web_total は総数。other は分類外。通信の成功や入室は示しません。\n"+
                "missing は t なし、other は数値以外か範囲外、invalid は解析不可です。\n"+
                "fields は項目構造です。文字列、数値、真偽値は型に置換し、ギフトの一部数値は残します。#番号はこのZIP内で同じ項目名に対応します。#more は上限超過、truncated は構造の一部省略です。\n"+
                "summary.json に保存範囲と種類別の件数があります。evicted は上限で消えた件数です。\n").getBytes(StandardCharsets.UTF_8));
            zip.closeEntry();
        }
    }
}
