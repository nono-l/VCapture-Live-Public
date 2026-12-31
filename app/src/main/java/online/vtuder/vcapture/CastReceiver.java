package online.vtuder.vcapture;

import android.content.Context;
import android.net.nsd.*;
import android.security.keystore.*;
import android.media.*;
import java.io.*;
import java.net.*;
import java.nio.*;
import java.security.*;
import java.security.spec.ECGenParameterSpec;
import java.security.cert.X509Certificate;
import java.util.*;
import javax.net.ssl.*;

/** Separate input from the AirPlay bridge. No native AirPlay service is started. */
final class CastReceiver implements CastWire.Sink {
    private final Context app;
    private final MirrorSession m;
    private final Video video;
    private volatile boolean closed;
    private volatile SSLServerSocket listener;
    private volatile SSLSocket peer;
    private MediaCodec decoder;
    private final MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();
    private NsdManager.RegistrationListener record;
    private final NsdManager nsd;
    private int sampleRate;
    private static final String ALIAS="vcapture-android-cast-v1";
    CastReceiver(Context c,MirrorSession session,Video v){
        app=c;m=session;video=v;nsd=c.getSystemService(NsdManager.class);
    }
    void start(){new Thread(this::serve,"Android cast receiver").start();}
    private static synchronized SSLContext server(MirrorSession state)throws Exception{
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);
        if(!store.containsAlias(ALIAS)){
            KeyPairGenerator gen=KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC,"AndroidKeyStore");
            gen.initialize(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY)
                .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_NONE,KeyProperties.DIGEST_SHA256).build());
            gen.generateKeyPair();
        }
        final X509Certificate cert=(X509Certificate)store.getCertificate(ALIAS);
        final PrivateKey key=(PrivateKey)store.getKey(ALIAS,null);
        cert.verify(cert.getPublicKey());state.check=CastWire.fingerprint(cert);
        X509ExtendedKeyManager manager=new X509ExtendedKeyManager(){
            public String[] getClientAliases(String type,Principal[] pi){return null;}
            public String chooseClientAlias(String[] t,Principal[] pi,Socket socket){return null;}
            public String[] getServerAliases(String type,Principal[] pi){return "EC".equals(type)?new String[]{ALIAS}:null;}
            public String chooseServerAlias(String type,Principal[] pi,Socket socket){return "EC".equals(type)?ALIAS:null;}
            public String chooseEngineServerAlias(String type,Principal[] pi,SSLEngine engine){return "EC".equals(type)?ALIAS:null;}
            public X509Certificate[] getCertificateChain(String alias){return ALIAS.equals(alias)?new X509Certificate[]{cert}:null;}
            public PrivateKey getPrivateKey(String alias){return ALIAS.equals(alias)?key:null;}
        };
        SSLContext context=SSLContext.getInstance("TLS");context.init(new KeyManager[]{manager},null,null);return context;
    }
    private synchronized void announce(int port){
        if(closed)return;
        NsdServiceInfo s=new NsdServiceInfo();s.setServiceName(CastSettings.name(app));s.setServiceType(CastNetwork.TYPE);s.setPort(port);
        m.device=s.getServiceName();
        record=new NsdManager.RegistrationListener(){
            public void onServiceRegistered(NsdServiceInfo info){if(!closed)m.device=info.getServiceName();}
            public void onRegistrationFailed(NsdServiceInfo i,int why){}
            public void onServiceUnregistered(NsdServiceInfo i){}
            public void onUnregistrationFailed(NsdServiceInfo i,int why){}
        };
        try{nsd.registerService(s,NsdManager.PROTOCOL_DNS_SD,record);}catch(RuntimeException ignored){record=null;}
    }
    private synchronized void unannounce(){
        if(record!=null)try{nsd.unregisterService(record);}catch(RuntimeException ignored){}
        record=null;
    }
    private void serve(){
        try{
            List<InterfaceAddress> addresses=CastNetwork.addresses();
            if(addresses.isEmpty()){m.stop("Wi-Fi またはテザリングの接続を確認してください");return;}
            SSLContext context=server(m);
            try(SSLServerSocket accept=(SSLServerSocket)context.getServerSocketFactory().createServerSocket(0,3,InetAddress.getByAddress(new byte[4]))){
                listener=accept;if(closed)return;
                StringBuilder manual=new StringBuilder();
                for(InterfaceAddress a:addresses){
                    if(manual.length()>0)manual.append(" / ");
                    manual.append(a.getAddress().getHostAddress()).append(':').append(accept.getLocalPort());
                }
                m.manual=manual.toString();
                String pin=CastWire.pin();m.code(pin);announce(accept.getLocalPort());
                int failed=0;
                while(!closed && m.error==null){
                    boolean paired=false;
                    try(SSLSocket s=(SSLSocket)accept.accept()){
                        peer=s;if(closed)return;
                        if(CastNetwork.local(s.getInetAddress())==null)continue;
                        CastWire.handshake(s);s.setSoTimeout(60000);
                        DataInputStream in=new DataInputStream(new BufferedInputStream(s.getInputStream(),65536));
                        if(!CastWire.authorize(in,new DataOutputStream(s.getOutputStream()),pin)){
                            if(++failed>=5){m.stop("コードが一致しません。受信を開始し直してください");return;}
                            continue;
                        }
                        paired=true;m.connect();m.pin="";unannounce();accept.close();
                        s.setSoTimeout(90000);
                        CastWire.receive(in,this);
                    }catch(Exception err){
                        if(paired){if(!closed)m.stop("Android の受信が終了しました");return;}
                        if(accept.isClosed())return;
                    }finally{peer=null;}
                }
            }
        }catch(Exception err){if(!closed)m.stop("Android 受信を開始できません（"+err.getClass().getSimpleName()+"）");}
        finally{
            unannounce();
            if(decoder!=null){try{decoder.stop();}catch(Exception ignored){}decoder.release();}
        }
    }
    void close(){
        closed=true;unannounce();
        SSLServerSocket server=listener;SSLSocket sender=peer;
        if(server!=null)try{server.close();}catch(IOException ignored){}
        if(sender!=null)new Thread(()->{try{sender.close();}catch(IOException ignored){}},"Cast disconnect").start();
    }
    public void format(int w,int h,int rate)throws IOException{
        peer.setSoTimeout(6500);video.size(w,h);sampleRate=rate;
        MediaFormat f=MediaFormat.createAudioFormat("audio/mp4a-latm",rate,2);
        f.setByteBuffer("csd-0",ByteBuffer.wrap(rate==48000?new byte[]{0x11,(byte)0x90}:new byte[]{0x12,0x10}));
        f.setInteger(MediaFormat.KEY_PCM_ENCODING,AudioFormat.ENCODING_PCM_16BIT);
        decoder=MediaCodec.createDecoderByType("audio/mp4a-latm");
        decoder.configure(f,null,null,0);decoder.start();
    }
    public void frame(boolean image,long ns,byte[] bytes)throws IOException{
        if(closed || m.error!=null)throw new EOFException();
        if(image){video.input(bytes,ns,false);return;}
        drain();
        int index=decoder.dequeueInputBuffer(10000);
        if(index>=0){
            ByteBuffer dst=decoder.getInputBuffer(index);
            if(dst==null || bytes.length>dst.capacity())throw new IOException("AAC size");
            dst.clear();dst.put(bytes);decoder.queueInputBuffer(index,0,bytes.length,ns/1000L,0);
        }
        drain();
    }
    private void drain()throws IOException{
        while(!closed){
            int k=decoder.dequeueOutputBuffer(info,0);
            if(k==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){
                MediaFormat f=decoder.getOutputFormat();
                if(f.getInteger(MediaFormat.KEY_CHANNEL_COUNT)!=2 || f.getInteger(MediaFormat.KEY_SAMPLE_RATE)!=sampleRate ||
                   f.getInteger(MediaFormat.KEY_PCM_ENCODING,2)!=AudioFormat.ENCODING_PCM_16BIT)throw new IOException("Audio format");
                continue;
            }
            if(k<0)return;
            try{
                if(info.size>0 && info.size<=32768){
                    ByteBuffer b=decoder.getOutputBuffer(k);b.position(info.offset);b.limit(info.offset+info.size);
                    short[] pcm=new short[info.size/2];b.order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(pcm);
                    m.audio.push(pcm,sampleRate,info.presentationTimeUs*1000L,System.nanoTime());
                }
            }finally{decoder.releaseOutputBuffer(k,false);}
        }
    }
}
