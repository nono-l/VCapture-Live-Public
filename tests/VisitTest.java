package online.vtuder.vcapture;
import org.json.JSONObject;
import online.vtuder.vcapture.RoomInbox.Entry;
public class VisitTest {
    public static void main(String[] args)throws Exception {
        RoomGifts cat=new RoomGifts(new JSONObject());
        RoomInbox box=new RoomInbox();
        box.sample();
        assert !box.hasItems();
        box.start(new RoomInbox.Settings("123",true,RoomInbox.AUTO,true,false),true,false);
        String message="さくら♡🎀🫧✨さんが初訪問✨";
        JSONObject msg=new JSONObject().put("t",18).put("tt",1).put("u",774).put("m",message)
            .put("me","First visit by Sakura").put("ac","wrong name").put("c","FF6C1A");
        Entry v=cat.decode(msg);
        assert v.event && !v.gift && v.text.equals(message) && v.details().equals(message) && v.line().equals(message);
        assert v.name.equals("イベント");
        assert cat.decode(msg.put("t","18").put("tt",2).put("m","さくらさんのお知らせ")).text.equals("さくらさんのお知らせ");
        for(Object bad:new Object[]{null,JSONObject.NULL,123,true,"","   ",new JSONObject()})
            assert cat.decode(msg.put("m",bad))==null;
        msg.put("m",message);
        assert cat.decode(msg).text.equals(message);
        box.accept(v,200);
        assert box.screen.comment==v;
        assert cat.decode(new JSONObject().put("t",100))==null;
        Entry c=cat.decode(new JSONObject().put("t",1).put("ac","a").put("cm",v.text));
        box.accept(c,210);
        JSONObject gift=new JSONObject().put("t",2).put("ac","t").put("g",123).put("u",55).put("n",2);
        box.accept(cat.decode(gift),220);
        box.accept(cat.decode(gift),230);
        assert box.list(false,0).size()==3;
        assert box.list(false,1).size()==1 && box.list(false,1).get(0)==c;
        assert box.list(false,2).get(0).count==4;
        assert box.list(false,3).get(0)==v;
        assert box.counts().contains("コメ 1　イベント 1　ギフト 1 件 / 4 個");
        box.apply(new RoomInbox.Settings("123",true,RoomInbox.PICK,false,false));
        assert box.show(v) && box.screen.comment==v;
        box.mark(v,true);
        assert box.screen.comment==null && box.list(false,3).isEmpty();
        assert box.list(true,3).get(0)==v && box.list(true,1).isEmpty();
        assert box.counts().contains("イベント 0");
        box.mark(v,false);
        assert box.list(false,3).get(0)==v;
        box.pause(true);assert !box.show(v);
        box.pause(false);assert box.show(v);
        box.apply(new RoomInbox.Settings("456",true,RoomInbox.PICK,true,false));
        assert !box.hasItems();
        box.sample();
        assert box.list(false,4).size()==3;
        assert box.list(false,4).get(1).name.equals("壇上API・初確認");
        for(int i=0;i<510;i++)box.visit(msg.put("created_at",1704067200L+i));
        assert box.list(false,4).size()==500;
        for(int i=1;i<=3;i++)assert box.list(false,i).size()==1;
        for(int i=0;i<2100;i++)box.accept(cat.decode(msg),300+i);
        assert box.list(false,3).size()==2000;
        assert box.counts().contains("上限超過 103 件");
        box.close();
        System.out.println("PASS visits / separate filters / auto / manual / mark / restore / pause / room change / sample / eviction");
    }
}
