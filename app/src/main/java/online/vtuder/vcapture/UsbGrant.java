package online.vtuder.vcapture;

import android.Manifest;
import android.app.*;
import android.content.pm.PackageManager;
import android.os.Bundle;
import java.util.ArrayList;

/** Keep this permission result separate from projection and mic controls. */
@SuppressWarnings("deprecation")
public final class UsbGrant extends Fragment {
    private Runnable continuation;
    public UsbGrant(){}
    static void request(Activity host,boolean sound,Runnable callback){
        ArrayList<String> needed=new ArrayList<>();
        for(String permission:new String[]{Manifest.permission.CAMERA,Manifest.permission.RECORD_AUDIO}){
            if(!sound && Manifest.permission.RECORD_AUDIO.equals(permission))continue;
            if(host.checkSelfPermission(permission)!=PackageManager.PERMISSION_GRANTED)needed.add(permission);
        }
        if(needed.isEmpty()){callback.run();return;}
        FragmentManager fm=host.getFragmentManager();
        if(fm.isStateSaved() || fm.findFragmentByTag("usb-grant")!=null)return;
        UsbGrant fragment=new UsbGrant();fragment.continuation=callback;
        fm.beginTransaction().add(fragment,"usb-grant").commitNow();
        fragment.requestPermissions(needed.toArray(new String[0]),216);
    }
    public void onCreate(Bundle saved){
        super.onCreate(saved);
        if(saved!=null && continuation==null)remove();
    }
    private void remove(){
        if(getFragmentManager()!=null)getFragmentManager().beginTransaction().remove(this).commitAllowingStateLoss();
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){
        if(code!=216)return;
        Runnable next=continuation;continuation=null;remove();
        if(next!=null && results.length!=0)next.run();
    }
}
