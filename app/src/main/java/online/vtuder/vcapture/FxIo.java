package online.vtuder.vcapture;

/** AAudio streams, see rig/fx_io.c. One thread per handle. */
final class FxIo {
    static final boolean READY;
    static{boolean ok=false;try{System.loadLibrary("vcfx");ok=true;}catch(UnsatisfiedLinkError ignored){}READY=ok;}
    static native long open(int device,int channels,int rate,boolean clean);
    /** A second microphone, mono. False when the phone cannot use both at once. */
    static native boolean pair(long handle,int device,int rate);
    static native int readPair(long handle,float[] mono,int frames);
    static native boolean monitor(long handle,int device,int rate);
    static native int read(long handle,float[] interleaved,int frames);
    static native int write(long handle,float[] mono,int frames);
    static native int info(long handle,int what,int rate);
    static native void close(long handle);
}
