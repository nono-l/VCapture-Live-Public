package online.vtuder.vcapture;
import android.graphics.*;
import android.text.*;

final class ScreenCard {
    static Bitmap make(int w,int h,String message){
        Bitmap b=Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888);
        Canvas c=new Canvas(b);
        Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);float u=Math.min(w,h);
        p.setShader(new LinearGradient(0,0,w,h,new int[]{0xff0e1c2e,0xff142b40,0xff332145},null,Shader.TileMode.CLAMP));
        c.drawRect(0,0,w,h,p);p.setShader(null);
        int width=(int)Math.min(w*.83f,1.39f*u);
        TextPaint ink=new TextPaint(Paint.ANTI_ALIAS_FLAG);ink.setColor(Color.WHITE);
        ink.setTypeface(Typeface.DEFAULT_BOLD);ink.setTextSize(u*.071f);
        StaticLayout text=StaticLayout.Builder.obtain(message,0,message.length(),ink,width)
            .setLineSpacing(.012f*u,1).setAlignment(Layout.Alignment.ALIGN_CENTER).setIncludePad(false).build();
        float top=(h-text.getHeight())*.5f+.054f*u;
        float x=w*.5f,y=top-u*.145f;
        p.setColor(0xff80f0d0);p.setStrokeWidth(.012f*u);p.setStrokeCap(Paint.Cap.ROUND);p.setStyle(Paint.Style.STROKE);
        c.drawRoundRect(x-.092f*u,y-.061f*u,x+.092f*u,y+.061f*u,.02f*u,.02f*u,p);
        c.drawLine(x-.085f*u,y-.05f*u,x,y+.012f*u,p);c.drawLine(x,y+.012f*u,x+.085f*u,y-.05f*u,p);
        p.setStyle(Paint.Style.FILL);p.setColor(0xffff886c);c.drawCircle(x+.09f*u,y-.061f*u,.022f*u,p);
        c.save();c.translate((w-width)/2f,top);text.draw(c);c.restore();
        p.setColor(0xff84e6d1);p.setTextAlign(Paint.Align.CENTER);p.setTextSize(u*.033f);
        c.drawText("V CAPTURE     /     ON AIR",x,top+text.getHeight()+.094f*u,p);
        return b;
    }
}
