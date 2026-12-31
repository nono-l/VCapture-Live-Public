package online.vtuder.vcapture;

import android.Manifest;
import android.app.*;
import android.content.pm.PackageManager;
import android.graphics.drawable.GradientDrawable;
import android.text.InputFilter;
import android.view.*;
import android.widget.*;
import java.util.*;
import org.json.*;

/** Full-screen effector. A dialog, so opening it does not stop a broadcast which belongs to the screen behind. */
final class FxDialog {
    private static final int TEXT=0xfff4f7ff,SUB=0xffa9bac6,MINT=0xff86f4cc,AMBER=0xffffcd83,ON=0xff23483e,OFF=0xff262b36,BACK=0xff101216;
    private final Activity host;
    private final FxRig rig;
    private final Dialog dialog;
    private final LinearLayout page,list;
    private final Button power,compare,add;
    private final TextView state,meter,count;
    private final Button[] inputs=new Button[3],channels=new Button[3],outputs=new Button[3];
    private final Object key=new Object();
    private FxChain other;
    private boolean waiting;

    private int dp(int n){return Math.round(host.getResources().getDisplayMetrics().density*n);}
    private GradientDrawable bg(int color){GradientDrawable g=new GradientDrawable();g.setColor(color);g.setCornerRadius(dp(9));return g;}
    private TextView text(LinearLayout parent,String s,int size,int color,int top){
        TextView v=new TextView(host);v.setText(s);v.setTextSize(size);v.setTextColor(color);v.setPadding(0,dp(top),0,dp(4));parent.addView(v,-1,-2);return v;
    }
    private LinearLayout row(LinearLayout parent){LinearLayout r=new LinearLayout(host);r.setGravity(Gravity.CENTER_VERTICAL);parent.addView(r,-1,-2);return r;}
    /** Width 0 shares the row. */
    private Button button(LinearLayout row,String s,int width,Runnable tap){
        Button b=new Button(host);b.setText(s);b.setAllCaps(false);b.setTextColor(TEXT);b.setBackground(bg(OFF));b.setStateListAnimator(null);
        b.setPadding(dp(3),0,dp(3),0);b.setMinWidth(0);b.setMinimumWidth(0);b.setMaxLines(1);b.setAutoSizeTextTypeUniformWithConfiguration(9,14,1,android.util.TypedValue.COMPLEX_UNIT_SP);
        b.setOnClickListener(v->tap.run());
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(width==0?0:dp(width),dp(46),width==0?1:0);p.setMargins(dp(2),dp(3),dp(2),dp(3));row.addView(b,p);return b;
    }
    private CheckBox check(String s,boolean value,java.util.function.Consumer<Boolean> change){
        CheckBox c=new CheckBox(host);c.setText(s);c.setTextColor(TEXT);c.setTextSize(14);c.setChecked(value);page.addView(c,-1,dp(44));c.setOnCheckedChangeListener((b,v)->change.accept(v));return c;
    }
    private void mark(Button b,boolean on){b.setBackground(bg(on?ON:OFF));b.setTextColor(on?MINT:TEXT);b.setSelected(on);}
    private void toast(String s){Toast.makeText(host,s,Toast.LENGTH_LONG).show();}
    private void device(){rig.save();rig.restart();refresh();}

