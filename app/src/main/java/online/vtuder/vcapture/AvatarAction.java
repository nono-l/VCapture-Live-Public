package online.vtuder.vcapture;

import android.graphics.*;
import java.util.*;

/** Short motion clips for the Tiara skeleton. Offsets are sampled by time,
 * independent of the encoder clock and layered over the current STUDIO pose. */
final class AvatarAction {
    static final int WAVE=1,BOTH=2,JUMP=3,MARCH=4,KICK=5,DANCE=6,FIST=7,PEACE=8,PALM=9;
    static final String[] LABEL={"動きを止める","手を振る","両手振り","ジャンプ","足踏み","キック","ダンス","グー","チョキ","パー"};
    static final int[] MS={240,2650,2700,1650,3100,2050,3900,2400,2400,2400};
    private static final int R=0,RA=2,LA=3,RE=4,LE=5,RW=6,
        RH=8,LH=9,RK=10,LK=11,RF=12,LF=13,DX=14,DY=15,LEAN=16,NOD=17,SWING=18,ARM=19,LEG=20,BOUNCE=21;
    private final float[] v=new float[22],from=v.clone();
    private int kind=-1;
    private long began;
    private boolean manual;
    final boolean supported;
    boolean hands;
    private int sampled=-1;
    float wrist(AvatarRig.Part p){return p==null?0:p.parent==joints[0]?output[RW]:-output[RW+1];}
    String hand(AvatarRig.Part p,String id){
        if(!hands || output[ARM]<.2f || sampled<0)return id;
        boolean right=p.id.equals("clip_part_hand_r");
        if(!right && !p.id.equals("clip_part_hand_l"))return id;
        if(right && sampled>=FIST){
            p.sx=p.sy;
            return sampled==FIST?"asset_hand_r_gu_palm":sampled==PEACE?"asset_hand_r_choki_palm":"asset_hand_r_par_palm";
        }
        if(sampled==BOTH || right && sampled==WAVE){
            p.sx=p.sy;
            return right?"asset_hand_r_par_palm":"asset_hand_l_par_palm";
        }
        return id;
    }
    private final float[] grid=new float[(COLS+1)*(ROWS+1)*2];
    private static final int COLS=10,ROWS=24;
    private static final String[] IDS={"arm_r","arm_l","leg_r","leg_l","drape_r","drape_l","torso","head","skirt","tail"};
    private final AvatarRig.Part[] joints=new AvatarRig.Part[IDS.length];
    AvatarAction(List<AvatarRig.Part> all,int w,int h){
        for(AvatarRig.Part p:all)for(int i=0;i<IDS.length;i++)
            if(p.id.equals("clip_part_"+IDS[i]))joints[i]=p;
        boolean ok=w==720 && h==1280;
        for(AvatarRig.Part p:joints)if(p==null)ok=false;
        supported=ok && joints[0].parent==joints[6] && joints[1].parent==joints[6] &&
            joints[4].parent==joints[0] && joints[5].parent==joints[1];
    }
    static int automatic(int cue){return cue==2?WAVE:cue==3?BOTH:cue==4?JUMP:0;}
    synchronized boolean start(int next,long ms,boolean user){
        if(!supported || next<0 || next>=LABEL.length || next>=FIST && !hands)return false;
        if(!user && kind>=0 && ms-began<MS[kind])return false;
        evaluate(ms);System.arraycopy(v,0,from,0,v.length);
        kind=next;began=ms;manual=user;
        return true;
    }
    synchronized void cancelAutomatic(long now){
        if(!manual && kind>0)start(0,now,true);
    }
    synchronized String label(long now){return kind>0 && now-began<MS[kind]?LABEL[kind]:"";}
    private static float clamp(float a){return Math.min(1,Math.max(a,0));}
    private static float smooth(float a){a=clamp(a);return a*a*(3-2*a);}
    private static float gate(float t,float a,float b,float c,float d){
        return smooth((t-a)/(b-a))*smooth((d-t)/(d-c));
    }
    private static float sin(float phase){return (float)Math.sin(phase*Math.PI*2);}
    private static float positive(float a){return Math.max(0,a);}
    private void evaluate(long ms){
        Arrays.fill(v,0);
        if(kind<0)return;
        int age=(int)Math.min(MS[kind],Math.max(0,ms-began));
        if(age>=MS[kind]){kind=-1;return;}
        float t=age*.001f,end=MS[kind]*.001f;
        if(kind>=FIST){
            float g=gate(t,0,.47f,end-.43f,end);
            v[ARM]=g;v[RA]=g*44;v[RE]=g*89;v[RW]=g*16;v[LA]=g*6;
            v[NOD]=-6*g;v[LEAN]=3*g;
        }else if(kind==WAVE || kind==BOTH){
            float g=gate(t,0,.5f,end-.48f,end),up=gate(t,.06f,.48f,end-.47f,end-.05f);
            float wave=(t-.53f)*1.7f;
            float sway=sin(wave*.5f);
            v[ARM]=g;v[LEAN]=g*(kind==WAVE?4+2*sway:4*sway);
            v[NOD]=g*(-6-3*sin(wave*.5f-.12f));
            v[SWING]=g*4*sin(wave*.5f-.2f);
            for(int side=0;side<2;side++){
                boolean active=side==0 || kind==BOTH;
                float q=wave+(side==0?0:.18f);
                v[RA+side]=active?g*(45+4*sin(q-.18f)):g*17;
                v[RE+side]=active?up*(74+17*sin(q)):0;
                v[RW+side]=active?up*(18+20*sin(q-.13f)):0;
            }
        }else if(kind==JUMP){
            // Compress, push off, ballistic flight and a softer landing.
            float down=gate(t,0,.22f,.24f,.41f)+.70f*gate(t,1.00f,1.18f,1.2f,1.6f);
            float a=clamp((t-.41f)/.59f),air=4*a*(1-a);
            float up=gate(t,.18f,.65f,.91f,1.53f);
            v[ARM]=gate(t,0,.2f,1.27f,1.65f);
            v[LEG]=gate(t,0,.18f,1.37f,1.65f);
            v[DY]=down*28-air*113;v[BOUNCE]=down;
            v[RA]=v[LA]=87*up+6*down;v[RE]=v[LE]=17*up;
            v[RH]=v[LH]=23*air+9*down;v[RK]=v[LK]=-24*air-14*down;
            v[RF]=v[LF]=12*air;v[NOD]=6*down-6*air;v[SWING]=6*sin(t)*air;
        }else if(kind==MARCH || kind==DANCE){
            boolean dance=kind==DANCE;
            float g=gate(t,0,.34f,end-.4f,end);
            float q=(t-.3f)*(dance?.94f:1.14f),beat=sin(q);
            v[ARM]=v[LEG]=g;
            v[DX]=g*beat*(dance?32:15);v[DY]=-g*Math.abs(beat)*(dance?18:11);
            v[LEAN]=g*beat*(dance?7:4);v[NOD]=-g*7*sin(q-.10f);
            v[SWING]=g*(dance?10:5)*sin(q-.18f);
            for(int side=0;side<2;side++){
                float u=side==0?beat:-beat,lift=positive(u),other=positive(-u);
                v[RA+side]=g*(dance?8+74*other:12+17*other);
                v[RE+side]=g*(dance?16+22*other:4+19*other);
                v[RW+side]=g*12*sin(q-.2f);
                v[RH+side]=g*lift*(dance?36:29);
                v[RK+side]=-g*lift*(dance?44:54);
                v[RF+side]=g*lift*18;
                v[R+side]=g*lift*(dance?15:26);
            }
        }else if(kind==KICK){
            float g=gate(t,0,.45f,1.44f,2.04f);
            float bend=gate(t,.18f,.51f,.57f,.85f)+.68f*gate(t,1.12f,1.37f,1.42f,1.83f);
            float kick=gate(t,.52f,.87f,1.07f,1.46f);
            v[ARM]=v[LEG]=g;
            v[DX]=g*26;v[LEAN]=g*7;v[NOD]=-7*g;
            v[RH]=g*13+bend*21+kick*35;v[RK]=-bend*56+kick*4;v[RF]=bend*20-kick*16;
            v[R]=bend*26;v[RA]=22*g;v[LA]=24*g+7*kick;
            v[LE]=7*g;v[SWING]=g*5;
        }
        // Blend from the last sampled gesture even if interrupted halfway.
        float remain=1-smooth(t/.24f);
        if(remain>0)for(int i=0;i<v.length;i++)v[i]+=remain*from[i];
    }
    private final float[] output=v.clone();
    // Copy once per rendered frame. UI changes do not modify a frame in progress.
    synchronized boolean sample(long ms){
        if(kind<0){Arrays.fill(output,0);return false;}
        evaluate(ms);sampled=kind;System.arraycopy(v,0,output,0,v.length);
        return kind>=0;
    }
    void apply(){
        float[] a=output;
        if(!supported || a[ARM]==0 && a[LEG]==0 && a[DY]==0)return;
        AvatarRig.Part body=joints[6],head=joints[7],skirt=joints[8],tail=joints[9];
        body.x+=a[DX];body.y+=a[DY];body.angle+=a[LEAN];
        skirt.x+=a[DX];skirt.y+=a[DY];skirt.angle+=a[SWING];
        tail.x+=a[DX];tail.y+=a[DY];tail.angle+=a[SWING];
        head.angle+=a[NOD];
        for(int s=0;s<2;s++){
            int sign=s==0?1:-1;
            AvatarRig.Part arm=joints[s],leg=joints[s+2],sleeve=joints[s+4];
            arm.angle=arm.angle*(1-a[ARM])+sign*a[RA+s];
            // Foreshorten an outstretched arm as it reaches the side of the canvas.
            double angleArm=Math.toRadians(arm.angle+body.angle);
            double fore=angleArm+Math.toRadians(sign*a[RE+s]);
            double hand=fore+Math.toRadians(sign*a[RW+s]);
            float reach=(float)(Math.sin(angleArm+sign*.29)*207+Math.sin(fore+sign*.43)*246+Math.sin(hand+sign*.57)*143);
            float shoulder=body.x+body.sx*(float)(arm.x*Math.cos(Math.toRadians(body.angle))-arm.y*Math.sin(Math.toRadians(body.angle)));
            float ratio=(338+sign*shoulder)/Math.max(1,sign*reach*arm.sy*body.sy);
            float shorten=1-a[ARM]*(1-Math.min(1,ratio));
            arm.sx*=shorten;arm.sy*=shorten;
            // Keep the long hanging sleeve attached while the hand turns upward.
            float raised=smooth((a[RA+s]+a[RE+s]-24)/66);
            sleeve.angle=sleeve.angle*(1-raised)-raised*arm.angle*.91f;
            if(hands && arm.bone!=null){
                arm.drive=a[ARM];arm.elbow=sign*a[RE+s];
                // The detached hanging panel is pinned after elbow deformation.
            }else {sleeve.x-=sign*raised*56;sleeve.y-=raised*91;}
            // Leg sprites are anchored at the shoe. Move their pivot to the hip
            // for a lifted leg, and keep the other foot planted as weight shifts.
            float lift=clamp((a[RH+s]+a[R+s])/14);
            float angle=sign*a[RH+s]+(1-lift)*a[DX]*.155f;
            float drop=Math.max(0,-a[DY]),squash=a[BOUNCE]*.07f;
            float len=leg.sy*693;
            double radians=Math.toRadians(angle);
            leg.x+=lift*(a[DX]-(float)Math.sin(radians)*len);
            leg.y+=lift*(a[DY]-a[R+s]+((float)Math.cos(radians)-1)*len);
            leg.sy*=1-squash-lift*a[R+s]/360+(1-lift)*drop/360;
            leg.angle=leg.angle*(1-a[LEG])+angle;
        }
    }
    /** Two soft joints per limb. Rotate the distal points around the wrist/ankle
     * first, then bend that whole section at the elbow/knee. */
    boolean draw(AvatarRig.Part p,Canvas canvas,Bitmap bmp,Paint paint){
        if(!supported)return false;
        boolean arm=p==joints[0] || p==joints[1];
        if(arm && hands && p.bone!=null)return false;
        if(!arm && p!=joints[2] && p!=joints[3])return false;
        int side=p==joints[0] || p==joints[2]?0:1;
        int sign=side==0?1:-1;
        float bend=sign*output[(arm?RE:RK)+side],tip=sign*output[(arm?RW:RF)+side];
        if(Math.abs(bend)+Math.abs(tip)<.05f)return false;
        float w=bmp.getWidth(),h=bmp.getHeight();
        float ex=w*(arm?(side==0?.59f:.43f):(side==0?.57f:.43f)),ey=h*(arm?.343f:.375f);
        float wx=w*(arm?(side==0?.30f:.706f):(side==0?.644f:.37f)),wy=h*(arm?.656f:.81f);
        int n=0;
        for(int i=0;i<=ROWS;i++){
            float y=h*i/ROWS;
            double u=Math.toRadians(bend*smooth((y-ey)/(h*.27f)+.5f));
            double r=Math.toRadians(tip*smooth((y-wy)/(h*.13f)+.5f));
            float cu=(float)Math.cos(u),su=(float)Math.sin(u),cr=(float)Math.cos(r),sr=(float)Math.sin(r);
            for(int j=0;j<=COLS;j++){
                float x=w*j/COLS;
                float a=wx+(x-wx)*cr-(y-wy)*sr-ex,b=wy+(x-wx)*sr+(y-wy)*cr-ey;
                grid[n++]=ex+a*cu-b*su;grid[n++]=ey+a*su+b*cu;
            }
        }
        canvas.drawBitmapMesh(bmp,COLS,ROWS,grid,0,null,0,paint);
        return true;
    }
}
