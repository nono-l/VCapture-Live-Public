package online.vtuder.vcapture;

import java.util.*;
import org.json.*;

/** One room at a time. Raw payloads live only in process memory. */
final class RoomEvents {
    static final int MAX_ROWS=2000, MAX_CHARS=2*1024*1024;
    static final String MISSING="missing", INVALID="invalid", OTHER="other";
    private static final java.util.regex.Pattern TYPE=java.util.regex.Pattern.compile("-?[0-9]{1,12}");
    private static final java.util.regex.Pattern FIELD=java.util.regex.Pattern.compile("[a-zA-Z_][a-zA-Z_0-9]{0,39}");
    private final ArrayDeque<Row> rows=new ArrayDeque<>();
    // Only classify requests made by the official in-app page. Never retain URLs.
    private static final Set<String> API_WORDS=new HashSet<>(Arrays.asList(
        "live","room","broadcast","stage","user","users","avatar","avatars","list","history","polling","poll",
        "enter","entry","visit","visitor","visitors","join","joined","in","online","audience","viewer","viewers",
        "listener","listeners","watch","watching","member","members","new","recent","latest","current","active",
        "timeline","log","logs","ranking","rank","gift","gifts","comment","stream","status","info","count",
        "num","total","data","get","update","event","message","fan","support","and","detail","summary"));
    static final class Api {
        final long ms;
        final String label;
        Api(long elapsed,String name){ms=elapsed;label=name;}
    }
    private final ArrayDeque<Api> calls=new ArrayDeque<>();
    private long observed;
    private long total,started;
    static String apiName(String path){
        if(path==null || !path.startsWith("/api/"))return "";
        if(path.length()>80 || !path.matches("/api/(live|room|broadcast)/[a-z]+(_[a-z]+){0,6}/?"))return "other";
        String name=path.substring(5).replaceFirst("/$","");
        for(String part:name.split("[/_]"))if(!API_WORDS.contains(part))return "other";
        return name;
    }
    synchronized void request(String path){
        String name=apiName(path);
        if(name.isEmpty())return;
        long now=System.nanoTime();
        if(total==0 && observed==0)started=now;
        observed++;
        calls.addLast(new Api((now-started)/1000000L,name));
        if(calls.size()>1024)calls.removeFirst();
        revision++;
    }
    private int chars;
    private volatile int revision;
    int revision(){return revision;}
    // SHOWROOM supplies the complete localized announcement, including the name.
    static String message(JSONObject data){
        if(data==null || !"18".equals(data.optString("t","")))return "";
        return RoomInbox.clean(data.opt("m"),400);
    }
    static String label(String type){
        switch(type){
            case "1":return "t=1　コメント";
            case "2":return "t=2　ギフト";
            case "18":return "t=18　イベント";
            case "101":return "t=101　配信終了";
            case MISSING:return "t なし";
            case INVALID:return "JSON 解析不可";
            case OTHER:return "t が数値以外・範囲外";
            default:return "t="+type+"　未対応";
        }
    }
    static boolean known(String type){return type.equals("1")||type.equals("2")||type.equals("18")||type.equals("101");}
    static final class Row {
        final String type,raw,keys,message;
        final long id,at,ms;
        Row(long seq,long elapsed,String body,JSONObject data){
            id=seq;at=System.currentTimeMillis();ms=elapsed;raw=body;message=RoomEvents.message(data);
            String t=data==null?"":data.optString("t","");
            type=data==null?INVALID:data.isNull("t")?MISSING:TYPE.matcher(t).matches()?t:OTHER;
            StringBuilder list=new StringBuilder();
            if(data!=null){
                Iterator<?> it=data.keys();
                while(it.hasNext() && list.length()<80){
                    String k=(String)it.next();
                    if(k.equals("t"))continue;
                    if(list.length()>0)list.append("  ·  ");
                    list.append(FIELD.matcher(k).matches()?k:"…");
                }
                if(it.hasNext())list.append(" …");
            }
            keys=list.length()==0?"本文を確認":list.toString();
        }
    }
    synchronized void add(String body,JSONObject data){
        if(body.length()>MAX_CHARS)return; // socket frames are capped at 128 KiB
        long now=System.nanoTime();
        if(total==0 && observed==0)started=now;
        Row row=new Row(++total,(now-started)/1000000L,body,data);
        rows.addLast(row);chars+=body.length();
        while(rows.size()>MAX_ROWS || chars>MAX_CHARS)chars-=rows.removeFirst().raw.length();
        revision++;
    }
    synchronized void clear(){rows.clear();calls.clear();observed=0;chars=0;total=0;revision++;}
    synchronized Snapshot snapshot(){return new Snapshot(total,revision,new ArrayList<>(rows),observed,new ArrayList<>(calls));}
    static final class Snapshot {
        final long received;
        final int version;
        final List<Row> all;
        final long observed;
        final List<Api> calls;
        Snapshot(long n,int v,List<Row> rows,long count,List<Api> api){
            received=n;version=v;all=Collections.unmodifiableList(rows);
            observed=count;calls=Collections.unmodifiableList(api);
        }
        String nearby(Row r){
            if(!"100".equals(r.type))return "";
            StringBuilder b=new StringBuilder();
            for(Api a:calls){
                long delta=a.ms-r.ms;
                if(Math.abs(delta)>5000)continue;
                b.append(delta>=0?"+":"").append(delta).append(" ms  ").append(a.label).append('\n');
            }
            return "\n\n公式画面のAPI要求（受信前後5秒・表示時点）\n"+
                (b.length()==0?"記録なし":b.toString())+"\n時間の近さだけでは入室と判定できません。";
        }
        Map<String,Integer> counts(){
            Map<String,Integer> m=new TreeMap<>((a,b)->{
                try{int n=Long.compare(Long.parseLong(a),Long.parseLong(b));if(n!=0)return n;}
                catch(NumberFormatException ex){
                    if(Character.isLetter(a.charAt(0))!=Character.isLetter(b.charAt(0)))return Character.isLetter(a.charAt(0))?1:-1;
                }
                return a.compareTo(b);
            });
            for(Row r:all)m.put(r.type,m.getOrDefault(r.type,0)+1);
            return m;
        }
        List<Row> select(Set<String> types,boolean unknownOnly){
            ArrayList<Row> result=new ArrayList<>();
            for(Row r:all)if(unknownOnly?!known(r.type):types.isEmpty()||types.contains(r.type))result.add(r);
            return result;
        }
    }
}
