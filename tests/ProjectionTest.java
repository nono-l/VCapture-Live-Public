package online.vtuder.vcapture;
import android.content.Context;
import android.os.SystemClock;
import java.io.*;
import org.json.*;
import online.vtuder.vcapture.RoomInbox.Entry;
import static online.vtuder.vcapture.RoomInbox.*;
public class ProjectionTest {
    static String token="";
    static RemoteDesk remote;
    static String request(String path,long id,int code){
        LanServer.Result r=remote.request("POST",path,"local","localhost",new String[]{
            "POST","Origin: http://localhost","X-VCapture: 1","X-Pin: "+remote.pin,"X-Remote: "+token,"X-Item: "+id,"X-Kind: 4","X-Page: 0"});
        assert r!=null && r.status.startsWith(""+code):path;
        return new String(r.data,java.nio.charset.StandardCharsets.UTF_8);
    }
    static void verify(AvatarEngine engine,int n){
        String movement=engine.rig.action.label(SystemClock.t);
        assert movement.equals(n==0?"":AvatarAction.LABEL[n]):movement;
        SystemClock.t+=5000;
    }
    public static void main(String[] args)throws Exception{
        Context c=new Context();
        AvatarEngine a=new AvatarEngine(c);Broadcast b=new Broadcast();
        RoomInbox box=b.inbox;
        try{
            a.rig=AvatarRig.load(new FileInputStream(args[0]));a.enabled=true;a.attach(b);
            box.start(new Settings("123",true,PICK,true,false),true,false);
            box.sample();
            Entry comment=box.latestComment(),event=box.list(false,3).get(0),gift=box.latest(true);
            Entry visit=box.list(false,4).get(0),stage=box.list(false,4).get(1);
            assert box.screen.comment==null && box.show(comment);verify(a,0);
            a.setLinks(new int[]{1,2,3,6});AvatarEngine saved=new AvatarEngine(c);
            assert saved.links.forEntry(stage)==6 && saved.links.forEntry(comment)==1;saved.close();
            assert box.show(comment);verify(a,1);
            assert box.show(gift);verify(a,2);
            assert box.show(event);verify(a,3);
            assert box.showVisit(visit) && box.screen.comment==visit && box.screen.gift==gift;
            assert box.screen.comment.text.equals(event.text) && box.screen.comment.listener;
            verify(a,6);
            assert box.visible(box.screen.untilComment).comment==null;
            assert !box.showVisit(event) && !box.show(visit);
            remote=new RemoteDesk(box,new LivePreview(1),true,null,new RemoteTools(Runnable::run,new Commentary(false),v->"",()->true));
            token=request("pair",0,200);
            request("visit-show",stage.serial,200);verify(a,6);
            assert box.screen.comment==stage && box.screen.comment.text.equals("テスト みなと🍀");
            JSONArray rows=new JSONObject(request("list",0,200)).getJSONArray("rows");
            assert rows.length()==3 && rows.getJSONObject(1).getBoolean("shown");
            request("visit-hide",visit.serial,409);assert box.screen.comment==stage;
            request("visit-hide",stage.serial,200);assert box.screen.comment==null;
            request("done",stage.serial,409);request("visit-show",comment.serial,409);
            request("show",comment.serial,200);verify(a,1);
            box.pause(true);request("visit-show",stage.serial,409);assert !box.show(gift);verify(a,0);
            box.pause(false);assert box.showVisit(stage);
            box.visit(new JSONObject().put("t",18).put("u",12345).put("m","みなとさんが初訪問"));
            assert box.screen.comment==null && !box.showVisit(stage);request("visit-show",stage.serial,409);
            SystemClock.t+=5000;
            box.apply(new Settings("123",true,AUTO,true,false));
            a.autoActions=true;a.setLinks(new int[]{2,5,4,1});
            box.accept(new Entry("A","お花",2),LanStats.now());verify(a,5);
            box.accept(new Entry("B","hello",0),LanStats.now());verify(a,2);
            a.playAction(6);box.accept(Entry.event("さくらさんが初訪問"),LanStats.now());verify(a,6);
            a.react=false;box.apply(new Settings("123",true,PICK,true,false));
            box.accept(new Entry("C","good",0),LanStats.now());verify(a,0);
            assert box.show(box.latestComment());verify(a,2);
            a.setLinks(new int[]{7,8,9,8});
            assert box.show(box.latestComment());verify(a,7);
            assert box.showVisit(visit);verify(a,8);
            assert box.show(box.list(false,3).get(0));verify(a,9);
            box.apply(new Settings("123",true,OFF,true,false));assert !box.showVisit(visit);verify(a,0);
            box.apply(new Settings("456",true,PICK,true,false));assert !box.showVisit(visit);
            box.sample();a.enabled=false;assert box.show(box.latestComment());verify(a,0);
            System.out.println("PASS actual rig, 4 assignment slots, persistence, manual and automatic priority, listener/stage, remote, expiry, mixed gift, pause, disabled, stale and room switch");
        }finally{if(remote!=null)remote.close();box.close();a.close();}
    }
}
