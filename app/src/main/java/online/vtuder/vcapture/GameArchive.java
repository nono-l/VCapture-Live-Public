package online.vtuder.vcapture;

import java.io.*;
import java.util.*;
import java.util.regex.*;
import java.util.zip.*;
import org.json.JSONObject;

/** Local, static game packages. PHP supplies a label only and is never installed or interpreted. */
final class GameArchive {
    static final long MAX=128L<<20;
    static final int MAX_FILES=2048;
    final String id,name,entry,actions;
    final File dir;
    GameArchive(File folder)throws IOException{
        dir=new File(folder,"www");id=folder.getName();
        try{
            JSONObject meta=new JSONObject(text(new File(folder,"info.json"),8192));
            actions=meta.optString("ajax","{}");name=meta.getString("title");entry=meta.getString("entry");
            if(!id.matches("[a-f0-9]{32}") || !safe(entry) || !new File(dir,entry).isFile())throw new IOException();
        }catch(Exception e){throw new IOException("ゲーム情報を開けません");}
    }
    static ArrayList<GameArchive> list(File root){
        ArrayList<GameArchive> all=new ArrayList<>();
        File[] files=root.listFiles();
        if(files!=null)for(File f:files)if(f.getName().matches("[a-f0-9]{32}"))
            try{all.add(new GameArchive(f));}catch(IOException ignored){}
        all.sort((a,b)->Long.compare(b.dir.getParentFile().lastModified(),a.dir.getParentFile().lastModified()));
        return all;
    }
    static boolean safe(String path){
        if(path==null || path.isEmpty() || path.length()>350 || path.matches("(?s).*[\\\\:\\p{Cc}?#%].*"))return false;
        String[] parts=path.split("/",-1);
        if(parts.length>16)return false;
        for(String part:parts)if(part.isEmpty() || part.equals("..") || part.equals(".") || part.length()>150)return false;
        return true;
    }
    static String inject(String html,String audio){
        Matcher first=Pattern.compile("(?i)<script\\b").matcher(html);
        if(!first.find())return html;
        return html.substring(0,first.start())+"<script>"+audio+"</script>"+html.substring(first.start());
    }
    static String mime(String path){
        String ext=path.substring(path.lastIndexOf('.')+1).toLowerCase(Locale.ROOT);
        switch(ext){
            case "html":case "htm":return "text/html";
            case "mjs":case "js":return "text/javascript";
            case "css":return "text/css";
            case "txt":return "text/plain";
            case "json":return "application/json";
            case "webp":case "png":case "gif":case "avif":return "image/"+ext;
            case "jpg":case "jpeg":return "image/jpeg";
            case "svg":return "image/svg+xml";
            case "mp3":return "audio/mpeg";
            case "ogg":case "wav":case "flac":case "aac":return "audio/"+ext;
            case "m4a":return "audio/mp4";
            case "mp4":case "webm":return "video/"+ext;
            case "woff":case "woff2":case "ttf":case "otf":return "font/"+ext;
            case "bin":case "data":return "application/octet-stream";
            default:return null;
        }
    }
    private static String text(File file,int limit)throws IOException{
        try(InputStream in=new FileInputStream(file)){return StudioArchive.readText(in,limit);}
    }
    private static void write(File file,String value)throws IOException{
        try(OutputStream out=new FileOutputStream(file)){out.write(value.getBytes("UTF-8"));}
    }
    static void remove(File f){
        File[] files=f.listFiles();if(files!=null)for(File child:files)remove(child);f.delete();
    }
    private static String title(String s){
        s=s.replaceAll("[\\p{Cc}\\u202a-\\u202e\\u2066-\\u2069]"," ").trim();
        return s.substring(0,Math.min(80,s.length()));
    }
    private static String choose(Map<String,File> pages)throws IOException{
        String winner=null;int best=10000;boolean tie=false;
        for(String path:pages.keySet()){
            String base=path.substring(path.lastIndexOf('/')+1).toLowerCase(Locale.ROOT);
            int priority=base.equals("game.html")?0:base.equals("index.html")?1:base.equals("play.html")?2:3;
            if(priority==3 && pages.size()>1)continue;
            int rank=100*priority+path.split("/").length;
            if(rank<best){winner=path;best=rank;tie=false;}else if(rank==best)tie=true;
        }
        if(tie)throw new IOException("起動ページが複数あります。vc-game.json で entry を指定してください");
        return winner;
    }
    boolean bundled(){return new File(dir.getParentFile(),"star-relay.sample").isFile();}
    static GameArchive install(InputStream input,File root)throws IOException{
        return install(input,root,false);
    }
    static GameArchive installSample(InputStream input,File root)throws IOException{
        for(GameArchive game:list(root))if(game.bundled())return game;
        return install(input,root,true);
    }
    private static GameArchive install(InputStream input,File root,boolean sample)throws IOException{
        if(input==null || !root.isDirectory() && !root.mkdirs())throw new IOException("保存先を開けません");
        String id=UUID.randomUUID().toString().replace("-","");
        File temp=new File(root,".part-"+id),folder=new File(root,id),web=new File(temp,"www");
        if(!web.mkdirs())throw new IOException("保存先を作れません");
        boolean installed=false;
        try(ZipInputStream in=new ZipInputStream(new BufferedInputStream(input))){
            LinkedHashMap<String,File> pages=new LinkedHashMap<>();
            HashSet<String> paths=new HashSet<>();
            String label="",surge=null,manifest=null;
            Pattern header=Pattern.compile("(?im)^[ \\t/*#]*Plugin Name:[ \\t]*([^\\r\\n]{1,180})");
            long size=0;int count=0;
            byte[] buf=new byte[32768];
            for(ZipEntry e;(e=in.getNextEntry())!=null;){
                if(++count>MAX_FILES)throw new IOException("ZIPは2048項目までです");
                String path=e.getName();
                if(e.isDirectory())path=path.substring(0,path.length()-1);
                if(!safe(path) || !paths.add(path))throw new IOException("ZIP内のパスが不正か重複しています");
                boolean keep=!e.isDirectory() && !path.startsWith("__MACOSX/") && !path.contains("/.") &&
                    !path.startsWith(".") && mime(path)!=null;
                boolean php=path.toLowerCase(Locale.ROOT).endsWith(".php") && !path.startsWith("__MACOSX/");
                File file=new File(web,path);
                if(keep && !file.getParentFile().isDirectory() && !file.getParentFile().mkdirs())throw new IOException("ゲーム素材を保存できません");
                ByteArrayOutputStream prefix=php?new ByteArrayOutputStream():null;
                try(OutputStream out=keep?new BufferedOutputStream(new FileOutputStream(file)):null){
                    int n;
                    while((n=in.read(buf))!=-1){
                        size+=n;
                        if(size>MAX)throw new IOException("展開後のサイズが128 MiBを超えています");
                        if(keep)out.write(buf,0,n);
                        if(php && prefix.size()<65536)prefix.write(buf,0,Math.min(n,65536-prefix.size()));
                    }
                }
                if(php){
                    String code=prefix.toString("UTF-8");
                    Matcher match=header.matcher(code);
                    if(match.find()){
                        if(label.isEmpty())label=title(match.group(1));
                        if(code.contains("surge-bridge") && code.contains("data-stages") && code.contains("game.js"))
                            surge=path.substring(0,path.lastIndexOf('/')+1);
                    }
                }
                if(!keep)continue;
                if("text/html".equals(mime(path)))pages.put(path,file);
                if(path.equals("vc-game.json") || path.endsWith("/vc-game.json")){
                    if(manifest!=null)throw new IOException("vc-game.json が複数あります");
                    manifest=path;
                }
            }
            String entry;JSONObject actions=new JSONObject();
            if(manifest!=null){
                try{
                    JSONObject info=new JSONObject(text(new File(web,manifest),16384));
                    entry=manifest.substring(0,manifest.lastIndexOf('/')+1)+info.getString("entry");
                    label=title(info.optString("title",label));
                    JSONObject aliases=info.optJSONObject("ajax");
                    if(aliases!=null){
                        if(aliases.length()>16)throw new IOException();
                        Iterator<?> names=aliases.keys();
                        while(names.hasNext()){
                            String key=(String)names.next(),op=aliases.getString(key);
                            if(!key.matches("[a-zA-Z0-9_-]{1,64}") || !op.matches("save|load|delete"))throw new IOException();
                            actions.put(key,op);
                        }
                    }
                    if(!safe(entry) || !pages.containsKey(entry))throw new IOException();
                }catch(Exception err){throw new IOException("vc-game.json の entry または ajax の設定が不正です");}
            }else if(surge!=null && new File(web,surge+"game.js").isFile()){
                entry=surge+"vc-surge.html";
                write(new File(web,entry),"<!doctype html><html lang=ja><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><style>body{margin:0;background:#07172b}</style></head><body><div class='surge-bridge' data-stages='[]'></div><script src='game.js'></script></body></html>");
            }else entry=choose(pages);
            if(entry==null)throw new IOException("ゲーム用のHTMLが見つかりません。WordPressやPHPの実行が必要な形式は非対応です");
            if(new File(web,entry).length()>8*1024*1024 || new File(web,entry).length()==0)throw new IOException("起動用HTMLは8 MiB以内にしてください");
            if(label.isEmpty()){
                Matcher m=Pattern.compile("(?is)<title[^>]*>([^<]{1,180})</title>").matcher(text(new File(web,entry),8388608));
                if(m.find())label=title(m.group(1));
            }
            if(label.isEmpty())label=title(entry.split("/")[0]);
            try{write(new File(temp,"info.json"),new JSONObject().put("title",label).put("entry",entry).put("ajax",actions.toString()).toString());}
            catch(org.json.JSONException e){throw new IOException("ゲーム名を保存できません");}
            if(sample)write(new File(temp,"star-relay.sample"),"1");
            if(!temp.renameTo(folder))throw new IOException("ゲームを追加できません");
            GameArchive result=new GameArchive(folder);installed=true;return result;
        }catch(IllegalArgumentException|ZipException e){throw new IOException("対応するZIPファイルを選んでください");}
        finally{if(!installed){remove(temp);remove(folder);}}
    }
}
