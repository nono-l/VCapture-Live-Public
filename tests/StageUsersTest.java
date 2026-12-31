package online.vtuder.vcapture;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.lang.reflect.Field;
import org.json.*;
import static online.vtuder.vcapture.RoomTest.eq;

public final class StageUsersTest {
    static final String sample="{\"room_id\":123,\"stage_user_list\":["+
        "{\"user\":{\"user_id\":42,\"name\":\"さくら🌸\"}},"+
        "{\"user\":{\"user_id\":\"42\",\"name\":\"さくら🌸\"}},"+
        "{\"user_id\":99,\"name\":\"同名\"},{\"user_id\":100,\"name\":\"同名\"},"+
        "{\"name\":\"欠落\"},{\"user_id\":0,\"name\":\"無効\"}]}";
    static Field field(Class<?> c,String name)throws Exception{
        Field f=c.getDeclaredField(name);f.setAccessible(true);return f;
    }
    public static void main(String[] args)throws Exception{
        StageUsers.Timing t=new StageUsers.Timing();
        eq(t.waitMs(-100,false),0L);t.begin(100);
        eq(t.waitMs(1000,true),29100L);eq(t.waitMs(1000,false),59100L);
        t.finish(1500,429);eq(t.waitMs(1501,true),179999L);
        t.begin(200000);t.finish(200001,200);eq(t.waitMs(230000,true),0L);
        Map<String,String> users=StageUsers.parse(new JSONObject(sample),123);
        eq(users.size(),3);
        for(String bad:new String[]{"{}",sample.replace("123","456"),"{\"stage_user_list\":[{}]}"}){
            try{StageUsers.parse(new JSONObject(bad),123);throw new AssertionError();}catch(JSONException ok){}
        }
        eq(StageUsers.parse(new JSONObject("{\"stage_user_list\":[]}"),123).size(),0);
        LinkedBlockingQueue<String> seen=new LinkedBlockingQueue<>();
        URL.setURLStreamHandlerFactory(protocol->!"https".equals(protocol)?null:new URLStreamHandler(){
            protected URLConnection openConnection(URL url){
                return new javax.net.ssl.HttpsURLConnection(url){
                    public void connect(){}
                    public void disconnect(){}
                    public boolean usingProxy(){return false;}
                    public String getCipherSuite(){return "";}
                    public java.security.cert.Certificate[] getLocalCertificates(){return null;}
                    public java.security.cert.Certificate[] getServerCertificates(){return null;}
                    public int getResponseCode(){
                        seen.add(getRequestMethod()+" "+url+" "+getRequestProperty("Cookie")+" "+getInstanceFollowRedirects());return 200;
                    }
                    public InputStream getInputStream(){
                        return new ByteArrayInputStream(sample.getBytes(StandardCharsets.UTF_8));
                    }
                };
            }
        });
        RoomInbox box=new RoomInbox();
        box.start(new RoomInbox.Settings("123",true,RoomInbox.AUTO,true,false),true,false);
        RoomStream stream=new RoomStream(box,"123",url->"private");
        field(RoomStream.class,"id").set(stream,123L);
        field(RoomInbox.class,"worker").set(box,stream);
        box.newSubscription(stream,"A");
        stream.startStage();
        StageUsers worker=(StageUsers)field(RoomStream.class,"stageUsers").get(stream);
        try{
            eq(seen.poll(4,TimeUnit.SECONDS),"GET https://www.showroom-live.com/api/live/stage_user_list?room_id=123 null false");
            for(int i=0;i<200 && box.list(false,4).size()!=3;i++)Thread.sleep(10);
            eq(box.list(false,4).size(),3);eq(box.stageStatus(),"壇上API 今回取得 3人");
            RoomInbox.Entry e=box.list(false,4).get(0);
            eq(e.text,"さくら🌸");eq(e.name,"壇上API・初確認");eq(box.show(e),false);eq(box.find(e.serial),null);
            eq(box.screen.comment,null);eq(box.list(false,0).size(),0);
            for(int i=0;i<10;i++)stream.message("MSG A {\"t\":100}","A");
            eq(seen.poll(100,TimeUnit.MILLISECONDS),null);eq(box.list(false,4).size(),3);
            box.stageResult(stream,worker,users,"ok",e.time+1000);eq(box.list(false,4).get(0),e);
            JSONObject event=new JSONObject().put("t",18).put("u",42).put("m","さくら🌸さんが初訪問✨").put("created_at",1704067200L);
            box.visit(event);box.visit(event);eq(box.list(false,4).size(),3);
            eq(box.list(false,4).get(0).name,"初訪問");
            box.visit(event.put("created_at",1704067400L).put("m","さくら🌸さんが再訪問"));
            box.stageResult(stream,worker,users,"ok",e.time+2000);eq(box.list(false,4).size(),4);
            box.stageResult(stream,worker,null,"HTTP 429",e.time+3000);eq(box.list(false,4).size(),4);
            box.newSubscription(stream,"A");eq(box.list(false,4).size(),4);
            stream.stopStage();worker.join(2000);eq(worker.isAlive(),false);
            box.newSubscription(stream,"B");box.stageResult(stream,worker,users,"late",e.time);eq(box.list(false,4).size(),0);
            eq(box.monitor.snapshot().observed,0L);
        }finally{box.close();}
        System.out.println("PASS stage GET, parse, throttling, failure, duplicates, revisits, read-only history, reconnect and cancellation");
    }
}
