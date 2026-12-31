package online.vtuder.vcapture;

import android.graphics.*;
import org.json.*;
import java.io.*;
import java.util.*;
import java.util.zip.*;

/** Data-only STUDIO reader. No HTML, code, network resources, audio or file extraction. */
final class AvatarRig {
    static final String SAMPLE="tiara-vtuber.zip";
    static final int MAX=32*1024*1024;
    static final class Part {
        String id,asset,parentId;
        JSONObject base,blink,lip;
        JSONArray keys,swaps;
        String current;
        float elbow,drive;
        JSONObject anchor;
        Bone skin;
        void variants(Set<String> out){
            for(int i=0;i<swaps.length();i++){
                JSONObject swap=swaps.optJSONObject(i);
                if(swap!=null)out.add(swap.optString("assetId",""));
            }
            if(bone!=null && bone.alt!=null)out.add(bone.alt.optString("assetId",""));
        }
        int z;
        Part parent;
        Bone bone;
        AvatarDye dye;
        float x,y,angle,sx,sy,alpha;
        JSONObject pose;
    }
    final ArrayList<Part> parts=new ArrayList<>();
    final HashMap<String,Bitmap> images=new HashMap<>();
    final HashMap<Bitmap,int[]> dimensions=new HashMap<>();
    final AvatarAction action;
    final String name;
    String styleKey;
    static final String OLD="style-708f019a8c871fd621e0f8762462694fea93f31f1ed6f58089c3436f5167a0f2",BUNDLED="style-6d1a6ae86696628548783f966024e91529eabcfe92037458519b77dea54c5e99",FULL="style-8afff992d9e8abeeebc3023710f8e09789dd1ce47e247eb5677db1573cd4738c";
    volatile AvatarLook look;
    final String[] poses,faces;
    final JSONArray poseData,faceData;
    final int w,h;
    final float duration;
    final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG|Paint.FILTER_BITMAP_FLAG);
    int pixels;
    static float f(JSONObject obj,String k,float d){
        if(obj==null)return d;
        float a=(float)obj.optDouble(k,d);
        return Float.isFinite(a)?Math.max(-32768,Math.min(32768,a)):d;
    }
    static float bound(float v,float min,float max){return Math.max(min,Math.min(max,v));}
    static JSONArray array(JSONObject o,String n){JSONArray a=o.optJSONArray(n);return a==null?new JSONArray():a;}
    static String[] names(JSONArray data)throws Exception{
        if(data.length()>150)throw new IOException("プリセットは150個までです");
        String[] s=new String[data.length()+1];s[0]="自動";
        for(int i=0;i<data.length();i++)s[i+1]=shortName(data.getJSONObject(i).optString("name","設定 "+(i+1)));
        return s;
    }
    private static String shortName(String s){s=s.replaceAll("[\\p{Cntrl}\\u202a-\\u202e]","");return s.substring(0,Math.min(48,s.length()));}
    static byte[] read(InputStream in,int max)throws IOException{
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        byte[] buf=new byte[16384];int n;
        while((n=in.read(buf))!=-1){
            if(n+bytes.size()>max)throw new IOException("リグのデータが大きすぎます");
            bytes.write(buf,0,n);
        }
        return bytes.toByteArray();
    }
    static AvatarRig load(InputStream stream)throws Exception{
        HashMap<String,byte[]> files=new HashMap<>();int size=0,count=0;
        try(ZipInputStream zip=new ZipInputStream(new BufferedInputStream(stream))){
            ZipEntry e;
            while((e=zip.getNextEntry())!=null){
                String n=e.getName();
                if(++count>400 || n.length()>512 || n.startsWith("/") || n.contains("../") || n.contains("\\"))
                    throw new IOException("リグZIPの構成を確認してください");
                boolean meta=n.equals("project.json");
                boolean image=n.startsWith("assets/") && n.toLowerCase(Locale.US).endsWith(".png");
                byte[] b=read(zip,Math.min(MAX*2-size,meta?3<<20:image?8<<20:MAX));
                size+=b.length;
                if((meta||image) && files.put(n,b)!=null)throw new IOException("同じファイル名が重複しています");
            }
        }
        if(!files.containsKey("project.json"))throw new IOException("STUDIOのプロジェクトZIPを選んでください");
        byte[] meta=files.remove("project.json");
        AvatarRig rig=new AvatarRig(new JSONObject(new String(meta,"UTF-8")),files);
        byte[] hash=java.security.MessageDigest.getInstance("SHA-256").digest(meta);
        rig.styleKey="style-"+new java.math.BigInteger(1,hash).toString(16);
        if(FULL.equals(rig.styleKey))rig.styleKey=BUNDLED;
        return rig;
    }
    private AvatarRig(JSONObject data,Map<String,byte[]> files)throws Exception{
        if(!"vermilion-studio-project".equals(data.optString("format")))throw new IOException("STUDIO形式を確認してください");
        JSONObject stage=data.getJSONObject("stage");
        w=stage.getInt("width");h=stage.getInt("height");
        if(w<32 || h<32 || w>8192 || h>8192 || Math.max(w,h)>5*Math.min(w,h))throw new IOException("ステージの寸法が対象外です");
        JSONArray a=data.getJSONArray("clips");
        JSONObject rig=null;
        for(int i=0;i<a.length();i++)if(a.getJSONObject(i).optBoolean("isRig")){rig=a.getJSONObject(i);break;}
        if(rig==null || a.length()>512)throw new IOException("リグを含む512クリップ以内のZIPを選択してください");
        name=shortName(rig.optString("rigName","STUDIO リグ"));
        duration=bound(f(rig,"endTime",15),1,3600);
        poseData=array(rig,"poses");faceData=array(rig,"expressions");
        poses=names(poseData);faces=names(faceData);
        HashMap<String,Part> all=new HashMap<>();
        for(int i=0;i<a.length();i++){
            JSONObject c=a.getJSONObject(i);
            Part p=new Part();p.id=c.getString("id");p.parentId=c.optString("parentId","");
            p.dye=AvatarDye.read(c.optJSONObject("dye"));
            p.asset=c.optString("assetId","");p.base=c.getJSONObject("transform");p.z=c.optInt("zIndex",0);
            p.blink=c.optJSONObject("autoBlink");p.lip=c.optJSONObject("autoLipSync");p.keys=array(c,"keyframes");p.swaps=array(c,"assetSwaps");
            JSONObject bone=c.optJSONObject("flexBone");
            if(bone!=null && bone.optBoolean("enabled"))p.bone=new Bone(bone);
            if(all.put(p.id,p)!=null)throw new IOException("パーツIDが重複しています");
        }
        Part root=all.get(rig.getString("id"));
        HashSet<String> needed=new HashSet<>();
        for(int i=0;i<a.length();i++){
            Part p=all.get(a.getJSONObject(i).getString("id"));
            Part cur=p;
            for(int depth=0;cur!=null && cur!=root;depth++){
                if(depth>=24)throw new IOException("親子関係が深すぎるか循環しています");
                cur=all.get(cur.parentId);
            }
            if(cur!=root)continue;
            if(p!=root){
                p.parent=all.get(p.parentId);needed.add(p.asset);p.variants(needed);
                for(JSONObject o:new JSONObject[]{p.blink,p.lip})if(o!=null)
                    for(String key:new String[]{"closedId","openId","halfId"})needed.add(o.optString(key,""));
            }
            parts.add(p);
        }
        if(parts.size()<2 || parts.size()>81)throw new IOException("画像1～80枚の親子リグに対応しています");
        action=new AvatarAction(parts,w,h);
        parts.sort((l,r)->Integer.compare(l.z,r.z));
        for(int i=0;i<faceData.length();i++){
            JSONObject face=faceData.getJSONObject(i).getJSONObject("parts");
            for(Part p:parts)needed.add(face.optString(p.id,""));
        }
        JSONArray assets=data.getJSONArray("assets");
        for(int i=0;i<assets.length();i++){
            JSONObject b=assets.getJSONObject(i);String id=b.getString("id");
            if(!needed.contains(id) || id.isEmpty())continue;
            byte[] buf=files.get(b.optString("file",""));if(buf==null)continue;
            BitmapFactory.Options opt=new BitmapFactory.Options();opt.inJustDecodeBounds=true;
            BitmapFactory.decodeByteArray(buf,0,buf.length,opt);
            int x=opt.outWidth,y=opt.outHeight;
            if(x<1 || y<1 || x>4096 || y>4096 || (pixels+=x*y)>12000000)
                throw new IOException("リグ画像の合計は1200万画素までです");
            opt.inJustDecodeBounds=false; opt.inScaled=false;
            // Keep the full logical canvas and anchor even for half-resolution face sprites.
            opt.inSampleSize=(x>=1024 && y>=1024)?2:1;
            Bitmap bmp=BitmapFactory.decodeByteArray(buf,0,buf.length,opt);
            if(bmp==null)throw new IOException("画像を読み込めません");
            images.put(id,bmp);dimensions.put(bmp,new int[]{x,y});
        }
        for(Part p:parts)if(p!=root && !images.containsKey(p.asset))throw new IOException("パーツのPNGが不足しています");
        action.hands=action.supported && all.containsKey("clip_part_hand_r") && all.containsKey("clip_part_hand_l")
            && images.containsKey("asset_hand_r_gu_palm") && images.containsKey("asset_hand_r_choki_palm") && images.containsKey("asset_hand_r_par_palm");
        look=new AvatarLook(this,new AvatarLook.Style());
    }

    static int before(JSONArray a,float t){
        int l=0,r=a.length();
        while(l<r){int m=(l+r)>>>1;if(f(a.optJSONObject(m),"time",0)<=t)l=m+1;else r=m;}
        return Math.max(0,l-1);
    }
    static float fraction(JSONObject a,JSONObject b,float t){
        float x=f(a,"time",0),y=f(b,"time",0);
        if(y<=x)return 0;
        float r=bound((t-x)/(y-x),0,1);
        return "easeInOut".equals(a.optString("easing"))?r*r*(3-2*r):r;
    }
    static float mix(Part p,JSONObject a,JSONObject b,float r,String key,float fallback){
        float x=f(a,key,f(p.base,key,fallback));
        return f(p.pose,key,x+r*(f(b,key,x)-x));
    }
    static void transform(Canvas c,Part p){
        if(p.parent!=null)transform(c,p.parent);
        c.translate(p.x,p.y);c.rotate(p.angle);c.scale(p.sx,p.sy);
    }
    static boolean enabled(JSONObject a){return a!=null && a.optBoolean("enabled");}
    int choice(String[] options,String keyword){
        for(int i=1;i<options.length;i++)if(options[i].contains(keyword))return i;
        return 0;
    }
    void render(Bitmap target,float clock,int pose,int face,int mouth,boolean idle,boolean blink,boolean lip,boolean flip){
        render(target,clock,pose,face,mouth,idle,blink,lip,flip,look);
    }
    void render(Bitmap target,float clock,int pose,int face,int mouth,boolean idle,boolean blink,boolean lip,boolean flip,AvatarLook style){
        Canvas canvas=new Canvas(target);
        canvas.save();
        target.eraseColor(0);
        float k=Math.min((float)target.getWidth()/w,(float)target.getHeight()/h);
        canvas.translate(target.getWidth()/2f,target.getHeight()/2f);canvas.scale(flip?-k:k,k);
        float t=clock%duration;
        JSONObject preset=poseData.optJSONObject(pose-1),expression=faceData.optJSONObject(face-1);
        JSONObject posesMap=preset==null?null:preset.optJSONObject("transforms");
        JSONObject facesMap=expression==null?null:expression.optJSONObject("parts");
        for(Part p:parts){
            p.drive=0;p.elbow=0;
            p.pose=posesMap==null?null:posesMap.optJSONObject(p.id);
            int i=before(p.keys,t);JSONObject a=p.keys.optJSONObject(i),b=p.keys.optJSONObject(i+1);
            float r=fraction(a,b,t);
            p.x=mix(p,a,b,r,"x",0);p.y=mix(p,a,b,r,"y",0);
            p.angle=mix(p,a,b,r,"rotation",0);
            float scale=bound(mix(p,a,b,r,"scale",1),0,10);
            p.sx=scale*bound(mix(p,a,b,r,"scaleX",1),0,4)*(p.base.optBoolean("flipX")?-1:1);
            p.sy=scale*bound(mix(p,a,b,r,"scaleY",1),0,4)*(p.base.optBoolean("flipY")?-1:1);
            p.alpha=bound(mix(p,a,b,r,"opacity",1),0,1);
            if(p.parent==null && idle){float breath=(float)Math.sin(clock*2.1);p.y+=h*.004f*breath;p.sy*=1+.006f*breath;}
        }
        action.apply();
        if(action.hands)for(Part p:parts)if(p.id.equals("clip_part_tail")){p.sx*=.90f;p.sy*=.90f;}
        // Solve arm and sleeve attachments before z-sorting the output.
        for(Part p:parts){
            if(p.parent==null)continue;
            JSONObject swap=p.swaps.optJSONObject(before(p.swaps,t));
            String id=swap!=null && f(swap,"time",0)<=t?swap.optString("assetId",p.asset):p.asset;
            if(facesMap!=null)id=facesMap.optString(p.id,id);
            id=action.hand(p,id);
            if(action.hands && p.parent.drive>0 && p.id.startsWith("clip_part_hand_"))p.angle+=action.wrist(p);
            if(blink && enabled(p.blink)){
                float interval=bound(f(p.blink,"intervalSec",3),1,10);
                if((clock+.5f)%interval<bound(f(p.blink,"closeDur",.16f),.14f,.5f))id=p.blink.optString("closedId",id);
            }
            if(lip && enabled(p.lip))id=p.lip.optString(mouth==2?"openId":mouth==1?"halfId":"closedId",id);
            if(!images.containsKey(id))id=p.asset;
            p.anchor=p.base;p.skin=p.bone;
            if(p.bone!=null){
                Bone base=p.bone;
                base.sample(t,p.pose==null?null:p.pose.optJSONObject("flex"),p.drive,p.elbow);
                if(base.useAlternate() && images.containsKey(base.alt.optString("assetId",""))){
                    p.skin=base.other;p.anchor=base.alt;id=base.alt.optString("assetId");
                    p.skin.fromBase(base);
                }
                p.skin.solve(images.get(id),idle?clock:-1);
            }
            p.current=id;
        }
        for(Part p:parts)if(p.parent!=null && p.parent.skin!=null){
            Part up=p.parent;
            int[] dims=dimensions.get(images.get(up.current));
            up.skin.follow(p,up.anchor,dims[0],dims[1]);
            if(action.hands && p.id.startsWith("clip_part_drape_")){
                // The separate sleeve has a long narrow top. Keep its broad seam
                // inside the raised forearm and let the hem hang down.
                int side=p.id.endsWith("_r")?1:-1;
                float amount=bound((Math.abs(up.angle+up.skin.rotation())-15)/62,0,1);
                float theta=(float)Math.toRadians(up.angle);
                float dx=side*65*amount,dy=-103*amount;
                p.x+=dx*Math.cos(theta)+dy*Math.sin(theta);
                p.y+=dy*Math.cos(theta)-dx*Math.sin(theta);
                p.angle+=(side*2-up.angle-p.angle)*amount;
            }
        }
        for(Part p:parts){
            if(p.parent==null)continue;
            String id=p.current;Bitmap bmp=images.get(id);
            float alpha=p.alpha;
            for(Part up=p.parent;up!=null;up=up.parent)alpha*=up.alpha;
            if(alpha<=0)continue;
            paint.setAlpha(Math.round(255*alpha));
            canvas.save();transform(canvas,p);
            int[] dims=dimensions.get(bmp);float width=dims[0],height=dims[1];
            bmp=style.image(p,id,bmp);
            canvas.translate(-width*(.5f+f(p.anchor,"anchorX",0)/100),-height*(.5f+f(p.anchor,"anchorY",0)/100));
            canvas.scale(width/bmp.getWidth(),height/bmp.getHeight());
            if(!action.draw(p,canvas,bmp,paint)){
                if(p.skin==null)canvas.drawBitmap(bmp,0,0,paint);
                else p.skin.draw(canvas,bmp,paint);
            }
            canvas.restore();
        }
        canvas.restore();
        if(style.label!=null)style.label.draw(canvas,target.getWidth(),target.getHeight());
        canvas.setBitmap(null);
    }

    /** Smooth skinning around a polyline. The nearest point along the rest
     * bone determines the weights, so the attachment point stays fixed. */
    static final class Bone {
        static final int N=16;
        final JSONArray keys,points;
        final int n;
        final float[] x,y,px,py,sin,cos,vertices=new float[2*(N+1)*(N+1)];
        final float[] weights=new float[(N+1)*(N+1)];
        int w,h;
        final JSONObject alt;
        final Bone other;
        final float[] angles;
        float stretch;
        Bone(JSONObject bone)throws Exception{this(bone,true);}
        Bone(JSONObject bone,boolean allowAlt)throws Exception{
            points=bone.getJSONArray("points");keys=array(bone,"keys");n=points.length()-1;
            if(n<1 || n>10)throw new IOException("ボーンは1～10本までです");
            angles=new float[n];
            JSONObject candidate=allowAlt?array(bone,"alt").optJSONObject(0):null;
            alt=candidate!=null && array(candidate,"points").length()==n+1 && array(candidate,"rest").length()==n?candidate:null;
            other=alt==null?null:new Bone(alt,false);
            x=new float[n+1];y=new float[n+1];px=x.clone();py=x.clone();sin=x.clone();cos=x.clone();
        }
        void prepare(int width,int height){
            w=width;h=height;
            for(int i=0;i<=n;i++){
                JSONObject a=points.optJSONObject(i);
                x[i]=w*(.5f+f(a,"x",0)/100);y[i]=h*(.5f+f(a,"y",0)/100);
            }
            for(int j=0;j<weights.length;j++){
                float u=(j%(N+1))*w/(float)N,v=(j/(N+1))*h/(float)N,best=Float.MAX_VALUE;
                for(int i=0;i<n;i++){
                    float dx=x[i+1]-x[i],dy=y[i+1]-y[i];
                    float k=bound(((u-x[i])*dx+(v-y[i])*dy)/Math.max(1,dx*dx+dy*dy),0,1);
                    float a=u-x[i]-k*dx,b=v-y[i]-k*dy,d=a*a+b*b;
                    if(d<best){best=d;weights[j]=i+k;}
                }
            }
        }
        static float bend(JSONArray a,int i){return a==null?0:bound((float)a.optDouble(i,0),-180,180);}
        boolean useAlternate(){
            if(other==null)return false;
            float sum=0;
            for(int i=0;i<Math.min(n,alt.optInt("bones",n));i++)sum+=angles[i];
            return alt.has("below")?sum<=f(alt,"below",-999):sum>=f(alt,"above",999);
        }
        void fromBase(Bone base){
            stretch=base.stretch;JSONArray rest=base.alt.optJSONArray("rest");
            for(int i=0;i<n;i++)angles[i]=base.angles[i]-bend(rest,i);
        }
        void sample(float t,JSONObject pose,float drive,float elbow){
            int j=before(keys,t);
            JSONObject a=keys.optJSONObject(j),b=keys.optJSONObject(j+1);
            float k=fraction(a,b,t);
            JSONArray left=a==null?null:a.optJSONArray("bends"),right=b==null?left:b.optJSONArray("bends");
            JSONArray fix=pose==null?null:pose.optJSONArray("bends");
            float s=f(a,"stretch",1);
            stretch=bound(f(pose,"stretch",s+(f(b,"stretch",s)-s)*k),.7f,1.3f);
            for(int i=0;i<n;i++){
                float u=fix!=null?bend(fix,i):bend(left,i)*(1-k)+bend(right,i)*k;
                float weight=(i==0 || i==4)?0:i==2?.38f:.31f;
                angles[i]=n==5?u*(1-drive)+weight*elbow:u;
            }
        }
        void solve(Bitmap bmp,float clock){
            if(w!=bmp.getWidth() || h!=bmp.getHeight())prepare(bmp.getWidth(),bmp.getHeight());
            px[0]=x[0];py[0]=y[0];float angle=0;
            for(int i=0;i<n;i++){
                float u=angles[i];
                if(clock>=0 && keys.length()==0 && alt==null && other==null)u+=1.65f*(float)Math.sin(clock*3.1-i*.58);
                angle+=Math.toRadians(u);cos[i]=(float)Math.cos(angle);sin[i]=(float)Math.sin(angle);
                float dx=x[i+1]-x[i],dy=y[i+1]-y[i];
                px[i+1]=px[i]+stretch*(dx*cos[i]-dy*sin[i]);py[i+1]=py[i]+stretch*(dy*cos[i]+dx*sin[i]);
            }
            cos[n]=cos[n-1];sin[n]=sin[n-1];
        }
        float rotation(){return (float)Math.toDegrees(Math.atan2(sin[n],cos[n]));}
        void follow(Part child,JSONObject anchor,int width,int height){
            float ax=w*(.5f+f(anchor,"anchorX",0)/100),ay=h*(.5f+f(anchor,"anchorY",0)/100);
            float u=ax+child.x*w/width,v=ay+child.y*h/height;
            float best=Float.MAX_VALUE,along=0;
            for(int k=0;k<n;k++){
                float dx=x[k+1]-x[k],dy=y[k+1]-y[k];
                float t=bound(((u-x[k])*dx+(v-y[k])*dy)/Math.max(1,dx*dx+dy*dy),0,1);
                float du=u-x[k]-t*dx,dv=v-y[k]-t*dy,d=du*du+dv*dv;
                if(d<best){best=d;along=k+t;}
            }
            float q=Math.max(0,along-.5f);int i=Math.min(n-1,(int)q);float r=q-i;
            float dx=u-x[i],dy=v-y[i],ex=u-x[i+1],ey=v-y[i+1];
            child.x=((1-r)*(px[i]+dx*cos[i]-dy*sin[i])+r*(px[i+1]+ex*cos[i+1]-ey*sin[i+1])-ax)*width/w;
            child.y=((1-r)*(py[i]+dy*cos[i]+dx*sin[i])+r*(py[i+1]+ex*cos[i+1]+ey*sin[i+1])-ay)*height/h;
            child.angle+=(float)Math.toDegrees(Math.atan2(sin[i]*(1-r)+sin[i+1]*r,cos[i]*(1-r)+cos[i+1]*r));
        }
        void draw(Canvas c,Bitmap bmp,Paint paint){
            for(int m=0;m<weights.length;m++){
                float u=(m%(N+1))*w/(float)N,v=(m/(N+1))*h/(float)N;
                float f=Math.max(0,weights[m]-.5f);int i=Math.min(n-1,(int)f);float r=f-i;
                float dx=u-x[i],dy=v-y[i],ex=u-x[i+1],ey=v-y[i+1];
                vertices[2*m]=(1-r)*(px[i]+dx*cos[i]-dy*sin[i])+r*(px[i+1]+ex*cos[i+1]-ey*sin[i+1]);
                vertices[2*m+1]=(1-r)*(py[i]+dy*cos[i]+dx*sin[i])+r*(py[i+1]+ey*cos[i+1]+ex*sin[i+1]);
            }
            c.drawBitmapMesh(bmp,N,N,vertices,0,null,0,paint);
        }
    }
}
