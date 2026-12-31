package online.vtuder.vcapture;
import android.graphics.*;
import java.awt.image.BufferedImage;
import java.awt.Graphics2D;
import java.awt.Color;
import java.io.*;
import javax.imageio.ImageIO;
import org.json.*;
public class LookTest {
    static Bitmap render(AvatarRig rig,AvatarLook style){
        Bitmap b=Bitmap.createBitmap(360,640,Bitmap.Config.ARGB_8888);
        rig.render(b,0f,0,0,0,false,false,false,false,style);return b;
    }
    public static void main(String[] args)throws Exception {
        JSONObject rule=new JSONObject().put("from","#a02f32").put("to","#3162D2");
        JSONObject obj=new JSONObject().put("colors",new JSONArray().put(rule));
        AvatarDye dye=AvatarDye.read(obj);
        int color=dye.map(0x81a02f32);
        assert (color>>>24)==129 && (color&255)>160 && (color>>16&255)<100:Integer.toHexString(color);
        assert dye.map(0x00a02f32)==0x00a02f32;
        assert dye.map(0xff00ff00)==0xff00ff00;
        assert AvatarDye.read(obj.put("enabled",false))==null;
        obj.put("enabled",true);rule.put("strength",0);assert AvatarDye.read(obj)==null;
        rule.put("strength",100);
        obj.getJSONArray("colors").put(new JSONObject().put("from","#44bb44").put("to","keep"));
        assert AvatarDye.read(obj).map(0xff44bb44)==0xff44bb44;
        assert OverlayLabel.clean("  あ\nい  ",10).equals("あ い");
        for(int at=0;at<=4;at++){
            Bitmap b=Bitmap.createBitmap(640,360,Bitmap.Config.ARGB_8888);Canvas c=new Canvas(b);
            new OverlayLabel("ゲーム",at).draw(c,640,360);c.setBitmap(null);
            int count=0;
            for(int y=0;y<360;y++)for(int x=0;x<640;x++)if(b.b.getRGB(x,y)!=0){
                count++;assert (at<=2)==(y<180) && (at%2==1)==(x<320);
            }
            assert at==0?count==0:count>50;
        }
        AvatarRig rig=AvatarRig.load(new FileInputStream(args[0]));
        Bitmap base=render(rig,rig.look);
        BufferedImage sheet=new BufferedImage(1080,640,1);
        Graphics2D g=sheet.createGraphics();
        g.setPaint(new java.awt.GradientPaint(0,0,new Color(0x374763),0,640,new Color(0x142135)));
        g.fillRect(0,0,1080,640);
        for(int i=0;i<3;i++){
            AvatarLook.Style style=new AvatarLook.Style();
            style.alias=new String[]{"てぃあら","てぃあら・青","てぃあら・桜"}[i];style.badge=true;
            if(i==1){style.to[0]=0x3162d2;style.to[2]=0x9c61ce;}
            if(i==2){style.to[0]=0x9c61ce;style.to[1]=0xebc458;style.to[2]=0xf16f9b;style.to[3]=style.to[4]=0xf5badc;}
            AvatarLook skin=new AvatarLook(rig,new AvatarLook.Style(style.encode()));
            assert skin.style.badge && skin.style.display(rig).equals(style.alias) && skin.style.to[0]==style.to[0];
            Bitmap image=render(rig,skin);
            int diff=0;
            for(int y=0;y<560;y++)for(int x=0;x<360;x++){
                int before=base.b.getRGB(x,y),after=image.b.getRGB(x,y);assert before>>>24==after>>>24;if(before!=after)diff++;
            }
            assert i==0?diff==0:diff>1500:diff;
            System.out.println("variant "+i+" changed pixels "+diff);
            g.drawImage(image.b,360*i,0,null);
        }
        Bitmap after=render(rig,rig.look);
        for(int y=0;y<640;y++)for(int x=0;x<360;x++)assert base.b.getRGB(x,y)==after.b.getRGB(x,y);
        g.dispose();ImageIO.write(sheet,"png",new File("colors.png"));
        System.out.println("PASS color, keep, alpha, name persistence, cancel, game label off and four corners");
    }
}
