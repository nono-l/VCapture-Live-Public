package online.vtuder.vcapture;

import android.graphics.Bitmap;
import android.hardware.display.*;
import android.media.projection.MediaProjection;
import android.net.Uri;
import android.os.*;
import java.util.Arrays;
import static online.vtuder.vcapture.SourceSwitch.*;

/** One network session, one AVC/AAC clock. Only the input and its resources change. */
final class SwitchDesk {
    static final class Share {
        final MediaProjection token;
        final int w,h;
        final boolean sound;
        Share(MediaProjection p,int width,int height,boolean audio){token=p;w=width;h=height;sound=audio;}
    }
    final SourceSwitch<Object> route=new SourceSwitch<>();
    private final Broadcast job;
    private Pick<Object> loaded;
    // Only acknowledge a standby frame once the encoder surface accepted it.
    private volatile Pick<Object> presented;
    void submitted(){presented=loaded;}
    boolean holding(Pick<Object> pick){
        return pick!=null && pick.kind==HOLD && presented==pick && route.current()==pick;
    }
    private Standby music;
    private VideoSource movie;
    private AudioDesk capture;
    private VirtualDisplay display;
    private StudioFeed studio;
    private GameFeed game;
    private UsbFeed usb;
    private Receiver receiver;
    private MirrorSession mirror;
    MirrorSession privatePreview(){
        return mirror!=null && mirror.error==null && !mirror.approved && route.current()==loaded ? mirror:null;
    }
    StudioFeed activeStudio(){return studio;}
    private long since;
    private boolean failedAudio;
    final long limitUs;
    volatile int card;
    volatile boolean melody=true;
    volatile String note="";
    SwitchDesk(Broadcast b,int minutes){job=b;limitUs=minutes*60000000L;}
    void prepare(){if(music==null)music=new Standby();}
    void select(int kind,Object source){
        note="";route.select(kind,source);
        Trace.note("切替要求  "+name(kind));
    }
    static String name(int kind){
        return kind==GAME?"ゲーム":kind==VIDEO?"動画":kind==SCREEN?"画面共有":kind==STUDIO?"STUDIO":kind==IPHONE?"iPhone":kind==ANDROID?"Android受信":kind==USB?"USB":"待機";
    }
    String status(){
        int next=route.current().kind;
        String label=route.live()==next?name(next):name(next)+"を準備中";
        return label+(note.isEmpty()?"":" ・ "+note);
    }
    private void drop(String msg){
        if(route.drop(loaded)){
            Trace.note(msg);note=msg;
            if(loaded.kind==SCREEN){Share old=(Share)loaded.input;job.main.post(()->SwitchService.release(job,old.token));}
        }
    }
    private void releaseInputs(){
        if(game!=null){game.close();game=null;}
        if(usb!=null){usb.close();usb=null;}
        if(mirror!=null){mirror.stop("受信終了");mirror=null;}
        if(receiver!=null){receiver.close();receiver=null;}
        if(movie!=null){movie.close();movie=null;}
        if(studio!=null){studio.close();studio=null;}
        if(capture!=null){try{capture.close();}catch(Exception ignored){}capture=null;}
        if(display!=null){try{display.release();}catch(Exception ignored){}display=null;}
    }
    private void load(StudioGL gl,Pick<Object> p)throws Exception{
        releaseInputs();loaded=p;failedAudio=false;
        since=SystemClock.elapsedRealtime();
        gl.hold(card);
        if(p.kind==USB){
            usb=(UsbFeed)p.input;
            usb.open(job);
        }else if(p.kind==VIDEO){
            gl.resetInput(job.width,job.height);
            movie=new VideoSource(job.app,(Uri)p.input,gl.input,job.program);
        }else if(p.kind==IPHONE || p.kind==ANDROID){
            mirror=(MirrorSession)p.input;
            gl.resetInput(mirror.width,mirror.height);
            receiver=new Receiver(job.app,gl.input,mirror);
            receiver.start();
        }else if(p.kind==GAME){
            game=(GameFeed)p.input;game.start();
        }else if(p.kind==STUDIO){
            studio=(StudioFeed)p.input;studio.start();
        }else if(p.kind==SCREEN){
            Share share=(Share)p.input;
            gl.resetInput(share.w,share.h);
            display=share.token.createVirtualDisplay("V Capture Live",share.w,share.h,job.density,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,gl.input,null,null);
            if(display==null)throw new IllegalStateException();
            if(share.sound)try{
                capture=new AudioDesk(new Commentary(false));capture.openScreen(share.token);
            }catch(Exception e){silent();}
        }
    }
    private void silent(){
        if(capture!=null){try{capture.close();}catch(Exception ignored){}capture=null;}
        failedAudio=true;note=usb==null?"入力音なし":"USB音声なし・映像のみ";Trace.note("切替先の音声を取得できず無音で続行");
    }
    void render(StudioGL gl){
        prepare();
        Pick<Object> p=route.current();
        try{
            if(loaded!=p)load(gl,p);
            if(p.kind==HOLD){gl.hold(card);return;}
            if(p.kind==IPHONE || p.kind==ANDROID){
                renderPhone(gl,p);
                return;
            }
            boolean arrived=false;
            if(p.kind==USB){
                if(usb.failure.isEmpty())arrived=usb.frame(gl);
                long gap=SystemClock.elapsedRealtime()-since;
                if(!usb.failure.isEmpty() || (!arrived && gap>(route.active(p)?4000:60000))){
                    drop((usb.failure.isEmpty()?"USB映像が途切れました":usb.failure)+"・待機へ");
                    releaseInputs();gl.hold(card);return;
                }
                if(arrived && !route.active(p) && route.current()==p){
                    note=usb.width+"×"+usb.height+(usb.sound==null?" ・ 映像のみ":" ・ USB音声");
                    if(usb.sound!=null)try{
                        if(!usb.allowSound)throw new IllegalStateException();
                        capture=new AudioDesk(new Commentary(false));
                        capture.openUsb(usb.sound);
                    }catch(Exception failure){silent();}
                }
            }else if(p.kind==GAME){
                Bitmap b=game.next();
                if(b!=null){
                    try{gl.put(b,false);arrived=true;}finally{game.release(b);}
                }
            }else if(p.kind==STUDIO){
                Bitmap b=studio.next();
                if(b!=null){gl.put(b);arrived=true;}
            }else if(p.kind==VIDEO){
                if(movie.failed)throw new IllegalStateException();
                if(movie.audioError && !failedAudio)silent();
                if(movie.width>0 && movie.height>0)arrived=gl.externalFrame(movie.width,movie.height);
            }else{
                Share share=(Share)p.input;
                arrived=gl.externalFrame(share.w,share.h);
            }
            if(arrived){
                since=SystemClock.elapsedRealtime();
                if(!route.active(p) && route.take(p))Trace.note("切替完了  "+name(p.kind));
            }
            if(!route.active(p)){
                gl.hold(card);
                if(p.kind!=USB && SystemClock.elapsedRealtime()-since>12000)throw new IllegalStateException();
            }
            if(p.kind==VIDEO && SystemClock.elapsedRealtime()-since>15000)throw new IllegalStateException();
        }catch(Exception|LinkageError e){
            drop(name(p.kind)+"を開けず待機に戻りました");releaseInputs();gl.hold(card);
        }
    }
    private void renderPhone(StudioGL gl,Pick<Object> p){
        MirrorSession m=mirror;
        if(!m.approved && SystemClock.elapsedRealtime()-since>180000)m.stop(m.platform()+" の接続待ちが終了しました");
        if(m.error!=null){
            drop(m.error);releaseInputs();gl.hold(card);return;
        }
        MirrorSession.Size size=m.size;
        boolean changed=size!=null && gl.latchExternal();
        if(changed)m.latched=true;
        // A still screen may not have a second frame after the user confirms.
        if(size!=null && m.latched && m.approved && m.error==null && route.current()==p){
            if(!route.active(p) && route.take(p))Trace.note("切替完了  "+m.platform());
            if(route.active(p)){gl.showExternal(size.w,size.h,changed);m.audio.start();return;}
        }
        gl.hold(card);
    }
    int read(short[] out,int n){return read(out,n,false);}
    int read(short[] out,int n,boolean customMusic){
        Arrays.fill(out,0,n,(short)0);
        boolean hold=!route.active(loaded);
        if(!hold && !failedAudio){
            if(mirror!=null && mirror.approved && mirror.error==null)mirror.audio.read(out,n,System.nanoTime());
            else if(movie!=null)movie.read(out,n);
            else if(game!=null && job.program)game.read(out,n);
            else if(studio!=null && job.program)studio.read(out,n);
            else if(capture!=null)try{
                if(usb!=null)capture.usbPcm(out,n);else capture.screenPcm(out,n);
            }catch(Exception e){silent();Arrays.fill(out,(short)0);}
        }
        if(music!=null){
            if(customMusic)music.reset();
            else music.blend(out,n,hold,melody);
        }
        return hold?HOLD:loaded.kind;
    }
    void close(){releaseInputs();}
}
