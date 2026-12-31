package online.vtuder.vcapture;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.service.notification.*;
import android.provider.Settings;
import android.widget.Toast;

/** Only manage a rule owned by this app. Never replace the global DND policy. */
final class QuietMode {
    private static final String ID="vc-rule";
    private static final Uri CONDITION=Uri.parse("condition://online.vtuder.vcapture.live/android-share");
    static boolean allowed(Context c){
        try{return c.getSystemService(NotificationManager.class).isNotificationPolicyAccessGranted();}
        catch(RuntimeException e){return false;}
    }
    static void settings(Activity a){
        try{a.startActivity(new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS));}
        catch(RuntimeException e){Toast.makeText(a,"端末の設定でサイレント モードのアクセスを確認してください",Toast.LENGTH_LONG).show();}
    }
    static void clear(Context c){
        SharedPreferences p=PrivacyOptions.prefs(c);
        String id=p.getString(ID,null);
        if(id==null || !allowed(c))return;
        try{
            NotificationManager nm=c.getSystemService(NotificationManager.class);
            AutomaticZenRule r=nm.getAutomaticZenRule(id);
            if(r!=null && CONDITION.equals(r.getConditionId())){
                nm.setAutomaticZenRuleState(id,new Condition(CONDITION,"共有終了",Condition.STATE_FALSE));
                if(!nm.removeAutomaticZenRule(id))return;
            }
            p.edit().remove(ID).apply();
        }catch(RuntimeException e){Trace.note("サイレント モードの解除を端末で確認してください");}
    }
    static boolean begin(Context c){
        clear(c);
        SharedPreferences p=PrivacyOptions.prefs(c);
        if(!p.getBoolean("quiet",false))return true;
        if(!allowed(c) || p.contains(ID))return false;
        try{
            NotificationManager nm=c.getSystemService(NotificationManager.class);
            ZenPolicy policy=new ZenPolicy.Builder().disallowAllSounds().allowMedia(true).allowAlarms(true)
                .showPeeking(false).showStatusBarIcons(false).showFullScreenIntent(false).build();
            AutomaticZenRule rule=new AutomaticZenRule("V Capture 画面共有",null,new ComponentName(c,QuietActivity.class),
                CONDITION,policy,NotificationManager.INTERRUPTION_FILTER_PRIORITY,true);
            String id=nm.addAutomaticZenRule(rule);
            if(id==null)return false;
            if(!p.edit().putString(ID,id).commit()){nm.removeAutomaticZenRule(id);return false;}
            nm.setAutomaticZenRuleState(id,new Condition(CONDITION,"画面共有中",Condition.STATE_TRUE));
            return true;
        }catch(RuntimeException e){clear(c);return false;}
    }
    static boolean effective(Context c){
        if(!PrivacyOptions.prefs(c).getBoolean("quiet",false))return true;
        if(!allowed(c))return false;
        try{
            NotificationManager nm=c.getSystemService(NotificationManager.class);
            int mode=nm.getCurrentInterruptionFilter();
            return mode!=NotificationManager.INTERRUPTION_FILTER_ALL && mode!=NotificationManager.INTERRUPTION_FILTER_UNKNOWN &&
                (nm.getConsolidatedNotificationPolicy().suppressedVisualEffects & NotificationManager.Policy.SUPPRESSED_EFFECT_PEEK)!=0;
        }catch(RuntimeException e){return false;}
    }
}
