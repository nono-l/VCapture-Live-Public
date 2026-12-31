package online.vtuder.vcapture;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/** Full profiles stay on the UI thread. Only opted-in names cross into the renderer. */
final class ListenerNames {
    static final class Profile {
        final String alias,note;
        final boolean onAir;
        Profile(String a,String m){this(a,m,false);}
        Profile(String a,String m,boolean use){alias=a;note=m;onAir=use && !a.trim().isEmpty();}
        boolean empty(){return alias.isEmpty() && note.isEmpty();}
    }
    private static final Profile EMPTY=new Profile("","");
    private static final Map<String,Profile> cache=new HashMap<>();
    private static final Map<String,String> publicNames=new ConcurrentHashMap<>();
    private static volatile int version;
    static volatile boolean ready;
    static void loaded(Map<String,Profile> profiles){
        if(ready)return;
        cache.putAll(profiles);
        for(Map.Entry<String,Profile> e:profiles.entrySet()){
            if(e.getValue().onAir)publicNames.put(e.getKey(),e.getValue().alias);
        }
        ready=true;version++;
    }
    static int revision(){return version;}
    static Profile get(String uid){Profile p=cache.get(uid);return p==null?EMPTY:p;}
    static String label(RoomInbox.Entry row){
        String nickname=get(row.uid).alias;
        return nickname.isEmpty()?row.name:"【"+nickname+"】 "+row.name;
    }
    static void updated(String uid,Profile p){
        if(uid.isEmpty())return;
        if(p.empty())cache.remove(uid);else cache.put(uid,p);
        if(p.onAir)publicNames.put(uid,p.alias);else publicNames.remove(uid);
        version++;
    }
    static String publicName(String uid,String original){
        if(uid.isEmpty())return original;
        // Never flash a stored user's original name while opening the database.
        if(!ready)return "リスナー";
        String alias=publicNames.get(uid);
        return alias==null?original:alias;
    }
    static String publicVisit(String uid,String original){
        String replacement=publicName(uid,"");
        return replacement.isEmpty()?original:RoomInbox.renamedVisit(original,replacement);
    }
    static String publicText(RoomInbox.Entry row){
        if(!row.event || row.memo)return row.text;
        if(row.listener && row.name.startsWith("壇上"))return publicName(row.uid,row.text);
        return publicVisit(row.uid,row.text);
    }
}
