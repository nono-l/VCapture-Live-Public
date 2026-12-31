package online.vtuder.vcapture;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.*;
import org.json.*;
import online.vtuder.vcapture.LanServer.Result;
import online.vtuder.vcapture.RoomInbox.Entry;

/** One operator per QR. Never exposes publisher data, session cookies or room credentials. */
final class RemoteDesk implements LanServer.Control {
    interface Picture {byte[] png(String key);}
    final String pin=String.format(Locale.US,"%06d",new SecureRandom().nextInt(1000000));
    private final String token=UUID.randomUUID().toString();
    private final RoomInbox inbox;
    private final LivePreview video;
    private final boolean test;
    private final Picture pictures;
    private final RemoteTools tools;
    volatile boolean allowMic;
    private volatile boolean closed;
    private volatile String operator;
    private volatile long last;
    private volatile int failures;
    private static final int PAGE=40;

    RemoteDesk(RoomInbox box,LivePreview output,boolean rehearsal,Picture art,RemoteTools control){
        tools=control;
        inbox=box;video=output;test=rehearsal;pictures=art;
    }
    String status(){
        if(closed)return "接続終了";
        if(operator==null)return failures>=5?"接続をロックしました。終了して新しいQRを発行してください。":"2台目の接続待ち";
        return (LanStats.now()-last<6000?"接続中　":"応答待ち　")+operator+(video.current()==null?"":"　映像確認中");
    }
    public synchronized void close(){if(!closed){closed=true;operator=null;video.stop();}}
    private static Result data(String code,String type,String text){
        return new Result(code,type,text.getBytes(StandardCharsets.UTF_8));
    }
    private static Result text(String value){return data("200 OK","text/plain; charset=utf-8",value);}
    private static Result denied(){return data("403 Forbidden","text/plain","denied");}
    private static Result stale(){return data("409 Conflict","text/plain","changed");}
    private static long number(String value){
        if(value==null || !value.matches("[0-9]{1,17}"))return -1;
        return Long.parseLong(value);
    }
    private Result media(String path,String peer){
        if(!peer.equals(operator) || !path.startsWith("media/"+token+"/"))return null;
        String file=path.substring(7+token.length());
        if(file.startsWith("gift-") && pictures!=null){
            Entry e=inbox.find(number(file.substring(5)));
            if(e==null || e.image.isEmpty())return null;
            byte[] png=pictures.png(e.image);
            return png==null?null:new Result("200 OK","image/png",png);
        }
        LanMux mux=video.current();
        if(mux==null)return null;
        if(file.equals("live.m3u8")){
            String playlist=mux.playlist();
            return playlist==null?null:data("200 OK","application/vnd.apple.mpegurl",playlist);
        }
        byte[] bytes=mux.get(file);
        return bytes==null?null:new Result("200 OK","video/mp2t",bytes);
    }
    private synchronized Result pair(String peer,String candidate){
        if(closed || operator!=null || failures>=5)return denied();
        if(!pin.equals(candidate)){failures++;return denied();}
        last=LanStats.now();operator=peer;
        return text(token);
    }
    public Result request(String verb,String path,String peer,String host,String[] headers){
        if(closed || !inbox.openForRemote())return null;
        try{
            if(verb.equals("GET") || verb.equals("HEAD"))return media(path,peer);
            if(!verb.equals("POST"))return null;
            Map<String,String> fields=new HashMap<>();
            for(int i=1;i<headers.length;i++){
                int pos=headers[i].indexOf(':');if(pos<=0)return denied();
                String key=headers[i].substring(0,pos).toLowerCase(Locale.ROOT);
                if(!key.equals(key.trim()) || fields.put(key,headers[i].substring(pos+1).trim())!=null)return denied();
            }
            if(!("http://"+host).equals(fields.get("origin")) || fields.containsKey("transfer-encoding") ||
               !"0".equals(fields.getOrDefault("content-length","0")) || !"1".equals(fields.get("x-vcapture")))return denied();
            if(path.equals("pair"))return pair(peer,fields.get("x-pin"));
            if(!peer.equals(operator) || !token.equals(fields.get("x-remote")))return denied();
            last=LanStats.now();
            if(path.equals("list"))return list(fields);
            if(path.equals("screen-hide") || path.equals("mic-on") || path.equals("mic-off") || path.equals("caption-set") || path.equals("caption-hide"))
                return text(tools.edit(path,fields,()->!closed && peer.equals(operator) && inbox.openForRemote(),()->allowMic));
            synchronized(this){
                if(closed)return denied();
                if(path.equals("watch"))return text(Integer.toString(video.enable()));
                if(path.equals("keep"))return text(Integer.toString(video.refresh()));
                if(path.equals("unwatch")){video.stop();return text("ok");}
                synchronized(inbox){
                    if(!inbox.openForRemote())return denied();
                    if(path.equals("pause") || path.equals("resume")){
                        boolean pause=path.equals("pause");
                        if(!inbox.overlay() || inbox.paused==pause)return stale();
                        inbox.pause(pause);return text("ok");
                    }
                    long id=number(fields.get("x-item"));
                    if(path.equals("visit-show") || path.equals("visit-hide")){
                        Entry visit=inbox.findVisit(id);
                        if(visit==null)return stale();
                        boolean ok=path.equals("visit-show")?inbox.showVisit(visit):inbox.hide(visit);
                        return ok?text("ok"):stale();
                    }
                    Entry item=inbox.find(id);
                    if(item==null)return stale();
                    switch(path){
                    case "show":return inbox.show(item)?text("ok"):stale();
                    case "hide":return inbox.hide(item)?text("ok"):stale();
                    case "done":case "restore":
                        boolean done=path.equals("done");
                        if(item.done==done)return stale();
                        inbox.mark(item,done);return text("ok");
                    default:return null;
                    }
                }
            }
        }catch(JSONException | RuntimeException ignored){return stale();}
    }
    private Result list(Map<String,String> h)throws JSONException{
        int kind=(int)number(h.get("x-kind")),page=(int)number(h.get("x-page"));
        boolean done="1".equals(h.get("x-done"));
        if(kind<0 || kind>4 || page<0 || page>100)return stale();
        JSONObject result=new JSONObject();
        String toolRev=tools.snapshot(result,allowMic);
        List<Entry> rows;
        RoomInbox.Display live;
        synchronized(inbox){
            live=inbox.visible(LanStats.now());
            String rev=inbox.revision+"-"+toolRev;
            if(rev.equals(h.get("x-revision")))return text("same");
            List<Entry> all=inbox.list(done,kind);
            int pages=Math.max(1,(all.size()+PAGE-1)/PAGE);
            page=Math.min(page,pages-1);
            int end=all.size()-page*PAGE;
            rows=new ArrayList<>(all.subList(Math.max(0,end-PAGE),end));
            if(kind==4)result.put("stage",inbox.stageStatus());
            result.put("rev",rev).put("pages",pages).put("page",page).put("count",all.size())
                .put("test",test).put("state",inbox.state).put("trial",inbox.testing()).put("counts",inbox.counts())
                .put("paused",inbox.paused).put("overlay",inbox.overlay()).put("gifts",inbox.settings.gifts)
                .put("automatic",inbox.settings.mode==RoomInbox.AUTO);
        }
        JSONArray list=new JSONArray();
        for(int i=rows.size()-1;i>=0;i--){
            Entry e=rows.get(i);
            JSONObject row=new JSONObject().put("id",Long.toString(e.serial)).put("at",e.time)
                .put("name",e.name).put("text",e.text).put("gift",e.gift)
                .put("shown",live.comment==e || live.gift==e);
            if(kind==4)row.put("clock",RoomInbox.visitClock(e));
            if(e.gift){
                row.put("amount",e.remoteAmount());
                row.put("image",!e.image.isEmpty() && inbox.images!=null && inbox.images.lookup(e.image)!=null);
            }
            list.put(row);
        }
        result.put("rows",list);
        return data("200 OK","application/json; charset=utf-8",result.toString());
    }
}
