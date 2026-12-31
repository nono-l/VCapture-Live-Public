package online.vtuder.vcapture;

import android.graphics.*;
import android.text.*;

/** A one-line, bounded label in output coordinates, independent of mirroring. */
final class OverlayLabel {
    static final String[] CORNERS={"非表示","左上","右上","左下","右下"};
    static String clean(String raw,int limit){
        String s=raw==null?"":raw.replaceAll("[\\p{Cc}\\u202a-\\u202e\\u2066-\\u2069]"," ").trim();
        return s.codePointCount(0,s.length())<=limit?s:s.substring(0,s.offsetByCodePoints(0,limit));
    }
    final String text;
    final int where;
    private final TextPaint type=new TextPaint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fill=new Paint(Paint.ANTI_ALIAS_FLAG);
    private int width,height;
    private float x,y,bw,bh,px,baseline;
    private String visible="";
    OverlayLabel(String name,int position){
        text=clean(name,80);where=position;
        type.setColor(0xffffffff);type.setFakeBoldText(true);
    }
    void draw(Canvas c,int w,int h){
        if(where==0 || text.isEmpty() || w<32 || h<32)return;
        if(w!=width || h!=height){
            width=w;height=h;
            boolean center=where==5;
            float size=center?Math.min(w*.089f,h*.055f):Math.min(w*.049f,h*.058f);
            type.setTextSize(size);
            px=size*.60f;
            visible=TextUtils.ellipsize(text,type,w*(center?.96f:.86f)-2*px,TextUtils.TruncateAt.END).toString();
            bw=type.measureText(visible)+2*px;bh=type.descent()-type.ascent()+size*.45f;
            float gap=.45f*size;
            x=center?(w-bw)/2:(where==1 || where==3)?gap:w-bw-gap;
            y=where<=2?gap:h-bh-gap;
            baseline=y+.225f*size-type.ascent();
        }
        fill.setColor(0xdb0c1728);
        c.drawRoundRect(x,y,x+bw,y+bh,px*.67f,px*.67f,fill);
        fill.setColor(where==5?0xff94efd3:0xffffad68);
        c.drawRoundRect(x+px*.3f,y+bh*.23f,x+px*.50f,y+bh*.77f,px*.09f,px*.09f,fill);
        c.drawText(visible,x+px,baseline,type);
    }
}
