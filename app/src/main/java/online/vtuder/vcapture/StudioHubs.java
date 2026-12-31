package online.vtuder.vcapture;

import android.app.AlertDialog;
import android.content.*;
import android.net.Uri;
import android.webkit.*;
import java.io.*;
import java.util.*;

/** Attached only to the bundled Studio. Imported editor ZIPs keep their offline policy. */
final class StudioHubs {
    private final SharedPreferences prefs;
    private final SampleHub sources;
    private final StudioActivity owner;
    private final WebView web;
    private boolean pending;
    private volatile boolean destroyed;
    StudioHubs(StudioActivity owner,WebView web){
        this.owner=owner;this.web=web;
        prefs=owner.getSharedPreferences("official-samples",Context.MODE_PRIVATE);
        sources=new SampleHub(prefs.getString("hubs","{}"));
    }
    @JavascriptInterface public String beginList(){return destroyed?"":sources.begin();}
    @JavascriptInterface public String progress(String key){return sources.status(key);}
    @JavascriptInterface public void cancelList(String key){sources.cancel(key);}
    @JavascriptInterface public String config(){return sources.config("");}
    @JavascriptInterface public String update(String op,String value){
        String error=sources.change(op,value);
        if(error.isEmpty())prefs.edit().putString("hubs",sources.config("")).apply();
        return sources.config(error);
    }
    private boolean ready(){return !destroyed && !owner.rendererGone && !owner.isFinishing() && !owner.isDestroyed();}
    private void answer(boolean ok){
        pending=false;
        if(ready())web.evaluateJavascript("window.vcSampleAnswer && window.vcSampleAnswer("+ok+")",null);
    }
    @JavascriptInterface public void request(String token){
        owner.runOnUiThread(()->{
            if(!ready() || pending)return;
            SampleHub.Project project=sources.find(token);
            if(project==null || !owner.foreground() || owner.choosing()){answer(false);return;}
            pending=true;
            new AlertDialog.Builder(owner).setTitle("公式サンプルを開きますか？")
                .setMessage(project.title+"\n\n今の編集内容と置き換わります。必要な作品は先にZIP保存してください。配信中は待機画面に切り替えます。")
                .setOnCancelListener(d->answer(false)).setNegativeButton("戻る",(d,i)->answer(false))
                .setPositiveButton("開く",(d,i)->{
                    if(!ready() || !owner.foreground()){answer(false);return;}
                    owner.preparePicker(true,()->{
                        if(!ready() || !owner.foreground() || !sources.approve(token)){answer(false);return;}
                        owner.cache.use("sample-"+System.nanoTime());
                        answer(true);
                    },()->answer(false));
                }).show();
        });
    }
    @JavascriptInterface public void finished(){sources.revoke();}
    void close(){destroyed=true;sources.close();}
    WebResourceResponse response(WebResourceRequest request){
        Uri u=request.getUrl();String path=u.getEncodedPath();
        if(path==null || !path.startsWith(SampleHub.PREFIX) || !request.getMethod().equals("GET") ||
            !"https".equals(u.getScheme()) || !"appassets.androidplatform.net".equals(u.getEncodedAuthority()) ||
            request.isForMainFrame() || destroyed)return null;
        Map<String,String> headers=new HashMap<>();
        headers.put("Cache-Control","no-store");headers.put("X-Content-Type-Options","nosniff");
        String id=path.substring(SampleHub.PREFIX.length());
        try{
            String query=u.getEncodedQuery();
            if(id.isEmpty() && query!=null && query.matches("api=samples&request=[a-f0-9-]{36}")){
                byte[] data=sources.list(query.substring("api=samples&request=".length()));
                return new WebResourceResponse("application/json","UTF-8",200,"OK",headers,new ByteArrayInputStream(data));
            }
            if(u.getEncodedQuery()==null && id.matches("[a-f0-9-]{36}[.]zip")){
                SampleHub.Download in=sources.open(id);
                if(in.length>0)headers.put("Content-Length",Long.toString(in.length));
                return new WebResourceResponse("application/zip",null,200,"OK",headers,in);
            }
        }catch(Exception ignored){}
        return new WebResourceResponse("text/plain","UTF-8",502,"Sample unavailable",headers,new ByteArrayInputStream(new byte[0]));
    }
}
