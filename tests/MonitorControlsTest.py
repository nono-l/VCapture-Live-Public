"""Run after RoomTest.sh. Test the real two Android controls with JVM View doubles."""
from pathlib import Path
import subprocess
root=Path(__file__).resolve().parents[1]
out=root/'build/monitor-tests'
out.mkdir(exist_ok=True,parents=True)
src=root/'app/src/main/java/online/vtuder/vcapture'
files=[src/'CastPreview.java',src/'GameComments.java',src/'ListenerNames.java']
def stub(package,name,body):
 p=out/(name+'.java')
 p.write_text('package '+package+';\n'+body)
 files.append(p)
app="online.vtuder.vcapture"
stub("android.app","Activity","public class Activity {}")
stub("android.graphics","Color","public class Color {public static final int BLACK=0,WHITE=1;}")
stub("android.graphics","Typeface","public class Typeface {public static final Typeface DEFAULT_BOLD=null;}")
stub("android.text","TextUtils","public class TextUtils {public enum TruncateAt {END}}")
stub("android.view","Gravity","public class Gravity {public static final int CENTER_VERTICAL=1,CENTER=2,BOTTOM=4,END=8,START=16;}")
stub("android.view","View",'''public class View {
 public interface OnClickListener {void onClick(View v);}
 public boolean pressed,clickable;public int visibility; public String label="";
 public static final int GONE=8,VISIBLE=0;
 public OnClickListener action;
 public View(Object host){}
 public boolean isPressed(){return pressed;}
 public void setClickable(boolean on){clickable=on;}
 public void setLongClickable(boolean on){}
 public void setFocusable(boolean on){}
 public void setOnClickListener(OnClickListener l){action=l;clickable=true;}
 public void click(){assert clickable && visibility==0;action.onClick(this);}
 public void setContentDescription(String label){this.label=label;}
 public void setVisibility(int v){visibility=v;}
 public void setPadding(int a,int b,int c,int d){}
 public void setBackgroundColor(int c){}
 public View getResources(){return this;} public View getDisplayMetrics(){return this;} public float density=1;
}''')
stub("android.view","TextureView","public class TextureView extends View {public TextureView(Object o){super(o);}}")
stub("android.widget","FrameLayout",'''import android.view.View;public class FrameLayout extends View {
 public FrameLayout(Object o){super(o);}
 public static class LayoutParams {
  public int leftMargin;
  public LayoutParams(int w,int h){}
  public LayoutParams(int w,int h,float gravity){}
  public void setMargins(int l,int t,int r,int b){}
 }
 public java.util.ArrayList<View> children=new java.util.ArrayList<>();
 public void addView(View v,int w,int h){children.add(v);}
 public void addView(View v,LayoutParams p){children.add(v);}
 public View child(int index){return children.get(index);}
}''')
stub("android.widget","LinearLayout",'''public class LinearLayout extends FrameLayout {
 public LinearLayout(Object o){super(o);}
 public static final int VERTICAL=1;
 public void setOrientation(int v){}
 public void setGravity(int v){}
}''')
stub("android.widget","TextView",'''public class TextView extends android.view.View {
 public String text="";public TextView(Object o){super(o);}
 public void setText(String s){text=s;}
 public String getText(){return text;}
 public void setTextSize(int v){} public void setTextColor(int v){}
 public void setGravity(int v){} public void setTypeface(Object v){}
 public void setSingleLine(){} public void setMaxLines(int n){}
 public void setIncludeFontPadding(boolean b){} public void setEllipsize(Object v){}
}''')
stub("android.widget","Button","public class Button extends TextView { public Button(Object o){super(o);} public void setMinWidth(int n){} public void setMinimumWidth(int n){} }")
stub("android.widget","Toast","public class Toast {public static final int LENGTH_SHORT=0;public static Toast makeText(Object o,String s,int v){return new Toast();} public void show(){} }")
stub(app,"StudioActivity","class StudioActivity extends android.app.Activity { int opened; void gameComments(){opened++;} void toast(String message){} }")
stub(app,"PressHelp","class PressHelp {static void bind(Object host,Object v,String key){} }")
stub(app,"MonitorTest",'''import java.util.*;
import android.view.*;
import android.widget.*;
public class MonitorTest {
 public static void main(String[] args){
  StudioActivity host=new StudioActivity();
  TextureView texture=new TextureView(host);
  List<Integer> modes=new ArrayList<>();
  CastPreview p=new CastPreview(host,texture,true,modes::add);
  assert !p.clickable && !p.back();
  Object id=new Object();
  p.select(id);p.select(id);assert p.expanded();
  p.click();assert p.back();p.child(3).click();assert !p.expanded();
  p.select(id);assert !p.expanded();p.click();p.child(4).click();
  p.select(null);assert !p.back() && texture==p.child(0);
  assert modes.equals(List.of(1,2,1,0,1,2,0)):modes;
  modes.clear();p=new CastPreview(host,new TextureView(host),false,modes::add);
  p.select(id);assert !p.expanded();p.click();p.click();p.click();assert p.back();
  assert modes.equals(List.of(2,0,2,0));
  System.out.println("PASS automatic large cast, manual small, full/back, disconnect, stable texture and single cast");
  RoomInbox box=new RoomInbox();
  box.start(new RoomInbox.Settings("123",true,RoomInbox.PICK,true,false),true,false);
  GameComments g=new GameComments(host,box);
  View project=g.child(1),done=g.child(2);
  assert project.visibility==8 && done.visibility==8;
  g.child(3).click();g.child(0).click();assert host.opened==2;
  RoomInbox.Entry first=new RoomInbox.Entry("A","hello",0),second=new RoomInbox.Entry("B","next",0);
  box.accept(first,5);box.accept(RoomInbox.Entry.event("visit"),6);box.accept(new RoomInbox.Entry("gift","flower",2),7);
  g.refresh();assert box.latestComment()==first;
  project.click();assert box.screen.comment==first;
  project.click();assert box.screen.comment==null;
  done.pressed=true;box.accept(second,8);g.refresh();done.pressed=false;done.click();
  assert first.done && !second.done && box.commentCount()==1;
  g.refresh();assert ((TextView)((LinearLayout)g.child(0)).child(1)).text.equals("next");
  box.pause(true);g.refresh();assert project.visibility==8;
  box.pause(false);g.refresh();project.click();assert box.screen.comment==second;
  done.click();assert box.screen.comment==null && box.latestComment()==null;
  assert box.list(false,0).size()==2 && done.visibility==8;
  box.mark(first,false);g.refresh();assert box.latestComment()==first;
  box.apply(new RoomInbox.Settings("123",true,RoomInbox.OFF,true,false));g.refresh();assert project.visibility==8;
  System.out.println("PASS game comments, full list, event/gift isolation, show, hide, new arrival mid-press, mark, restore, pause and local-only");
 }
}''')
cp=str(root/'build/room-test')+':'+str(root/'build/android-json.jar')
subprocess.run(['java','-jar',str(root/'build/ecj.jar'),'-17','-proc:none','-cp',cp,'-d',str(out),*map(str,files)],check=True)
subprocess.run(['java','-ea','-cp',str(out)+':'+cp,app+'.MonitorTest'],check=True)
