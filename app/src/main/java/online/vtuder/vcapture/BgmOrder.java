package online.vtuder.vcapture;

import java.util.Random;

/** Each PCM block carries its place in the order, even when decoding is ahead of playback. */
final class BgmOrder {
    private final int[] order;
    private final int pos;
    private final boolean shuffled;
    final int index;
    private BgmOrder(int[] ids,int offset,boolean random){
        order=ids;pos=offset;shuffled=random;index=ids[offset];
    }
    static BgmOrder start(int size,int chosen,boolean shuffle,Random rng){
        int[] ids=new int[size];
        for(int i=0;i<size;i++)ids[i]=i;
        if(!shuffle)return new BgmOrder(ids,Math.max(0,chosen),false);
        for(int i=size-1;i>0;i--)swap(ids,i,rng.nextInt(i+1));
        if(chosen>=0)for(int i=0;i<size;i++)if(ids[i]==chosen){swap(ids,0,i);break;}
        return new BgmOrder(ids,0,true);
    }
    private static void swap(int[] a,int i,int j){int t=a[i];a[i]=a[j];a[j]=t;}
    BgmOrder next(boolean single,boolean loop,boolean shuffle,Random rng){
        if(single)return this;
        if(shuffled!=shuffle)return start(order.length,index,shuffle,rng).next(false,loop,shuffle,rng);
        if(pos+1<order.length)return new BgmOrder(order,pos+1,shuffle);
        if(!loop)return null;
        BgmOrder next=start(order.length,-1,shuffle,rng);
        if(!shuffle || order.length==1 || next.index!=index)return next;
        swap(next.order,0,1+rng.nextInt(order.length-1));
        return new BgmOrder(next.order,0,true);
    }
}
