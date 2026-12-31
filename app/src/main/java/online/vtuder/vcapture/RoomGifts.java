package online.vtuder.vcapture;
import java.util.*;
import org.json.*;

/** Paid item catalog values are estimates. A free item can have nonzero points. */
final class RoomGifts {
    private final Map<String,JSONObject> gifts=new HashMap<>();
    RoomGifts(JSONObject data){
        Iterator<?> keys=data.keys();
        while(keys.hasNext()){
            String name=String.valueOf(keys.next());if(name.equals("enquete"))continue;
            JSONArray items=data.optJSONArray(name);if(items==null)continue;
            for(int i=0;i<items.length();i++){
                JSONObject entry=items.optJSONObject(i);
                if(entry==null)continue;
                String id=entry.optString("gift_id","");
                if(id.matches("[0-9]{1,15}"))gifts.put(id,entry);
            }
        }
    }
    // Only fixed field labels are retained. Neither the raw message nor sender data is logged.
    private volatile String source="";
    String source(){return source;}
    int size(){return gifts.size();}
    private static boolean free(JSONObject o){
        return o!=null && (o.optBoolean("free",false) || "1".equals(o.optString("free","")));
    }
    private static long amount(JSONObject o,String key){
        String s=o.optString(key,"");
        return s.matches("[1-9][0-9]{0,8}")?Long.parseLong(s):-1;
    }
    private static final class Field {
        String value="",origin="なし";
        void find(JSONObject data,String where,boolean picture,String... keys){
            if(data==null || !value.isEmpty())return;
            for(String key:keys){
                Object field=data.opt(key);
                String result=picture?GiftImages.url(field):RoomInbox.clean(field,36);
                if(!result.isEmpty()){value=result;origin=where+"("+key+")";return;}
            }
        }
    }
    RoomInbox.Entry decode(JSONObject o){
        String kind=o.optString("t",""),uid=RoomInbox.viewerId(o);
        if("18".equals(kind)){
            String message=RoomEvents.message(o);
            return message.isEmpty()?null:RoomInbox.Entry.event(message,uid);
        }
        String who=RoomInbox.clean(o.opt("ac"),64);if(who.isEmpty())who="リスナー";
        if(kind.equals("1")){
            String text=RoomInbox.clean(o.opt("cm"),400);
            if(!text.isEmpty())return new RoomInbox.Entry(who,text,0,0,"",-1,false,"",uid);
        }else if(kind.equals("2")){
            JSONObject nested=o.optJSONObject("gift");
            if(nested==null)nested=o.optJSONObject("g");
            if(nested==null)nested=o.optJSONObject("gift_info");
            long count=amount(o,"n");
            if(count<0 && !o.has("n"))count=amount(o,"num");
            if(count<0 && !o.has("n") && nested!=null)count=amount(nested,"num");
            if(count<=0){source="直近のギフトJSON　個数を取得できません";return null;}
            String id=o.optString("g","");
            String idKey="g";
            if(!id.matches("[0-9]{1,15}")){id=o.optString("gift_id","");idKey="gift_id";}
            if(!id.matches("[0-9]{1,15}") && nested!=null){
                id=nested.optString("gift_id",nested.optString("id",""));idKey="ギフト内";
            }
            if(!id.matches("[0-9]{1,15}")){id="";idKey="なし";}
            JSONObject item=gifts.get(id);
            Field title=new Field(),pic=new Field();
            title.find(o,"JSON",false,"gift_name","giftName","gn");
            title.find(nested,"JSON内",false,"gift_name","name","giftName");
            title.find(item,"一覧",false,"gift_name","name");
            pic.find(o,"JSON",true,"gift_image","gift_image_url","gift_image_file","gift_image_filename",
                "gift_image_file_name","gift_file_name","gift_img","giftImage","giftImageUrl","gi");
            pic.find(nested,"JSON内",true,"image","image_url","image2","gift_image","gift_image_url","file_name","filename");
            // A generic field can be an avatar. Only use a gift path or an ID-matched filename.
            if(pic.value.isEmpty())for(String key:new String[]{"image","image_url","image2","image_file_name","image_filename","img"}){
                String raw=o.optString(key,"");
                if(raw.contains("/image/gift/") || (!id.isEmpty() && (raw.startsWith(id+"_") || raw.startsWith(id+"."))))
                    pic.find(o,"JSON",true,key);
                if(!pic.value.isEmpty())break;
            }
            pic.find(item,"一覧",true,"image","image_url","image2","gift_image");

            String name=title.value,image=pic.value;
            if(name.isEmpty())name=id.isEmpty()?"ギフト":"ギフト #"+id;
            boolean free=free(o) || free(nested) || free(item);
            long price=-1;String origin="不明";
            JSONObject[] tables={o,nested,item};
            String[] labels={"JSON","JSON内","一覧"};
            for(int i=0;i<tables.length && price<0;i++){
                if(tables[i]==null)continue;
                for(String key:new String[]{"unit_price","gift_price","price"}){
                    if(i==0 && "price".equals(key))continue;
                    price=amount(tables[i],key);
                    if(price>0){origin=labels[i]+"("+key+")";break;}
                }
            }
            boolean estimate=false;
            // A catalog unit is more specific than a generic amount in the event.
            for(int i=tables.length-1;i>=0 && price<0;i--){
                if(tables[i]==null)continue;
                String key=i==0 && amount(o,"price")>0?"price":"point";
                price=amount(tables[i],key);
                if(price>0){estimate=key.equals("point");origin=labels[i]+"("+key+")";}
            }
            source="直近のギフト　ID "+idKey+"　名前 "+title.origin+"　画像 "+pic.origin+"　単価 "+(free?"無料":origin);
            String group=!uid.isEmpty() && id.matches("[0-9]{1,15}")?uid+"/"+id:"";
            return new RoomInbox.Entry(who,name,count,count,group,free?0:price,estimate,image,uid);
        }
        return null;
    }
}
