package online.vtuder.vcapture;

import java.io.*;
import java.nio.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.cert.*;
import java.util.*;
import javax.net.ssl.*;

/** One authenticated sender per receiver session. No address, PIN or payload is logged. */
final class CastWire {
    static final int HELLO=0x56434c31, OK=0x56434f4b, VIDEO=1, KEY=2, AUDIO=3;
    static final int MAX=2097152;
    static String fingerprint(X509Certificate cert)throws GeneralSecurityException{
        byte[] hash=MessageDigest.getInstance("SHA-256").digest(cert.getEncoded());
        StringBuilder b=new StringBuilder();
        for(int i=0;i<8;i++){
            if(i!=0 && i%2==0)b.append(' ');
            b.append(String.format(Locale.US,"%02X",hash[i]&255));
        }
        return b.toString();
    }
    static String pin(){return String.format(Locale.US,"%06d",new SecureRandom().nextInt(1000000));}
    static boolean authorize(DataInputStream in,DataOutputStream out,String pin)throws IOException{
        byte[] digits=new byte[6];
        if(in.readInt()!=HELLO)return false;
        in.readFully(digits);
        boolean ok=MessageDigest.isEqual(digits,pin.getBytes(StandardCharsets.US_ASCII));
        out.writeInt(ok?OK:0);out.flush();
        return ok;
    }
    static boolean pair(DataInputStream in,DataOutputStream out,String pin)throws IOException{
        if(!pin.matches("[0-9]{6}"))return false;
        out.writeInt(HELLO);out.writeBytes(pin);out.flush();
        return in.readInt()==OK;
    }
    // Self-signed receiver identity. The sender verifies the displayed certificate ID
    // against the other phone before sending the PIN, screen or any personal data.
    static SSLContext client()throws GeneralSecurityException{
        X509TrustManager device=new X509TrustManager(){
            public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}
            public void checkClientTrusted(X509Certificate[] chain,String type)throws CertificateException{throw new CertificateException();}
            public void checkServerTrusted(X509Certificate[] chain,String type)throws CertificateException{
                if(chain==null || chain.length!=1)throw new CertificateException("Missing device certificate");
                X509Certificate leaf=chain[0];leaf.checkValidity();
                if(!leaf.getSubjectX500Principal().equals(leaf.getIssuerX500Principal()) ||
                   !"EC".equals(leaf.getPublicKey().getAlgorithm()) || !"1.2.840.10045.4.3.2".equals(leaf.getSigAlgOID()))
                    throw new CertificateException("Unexpected device certificate");
                try{leaf.verify(leaf.getPublicKey());}
                catch(GeneralSecurityException e){throw new CertificateException(e);}
            }
        };
        SSLContext context=SSLContext.getInstance("TLS");context.init(null,new TrustManager[]{device},null);return context;
    }
    static void handshake(SSLSocket socket)throws IOException{
        socket.setEnabledProtocols(new String[]{"TLSv1.3","TLSv1.2"});
        socket.setTcpNoDelay(true);socket.setSoTimeout(7000);socket.startHandshake();
    }
    static final class Sender implements Publisher.Tap,Closeable{
        final SSLSocket socket;
        private final DataOutputStream out;
        private volatile long writing;
        private volatile boolean closed;
        Sender(SSLSocket s)throws IOException{
            socket=s;out=new DataOutputStream(new BufferedOutputStream(s.getOutputStream(),32768));
        }
        public void close(){
            closed=true;try{socket.close();}catch(IOException ignored){}
        }
        void watch(){
            Thread watchdog=new Thread(()->{
                while(!closed){
                    long t=writing;
                    if(t!=0 && System.nanoTime()-t>5000000000L){close();break;}
                    try{Thread.sleep(500);}catch(InterruptedException e){return;}
                }
            },"Cast write timeout");watchdog.setDaemon(true);watchdog.start();
        }
        public void configure(int w,int h,double fps,byte[] avc,int rate)throws IOException{
            writing=System.nanoTime();
            out.writeInt(HELLO);out.writeInt(w);out.writeInt(h);out.writeInt(rate);
            out.writeInt(avc.length);out.write(avc);out.flush();writing=0;
        }
        public void sample(boolean video,boolean key,long ms,int offset,byte[] data)throws IOException{
            if(closed || data.length>MAX)throw new IOException("Cast stopped");
            writing=System.nanoTime();
            out.writeByte(video?(key?KEY:VIDEO):AUDIO);
            out.writeLong(ms+offset);out.writeInt(data.length);out.write(data);out.flush();writing=0;
        }
    }
    interface Sink{
        void format(int w,int h,int rate)throws IOException;
        void frame(boolean video,long ptsNs,byte[] data)throws IOException;
    }
    private static byte[] bytes(DataInputStream in,int max)throws IOException{
        int n=in.readInt();if(n<1 || n>max)throw new IOException("Invalid packet");
        byte[] data=new byte[n];in.readFully(data);return data;
    }
    private static final byte[] START={0,0,0,1};
    static byte[] params(byte[] config)throws IOException{
        if(config.length<7 || config[0]!=1 || (config[4]&3)!=3)throw new IOException("Invalid AVC");
        DataInputStream in=new DataInputStream(new ByteArrayInputStream(config,5,config.length-5));
        ByteArrayOutputStream annex=new ByteArrayOutputStream();
        for(int kind=7;kind<=8;kind++){
            int count=in.readUnsignedByte()&(kind==7?31:255);
            if(count==0 || count>32)throw new IOException("Missing AVC parameters");
            for(int i=0;i<count;i++){
                int n=in.readUnsignedShort();if(n<1 || n>in.available())throw new IOException("Short AVC");
                byte[] unit=new byte[n];in.readFully(unit);
                if((unit[0]&31)!=kind)throw new IOException("Wrong parameter");
                annex.write(START);annex.write(unit);
            }
        }
        return annex.toByteArray();
    }
    static byte[] video(byte[] data,byte[] params)throws IOException{
        ByteBuffer b=ByteBuffer.wrap(data);
        while(b.hasRemaining()){
            if(b.remaining()<5)throw new IOException("Short NAL");
            int n=b.getInt();if(n<1 || n>b.remaining())throw new IOException("Invalid NAL");
            b.putInt(b.position()-4,1);b.position(b.position()+n);
        }
        if(params==null)return data;
        byte[] join=Arrays.copyOf(params,params.length+data.length);
        System.arraycopy(data,0,join,params.length,data.length);return join;
    }
    static void receive(DataInputStream in,Sink sink)throws IOException{
        if(in.readInt()!=HELLO)throw new IOException("Version");
        int w=in.readInt(),h=in.readInt(),rate=in.readInt();
        if(w<16 || h<16 || w>1920 || h>1920 || (rate!=48000 && rate!=44100))throw new IOException("Format");
        byte[] extra=params(bytes(in,65536));sink.format(w,h,rate);
        boolean started=false;
        while(true){
            int kind=in.readUnsignedByte();long ms=in.readLong();
            if(kind<VIDEO || kind>AUDIO || ms<0 || ms>604800000L)throw new IOException("Packet header");
            byte[] data=bytes(in,kind==AUDIO?16384:MAX);
            if(kind==KEY)started=true;
            if(!started)continue;
            sink.frame(kind!=AUDIO,ms*1000000L,kind==AUDIO?data:video(data,kind==KEY?extra:null));
        }
    }
}
