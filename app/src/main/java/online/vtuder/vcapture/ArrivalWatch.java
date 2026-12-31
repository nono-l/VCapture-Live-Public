package online.vtuder.vcapture;

import android.service.notification.*;

public final class ArrivalWatch extends NotificationListenerService {
    static volatile ArrivalWatch current;
    @Override public void onListenerConnected(){current=this;}
    @Override public void onNotificationPosted(StatusBarNotification n){
        // Ignore our own ongoing controller, which updates each time the guard changes.
        if(n!=null && !getPackageName().equals(n.getPackageName()))PrivacyOptions.signal(false);
    }
    private void lost(){if(current==this){current=null;PrivacyOptions.signal(false);}}
    @Override public void onListenerDisconnected(){lost();}
    @Override public void onDestroy(){lost();super.onDestroy();}
}
