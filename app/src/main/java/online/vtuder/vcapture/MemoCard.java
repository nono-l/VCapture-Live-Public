package online.vtuder.vcapture;

import android.graphics.*;
import android.text.*;

/** Keep at most two visible regions in memory even for a memo with hundreds of lines. */
final class MemoCard {
    final RoomInbox.Entry entry;
    final MemoScroll scroll;
    final Bitmap tile;
    final float[] uv=new float[16];
    private final StaticLayout layout;
    private final int pad;
    private final Canvas canvas;
    private final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
    MemoCard(RoomInbox.Entry row,int width,int height){
        entry=row;
        int size=Math.max(10,Math.round(Math.min(width,height)*.046f));
        pad=Math.max(3,size/2);
        TextPaint ink=new TextPaint(Paint.ANTI_ALIAS_FLAG);
        ink.setTextSize(size);ink.setColor(Color.WHITE);ink.setTypeface(Typeface.DEFAULT_BOLD);
        String text=row.text;
        layout=StaticLayout.Builder.obtain(text,0,text.length(),ink,width-6*pad)
            .setTextDirection(TextDirectionHeuristics.FIRSTSTRONG_LTR)
            .setBreakStrategy(Layout.BREAK_STRATEGY_SIMPLE).setIncludePad(true).build();
        scroll=new MemoScroll(layout.getHeight()+2*pad,Math.max(size+2*pad,Math.round(height*.36f)),
            layout.getLineCount(),text.codePointCount(0,text.length()));
        tile=Bitmap.createBitmap(width,scroll.tileHeight,Bitmap.Config.ARGB_8888);
        canvas=new Canvas(tile);uv[0]=uv[10]=uv[15]=1;
    }
    void paint(){
        int w=tile.getWidth(),y=-scroll.tileStart,bottom=y+scroll.travel+scroll.height;
        tile.eraseColor(Color.TRANSPARENT);
        paint.setColor(0xe40c1421);
        canvas.drawRoundRect(pad,y,w-pad,bottom,pad,pad,paint);
        paint.setColor(0xff88f5da);
        canvas.drawRoundRect(pad,y+pad,pad+Math.max(2,pad/2),bottom-pad,2,2,paint);
        canvas.save();
        canvas.translate(3*pad,y+pad);
        layout.draw(canvas);
        canvas.restore();
    }
    void close(){tile.recycle();}
}
