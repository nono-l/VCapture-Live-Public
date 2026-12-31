"""JVM integration. Run AvatarTest.py first. Uses Android context, time and audio doubles."""
import subprocess as sp
from pathlib import Path
root=Path(__file__).resolve().parents[1]
out=root/'build/projection-test'
out.mkdir(exist_ok=True,parents=True)
src=root/'app/src/main/java/online/vtuder/vcapture'
files=[src/(name+'.java') for name in ('AvatarEngine ProjectionActions Trace Movie Publisher Show Commentary LiveMic Avc LanMux LanStats LanUpload LanServer RemoteDesk LivePreview RemoteTools ScreenPause RoomInbox RoomEvents EventLog RoomStream StageUsers RoomGifts GiftImages RoomSocket ShowroomPolicy').split()]
def stub(pkg,name,s):
 p=out/(name+'.java')
 p.write_text('package '+pkg+';\n'+s)
 files.append(p)
stub('android.content','SharedPreferences','''public class SharedPreferences{
 java.util.Map<String,Integer> map=new java.util.HashMap<>();
 public int getInt(String k,int d){return map.getOrDefault(k,d);}
 public float getFloat(String k,float f){return f;}public String getString(String k,String s){return s;}
 public boolean getBoolean(String k,boolean b){return b;}
 public Editor edit(){return new Editor();}
 public class Editor{
 public Editor putInt(String k,int v){map.put(k,v);return this;}public Editor putBoolean(String k,boolean b){return this;}
 public Editor putFloat(String k,float n){return this;}public Editor putString(String k,String s){return this;}public void apply(){}
 }}''')
stub('android.content','Context','''import java.io.*; public class Context{
 SharedPreferences prefs=new SharedPreferences();
 public Context getApplicationContext(){return this;}public SharedPreferences getSharedPreferences(String s,int i){return prefs;}
 public File getNoBackupFilesDir(){return new File(".");}
 public Context getContentResolver(){return this;}public InputStream openInputStream(Object o){return null;}
 public Context getAssets(){return this;}public InputStream open(String s){return null;}
}''')
stub('android.net','Uri','public class Uri{}')
stub('android.graphics','RectF','public class RectF{public RectF(float a,float b,float c,float d){}}')
stub('android.util','AtomicFile','''import java.io.*;public class AtomicFile{
 public AtomicFile(File f){}public File getBaseFile(){return null;}public InputStream openRead(){return null;}
 public FileOutputStream startWrite(){return null;}public void finishWrite(Object o){}public void failWrite(Object o){}public void delete(){}
}''')
stub('android.os','SystemClock','public class SystemClock{public static volatile long t=10000;public static long elapsedRealtime(){return t;}}')
stub('online.vtuder.vcapture','Broadcast','''class Broadcast {
 final RoomInbox inbox=new RoomInbox(); AvatarEngine avatar; boolean done;
 Broadcast mix=this,mic=this;int voice,peak;boolean sending(){return false;}
}''')
cp=':'.join(str(root/'build'/x) for x in ['android-json.jar','avatar-test','projection-test'])
sp.run(['java','-jar',str(root/'build/ecj.jar'),'-17','-warn:none','-proc:none','-d',str(out),'-cp',cp,*map(str,files),str(root/'tests/ProjectionTest.java')],check=True)
sp.run(['java','-ea','-Djava.awt.headless=true','-cp',cp,'online.vtuder.vcapture.ProjectionTest',str(root/'app/src/main/assets/tiara-vtuber.zip')],cwd=out,check=True)
