package online.vtuder.vcapture;

import android.os.SystemClock;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.view.*;
import android.widget.*;

/** Native sibling of the game/editor WebView. Never drawn into captured content. */
final class AvatarPad extends LinearLayout {
    static final String[] EDGES={"下","上","左","右"};
    static int edge(SharedPreferences p){
        int n=p.getInt("padEdge",0);return n>=0 && n<4?n:0;
    }
    static void choose(Activity host,Button label){
        SharedPreferences prefs=host.getSharedPreferences("avatar-controls",0);
        AlertDialog d=new AlertDialog.Builder(host).setTitle("アクションボタンの位置")
            .setSingleChoiceItems(EDGES,edge(prefs),(dlg,i)->{
                prefs.edit().putInt("padEdge",i).apply();label.setText("アクションボタンの位置　"+EDGES[i]+"　›");dlg.dismiss();
            }).setNegativeButton("戻る",null).create();
        d.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);d.show();
    }
    private final AvatarPanel panel;
    private final LinearLayout dock;
    final LinearLayout content;
    private final ScrollView scroll;
    private final Button foldKey;
    private int position=-1;
    private boolean collapsed;
    private final LinearLayout strip;
    private final Button expand;
    private final Button[] keys=new Button[10];
    private final Button palette;
    private boolean signs;
    private boolean controls=true;
    private int highlighted=-1;
    AvatarPad(AvatarPanel owner,LinearLayout column){
        super(owner.host);panel=owner;setGravity(Gravity.CENTER);setBackgroundColor(0xff101923);
        strip=new LinearLayout(owner.host);strip.setGravity(Gravity.CENTER);
        dock=new LinearLayout(owner.host);
        column.addView(dock,new LinearLayout.LayoutParams(-1,0,1));
        content=new LinearLayout(owner.host);content.setOrientation(VERTICAL);
        dock.addView(content);
        scroll=new ScrollView(owner.host);scroll.setFillViewport(true);
        String[] names={"動作止","手振り","両手","跳ぶ","足踏み","キック","ダンス","グー","チョキ","パー"};
        for(int i=1;i<=10;i++){
            int n=i%10;
            Button key=keys[n]=key(names[n],AvatarAction.LABEL[n],v->{panel.perform(n,false);flash(n);});
            key.setBackgroundColor(n==0?0xff482c36:0xff213b4d);
            key.setTextColor(n==0?0xffffb0a4:0xffbef5e9);
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,owner.dp(44),n==0?.82f:1);
            lp.setMargins(owner.dp(1),0,owner.dp(1),0);strip.addView(key,lp);
        }
        palette=key("手形","手形切替",v->{signs=!signs;refresh();});
        palette.setBackgroundColor(0xff365443);strip.addView(palette);
        foldKey=key("▼","動作ボタンをしまう",v->panel.fold(true));strip.addView(foldKey);
        expand=key("▲  アクション","動作ボタンを開く",v->panel.fold(false));
        refresh();
    }
    private void arrange(int pos,boolean small){
        if(position==pos && collapsed==small)return;
        position=pos;collapsed=small;
        boolean side=pos>=2,first=pos==1 || pos==2;
        if(getParent()==dock)dock.removeView(this);
        removeAllViews();scroll.removeAllViews();
        dock.setOrientation(side?HORIZONTAL:VERTICAL);
        content.setLayoutParams(side?new LinearLayout.LayoutParams(0,-1,1):new LinearLayout.LayoutParams(-1,0,1));
        strip.setOrientation(side?VERTICAL:HORIZONTAL);
        for(int i=0;i<keys.length;i++){
            int gap=panel.dp(1);
            LinearLayout.LayoutParams lp=side?new LinearLayout.LayoutParams(-1,panel.dp(40),1):
                new LinearLayout.LayoutParams(0,panel.dp(44),i==0?.88f:1);
            if(side)lp.setMargins(gap,gap,gap,gap);else lp.setMargins(gap,0,gap,0);
            keys[i].setLayoutParams(lp);
        }
        int tab=panel.dp(36);
        palette.setLayoutParams(side?new LinearLayout.LayoutParams(-1,panel.dp(42)):new LinearLayout.LayoutParams(panel.dp(38),panel.dp(44)));
        foldKey.setText(new String[]{"▼","▲","◀","▶"}[pos]);
        foldKey.setLayoutParams(side?new LinearLayout.LayoutParams(-1,tab):new LinearLayout.LayoutParams(tab,panel.dp(44)));
        expand.setText(new String[]{"▲  アクション","▼  アクション","動作 ▶","◀ 動作"}[pos]);
        if(small)addView(expand,-1,-1);
        else if(side){scroll.addView(strip,-1,-2);addView(scroll,-1,-1);}
        else addView(strip,-1,-1);
        int thickness=panel.dp(small?36:side?52:49);
        dock.addView(this,first?0:1,side?new LinearLayout.LayoutParams(thickness,-1):new LinearLayout.LayoutParams(-1,thickness));
    }
    private Button key(String title,String tip,View.OnClickListener cb){
        Button b=new Button(getContext());b.setText(title);b.setContentDescription(tip);b.setAllCaps(false);
        b.setMinWidth(0);b.setMinimumWidth(0);b.setPadding(0,0,0,0);b.setTextColor(0xffc6e8ff);b.setBackgroundColor(0xff1d2a40);
        b.setSingleLine();b.setAutoSizeTextTypeUniformWithConfiguration(9,13,1,android.util.TypedValue.COMPLEX_UNIT_SP);
        b.setOnClickListener(cb);PressHelp.bind(panel.host,b,tip);return b;
    }
    void controls(boolean on){controls=on;refresh();}
    void refresh(){
        AvatarRig rig=panel.model.rig;
        boolean visible=controls && panel.model.enabled && rig!=null && rig.action.supported;
        boolean hands=rig!=null && rig.action.hands;
        if(!hands)signs=false;
        palette.setVisibility(hands?VISIBLE:GONE);
        palette.setText(signs?"動作":"手形");
        for(int i=1;i<keys.length;i++)keys[i].setVisibility((i>6)==signs?VISIBLE:GONE);
        setVisibility(visible?VISIBLE:GONE);
        arrange(edge(panel.model.prefs),panel.folded);
        removeCallbacks(watch);
        if(visible && !panel.folded && isAttachedToWindow())watch.run();
    }
    private void flash(int n){
        if(highlighted==n)return;
        if(highlighted>0){
            keys[highlighted].setBackgroundColor(0xff213b4d);
            keys[highlighted].setTextColor(0xffbef5e9);
        }
        highlighted=n;
        if(n>0){keys[n].setBackgroundColor(0xff83ebcd);keys[n].setTextColor(0xff10211d);}
    }
    private final Runnable watch=new Runnable(){
        public void run(){
            AvatarRig rig=panel.model.rig;
            if(!panel.model.enabled || rig==null || !rig.action.supported){setVisibility(GONE);return;}
            String label=rig.action.label(SystemClock.elapsedRealtime());int at=0;
            for(int i=1;i<keys.length;i++)if(AvatarAction.LABEL[i].equals(label))at=i;
            flash(at);postDelayed(this,140);
        }
    };
    protected void onAttachedToWindow(){super.onAttachedToWindow();refresh();}
    protected void onDetachedFromWindow(){removeCallbacks(watch);super.onDetachedFromWindow();}
}
