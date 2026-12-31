package online.vtuder.vcapture;
import java.io.*;
import java.net.*;

public final class RemoteTest {
    static void check(boolean b){if(!b)throw new AssertionError();}
    public static void main(String[] args)throws Exception{
        RoomInbox box=new RoomInbox();
        box.start(new RoomInbox.Settings("",false,RoomInbox.PICK,true,false),true,false);
        byte[] image=java.nio.file.Files.readAllBytes(java.nio.file.Path.of("gift.png"));
        box.images=new GiftImages<byte[]>(new File("tmp"),x->image,box::imageReady,k->null);
        box.state="模擬ルーム・受信中";
        box.accept(new RoomInbox.Entry("みなと","声も映像もきれいに届いてます！",0),0);
        box.accept(new RoomInbox.Entry("りん","こんばんは！ 次の曲も楽しみです",0),1);
        box.accept(new RoomInbox.Entry("そら","花束",5,5,"private-uid",10,true,GiftImages.SAMPLE),2);
        LivePreview mirror=new LivePreview(1);
        Show show=new Show();show.net.mirror=mirror;
        show.net.setShowroom(true,false);

        Commentary mix=new Commentary(false);mix.loop=false;
        mix.mic.attach(()->new LiveMic.Source(){
            public int read(short[] audio)throws Exception{Thread.sleep(10);return audio.length;}
            public void close(){}
        });
        RemoteTools tools=new RemoteTools(Runnable::run,mix,on->{if(on)mix.mic.enable();else mix.mic.disable();return "ok";},()->true);
        RemoteDesk desk=new RemoteDesk(box,mirror,false,k->image,tools);
        try(Movie movie=new Movie(new FileInputStream("video.mp4"));LanServer server=new LanServer(InetAddress.getByName("127.0.0.1"),24)){
            Thread commands=new Thread(()->{
                try{
                    BufferedReader reader=new BufferedReader(new InputStreamReader(System.in));
                    for(String line;(line=reader.readLine())!=null;){
                        if("sharing".equals(line))tools.sharing=new ScreenPause(true,0);
                        if("frame".equals(line))tools.sharing.submitted();
                        if("end-share".equals(line))tools.sharing=null;
                        if("allow".equals(line))desk.allowMic=true;
                        if("title".equals(line))System.out.println(tools.title==null?"hidden":tools.title.text.replace("\n","/")+" "+tools.title.top+" "+tools.title.large);
                        if("check".equals(line))System.out.println(box.list(true,0).size()+" "+(box.screen.comment!=null)+" "+box.paused+" "+(mirror.current()!=null));
                        if("stage".equals(line))box.sample();
                        if("visit".equals(line)){org.json.JSONObject msg=new org.json.JSONObject().put("t",18).put("tt",1).put("m","さくら🎀🫧さんが初訪問✨").put("me","First visit by Sakura").put("ac","wrong name").put("created_at",1704067200L);
                            box.visit(msg);box.accept(new RoomGifts(new org.json.JSONObject()).decode(msg),5);
                            box.visit(msg.put("m","さくら🎀🫧さんが再訪問✨").put("created_at",1704067320L));
                        }
                        if("add".equals(line))box.accept(new RoomInbox.Entry("追加","<script>test</script>",0),3);
                        if("merge".equals(line))box.accept(new RoomInbox.Entry("そら","花束",2,2,"private-uid",10,true,GiftImages.SAMPLE),4);
                        if("burst".equals(line))for(int n=0;n<52;n++)box.accept(new RoomInbox.Entry("テスト","追加 "+n,0),n);
                        if("close".equals(line)){server.close();System.out.println("closed");}
                    }
                }catch(Exception ignored){}
            });
            commands.setDaemon(true);commands.start();
            show.run(new Publisher.Endpoint("rtmp://127.0.0.1:19462/live","private-stream"),movie,new LiveTest.Aac(new File("audio.aac")),mix,(us,c)->{
                if(us==0 && server.url==null)try{
                    server.remote(n->new FileInputStream("../../app/src/main/assets/"+n),desk);
                    System.out.println(server.url);System.out.println(desk.pin);
                }catch(Exception error){throw new RuntimeException(error);}
            });
            check(mix.elapsed>20000000);
            check(!Trace.snapshot().contains("private-stream"));
            System.out.println(show.net.totals());
        }finally{box.close();}
    }
}
