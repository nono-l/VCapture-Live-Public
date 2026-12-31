package online.vtuder.vcapture;
import android.app.*;
import android.graphics.Color;
import android.view.*;
import android.webkit.WebView;
import android.widget.*;
import java.io.*;
import java.util.Locale;
import org.json.JSONTokener;

/** One explicit selection at a time. No page or field values are returned to the app. */
final class PortalLayout {
    private final Activity host;
    private final WebView page;
    private final PortalDesk desk;
    private final TextView hint;
    private final Button pick,undo,front,poll,liveFront,wide;
    private final Runnable paint;
    private String script;
    private boolean armed,disposed;
    private int manualMode;
    private AlertDialog confirm;
    private int version,count;
    PortalLayout(Activity a,PortalDesk frame,WebView web,TextView info,Button select,Button restore,Button obs,Button survey,Button live,Button pc,Runnable redraw){
        host=a;desk=frame;page=web;hint=info;pick=select;undo=restore;front=obs;poll=survey;liveFront=live;wide=pc;paint=redraw;
        pick.setOnClickListener(v->arm(0));
        poll.setOnClickListener(v->{cancel();run("poll",0,0);});
        poll.setOnLongClickListener(v->{arm(2);return true;});
        undo.setOnClickListener(v->{cancel();run("undo",0,0);});
        undo.setOnLongClickListener(v->{
            cancel();
            new AlertDialog.Builder(host).setMessage("隠した部分をすべて戻し、前面に出した窓も元の位置に戻しますか？")
              .setNegativeButton("キャンセル",null).setPositiveButton("すべて戻す",(d,i)->run("reset",0,0)).show();
            return true;
        });
        liveFront.setOnClickListener(v->{cancel();run("live",0,0);});
        liveFront.setOnLongClickListener(v->{arm(3);return true;});
        front.setOnClickListener(v->{cancel();run("front",0,0);});
        wide.setOnClickListener(v->{
            cancel();desk.toggle();wide.setText(desk.wide()?"通常幅":"PC全体");
            if(desk.wide())toast("2本指で拡大・移動できます。1本指でページを操作します。");
        });
        try(InputStream in=host.getAssets().open("showroom-layout.js");ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buf=new byte[4096];int n;while((n=in.read(buf))!=-1)out.write(buf,0,n);
            script=out.toString("UTF-8");
        }catch(IOException ignored){}
        reset();
    }
    private void arm(int mode){
        if(armed){cancel();return;}
        cancel();
        if(!ShowroomPolicy.page(page.getUrl())){toast("公式ページの読み込みをお待ちください");return;}
        manualMode=mode;armed=true;pick.setText("選択中止");pick.setBackgroundColor(0xff88521c);
        hint.setText(mode==3?"配信ボタンの見える部分を長押し → 枠を確認 → 「前面へ」":mode==2?"投票欄の見える部分を長押し → 枠を確認 → 「前面へ」":"邪魔な部分を長押し → オレンジ枠を確認 → 「隠す」");
        desk.pick((x,y)->{if(armed){disarm();run(manualMode==3?"pickLive":"pick",x,y);}});
    }
    private void buttons(int current){
        front.setText(current==1?"位置戻す":"OBS前面");
        poll.setText(current==2?"アンケート\n戻す":"アンケート\n前面");
        poll.setContentDescription(current==2?"アンケートを元の位置に戻す":"投票テロップを選択して最前面に表示。長押しで手動選択");
        liveFront.setText(current==3?"配信ボタン\n戻す":"配信ボタン\n前面");
        liveFront.setContentDescription(current==3?"配信ボタンを元の位置に戻す":"公式の配信ボタンを前面に表示。開始や終了は行いません。長押しで手動選択");
        liveFront.setBackgroundColor(current==3?0xff136450:0xff23313e);
        front.setBackgroundColor(current==1?0xff136450:0xff23313e);
        poll.setBackgroundColor(current==2?0xff136450:0xff23313e);
    }
    boolean armed(){return armed;}
    private void toast(String s){Toast.makeText(host,s,Toast.LENGTH_SHORT).show();}
    private void disarm(){
        armed=false;desk.pick(null);pick.setText("長押し整理");pick.setBackgroundColor(0xff234a44);paint.run();
    }
    private void closeBox(){
        if(confirm!=null){confirm.setOnCancelListener(null);confirm.dismiss();confirm=null;}
    }
    void cancel(){
        if(armed)disarm();
        if(confirm!=null){closeBox();run("cancel",0,0);}
    }
    void reset(){
        version++;closeBox();disarm();count=0;undo.setText("戻す 0/8");buttons(0);
        wide.setText(desk.wide()?"通常幅":"PC全体");
    }
    void dispose(){disposed=true;version++;desk.pick(null);closeBox();}
    private void run(String op,float x,float y){
        if(disposed || script==null || !ShowroomPolicy.page(page.getUrl()))return;
        int id=version;
        String expr=String.format(Locale.US,"%s('%s',%.7f,%.7f)",script,op,x,y);
        page.evaluateJavascript(expr,raw->{
            if(disposed || id!=version || host.isFinishing() || host.isDestroyed())return;
            try{
                Object value=new JSONTokener(raw).nextValue();
                if(value instanceof String){
                    String result=(String)value;
                    if(result.matches("select:[0-9]{1,4}:[0-9]{1,4}:(top|bottom):(DIV|SPAN|SECTION|ASIDE|ARTICLE|P|LI|UL|OL|FIGURE|IMG|BUTTON|A|INPUT)")){
                        String[] p=result.split(":");question(Integer.parseInt(p[1]),Integer.parseInt(p[2]),p[3].equals("top"),p[4]);return;
                    }
                    if(result.matches("ok:[0-8]:[0123]")){
                        count=result.charAt(3)-'0';
                        undo.setText("戻す "+count+"/8");buttons(result.charAt(5)-'0');
                        if(!result.endsWith(":0") && ("poll".equals(op) || "front".equals(op) || "raisePoll".equals(op) || "live".equals(op) || "raiseLive".equals(op)))desk.showFront();
                        if("hide".equals(op))toast("隠しました　"+count+"/8　「戻す」長押しで全復元");
                        return;
                    }
                    closeBox();
                    if("empty".equals(result)){count=0;undo.setText("戻す 0/8");toast("隠している部分はありません");return;}
                    if("limit".equals(result)){toast("上限は8枚です。「戻す」で1枚戻せます");return;}
                    if("notfound".equals(result)){toast("live".equals(op)?"配信ボタンが見つかりません。公式の配信画面で「配信ボタン前面」を長押しして手動選択できます":"poll".equals(op)?"投票欄を開いて再度押すか、アンケート前面を長押しして手動選択してください":"OBS欄を見つけられません。「長押し整理」で手前の窓を隠せます");return;}
                    if("moved".equals(result)){toast("枠の位置が変わりました。もう一度選んでください");return;}
                }
            }catch(Exception ignored){}
            closeBox();toast("選択できません。別の位置か「PC全体」を試してください");
        });
    }
    private void question(int index,int total,boolean atTop,String tag){
        closeBox();
        LinearLayout row=new LinearLayout(host);row.setGravity(Gravity.CENTER);
        Button smaller=button("内側へ",row,"inner",index>1);
        TextView counter=new TextView(host);counter.setText("  "+index+" / "+total+"  ");counter.setTextColor(Color.WHITE);row.addView(counter);
        button("外側へ",row,"outer",index<total);
        smaller.setContentDescription("小さい範囲に戻す");
        confirm=new AlertDialog.Builder(host).setTitle((manualMode!=0?"この範囲を前面に出しますか？":"オレンジ枠を隠しますか？")+"（"+tag+"）")
            .setView(row).setNegativeButton("キャンセル",(d,i)->cancel())
            .setPositiveButton(manualMode!=0?"前面へ":"隠す",(d,i)->{closeBox();run(manualMode==3?"raiseLive":manualMode==2?"raisePoll":"hide",0,0);}).create();
        confirm.setOnCancelListener(d->cancel());
        Window w=confirm.getWindow();w.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        w.setGravity(atTop?Gravity.TOP:Gravity.BOTTOM);w.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        confirm.show();w.setDimAmount(0);
    }
    private Button button(String label,LinearLayout row,String op,boolean enabled){
        Button b=new Button(host);b.setText(label);b.setEnabled(enabled);b.setOnClickListener(v->run(op,0,0));
        row.addView(b);return b;
    }
}
