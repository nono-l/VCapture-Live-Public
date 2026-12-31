package online.vtuder.vcapture;

import android.app.Activity;
import android.graphics.Color;
import android.view.*;
import android.widget.*;

/** Only resizes the local monitor. The TextureView stays attached to its original parent. */
final class CastPreview extends FrameLayout {
    interface Layout {void resize(int mode);}
    static final int SMALL=0,LARGE=1,FULL=2;
    private final Activity host;
    private final Layout layout;
    private final boolean switching;
    private final TextView hint,sound;
    private final Button shrink,full;
    private Object selection;
    private int mode;
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    CastPreview(Activity a,TextureView texture,boolean multi,Layout onChange){
        super(a);host=a;layout=onChange;switching=multi;
        setBackgroundColor(Color.BLACK);addView(texture,-1,-1);
        hint=new TextView(a);hint.setText(multi?"拡大":"全画面");hint.setTextSize(11);
        hint.setTextColor(Color.WHITE);hint.setBackgroundColor(0xbb10151e);
        hint.setPadding(dp(6),dp(2),dp(6),dp(2));
        addView(hint,new LayoutParams(-2,-2,Gravity.BOTTOM|Gravity.END));
        sound=new TextView(a);sound.setTextSize(12);sound.setTextColor(Color.WHITE);
        sound.setBackgroundColor(0xaa10151e);sound.setGravity(Gravity.CENTER);
        sound.setMaxLines(2);sound.setIncludeFontPadding(false);
        LayoutParams p=new LayoutParams(-1,dp(42),Gravity.BOTTOM);
        p.setMargins(dp(83),0,dp(83),dp(6));addView(sound,p);
        shrink=chip("小窓",Gravity.START,SMALL);
        full=chip("全画面",Gravity.END,FULL);
        setOnClickListener(v->{
            if(selection!=null)setMode(mode==FULL?(switching?LARGE:SMALL):mode==LARGE||!switching?FULL:LARGE);
        });
        PressHelp.bind(a,this,"キャスト拡大");
        paint();
    }
    private Button chip(String label,int edge,int target){
        Button b=new Button(host);b.setText(label);b.setMinWidth(0);b.setMinimumWidth(0);
        b.setPadding(0,0,0,0);b.setTextSize(13);b.setTextColor(0xff8df4d6);
        b.setBackgroundColor(0xcc192932);b.setOnClickListener(v->setMode(target));
        PressHelp.bind(host,b,"キャスト拡大");
        LayoutParams p=new LayoutParams(dp(76),dp(42),Gravity.BOTTOM|edge);
        p.setMargins(dp(6),0,dp(6),dp(6));addView(b,p);return b;
    }
    // A pick is only passed here after approval AND video cutover. Respect a manual
    // choice until this source is replaced, including while the phone is rotated.
    void select(Object pick){
        if(selection==pick)return;
        selection=pick;
        int target=pick!=null && switching?LARGE:SMALL;
        if(mode==target)paint();else setMode(target);
    }
    boolean back(){
        if(mode==SMALL)return false;
        setMode(mode==FULL && switching?LARGE:SMALL);return true;
    }
    void sound(String value){if(mode==LARGE && !value.contentEquals(sound.getText()))sound.setText(value);}
    boolean expanded(){return mode!=SMALL;}
    private void setMode(int next){
        if(mode==next || (next!=SMALL && selection==null))return;
        mode=next;paint();layout.resize(mode);
        if(mode==FULL)Toast.makeText(host,"映像をタップすると戻ります",Toast.LENGTH_SHORT).show();
    }
    private void paint(){
        boolean enabled=selection!=null;
        setClickable(enabled);setLongClickable(enabled);setFocusable(enabled);
        setContentDescription(!enabled?"配信プレビュー":mode==FULL?"元の大きさに戻す":
            mode==SMALL && switching?"キャスト映像を拡大":"キャスト映像を全画面にする");
        hint.setVisibility(enabled && mode==SMALL?VISIBLE:GONE);
        sound.setVisibility(mode==LARGE?VISIBLE:GONE);
        shrink.setVisibility(mode==LARGE?VISIBLE:GONE);
        full.setVisibility(mode==LARGE?VISIBLE:GONE);
    }
}
