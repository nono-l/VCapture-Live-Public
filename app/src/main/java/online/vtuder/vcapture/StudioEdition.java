package online.vtuder.vcapture;

import android.content.*;
import android.net.Uri;
import android.webkit.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

/** A view pins one edition until it closes. Each imported editor has a separate web origin. */
final class StudioEdition {
    private static final String HOST="appassets.androidplatform.net";
    private static final String PREF="studio-editions";
    final String id,version,host;
    private final File dir;
    private final Context app;
    private StudioEdition(Context c,String name)throws IOException{
        app=c.getApplicationContext();
        id=name;
        if(name.isEmpty()){dir=null;version=StudioArchive.BUNDLED;host=HOST;return;}
        if(!name.matches("[a-f0-9]{32}"))throw new IOException();
        dir=new File(root(c),name);
        version=StudioArchive.read(new File(dir,"version"));
        if(!version.matches(StudioArchive.VERSION) || !new File(dir,"app.js").isFile())throw new IOException();
        host="v"+id+"."+HOST;
    }
    String label(){return version+(dir==null?"（同梱版）":"（ZIP版）");}
    String url(){return "https://"+host+"/index.html";}
    static File root(Context c){return new File(c.getNoBackupFilesDir(),"studio-editions");}
    private static SharedPreferences prefs(Context c){return c.getSharedPreferences(PREF,0);}
    static StudioEdition bundled(Context c){
        try{return new StudioEdition(c,"");}catch(IOException e){throw new IllegalStateException();}
    }
    static StudioEdition current(Context c){
        try{return new StudioEdition(c,prefs(c).getString("active",""));}catch(IOException e){return bundled(c);}
    }
    static StudioEdition previous(Context c){
        String id=prefs(c).getString("previous",null);
        if(id==null)return null;
        try{return new StudioEdition(c,id);}catch(IOException e){return null;}
    }
    static void wipe(File f){
        File[] files=f.listFiles();if(files!=null)for(File p:files)wipe(p);f.delete();
    }
    void discard(){
        if(dir!=null && !id.equals(prefs(app).getString("active","")) && !id.equals(prefs(app).getString("previous","")))wipe(dir);
    }
    static StudioEdition prepare(Context c,Uri uri)throws Exception{
        if(uri==null || !"content".equals(uri.getScheme()))throw new IOException();
        String id=UUID.randomUUID().toString().replace("-","");
        File parent=root(c);
        if(!parent.isDirectory() && !parent.mkdirs())throw new IOException();
        File dir=new File(parent,id);
        try(InputStream hooks=c.getAssets().open("studio/hooks.json");InputStream src=c.getContentResolver().openInputStream(uri)){
            if(src==null)throw new IOException();
            StudioArchive.extract(src,dir,StudioArchive.readText(hooks,262144));
            return new StudioEdition(c,id);
        }catch(Exception e){wipe(dir);throw e;}
    }
    synchronized boolean activate(){
        if(Broadcast.active!=null)return false;
        StudioEdition old=current(app),older=previous(app);
        if(id.equals(old.id))return true;
        if(!prefs(app).edit().putString("active",id).putString("previous",old.id).commit()){
            SharedPreferences.Editor fix=prefs(app).edit().putString("active",old.id);
            if(older!=null)fix.putString("previous",older.id);else fix.remove("previous");
            fix.commit();return false;
        }
        if(older!=null)older.discard();
        return true;
    }
    private InputStream open(String path)throws IOException{
        if(path.equals("/index.html") && dir!=null){
            try(InputStream in=app.getAssets().open("studio/index.html")){
                String html=StudioArchive.shell(StudioArchive.readText(in,65536),version);
                return new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8));
            }
        }
        if(path.startsWith("/engine/") && path.substring(8).matches(StudioArchive.MODULE))
            return dir==null?app.getAssets().open("studio"+path):new FileInputStream(new File(dir,path.substring(8)));
        if(path.matches("/(index[.]html|editor[.]css|capture[.]js|vcTap[.]js|runtime/[a-zA-Z0-9_-]+[.]js)") ||
                (dir==null && path.matches("/(app|exportRenderWorker)[.]js")))return app.getAssets().open("studio"+path);
        throw new FileNotFoundException();
    }
    class Client extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest r){return true;}
        @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
            Uri u=r.getUrl();String path=u.getPath();
            if("https".equals(u.getScheme()) && host.equals(u.getAuthority()) && "GET".equals(r.getMethod()) &&
                    path!=null && path.length()<180 && !path.contains("..")){
                String mime=path.endsWith(".js")?"text/javascript":path.endsWith(".css")?"text/css":"text/html";
                try{return new WebResourceResponse(mime,"UTF-8",open(path));}catch(IOException ignored){}
            }
            return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",null,new ByteArrayInputStream(new byte[0]));
        }
    }
    static void configure(WebView web){
        web.setSaveEnabled(false);
        WebSettings s=web.getSettings();s.setAllowFileAccess(false);s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setMediaPlaybackRequiresUserGesture(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);s.setSupportMultipleWindows(false);
    }
}
