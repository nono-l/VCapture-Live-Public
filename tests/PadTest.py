"""Verify the actual AvatarPad's event routing and layout with lightweight view doubles."""
from pathlib import Path
import subprocess
root=Path(__file__).resolve().parents[1]
out=root/'build/pad-tests'
out.mkdir(exist_ok=True,parents=True)
src=root/'app/src/main/java/online/vtuder/vcapture'
files=[src/'AvatarPad.java']
def stub(pkg,name,body):
 p=out/(name+'.java')
 p.write_text('package '+pkg+';\n'+body)
 files.append(p)
app="online.vtuder.vcapture"
stub('android.app','Activity','''public class Activity {
 public android.content.SharedPreferences prefs=new android.content.SharedPreferences();
 public android.content.SharedPreferences getSharedPreferences(String name,int n){return prefs;}
}''')
stub('android.content','SharedPreferences','''public class SharedPreferences{
 public int pos;
 public int getInt(String key,int f){assert key.equals("padEdge");return pos;}
 public SharedPreferences edit(){return this;}
 public SharedPreferences putInt(String key,int n){assert key.equals("padEdge");pos=n;return this;}
 public void apply(){}
}''')
stub('android.app','AlertDialog','''public class AlertDialog {
 public interface Click{void click(AlertDialog d,int n);}
 public static Click pick;
 public static class Builder{
 public Builder(Activity a){}public Builder setTitle(String s){return this;}
 public Builder setSingleChoiceItems(String[] names,int i,Click cb){assert names.length==4;pick=cb;return this;}
 public Builder setNegativeButton(String s,Object o){return this;}
 public AlertDialog create(){return new AlertDialog();}
 }
 public AlertDialog getWindow(){return this;}
 public void addFlags(int n){} public void show(){}public void dismiss(){}
}''')
stub('android.os','SystemClock','public class SystemClock{public static long elapsedRealtime(){return 123;}}')
stub('android.util','TypedValue','public class TypedValue{public static final int COMPLEX_UNIT_SP=2;}')
stub('android.view','Gravity','public class Gravity{public static final int CENTER=17;}')
stub('android.view','WindowManager','public class WindowManager{ public static class LayoutParams{public static final int FLAG_SECURE=1;} }')
stub('android.view','View','''public class View{
 public static final int GONE=8,VISIBLE=0; public int visibility;public Object parent;
 public interface OnClickListener{void onClick(View v);}public OnClickListener action;
 public void setOnClickListener(OnClickListener cb){action=cb;}public void click(){action.onClick(this);}
 public Object getParent(){return parent;}public Object getContext(){return this;}
 public void setVisibility(int v){visibility=v;}public void setBackgroundColor(int c){}
 public void setLayoutParams(Object lp){}
 public boolean isAttachedToWindow(){return parent!=null;}public void removeCallbacks(Runnable r){}public void postDelayed(Runnable r,int n){}
 protected void onAttachedToWindow(){}protected void onDetachedFromWindow(){}
}''')
stub('android.widget','LinearLayout','''import android.view.View;
public class LinearLayout extends View{
 public static final int HORIZONTAL=0,VERTICAL=1; public int axis;
 public LinearLayout(Object host){}
 public void setOrientation(int n){axis=n;}public void setGravity(int n){}
 public static class LayoutParams{
 public LayoutParams(int x,int y){}public LayoutParams(int x,int y,float w){}public void setMargins(int a,int b,int c,int d){}
 }
 public java.util.ArrayList<View> rows=new java.util.ArrayList<>();
 public void addView(View v){addView(v,rows.size(),null);}public void addView(View v,int w,int h){addView(v);}
 public void addView(View v,LayoutParams p){addView(v);}
 public void addView(View v,int i,LayoutParams p){assert v.parent==null;v.parent=this;rows.add(i,v);}
 public void removeView(View v){assert rows.remove(v);v.parent=null;}
 public void removeAllViews(){for(View v:rows)v.parent=null;rows.clear();}
}''')
stub('android.widget','ScrollView','public class ScrollView extends LinearLayout {public ScrollView(Object o){super(o);}public void setFillViewport(boolean v){}}')
stub('android.widget','Button','''public class Button extends android.view.View {
 public Button(Object o){}public void setText(String s){}public void setTextColor(int n){}
 public void setMinWidth(int n){}public void setMinimumWidth(int n){}public void setPadding(int a,int b,int c,int d){}
 public void setAutoSizeTextTypeUniformWithConfiguration(int a,int b,int c,int d){}public void setSingleLine(){}
 public void setContentDescription(String s){}public void setAllCaps(boolean on){}
}''')
stub(app,'PadTest','''import android.widget.*;import android.view.*;import android.app.*;
class AvatarPanel{
 Activity host=new Activity();AvatarPanel model=this;AvatarRig rig=new AvatarRig();
 android.content.SharedPreferences prefs=host.prefs;
 boolean folded,enabled=true;int last=-1;AvatarPad pad;
 void perform(int n,boolean f){last=n;}
 void fold(boolean on){folded=on;pad.refresh();}
 int dp(int n){return n;}
}
class AvatarRig{AvatarAction action=new AvatarAction();}
class AvatarAction{static String[] LABEL={"0","1","2","3","4","5","6","7","8","9"};boolean supported=true,hands=true;String label(long now){return "";}}
class PressHelp{static void bind(Object a,Object b,String s){}}
public class PadTest{
 public static void main(String[] args){
 AvatarPanel p=new AvatarPanel();LinearLayout root=new LinearLayout(p.host);
 AvatarPad pad=p.pad=new AvatarPad(p,root);
 LinearLayout dock=(LinearLayout)root.rows.get(0);
 View web=new View();pad.content.addView(web);
 for(int n:new int[]{0,3,1,2,0,1,3,2}){
 AvatarPad.choose(p.host,new Button(p.host));AlertDialog.pick.click(new AlertDialog(),n);pad.refresh();
 assert dock.axis==(n<2?1:0) && dock.rows.size()==2 && dock.rows.get(n==1 || n==2?0:1)==pad;
 LinearLayout bar=(LinearLayout)pad.rows.get(0);if(n>1)bar=(LinearLayout)bar.rows.get(0);
 assert bar.rows.size()==12;
 for(int i=0;i<6;i++){bar.rows.get(i).click();assert p.last==i+1;}
 bar.rows.get(10).click();assert bar.rows.get(0).visibility==8;
 for(int i=6;i<9;i++){bar.rows.get(i).click();assert p.last==i+1;}
 bar.rows.get(9).click();assert p.last==0;
 bar.rows.get(10).click();assert bar.rows.get(6).visibility==8;
 bar.rows.get(11).click();assert p.folded;pad.rows.get(0).click();assert !p.folded;
 assert web.parent==pad.content && pad.content.parent==dock;
 pad.controls(false);assert pad.visibility==8;pad.controls(true);assert pad.visibility==0;
 }
 p.enabled=false;pad.refresh();assert pad.visibility==8;
 p.enabled=true;p.rig.action.supported=false;pad.refresh();assert pad.visibility==8;
 p.prefs.pos=9;assert AvatarPad.edge(p.prefs)==0;
 System.out.println("PASS 4 edges, settings, 9 actions, stop, fold, expand, disabled, unsupported, game attached");
 }
}''')
subprocess.run(['java','-jar',str(root/'build/ecj.jar'),'-17','-warn:none','-proc:none','-d',str(out),*map(str,files)],check=True)
subprocess.run(['java','-ea','-cp',str(out),app+'.PadTest'],check=True)
