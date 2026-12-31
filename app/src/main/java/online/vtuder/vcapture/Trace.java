package online.vtuder.vcapture;

import java.io.*;
import java.net.*;
import java.text.SimpleDateFormat;
import java.util.*;
import java.util.function.Consumer;
import javax.net.ssl.*;

/** Only generated labels and numeric data. Never append raw exception or remote text. */
final class Trace {
    static final class Fault extends IOException {
        private static final long serialVersionUID=1;
        Fault(String safeReason){super(safeReason);}
    }
    private static final Deque<String> rows=new ArrayDeque<>();
    private static Consumer<String> writer;
    private static String phase="配信準備";
    private static long start=System.nanoTime();
    static synchronized void attach(String saved,Consumer<String> save){
        if(writer!=null)return;
        writer=save;
        for(String row:saved.split("\n"))if(!row.isEmpty())rows.add(row);
    }
    static synchronized String snapshot(){return String.join("\n",rows);}
    static synchronized String latest(){
        StringBuilder b=new StringBuilder();
        for(String row:rows){
            if(row.contains("━━ V Capture Live "))b.setLength(0);
            if(b.length()>0)b.append('\n');
            b.append(row);
        }
        return b.toString();
    }
    static synchronized void clear(){rows.clear();persist();}
    private static void persist(){
        if(writer!=null)try{writer.accept(snapshot());}catch(RuntimeException ignored){}
    }
    static synchronized void begin(String mode){
        start=System.nanoTime();
        phase="入力確認";
        note("━━ V Capture Live 0.8.34  "+mode+" ━━");
    }
    static synchronized void step(String value){phase=value;note("▷ "+value);}
    static synchronized void note(String value){
        String time=new SimpleDateFormat("MM/dd HH:mm:ss.SSS",Locale.JAPAN).format(new Date());
        rows.add(time+"  +"+(System.nanoTime()-start)/1000000+"ms  "+value);
        while(rows.size()>160)rows.removeFirst();
        persist();
    }
    static String details(Throwable e){
        StringBuilder b=new StringBuilder();
        for(int i=0;i<5 && e!=null;i++,e=e.getCause()){
            if(i>0)b.append(" ← ");
            b.append(e.getClass().getSimpleName());
            String message=e.getMessage();
            if(message!=null)for(String token:new String[]{"ECONNREFUSED","ECONNRESET","ETIMEDOUT","ENETUNREACH","EHOSTUNREACH","EPIPE","EACCES","ENOENT","ENOSPC","ENETDOWN","EAI_AGAIN"})
                if(message.contains(token)){b.append(" ").append(token);break;}
            if(message!=null && message.matches("(?i)^prepare failed\\.?\\s*:\\s*status=0x[0-9a-f]{1,8}$"))
                b.append(" MediaPlayer ").append(message.substring(message.indexOf('=')+1));
            int count=0;
            for(StackTraceElement at:e.getStackTrace()){
                String type=at.getClassName();
                if(!type.startsWith("online.vtuder.vcapture."))continue;
                b.append("  ").append(type.substring(type.lastIndexOf('.')+1)).append(".").append(at.getMethodName()).append(":").append(at.getLineNumber());
                if(++count==2)break;
            }
        }
        return b.toString();
    }
    static synchronized String failure(Throwable e,String known){
        String hint=known;
        if(hint==null){
            if(e instanceof Fault)hint=e.getMessage();
            else if(e instanceof UnknownHostException)hint="ホスト名を解決できません。配信先とネット接続を確認してください。";
            else if(e instanceof SSLHandshakeException)hint="TLS 接続に失敗。証明書・サーバー名・端末時刻を確認してください。";
            else if(e instanceof SSLException)hint="TLS 通信エラー。RTMPS の対応とポートを確認してください。";
            else if(e instanceof SocketTimeoutException)hint="応答が制限時間内に届きませんでした。";
            else if(e instanceof ConnectException)hint="TCP 接続失敗。ポート番号とサーバーの待受状態を確認してください。";
            else if(e instanceof NoRouteToHostException)hint="サーバーまでの通信経路がありません。";
            else if(e instanceof SocketException)hint="通信が切れました。回線と接続先を確認してください。";
            else if(e instanceof SecurityException)hint="必要な権限を確認してください。";
            else if(e instanceof FileNotFoundException)hint="動画を再選択してください。ファイルを開けません。";
            else if(e instanceof EOFException)hint="読み取りの途中でデータが途切れました。";
            else if(phase.contains("動画")||phase.contains("MP4"))hint="動画を読み込めません。端末内の H.264 / AAC の MP4 でお試しください。";
            else if(phase.contains("音声")||phase.contains("マイク"))hint="入力音やマイクを個別にオフにしてお試しください。";
            else if(phase.contains("H.264")||phase.contains("GPU"))hint="エンコーダーを自動選択にし、解像度と fps を下げてお試しください。";
            else hint="処理に失敗しました。診断ログで詳細を確認してください。";
        }
        String summary=phase+" で失敗（"+e.getClass().getSimpleName()+"）\n"+hint;
        note("× "+phase+"  "+hint);
        note(details(e));
        return summary;
    }
}
