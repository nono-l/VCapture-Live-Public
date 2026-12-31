package online.vtuder.vcapture;
import android.graphics.Bitmap;
import java.awt.image.BufferedImage;
import javax.imageio.ImageIO;
import java.io.*;
import java.util.Arrays;
public class ActionTest {
 public static void main(String[] args)throws Exception{
  AvatarRig r=AvatarRig.load(new FileInputStream(args[0]));
  assert r.action.supported;
  assert AvatarAction.automatic(2)==1 && AvatarAction.automatic(3)==2 && AvatarAction.automatic(4)==3;
  Bitmap target=new Bitmap(new BufferedImage(360,640,2));
  r.render(target,0,0,0,0,false,false,true,false);
  int[] initial=target.b.getRGB(0,0,360,640,null,0,360);
  int edge=0;
  int[] peak={0,680,690,705,520,930,590,1200,1200,1200};
  for(int k=1;k<=9;k++){
   long base=k*8000;
   assert r.action.start(k,base,true);
   assert !r.action.start(2,base+100,false);
   assert r.action.sample(base+peak[k]);
   r.render(target,0,0,0,0,false,false,true,false);
   ImageIO.write(target.b,"png",new File("act"+k+".png"));
   int[] selected=target.b.getRGB(0,0,360,640,null,0,360);
   int limbs=0,feet=0;
   for(int j=0;j<selected.length;j++)if(initial[j]!=selected[j]){
    if(j/360>390)feet++;
    if(j%360<120 || j%360>240)limbs++;
   }
   System.out.println(AvatarAction.LABEL[k]+" sides="+limbs+" legs="+feet);
   assert limbs>1000 && (k<3 || k>6 || feet>900);
   r.action.sample(base+AvatarAction.MS[k]);
   r.render(target,0,0,0,0,false,false,true,false);
   assert Arrays.equals(initial,target.b.getRGB(0,0,360,640,null,0,360));
  }
  assert r.action.start(1,90000,true);r.action.sample(90700);
  assert r.action.start(4,90700,true);r.action.sample(90800);
  assert r.action.start(0,90810,true);assert !r.action.sample(91080);
  assert r.action.start(2,91100,false);r.action.cancelAutomatic(91300);assert !r.action.sample(91600);
  System.out.println("PASS 9 gestures, return to base, interrupt, cancel, priority");
  assert r.action.hands;
  for(int i=1;i<=9;i++){
   long start=120000+i*5000;r.action.start(i,start,true);r.action.sample(start+peak[i]);
   r.render(target,0,0,0,0,false,false,true,false);
   for(AvatarRig.Part part:r.parts)if(i>=7 && part.id.equals("clip_part_hand_r"))
      assert part.current.equals(new String[]{"asset_hand_r_gu_palm","asset_hand_r_choki_palm","asset_hand_r_par_palm"}[i-7]);
  }
  r.action.sample(175000);
  r.render(target,6.8f,0,0,0,false,false,true,false);
  for(AvatarRig.Part part:r.parts){
    if(part.id.equals("clip_part_hand_r"))assert part.current.equals("asset_hand_r_choki_palm");
    if(part.id.equals("clip_part_head"))assert part.current.equals("asset_head_smile_open");
  }
  r.render(target,0,6,0,0,false,false,true,false);
  for(AvatarRig.Part part:r.parts)if(part.id.equals("clip_part_ear_l"))assert part.current.equals("asset_ear_l_up");
  ImageIO.write(target.b,"png",new File("alert.png"));
  if(args.length<2)return;
  int n=0;
  for(int k=1;k<=9;k++){
   int ms=AvatarAction.MS[k],base=100000+k*6000;
   r.action.start(k,base,true);
   for(int t=0;t<ms+180;t+=100){
    r.action.sample(base+t);
    r.render(target,(base+t)*.001f,0,0,0,true,true,true,false);
    BufferedImage frame=target.b;
    int ink=0;
    for(int i=0;i<640;i++)if((frame.getRGB(1,i)>>>24)>96 || (frame.getRGB(358,i)>>>24)>96)ink++;
    for(int i=0;i<360;i++)if((frame.getRGB(i,0)>>>24)>96 || (frame.getRGB(i,639)>>>24)>96)ink++;
    if(ink>1){edge++;System.out.println("edge "+k+" "+t+" "+ink);}
    ImageIO.write(frame,"png",new File(String.format("move-%04d.png",n++)));
   }
   System.out.println(k+" end="+n);
  }
  System.out.println("frames "+n+" edge cases "+edge);
  assert edge==0:edge;
 }
}
