package online.vtuder.vcapture;

import android.app.*;
import android.graphics.*;
import android.os.*;
import android.text.*;
import android.view.*;
import android.widget.*;
import java.util.Locale;
import java.util.concurrent.*;

/** Changes stay in a local draft until Save. Never publish a preview bitmap. */
final class AvatarEditor {
    private static final int FG=0xffeff5ff,MINT=0xff8cf0d2;
    private static final int[] SWATCH={0xcb2945,0xf59338,0xebc458,0x219f72,0x28b9c8,0x3162d2,0x9c61ce,0xf16f9b,0x3a313b,0xeee8dd};
    private static final String[] NAMES={"紅","橙","金","緑","水色","青","紫","桃","黒","白"};
    private final Activity host;
    private final AvatarEngine engine;
    private final AvatarRig rig;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final AvatarLook.Style draft;
    private final ThreadPoolExecutor worker=new ThreadPoolExecutor(1,1,1,TimeUnit.SECONDS,new LinkedBlockingQueue<Runnable>(),r->new Thread(r,"Rig palette"));
    private volatile int serial;
    private int group;
    private boolean changing;
    private ImageView preview;
    private Button save;
    private EditText from,to;
    private SeekBar amount;
    private TextView state,power;
    private AlertDialog dialog;
    private AvatarLook ready;
    AvatarEditor(AvatarPanel panel){
        host=panel.host;engine=panel.model;rig=engine.rig;
        draft=rig==null?null:new AvatarLook.Style(rig.look.style.encode());
    }
    private boolean usable(){
        if(rig!=null && !engine.loading && engine.rig==rig && !engine.closed)return true;
        Toast.makeText(host,"リグを読み込んでから選んでください",Toast.LENGTH_SHORT).show();return false;
    }
    private int dp(int n){return Math.round(n*host.getResources().getDisplayMetrics().density);}
    private LinearLayout box(){
        LinearLayout b=new LinearLayout(host);b.setOrientation(LinearLayout.VERTICAL);
        b.setBackgroundColor(0xff131f2e);b.setPadding(dp(12),dp(8),dp(12),dp(10));return b;
    }
    private TextView note(LinearLayout parent,String value){
        TextView t=new TextView(host);t.setText(value);t.setTextColor(FG);t.setTextSize(13);t.setPadding(dp(3),dp(6),dp(3),dp(6));parent.addView(t);return t;
    }
    private LinearLayout row(LinearLayout body){
        LinearLayout r=new LinearLayout(host);r.setGravity(Gravity.CENTER_VERTICAL);body.addView(r,-1,dp(48));return r;
    }
    private void cell(LinearLayout parent,View b){
        LinearLayout.LayoutParams l=new LinearLayout.LayoutParams(0,dp(44),1);l.setMargins(dp(2),0,dp(2),0);parent.addView(b,l);
    }
    private Button button(LinearLayout row,String title,View.OnClickListener action){
        Button b=new Button(host);b.setPadding(0,0,0,0);b.setMinimumWidth(0);b.setMinWidth(0);
        b.setTextSize(13);b.setAllCaps(false);b.setText(title);b.setTextColor(MINT);b.setBackgroundColor(0xff29394f);b.setOnClickListener(action);
        PressHelp.bind(host,b,title);cell(row,b);return b;
    }
    static EditText field(Activity a,String hint,String value,int limit){
        EditText ed=new EditText(a);ed.setSingleLine();ed.setHint(hint);ed.setSaveEnabled(false);
        ed.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        ed.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        ed.setFilters(new InputFilter[]{new InputFilter.LengthFilter(limit)});
        ed.setTextSize(15);ed.setText(value);ed.setSelectAllOnFocus(true);return ed;
    }
    private void show(String title,LinearLayout body,View.OnClickListener commit){
        ScrollView scroll=new ScrollView(host);scroll.addView(body);
        dialog=new AlertDialog.Builder(host).setTitle(title).setView(scroll)
            .setPositiveButton("保存",null).setNegativeButton("キャンセル",null).create();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.setOnDismissListener(d->{serial++;ui.removeCallbacksAndMessages(null);worker.shutdownNow();ready=null;});
        dialog.show();save=dialog.getButton(-1);save.setOnClickListener(commit);
    }
    void name(){
        if(!usable())return;
        LinearLayout body=box();note(body,"モデル名　"+rig.name);
        EditText input=field(host,"空欄で元の名前に戻す",draft.alias,32);input.setTextColor(FG);input.setHintTextColor(0xffa1b3cc);
        body.addView(input,-1,dp(52));
        CheckBox badge=new CheckBox(host);badge.setText("配信にも名札を出す");badge.setTextColor(MINT);
        badge.setChecked(draft.badge);body.addView(badge);
        note(body,"オフなら操作画面だけに表示します。オンにすると保存した名前がキャラの下に出ます。長い名前は名札で省略されます。");
        button(row(body),"元の名前に戻す",v->input.setText(""));
        show("モデルの表示名",body,v->{
            if(!usable())return;
            draft.alias=OverlayLabel.clean(input.getText().toString(),32);draft.badge=badge.isChecked();
            if(draft.badge && draft.display(rig).trim().isEmpty()){input.setError("表示名を入力してください");return;}
            engine.commit(rig,new AvatarLook(rig,rig.look,draft));dialog.dismiss();
        });
    }
    private static String hex(int color){return color<0?"":String.format(Locale.US,"#%06X",color);}
    private static int color(EditText field){
        String s=field.getText().toString().trim();return AvatarDye.parse(s.startsWith("#")?s:"#"+s);
    }
    private void switchGroup(int i){
        changing=true;group=i;from.setText(hex(draft.from[i]));to.setText(hex(draft.to[i]));
        amount.setProgress(draft.strength[i]);power.setText("濃さ　"+draft.strength[i]+"%");changing=false;
    }
    private void changed(){
        if(changing || save==null)return;
        serial++;save.setEnabled(false);ready=null;ui.removeCallbacksAndMessages(null);worker.getQueue().clear();
        int a=color(from),b=color(to);
        if(a<0 || b<0 && to.length()>0){state.setText("色は # と6桁の英数字で入力してください");return;}
        draft.from[group]=a;draft.to[group]=b;draft.strength[group]=amount.getProgress();
        state.setText("見本を作成中…");int ticket=serial;
        AvatarLook.Style copy=new AvatarLook.Style(draft.encode());
        ui.postDelayed(()->worker.execute(()->{
            if(ticket!=serial)return;
            try{
                AvatarLook skin=new AvatarLook(rig,copy);
                if(ticket!=serial)return;
                engine.previewLook(rig,skin,image->ui.post(()->complete(ticket,skin,image)));
            }catch(RuntimeException|OutOfMemoryError e){ui.post(()->complete(ticket,null,null));}
        }),130);
    }
    private void complete(int ticket,AvatarLook skin,Bitmap image){
        if(ticket!=serial || !dialog.isShowing())return;
        if(image==null){state.setText("見本を作れません。色数を減らしてください");return;}
        ready=skin;preview.setImageBitmap(image);save.setEnabled(true);state.setText("見本のみ　•　保存すると配信にも反映");
    }
    void dye(){
        if(!usable())return;
        LinearLayout body=box();
        preview=new ImageView(host);preview.setScaleType(ImageView.ScaleType.FIT_CENTER);
        preview.setBackgroundColor(0xff263b51);body.addView(preview,-1,dp(188));
        state=note(body,"準備中…");state.setTextColor(MINT);
        Spinner choose=new Spinner(host);choose.setBackgroundColor(0xff304462);
        String[] labels=rig.action.supported?AvatarLook.GROUP:new String[]{AvatarLook.GROUP[AvatarLook.ALL]};
        choose.setAdapter(new ArrayAdapter<String>(host,android.R.layout.simple_spinner_dropdown_item,labels){
            public View getView(int i,View old,ViewGroup parent){
                TextView v=new TextView(host);v.setText("  "+getItem(i)+"    ▾");v.setTextColor(FG);v.setGravity(Gravity.CENTER_VERTICAL);return v;
            }
        });body.addView(choose,-1,dp(44));
        for(int i=0;i<2;i++){
            LinearLayout r=row(body);
            for(int j=0;j<5;j++){
                int n=5*i+j;Button b=button(r,NAMES[n],v->to.setText(hex(SWATCH[n])));
                b.setBackgroundColor(0xff000000|SWATCH[n]);b.setTextColor(n==0 || n==5 || n==8?0xffffffff:0xff08131d);
                b.setContentDescription("染める色　"+NAMES[n]);PressHelp.bind(host,b,"色見本");
            }
        }
        LinearLayout controls=row(body);power=note(controls,"濃さ　100%");amount=new SeekBar(host);amount.setMax(100);cell(controls,amount);
        note(body,"元の色　→　染める色　（#RRGGBB）");
        LinearLayout inputs=row(body);
        from=field(host,"元の色","",7);to=field(host,"変更なし","",7);
        for(EditText ed:new EditText[]{from,to}){
            ed.setTextColor(FG);ed.setHintTextColor(0xffb3c7df);cell(inputs,ed);
            ed.addTextChangedListener(new TextWatcher(){
                public void beforeTextChanged(CharSequence t,int start,int count,int after){}
                public void onTextChanged(CharSequence t,int start,int before,int count){}
                public void afterTextChanged(Editable t){changed();}
            });
        }
        amount.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            public void onProgressChanged(SeekBar b,int n,boolean user){power.setText("濃さ　"+n+"%");if(user)changed();}
            public void onStartTrackingTouch(SeekBar b){}
            public void onStopTrackingTouch(SeekBar b){}
        });
        switchGroup(rig.action.supported?0:AvatarLook.ALL);
        choose.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
            public void onNothingSelected(AdapterView<?> unused){}
            public void onItemSelected(AdapterView<?> unused,View item,int index,long id){
                int n=rig.action.supported?index:AvatarLook.ALL;if(n!=group){switchGroup(n);changed();}
            }
        });
        LinearLayout reset=row(body);
        button(reset,"ここを戻す",v->{draft.from[group]=AvatarLook.BASE[group];draft.to[group]=-1;draft.strength[group]=new AvatarLook.Style().strength[group];switchGroup(group);changed();});
        button(reset,"全色を戻す",v->{
            AvatarLook.Style fresh=new AvatarLook.Style();
            for(int k=0;k<fresh.to.length;k++){draft.from[k]=fresh.from[k];draft.to[k]=-1;draft.strength[k]=fresh.strength[k];}
            switchGroup(group);changed();
        });
        note(body,"色見本かカラーコードで変更。選んだパーツではアプリの色指定を優先します。「全色を戻す」でZIPの配色に戻ります。");
        show("色染め",body,v->{if(ready!=null && usable()){engine.commit(rig,ready);dialog.dismiss();}});
        changed();
    }
}
