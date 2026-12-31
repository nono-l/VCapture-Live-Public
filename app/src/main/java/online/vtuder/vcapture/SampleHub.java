package online.vtuder.vcapture;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;

/** Per-editor catalog. External URLs and server responses never become executable editor resources. */
final class SampleHub {
    static final String DEFAULT="https://rosemary.vtuder.online/";
    static final String PREFIX="/official/";
    static final long LIMIT=512L*1024*1024;
    static final class Project {
        final String title,url;
        Project(String title,String url){this.title=title;this.url=url;}
    }
    private final LinkedHashSet<String> hubs=new LinkedHashSet<>();
    private String active=DEFAULT;
    private long generation;
    private Map<String,Project> projects=new HashMap<>();
    private String approved="";
    SampleHub(String saved){
        hubs.add(DEFAULT);
        try{
            JSONObject cfg=new JSONObject(saved);
            JSONArray values=cfg.getJSONArray("bases");
            for(int i=0;i<values.length() && hubs.size()<20;i++){
                String base=normalize(values.optString(i,""));if(!base.isEmpty())hubs.add(base);
            }
            String base=cfg.optString("active","");
            if(hubs.contains(base))active=base;
        }catch(Exception ignored){}
    }
    static String normalize(String input){
        if(input==null || input.length()>1024)return "";
        try{
            URI u=new URI(input.trim());
            if(!"https".equalsIgnoreCase(u.getScheme()) || u.getHost()==null || u.getRawUserInfo()!=null ||
                (u.getPort()!=-1 && u.getPort()!=443) || u.getRawFragment()!=null ||
                (u.getRawQuery()!=null && !"api=samples".equals(u.getRawQuery())))return "";
            String host=u.getHost().toLowerCase(Locale.ROOT);
            if(!host.matches("[a-z0-9.-]+[.][a-z]{2,}") || host.endsWith(".local") || host.endsWith(".localhost") ||
                host.endsWith(".androidplatform.net"))return "";
            String path=u.getPath();
            if(!path.matches("[\\p{L}\\p{M}0-9_./~-]*") || path.contains("..") || path.contains("/./") || path.endsWith("/."))return "";
            return new URI("https",host,path.replaceAll("/+$","")+"/",null).toASCIIString();
        }catch(Exception e){return "";}
    }
    synchronized String config(String error){
        try{return new JSONObject().put("bases",new JSONArray(hubs)).put("active",active).put("error",error).toString();}
        catch(JSONException e){throw new IllegalStateException(e);}
    }
    synchronized String change(String op,String value){
        String base=normalize(value);
        if(base.isEmpty())return "公開ハブの https:// から始まるURLを指定してください。";
        if("add".equals(op)){
            if(hubs.size()>=20 && !hubs.contains(base))return "登録できるハブは20件までです。";
            hubs.add(base);active=base;
        }else if("use".equals(op) && hubs.contains(base))active=base;
        else if("remove".equals(op) && !DEFAULT.equals(base) && hubs.remove(base)){
            if(active.equals(base))active=DEFAULT;
        }else return "この操作はできません。";
        if(catalog!=null){catalog.stop();catalog=null;}
        generation++;projects.clear();approved="";return "";
    }
    static String resolve(String base,String raw){
        if(raw==null || raw.length()>2048)return "";
        try{
            URI uri=URI.create(base).resolve(raw.replace(" ","%20"));
            if(!uri.toASCIIString().startsWith(base+"projects/") || uri.getRawFragment()!=null || uri.getRawQuery()!=null)return "";
            String path=uri.getPath(),prefix=URI.create(base).getPath()+"projects/";
            if(!path.startsWith(prefix))return "";
            String name=path.substring(prefix.length());
            if(name.length()>400 || !name.toLowerCase(Locale.ROOT).endsWith(".zip") || name.contains("/") || name.contains("\\") ||
                name.contains("%") || name.matches("(?s).*\\p{Cc}.*"))return "";
            return uri.toASCIIString();
        }catch(Exception ignored){return "";}
    }
    // A snapshot contains counters only. Never expose a hub response or project data to the meter.
    static final class Transfer {
        final String key;
        final long start=System.nanoTime();
        volatile long total=-1,received,last=start;
        volatile int http;
        volatile String phase="start";
        private volatile HttpsURLConnection socket;
        private volatile boolean cancelled;
        Transfer(String key){this.key=key;}
        void check()throws IOException{if(cancelled)throw new InterruptedIOException();}
        void attach(HttpsURLConnection c)throws IOException{socket=c;check();}
        void phase(String next)throws IOException{check();last=System.nanoTime();phase=next;}
        void read(int n)throws IOException{
            check();
            if(n>0){received+=n;last=System.nanoTime();}
            if(total>=0 && (received>total || n<0 && received!=total))throw new EOFException();
        }
        void failed(Exception e){
            phase=e instanceof SocketTimeoutException?"timeout":e instanceof UnknownHostException?"unknown":
                e instanceof javax.net.ssl.SSLException?"tls":e instanceof EOFException?"partial":
                "verify".equals(phase)?"invalid":"error";
        }
        void stop(){
            cancelled=true;
            HttpsURLConnection c=socket;
            if(c!=null)new Thread(c::disconnect,"Stop sample").start();
        }
        String snapshot(){
            long now=System.nanoTime();
            try{return new JSONObject().put("phase",phase).put("received",received).put("total",total)
                .put("elapsed",(now-start)/1000000L).put("idle",(now-last)/1000000L).put("http",http).toString();}
            catch(JSONException ignored){return "{}";}
        }
    }
    private volatile Transfer catalog,archive;
    synchronized String begin(){
        if(catalog!=null)catalog.stop();
        generation++;approved="";projects.clear();
        catalog=new Transfer(UUID.randomUUID().toString());
        return catalog.key;
    }
    synchronized void cancel(String key){
        if(catalog==null || !catalog.key.equals(key))return;
        generation++;catalog.stop();catalog=null;
    }
    synchronized void close(){
        generation++;approved="";
        if(catalog!=null)catalog.stop();
        if(archive!=null)archive.stop();
        catalog=archive=null;
    }
    String status(String key){
        Transfer a=catalog,b=archive;
        if(a!=null && a.key.equals(key))return a.snapshot();
        return b!=null && b.key.equals(key)?b.snapshot():"{}";
    }
    static HttpsURLConnection get(String url,int timeout,Transfer t)throws IOException{
        t.phase("dns");
        URI u=URI.create(url);
        for(InetAddress a:InetAddress.getAllByName(u.getHost())){
            if(a.isLoopbackAddress() || a.isSiteLocalAddress() || a.isAnyLocalAddress() || a.isLinkLocalAddress() ||
                a.isMulticastAddress() || (a instanceof Inet6Address && (a.getAddress()[0]&254)==252))throw new IOException();
        }
        t.phase("connect");
        HttpsURLConnection c=(HttpsURLConnection)u.toURL().openConnection();
        c.setInstanceFollowRedirects(false);c.setUseCaches(false);
        c.setConnectTimeout(8500);c.setReadTimeout(timeout);
        c.setRequestProperty("Accept-Encoding","identity");
        c.setRequestProperty("User-Agent","VCaptureLive/0.8.34 StudioSamples");
        try{
            t.attach(c);
            c.connect();
            t.phase("response");
            int code=c.getResponseCode();
            if(code!=200){t.http=code;throw new IOException();}
            t.total=c.getContentLengthLong();t.phase("body");
            return c;
        }catch(IOException e){c.disconnect();throw e;}
    }
    byte[] list()throws Exception{return list(begin());}
    byte[] list(String id)throws Exception{
        String base;long request;Transfer t;
        synchronized(this){
            t=catalog;
            if(t==null || !t.key.equals(id) || !"start".equals(t.phase))throw new IOException();
            base=active;request=generation;t.phase("dns");
        }
        HttpsURLConnection c=null;
        try{
            c=get(base+"?api=samples",15000,t);
            final int max=2*1024*1024;
            if(t.total>max)throw new IOException();
            ByteArrayOutputStream body=new ByteArrayOutputStream();
            try(InputStream in=c.getInputStream()){
                byte[] buf=new byte[16384];
                while(true){
                    int n=in.read(buf);t.read(n);if(n<0)break;
                    if(body.size()+n>max)throw new IOException();
                    body.write(buf,0,n);
                }
            }
            t.phase("verify");
            byte[] result=parse(base,request,new JSONObject(body.toString("UTF-8")));
            t.phase("done");return result;
        }catch(Exception e){t.failed(e);throw e;}
        finally{t.socket=null;if(c!=null)c.disconnect();}
    }
    private static String safe(String raw,int limit){
        String clean=raw.replaceAll("[\\p{Cc}\\u202a-\\u202e\\u2066-\\u2069]"," ").trim();
        return clean.substring(0,Math.min(limit,clean.length()));
    }
    private byte[] parse(String base,long request,JSONObject data)throws Exception{
        if(data.optInt("version",0)!=1)throw new IOException();
        JSONArray src=data.getJSONArray("samples"),out=new JSONArray();
        Map<String,Project> next=new HashMap<>();
        for(int i=0;i<src.length() && out.length()<1000;i++){
            JSONObject r=src.optJSONObject(i);if(r==null)continue;
            String url=resolve(base,r.optString("url",""));
            String file=safe(r.optString("file",""),255);
            if(url.isEmpty() || file.contains("/") || file.contains("\\") || !file.toLowerCase(Locale.ROOT).endsWith(".zip"))continue;
            String title=safe(r.optString("title",""),140);
            if(title.isEmpty())title=file;
            String token=UUID.randomUUID().toString()+".zip";
            next.put(token,new Project(title,url));
            out.put(new JSONObject().put("title",title).put("file",file).put("url",token)
                .put("size",Math.max(0,r.optLong("size",0))).put("updated",safe(r.optString("updated",""),64)));
        }
        if(src.length()>0 && out.length()==0)throw new IOException();
        synchronized(this){
            if(generation!=request || !active.equals(base))throw new IOException();
            projects=next;approved="";
        }
        return new JSONObject().put("version",1).put("samples",out).toString().getBytes(StandardCharsets.UTF_8);
    }
    synchronized Project find(String token){return projects.get(token);}
    synchronized boolean approve(String token){
        if(!projects.containsKey(token))return false;
        approved=token;return true;
    }
    synchronized void revoke(){approved="";}
    Download open(String token)throws IOException{
        Project p;Transfer t;
        synchronized(this){
            p=projects.get(token);
            if(p==null || !token.equals(approved))throw new IOException();
            archive=t=new Transfer(token);
        }
        HttpsURLConnection c=null;
        try{
            c=get(p.url,30000,t);
            long n=c.getContentLengthLong();
            if(n>LIMIT || n==0)throw new IOException();
            BufferedInputStream in=new BufferedInputStream(c.getInputStream(),65536);
            in.mark(4);
            if(in.read()!='P' || in.read()!='K' || in.read()!=3 || in.read()!=4){in.close();throw new IOException();}
            in.reset();return new Download(in,c,n,t);
        }catch(IOException e){t.failed(e);if(c!=null)c.disconnect();throw e;}
    }
    static final class Download extends FilterInputStream {
        final long length;
        private final HttpsURLConnection connection;
        private final Transfer t;
        Download(InputStream input,HttpsURLConnection c,long n,Transfer tracker){
            super(input);connection=c;length=n;t=tracker;
        }
        private void count(int n)throws IOException{
            t.read(n);
            if(t.received>LIMIT)throw new IOException();
            if(n<0 || length>=0 && t.received==length)t.phase("done");
        }
        public int read()throws IOException{
            try{int b=in.read();count(b<0?-1:1);return b;}
            catch(IOException e){t.failed(e);close();throw e;}
        }
        public int read(byte[] data,int off,int len)throws IOException{
            try{int n=in.read(data,off,len);count(n);return n;}
            catch(IOException e){t.failed(e);close();throw e;}
        }
        public long skip(long n){return 0;}
        public void close()throws IOException{
            if("body".equals(t.phase))t.phase=length<0?"closed":"partial";
            t.socket=null;
            try{super.close();}finally{connection.disconnect();}
        }
    }
}
