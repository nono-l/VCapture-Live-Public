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
    static final int RATE=48000,AUTO=0,USB=1,PHONE=2,WIRED=2,WIRELESS_OUT=3,SPEAKER=4;
    private static FxRig instance;
    static synchronized FxRig get(Context c){if(instance==null)instance=new FxRig(c.getApplicationContext());return instance;}
    /** Nothing changes for people who have not set the effector up. */
    static boolean wanted(Context c){SharedPreferences p=store(c);return FxIo.READY && p.contains("live") && p.getBoolean("live",true);}
    static SharedPreferences store(Context c){return c.getSharedPreferences("effector",Context.MODE_PRIVATE);}

    /** Only on the way to a loudspeaker. The broadcast does not go through it. */
    static final FxChain GUARD=FxChain.EMPTY.add("howl","速さ",1,"深さ",.8,"ホールド",.7).add("limiter","シーリング",-6);
    private final Context app;private final SharedPreferences prefs;private final AudioManager manager;
    // Input 1 and 2 of an interface have their own list. Anything with one input uses the first.
    private final FxEngine[] engines={new FxEngine(RATE),new FxEngine(RATE)};
    private final FxEngine sum=new FxEngine(RATE),guard=new FxEngine(RATE);
    private final FxEngine.Calm calm=new FxEngine.Calm(RATE);
    private volatile int inId=-1,outId=-1;private volatile boolean loud;
    private final FxChain[] chains={FxChain.EMPTY,FxChain.EMPTY};
    private final float[][] rooms=new float[2][];
    private final boolean[] played=new boolean[2];
    private String base="",baseName="";
    private volatile int inputs=1,editing;
    volatile int bound;
    /** A second microphone takes away what always comes from one direction. Forgotten when the app ends, as the places change. */
    volatile boolean second,paired;
    volatile String pairing="";
    private volatile FxCancel cancel;
    private volatile FxCancel.Study places;
    FxCancel cancelling(){return cancel;}
    FxCancel.Study learning(){return places;}
    void learnPlaces(){cancel=null;places=new FxCancel.Study(RATE);}
    void learned(FxCancel found){places=null;cancel=found;}
    volatile boolean clean;
    private int solo=-1;
    volatile boolean on,monitor,live;
    volatile int input,channel,output,volume;
    volatile String status="停止中",inputName="",outputName="";
    volatile boolean failed,running;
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
        guard.set(GUARD,true,null);
        manager.registerAudioDeviceCallback(new AudioDeviceCallback(){
            public void onAudioDevicesAdded(AudioDeviceInfo[] d){changed();}
            public void onAudioDevicesRemoved(AudioDeviceInfo[] d){changed();}
        },new android.os.Handler(android.os.Looper.getMainLooper()));
        on=prefs.getBoolean("on",true);monitor=prefs.getBoolean("monitor",true);live=prefs.getBoolean("live",true);
        input=prefs.getInt("input",AUTO);channel=prefs.getInt("channel",0);output=prefs.getInt("output",AUTO);volume=prefs.getInt("volume",80);
        clean=prefs.getBoolean("clean",false);second=prefs.getBoolean("second",false);
        bind(prefs.getString("last","phone"),prefs.getString("lastName","スマホのマイク"),prefs.getInt("lastInputs",1),false);
    }
    private static float[] floats(String s){
        String[] v=s.split(",");if(v.length!=FxEngine.BINS)return null;
        float[] r=new float[v.length];
        try{for(int i=0;i<r.length;i++){r[i]=Float.parseFloat(v[i]);if(!(r[i]>=0 && r[i]<1e6f))return null;}}catch(NumberFormatException e){return null;}
        return r;
    }
    private synchronized void apply(){
        for(int i=0;i<2;i++)engines[i].set(solo<0 || i!=current()?chains[i]:chains[i].solo(solo),on,rooms[i]);
        sum.set(FxChain.EMPTY,true,null);
    }
    /** Loads what was set for this device. Each device, and each of its inputs, remembers its own list. */
    private synchronized void bind(String key,String name,int count,boolean keep){
        inputs=count;
        if(!key.equals(base)){
            base=key;baseName=name;solo=-1;learned(null);
            for(int i=0;i<2;i++){
                String k=key+"#"+(i+1);chains[i]=FxChain.decode(prefs.getString("chain:"+k,null));rooms[i]=floats(prefs.getString("room:"+k,""));
                played[i]=prefs.getBoolean("played:"+k,!key.equals("phone") && !key.equals("wired"));
            }
            if(keep)prefs.edit().putString("last",key).putString("lastName",name).putInt("lastInputs",count).apply();
        }
        apply();bound++;
    }
    /** Both inputs are in use at once, each through its own list. */
    boolean both(){return inputs==2 && channel==2 && !second;}
    boolean two(){return inputs==2;}
    int current(){return inputs<2?0:channel==2?(second?0:editing):channel;}
    void edit(int n){editing=n;solo(-1);}
    String target(){return baseName+(inputs==2?" 入力"+(current()+1):"");}
    FxEngine engine(){return engines[current()];}
    float outputPeak(){return both()?sum.outputPeak:engine().outputPeak;}
    float latencyMs(){return (cancel==null?0:cancel.delay*1000f/RATE)+(both()?Math.max(engines[0].latencyMs(),engines[1].latencyMs())+sum.latencyMs():engine().latencyMs());}
    synchronized FxChain chain(){return chains[current()];}
    synchronized void chain(FxChain next){chains[current()]=next;if(next.find(solo)==null)solo=-1;save();apply();}
    void solo(int id){solo=id;apply();}
    int solo(){return solo;}
    synchronized boolean hasRoom(){return rooms[current()]!=null;}
    synchronized void room(float[] bins){
        int at=current();rooms[at]=bins;StringBuilder s=new StringBuilder();
        if(bins!=null)for(int i=0;i<bins.length;i++)s.append(i==0?"":",").append(bins[i]);
        prefs.edit().putString("room:"+base+"#"+(at+1),s.toString()).apply();apply();
    }
    /** An instrument does not push the backing down, a voice does. */
    synchronized boolean played(){return played[current()];}
    synchronized void played(boolean value){int at=current();played[at]=value;prefs.edit().putBoolean("played:"+base+"#"+(at+1),value).apply();}
    boolean instrument(){return both()?played[0] && played[1]:played[current()];}
    void enable(boolean value){on=value;save();apply();}
    synchronized void save(){
        int at=current();
        prefs.edit().putString("chain:"+base+"#"+(at+1),chains[at].encode()).putBoolean("clean",clean).putBoolean("second",second).putBoolean("on",on).putBoolean("monitor",monitor).putBoolean("live",live)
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
    /** A2DP, then the Bluetooth LE speaker and headset of newer Android versions. */
    private static final int[] WIRELESS={AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,27,26};
    private static boolean wireless(AudioDeviceInfo d){for(int t:WIRELESS)if(d.getType()==t)return true;return false;}
    private AudioDeviceInfo sink(){
        int o=AudioManager.GET_DEVICES_OUTPUTS;AudioDeviceInfo d=null;
        if(output==AUTO || output==USB)d=find(o,-1);
        if(d==null && (output==AUTO || output==WIRED))d=find(o,AudioDeviceInfo.TYPE_WIRED_HEADPHONES,AudioDeviceInfo.TYPE_WIRED_HEADSET);
        if(d==null && (output==AUTO || output==WIRELESS_OUT))d=find(o,WIRELESS);
        if(d==null && (output==AUTO || output==SPEAKER))d=find(o,AudioDeviceInfo.TYPE_BUILTIN_SPEAKER);
        return d;
    }
    /** Something was plugged in, connected or removed. Only reopens when the choice leads to another device. */
    private synchronized void changed(){
        if(!running)return;
        AudioDeviceInfo in=source(),out=monitor?sink():null;
        if((in==null?-1:in.getId())!=inId || (out==null?-1:out.getId())!=outId)restart();
    }
    /** A microphone and a loudspeaker in one room can feed back. Earphones on Bluetooth look like a speaker. */
    boolean open(){return loud && !instrument();}
    boolean wireless(){return outputName.startsWith("Bluetooth");}
    boolean usbConnected(){return find(AudioManager.GET_DEVICES_INPUTS,-1)!=null;}
    private static String name(AudioDeviceInfo d){
        switch(d.getType()){
            case AudioDeviceInfo.TYPE_BUILTIN_MIC:return "スマホのマイク";
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER:return "スマホのスピーカー";
            case AudioDeviceInfo.TYPE_WIRED_HEADSET:case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:return "有線イヤホン";
            case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP:case 26:case 27:return "Bluetooth "+d.getProductName();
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
        int channels=usb?(most!=1?2:1):second && in.getType()==AudioDeviceInfo.TYPE_BUILTIN_MIC?2:1;
        long io=FxIo.open(in.getId(),channels,RATE,clean && !usb && !second);
        if(io==0 && channels==2){channels=1;io=FxIo.open(in.getId(),1,RATE,clean && !usb);}
        if(io==0)return name(in)+" を開けません。ほかのアプリが使っていないか確認してください";
        try{
            String note="";outputName="なし";boolean play=false;inId=in.getId();outId=-1;loud=false;
            if(monitor){
                AudioDeviceInfo out=sink();
                if(out!=null){outId=out.getId();loud=wireless(out) || out.getType()==AudioDeviceInfo.TYPE_BUILTIN_SPEAKER;}
                if(out==null)note=output==WIRELESS_OUT?"Bluetoothスピーカーがつながっていません。スマホの設定でつなぐと自動で鳴ります":output==WIRED?"有線イヤホンがつながっていません":output==USB?"USBの音声出力がありません":"音の出力先がありません";
                else if(!usb && output==AUTO && out.getType()==AudioDeviceInfo.TYPE_BUILTIN_SPEAKER)note="マイクの音はハウリングしやすいため、自動ではスピーカーから鳴らしません。鳴らすときは出力先で「スマホのスピーカー」を選んでください";
                else if(FxIo.monitor(io,out.getId(),RATE)){play=true;outputName=name(out);}
                else note=name(out)+" から音を出せません";
            }
            inputName=name(in);failed=false;
            bind(usb?"usb:"+in.getProductName():in.getType()==AudioDeviceInfo.TYPE_WIRED_HEADSET?"wired":"phone",inputName,usb?channels:1,true);
            // An earphone microphone near the mouth with the phone's own one, or two separate ones of the phone.
            boolean side=false;AudioDeviceInfo helper=null;
            if(second && !usb && channels==1)for(AudioDeviceInfo d:manager.getDevices(AudioManager.GET_DEVICES_INPUTS))
                if(d.getType()==AudioDeviceInfo.TYPE_BUILTIN_MIC && d.getId()!=in.getId() && FxIo.pair(io,d.getId(),RATE)){side=true;helper=d;break;}
            // Two streams have a new distance in time whenever they start.
            if(side)learned(null);
            paired=side || channels==2;pairing=side?name(in)+"＋"+name(helper):channels==2?(usb?"入力1＋入力2":"スマホの左右のマイク"):"";
            int lost=FxIo.info(io,4,RATE);

            running=true;status=note;
            int frames=Math.max(64,Math.min(480,FxIo.info(io,0,RATE)));
            float[] raw=new float[frames*channels],x=new float[frames],y=new float[frames];
            int idle=0;long check=0;
            while(now==version){
                int n=FxIo.read(io,raw,frames);
                if(n<0)return inputName+" が外れました";
                if(n==0){if(++idle>10)return inputName+" から音が届きません";continue;}
                idle=0;boolean both=both();int pick=current();
                if(channels==1)System.arraycopy(raw,0,x,0,n);
                else if(second)for(int i=0;i<n;i++){x[i]=raw[2*i+pick];y[i]=raw[2*i+1-pick];}
                else if(both)for(int i=0;i<n;i++){x[i]=raw[2*i];y[i]=raw[2*i+1];}
                else for(int i=0;i<n;i++)x[i]=raw[2*i+pick];
                if(side){
                    int got=FxIo.readPair(io,y,n);
                    if(got<0)return "2本目のマイクが外れました";
                    // A gap moves the two against each other, so what was learned no longer fits.
                    int gaps=FxIo.info(io,4,RATE);
                    if(got<n || gaps!=lost){
                        java.util.Arrays.fill(y,Math.max(0,got),n,0);lost=gaps;
                        if(cancel!=null || places!=null){learned(null);status="マイクの音が一瞬途切れました。テレビの音を覚え直してください";}
                    }
                }
                if(second && (side || channels==2)){
                    FxCancel.Study p=places;if(p!=null)p.add(x,y,n);
                    FxCancel c=cancel;if(c!=null)c.run(x,y,n);
                }
                FxEngine.RoomStudy s=study;if(s!=null)s.add(both && pick==1?y:x,n);
                engines[both?0:pick].process(x,n);
                if(both){engines[1].process(y,n);for(int i=0;i<n;i++)x[i]+=y[i];sum.process(x,n);}
                feed(x,n);
                if(play){
                    float gain=volume*volume*1e-4f;for(int i=0;i<n;i++)x[i]*=gain;
                    if(open()){guard.process(x,n);calm.run(x,n);}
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