    FxDialog(Activity activity){
        host=activity;rig=FxRig.get(host);
        dialog=new Dialog(host,android.R.style.Theme_Material_NoActionBar);
        // Leaving the app without a broadcast releases the microphone.
        LinearLayout root=new LinearLayout(host){
            protected void onWindowVisibilityChanged(int v){super.onWindowVisibilityChanged(v);if(v==VISIBLE)begin();else rig.release(key);}
            protected void onDetachedFromWindow(){rig.release(key);super.onDetachedFromWindow();}
        };
        root.setOrientation(LinearLayout.VERTICAL);root.setBackgroundColor(BACK);root.setFitsSystemWindows(true);
        LinearLayout top=new LinearLayout(host);top.setGravity(Gravity.CENTER_VERTICAL);top.setPadding(dp(10),dp(4),dp(10),dp(4));root.addView(top,-1,-2);
        button(top,"‹",44,()->dialog.dismiss()).setContentDescription("閉じる");
        TextView title=new TextView(host);title.setText("エフェクター");title.setTextSize(19);title.setTextColor(TEXT);title.setPadding(dp(8),0,0,0);top.addView(title,new LinearLayout.LayoutParams(0,-2,1));
        power=button(top,"",130,()->{rig.enable(!rig.on);refresh();});
        ScrollView scroll=new ScrollView(host);page=new LinearLayout(host);page.setOrientation(LinearLayout.VERTICAL);page.setPadding(dp(14),0,dp(14),dp(24));
        scroll.addView(page);root.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        state=text(page,"",13,MINT,6);state.setMinLines(2);meter=text(page,"",13,TEXT,2);meter.setTypeface(android.graphics.Typeface.MONOSPACE);

        text(page,"入力",15,TEXT,10);
        String[] in={"自動","USBオーディオIF","スマホのマイク"},ch={"入力1","入力2","1と2を混ぜる"},out={"自動","USBオーディオIF","スマホ側"};
        LinearLayout r=row(page);for(int i=0;i<3;i++){int n=i;inputs[i]=button(r,in[i],0,()->{rig.input=n;device();});}
        r=row(page);for(int i=0;i<3;i++){int n=i;channels[i]=button(r,ch[i],0,()->{rig.channel=n;rig.save();refresh();});}

        text(page,"エフェクト（上から順にかかります）",15,TEXT,14);
        count=text(page,"",12,SUB,0);
        list=new LinearLayout(host);list.setOrientation(LinearLayout.VERTICAL);page.addView(list,-1,-2);
        r=row(page);add=button(r,"＋ エフェクトを足す",0,this::choose);add.setTextColor(MINT);
        r=row(page);button(r,"おすすめ",0,this::presets);button(r,"保存・読み出し",0,this::library);
        compare=button(r,"",0,this::compare);

        text(page,"弾きながら聞く（モニター）",15,TEXT,14);
        check("加工後の音をイヤホンやUSBから鳴らす",rig.monitor,v->{rig.monitor=v;device();});
        r=row(page);for(int i=0;i<3;i++){int n=i;outputs[i]=button(r,out[i],0,()->{rig.output=n;device();});}
        TextView loud=text(page,"",13,SUB,6);SeekBar volume=new SeekBar(host);volume.setMax(100);volume.setProgress(rig.volume);volume.setContentDescription("モニター音量");page.addView(volume,-1,dp(38));
        loud.setText("モニター音量　"+rig.volume+"%");
        volume.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            public void onProgressChanged(SeekBar b,int n,boolean user){rig.volume=n;loud.setText("モニター音量　"+n+"%");}
            public void onStartTrackingTouch(SeekBar b){}
            public void onStopTrackingTouch(SeekBar b){rig.save();}
        });
        text(page,"有線イヤホンかUSBオーディオIFのヘッドホン端子を使ってください。Bluetoothは大きく遅れます。IFに「ダイレクトモニター」があるときは切ると、加工後の音だけになります。",12,SUB,2);
        check("配信の解説マイクとしてこの音を送る",rig.live,v->{rig.live=v;rig.save();});
        text(page,"配信では、これまで通りマイクをオンにすると送られます。USB入力のときは、弾いても伴奏の音量を下げません。この切り替えは次にマイクをオンにしたときから効きます。",12,SUB,2);

        dialog.setContentView(root);
        dialog.getWindow().setLayout(-1,-1);
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        dialog.setOnDismissListener(d->{rig.release(key);rig.solo(-1);rig.stopStudy();rig.save();});
        rebuild();dialog.show();
        page.post(new Runnable(){public void run(){if(dialog.isShowing()){tick();page.postDelayed(this,100);}}});
    }
    private boolean allowed(){return host.checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED;}
    private void begin(){
        if(allowed()){waiting=false;rig.hold(key);}
        else if(!waiting){waiting=true;host.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},188);}
    }
    private static String level(float v){
        double d=20*Math.log10(Math.max(v,1e-4));int bars=(int)Math.round((d+60)/5);StringBuilder s=new StringBuilder();
        for(int i=0;i<12;i++)s.append(i<bars?'■':'□');
        return s+String.format(Locale.ROOT," %4.0f dB",Math.max(-80,d))+(v>=.99f?" 大きすぎ":"");
    }
    private void tick(){
        if(waiting && allowed())begin();
        String s;
        if(!allowed())s="マイクの許可が必要です。端末の設定からも許可できます。";
        else if(!rig.running)s=rig.status;
        else{
            float effects=rig.engine.latencyMs();
            s=rig.inputName+" → "+rig.outputName+(rig.ioDelay<0?"":"\n弾いてから聞こえるまで 約 "+Math.round(rig.ioDelay+effects)+" ms"+(effects>3?"（うちエフェクト "+Math.round(effects)+" ms）":"")+(rig.dropouts>0?"　音切れ "+rig.dropouts:""));
            if(!rig.status.isEmpty())s+="\n"+rig.status;
        }
        if(!s.contentEquals(state.getText()))state.setText(s);
        state.setTextColor(rig.running && rig.status.isEmpty()?MINT:AMBER);
        meter.setText("入力 "+level(rig.running?rig.engine.inputPeak:0)+"\n出力 "+level(rig.running?rig.engine.outputPeak:0));
    }
    private void refresh(){
        power.setText(rig.on?"エフェクト ON":"エフェクト OFF");mark(power,rig.on);
        for(int i=0;i<3;i++){mark(inputs[i],rig.input==i);mark(channels[i],rig.channel==i);mark(outputs[i],rig.output==i);}
        compare.setText(other==null?"A/B 比較":"A/B 入れ替え");
        int n=rig.chain().slots.size();
        count.setText(n==0?"まだ何も入っていません。「おすすめ」から選ぶか、下のボタンで足してください。":n+" / "+FxChain.LIMIT+" 段。名前をタップすると調整できます。");
        add.setEnabled(!rig.chain().full());
    }
    private void change(FxChain next){rig.chain(next);rebuild();}
    private void rebuild(){
        list.removeAllViews();List<FxChain.Slot> slots=rig.chain().slots;
        for(int i=0;i<slots.size();i++){
            FxChain.Slot s=slots.get(i);
            LinearLayout card=row(list);card.setBackground(bg(0xff191d25));card.setPadding(dp(10),dp(3),dp(5),dp(3));
            ((LinearLayout.LayoutParams)card.getLayoutParams()).setMargins(0,dp(3),0,dp(3));
            LinearLayout words=new LinearLayout(host);words.setOrientation(LinearLayout.VERTICAL);card.addView(words,new LinearLayout.LayoutParams(0,-2,1));
            text(words,(i+1)+"　"+s.type().name,15,s.on?TEXT:0xff77818d,3);
            TextView detail=text(words,s.summary(),11,s.on?SUB:0xff5d6670,0);detail.setMaxLines(2);
            words.setOnClickListener(v->edit(s.id));words.setContentDescription(s.type().name+"を調整");
            Button up=button(card,"↑",38,()->change(rig.chain().move(s.id,-1)));up.setEnabled(i>0);up.setAlpha(i>0?1:.3f);up.setContentDescription("上へ（先にかける）");
            Button down=button(card,"↓",38,()->change(rig.chain().move(s.id,1)));down.setEnabled(i<slots.size()-1);down.setAlpha(i<slots.size()-1?1:.3f);down.setContentDescription("下へ（後にかける）");
            mark(button(card,s.on?"オン":"オフ",48,()->change(rig.chain().enable(s.id,!s.on))),s.on);
        }
        refresh();
    }
    private void choose(){
        String[] names=new String[FxChain.KINDS.length];
        for(int i=0;i<names.length;i++)names[i]=FxChain.KINDS[i].name+"\n"+FxChain.KINDS[i].role;
        new AlertDialog.Builder(host).setTitle("一番下に足す").setItems(names,(d,n)->{
            change(rig.chain().add(FxChain.KINDS[n].id));List<FxChain.Slot> s=rig.chain().slots;edit(s.get(s.size()-1).id);
        }).setNegativeButton("戻る",null).show();
    }
    private void replace(FxChain next){other=rig.chain();change(next);toast("差し替えました。「A/B 入れ替え」で前の並びに戻せます");}
    private void presets(){
        String[] names=new String[FxChain.PRESETS.length];for(int i=0;i<names.length;i++)names[i]=FxChain.PRESETS[i]+"\n"+FxChain.PRESET_NOTES[i];
        new AlertDialog.Builder(host).setTitle("おすすめの並びに差し替える").setItems(names,(d,n)->replace(FxChain.preset(n))).setNegativeButton("戻る",null).show();
    }
    private void compare(){
        if(other==null){other=rig.chain();toast("今の並びをAに記憶しました。変更してから押すと聞き比べできます");refresh();return;}
        FxChain now=rig.chain();FxChain next=other;other=now;change(next);
    }
    private JSONArray saved(){try{return new JSONArray(FxRig.store(host).getString("saved","[]"));}catch(JSONException e){return new JSONArray();}}
    private void store(JSONArray a){FxRig.store(host).edit().putString("saved",a.toString()).apply();}
    private void library(){
        JSONArray all=saved();String[] names=new String[all.length()];
        for(int i=0;i<names.length;i++)names[i]=all.optJSONObject(i)==null?"":all.optJSONObject(i).optString("name");
        new AlertDialog.Builder(host).setTitle(names.length==0?"保存した並びはまだありません":"読み出す").setItems(names,(d,n)->{
            JSONObject o=all.optJSONObject(n);if(o==null)return;
            new AlertDialog.Builder(host).setTitle(names[n]).setPositiveButton("読み出す",(x,y)->replace(FxChain.decode(o.optString("chain"))))
                .setNeutralButton("削除",(x,y)->{all.remove(n);store(all);toast("削除しました");}).setNegativeButton("戻る",null).show();
        }).setPositiveButton("今の並びを保存",(d,n)->{
            EditText name=new EditText(host);name.setHint("例: ベース 本番用");name.setSingleLine();name.setFilters(new InputFilter[]{new InputFilter.LengthFilter(30)});
            new AlertDialog.Builder(host).setTitle("名前を付けて保存").setView(name).setNegativeButton("戻る",null).setPositiveButton("保存",(x,y)->{
                String label=name.getText().toString().trim();if(label.isEmpty())label="無名";
                try{
                    JSONArray next=new JSONArray();next.put(new JSONObject().put("name",label).put("chain",rig.chain().encode()));
                    for(int i=0;i<all.length() && i<49;i++)if(!label.equals(names[i]))next.put(all.get(i));
                    store(next);toast("「"+label+"」を保存しました");
                }catch(JSONException e){toast("保存できませんでした");}
            }).show();
        }).setNegativeButton("戻る",null).show();
    }
    private void edit(int id){
        FxChain.Slot first=rig.chain().find(id);if(first==null)return;
        FxChain.Kind kind=first.type();
        ScrollView scroll=new ScrollView(host);LinearLayout body=new LinearLayout(host);body.setOrientation(LinearLayout.VERTICAL);body.setPadding(dp(20),dp(4),dp(20),dp(8));scroll.addView(body);
        text(body,kind.role,12,SUB,2);
        List<Runnable> sync=new ArrayList<>();
        for(int i=0;i<kind.params.length;i++){
            int n=i;FxChain.Param p=kind.params[i];
            if(p.unit.equals("sw")){
                CheckBox c=new CheckBox(host);c.setText(p.name);c.setTextColor(TEXT);body.addView(c,-1,dp(44));
                sync.add(()->{FxChain.Slot s=rig.chain().find(id);if(s!=null)c.setChecked(s.get(n)>=.5f);});
                c.setOnClickListener(v->rig.chain(rig.chain().set(id,n,c.isChecked()?1:0)));continue;
            }
            TextView label=text(body,"",13,TEXT,8);SeekBar bar=new SeekBar(host);bar.setContentDescription(p.name);body.addView(bar,-1,dp(38));
            boolean log=p.unit.equals("Hz");double span=Math.log(p.max/p.min);
            bar.setMax(log?400:Math.round((p.max-p.min)/p.step));
            Runnable show=()->{FxChain.Slot s=rig.chain().find(id);if(s!=null)label.setText(p.name+"　"+p.show(s.get(n)));};
            sync.add(()->{FxChain.Slot s=rig.chain().find(id);if(s==null)return;bar.setProgress((int)Math.round(log?400*Math.log(s.get(n)/p.min)/span:(s.get(n)-p.min)/p.step));show.run();});
            bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
                public void onProgressChanged(SeekBar b,int at,boolean user){
                    if(!user)return;
                    double v=log?p.min*Math.exp(span*at/400):p.min+at*(double)p.step;
                    rig.chain(rig.chain().set(id,n,(float)(Math.round(v*1000)/1000.)));show.run();
                }
                public void onStartTrackingTouch(SeekBar b){}
                public void onStopTrackingTouch(SeekBar b){}
            });
        }
        if(kind.id.equals("room"))learn(body);
        LinearLayout r=row(body);
        Button[] solo=new Button[1];
        solo[0]=button(r,"これだけ聞く",0,()->{rig.solo(rig.solo()==id?-1:id);mark(solo[0],rig.solo()==id);});
        if(kind.params.length>0)button(r,"初期値に戻す",0,()->{rig.chain(rig.chain().reset(id));for(Runnable s:sync)s.run();});
        for(Runnable s:sync)s.run();
        AlertDialog d=new AlertDialog.Builder(host).setTitle(kind.name).setView(scroll).setPositiveButton("閉じる",null)
            .setNegativeButton("この段を外す",(x,y)->rig.chain(rig.chain().remove(id))).create();
        d.setOnDismissListener(x->{rig.solo(-1);rig.stopStudy();rebuild();});
        // Keep the sound changes audible and the list visible behind.
        d.show();if(d.getWindow()!=null)d.getWindow().setDimAmount(.25f);
    }
    private void learn(LinearLayout body){
        TextView note=text(body,"",12,SUB,8);LinearLayout r=row(body);
        Runnable show=()->note.setText(rig.hasRoom()?"部屋の音を記憶済みです。":"まだ記憶していません。音を出さず、部屋の音だけを3秒聞かせます。");show.run();
        button(r,"部屋を覚える（3秒）",0,()->{
            if(!rig.running){toast("入力が動いてから押してください");return;}
            rig.study();
            note.post(new Runnable(){public void run(){
                FxEngine.RoomStudy s=rig.studying();if(s==null)return;
                if(s.progress()<1){note.setText("そのまま待ってください… "+Math.round(s.progress()*100)+"%");note.postDelayed(this,100);return;}
                rig.stopStudy();float[] result=s.result();
                if(result==null)toast("音が届いていません。入力を確認してください");else rig.room(result);
                show.run();
            }});
        });
        button(r,"忘れる",0,()->{rig.room(null);show.run();});
    }
}
