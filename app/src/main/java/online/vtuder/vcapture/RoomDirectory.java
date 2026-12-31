package online.vtuder.vcapture;

import java.io.*;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.*;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;

/** Public discovery. Only display fields are sent to the local page. */
final class RoomDirectory {
    static final String LIVE=ShowroomPolicy.HOME+"onlive";
    static final String LOCAL="https://vcapture.invalid/";
    final Map<String,String> names=new LinkedHashMap<>();
    private final JSONArray cards=new JSONArray();

    static String officialRoom(String url){
        if(!ShowroomPolicy.page(url))return "";
        String path=URI.create(url).getRawPath();
        if(path==null || !(path.startsWith("/r/") || path.equals("/room/profile") ||
            path.equals("/room/profile/") || path.equals("/room/fan_club")))return "";
        return RoomInbox.normalize(url);
    }
    String choice(String url){
        if(url==null || !url.startsWith(LOCAL+"pick/"))return "";
        String id=url.substring((LOCAL+"pick/").length());
        return names.containsKey(id)?id:"";
    }
    private static String picture(String url){
        return url.length()<600 && url.matches("https://static[.]showroom-live[.]com/image/room/[a-zA-Z0-9_./~-]+([?]v=[0-9]+)?")
            && !url.contains("..")?url:"";
    }
    RoomDirectory(JSONObject data)throws JSONException{
        JSONArray sections=data.getJSONArray("onlives");
        Map<String,JSONArray> tags=new LinkedHashMap<>();
        for(int i=0;i<sections.length();i++){
            JSONObject section=sections.optJSONObject(i);
            if(section==null)continue;
            JSONArray lives=section.optJSONArray("lives");
            if(lives==null)continue;
            String group=RoomInbox.clean(section.opt("genre_name"),24);
            for(int j=0;j<lives.length();j++){
                JSONObject item=lives.optJSONObject(j);
                if(item==null || item.optInt("premium_room_type",0)!=0)continue;
                String id=item.optString("room_id","");
                if(!id.matches("[1-9][0-9]{0,11}"))continue;
                JSONArray categories=tags.get(id);
                if(categories==null){
                    String name=RoomInbox.clean(item.opt("main_name"),96);
                    if(name.isEmpty())name=RoomInbox.clean(item.opt("room_name"),96);
                    if(name.isEmpty())name=RoomInbox.clean(item.opt("room_url_key"),96);
                    if(name.isEmpty())continue;
                    String image=picture(item.optString("image_square",""));
                    if(image.isEmpty())image=picture(item.optString("image",""));
                    categories=new JSONArray();tags.put(id,categories);names.put(id,name);
                    cards.put(new JSONObject().put("id",id).put("name",name).put("image",image)
                        .put("genre",RoomInbox.clean(item.opt("genre_name"),24)).put("groups",categories));
                }
                if(!group.isEmpty())categories.put(group);
            }
        }
    }
    String render(String template){
        return template.replace("ROOMS_JSON",cards.toString().replace("<","\\u003c").replace(">","\\u003e").replace("&","\\u0026"));
    }
    static String read(InputStream in,int maximum)throws IOException{
        try(InputStream input=in;ByteArrayOutputStream data=new ByteArrayOutputStream()){
            byte[] buf=new byte[16384];int n;
            while((n=input.read(buf))!=-1){
                if(data.size()+n>maximum || Thread.currentThread().isInterrupted())throw new IOException();
                data.write(buf,0,n);
            }
            return new String(data.toByteArray(),StandardCharsets.UTF_8);
        }
    }
    static RoomDirectory fetch()throws Exception{
        HttpsURLConnection c=(HttpsURLConnection)URI.create(ShowroomPolicy.HOME+"api/live/onlives").toURL().openConnection();
        try{
            c.setConnectTimeout(6500);c.setReadTimeout(9000);
            c.setUseCaches(false);c.setInstanceFollowRedirects(false);
            c.setRequestProperty("Accept","application/json");
            c.setRequestProperty("Accept-Language","ja-JP,ja;q=0.9");
            c.setRequestProperty("Cache-Control","no-cache");
            c.setRequestProperty("User-Agent","VCaptureLive/0.8.34 (Android)");
            if(c.getResponseCode()!=200)throw new IOException();
            return new RoomDirectory(new JSONObject(read(c.getInputStream(),6*1024*1024)));
        }finally{c.disconnect();}
    }
}
