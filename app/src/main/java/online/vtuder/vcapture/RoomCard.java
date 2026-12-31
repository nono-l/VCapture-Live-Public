package online.vtuder.vcapture;

import android.graphics.*;
import android.text.*;
import online.vtuder.vcapture.RoomInbox.Entry;

/** Draw only changed rows, with separate colors for a comment and a gift. */
final class RoomCard {
    static Bitmap paint(RoomInbox.Display model,int w,int h,Bitmap art){
        Entry comment=model.comment!=null && model.comment.memo?null:model.comment;
        if(w<96 || h<96 || (model.gift==null && comment==null))return null;
        int size=Math.max(10,Math.round(Math.min(w,h)*.046f));
        int pad=Math.max(3,size/2),span=w-6*pad;
        int side=art==null?0:Math.min(size*2,span/4);
        int inset=side==0?0:side+pad;
        Paint pen=new Paint(Paint.ANTI_ALIAS_FLAG);
        TextPaint ink=new TextPaint(Paint.ANTI_ALIAS_FLAG);
        ink.setTextSize(size);ink.setColor(Color.WHITE);ink.setTypeface(Typeface.DEFAULT_BOLD);
        Entry[] elements={model.gift,comment};
        StaticLayout[] lines=new StaticLayout[2];int height=0;
        for(int i=0;i<2;i++){
            Entry e=elements[i];if(e==null)continue;
            String message=e.gift?e.amount():ListenerNames.publicText(e);
            lines[i]=StaticLayout.Builder.obtain(message,0,message.length(),ink,span-(e.gift?inset:0))
                .setTextDirection(TextDirectionHeuristics.FIRSTSTRONG_LTR)
                .setMaxLines(e.event?3:2).setEllipsize(TextUtils.TruncateAt.END).setIncludePad(false).build();
            height+=lines[i].getHeight()+(e.event?0:size)+3*pad;
        }
        Bitmap card=Bitmap.createBitmap(w,height,Bitmap.Config.ARGB_8888);
        Canvas c=new Canvas(card);int y=0;
        for(int i=0;i<2;i++){
            Entry e=elements[i];if(e==null)continue;
            int heading=e.event?0:size;
            int bottom=y+heading+lines[i].getHeight()+2*pad;
            int color=e.gift?0xffffd17e:0xff88f5da;
            pen.setColor(0xe20c1421);c.drawRoundRect(pad,y,w-pad,bottom,pad,pad,pen);
            pen.setColor(color);c.drawRoundRect(pad,y+pad,pad+Math.max(2,pad/2),bottom-pad,2,2,pen);
            TextPaint label=new TextPaint(ink);label.setTextSize(size*.86f);label.setColor(color);
            int left=3*pad,available=span;
            if(e.gift && side>0){
                float scale=(float)side/Math.max(art.getWidth(),art.getHeight());
                float dx=art.getWidth()*scale/2,dy=art.getHeight()*scale/2;
                float cx=left+side/2f,cy=(y+bottom)/2f;
                pen.setFilterBitmap(true);pen.setColor(Color.WHITE);
                c.drawBitmap(art,null,new RectF(cx-dx,cy-dy,cx+dx,cy+dy),pen);
                left+=inset;available-=inset;
            }
            if(!e.event){
                String name=TextUtils.ellipsize(ListenerNames.publicName(e.uid,e.name),label,e.gift?available*.40f:available,TextUtils.TruncateAt.END).toString();
                if(e.gift)name+="　"+e.text;
                name=TextUtils.ellipsize(name,label,available,TextUtils.TruncateAt.END).toString();
                c.drawText(name,left,y+pad+size*.76f,label);
            }
            c.save();c.translate(left,y+pad+heading);lines[i].draw(c);c.restore();
            y=bottom+pad;
        }
        return card;
    }
}
