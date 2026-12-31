package online.vtuder.vcapture;

import android.graphics.*;
import android.opengl.*;
import android.os.*;
import android.text.*;
import android.view.Surface;
import java.io.*;
import java.nio.*;
import java.util.concurrent.atomic.AtomicBoolean;
import static android.opengl.GLES20.*;
import static android.opengl.EGL14.*;

/** One render thread. Draw the caption into a premultiplied texture only when its text changes. */
final class StudioGL implements Closeable {
    private EGLDisplay d;
    private EGLContext ctx;
    private EGLConfig config;
    private EGLSurface output,monitor;
    private Surface view;
    private final int w,h;
    private int stage,privacyTexture,topMask;
    private boolean covered;
    private String cardMessage;
    // Only the GL thread can access the quarantine. Never draw a fresh screen
    // on either the encoder surface or its monitor until it ages out.
    private FrameDelay queue;
    private int[] slots;
    private final int[] fbo=new int[1];
    private int queued,epoch,fw,fh;
    private ScreenPause owner;
    private boolean buffering;
    private final float[] plain=new float[16];
    private void flush(){
        if(slots!=null)glDeleteTextures(slots.length,slots,0);
        if(fbo[0]!=0){glDeleteFramebuffers(1,fbo,0);fbo[0]=0;}
        queued=0;slots=null;queue=null;owner=null;
    }
    private void quarantine(ScreenPause g,int fps)throws IOException{
        buffering=false;queued=0;
        if(g==null || !g.delayed() || g.hidden() || useStage){
            if(owner!=null)flush();
            return;
        }
        int e=g.epoch();
        if(owner!=g || epoch!=e){
            flush();owner=g;epoch=e;
            queue=new FrameDelay(fps);
            slots=new int[queue.slots];
            double scale=Math.min(1,Math.sqrt((40.0*1024*1024)/(4.0*w*h*slots.length)));
            fw=Math.max(1,(int)(w*scale));fh=Math.max(1,(int)(h*scale));
            android.opengl.Matrix.setIdentityM(plain,0);
            glGenFramebuffers(1,fbo,0);
            verify("通知対策バッファ",fbo[0]!=0);
        }
        int i=queue.index();
        if(slots[i]==0){
            slots[i]=create(GL_TEXTURE_2D);
            glTexImage2D(GL_TEXTURE_2D,0,GL_RGBA,fw,fh,0,GL_RGBA,GL_UNSIGNED_BYTE,null);
            verify("通知対策メモリ",slots[i]!=0 && glGetError()==GL_NO_ERROR);
        }
        glBindFramebuffer(GL_FRAMEBUFFER,fbo[0]);
        try{
            glFramebufferTexture2D(GL_FRAMEBUFFER,GL_COLOR_ATTACHMENT0,GL_TEXTURE_2D,slots[i],0);
            verify("通知対策描画",glCheckFramebufferStatus(GL_FRAMEBUFFER)==GL_FRAMEBUFFER_COMPLETE);
            glViewport(0,0,fw,fh);
            layer(external,GLES11Ext.GL_TEXTURE_EXTERNAL_OES,image,transform);
            verify("通知対策描画",glGetError()==GL_NO_ERROR);
        }finally{glBindFramebuffer(GL_FRAMEBUFFER,0);}
        int ready=queue.push(SystemClock.elapsedRealtime());
        if(ready>=0)queued=slots[ready];
        buffering=queued==0;
    }
    private void privacy(ScreenPause guard){
        topMask=guard==null?0:guard.mask;
        covered=guard!=null && (guard.hidden() || buffering);
        if(!covered)return;
        String value=buffering && !guard.hidden()?"通知対策を準備中":guard.checking?ScreenPause.SHORT:guard.message;
        if(!value.equals(cardMessage)){
            Bitmap bmp=ScreenCard.make(w,h,value);
            try{
                if(privacyTexture==0)privacyTexture=create(GL_TEXTURE_2D);
                glBindTexture(GL_TEXTURE_2D,privacyTexture);
                GLUtils.texImage2D(GL_TEXTURE_2D,0,bmp,0);cardMessage=value;
            }finally{bmp.recycle();}
        }
    }
    private int image,overlay,external,regular,stripHeight,stripY;
    private RemoteTools.Title shown;
    private int chatTexture,chatHeight,chatY;
    private RoomInbox.Display printed;
    private Bitmap printedGift;
    private int printedNames=-1;
    private long refreshed;
    private MemoCard memo;
    private int memoTexture,memoY;
    private void clearMemo(){
        if(memo!=null){memo.close();memo=null;}
        if(memoTexture!=0){glDeleteTextures(1,new int[]{memoTexture},0);memoTexture=0;}
    }
    private void refreshMemo(RoomInbox inbox,RoomInbox.Entry row,long ms){
        if(memo!=null && memo.entry!=row)clearMemo();
        if(row==null || !row.memo)return;
        try{
            boolean first=memo==null;
            if(first)memo=new MemoCard(row,w,h);
            if(!memo.scroll.advance(ms,covered)){
                inbox.hide(row);clearMemo();return;
            }
            if(first || memo.scroll.newTile()){
                memo.paint();
                if(first)memoTexture=create(GL_TEXTURE_2D);
                glBindTexture(GL_TEXTURE_2D,memoTexture);
                if(first)GLUtils.texImage2D(GL_TEXTURE_2D,0,memo.tile,0);
                else GLUtils.texSubImage2D(GL_TEXTURE_2D,0,0,0,memo.tile);
            }
            memo.scroll.texture(memo.uv);
        }catch(RuntimeException ex){
            inbox.hide(row);clearMemo();Trace.note("メモの描画を終了しました");
        }
    }
    private void refreshChat(Broadcast job,boolean titleChanged){
        long ms=System.nanoTime()/1000000L;
        RoomInbox.Display next=job.inbox.visible(ms);
        refreshMemo(job.inbox,next.comment,ms);
        if(next.comment!=null && next.comment.memo && memo==null)next=job.inbox.screen;
        boolean top=stripHeight>0 && shown!=null?!shown.top:next.top;
        int margin=Math.max(2,Math.min(w,h)/30);
        if(memo!=null)memoY=top?h-memo.scroll.height-margin:margin;
        Bitmap art=next.gift==null?null:job.gifts.lookup(next.gift.image);
        int names=ListenerNames.revision();
        boolean redraw=titleChanged || names!=printedNames;
        if(next==printed && art==printedGift && !redraw)return;
        if(!redraw && printed!=null && (next.gift!=null || next.comment!=null) &&
            (next.comment==null || !next.comment.memo) && (printed.comment==null || !printed.comment.memo) &&
            (next.gift==null)==(printed.gift==null) && (next.comment==null)==(printed.comment==null) &&
            ms-refreshed<200)return;
        printed=next;printedGift=art;printedNames=names;refreshed=ms;chatHeight=0;
        if(next.gift==null && next.comment==null)return;
        Bitmap bitmap=null;
        try{
            bitmap=RoomCard.paint(next,w,h,art);
            if(bitmap==null)return;
            if(chatTexture==0)chatTexture=create(GL_TEXTURE_2D);
            glBindTexture(GL_TEXTURE_2D,chatTexture);
            GLUtils.texImage2D(GL_TEXTURE_2D,0,bitmap,0);
            chatHeight=bitmap.getHeight();
            int edge=margin+(memo==null?0:memo.scroll.height+margin/2);
            chatY=top?h-chatHeight-edge:edge;
        }catch(RuntimeException e){Trace.note("コメント描画をスキップ");}
        finally{if(bitmap!=null)bitmap.recycle();}
    }
    private SurfaceTexture texture;
    Surface input;
    private AtomicBoolean fresh=new AtomicBoolean();
    private boolean seen;
    private final float[] transform=new float[16],flip=new float[16];
    private final FloatBuffer quad=ByteBuffer.allocateDirect(32).order(ByteOrder.nativeOrder()).asFloatBuffer();
    private int[] content;
    private boolean useStage;
    private int card=-1;
    private final int inputW,inputH;
    StudioGL(int width,int height,int sourceW,int sourceH){
        w=width;h=height;inputW=sourceW;inputH=sourceH;
        content=Encoding.contain(inputW,inputH,w,h);
    }
    private static void verify(String op,boolean ok)throws IOException{
        if(!ok)throw new Trace.Fault(op+" に失敗  EGL=0x"+Integer.toHexString(eglGetError())+" GL=0x"+Integer.toHexString(glGetError()));
    }
    void init(Surface surface)throws Exception{
        d=eglGetDisplay(EGL_DEFAULT_DISPLAY);
        verify("eglInitialize",eglInitialize(d,new int[2],0,new int[2],0));
        int[] attrs={EGL_RED_SIZE,8,EGL_GREEN_SIZE,8,EGL_BLUE_SIZE,8,EGL_RENDERABLE_TYPE,EGL_OPENGL_ES2_BIT,EGL_SURFACE_TYPE,EGL_WINDOW_BIT,0x3142,1,EGL_NONE};
        EGLConfig[] choices=new EGLConfig[1];int[] num=new int[1];
        verify("eglChooseConfig",eglChooseConfig(d,attrs,0,choices,0,1,num,0)&&num[0]>0);config=choices[0];
        ctx=eglCreateContext(d,config,EGL_NO_CONTEXT,new int[]{EGL_CONTEXT_CLIENT_VERSION,2,EGL_NONE},0);
        verify("eglCreateContext",ctx!=EGL_NO_CONTEXT);
        output=window(surface);verify("eglCreateWindowSurface",output!=EGL_NO_SURFACE);verify("eglMakeCurrent",eglMakeCurrent(d,output,output,ctx));
        quad.put(new float[]{-1,-1,1,-1,-1,1,1,1}).position(0);
        android.opengl.Matrix.setIdentityM(flip,0);flip[5]=-1;flip[13]=1;
        external=program(true);regular=program(false);
        overlay=create(GL_TEXTURE_2D);
        resetInput(inputW,inputH);
    }
    void resetInput(int width,int height){
        if(input!=null)input.release();
        if(texture!=null)texture.release();
        if(image!=0)glDeleteTextures(1,new int[]{image},0);
        AtomicBoolean signal=new AtomicBoolean();fresh=signal;
        image=create(GLES11Ext.GL_TEXTURE_EXTERNAL_OES);
        texture=new SurfaceTexture(image);texture.setDefaultBufferSize(width,height);
        texture.setOnFrameAvailableListener(t->signal.set(true),new Handler(Looper.getMainLooper()));
        input=new Surface(texture);
    }
    private EGLSurface window(Surface s){return eglCreateWindowSurface(d,config,s,new int[]{EGL_NONE},0);}
    private int create(int target){
        int[] t=new int[1];glGenTextures(1,t,0);glBindTexture(target,t[0]);
        glTexParameteri(target,GL_TEXTURE_MIN_FILTER,GL_LINEAR);glTexParameteri(target,GL_TEXTURE_MAG_FILTER,GL_LINEAR);
        glTexParameteri(target,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);glTexParameteri(target,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);
        return t[0];
    }
    private int shader(int type,String src)throws IOException{
        int id=glCreateShader(type);glShaderSource(id,src);glCompileShader(id);
        int[] v=new int[1];glGetShaderiv(id,GL_COMPILE_STATUS,v,0);verify("glCompileShader",v[0]!=0);return id;
    }
    private int program(boolean oes)throws IOException{
        int p=glCreateProgram();
        int vs=shader(GL_VERTEX_SHADER,"attribute vec2 a; uniform mat4 uv; varying vec2 t; void main(){gl_Position=vec4(a,0.,1.);t=(uv*vec4((a+1.)*0.5,0.,1.)).xy;}");
        int fs=shader(GL_FRAGMENT_SHADER,(oes?"#extension GL_OES_EGL_image_external : require\n":"")+
            "precision mediump float; varying vec2 t; uniform "+(oes?"samplerExternalOES":"sampler2D")+" tex; void main(){gl_FragColor=texture2D(tex,t);}");
        glAttachShader(p,vs);glAttachShader(p,fs);glBindAttribLocation(p,0,"a");glLinkProgram(p);
        glDeleteShader(vs);glDeleteShader(fs);int[] v=new int[1];glGetProgramiv(p,GL_LINK_STATUS,v,0);verify("glLinkProgram",v[0]!=0);return p;
    }
    private void caption(RemoteTools.Title c){
        shown=c;stripHeight=0;
        if(c==null || c.text.isEmpty())return;
        int unit=Math.min(w,h);int pad=Math.max(8,unit/40);
        TextPaint ink=new TextPaint(Paint.ANTI_ALIAS_FLAG);ink.setTypeface(Typeface.DEFAULT_BOLD);ink.setColor(Color.WHITE);
        ink.setTextSize(unit*(c.large?.064f:.046f));
        int span=w-6*pad;
        StaticLayout l=StaticLayout.Builder.obtain(c.text,0,c.text.length(),ink,span)
            .setAlignment(Layout.Alignment.ALIGN_CENTER).setMaxLines(3).setEllipsize(TextUtils.TruncateAt.END).setIncludePad(true).build();
        stripHeight=l.getHeight()+pad*2;
        stripY=c.top?h-stripHeight-2*pad:2*pad;
        Bitmap b=Bitmap.createBitmap(w,stripHeight,Bitmap.Config.ARGB_8888);
        Canvas canvas=new Canvas(b);Paint p=new Paint(1);p.setColor(0xdd0a1019);
        canvas.drawRoundRect(pad,0,w-pad,stripHeight,pad/2f,pad/2f,p);
        p.setColor(0xffff5c42);canvas.drawRoundRect(pad,pad/2f,pad+Math.max(4,pad/3f),stripHeight-pad/2f,3,3,p);
        canvas.translate(3*pad,pad);l.draw(canvas);
        glBindTexture(GL_TEXTURE_2D,overlay);GLUtils.texImage2D(GL_TEXTURE_2D,0,b,0);b.recycle();
    }
    private void layer(int prog,int target,int tex,float[] matrix){
        glUseProgram(prog);glBindTexture(target,tex);
        glUniform1i(glGetUniformLocation(prog,"tex"),0);
        glUniformMatrix4fv(glGetUniformLocation(prog,"uv"),1,false,matrix,0);
        glEnableVertexAttribArray(0);glVertexAttribPointer(0,2,GL_FLOAT,false,0,quad);glDrawArrays(GL_TRIANGLE_STRIP,0,4);
    }
    private int avatarTex,avatarVersion,aw,ah;
    private RectF avatarRect;
    private void updateAvatar(AvatarEngine model){
        avatarRect=null;
        if(model==null || !model.enabled || model.closed || model.rig==null || covered)return;
        synchronized(model.frames){
            Bitmap frame=model.frame;
            if(frame==null)return;
            if(avatarTex==0 || avatarVersion!=model.generation){
                if(avatarTex==0)avatarTex=create(GL_TEXTURE_2D);
                glBindTexture(GL_TEXTURE_2D,avatarTex);
                if(aw==frame.getWidth() && ah==frame.getHeight())GLUtils.texSubImage2D(GL_TEXTURE_2D,0,0,0,frame);
                else GLUtils.texImage2D(GL_TEXTURE_2D,0,frame,0);
                aw=frame.getWidth();ah=frame.getHeight();avatarVersion=model.generation;
            }
        }
        avatarRect=AvatarEngine.box(w,h,(float)aw/ah,model.x,model.y,model.size);
    }
    private void draw(int width,int height){
        glClearColor(0,0,0,1);glClear(GL_COLOR_BUFFER_BIT);
        float scale=Math.min((float)width/w,(float)height/h);
        int dx=(width-Math.round(w*scale))/2,dy=(height-Math.round(h*scale))/2;
        if(covered){
            glViewport(dx,dy,Math.round(w*scale),Math.round(h*scale));
            layer(regular,GL_TEXTURE_2D,privacyTexture,flip);return;
        }
        glViewport(dx+Math.round(content[0]*scale),dy+Math.round(content[1]*scale),
            Math.round(content[2]*scale),Math.round(content[3]*scale));
        if(queued!=0)layer(regular,GL_TEXTURE_2D,queued,plain);
        else if(useStage)layer(regular,GL_TEXTURE_2D,stage,flip);
        else layer(external,GLES11Ext.GL_TEXTURE_EXTERNAL_OES,image,transform);
        if(!useStage && topMask>0){
            int bottom=dy+Math.round(content[1]*scale);
            int size=Math.round(content[3]*scale);
            int cut=bottom+size*(100-topMask)/100;
            glEnable(GL_SCISSOR_TEST);glScissor(0,cut,width,Math.max(0,height-cut));
            glClear(GL_COLOR_BUFFER_BIT);glDisable(GL_SCISSOR_TEST);
        }
        if(avatarRect!=null){
            RectF rect=avatarRect;
            glViewport(dx+Math.round(rect.left*scale),dy+Math.round((h-rect.bottom)*scale),
                Math.round(rect.width()*scale),Math.round(rect.height()*scale));
            glEnable(GL_BLEND);glBlendFunc(GL_ONE,GL_ONE_MINUS_SRC_ALPHA);
            layer(regular,GL_TEXTURE_2D,avatarTex,flip);glDisable(GL_BLEND);
        }
        if(memo!=null){
            glViewport(dx,dy+Math.round(memoY*scale),Math.round(w*scale),Math.round(memo.scroll.height*scale));
            glEnable(GL_BLEND);glBlendFunc(GL_ONE,GL_ONE_MINUS_SRC_ALPHA);
            layer(regular,GL_TEXTURE_2D,memoTexture,memo.uv);glDisable(GL_BLEND);
        }
        if(chatHeight>0){
            glViewport(dx,dy+Math.round(chatY*scale),Math.round(w*scale),Math.round(chatHeight*scale));
            glEnable(GL_BLEND);glBlendFunc(GL_ONE,GL_ONE_MINUS_SRC_ALPHA);
            layer(regular,GL_TEXTURE_2D,chatTexture,flip);glDisable(GL_BLEND);
        }
        if(stripHeight>0){
            glViewport(dx,dy+Math.round(stripY*scale),Math.round(w*scale),Math.round(stripHeight*scale));
            glEnable(GL_BLEND);glBlendFunc(GL_ONE,GL_ONE_MINUS_SRC_ALPHA);layer(regular,GL_TEXTURE_2D,overlay,flip);glDisable(GL_BLEND);
        }
    }
    private int revision;
    private long detailsAt;
    void put(Bitmap frame){put(frame,true);}
    void put(Bitmap frame,boolean recycle){
        revision++;
        if(stage==0)stage=create(GL_TEXTURE_2D);
        glBindTexture(GL_TEXTURE_2D,stage);
        GLUtils.texImage2D(GL_TEXTURE_2D,0,frame,0);
        if(recycle)frame.recycle();seen=true;useStage=true;card=-1;
        content=new int[]{0,0,w,h};
    }
    void hold(int label){
        if(card!=label){put(StandbyCard.render(w,h,label));card=label;}
    }
    boolean externalFrame(int width,int height){
        if(!latchExternal())return false;
        showExternal(width,height,true);return true;
    }
    boolean latchExternal(){
        if(!fresh.getAndSet(false))return false;
        texture.updateTexImage();texture.getTransformMatrix(transform);return true;
    }
    void showExternal(int width,int height,boolean updated){
        if(updated || useStage)revision++;
        content=Encoding.contain(width,height,w,h);
        seen=true;useStage=false;card=-1;
    }
    private void drawPrivate(MirrorSession m,int width,int height){
        glClearColor(0,0,0,1);glClear(GL_COLOR_BUFFER_BIT);
        MirrorSession.Size size=m.size;
        if(!m.latched || size==null)return;
        int[] rect=Encoding.contain(size.w,size.h,width,height);
        glViewport(rect[0],rect[1],rect[2],rect[3]);
        layer(external,GLES11Ext.GL_TEXTURE_EXTERNAL_OES,image,transform);
    }
    void render(Broadcast job,long ns)throws IOException{
        ScreenPause guard=job.tools.sharing;
        int before=revision;
        if(job.desk!=null)job.desk.render(this);
        else if(fresh.getAndSet(false)){revision++;texture.updateTexImage();texture.getTransformMatrix(transform);seen=true;}
        if(job.studio!=null){
            Bitmap frame=job.studio.next();
            if(frame!=null)put(frame);
        }
        if(job.lan!=null){
            int kind=job.desk!=null?job.desk.route.live():job.mode==Broadcast.FILE?1:job.mode==Broadcast.SCREEN?2:job.mode==Broadcast.USB?5:3;
            long now=LanStats.now();
            job.lan.stats.input(kind,job.desk==null?null:job.desk.route.current(),kind!=0 && before!=revision,now);
            if(kind==3 && now>=detailsAt){
                StudioFeed feed=job.desk==null?job.studio:job.desk.activeStudio();
                if(feed!=null)job.lan.stats.studio=feed.summary();
                detailsAt=now+1000;
            }
        }
        if(!seen)return;
        if(guard==null)guard=job.tools.sharing;
        quarantine(guard,job.encoding.fps);
        privacy(guard);
        RemoteTools.Title title=job.tools.title;
        boolean changed=shown!=title;
        if(changed)caption(title);
        refreshChat(job,changed);
        updateAvatar(job.avatar);
        draw(w,h);
        if(!covered && guard!=null && guard.hidden()){
            if(owner!=null)flush();
            buffering=false;privacy(guard);draw(w,h);
        }
        EGLExt.eglPresentationTimeANDROID(d,output,ns);verify("eglSwapBuffers",eglSwapBuffers(d,output));
        if(covered && guard!=null && !guard.checking && cardMessage.equals(guard.message))guard.submitted();
        if(job.desk!=null)job.desk.submitted();
        // The encoder already received its program frame. Only draw unapproved input
        // on the dedicated local dialog surface, never on the normal monitor.
        MirrorSession local=job.desk==null?null:job.desk.privatePreview();
        Surface next=local==null?job.preview:local.preview;
        if(next!=view){
            if(monitor!=null && monitor!=EGL_NO_SURFACE)eglDestroySurface(d,monitor);
            monitor=null;view=next;
            if(view!=null && view.isValid())try{monitor=window(view);}catch(Exception ignored){}
        }
        if(monitor!=null && monitor!=EGL_NO_SURFACE && view.isValid() && eglMakeCurrent(d,monitor,monitor,ctx)){
            int[] dim=new int[2];eglQuerySurface(d,monitor,EGL_WIDTH,dim,0);eglQuerySurface(d,monitor,EGL_HEIGHT,dim,1);
            if(local==null)draw(dim[0],dim[1]);
            else drawPrivate(local,dim[0],dim[1]);
            if(eglSwapBuffers(d,monitor) && local!=null)local.previewed(view);
            verify("eglMakeCurrent",eglMakeCurrent(d,output,output,ctx));
        }
    }
    public void close(){
        clearMemo();
        if(input!=null)input.release();
        if(texture!=null)texture.release();
        if(d==null || d==EGL_NO_DISPLAY)return;
        eglMakeCurrent(d,EGL_NO_SURFACE,EGL_NO_SURFACE,EGL_NO_CONTEXT);
        if(output!=null && output!=EGL_NO_SURFACE)eglDestroySurface(d,output);
        if(monitor!=null && monitor!=EGL_NO_SURFACE)eglDestroySurface(d,monitor);
        if(ctx!=null && ctx!=EGL_NO_CONTEXT)eglDestroyContext(d,ctx);
        eglReleaseThread();eglTerminate(d);
    }
}
