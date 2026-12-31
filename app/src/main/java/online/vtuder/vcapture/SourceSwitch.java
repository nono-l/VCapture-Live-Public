package online.vtuder.vcapture;

/** Only the latest selection can take the program output or report a failure. */
final class SourceSwitch<T> {
    static final int HOLD=0,VIDEO=1,SCREEN=2,STUDIO=3,IPHONE=4,USB=5,ANDROID=6,GAME=7;
    static final class Pick<T> {
        final int kind;final T input;
        Pick(int k,T item){kind=k;input=item;}
    }
    private volatile Pick<T> selected=new Pick<>(HOLD,null);
    private volatile Pick<T> ready;
    synchronized Pick<T> select(int kind,T input){
        if(kind<HOLD || kind>GAME)throw new IllegalArgumentException();
        ready=null;
        return selected=new Pick<>(kind,input);
    }
    Pick<T> current(){return selected;}
    synchronized boolean take(Pick<T> pick){
        if(pick!=selected)return false;
        ready=pick;return true;
    }
    synchronized boolean drop(Pick<T> pick){
        if(pick!=selected)return false;
        select(HOLD,null);return true;
    }
    boolean active(Pick<T> pick){return pick!=null && selected==pick && ready==pick;}
    int live(){Pick<T> now=selected;return active(now)?now.kind:HOLD;}
}
