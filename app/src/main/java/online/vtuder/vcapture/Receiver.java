// SPDX-License-Identifier: GPL-3.0-only
// Adapted for V Capture Live on 2026-12-27.
package online.vtuder.vcapture;

import android.content.*;
import android.net.nsd.*;
import android.net.wifi.WifiManager;
import android.os.*;
import android.util.Log;
import android.view.Surface;
import java.io.File;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.*;
import io.github.jqssun.airplay.bridge.NativeBridge;

final class Receiver implements Video.Events {
    // All native control calls, including destruction, happen in order on one thread.
    private static final ExecutorService control=Executors.newSingleThreadExecutor();
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final Context host;
    private final MirrorSession session;
    private final Video video;
    private final CastReceiver cast;
    private final NsdManager nsd;
    private final List<NsdManager.RegistrationListener> records=new ArrayList<>();
    private WifiManager.MulticastLock multicast;
    private NativeBridge api;
    private long h;
    private boolean started;
    private int connections;
    private volatile boolean closed;
    private volatile boolean online;
    private final String name;
    private final int width,height;
    Receiver(Context a,Surface s,MirrorSession state) {
        session=state;host=a;name=CastSettings.name(a);width=state.width;height=state.height;
        nsd=(NsdManager)a.getSystemService(Context.NSD_SERVICE);
        video=new Video(s,width,height,this);
        cast=state.androidInput?new CastReceiver(a,state,video):null;
    }
    private void error(String text){if(!closed)session.stop(text);}
    private byte[] identity(){
        SharedPreferences p=host.getSharedPreferences("mirror",0);
        long id=p.getLong("device",0);
        if(id==0){id=new SecureRandom().nextLong();p.edit().putLong("device",id).apply();}
        byte[] b=new byte[6];
        for(int i=0;i<6;i++)b[i]=(byte)(id>>>(8*i));
        b[0]=(byte)((b[0]&252)|2);
        return b;
    }
    void start(){
        if(cast!=null){cast.start();return;}
        control.execute(()->{
            if(closed)return;
            try{
                WifiManager wifi=(WifiManager)host.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if(wifi!=null){
                    multicast=wifi.createMulticastLock("VMirror");
                    multicast.setReferenceCounted(false);multicast.acquire();
                }
                if(closed)return;
                api=new NativeBridge();
                h=api.nativeInit(this,identity(),name,new File(host.getFilesDir(),"receiver.pem").getPath(),false,true);
                if(h==0){error("受信機を初期化できませんでした");return;}
                api.nativeSetH265Enabled(h,false);
                api.nativeSetCodecs(h,true,true);
                api.nativeSetHlsEnabled(h,false);
                api.nativeSetLang(h,"ja-JP:en-US");
                api.nativeSetFeature(h,7,true);api.nativeSetFeature(h,9,true);
                api.nativeSetPlist(h,"maxFPS",30);api.nativeSetPlist(h,"overscanned",0);
                api.nativeSetDisplaySize(h,width,height,30);
                int port=api.nativeStart(h,7000);
                if(port<1){error("ポート 7000 を開けません。他の受信アプリを終了してください");return;}
                started=true;
                register(api.nativeGetRaopServiceName(h),"_raop._tcp",port,api.nativeGetRaopTxtRecords(h));
                register(api.nativeGetServerName(h),"_airplay._tcp",port,api.nativeGetAirplayTxtRecords(h));
                ui.postDelayed(()->{if(!closed&&!online)error("受信機の登録に時間がかかっています。Wi-Fi を確認してください");},18000);
            }catch(UnsatisfiedLinkError unsupported){
                error("この端末で iPhone 受信ライブラリを開けませんでした");
            }catch(Exception|LinkageError ex){
                Log.e("VMirror","Receiver start",ex);
                error("受信を開始できませんでした（"+ex.getClass().getSimpleName()+"）");
            }
        });
    }
    private void register(String service,String type,int port,Map<String,String> txt){
        if(service==null||txt==null||txt.isEmpty())throw new IllegalStateException("Missing service records");
        NsdServiceInfo n=new NsdServiceInfo();n.setServiceName(service);n.setServiceType(type);n.setPort(port);
        for(Map.Entry<String,String> e:txt.entrySet())n.setAttribute(e.getKey(),e.getValue());
        NsdManager.RegistrationListener l=new NsdManager.RegistrationListener(){
            public void onRegistrationFailed(NsdServiceInfo i,int code){
                error("ネットワークへの登録に失敗しました（"+type+" / "+code+"）");
            }
            public void onServiceRegistered(NsdServiceInfo i){
                if(type.equals("_airplay._tcp")){
                    online=true;
                    if(!closed)session.device=i.getServiceName();
                }
            }
            public void onServiceUnregistered(NsdServiceInfo i){}
            public void onUnregistrationFailed(NsdServiceInfo i,int code){Log.w("VMirror","NSD unregister "+code);}
        };
        nsd.registerService(n,NsdManager.PROTOCOL_DNS_SD,l);records.add(l);
    }
    void close(){
        if(closed)return;
        closed=true;video.close();
        if(cast!=null){cast.close();return;}
        control.execute(()->{
            for(NsdManager.RegistrationListener l:records)try{nsd.unregisterService(l);}catch(Exception ignored){}
            records.clear();
            if(h!=0){
                if(started)api.nativeStop(h);
                api.nativeDestroy(h);h=0;
            }
            if(multicast!=null&&multicast.isHeld())multicast.release();
        });
    }

    // JNI callbacks. Names and signatures must stay stable for v0.0.36.
    public void onVideoData(byte[] d,long ns,boolean hevc){if(!closed)video.input(d,ns,hevc);}
    public void onVideoSize(float srcW,float srcH,float w,float height){
        if(!closed)video.size((int)w,(int)height);
    }
    public void picture(int w,int height){if(!closed)session.picture(w,height);}
    public void videoError(){error(session.platform()+" の映像をデコードできません。再接続してください");}
    public void onDisplayPin(String pin){if(!closed)session.code(pin);}
    private volatile float volume;
    public void videoTime(long pts){if(!closed)session.audio.video(pts,System.nanoTime());}
    public void onAudioFormat(int ct,int spf,boolean screen){if(!closed)session.audio.reset();}
    public void onMirrorPcm(short[] pcm,int rate,long pts){
        if(!closed)session.audio.push(pcm,rate,pts,System.nanoTime());
    }
    public void onClientVolume(float db){
        if(!closed && !Float.isNaN(db)){volume=db;session.audio.gain(StreamMath.gain(db));}
    }
    public float onClientVolumeQuery(){return volume;}
    public synchronized void onConnectionInit(){connections++;}
    public synchronized void onConnectionDestroy(){
        connections=Math.max(0,connections-1);
        if(!closed && connections==0)session.disconnect();
    }
    public void onMirrorRunning(boolean running){
        if(closed)return;
        if(running)session.connect();
        else session.disconnect();
    }
    public void onConnectionReset(int reason){if(!closed)session.disconnect();}
    public void onAudioTeardown(){if(!closed)session.audio.reset();}
    public void onMetadata(byte[] d){}
    public void onCoverArt(byte[] d){}
    public void onProgress(long a,long b,long c){}
    public void onDacpId(String a,String b){}
    public void onVideoPlay(String uri,float seconds){}
    public void onVideoScrub(float seconds){}
    public void onVideoRate(float rate){}
    public void onVideoStop(){}
    public void onVideoSessionPoll(){}
    public void onLog(String message){}
}
