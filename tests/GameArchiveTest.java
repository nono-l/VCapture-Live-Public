package online.vtuder.vcapture;
import java.nio.file.*;
import java.util.zip.*;
import java.io.*;

public final class GameArchiveTest {
    static byte[] zip(String... items)throws Exception{
        ByteArrayOutputStream buf=new ByteArrayOutputStream();
        try(ZipOutputStream out=new ZipOutputStream(buf)){
            for(int i=0;i<items.length;i+=2){
                out.putNextEntry(new ZipEntry(items[i]));out.write(items[i+1].getBytes("UTF-8"));out.closeEntry();
            }
        }
        return buf.toByteArray();
    }
    static void reject(File root,String... files)throws Exception{
        int n=GameArchive.list(root).size();
        try{GameArchive.install(new ByteArrayInputStream(zip(files)),root);throw new AssertionError();}
        catch(IOException expected){}
        assert GameArchive.list(root).size()==n;
        assert root.list().length==n;
    }
    public static void main(String[] files)throws Exception{
        File root=new File("build/game-test/installed");
        GameArchive.remove(root);root.mkdirs();
        reject(root,"../out.html","bad","index.html","HI");
        reject(root,"test.php","<?php echo 'no'; ?>");
        reject(root,"x/index.html","a","y/index.html","b");
        reject(root,"vc-game.json","{\"entry\":\"../x.html\"}","test.html","content");
        reject(root,"vc-game.json","{\"entry\":\"test.html\",\"ajax\":{\"test\":\"raw\"}}","test.html","content");
        reject(root,"game.html","content","a\\b.js","bad");
        reject(root,"game.html","content","%2e%2e/hi","bad");
        byte[] sample=zip("sample/vc-game.json","{\"title\":\"Test DB\",\"entry\":\"client/go.html\",\"ajax\":{\"save_best\":\"save\"}}","sample/client/go.html","<!doctype html><html><script>window.test=1;</script></html>","sample/main.php","<?php /* Plugin Name: Demo */");
        GameArchive db=GameArchive.install(new ByteArrayInputStream(sample),root);
        assert db.entry.equals("sample/client/go.html") && db.name.equals("Test DB") && db.actions.contains("save_best");
        assert !new File(db.dir,"sample/main.php").exists();
        for(String arg:files){
            try(InputStream in=new FileInputStream(arg)){GameArchive.install(in,root);}
        }
        assert GameArchive.list(root).size()==files.length+1;
        File assets=new File("app/src/main/assets");
        File zip=new File(assets,"Star-Relay-v1.0.0.zip");
        GameArchive builtin;
        try(InputStream in=new FileInputStream(zip)){builtin=GameArchive.installSample(in,root);}
        assert builtin.bundled() && !db.bundled() && builtin.name.contains("星つなぎ");
        assert builtin.actions.contains("star_save") && builtin.actions.contains("star_load");
        try(InputStream in=new FileInputStream(zip)){assert builtin.id.equals(GameArchive.installSample(in,root).id);}
        assert GameArchive.list(root).size()==files.length+2;
        GameArchive.remove(builtin.dir.getParentFile());
        try(InputStream in=new FileInputStream(zip)){assert !builtin.id.equals(GameArchive.installSample(in,root).id);}
        assert GameArchive.list(root).size()==files.length+2;
        System.out.println("PASS bundled sample add, deduplication, delete and reinstall");
        for(GameArchive g:GameArchive.list(root)){
            String hooks=Files.readString(new File(assets,"game-storage.js").toPath()).replace("__VC_ACTIONS__",g.actions)+"\n"+Files.readString(new File(assets,"game-audio.js").toPath());
            Path entry=new File(g.dir,g.entry).toPath();
            String content=GameArchive.inject(Files.readString(entry),hooks);
            assert content.contains("window.vcGameDB");
            Files.writeString(entry,content);
            System.out.println("PASS "+g.name+" | "+g.entry);
        }
        System.out.println("PASS file whitelist, invalid paths and manifest, ambiguous HTML, failed install cleanup, isolated origins, PHP excluded");
    }
}
