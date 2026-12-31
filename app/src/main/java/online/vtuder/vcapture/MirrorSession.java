package online.vtuder.vcapture;

import android.view.Surface;

/** One attempt, never reused for another phone. UI-only details stay off the program output. */
final class MirrorSession {
    static final class Size {
        final int w,h;
        Size(int width,int height){w=width;h=height;}
    }
    final MirrorPcm audio=new MirrorPcm();
    final int width,height;
    final boolean androidInput;
    volatile String check="",manual="";
    String platform(){return androidInput?"Android":"iPhone";}
    String instructions(){
        if(!androidInput)return "iPhone のコントロールセンターで「画面ミラーリング」→「"+device+"」を選択";
        if(connecting)return "送信端末で共有する画面を選んでください";
        return "送信側で「Android 送信」→「"+device+"」を選択。\n機器番号　"+check+"\n手入力　"+manual;
    }
    volatile String device="",pin="",error;
    volatile Size size;
    volatile boolean connecting,latched,approved;
    volatile Surface preview;
    private Surface shown;
    MirrorSession(int w,int h){this(w,h,false);}
    MirrorSession(int w,int h,boolean android){width=w;height=h;androidInput=android;}
    synchronized void code(String value){
        if(error!=null)return;
        if(latched || approved || size!=null){stop("新しい接続要求のため待機に戻りました");return;}
        if(value!=null && value.matches("[0-9]{1,8}"))pin=value;
    }
    synchronized void picture(int w,int h){
        if(error!=null)return;
        pin="";size=new Size(w,h);
    }
    synchronized void connect(){
        if(connecting && (latched || approved)){stop(platform()+" の接続が変更されました");return;}
        connecting=true;
    }
    synchronized void disconnect(){
        // iOS may close a control connection between pairing and the first picture.
        if(connecting || size!=null || latched)stop(platform()+" の接続が終了しました");
    }
    synchronized void stop(String message){
        if(error==null)error=message;
        pin="";approved=false;shown=null;audio.close();
    }
    synchronized void previewed(Surface target){
        if(latched && target==preview && error==null)shown=target;
    }
    synchronized boolean canTake(){
        return error==null && latched && preview!=null && preview==shown;
    }
    synchronized boolean take(){
        if(!canTake())return false;
        approved=true;return true;
    }
}
