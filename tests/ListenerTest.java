package online.vtuder.vcapture;
import java.util.*;
import java.lang.reflect.Field;
import org.json.JSONObject;
import online.vtuder.vcapture.RoomInbox.Entry;

public class ListenerTest {
    static void set(RoomInbox box,String f,boolean v)throws Exception{
        Field field=RoomInbox.class.getDeclaredField(f);field.setAccessible(true);field.setBoolean(box,v);
    }
    public static void main(String[] args)throws Exception{
        RoomInbox b=new RoomInbox();
        RoomGifts cat=new RoomGifts(new JSONObject());
        b.settings=new RoomInbox.Settings("123",true,RoomInbox.PICK,true,false);
        List<String> events=new ArrayList<>();
        b.history=(room,kind,e)->events.add(room+" "+kind+" "+e.uid+" "+e.count);
        set(b,"active",true);
        JSONObject c=new JSONObject().put("t",1).put("ac","A").put("cm","hello").put("u",774);
        Entry e=cat.decode(c);b.accept(e,0);
        ListenerNames.updated(e.uid,new ListenerNames.Profile("local nickname","note"));
        Entry rename=cat.decode(c.put("ac","B"));
        assert ListenerNames.label(rename).equals("【local nickname】 B");
        assert rename.line().equals("B　hello") && rename.details().equals("hello");
        assert ListenerNames.label(cat.decode(c.put("u",775))).equals("B");
        assert RoomInbox.viewerId(c.put("u",0)).isEmpty();
        c.remove("u");assert RoomInbox.viewerId(c.put("user_id","774")).equals("774");
        c.remove("user_id");b.accept(cat.decode(c),1);
        JSONObject visit=new JSONObject().put("t",18).put("m","Bさんが初訪問✨").put("u",774).put("created_at",1704067200);
        b.visit(visit);b.visit(visit);b.accept(cat.decode(visit),2);
        assert b.list(false,4).get(0).uid.equals("774") && b.list(false,3).get(0).uid.equals("774");
        JSONObject g=new JSONObject().put("t",2).put("u",774).put("ac","B").put("n",2).put("g",12);
        b.accept(cat.decode(g),3);Entry old=b.latest(true);b.accept(cat.decode(g.put("n",3)),4);
        assert b.latest(true).count==5 && b.latest(true).uid.equals("774");
        b.mark(old,true);assert b.latest(true).count==3 && b.latest(true).uid.equals("774");
        b.mark(old,false);assert b.latest(true).count==5 && b.latest(true).uid.equals("774");
        assert events.equals(Arrays.asList("123 comment 774 0","123 visit 774 0","123 gift 774 2","123 gift 774 3")):events;
        assert b.showMemo("confirmed") && b.screen.comment.text.equals("confirmed");
        assert b.visible(b.screen.untilComment).comment==null;
        b.pause(true);assert !b.showMemo("hidden");
        set(b,"local",true);b.sample();assert events.size()==4;
        ListenerNames.updated("774",new ListenerNames.Profile("",""));
        assert ListenerNames.label(rename).equals("B");
        System.out.println("PASS IDs, alias, rename, isolation, raw gifts, mark/undo, dedup, preview expiry, simulation");
    }
}
