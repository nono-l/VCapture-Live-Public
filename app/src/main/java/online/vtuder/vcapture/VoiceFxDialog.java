package online.vtuder.vcapture;

import android.app.*;
import android.content.Context;
import android.view.View;
import android.widget.*;
import java.util.*;
import static online.vtuder.vcapture.VoiceSettings.*;

/** Voice effector controls. Changes are saved and reach a running broadcast immediately. */
final class VoiceFxDialog {
    private static final int TEXT=0xfff4f7ff,SUB=0xffa9bac6,MINT=0xff86f4cc,ON=0xff23483e,OFF=0xff262b36;
    private final Activity host;
    private final LinearLayout form,detail;
    private final Button[] chains=new Button[CHAINS.length],tones=new Button[TONES.length];
    private final List<Runnable> sync=new ArrayList<>();
    private final TextView state,chainNote,roomNote;
    private final Button learn,forget;
    private final CheckBox enabled;
    private VoiceSettings value;
    private VoiceFx studying;
    private boolean updating;

    static VoiceSettings load(Context c){return VoiceSettings.decode(c.getSharedPreferences("voice-effects",Context.MODE_PRIVATE).getString("value",""));}
    static String label(Context c){
        VoiceSettings v=load(c);
        return "声のエフェクト　"+(v.on?CHAINS[v.chain]+" ／ "+TONES[v.tone]:"オフ")+"　›";
    }
    private static VoiceFx live(){Broadcast b=Broadcast.active;return b==null || b.done?null:b.mix.effects;}
    private void change(VoiceSettings next){
        value=next;host.getSharedPreferences("voice-effects",Context.MODE_PRIVATE).edit().putString("value",next.encode()).apply();
        VoiceFx fx=live();if(fx!=null)fx.set(next);
        refresh();
    }
    private int dp(int n){return Math.round(host.getResources().getDisplayMetrics().density*n);}
    private TextView text(LinearLayout parent,String s,int size,int color,int top){
        TextView v=new TextView(host);v.setText(s);v.setTextSize(size);v.setTextColor(color);v.setPadding(0,dp(top),0,dp(3));
        parent.addView(v,-1,-2);return v;
    }
    private Button button(LinearLayout row,String s,Runnable tap){
        Button b=new Button(host);b.setText(s);b.setAllCaps(false);b.setTextColor(TEXT);b.setBackgroundColor(OFF);b.setPadding(0,0,0,0);b.setMinWidth(0);b.setMinimumWidth(0);
        b.setMaxLines(1);b.setAutoSizeTextTypeUniformWithConfiguration(9,13,1,android.util.TypedValue.COMPLEX_UNIT_SP);
        b.setOnClickListener(v->tap.run());
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,dp(46),1);p.setMargins(dp(2),dp(2),dp(2),dp(2));row.addView(b,p);return b;
    }
    private LinearLayout row(){LinearLayout r=new LinearLayout(host);form.addView(r,-1,-2);return r;}
    private void slider(LinearLayout parent,int key,String name,float step,String unit,String off){
        TextView label=text(parent,"",13,SUB,8);SeekBar bar=new SeekBar(host);
        float low=min(key),scale=unit.equals("%")?100:1;
        bar.setMax(Math.round((max(key)-low)/step));bar.setContentDescription(name);parent.addView(bar,-1,dp(38));
        sync.add(()->{
            float v=value.get(key);
            if(!bar.isPressed())bar.setProgress(Math.round((v-low)/step));
            String number=String.format(Locale.ROOT,step*scale<1?"%.1f":"%.0f",v*scale);
            label.setText(name+"　"+(off!=null && v<=low?off:number+" "+unit));
        });
        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            public void onProgressChanged(SeekBar b,int n,boolean user){if(user && !updating)change(value.with(key,Math.round((low+n*step)*1000)/1000f));}
            public void onStartTrackingTouch(SeekBar b){}
            public void onStopTrackingTouch(SeekBar b){}
        });
    }
    VoiceFxDialog(Activity activity,Runnable closed){
        host=activity;value=load(host);
        ScrollView scroll=new ScrollView(host);scroll.setBackgroundColor(0xff101216);
        form=new LinearLayout(host);form.setOrientation(LinearLayout.VERTICAL);form.setPadding(dp(18),dp(10),dp(18),dp(16));scroll.addView(form);
        enabled=new CheckBox(host);enabled.setText("解説マイクにエフェクトをかける");enabled.setTextColor(TEXT);enabled.setTextSize(15);form.addView(enabled,-1,dp(48));
        enabled.setOnCheckedChangeListener((b,on)->{if(!updating)change(value.enabled(on));});
        state=text(form,"",12,MINT,0);
        text(form,"用途",15,TEXT,12);
        LinearLayout line=row();
        for(int i=0;i<CHAINS.length;i++){int id=i;chains[i]=button(line,CHAINS[i],()->change(value.chain(id).enabled(true)));}
        chainNote=text(form,"",12,SUB,2);
        text(form,"声の雰囲気",15,TEXT,12);
        for(int i=0;i<TONES.length;i++){
            if(i%3==0)line=row();
            int id=i;tones[i]=button(line,TONES[i],()->change(value.tone(id).enabled(true)));
        }
        slider(form,PITCH,"声の高さ",.1f,"半音",null);
        slider(form,FORMANT,"明るさ（フォルマント風EQ）",.5f,"dB",null);
        slider(form,REVERB,"リバーブ",.01f,"%","なし");
        slider(form,GAIN,"エフェクト前の音量",.05f,"%",null);
        text(form,"部屋やテレビの音を引く",15,TEXT,16);
        line=row();
        learn=button(line,"部屋を覚える（3秒）",this::study);
        forget=button(line,"忘れる",()->change(value.learned(null,0)));
        roomNote=text(form,"",12,SUB,2);
        slider(form,ROOM,"引く量",.01f,"%","なし");
        detail=new LinearLayout(host);detail.setOrientation(LinearLayout.VERTICAL);detail.setVisibility(View.GONE);
        button(row(),"細かく調整　▾",()->detail.setVisibility(detail.getVisibility()==View.GONE?View.VISIBLE:View.GONE));
        form.addView(detail,-1,-2);
        slider(detail,GATE,"ノイズゲート：これより小さい音を閉じる",1,"dB","オフ");
        slider(detail,GATE_HOLD,"ゲート：開けておく時間",5,"ms",null);
        slider(detail,GATE_FLOOR,"ゲート：閉じても残す量",.01f,"%",null);
        slider(detail,NOISE,"ノイズ抑制の強さ",.01f,"%","オフ");
        slider(detail,LOW,"EQ 低音",.5f,"dB",null);
        slider(detail,MID,"EQ 中音",.5f,"dB",null);
        slider(detail,HIGH,"EQ 高音",.5f,"dB",null);
        slider(detail,COMP,"コンプ：この大きさから抑える",1,"dB",null);
        slider(detail,COMP_RATIO,"コンプ：抑える強さ（1でオフ）",.1f,": 1",null);
        slider(detail,COMP_MAKEUP,"コンプ：抑えた後に持ち上げる",.5f,"dB",null);
        slider(detail,LIFT,"小さい声を持ち上げる",.01f,"%","オフ");
        slider(detail,CEILING,"リミッターの上限（0でオフ）",.1f,"dB",null);
        text(form,"効果がかかるのは解説マイクの声だけで、作品や動画の音は変わりません。端末からは鳴らないため、配信先か「Wi-Fi テスト」で聞いて確認してください。",12,SUB,12);
        refresh();
        AlertDialog dialog=new AlertDialog.Builder(host).setTitle("声のエフェクト").setView(scroll).setPositiveButton("閉じる",null).create();
        Runnable poll=new Runnable(){public void run(){if(dialog.isShowing()){progress();form.postDelayed(this,200);}}};
        dialog.setOnDismissListener(d->{if(studying!=null)studying.cancelLearning();studying=null;if(closed!=null)closed.run();});
        dialog.show();form.post(poll);
    }
    private void study(){
        VoiceFx fx=live();Broadcast b=Broadcast.active;
        if(fx==null || !b.mix.mic.sending() || b.mix.voice==0){
            Toast.makeText(host,"配信かリハーサルを始め、マイクをオンにしてから押してください",Toast.LENGTH_LONG).show();return;
        }
        fx.learn();studying=fx;progress();
    }
    private void progress(){
        if(studying!=null){
            if(studying!=live()){studying.cancelLearning();studying=null;Toast.makeText(host,"配信が終わったため中断しました",Toast.LENGTH_LONG).show();}
            else if(!studying.learning()){
                float[] result=studying.takeLearned();int rate=studying.learnedRate();studying=null;
                if(result==null)Toast.makeText(host,"音が届いていません。マイクを確認してもう一度お試しください",Toast.LENGTH_LONG).show();
                else change(value.learned(result,rate));
            }
        }
        learn.setEnabled(studying==null);
        learn.setText(studying==null?"部屋を覚える（3秒）":"話さずに待つ "+Math.round(studying.progress()*100)+"%");
        Broadcast b=Broadcast.active;
        state.setText(!value.on?"オフ：マイクの音をそのまま送ります":b==null || b.done?"次の配信から使います":
            b.mix.mic.sending()?"配信中の声に反映しています":"マイクをオンにすると反映します");
    }
    private void refresh(){
        updating=true;
        enabled.setChecked(value.on);
        for(int i=0;i<chains.length;i++)mark(chains[i],i==value.chain);
        for(int i=0;i<tones.length;i++)mark(tones[i],i==value.tone);
        chainNote.setText(CHAIN_NOTES[value.chain]);
        roomNote.setText(value.hasRoom()?"記憶済み。ファンやテレビなど、鳴り続ける音を弱めます。上げすぎると声も薄くなります。":
            "配信かリハーサル中に、話さず部屋の音だけを3秒聞かせます。");
        forget.setEnabled(value.hasRoom());
        for(Runnable r:sync)r.run();
        updating=false;
        if(studying==null)progress();
    }
    private void mark(Button b,boolean selected){
        b.setBackgroundColor(selected && value.on?ON:OFF);b.setTextColor(selected?MINT:TEXT);b.setSelected(selected);
    }
}
