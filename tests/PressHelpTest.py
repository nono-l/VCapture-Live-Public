"""Checks topic coverage and Android listener contract on the JVM using small UI doubles."""
from pathlib import Path
import subprocess,re,json
root=Path(__file__).resolve().parents[1]
src=root/'app/src/main/java/online/vtuder/vcapture'
out=root/'build/press-test'
out.mkdir(exist_ok=True,parents=True)
files=[src/'PressHelp.java']
def add(name,body):
    p=out/(name+'.java')
    p.write_text(body)
    files.append(p)
add("Activity", """package android.app;
public class Activity { public boolean finish,dead;
 public boolean isFinishing(){return finish;} public boolean isDestroyed(){return dead;}
}""")
add("View", """package android.view;
public class View {
 public boolean attached=true; public int taps; public OnLongClickListener listener;
 public interface OnLongClickListener { boolean onLongClick(View v); }
 public boolean isAttachedToWindow(){return attached;}
 public void setOnLongClickListener(OnLongClickListener l){listener=l;}
 public void press(){if(!listener.onLongClick(this))taps++;}
}""")
add("WindowManager", """package android.view;
public class WindowManager {public static class LayoutParams {public static final int FLAG_SECURE=8192;}}""")
add("AlertDialog", """package android.app;
public class AlertDialog {
 public static int shown; public static String title,body; int flags;
 public AlertDialog getWindow(){return this;}
 public void addFlags(int mask){flags|=mask;}
 public void show(){assert flags==8192;shown++;}
 public static class Builder {
  public Builder(Activity a){}
  public Builder setTitle(String s){title=s;return this;}
  public Builder setMessage(String s){body=s;return this;}
  public Builder setPositiveButton(String s,Object l){assert s.equals("閉じる") && l==null;return this;}
  public AlertDialog create(){return new AlertDialog();}
 }
}""")
keys=re.findall(r'case "([^"]+)"',files[0].read_text())
panel=(src/'SwitchPanel.java').read_text()
inputs=['切替'+label.replace(chr(92)+'n','') for label in re.findall(r'button\([A-Z]+,"([^"]+)"',panel)]
assert len(inputs)==8 and set(inputs)<=set(keys),inputs
for cls,factory in [('RoomPanel','button'),('MainActivity','button'),('LiveActivity','btn')]:
    for label in re.findall(r'\b'+factory+r'\("([^"]+)"',(src/(cls+'.java')).read_text()):
        assert label in keys or label in ('削除','マイク切','●　配信開始'),label
add('HelpTest','''package online.vtuder.vcapture;
import android.app.*;
import android.view.View;
public class HelpTest {
 static boolean paused;
 public static void main(String[] args){
  Activity a=new Activity(); View v=new View();
  for(String key: new String[]{'''+','.join(json.dumps(k,ensure_ascii=False) for k in keys)+'''}){
   int n=AlertDialog.shown;
   PressHelp.bind(a,v,key);v.press();
   assert AlertDialog.shown==n+1 && AlertDialog.title.length()>0 && AlertDialog.body.length()>0:key;
  }
  PressHelp.bind(a,v,()->paused?"表示再開":"表示停止");
  v.press();assert AlertDialog.title.equals("表示停止") && AlertDialog.body.contains("テロップ");
  paused=true;v.press();assert AlertDialog.title.equals("表示再開");
  int n=AlertDialog.shown;
  v.attached=false;v.press();v.attached=true;a.finish=true;v.press();a.finish=false;a.dead=true;v.press();
  assert v.taps==0 && AlertDialog.shown==n;
  System.out.println("PASS help dialogs, secure window, press consumed, pause/resume, stale views");
 }
}''')
subprocess.run(['java','-jar',str(root/'build/ecj.jar'),'-17','-proc:none','-d',str(out),*map(str,files)],check=True)
subprocess.run(['java','-ea','-cp',str(out),'online.vtuder.vcapture.HelpTest'],check=True)
print(len(keys),'help topics, all eight switch inputs')
