package online.vtuder.vcapture;

import java.io.*;
import java.net.*;
import java.util.*;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;

/** Public stage snapshots, independent of the socket and presenter queue. */
final class StageUsers extends Thread {
    private final RoomStream source;
    private final RoomInbox inbox;
    private final long room;
    private final Timing timing;
    private volatile HttpsURLConnection connection;
    private volatile boolean stopped;
    private boolean requested;

    // Shared across socket reconnects. Coalesce pushes and retain the HTTP backoff.
    static final class Timing {
        private long earliest,periodic;
        private boolean started;
        private int failures;
        synchronized long waitMs(long now,boolean push){
            if(!started)return 0;
            return Math.max(0,(push?earliest:periodic)-now);
        }
        synchronized void begin(long now){
            started=true;earliest=now+30000;
            periodic=now+60000;
        }
        synchronized void finish(long now,int code){
            if(code==200){failures=0;return;}
            long delay=code==429?180000:code==401||code==403||code==404?300000:
                Math.min(300000,60000L<<Math.min(failures++,3));
            earliest=periodic=now+delay;
        }
    }
    StageUsers(RoomStream stream,RoomInbox box,long id,Timing schedule){
        super("SHOWROOM stage");source=stream;inbox=box;room=id;timing=schedule;
    }
    synchronized void refresh(){requested=true;notifyAll();}
    void cancelFetch(){
        stopped=true;interrupt();
        HttpsURLConnection c=connection;
        if(c!=null)new Thread(()->{try{c.disconnect();}catch(RuntimeException ignored){}},"Close stage").start();
    }
    private static long now(){return System.nanoTime()/1000000L;}
    private synchronized boolean due()throws InterruptedException{
        while(!stopped){
            long delay=timing.waitMs(now(),requested);
            if(delay<=0){requested=false;timing.begin(now());return true;}
            wait(delay);
        }
        return false;
    }
    static Map<String,String> parse(JSONObject data,long id)throws JSONException{
        if(data.has("room_id") && data.optLong("room_id",-1)!=id)throw new JSONException("room");
        JSONArray list=data.getJSONArray("stage_user_list");
        Map<String,String> users=new LinkedHashMap<>();
        for(int i=0;i<Math.min(500,list.length());i++){
            JSONObject row=list.optJSONObject(i);
            if(row==null)continue;
            JSONObject user=row.optJSONObject("user");
            if(user==null && row.has("user"))continue;
            if(user==null)user=row;
            String uid=user.optString("user_id","");
            String name=RoomInbox.clean(user.opt("name"),64);
            if(uid.matches("[1-9][0-9]{0,19}") && !name.isEmpty())users.put(uid,name);
        }
        if(list.length()>0 && users.isEmpty())throw new JSONException("users");
        return users;
    }
    public void run(){
        try{
            while(due()){
                int code=0;
                Map<String,String> users=null;
                String label;
                try{
                    if(stopped || !inbox.current(source))return;
                    HttpsURLConnection c=(HttpsURLConnection)URI.create(ShowroomPolicy.HOME+"api/live/stage_user_list?room_id="+room).toURL().openConnection();
                    connection=c;
                    if(stopped)return;
                    c.setUseCaches(false);c.setInstanceFollowRedirects(false);
                    c.setConnectTimeout(6500);c.setReadTimeout(7500);
                    c.setRequestProperty("Accept","application/json");
                    c.setRequestProperty("User-Agent","VCaptureLive/0.8.34 (Android)");
                    code=c.getResponseCode();
                    if(code==200){
                        ByteArrayOutputStream out=new ByteArrayOutputStream();
                        long deadline=now()+15000;
                        try(InputStream in=c.getInputStream()){
                            byte[] buf=new byte[8192];
                            for(int n;(n=in.read(buf))!=-1;){
                                if(stopped)return;
                                if(now()>deadline || out.size()+n>1048576)throw new IOException();
                                out.write(buf,0,n);
                            }
                        }
                        users=parse(new JSONObject(new String(out.toByteArray(),StandardCharsets.UTF_8)),room);
                        label="今回取得 "+users.size()+"人";
                    }else label="HTTP "+code;
                }catch(JSONException | StackOverflowError e){code=0;label="形式不一致";}
                catch(IOException | RuntimeException e){code=0;label="通信エラー";}
                finally{
                    HttpsURLConnection c=connection;connection=null;
                    if(c!=null)try{c.disconnect();}catch(RuntimeException ignored){}
                }
                if(stopped)return;
                timing.finish(now(),code);
                inbox.stageResult(source,this,users,label,System.currentTimeMillis());
            }
        }catch(InterruptedException ignored){}
    }
}
