package online.vtuder.vcapture;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.*;
import org.json.*;

/** Resolve one SHOWROOM OBS access key for one start. Never persist the returned pair. */
final class ShowroomAccess {
    private static final String API="https://www.showroom-live.com/api/obs/streaming_info?obs_key=";
    private static final int MAX=65536;
    private volatile HttpsURLConnection connection;
    private volatile boolean cancelled;

    static String validate(String value)throws Trace.Fault{
        String k=value==null?"":value.trim();
        if(k.isEmpty() || k.length()>4096 || k.contains("://") || k.matches(".*[\\p{Cntrl}\\s].*") ||
           k.indexOf('\n')>=0 || k.indexOf('\r')>=0)
            throw new Trace.Fault("SHOWROOMの「OBS」タブにあるアクセスキーだけを入力してください。");
        return k;
    }
    private static Trace.Fault invalid(){
        return new Trace.Fault("SHOWROOMから配信先を取得できません。OBSアクセスキーと配信ルームの状態を確認してください。");
    }
    static Publisher.Endpoint parse(byte[] data)throws Trace.Fault{
        if(data.length==0 || data.length>MAX)throw invalid();
        try{
            JSONObject obj=new JSONObject(new String(data,StandardCharsets.UTF_8));
            Object url=obj.opt("streaming_url_rtmp"),key=obj.opt("streaming_key");
            if(!(url instanceof String) || !(key instanceof String))throw invalid();
            String address=((String)url).trim(),token=((String)key).trim();
            if(token.isEmpty() || token.equalsIgnoreCase("null") || address.isEmpty() ||
               token.indexOf('\0')>=0 || token.contains("://"))throw invalid();
            return new Publisher.Endpoint(address,token);
        }catch(JSONException|IOException|RuntimeException bad){throw invalid();}
    }
    void cancel(){
        cancelled=true;
        final HttpsURLConnection c=connection;
        if(c!=null)new Thread(()->{try{c.disconnect();}catch(RuntimeException ignored){}},"SHOWROOM stop").start();
    }
    private void check()throws Trace.Fault{
        if(cancelled)throw new Trace.Fault("配信先の取得を中止しました。");
    }
    Publisher.Endpoint fetch(String access)throws Trace.Fault{
        check();
        String token=validate(access);
        HttpsURLConnection c=null;
        try{
            URL url=new URL(API+URLEncoder.encode(token,"UTF-8").replace("+","%20"));
            c=(HttpsURLConnection)url.openConnection();
            connection=c;check();
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(10000);c.setReadTimeout(12000);
            c.setRequestMethod("GET");
            c.setRequestProperty("Accept","application/json");
            c.setRequestProperty("Cache-Control","no-store");
            c.setRequestProperty("User-Agent","VCaptureLive/0.8.34 (Android)");
            int status=c.getResponseCode();
            check();
            if(status!=200){
                String advice=status==429?"時間をあけて再試行してください。":
                    status>=500?"時間をあけて再試行してください。":
                    status>=300 && status<400?"転送先にはアクセスキーを送信しません。":
                    "「OBS」タブのアクセスキーと配信ルームの状態を確認してください。";
                throw new Trace.Fault("SHOWROOM 配信先取得 HTTP "+status+"  "+advice);
            }
            ByteArrayOutputStream body=new ByteArrayOutputStream();
            byte[] block=new byte[4096];
            long deadline=System.nanoTime()+15000000000L;
            try(InputStream stream=c.getInputStream()){
                for(int n;(n=stream.read(block))!=-1;){
                    check();
                    if(System.nanoTime()>deadline)throw new SocketTimeoutException();
                    if(n>MAX-body.size())throw invalid();
                    body.write(block,0,n);
                }
            }
            check();
            return parse(body.toByteArray());
        }catch(Trace.Fault e){throw e;}
        catch(SocketTimeoutException e){throw new Trace.Fault("SHOWROOM配信先の取得がタイムアウトしました。");}
        catch(SSLException e){throw new Trace.Fault("SHOWROOMへのHTTPS接続に失敗しました。端末の日時と回線を確認してください。");}
        catch(IOException|RuntimeException e){throw new Trace.Fault("SHOWROOM配信先を取得できません。通信環境を確認してください。");}
        finally{
            connection=null;
            if(c!=null)try{c.disconnect();}catch(RuntimeException ignored){}
        }
    }
}
