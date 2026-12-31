package online.vtuder.vcapture;

/** Pixel offsets for a short moving window into a laid-out memo. No per-frame allocation. */
final class MemoScroll {
    final int height,tileHeight,travel;
    final long leadMs,moveMs,durationMs;
    private long elapsed,last;
    private boolean ticking;
    int offset,tileStart;
    MemoScroll(int contentHeight,int maxHeight,int lines,int chars){
        height=Math.min(contentHeight,maxHeight);
        travel=contentHeight-height;
        tileHeight=height+Math.min(height,travel);
        // Give dense wrapped lines more time than short, manually separated ones.
        long read=Math.max(1100L*lines,115L*chars);
        long window=read*height/contentHeight;
        leadMs=Math.max(2000,window/2);
        moveMs=travel==0?0:Math.max(2500,read-window);
        durationMs=Math.max(10000,leadMs+moveMs+Math.max(3000,window/2));
    }
    boolean advance(long now,boolean covered){
        if(ticking && !covered)elapsed+=Math.max(0,Math.min(1000,now-last));
        last=now;ticking=!covered;
        if(elapsed>=durationMs)return false;
        if(travel>0 && elapsed>leadMs){
            offset=(int)Math.round(travel*Math.min(1d,(double)(elapsed-leadMs)/moveMs));
        }
        return true;
    }
    boolean newTile(){
        if(offset+height<=tileStart+tileHeight)return false;
        tileStart=Math.min(offset,travel+height-tileHeight);
        return true;
    }
    void texture(float[] uv){
        // Android bitmap rows run in the opposite direction to GL's y axis.
        uv[5]=-(float)height/tileHeight;
        uv[13]=(float)(offset-tileStart+height)/tileHeight;
    }
}
