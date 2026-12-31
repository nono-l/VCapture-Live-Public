package online.vtuder.vcapture;

import android.net.Uri;
import android.webkit.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** A private origin per install. Only the installed web assets are addressable here. */
final class GamePage extends WebViewClient {
    static final String POLICY="default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'";
    final GameArchive item;
    final String host,url;
    final String audio;
    private final Runnable ready,failed;
    volatile GameFeed feed;
    GamePage(GameArchive game,String script,Runnable show,Runnable stop){
        item=game;host=origin(game);url="https://"+host+"/"+Uri.encode(game.entry,"/");
        audio=script;ready=show;failed=stop;
    }
    static String origin(GameArchive game){return "g"+game.id+".invalid";}
    @JavascriptInterface public void pcm(String data){
        GameFeed f=feed;if(f!=null)f.audio(data);
    }
    @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
    @Override public void onPageFinished(WebView v,String path){
        if(!url.equals(path))return;
        v.postVisualStateCallback(1,new WebView.VisualStateCallback(){public void onComplete(long id){ready.run();}});
    }
    @Override public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError e){
        if(r.isForMainFrame())v.post(failed);
    }
    @Override public void onReceivedHttpError(WebView v,WebResourceRequest r,WebResourceResponse res){
        if(r.isForMainFrame())v.post(failed);
    }
    @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail d){failed.run();return true;}
    @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
        Uri u=r.getUrl();String path=u.getPath();
        if("GET".equals(r.getMethod()) && "https".equals(u.getScheme()) && host.equals(u.getEncodedAuthority()) &&
            path!=null && path.startsWith("/") && GameArchive.safe(path.substring(1))){
            String key=path.substring(1),mime=GameArchive.mime(key);
            File file=new File(item.dir,key);
            if(mime!=null && file.isFile() && (!r.isForMainFrame() || item.entry.equals(key)))try{
                InputStream stream;
                if("text/html".equals(mime)){
                    if(!item.entry.equals(key))throw new IOException();
                    try(InputStream in=new FileInputStream(file)){
                        String html=GameArchive.inject(StudioArchive.readText(in,8388608),audio);
                        stream=new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8));
                    }
                }else stream=new FileInputStream(file);
                Map<String,String> headers=new HashMap<>();
                headers.put("Cache-Control","no-store");headers.put("Content-Security-Policy",POLICY);
                headers.put("X-Content-Type-Options","nosniff");headers.put("Referrer-Policy","no-referrer");
                headers.put("Permissions-Policy","camera=(), microphone=(), geolocation=(), payment=()");
                return new WebResourceResponse(mime,mime.startsWith("text/")?"UTF-8":null,200,"OK",headers,stream);
            }catch(IOException ignored){}
        }
        return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",null,new ByteArrayInputStream(new byte[0]));
    }
}
