package online.vtuder.vcapture;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.*;
import org.json.*;

/** Subscription only. Only public room identifiers are accepted. */
final class RoomStream extends Thread {
    private final RoomInbox inbox;
    private final String room;
    private final ShowroomPolicy.Session session;
    private volatile String owner="未判定",types="";
    private final java.util.TreeMap<Integer,Integer> events=new java.util.TreeMap<>();
    private void recordType(JSONObject data){
        int t=data.optInt("t",-1);
        if(t<0 || t>99999 || (!events.containsKey(t) && events.size()>=12))return;
        events.put(t,events.getOrDefault(t,0)+1);
        types=events.toString();
    }
    private volatile boolean cancelled;
    private volatile RoomSocket socket;
    private volatile HttpsURLConnection api;
    private volatile int retries,unknown,malformed,messages;
    private String stage;
    private final StageUsers.Timing schedule=new StageUsers.Timing();
    private volatile StageUsers stageUsers;
    boolean activeStage(StageUsers task){return !cancelled && task!=null && stageUsers==task;}
    void startStage(){
        StageUsers task=new StageUsers(this,inbox,id,schedule);
        stageUsers=task;
        if(!cancelled)task.start();
    }
    void stopStage(){
        StageUsers task=stageUsers;stageUsers=null;
        if(task!=null)task.cancelFetch();
    }
    private volatile long id;
    private volatile RoomGifts catalog=new RoomGifts(new JSONObject());
    RoomStream(RoomInbox owner,String value,ShowroomPolicy.Session login){
        super("SHOWROOM events");inbox=owner;room=value;session=login;
    }
    void cancelStream(){
        cancelled=true;interrupt();stopStage();
        new Thread(()->{
            RoomSocket s=socket;if(s!=null)s.close();
            HttpsURLConnection c=api;if(c!=null)c.disconnect();
        },"Close room").start();
    }
    private void check()throws InterruptedIOException{if(cancelled)throw new InterruptedIOException();}
    private static final class Status extends IOException{
        private static final long serialVersionUID=1L;
        final int code;
        Status(int c){code=c;}
    }
    private JSONObject get(String path,int limit)throws Exception{
        check();
        HttpsURLConnection c=(HttpsURLConnection)URI.create("https://www.showroom-live.com/api/"+path).toURL().openConnection();
        api=c;
        try{
            check();c.setUseCaches(false);c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(6500);c.setReadTimeout(7500);
            c.setRequestProperty("Accept","application/json");
            c.setRequestProperty("Accept-Language","ja-JP,ja;q=0.9");
            c.setRequestProperty("User-Agent","VCaptureLive/0.8.34 (Android)");
            String auth=ShowroomPolicy.forRequest(session,c.getURL().toString());
            if(!auth.isEmpty())c.setRequestProperty("Cookie",auth);
            int code=c.getResponseCode();if(code!=200)throw new Status(code);
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            try(InputStream in=c.getInputStream()){
                byte[] bytes=new byte[8192];
                int n;while((n=in.read(bytes))!=-1){
                    check();if(out.size()+n>limit)throw new IOException();out.write(bytes,0,n);
                }
            }
            return new JSONObject(new String(out.toByteArray(),StandardCharsets.UTF_8));
        }finally{api=null;c.disconnect();}
    }
    static String ownerLabel(JSONObject data){
        if(!data.has("is_owner"))return "未判定";
        return data.optBoolean("is_owner",false) || "1".equals(data.optString("is_owner",""))?"本人":"本人未確認";
    }
    static long roomId(JSONObject data){
        long id=data.optLong("room_id",0);
        JSONObject nested=data.optJSONObject("room");
        if(id==0 && nested!=null)id=nested.optLong("room_id",0);
        return id;
    }
    static String topic(JSONObject info,long id)throws IOException{
        if(info.has("room_id") && roomId(info)!=id)throw new IOException();
        String key=RoomInbox.clean(info.opt("bcsvr_key"),256);
        if(key.isEmpty())key=RoomInbox.clean(info.opt("broadcast_key"),256);
        if(key.isEmpty() && !info.has("live_status") && !info.has("bcsvr_key"))throw new IOException();
        return key;
    }
    // Only accept MSG for our subscription. Neither headers nor channel keys enter the monitor.
    private static String payload(String text,String key){
        if(!text.startsWith("MSG") || text.length()<5 || !Character.isWhitespace(text.charAt(3)))return null;
        int i=3;
        while(i<text.length() && Character.isWhitespace(text.charAt(i)))i++;
        if(!text.startsWith(key,i))return null;
        i+=key.length();
        if(i>=text.length() || (!Character.isWhitespace(text.charAt(i)) && text.charAt(i)!='{'))return null;
        while(i<text.length() && Character.isWhitespace(text.charAt(i)))i++;
        return text.substring(i);
    }
    static JSONObject event(String text,String key)throws JSONException{
        String raw=payload(text,key);
        return raw==null?null:new JSONObject(raw);
    }
    boolean message(String line,String key){
        String raw=payload(line,key);
        if(raw==null){unknown++;return true;}
        JSONObject data;
        try{data=new JSONObject(raw);}
        catch(JSONException | RuntimeException | StackOverflowError e){
            malformed++;inbox.observe(this,raw,null);return true;
        }
        if(!inbox.observe(this,raw,data))return false;
        retries=0;messages++;recordType(data);
        if("101".equals(data.optString("t"))){status("ルーム配信終了");return false;}
        StageUsers task=stageUsers;
        if(task!=null && "100".equals(data.optString("t")))task.refresh();
        RoomInbox.Entry value=catalog.decode(data);
        if(value!=null)inbox.receive(this,value);
        else unknown++;
        if(messages==1 || messages%30==0)status("受信中");
        return true;
    }
    private void status(String text){inbox.state(this,text);}
    private void retry(int seconds,String label)throws InterruptedException{
        status(label+"・"+seconds+"秒後に再確認");Thread.sleep(seconds*1000L);
    }
    private void listen(String key)throws Exception{
        stage="WebSocket";status("WebSocket 接続中");
        try(RoomSocket s=new RoomSocket()){
            socket=s;check();s.connect(session);check();s.subscribe(key);inbox.newSubscription(this,key);startStage();
            // Subscribe first so the socket can buffer arrivals while loading the catalog.
            if(fetched==0 || System.nanoTime()-fetched>600000000000L){
                stage="ギフト一覧";status("ギフト一覧を確認中");
                try{catalog=new RoomGifts(get("live/gift_list?room_id="+id,2097152));}
                catch(Exception ignored){check();}
                fetched=System.nanoTime();
            }
            stage="WebSocket";
            status("接続済・イベント待ち");
            while(!cancelled){
                String line=s.next();
                if(line.startsWith("ACK")){status(messages==0?"接続済・受信待ち":"受信中");continue;}
                if(line.startsWith("ERR"))throw new ProtocolException();
                if(!message(line,key))return;
            }
        }finally{stopStage();socket=null;}
    }
    private long fetched;
    public void run(){
        while(!cancelled){
            try{
                if(!room.equals(RoomInbox.normalize(room)) || room.isEmpty()){status("ルーム設定を確認してください");return;}
                if(id<=0 || (room.startsWith("https://") && session!=null && retries>0)){
                    stage="ルームID";
                    if(room.startsWith("https://")){
                        String slug=room.substring(room.lastIndexOf('/')+1);
                        JSONObject status=get("room/status?room_url_key="+slug,262144);
                        id=roomId(status);
                        if(status.has("is_owner"))owner=ownerLabel(status);
                    }else id=Long.parseLong(room);
                    if(id<=0 || id>999999999999L){status("ルームを確認できません。数字IDを指定してください");return;}
                }
                stage="配信情報";
                JSONObject info=get("live/live_info?room_id="+id,262144);
                if(info.has("is_owner"))owner=ownerLabel(info);
                String key=topic(info,id);
                if(key.isEmpty()){retry(15,"ルームの配信開始待ち");continue;}
                listen(key);return;
            }catch(InterruptedException e){return;}
            catch(Exception e){
                if(cancelled)return;
                String label=stage+" "+(e instanceof Status?"HTTP "+((Status)e).code:
                    e instanceof SSLException?"TLS エラー":e instanceof SocketTimeoutException?"応答なし":
                    e instanceof JSONException?"形式不一致":e instanceof ProtocolException?"接続拒否":e instanceof EOFException?"切断":"通信エラー");
                if(e instanceof Status && ((Status)e).code>=400 && ((Status)e).code<500 && ((Status)e).code!=429){
                    status(label+"・設定を確認");return;
                }
                int delay=e instanceof Status && ((Status)e).code==429?90:Math.min(60,3<<Math.min(retries++,5));
                try{retry(delay,label);}catch(InterruptedException stop){return;}
            }
        }
    }
    String giftInfo(){return catalog.source();}
    String info(){return (session==null?"":"公式連携・"+owner+"　")+"ルーム "+(id==0?"確認中":Long.toString(id))+"　WS "+messages+" 件　その他 "+unknown+"　形式不明 "+malformed+"　ギフト一覧 "+catalog.size()+" 件"+(types.isEmpty()?"":"　種類 "+types);}
}
