package online.vtuder.vcapture;

import java.util.Collections;
import org.json.JSONObject;
import online.vtuder.vcapture.RoomInbox.Entry;

public class MemoTest {
    static void checkScroll(int size,int max,int lines,int chars,int fps){
        MemoScroll s=new MemoScroll(size,max,lines,chars);
        assert s.height<=max && s.tileHeight<=2*max;
        assert s.durationMs>=10000;
        if(size<=max)assert s.travel==0 && s.moveMs==0;
        int prev=0,tiles=1,frames=0;
        float[] uv=new float[16];long end=0,last=0;
        for(int n=0;n<=fps*(s.durationMs/1000+2);n++){
            long now=n*1000L/fps;
            if(!s.advance(now,false)){end=now;break;}
            if(s.newTile())tiles++;
            s.texture(uv);
            int a=Math.round((uv[13]+uv[5])*s.tileHeight)+s.tileStart;
            int b=Math.round(uv[13]*s.tileHeight)+s.tileStart;
            assert a==s.offset && b==s.offset+s.height && b<=size;
            assert a>=prev && a-prev<=s.height;
            assert uv[13]+uv[5]>=-0.00001f && uv[13]<=1f;
            if(now<s.leadMs)assert a==0;
            if(b==size && last==0)last=now;
            prev=a;frames++;
        }
        assert end>=s.durationMs && end-last>=2500;
        assert prev+s.height==size;
        assert tiles<=size/s.height+1;
        System.out.println("PASS "+fps+"fps "+lines+" lines, "+frames+" frames, "+tiles+" uploads, last pixel "+size);
    }
    public static void main(String[] args)throws Exception{
        for(int fps:new int[]{3,8,30,60}){
            checkScroll(70,360,1,20,fps);
            checkScroll(350,360,5,98,fps);
            checkScroll(401,400,8,115,fps);
            checkScroll(2467,259,51,700,fps);
            checkScroll(9000,460,300,600,fps);
        }
        MemoScroll seq=new MemoScroll(400,100,20,250);
        assert seq.advance(0,false);
        for(int i=1;i<300;i++)assert seq.advance(1000L*i,true) && seq.offset==0;
        assert seq.advance(300000,false) && seq.offset==0;
        RoomInbox inbox=new RoomInbox();
        inbox.start(new RoomInbox.Settings("10",true,RoomInbox.AUTO,true,false),true,false);
        String note="最初の行\n"+"テスト🌟\n".repeat(100)+"最後の行";
        assert inbox.showMemo(note);
        Entry memo=inbox.screen.comment;
        assert memo.memo && memo.text.equals(note) && !inbox.showMemo(" \n ");
        long t=System.nanoTime()/1000000;
        Entry comment=new Entry("a","b",0);
        inbox.accept(comment,t);
        inbox.accept(new Entry("c","d",1),t);
        assert inbox.screen.comment==memo && inbox.latestComment()==comment && inbox.screen.gift!=null;
        assert inbox.visible(t+30000).comment==memo && inbox.screen.gift==null;
        assert inbox.hideMemo() && !inbox.hideMemo() && inbox.screen.comment==null;
        assert inbox.showMemo(note) && inbox.show(comment) && !inbox.hideMemo();
        assert inbox.screen.comment==comment;
        assert inbox.showMemo(note);inbox.pause(true);assert inbox.screen.comment==null;
        RoomGifts cat=new RoomGifts(new JSONObject());
        String original="たかし†〇〇神推し🦁";
        Entry normal=cat.decode(new JSONObject().put("t",1).put("ac",original).put("u",51).put("cm","こんばんは"));
        assert !ListenerNames.publicName("51",original).equals(original);
        ListenerNames.loaded(Collections.singletonMap("51",new ListenerNames.Profile("たかし","非公開",false)));
        assert ListenerNames.publicName(normal.uid,normal.name).equals(original);
        int before=ListenerNames.revision();
        ListenerNames.updated("51",new ListenerNames.Profile("たかし","非公開",true));
        assert ListenerNames.revision()!=before;
        assert ListenerNames.publicName("51",original).equals("たかし");
        assert ListenerNames.publicName("52",original).equals(original);
        assert ListenerNames.publicName("51","改名後").equals("たかし");
        assert ListenerNames.publicText(normal).equals("こんばんは") && normal.name.equals(original);
        Entry gift=cat.decode(new JSONObject().put("t",2).put("u",51).put("ac",original).put("n",3).put("g",55));
        assert ListenerNames.publicName(gift.uid,gift.name).equals("たかし");
        JSONObject visit=new JSONObject().put("t",18).put("u",51).put("m",original+"さんが初訪問✨");
        Entry event=cat.decode(visit);
        assert ListenerNames.publicText(event).equals("たかしさんが初訪問✨");
        inbox.visit(visit);
        assert ListenerNames.publicText(inbox.list(false,4).get(0)).equals("たかしさんが初訪問✨");
        assert ListenerNames.publicVisit("51",original+"様が再入室しました").equals("たかしさんが再入室しました");
        assert ListenerNames.publicVisit("51",original+"が不明なイベント").equals("たかし");
        assert ListenerNames.publicText(memo).equals(note);
        assert ListenerNames.label(normal).contains(original);
        assert !new ListenerNames.Profile("","private",true).onAir;
        ListenerNames.updated("51",new ListenerNames.Profile("たかし","非公開",false));
        assert ListenerNames.publicText(event).equals(visit.getString("m"));
        System.out.println("PASS privacy pause, full note, auto-comment hold, gift, manual override, aliases across ID and events, opt-out");
    }
}
