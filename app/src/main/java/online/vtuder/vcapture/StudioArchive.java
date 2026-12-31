package online.vtuder.vcapture;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.*;
import java.util.zip.*;
import org.json.JSONArray;

/** Extract just the editor modules. The host, bridge, dependency versions and HTML are APK-owned. */
final class StudioArchive {
    static final String BUNDLED="8.4.2";
    static final String MODULE="(?:vendor/)?[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,100}[.]js";
    static final String VERSION="[0-9]{1,4}(?:[.][0-9]{1,4}){2,3}";
    private static final String ROOT="vermilion-studio/assets/studio/";
    private static final Pattern DEP=Pattern.compile("(\\bfrom\\s*|\\bimport\\s*\\(\\s*)(['\"])(react-dom/client|react|htm|jszip|mediabunny|mp4-muxer|webm-muxer|ag-psd)\\2");
    private static final Pattern LOCAL=Pattern.compile("(?:\\bfrom\\s*|\\bimport\\s*\\(\\s*)['\"][.]/("+MODULE+")(?:[?][^'\"]*)?['\"]");
    static final class Invalid extends IOException {
        private static final long serialVersionUID=1L;
        Invalid(String s){super(s);}
    }
    static String readText(InputStream in,int limit)throws IOException{
        ByteArrayOutputStream b=new ByteArrayOutputStream();
        byte[] buf=new byte[16384];int n;
        while((n=in.read(buf))!=-1){
            if(b.size()+n>limit)throw new Invalid("更新ファイルが大きすぎます");
            b.write(buf,0,n);
        }
        return b.toString("UTF-8");
    }
    static String read(File f)throws IOException{
        try(InputStream in=new FileInputStream(f)){return readText(in,4096);}
    }
    static void write(File f,String s)throws IOException{
        try(FileOutputStream out=new FileOutputStream(f)){out.write(s.getBytes(StandardCharsets.UTF_8));}
    }
    private static String patch(String code,String rules)throws Exception{
        JSONArray list=new JSONArray(rules);
        for(int i=0;i<list.length();i++){
            JSONArray rule=list.getJSONArray(i);String from=rule.getString(0);
            int count=0,at=0;
            while((at=code.indexOf(from,at))>=0){at+=from.length();count++;}
            if(count<1 || (rule.getInt(2)>0 && count!=rule.getInt(2)))
                throw new Invalid("この版では配信連携の処理が変わっています。現在の版を維持します。");
            code=code.replace(from,rule.getString(1));
        }
        return code;
    }
    private static String imports(String code){
        Matcher m=DEP.matcher(code);
        StringBuffer out=new StringBuffer();
        while(m.find()){
            String name=m.group(3).equals("react-dom/client")?"client":m.group(3);
            m.appendReplacement(out,Matcher.quoteReplacement(m.group(1)+m.group(2)+"/runtime/"+name+".js"+m.group(2)));
        }
        m.appendTail(out);return out.toString();
    }
    static String extract(InputStream src,File dir,String rules)throws Exception{
        if(!dir.mkdir())throw new IOException();
        int total=0,items=0;
        String version=null;
        Set<String> found=new HashSet<>(),required=new HashSet<>(Arrays.asList("app.js","releaseNotes.js","renderer.js","exportRenderWorker.js","audio.js","projectArchive.js"));
        try(ZipInputStream zip=new ZipInputStream(new BufferedInputStream(src))){
            ZipEntry entry;
            byte[] buf=new byte[16384];
            while((entry=zip.getNextEntry())!=null){
                String path=entry.getName();
                if(++items>512 || path.length()>256 || path.startsWith("/") || path.contains("\\") || path.contains("../") || path.endsWith("/.."))
                    throw new Invalid("ZIP 内の構成が不正です");
                String name=path.startsWith(ROOT)?path.substring(ROOT.length()):"";
                if(!name.matches(MODULE)){
                    int n;while((n=zip.read(buf))!=-1){
                        if((total+=n)>32*1024*1024)throw new Invalid("展開サイズが上限を超えています");
                    }
                    continue;
                }
                if(!found.add(name) || found.size()>200)throw new Invalid("モジュールの数や名前が不正です");
                String code=readText(zip,3*1024*1024);
                if((total+=code.getBytes(StandardCharsets.UTF_8).length)>32*1024*1024)throw new Invalid("展開サイズが上限を超えています");
                if(name.equals("releaseNotes.js")){
                    Matcher ver=Pattern.compile("export\\s+const\\s+APP_VERSION\\s*=\\s*['\"]("+VERSION+")['\"]").matcher(code);
                    if(ver.find())version=ver.group(1);
                }
                if(name.equals("app.js"))code=patch(code,rules);
                Matcher rel=LOCAL.matcher(code);
                while(rel.find())required.add(rel.group(1));
                File target=new File(dir,name);
                if(name.startsWith("vendor/"))target.getParentFile().mkdirs();
                write(target,imports(code));
            }
        }
        if(version==null || !found.containsAll(required))
            throw new Invalid("対応する V-ST-wp のプラグイン ZIP を選んでください。プロジェクト ZIP は「読込」で開けます。");
        write(new File(dir,"version"),version);return version;
    }
    static String shell(String template,String version){
        return template.replace("src=\"app.js\"","src=\"engine/app.js\"").replace("STUDIO "+BUNDLED+" を","STUDIO "+version+" を");
    }
}
