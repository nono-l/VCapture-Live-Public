package online.vtuder.vcapture;

import java.net.URLDecoder;
import java.util.Map;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;
import org.json.*;

/** Session-scoped controls. Actions are applied on the host UI thread, never from the HTTP worker. */
final class RemoteTools {
    static final class Title {
        final String text; final boolean top,large;
        Title(String text,boolean top,boolean large){this.text=text.trim();this.top=top;this.large=large;}
    }
    interface SwitchMic {String apply(boolean on);}
    private final Executor main;
    final Commentary mix;
    private final SwitchMic change;
    private final BooleanSupplier usable;
    volatile boolean pass;
    volatile ScreenPause sharing;
    volatile Title title;
    private int edition;
    RemoteTools(Executor main,Commentary mix,SwitchMic change,BooleanSupplier usable){
        this.main=main;this.mix=mix;this.change=change;this.usable=usable;
    }
    synchronized void set(Title value){title=value;edition++;}
    synchronized String snapshot(JSONObject model,boolean allowed)throws JSONException{
        LiveMic mic=mix.mic;
        synchronized(mic){
            model.put("mic",mic.state().name()).put("micRev",mic.revision()).put("voice",mix.voice)
                 .put("allowMic",allowed).put("canTitle",!pass).put("titleRev",edition)
                 .put("caption",pass||title==null?"":title.text).put("upper",title!=null&&title.top).put("large",title!=null&&title.large);
            ScreenPause p=sharing;
            String id=p==null?"":p.id;
            boolean covered=p!=null && p.hidden();
            boolean sent=p!=null && p.confirmed();
            model.put("screen",id).put("covered",covered).put("shielded",sent);
            return edition+"-"+mic.revision()+"-"+mix.voice+"-"+allowed+"-"+pass+"-"+id+"-"+covered+"-"+sent;
        }
    }
    String edit(String op,Map<String,String> h,BooleanSupplier connected,BooleanSupplier allowed){
        long expiry=System.nanoTime()+2000000000L;
        FutureTask<String> request=new FutureTask<>(()->{
            if(!connected.getAsBoolean() || !usable.getAsBoolean() || System.nanoTime()>expiry)return "stale";
            if(op.equals("screen-hide")){
                ScreenPause p=sharing;
                if(p==null || !p.id.equals(h.get("x-item")))return "stale";
                p.hide();return "ok";
            }
            if(op.equals("mic-on") || op.equals("mic-off")){
                boolean on=op.equals("mic-on");
                if(on && !allowed.getAsBoolean())return "locked";
                LiveMic mic=mix.mic;
                synchronized(mic){
                    if(!Integer.toString(mic.revision()).equals(h.get("x-edit")))return "stale";
                    return change.apply(on);
                }
            }
            synchronized(this){
                if(pass)return "pass";
                if(!Integer.toString(edition).equals(h.get("x-edit")))return "stale";
                if(op.equals("caption-hide")){set(null);return "ok";}
                if(!op.equals("caption-set"))return "invalid";
                String raw=h.getOrDefault("x-caption","");
                if(raw.length()>1200)return "invalid";
                String value=URLDecoder.decode(raw,"UTF-8").replace("\r\n","\n").replace('\r','\n');
                if(value.trim().isEmpty() || value.length()>90 || value.split("\n",-1).length>3 ||
                    value.replace("\n","").matches("(?s).*[\\p{Cc}\\p{Zl}\\p{Zp}\\uFFFD].*"))return "invalid";
                set(new Title(value,"1".equals(h.get("x-upper")),"1".equals(h.get("x-large"))));return "ok";
            }
        });
        main.execute(request);
        try{return request.get(2200,TimeUnit.MILLISECONDS);}
        catch(Exception ignored){request.cancel(false);return "stale";}
    }
}
