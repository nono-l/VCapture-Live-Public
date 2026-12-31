package online.vtuder.vcapture;

import android.Manifest;
import android.content.*;
import android.content.pm.PackageManager;
import android.media.*;
import java.util.*;

/**
 * The instrument or microphone input, the effect list and headphone monitoring. It runs while the effector screen is
 * visible or a broadcast uses it, and there is only one, so both hear the same sound.
 */
final class FxRig {
    static final int RATE=48000,AUTO=0,USB=1,PHONE=2;
    private static FxRig instance;
    static synchronized FxRig get(Context c){if(instance==null)instance=new FxRig(c.getApplicationContext());return instance;}
    /** Nothing changes for people who have not set the effector up. */
    static boolean wanted(Context c){SharedPreferences p=store(c);return FxIo.READY && p.contains("chain") && p.getBoolean("live",true);}
    static SharedPreferences store(Context c){return c.getSharedPreferences("effector",Context.MODE_PRIVATE);}

    private final Context app;private final SharedPreferences prefs;private final AudioManager manager;
    final FxEngine engine=new FxEngine(RATE);
    private FxChain chain;
    private int solo=-1;
    private float[] room;
    volatile boolean on,monitor,live;
    volatile int input,channel,output,volume;
    volatile String status="停止中",inputName="",outputName="";
    volatile boolean failed,running,usbInput;
    volatile int ioDelay=-1,dropouts;
    private final Set<Object> holders=new HashSet<>();
    private Thread worker;
    private volatile int version;
    private volatile FxEngine.RoomStudy study;
    // Processed sound for the broadcast. The oldest sound is dropped when nobody reads.
    private final short[] tap=new short[RATE/5];
    private int tapHead,tapSize;

    private FxRig(Context c){
        app=c;prefs=store(c);manager=c.getSystemService(AudioManager.class);
        chain=FxChain.decode(prefs.getString("chain",null));
        on=prefs.getBoolean("on",true);monitor=prefs.getBoolean("monitor",true);live=prefs.getBoolean("live",true);
        input=prefs.getInt("input",AUTO);channel=prefs.getInt("channel",0);output=prefs.getInt("output",AUTO);volume=prefs.getInt("volume",80);
        room=floats(prefs.getString("room",""));apply();
    }
    private static float[] floats(String s){
        String[] v=s.split(",");if(v.length!=FxEngine.BINS)return null;
        float[] r=new float[v.length];
        try{for(int i=0;i<r.length;i++){r[i]=Float.parseFloat(v[i]);if(!(r[i]>=0 && r[i]<1e6f))return null;}}catch(NumberFormatException e){return null;}
        return r;
    }
    private void apply(){engine.set(solo<0?chain:chain.solo(solo),on,room);}
    FxChain chain(){return chain;}
    void chain(FxChain next){chain=next;if(chain.find(solo)==null)solo=-1;save();apply();}
    void solo(int id){solo=id;apply();}
    int solo(){return solo;}
    boolean hasRoom(){return room!=null;}
    void room(float[] bins){
        room=bins;StringBuilder s=new StringBuilder();
        if(bins!=null)for(int i=0;i<bins.length;i++)s.append(i==0?"":",").append(bins[i]);
        prefs.edit().putString("room",s.toString()).apply();apply();
    }
    void enable(boolean value){on=value;save();apply();}
    void save(){
        prefs.edit().putString("chain",chain.encode()).putBoolean("on",on).putBoolean("monitor",monitor).putBoolean("live",live)
            .putInt("input",input).putInt("channel",channel).putInt("output",output).putInt("volume",volume).apply();
    }
    /** Reopens the devices with the current choices. */
    synchronized void restart(){version++;notifyAll();}
    void study(){study=new FxEngine.RoomStudy(RATE);}
    void stopStudy(){study=null;}
    FxEngine.RoomStudy studying(){return study;}

