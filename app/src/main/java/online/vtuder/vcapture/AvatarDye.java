package online.vtuder.vcapture;

import android.graphics.Bitmap;
import java.util.*;
import org.json.*;

/** CPU point transform for VERMILION STUDIO clip.dye (partDye.js).
 * The mobile renderer skips the editor's spatial edge refinement. */
final class AvatarDye {
    static final double[] LINEAR=new double[256];
    static {
        for(int i=0;i<256;i++){
            double c=i/255.;
            LINEAR[i]=c<=.04045?c/12.92:Math.pow((c+.055)/1.055,2.4);
        }
    }
    static double clamp(double v){return Math.min(1,Math.max(0,v));}
    static double smooth(double a,double b,double t){double u=clamp((t-a)/(b-a));return u*u*(3-2*u);}
    static double sq(double x){return x*x;}
    static double cube(double x){return x*x*x;}
    static double srgb(double f){f=clamp(f);return 255*(f<=.0031308?12.92*f:1.055*Math.pow(f,1/2.4)-.055);}
    static void lab(int color,double[] out){
        double r=LINEAR[(color>>16)&255],g=LINEAR[(color>>8)&255],b=LINEAR[color&255];
        double l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b);
        double m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b);
        double s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
        out[0]=.2104542553*l+.793617785*m-.0040720468*s;
        out[1]=1.9779984951*l-2.428592205*m+.4505937099*s;
        out[2]=.0259040371*l+.7827717662*m-.808675766*s;
    }
    static boolean rgb(double y,double a,double b,double[] out){
        double l=cube(y+.3963377774*a+.2158037573*b);
        double m=cube(y-.1055613458*a-.0638541728*b);
        double s=cube(y-.0894841775*a-1.291485548*b);
        out[0]=4.0767416621*l-3.3077115913*m+.2309699292*s;
        out[1]=-1.2684380046*l+2.6097574011*m-.3413193965*s;
        out[2]=-.0041960863*l-.7034186147*m+1.707614701*s;
        for(double c:out)if(c<-.0005 || c>1.0005)return false;
        return true;
    }
    static int parse(String v){return v!=null && v.matches("#[a-fA-F0-9]{6}")?Integer.parseInt(v.substring(1),16):-1;}
    static final class Rule {
        final int to;
        final double light,u,v,chroma,mix,angle,tol,pale,strength;
        double base,target,a,b,up,gamma,dist,rank;
        Rule(int from,int dest,int range,int amount){
            to=dest;strength=clamp(amount*.01);
            double[] c=new double[3];lab(from,c);
            light=base=c[0];u=c[1]/(light+.08);v=c[2]/(light+.08);
            chroma=Math.sqrt(u*u+v*v);mix=smooth(.045,.11,chroma);
            double r=clamp(range*.01);
            angle=r>=.995 && to>=0?0:Math.toRadians(12+76*r);
            tol=.008+.06*r;pale=.3*(1-r);
            if(to>=0){
                lab(to,c);target=c[0]<.22?.17+.05/.22*c[0]:c[0];a=c[1];b=c[2];
            }
        }
        void setup(double ref){
            base=ref;double d=target-base;
            gamma=d<0?1+.5*clamp(-d/.7):1-.4*clamp(d/.6);
            up=Math.min(1.25,(1-target)/Math.max(.02,1-base));
        }
        void score(double l,double x,double y){
            dist=0;
            if(angle!=0){
                if(mix>0){
                    double dot=x*u+y*v,theta=Math.atan2(Math.abs(x*v-y*u),dot)/angle;
                    double wash=Math.max(0,(pale+.3-dot/(chroma*chroma))/.3);
                    dist=mix*Math.sqrt(theta*theta+wash*wash);
                }
                if(mix<1)dist+=(1-mix)*Math.sqrt(sq(x-u)+sq(y-v)+sq((l-light)*(l>light?.09:.012)))/tol;
            }
            rank=dist<1?sq(x-u)+sq(y-v)+sq((l-light)*.12):1000+dist;
        }
        void color(double l,double[] out){
            double x=l/Math.max(.0001,base);
            double t=l>=base?target+(l-base)*up:target*Math.pow(x,gamma);
            if(l<base && t>l)t=l+(t-l)*smooth(.3,.85,x);
            double f=t<=target?t/target:Math.max(0,(1-t)/Math.max(.02,1-target));
            t=clamp(t);
            if(!rgb(t,a*f,b*f,out)){
                double lo=0,hi=f;
                for(int i=0;i<7;i++){
                    double mid=(lo+hi)/2;
                    if(rgb(t,a*mid,b*mid,out))lo=mid;else hi=mid;
                }
                rgb(t,a*lo,b*lo,out);
            }
        }
    }
    final Rule[] rules;
    final double[] tmp=new double[3];
    AvatarDye(Rule... items){
        rules=items;
        for(Rule r:rules)for(Rule first:rules)if(first.to==r.to){r.setup(first.light);break;}
    }
    static AvatarDye read(JSONObject obj){
        if(obj==null || !obj.optBoolean("enabled",true))return null;
        JSONArray colors=obj.optJSONArray("colors");
        if(colors==null)return null;
        ArrayList<Rule> list=new ArrayList<>();boolean effective=false;
        for(int i=0;i<colors.length() && list.size()<6;i++){
            JSONObject o=colors.optJSONObject(i);if(o==null)continue;
            int from=parse(o.optString("from")),to=parse(o.optString("to"));
            if(from<0 || to<0 && !"keep".equals(o.optString("to")))continue;
            Rule r=new Rule(from,to,o.optInt("range",50),o.optInt("strength",100));
            list.add(r);effective|=to>=0 && r.strength>0;
        }
        return effective?new AvatarDye(list.toArray(new Rule[0])):null;
    }
    int map(int color){
        if(color>>>24==0)return color;
        lab(color,tmp);
        double l=tmp[0],u=tmp[1]/(l+.08),v=tmp[2]/(l+.08);
        Rule best=null,next=null;
        for(Rule rule:rules){
            rule.score(l,u,v);
            if(best==null || rule.rank<best.rank){next=best;best=rule;}
            else if(next==null || rule.rank<next.rank)next=rule;
        }
        if(best==null || best.dist>=1)return color;
        double share=1;
        if(next!=null && next.dist<1){
            double p=Math.sqrt(next.rank),q=Math.sqrt(best.rank);
            if(p+q>.000001)share=.5+.5*smooth(0,.3,(p-q)/(p+q));
        }
        int r=(color>>16)&255,g=(color>>8)&255,b=color&255;
        double m=0,wt=0,red=0,green=0,blue=0;
        for(int i=0;i<2;i++){
            Rule a=i==0?best:next;double part=i==0?share:1-share;
            if(a==null || part<=0 || a.to<0)continue;
            double d=a.dist;
            for(Rule mate:rules)if(mate.to==a.to)d=Math.min(d,mate.dist);
            m+=(1-smooth(.5,1,d))*part;wt+=part;
            a.color(l,tmp);red+=(srgb(tmp[0])-r)*part*a.strength;
            green+=(srgb(tmp[1])-g)*part*a.strength;blue+=(srgb(tmp[2])-b)*part*a.strength;
        }
        if(wt<=0 || m==0)return color;
        return (color&0xff000000)|(blend(r,red/wt,m)<<16)|(blend(g,green/wt,m)<<8)|blend(b,blue/wt,m);
    }
    static int blend(int c,double delta,double k){return (int)Math.round(c+k*(Math.round(c+delta)-c));}
    Bitmap apply(Bitmap original){
        int w=original.getWidth(),h=original.getHeight();
        int[] row=new int[32*w],keys=new int[32768],values=new int[32768];
        Arrays.fill(keys,-1);
        Bitmap output=Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888);
        for(int y=0;y<h;y+=32){
            int n=Math.min(32,h-y);
            original.getPixels(row,0,w,0,y,w,n);
            for(int i=0;i<n*w;i++){
                int pix=row[i];if((pix>>>24)==0)continue;
                int rgb=pix&0xffffff,slot=rgb*0x9e3779b1>>>17;
                if(keys[slot]!=rgb){keys[slot]=rgb;values[slot]=map(rgb|0xff000000)&0xffffff;}
                row[i]=(pix&0xff000000)|values[slot];
            }
            output.setPixels(row,0,w,0,y,w,n);
        }
        return output;
    }
}
