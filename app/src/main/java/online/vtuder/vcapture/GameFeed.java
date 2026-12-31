package online.vtuder.vcapture;

import android.graphics.*;
import android.os.*;
import android.util.Base64;
import android.webkit.WebView;
import java.io.IOException;
import java.util.ArrayDeque;

/** UI owns the WebView. Only its pixels cross to the encoder. No window screenshots. */
final class GameFeed {
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final WebView view;
    private final int width,height,interval;
    private volatile boolean closed,started;
    private volatile long last;
    private final StudioPcm pcm=new StudioPcm();
    final boolean sound;
    private final ArrayDeque<Bitmap> pool=new ArrayDeque<>();
    private Bitmap ready;
    volatile OverlayLabel title;
    GameFeed(WebView v,int w,int h,int fps,boolean music){
        view=v;double scale=Math.min(1.0,1280.0/Math.max(w,h));
        width=Math.max(2,(int)(w*scale));height=Math.max(2,(int)(h*scale));
        interval=Math.max(42,1000/Math.max(1,fps));sound=music;
    }
    void start(){
        last=SystemClock.elapsedRealtime();started=true;
        ui.post(draw);
    }
    void audio(String data){
        if(!started || closed || !sound || data==null || data.length()!=10924)return;
        try{pcm.push(Base64.decode(data,Base64.NO_WRAP));}catch(IllegalArgumentException ignored){}
    }
    private final Runnable draw=new Runnable(){
        public void run(){
            if(closed)return;
            if(!view.isShown() || view.getWidth()<=0 || view.getHeight()<=0){
                ui.postDelayed(this,80);return;
            }
            long begin=SystemClock.elapsedRealtime();
            Bitmap b;
            synchronized(GameFeed.this){b=pool.poll();}
            try{
                if(b==null)b=Bitmap.createBitmap(width,height,Bitmap.Config.ARGB_8888);
                Canvas c=new Canvas(b);c.drawColor(Color.BLACK);
                c.save();
                float f=Math.min(width/(float)view.getWidth(),height/(float)view.getHeight());
                c.translate((width-view.getWidth()*f)/2,(height-view.getHeight()*f)/2);
                c.scale(f,f);c.clipRect(0,0,view.getWidth(),view.getHeight());
                c.translate(-view.getScrollX(),-view.getScrollY());view.draw(c);
                c.restore();
                OverlayLabel label=title;
                if(label!=null)label.draw(c,width,height);
                c.setBitmap(null);
                synchronized(GameFeed.this){
                    if(closed){b.recycle();return;}
                    if(ready!=null)pool.add(ready);
                    ready=b;last=SystemClock.elapsedRealtime();
                }
            }catch(RuntimeException|OutOfMemoryError e){close();return;}
            ui.postDelayed(this,Math.max(8,interval-(SystemClock.elapsedRealtime()-begin)));
        }
    };
    synchronized Bitmap next()throws IOException{
        if(closed || SystemClock.elapsedRealtime()-last>4000)throw new IOException("ゲームの描画が停止しました");
        Bitmap b=ready;ready=null;return b;
    }
    synchronized void release(Bitmap b){if(closed)b.recycle();else pool.add(b);}
    void read(short[] data,int count){if(!closed && sound)pcm.read(data,count);}
    synchronized void close(){
        closed=true;ui.removeCallbacksAndMessages(null);
        if(ready!=null){ready.recycle();ready=null;}
        while(!pool.isEmpty())pool.remove().recycle();
    }
}