    synchronized void hold(Object who){
        if(!holders.add(who) || worker!=null)return;
        worker=new Thread(this::run,"V Capture effector");worker.setDaemon(true);worker.start();
    }
    synchronized void release(Object who){holders.remove(who);version++;notifyAll();}
    private synchronized boolean finished(){
        if(!holders.isEmpty())return false;
        worker=null;running=false;status="停止中";return true;
    }
    private static boolean usb(AudioDeviceInfo d){
        int t=d.getType();return t==AudioDeviceInfo.TYPE_USB_DEVICE || t==AudioDeviceInfo.TYPE_USB_HEADSET || t==AudioDeviceInfo.TYPE_USB_ACCESSORY;
    }
    private AudioDeviceInfo find(int flag,int... types){
        AudioDeviceInfo[] all=manager.getDevices(flag);
        for(int t:types)for(AudioDeviceInfo d:all)if(t==-1?usb(d):d.getType()==t)return d;
        return null;
    }
    private AudioDeviceInfo source(){
        AudioDeviceInfo d=input==PHONE?null:find(AudioManager.GET_DEVICES_INPUTS,-1);
        if(d!=null || input==USB)return d;
        return find(AudioManager.GET_DEVICES_INPUTS,AudioDeviceInfo.TYPE_WIRED_HEADSET,AudioDeviceInfo.TYPE_BUILTIN_MIC);
    }
    private AudioDeviceInfo sink(){
        AudioDeviceInfo d=output==PHONE?null:find(AudioManager.GET_DEVICES_OUTPUTS,-1);
        if(d!=null || output==USB)return d;
        return find(AudioManager.GET_DEVICES_OUTPUTS,AudioDeviceInfo.TYPE_WIRED_HEADPHONES,AudioDeviceInfo.TYPE_WIRED_HEADSET,
            AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,AudioDeviceInfo.TYPE_BUILTIN_SPEAKER);
    }
    boolean usbConnected(){return find(AudioManager.GET_DEVICES_INPUTS,-1)!=null;}
    private static String name(AudioDeviceInfo d){
        switch(d.getType()){
            case AudioDeviceInfo.TYPE_BUILTIN_MIC:return "スマホのマイク";
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER:return "スマホのスピーカー";
            case AudioDeviceInfo.TYPE_WIRED_HEADSET:case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:return "有線イヤホン";
            case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP:return "Bluetooth（遅れが大きい）";
            default:return "USB "+d.getProductName();
        }
    }
    private void run(){
        android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_URGENT_AUDIO);
        while(!finished()){
            int now=version;
            String problem=null;
            try{problem=session(now);}catch(RuntimeException e){problem="音声機器を開けませんでした";}
            running=false;ioDelay=-1;
            if(problem!=null){failed=true;status=problem;}
            synchronized(this){
                // Wait for a change or for the device to come back.
                if(problem!=null && now==version)try{wait(1000);}catch(InterruptedException ignored){}
            }
        }
    }
    private String session(int now){
        if(!FxIo.READY)return "この端末では使えません";
        if(app.checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED)return "マイクの許可が必要です";
        AudioDeviceInfo in=source();
        if(in==null)return input==USB?"USBオーディオインターフェースが見つかりません":"音声入力が見つかりません";
        boolean usb=usb(in);int most=0;for(int n:in.getChannelCounts())most=Math.max(most,n);
        int channels=usb && most!=1?2:1;
        long io=FxIo.open(in.getId(),channels,RATE);
        if(io==0 && channels==2){channels=1;io=FxIo.open(in.getId(),1,RATE);}
        if(io==0)return name(in)+" を開けません。ほかのアプリが使っていないか確認してください";
        try{
            String note="";outputName="なし";boolean play=false;
            if(monitor){
                AudioDeviceInfo out=sink();
                if(out==null)note="モニターの出力先がありません";
                else if(!usb && out.getType()==AudioDeviceInfo.TYPE_BUILTIN_SPEAKER)note="スピーカーでは鳴き（ハウリング）が起きるため、イヤホンをつなぐとモニターできます";
                else if(FxIo.monitor(io,out.getId(),RATE)){play=true;outputName=name(out);}
                else note=name(out)+" から音を出せません";
            }
            inputName=name(in);usbInput=usb;failed=false;running=true;status=note;
            int frames=Math.max(64,Math.min(480,FxIo.info(io,0,RATE)));
            float[] raw=new float[frames*channels],x=new float[frames];
            int idle=0;long check=0;
            while(now==version){
                int n=FxIo.read(io,raw,frames);
                if(n<0)return inputName+" が外れました";
                if(n==0){if(++idle>10)return inputName+" から音が届きません";continue;}
                idle=0;int pick=channel;
                if(channels==1)System.arraycopy(raw,0,x,0,n);
                else for(int i=0;i<n;i++)x[i]=pick==0?raw[2*i]:pick==1?raw[2*i+1]:.5f*(raw[2*i]+raw[2*i+1]);
                FxEngine.RoomStudy s=study;if(s!=null)s.add(x,n);
                engine.process(x,n);
                feed(x,n);
                if(play){
                    float gain=volume*volume*1e-4f;for(int i=0;i<n;i++)x[i]*=gain;
                    if(FxIo.write(io,x,n)<0)return outputName+" が外れました";
                }
                long t=System.nanoTime();
                if(t>check){
                    check=t+500000000L;int a=FxIo.info(io,1,RATE),b=play?FxIo.info(io,2,RATE):-1;
                    ioDelay=a<0 || b<0?-1:(a+b)/1000;dropouts=play?FxIo.info(io,3,RATE):0;
                }
            }
            return null;
        }finally{FxIo.close(io);clear();}
    }
    private void feed(float[] x,int n){
        synchronized(tap){
            for(int i=0;i<n;i++){
                tap[(tapHead+tapSize)%tap.length]=(short)Math.round(Math.max(-1,Math.min(1,x[i]))*32767);
                if(tapSize<tap.length)tapSize++;else tapHead=(tapHead+1)%tap.length;
            }
        }
    }
    private void clear(){synchronized(tap){tapHead=tapSize=0;}}
    private int take(short[] out,int most){
        synchronized(tap){
            int n=Math.min(most,tapSize);
            for(int i=0;i<n;i++)out[i]=tap[(tapHead+i)%tap.length];
            tapHead=(tapHead+n)%tap.length;tapSize-=n;return n;
        }
    }
    /** The commentary microphone of a broadcast. Mute, volume and release keep working as before. */
    LiveMic.Source source(int rate){
        clear();Object key=new Object();hold(key);
        return new LiveMic.Source(){
            final FxEngine.Rate convert=new FxEngine.Rate(RATE,rate);final short[] part=new short[256];
            public int read(short[] block){int n=take(part,part.length);return n==0?0:convert.run(part,n,block);}
            public void close(){release(key);}
        };
    }
}
