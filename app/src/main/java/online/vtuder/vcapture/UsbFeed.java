package online.vtuder.vcapture;

import android.hardware.usb.UsbDevice;
import android.media.AudioDeviceInfo;
import android.os.SystemClock;

/** One UVC acquisition per selection. The render thread owns attach and close. */
final class UsbFeed implements Input.Listener {
    private final UsbDevice device;
    final AudioDeviceInfo sound;
    private Broadcast job;
    private volatile Input opened;
    private Input input;
    private volatile boolean closed;
    volatile String failure="";
    volatile boolean allowSound;
    private boolean attached;
    private long attachedAt;
    int width,height;
    UsbFeed(UsbDevice device,AudioDeviceInfo sound){this.device=device;this.sound=sound;}
    void open(Broadcast job){
        this.job=job;
        input=new Input(job.app,device,job.encoding,this);
    }
    private boolean current(){
        return !closed && !job.done && !job.show.stopped && job.desk.route.current().input==this;
    }
    @Override public void ready(Input source){
        if(!current())return;
        try{
            allowSound=SwitchService.beginUsb(job,this,sound!=null);
            if(!current())return;
            Trace.note("USB 映像準備完了 "+source.size.width+" × "+source.size.height+" / "+source.size.fps+" fps");
            opened=source;
        }catch(RuntimeException e){failure="USBの継続利用を許可できません。画面を開いて再試行してください";}
    }
    @Override public void failed(Input source,String reason){
        if(current())failure=reason.contains("外れ")?"USB機器が外れました":
            reason.contains("許可")?"USB接続が許可されませんでした":"USBを開けません。接続と給電を確認してください";
    }
    boolean frame(StudioGL gl){
        Input src=opened;
        if(src==null)return false;
        if(!attached){
            width=src.size.width;height=src.size.height;
            gl.resetInput(width,height);
            src.renderer.addSlaveSurface(3,gl.input,true,-1);
            attachedAt=SystemClock.elapsedRealtime();attached=true;
        }
        boolean fresh=gl.externalFrame(width,height);
        if(!fresh && SystemClock.elapsedRealtime()-attachedAt>8000 && src.lastFrame==0)
            failure="USB映像が届きません";
        return fresh;
    }
    void close(){
        if(closed)return;
        closed=true;
        try{if(attached)input.renderer.removeSlaveSurface(3);}catch(RuntimeException|LinkageError ignored){}
        try{if(input!=null)input.close();}catch(RuntimeException|LinkageError ignored){}
        if(job!=null)job.main.post(()->SwitchService.endUsb(job,this));
    }
}
