package online.vtuder.vcapture;
import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.security.cert.X509Certificate;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import javax.net.ssl.*;

public final class CastWireTest {
    public static void main(String[] args)throws Exception{
        InetAddress me=InetAddress.getByName("192.168.43.1");
        assert CastNetwork.same(me,24,CastNetwork.parse("192.168.43.32:2444").getAddress());
        assert !CastNetwork.same(me,24,CastNetwork.parse("192.168.44.32:2444").getAddress());
        for(String s:new String[]{"8.8.8.8:4023","localhost:3000","10.0.2.2:80","127.0.0.1:4321","10.0.0.1:65536"}){
            try{CastNetwork.parse(s);throw new AssertionError();}catch(IllegalArgumentException ok){}
        }
        try{CastWire.video(new byte[]{0,0,0,6,1},null);throw new AssertionError();}catch(IOException ok){}
        byte[] nals=Files.readAllBytes(Path.of("test.h264"));
        LiveTest.Aac a=new LiveTest.Aac(new File("test.aac"));List<byte[]> packets=new ArrayList<>();
        while(a.in.available()>0){a.feed(1024);packets.add(a.poll(false));}a.in.close();
        KeyStore ks=KeyStore.getInstance("PKCS12");
        char[] pw=System.getenv("CAST_TEST_PASS").toCharArray();
        try(InputStream f=Files.newInputStream(Path.of("test.p12"))){ks.load(f,pw);}
        KeyManagerFactory km=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());km.init(ks,pw);
        SSLContext tls=SSLContext.getInstance("TLS");tls.init(km.getKeyManagers(),null,null);
        String id=CastWire.fingerprint((X509Certificate)ks.getCertificate("localtest"));
        String pin=CastWire.pin();
        InetAddress loop=InetAddress.getLoopbackAddress();
        try(SSLServerSocket server=(SSLServerSocket)tls.getServerSocketFactory().createServerSocket(0,1,loop)){
            FutureTask<Integer> reader=new FutureTask<>(()->{
                int[] received={0,0};
                for(int i=0;i<=1;i++)try(SSLSocket s=(SSLSocket)server.accept()){
                    CastWire.handshake(s);
                    DataInputStream in=new DataInputStream(s.getInputStream());
                    boolean auth=CastWire.authorize(in,new DataOutputStream(s.getOutputStream()),pin);
                    assert auth==(i==1);
                    if(!auth)continue;
                    try{
                        CastWire.receive(in,new CastWire.Sink(){
                            public void format(int w,int h,int rate){assert w==320 && h==180 && rate==48000;}
                            public void frame(boolean video,long pts,byte[] data)throws IOException{
                                if(video){received[0]++;Files.write(Path.of("received.h264"),data);}
                                else{assert pts==received[1]*21000000L;assert Arrays.equals(data,packets.get(received[1]++));}
                            }
                        });
                    }catch(EOFException ok){}
                }
                assert received[0]==1;return received[1];
            });
            Thread t=new Thread(reader);t.setDaemon(true);t.start();
            for(int i=0;i<=1;i++)try(SSLSocket s=(SSLSocket)CastWire.client().getSocketFactory().createSocket(loop,server.getLocalPort())){
                CastWire.handshake(s);
                assert CastWire.fingerprint((X509Certificate)s.getSession().getPeerCertificates()[0]).equals(id);
                String wrong=pin.equals("000000")?"111111":"000000";
                boolean ok=CastWire.pair(new DataInputStream(s.getInputStream()),new DataOutputStream(s.getOutputStream()),i==1?pin:wrong);
                assert ok==(i==1);
                if(!ok)continue;
                try(CastWire.Sender sender=new CastWire.Sender(s)){
                    sender.configure(320,180,15,Avc.config(nals),48000);
                    sender.sample(true,false,0,0,new byte[]{0});
                    sender.sample(true,true,0,0,Avc.packet(nals));
                    int ms=0;for(byte[] b:packets){sender.sample(false,false,ms,0,b);ms+=21;}
                }
            }
            assert reader.get(5,TimeUnit.SECONDS)==packets.size();
        }
        System.out.println("PASS local TLS, device ID, wrong/correct PIN, LAN limits, keyframe gate, AVC, "+packets.size()+" AAC packets");
    }
}
