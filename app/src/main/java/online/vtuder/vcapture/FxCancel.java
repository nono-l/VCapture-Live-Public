package online.vtuder.vcapture;

/**
 * Removes a sound which always comes from the same place, such as a television, with a second microphone. The path
 * from the second microphone to the first is learned while nobody speaks, then stays fixed, so a voice from another
 * direction is not learned away.
 */
final class FxCancel {
    static final int TAPS=2048;
    private static final int LEAD=128,FAR=6000,RING=8192;
    private final float[] taps,main=new float[RING],side=new float[RING],ring=new float[2*TAPS];
    private int w,m;private final int wait;
    /** Added delay in samples. The first microphone waits when the sound reaches it before the second. */
    final int delay;
    /** How much quieter the learned sound became in a part which was not used for learning. */
    final float reduction;
    private FxCancel(float[] taps,int delay,int wait,float reduction){this.taps=taps;this.delay=delay;this.wait=wait;this.reduction=reduction;}
    void run(float[] x,float[] other,int n){
        for(int i=0;i<n;i++){
            main[m]=x[i];side[m]=other[i];
            w=w==0?TAPS-1:w-1;ring[w]=ring[w+TAPS]=side[(m-wait)&(RING-1)];
            float a=0,b=0,c=0,d=0;
            for(int k=0,j=w;k<TAPS;k+=4,j+=4){a+=taps[k]*ring[j];b+=taps[k+1]*ring[j+1];c+=taps[k+2]*ring[j+2];d+=taps[k+3]*ring[j+3];}
            x[i]=main[(m-delay)&(RING-1)]-(a+b+c+d);m=(m+1)&(RING-1);
        }
    }
    /** Five seconds of both microphones. */
    static final class Study {
        private final float[] x,y;private final int learn;private volatile int size;
        String problem;
        Study(int rate){x=new float[5*rate];y=new float[5*rate];learn=4*rate;}
        float progress(){return (float)size/x.length;}
        void add(float[] a,float[] b,int n){int at=size;n=Math.min(n,x.length-at);System.arraycopy(a,0,x,at,n);System.arraycopy(b,0,y,at,n);size=at+n;}
        /** Separate streams do not start together. Samples by which the first microphone hears the sound later. */
        private int apart(){
            int best=0;float top=0;
            for(int lag=-FAR;lag<=FAR;lag++){float s=0;for(int i=2*FAR;i<2*FAR+24000;i++)s+=x[i]*y[i-lag];if(Math.abs(s)>top){top=Math.abs(s);best=lag;}}
            return best;
        }
        /** Slow, not for the audio or screen thread. Null when it cannot help, see problem. */
        FxCancel solve(){
            double px=0,py=0,diff=0;for(int i=0;i<size;i++){px+=x[i]*x[i];py+=y[i]*y[i];diff+=(x[i]-y[i])*(double)(x[i]-y[i]);}
            if(size<x.length || px/size<1e-9 || py/size<1e-9){problem="2本のマイクの両方に音が届いていません。";return null;}
            if(diff<px*1e-4){problem="この端末は2本のマイクから同じ音しか受け取れないため、方向では引けません。";return null;}
            int apart=apart(),d=LEAD+Math.max(0,-apart),e=Math.max(0,apart-LEAD),first=TAPS+Math.max(d,e);
            double[] r=new double[TAPS],p=new double[TAPS];
            for(int k=0;k<TAPS;k++){
                double s=0,c=0;
                for(int from=first;from<learn;from+=4096){
                    float u=0,v=0;int to=Math.min(learn,from+4096);
                    for(int i=from;i<to;i++){u+=y[i-e]*y[i-e-k];v+=x[i-d]*y[i-e-k];}
                    s+=u;c+=v;
                }
                r[k]=s;p[k]=c;
            }
            r[0]*=1.0003;
            FxCancel out=new FxCancel(levinson(r,p),d,e,0);
            float[] a=x.clone();out.run(a,y,size);double before=0,after=0;
            for(int i=learn+first;i<size;i++){before+=x[i-d]*x[i-d];after+=a[i]*a[i];}
            float won=(float)(10*Math.log10(before/Math.max(1e-20,after)));
            if(!(won>=2)){problem="この置き方ではほとんど減りませんでした。2本目のマイクをテレビに近づけてください。";return null;}
            return new FxCancel(out.taps,d,e,won);
        }
    }
    /** Least squares for a symmetric Toeplitz system. */
    private static float[] levinson(double[] r,double[] p){
        int n=r.length;double[] a=new double[n],h=new double[n];a[0]=1;double error=r[0];h[0]=p[0]/error;
        for(int m=1;m<n;m++){
            double k=0;for(int i=0;i<m;i++)k+=a[i]*r[m-i];
            k=-k/error;
            for(int i=0,j=m;i<=j;i++,j--){double u=a[i],v=a[j];a[i]=u+k*v;if(i!=j)a[j]=v+k*u;}
            error*=1-k*k;if(!(error>r[0]*1e-9))break;
            double q=p[m];for(int i=0;i<m;i++)q-=h[i]*r[m-i];
            q/=error;for(int i=0;i<=m;i++)h[i]+=q*a[m-i];
        }
        float[] out=new float[n];for(int i=0;i<n;i++)out[i]=(float)h[i];return out;
    }
}
