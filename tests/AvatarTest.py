"""Headless rendering check, Java2D doubles for the Android Canvas API."""
from pathlib import Path
import subprocess,sys
root=Path(__file__).resolve().parents[1]
out=root/'build/avatar-test'
out.mkdir(exist_ok=True,parents=True)
src=root/'app/src/main/java/online/vtuder/vcapture'
files=[src/'AvatarRig.java',src/'AvatarMotion.java',src/'AvatarAction.java',src/'AvatarLook.java',src/'AvatarDye.java',src/'OverlayLabel.java']
def stub(name,code,pkg='android.graphics'):
 p=out/(name+'.java')
 p.write_text('package '+pkg+';\nimport java.awt.image.*;import java.awt.geom.*;import javax.imageio.*;import java.io.*;\n'+code)
 files.append(p)
stub("Bitmap",'''public class Bitmap {
 public enum Config { ARGB_8888 }
 public static Bitmap createBitmap(int w,int h,Config c){return new Bitmap(new BufferedImage(w,h,2));}
 public void getPixels(int[] a,int off,int stride,int x,int y,int w,int h){b.getRGB(x,y,w,h,a,off,stride);}
 public void setPixels(int[] a,int off,int stride,int x,int y,int w,int h){b.setRGB(x,y,w,h,a,off,stride);}
 public BufferedImage b; public Bitmap(BufferedImage i){b=i;}
 public int getWidth(){return b.getWidth();} public int getHeight(){return b.getHeight();}
 public void eraseColor(int color){java.awt.Graphics2D g=b.createGraphics();g.setComposite(java.awt.AlphaComposite.Clear);g.fillRect(0,0,getWidth(),getHeight());g.dispose();}
}''')
stub('BitmapFactory','''public class BitmapFactory {
 public static class Options {public boolean inJustDecodeBounds,inScaled;public int outWidth,outHeight,inSampleSize;}
 public static Bitmap decodeByteArray(byte[] d,int i,int n,Options o){
 try{BufferedImage b=ImageIO.read(new ByteArrayInputStream(d));o.outWidth=b.getWidth();o.outHeight=b.getHeight();if(o.inJustDecodeBounds)return null;
 if(o.inSampleSize==2){
 BufferedImage small=new BufferedImage((b.getWidth()+1)/2,(b.getHeight()+1)/2,2);
 java.awt.Graphics2D g=small.createGraphics();g.drawImage(b,0,0,small.getWidth(),small.getHeight(),null);g.dispose();b=small;
 }
 return new Bitmap(b);}
 catch(Exception e){throw new IllegalArgumentException(e);}
 }
}''')
stub('Paint','''public class Paint {public static final int ANTI_ALIAS_FLAG=1,FILTER_BITMAP_FLAG=2;public Paint(int n){}
 public int color=0xffffffff;public float size;
 public void setColor(int c){color=c;} public void setTextSize(float s){size=s;} public void setFakeBoldText(boolean b){}
 public java.awt.Font font(){return new java.awt.Font("Noto Sans CJK JP",1,Math.round(size));}
 public float ascent(){return -size*.92f;}public float descent(){return size*.25f;}
 public float measureText(String s){return (float)font().getStringBounds(s,new java.awt.font.FontRenderContext(null,true,true)).getWidth();} public void setAlpha(int a){} }''')
