package online.vtuder.vcapture;

import android.graphics.Bitmap;
import org.json.*;
import java.util.*;

/** Local preferences are isolated per project. Renderers only see a finished Look. */
final class AvatarLook {
    static final String[] GROUP={"衣装の赤","帯の緑","リボン","髪と耳","しっぽ","全体の指定色"};
    static final int ALL=GROUP.length-1;
    static final int[] BASE={0xa02f32,0x195044,0x992a35,0xe1e1e0,0xe3e3e3,0xa02f32};
    static final class Style {
        String alias="";
        boolean badge;
        final int[] from=BASE.clone(),to={-1,-1,-1,-1,-1,-1},strength={100,100,100,80,85,100};
        Style(){}
        Style(String encoded){
            try{
                JSONObject o=new JSONObject(encoded);
                alias=OverlayLabel.clean(o.optString("alias",""),32);badge=o.optBoolean("badge",false);
                for(int i=0;i<GROUP.length;i++){
                    int x=o.optInt("from"+i,-1),y=o.optInt("to"+i,-1);
                    if(x>=0 && x<=0xffffff)from[i]=x;
                    if(y>=0 && y<=0xffffff)to[i]=y;
                    strength[i]=Math.min(100,Math.max(0,o.optInt("power"+i,strength[i])));
                }
            }catch(JSONException ignored){}
        }
        String encode(){
            JSONObject o=new JSONObject();
            try{
                o.put("alias",alias).put("badge",badge);
                for(int i=0;i<GROUP.length;i++)o.put("from"+i,from[i]).put("to"+i,to[i]).put("power"+i,strength[i]);
            }catch(JSONException impossible){throw new IllegalStateException(impossible);}
            return o.toString();
        }
        String display(AvatarRig rig){return alias.isEmpty()?rig.name:alias;}
        boolean matches(int i,String clip){
            switch(i){
                case 0:return clip.matches("clip_part_(torso|skirt|skirt_panel_[flr]|skirt_frill_[blr]|arm_[lr]|drape_[lr])");
                case 1:return clip.equals("clip_part_torso") || clip.equals("clip_part_skirt");
                case 2:return clip.matches("clip_part_(bow|leg)_[lr]");
                case 3:return clip.matches("clip_part_(twintail_[lr]|hair_back|ear_[lr]|head)");
                case 4:return clip.equals("clip_part_tail");
                default:return true;
            }
        }
        AvatarDye dye(AvatarRig.Part p){
            ArrayList<AvatarDye.Rule> list=new ArrayList<>();
            for(int i=0;i<GROUP.length;i++){
                if(to[i]<0 || strength[i]==0 || !matches(i,p.id))continue;
                list.add(new AvatarDye.Rule(from[i],to[i],i==3?24:i==4?48:34,strength[i]));
            }
            if(list.isEmpty())return p.dye;
            if(p.id.equals("clip_part_head"))list.add(new AvatarDye.Rule(0xffe2d3,-1,38,100));
            return new AvatarDye(list.toArray(new AvatarDye.Rule[0]));
        }
    }
    final Style style;
    final OverlayLabel label;
    final Map<AvatarRig.Part,Map<String,Bitmap>> colors=new HashMap<>();
    AvatarLook(AvatarRig rig,Style settings){
        style=new Style(settings.encode());label=style.badge?new OverlayLabel(style.display(rig),5):null;
        long pixels=0;
        for(AvatarRig.Part p:rig.parts){
            if(p.parent==null)continue;
            AvatarDye dye=style.dye(p);if(dye==null)continue;
            Set<String> ids=new HashSet<>();ids.add(p.asset);p.variants(ids);
            for(JSONObject o:new JSONObject[]{p.blink,p.lip})if(o!=null)
                for(String key:new String[]{"closedId","openId","halfId"})ids.add(o.optString(key,""));
            for(int i=0;i<rig.faceData.length();i++){
                JSONObject map=rig.faceData.optJSONObject(i).optJSONObject("parts");
                if(map!=null)ids.add(map.optString(p.id,""));
            }
            Map<String,Bitmap> variants=new HashMap<>();
            for(String id:ids){
                Bitmap original=rig.images.get(id);if(original==null)continue;
                if((pixels+=(long)original.getWidth()*original.getHeight())>12000000)throw new IllegalArgumentException("染色対象が大きすぎます");
                variants.put(id,dye.apply(original));
            }
            colors.put(p,variants);
        }
    }
    AvatarLook(AvatarRig rig,AvatarLook old,Style newName){
        style=new Style(old.style.encode());style.alias=OverlayLabel.clean(newName.alias,32);style.badge=newName.badge;
        label=style.badge?new OverlayLabel(style.display(rig),5):null;
        colors.putAll(old.colors);
    }
    Bitmap image(AvatarRig.Part p,String id,Bitmap fallback){
        Map<String,Bitmap> variants=colors.get(p);
        if(variants==null)return fallback;
        Bitmap b=variants.get(id);return b==null?fallback:b;
    }
}
