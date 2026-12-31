package online.vtuder.vcapture;

import android.app.*;
import android.content.Intent;
import android.os.Build;

/** A pending action belongs to one projection. A delayed tap cannot toggle another session. */
final class ScreenActions {
    static String summary(Broadcast b){
        ScreenPause p=b.tools.sharing;
        return (p==null?"":p.checking?"通知対策を確認中　":p.status()+"　")+b.mix.mic.status();
    }
    private static void add(Notification.Builder n,Service service,ScreenPause guard,String name,String title,int code){
        Intent i=new Intent(service,service.getClass()).setAction("screen."+name+"."+guard.id);
        PendingIntent pi=PendingIntent.getService(service,code,i,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Action.Builder action=new Notification.Action.Builder(null,title,pi);
        if(Build.VERSION.SDK_INT>=31 && ("restore".equals(name)||"unmute".equals(name)))action.setAuthenticationRequired(true);
        n.addAction(action.build());
    }
    static void add(Notification.Builder n,Service service,Broadcast b,PendingIntent open){
        ScreenPause p=b.tools.sharing;
        if(p==null)return;
        if(!p.checking)add(n,service,p,p.hidden()&&!p.resuming()?"restore":"hide",p.action(),92);
        if(b.mix.mic.capturing()){
            boolean on=b.mix.mic.sending();
            add(n,service,p,on?"mute":"unmute",on?"マイク消音":"消音解除",93);
        }else if(b.castOut==null)n.addAction(new Notification.Action.Builder(null,"マイク設定",open).build());
        add(n,service,p,"stop",b.castOut==null?"配信停止":"送信停止",94);
    }
    static boolean handle(Broadcast b,String cmd){
        if(cmd==null || !cmd.startsWith("screen."))return false;
        if(b==null || b.done || b.show.stopped)return true;
        ScreenPause p=b.tools.sharing;
        if(p==null || !cmd.endsWith("."+p.id))return true;
        String op=cmd.split("\\.")[1];
        if((op.equals("unmute") || op.equals("restore")) && b.app.getSystemService(KeyguardManager.class).isKeyguardLocked())return true;
        switch(op){
            case "stop":b.stop();break;
            case "mute":b.mix.mic.mute(true);break;
            case "unmute":b.mix.mic.mute(false);break;
            case "restore":PrivacyOptions.command(b,true);break;
            case "hide":PrivacyOptions.command(b,false);break;
        }
        return true;
    }
}
