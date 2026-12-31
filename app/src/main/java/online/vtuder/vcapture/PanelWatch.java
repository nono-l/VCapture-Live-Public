package online.vtuder.vcapture;

import android.accessibilityservice.AccessibilityService;
import android.view.accessibility.AccessibilityEvent;
import android.content.Intent;

/** The framework filters to SystemUI packages. Never request the view tree or event text. */
public final class PanelWatch extends AccessibilityService {
    static volatile PanelWatch current;
    @Override protected void onServiceConnected(){current=this;}
    @Override public void onAccessibilityEvent(AccessibilityEvent event){
        if(event!=null && current==this)PrivacyOptions.signal(true);
    }
    @Override public void onInterrupt(){PrivacyOptions.signal(true);}
    private void lost(){if(current==this){current=null;PrivacyOptions.signal(true);}}
    @Override public boolean onUnbind(Intent i){lost();return super.onUnbind(i);}
    @Override public void onDestroy(){lost();super.onDestroy();}
}