stub('TextPaint','public class TextPaint extends android.graphics.Paint {public TextPaint(int n){super(n);}}','android.text')
stub('TextUtils','''public class TextUtils {
 public enum TruncateAt {END}
 public static CharSequence ellipsize(CharSequence text,TextPaint p,float w,TruncateAt x){String s=text.toString();if(p.measureText(s)<=w)return s;
 while(s.length()>0 && p.measureText(s+"…")>w)s=s.substring(0,s.length()-1);return s+"…";}
}''','android.text')
stub('Canvas','''public class Canvas {
 java.awt.Graphics2D g;java.util.ArrayDeque<AffineTransform> history=new java.util.ArrayDeque<>();
 public void drawRoundRect(float x,float y,float x2,float y2,float rx,float ry,Paint p){
 g.setColor(new java.awt.Color(p.color,true));g.fill(new RoundRectangle2D.Float(x,y,x2-x,y2-y,2*rx,2*ry));}
 public void drawText(String s,float x,float y,Paint p){g.setColor(new java.awt.Color(p.color,true));g.setFont(p.font());g.drawString(s,x,y);}
 public Canvas(Bitmap b){g=b.b.createGraphics();g.setRenderingHint(java.awt.RenderingHints.KEY_INTERPOLATION,java.awt.RenderingHints.VALUE_INTERPOLATION_BILINEAR);}
 public void translate(float x,float y){g.translate(x,y);}
 public void rotate(float angle){g.rotate(Math.toRadians(angle));}
 public void scale(float x,float y){g.scale(x,y);}
 public void save(){history.push(g.getTransform());}
 public void restore(){g.setTransform(history.pop());}
 public void setBitmap(Bitmap b){g.dispose();}
 public void drawBitmap(Bitmap b,int x,int y,Paint p){g.drawImage(b.b,x,y,null);}
 public void drawBitmapMesh(Bitmap b,int w,int h,float[] v,int offset,int[] col,int k,Paint p){
 double dx=b.getWidth()/(double)w,dy=b.getHeight()/(double)h;
 for(int j=0;j<h;j++)for(int i=0;i<w;i++){
 int a=(j*(w+1)+i)*2,l=a+2,m=a+(w+1)*2;
 for(int f=0;f<2;f++){
 int q=f==0?a:m+2,u=f==0?l:m,r=f==0?m:l; double sign=f==0?1:-1;
 var copy=(java.awt.Graphics2D)g.create();
 Path2D.Float tri=new Path2D.Float();tri.moveTo(v[q],v[q+1]);tri.lineTo(v[u],v[u+1]);tri.lineTo(v[r],v[r+1]);tri.closePath();copy.clip(tri);
 copy.transform(new AffineTransform(sign*(v[u]-v[q])/dx,sign*(v[u+1]-v[q+1])/dx,sign*(v[r]-v[q])/dy,sign*(v[r+1]-v[q+1])/dy,v[q],v[q+1]));
 copy.translate(-(i+f)*dx,-(j+f)*dy);copy.drawImage(b.b,0,0,null);copy.dispose();
 }
 }
 }
}''')
stub('Runner','''import android.graphics.*;
public class Runner{
 public static void main(String[] args)throws Exception{
 assert AvatarMotion.classify(true,false,-1,0)==2;
 assert AvatarMotion.classify(false,false,-1,0)==1;
 assert AvatarMotion.classify(false,true,-1,300)==3;
 assert AvatarMotion.classify(false,true,99,10)==3;
 assert AvatarMotion.classify(false,true,100,10)==4;
 assert AvatarMotion.mouth(AvatarMotion.level(false,30000,200,20000))==0;
 assert AvatarMotion.mouth(AvatarMotion.level(true,1800,100,0))==1;
 assert AvatarMotion.mouth(AvatarMotion.level(true,1800,200,0))==2;
 System.out.println("PASS mic/mute, thresholds, event and gift classification");
 for(String file:args){
 AvatarRig r=AvatarRig.load(new FileInputStream(file));
 for(int n=1;n<=5;n++)assert r.choice(r.poses,AvatarMotion.pose(n))!=0;
 assert r.choice(r.faces,"笑顔")!=0;
 if(r.action.hands){
   System.out.println("New rig images="+r.images.size()+" poses="+r.poses.length+" expressions="+r.faces.length);
   assert r.images.size()==49 && r.poses.length==20 && r.faces.length==29;
 }else assert r.images.size()==26 && r.poses.length==14 && r.faces.length==5;
 Bitmap frame=new Bitmap(new BufferedImage(360,640,2));
 int[] previous=null;
 for(int i=0;i<7;i++){
 r.render(frame,i<3?0:i*1.1f,i<3?0:i==3?2:i==4?9:10,i<4?0:i==4?2:3,i%3,true,true,true,i==6);
 int[] pixels=frame.b.getRGB(0,0,360,640,null,0,360);
 int non=0,diff=0;
 for(int j=0;j<pixels.length;j++){if((pixels[j]>>>24)>32)non++;if(previous!=null && pixels[j]!=previous[j])diff++;}
 assert non>6000 && non<190000 && pixels[0]==0:non;
 if(i>0)assert diff>5:diff;
 previous=pixels;ImageIO.write(frame.b,"png",new File("rig-"+i+".png"));
 }
 System.out.println("PASS "+file+" transparency, all mouth states, motion, pose, expressions, flip");
 }
 try{AvatarRig.load(new ByteArrayInputStream("bad".getBytes()));throw new AssertionError();}catch(IOException expected){}
 }
}''','online.vtuder.vcapture')
jar=str(root/'build/android-json.jar')
subprocess.run(['java','-jar',str(root/'build/ecj.jar'),'-17','-warn:none','-proc:none','-cp',jar,'-d',str(out),*map(str,files)],check=True)
subprocess.run(['java','-ea','-Djava.awt.headless=true','-cp',str(out)+':'+jar,'online.vtuder.vcapture.Runner',*[str(Path(f).resolve()) for f in sys.argv[1:]],str(root/'app/src/main/assets/tiara-vtuber.zip')],cwd=out,check=True)
subprocess.run(['java','-jar',str(root/'build/ecj.jar'),'-17','-warn:none','-proc:none','-cp',str(out)+':'+jar,'-d',str(out),str(root/'tests/ActionTest.java'),str(root/'tests/LookTest.java')],check=True)
subprocess.run(['java','-ea','-Djava.awt.headless=true','-cp',str(out)+':'+jar,'online.vtuder.vcapture.ActionTest',str(root/'app/src/main/assets/tiara-vtuber.zip'),*(['frames'] if __import__('os').getenv('ACTION_FRAMES') else [])],cwd=out,check=True)
subprocess.run(['java','-ea','-Djava.awt.headless=true','-cp',str(out)+':'+jar,'online.vtuder.vcapture.LookTest',str(root/'app/src/main/assets/tiara-vtuber.zip')],cwd=out,check=True)
