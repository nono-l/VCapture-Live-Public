package online.vtuder.vcapture;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.os.*;
import android.view.*;
import android.widget.*;

/** Native controls and the position guide are not part of the GL texture. */
final class AvatarPanel {
    static final int PICK=326;
    private static final int FG=0xffeef3ff,MINT=0xff89f0d5;
    final StudioActivity host;
    final AvatarEngine model;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private Dialog panel;
    private Button main,show,orientation;
    private TextView status;
    private Layout layout;
    private boolean portrait;
    private LinearLayout selectors;
    private AvatarRig last;
    private Broadcast job;
    AvatarPad pad,gamePad;
    boolean folded;
    void fold(boolean value){
        folded=value;model.prefs.edit().putBoolean("foldPad",value).apply();pads();
    }
    void pads(){if(pad!=null)pad.refresh();if(gamePad!=null)gamePad.refresh();}
    AvatarPanel(StudioActivity activity){
        host=activity;
        Broadcast active=Broadcast.active;
        model=active!=null && active.mode==Broadcast.SWITCH && active.avatar!=null?active.avatar:new AvatarEngine(host);
        portrait=host.getSharedPreferences("live-options",0).getBoolean("showroom",false);
        folded=model.prefs.getBoolean("foldPad",false);
    }
    void bind(Broadcast b){job=b;if(b!=null){portrait=b.height>b.width;model.attach(b);}refreshButton();}
    int dp(int n){return Math.round(n*host.getResources().getDisplayMetrics().density);}
    private TextView text(String value,int sp,int color){
        TextView t=new TextView(host);t.setText(value);t.setTextColor(color);t.setTextSize(sp);
        t.setPadding(dp(4),dp(5),dp(4),dp(5));return t;
    }
    private Button button(String label,View.OnClickListener cb){
        Button b=new Button(host);b.setText(label);b.setAllCaps(false);b.setMinimumWidth(0);b.setMinWidth(0);
        b.setPadding(dp(2),0,dp(2),0);b.setTextSize(13);b.setTextColor(FG);b.setBackgroundColor(0xff263548);
        b.setOnClickListener(cb);PressHelp.bind(host,b,label);return b;
    }
    private LinearLayout row(LinearLayout body){
        LinearLayout r=new LinearLayout(host);r.setGravity(Gravity.CENTER_VERTICAL);body.addView(r,-1,dp(47));return r;
    }
    private void cell(LinearLayout r,View v){
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,dp(43),1);lp.setMargins(dp(2),0,dp(2),0);r.addView(v,lp);
    }
    Button shortcut(boolean header){
        Button b=button("VTuber",v->open());b.setTextSize(12);
        if(header){main=b;refreshButton();}
        return b;
    }
    void perform(int which,boolean fromGame){
        if(model.loading){host.toast("リグの読込中です");return;}
        if(fromGame && !model.enabled){
            host.toast("「VTuber」で「配信に重ねる」をオンにしてください");return;
        }
        if(model.rig==null || !model.rig.action.supported){
            host.toast("この動きには花音てぃあらの手足のリグが必要です");return;
        }
        model.playAction(which);
    }
    private LinearLayout gestures,handRow;
    private void actions(LinearLayout body){
        gestures=new LinearLayout(host);gestures.setOrientation(LinearLayout.VERTICAL);body.addView(gestures);
        for(int n=1;n<=6;n+=3){
            LinearLayout line=row(gestures);
            for(int i=0;i<3;i++){
                int action=n+i;
                Button b=button(AvatarAction.LABEL[action],v->perform(action,false));
                b.setTextColor(MINT);cell(line,b);
            }
        }
        handRow=row(gestures);
        for(int i=AvatarAction.FIST;i<=AvatarAction.PALM;i++){
            int which=i;
            cell(handRow,button(AvatarAction.LABEL[i],v->perform(which,false)));
        }
        LinearLayout lastLine=row(gestures);
        toggle(lastLine,"受信で手足も動かす",model.autoActions,v->{model.autoActions=v;if(!v)model.cancelAuto();});
        lastLine.addView(button("動きを止める",v->perform(0,false)),dp(112),dp(43));
        gestures.addView(text("動作後は元のポーズに戻ります。自動反応オン・ポーズ自動で、初訪問に手振り、ギフトに両手振り、大ギフトにジャンプします。",12,0xffb8c9dd));
    }
    void links(){
        if(host.isFinishing() || host.isDestroyed())return;
        LinearLayout body=new LinearLayout(host);body.setOrientation(LinearLayout.VERTICAL);
        body.setBackgroundColor(0xff101923);body.setPadding(dp(14),dp(8),dp(14),dp(10));
        body.addView(text("配信に映した瞬間の動作を選びます。受信だけでは動きません。",14,FG));
        boolean supported=model.rig!=null && model.rig.action.supported;
        if(!supported || !model.enabled)body.addView(text("設定後に「VTuber」で花音てぃあらを読み込み、「配信に重ねる」をオンにしてください。",13,0xffffce89));
        String[] labels=AvatarAction.LABEL.clone();
        if(model.rig!=null && !model.rig.action.hands){
            for(int i=AvatarAction.FIST;i<labels.length;i++)labels[i]+="（全部入り用）";
        }labels[0]="連動なし";
        Spinner[] fields=new Spinner[ProjectionActions.TYPES.length];
        for(int i=0;i<fields.length;i++){
            LinearLayout line=row(body);line.addView(text(ProjectionActions.TYPES[i],14,MINT),dp(90),-2);
            Spinner s=fields[i]=new Spinner(host);
            ArrayAdapter<String> options=new ArrayAdapter<String>(host,android.R.layout.simple_spinner_dropdown_item,labels){
                public View getView(int index,View old,ViewGroup parent){
                    TextView t=text(getItem(index)+"  ▾",14,FG);t.setGravity(Gravity.CENTER_VERTICAL);t.setSingleLine();return t;
                }
            };
            s.setAdapter(options);s.setSelection(model.links.get(i));s.setBackgroundColor(0xff263548);cell(line,s);
        }
        LinearLayout keys=row(body);
        cell(keys,button("おすすめ",v->{
            int[] preset={AvatarAction.WAVE,AvatarAction.BOTH,AvatarAction.JUMP,AvatarAction.WAVE};
            for(int i=0;i<fields.length;i++)fields[i].setSelection(preset[i]);
        }));
        cell(keys,button("すべて解除",v->{for(Spinner s:fields)s.setSelection(0);}));
        body.addView(text("「映す」を押すとすぐ動きます。自動表示では動作中の割り込みを避けます。リスナー履歴は手動のみです。",13,0xffb8c9dd));
        body.addView(text("受信時の動作は別設定です。映すときだけ手足を動かすには「受信で手足も動かす」をオフにします。",13,0xffb8c9dd));
        ScrollView scroll=new ScrollView(host);scroll.addView(body);
        AlertDialog d=new AlertDialog.Builder(host).setTitle("リグ連動　／　表示時").setView(scroll)
            .setNegativeButton("キャンセル",null).setPositiveButton("保存",(dlg,which)->{
                int[] selected=new int[fields.length];
                for(int i=0;i<fields.length;i++)selected[i]=fields[i].getSelectedItemPosition();
                model.setLinks(selected);host.toast("表示時のリグ連動を保存しました");
            }).create();
        d.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);d.show();
    }
    private void refreshButton(){
        if(main==null)return;
        String label=model.enabled?"VTuber ●":"VTuber";
        if(label.contentEquals(main.getText()) && main.getTag()!=null)return;
        main.setTag(Boolean.TRUE);main.setText(label);
        main.setTextColor(model.enabled?0xff081f1b:MINT);
        main.setBackgroundColor(model.enabled?MINT:0xff203d40);
    }
    private interface Flag {void set(boolean v);}
    private void toggle(LinearLayout row,String label,boolean value,Flag set){
        CheckBox cb=new CheckBox(host);cb.setTextColor(FG);cb.setTextSize(13);cb.setText(label);cb.setChecked(value);
        cb.setOnCheckedChangeListener((v,b)->set.set(b));cell(row,cb);
    }
    private interface Value {void set(int n);}
    private void slider(LinearLayout parent,String label,int low,int high,int value,Value setter){
        LinearLayout r=row(parent);TextView title=text("",13,FG);r.addView(title,dp(114),-2);
        SeekBar bar=new SeekBar(host);bar.setMax(high-low);bar.setProgress(value-low);cell(r,bar);
        title.setText(label+" "+value+"%");
        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            public void onProgressChanged(SeekBar b,int n,boolean user){title.setText(label+" "+(n+low)+"%");setter.set(n+low);}
            public void onStartTrackingTouch(SeekBar b){}
            public void onStopTrackingTouch(SeekBar b){}
        });
    }
    private void spinner(LinearLayout body,String label,String[] data,int selected,Value set){
        LinearLayout r=row(body);r.addView(text(label,13,MINT),dp(74),-2);
        Spinner s=new Spinner(host);
        ArrayAdapter<String> choices=new ArrayAdapter<String>(host,android.R.layout.simple_spinner_dropdown_item,data){
            public View getView(int i,View v,ViewGroup parent){TextView t=text(getItem(i)+"  ▾",14,FG);t.setGravity(Gravity.CENTER_VERTICAL);t.setSingleLine();return t;}
        };
        s.setAdapter(choices);s.setSelection(selected);cell(r,s);
        s.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
            public void onNothingSelected(AdapterView<?> parent){}
            public void onItemSelected(AdapterView<?> parent,View v,int n,long id){if(s.isAttachedToWindow())set.set(n);}
        });
    }
    private final Runnable tick=new Runnable(){
        public void run(){
            if(panel==null || !panel.isShowing())return;
            AvatarRig rig=model.rig;
            gestures.setVisibility(rig!=null && rig.action.supported?View.VISIBLE:View.GONE);
            handRow.setVisibility(rig!=null && rig.action.hands?View.VISIBLE:View.GONE);
            if(last!=rig){
                last=rig;pads();selectors.removeAllViews();
                if(rig!=null){
                    spinner(selectors,rig.action.hands?"顔・手形":"表情",rig.faces,model.face,n->model.face=n);
                    spinner(selectors,"ポーズ",rig.poses,model.pose,n->model.pose=n);
                }
            }
            String desc=model.loading?"リグを確認中…":!model.error.isEmpty()?model.error:
                (rig==null?"リグ未選択":rig.look.style.display(rig)+"  ／  "+(job==null?"配信前":job.mix.mic.sending()?"マイク入":"マイク切")+"  "+model.reaction);
            if(!desc.contentEquals(status.getText()))status.setText(desc);
            show.setEnabled(rig!=null);
            if(!Boolean.valueOf(model.enabled).equals(show.getTag())){
                show.setTag(model.enabled);show.setText(model.enabled?"表示中 ・ 隠す":"配信に重ねる");
                show.setBackgroundColor(model.enabled?0xff157054:0xff384f81);
            }
            refreshButton();layout.invalidate();ui.postDelayed(this,100);
        }
    };
    void open(){
        if(panel!=null || host.isFinishing() || host.isDestroyed())return;
        model.preview=true;model.wake();last=null;
        if(model.rig==null && !model.loading)model.load(null,false);
        panel=new Dialog(host);panel.requestWindowFeature(Window.FEATURE_NO_TITLE);
        panel.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        LinearLayout top=new LinearLayout(host);top.setOrientation(LinearLayout.VERTICAL);top.setBackgroundColor(0xff101923);
        top.setPadding(dp(9),dp(6),dp(9),dp(8));
        LinearLayout actions=row(top);actions.addView(text("VTuber",17,MINT),dp(78),-2);
        show=button("配信に重ねる",v->{model.enabled=!model.enabled;model.wake();refreshButton();pads();});
        cell(actions,show);actions.addView(button("閉じる",v->panel.dismiss()),dp(67),dp(43));
        ScrollView scroll=new ScrollView(host);top.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        LinearLayout body=new LinearLayout(host);body.setOrientation(LinearLayout.VERTICAL);scroll.addView(body);
        status=text("準備中…",13,FG);body.addView(status);
        LinearLayout style=row(body);
        cell(style,button("表示名",v->new AvatarEditor(this).name()));
        cell(style,button("色染め",v->new AvatarEditor(this).dye()));
        cell(style,button("リグ連動",v->links()));
        layout=new Layout();body.addView(layout,-1,dp(196));
        body.addView(text("配置見本  •  指で移動。表示中の変更はすぐ配信に反映されます。",12,0xffb8c9dd));
        actions(body);
        spinner(body,"操作位置",AvatarPad.EDGES,AvatarPad.edge(model.prefs),n->{
            if(n!=AvatarPad.edge(model.prefs)){model.prefs.edit().putInt("padEdge",n).apply();pads();}
        });
        body.addView(text("操作ボタンは手元だけに表示します。下の9か所は配信に映るキャラの位置です。",12,0xffb8c9dd));
        String[] anchors={"左上","上中央","右上","左中央","中央","右中央","左下","下中央","右下"};
        for(int i=0;i<3;i++){
            LinearLayout line=row(body);
            for(int j=0;j<3;j++){
                final int n=3*i+j;
                cell(line,button(anchors[n],v->{model.x=(n%3)*.5f;model.y=(n/3)*.5f;layout.invalidate();}));
            }
        }
        LinearLayout pos=row(body);
        cell(pos,button("左右反転",v->model.flip=!model.flip));
        if(job==null){
            orientation=button("縦横見本",v->{portrait=!portrait;layout.invalidate();});cell(pos,orientation);
        }
        slider(body,"表示サイズ",15,100,Math.round(model.size*100),n->model.size=n*.01f);
        selectors=new LinearLayout(host);selectors.setOrientation(LinearLayout.VERTICAL);body.addView(selectors);
        LinearLayout a=row(body);toggle(a,"口パク",model.lip,v->model.lip=v);toggle(a,"まばたき",model.blink,v->model.blink=v);
        LinearLayout b=row(body);toggle(b,"呼吸・揺れ",model.idle,v->model.idle=v);toggle(b,"自動反応",model.react,model::setReaction);
        slider(body,"口の感度",25,300,model.sensitivity,n->model.sensitivity=n);
        spinner(body,"描画上限",new String[]{"8 fps　省電力","12 fps","15 fps"},model.fps==15?2:model.fps==12?1:0,n->model.fps=n==0?8:n==1?12:15);
        body.addView(text("口パクは配信マイクの音量に連動します。感度を上げると小声でも動きます。描画上限を上げると負荷が増えます。",12,0xffb8c9dd));
        body.addView(text("反応を試す  ／  視聴者にも反映",14,MINT));
        LinearLayout tests=row(body);
        for(int i=1;i<=4;i++){
            final int which=i;
            Button test=button(i==4?"大ギフト":AvatarMotion.label(i),v->{
                if(!model.react){host.toast("自動反応をオンにしてください");return;}
                model.testCue(which);
            });
            PressHelp.bind(host,test,"反応見本");cell(tests,test);
        }
        body.addView(text("表情・ポーズを「自動」にすると、SHOWROOM受信時やマイクの無音時に反応します。大ギフトの目安は1通知で1,000 SG相当以上です。手動で選んだ項目を優先します。",12,0xffb8c9dd));
        LinearLayout files=row(body);
        cell(files,button("リグZIPを選ぶ",v->pick()));
        cell(files,button("同梱版に戻す",v->{
            if(model.loading)return;
            new AlertDialog.Builder(host).setMessage("端末内の読込用コピーを消し、花音てぃあらに戻しますか？ 元のZIPは残ります。")
                .setNegativeButton("戻る",null).setPositiveButton("同梱版に戻す",(d,i)->model.load(null,true)).show();
        }));
        body.addView(text("STUDIOのPNG親子リグ用です。ZIPは32 MBまで。最初のリグだけを使い、背景とBGMは読み込みません。",12,0xffb8c9dd));
        panel.setContentView(top);
        panel.setOnDismissListener(d->{ui.removeCallbacks(tick);model.preview=false;model.save();panel=null;last=null;refreshButton();pads();});
        panel.show();panel.getWindow().setLayout(-1,(int)(host.getResources().getDisplayMetrics().heightPixels*.86));tick.run();
    }
    private void pick(){
        if(model.loading)return;
        if(job!=null){
            int k=job.desk.route.current().kind;
            if(k!=SourceSwitch.HOLD && k!=SourceSwitch.VIDEO){host.toast("ZIPの入れ替えは「待機」か動画に切り替えてから行ってください");return;}
        }
        try{host.startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"),PICK);}
        catch(RuntimeException e){host.toast("ファイル選択を開けません");}
    }
    void result(int code,Intent data){
        if(code!=Activity.RESULT_OK || data==null || data.getData()==null)return;
        if(!"content".equals(data.getData().getScheme())){host.toast("端末のファイル選択からZIPを選んでください");return;}
        model.load(data.getData(),false);open();
    }
    void destroy(){
        if(panel!=null)panel.dismiss();
        ui.removeCallbacksAndMessages(null);
        if(job==null || job.done || host.isFinishing())model.close();
    }
    private final class Layout extends View {
        final Paint p=new Paint(Paint.ANTI_ALIAS_FLAG|Paint.FILTER_BITMAP_FLAG);
        RectF stage=new RectF(),box=new RectF();float dx,dy;
        Layout(){super(host);setLayerType(LAYER_TYPE_SOFTWARE,null);setContentDescription("キャラクターの位置をドラッグで調整");}
        protected void onDraw(Canvas c){
            float aspect=job!=null?(float)job.width/job.height:portrait?9/16f:16/9f;
            float w=Math.min(getWidth(),getHeight()*aspect),h=w/aspect;
            stage.set((getWidth()-w)/2,(getHeight()-h)/2,(getWidth()+w)/2,(getHeight()+h)/2);
            p.setStyle(Paint.Style.FILL);p.setColor(0xff223247);c.drawRect(stage,p);
            p.setColor(0xff344961);
            for(int i=1;i<=2;i++){
                float x=stage.left+i*w/3,y=stage.top+i*h/3;
                c.drawLine(x,stage.top,x,stage.bottom,p);c.drawLine(stage.left,y,stage.right,y,p);
            }
            synchronized(model.frames){
                Bitmap frame=model.frame;if(frame==null)return;
                box=AvatarEngine.box(w,h,(float)frame.getWidth()/frame.getHeight(),model.x,model.y,model.size);
                box.offset(stage.left,stage.top);c.drawBitmap(frame,null,box,p);
            }
            p.setStyle(Paint.Style.STROKE);p.setColor(model.enabled?MINT:0xffa0adbf);p.setStrokeWidth(dp(1));c.drawRect(box,p);
        }
        public boolean onTouchEvent(MotionEvent event){
            float x=event.getX(),y=event.getY();
            switch(event.getActionMasked()){
                case MotionEvent.ACTION_DOWN:
                    if(!stage.contains(x,y) || box.isEmpty())return false;
                    getParent().requestDisallowInterceptTouchEvent(true);
                    boolean hit=box.contains(x,y);dx=hit?x-box.left:box.width()/2;dy=hit?y-box.top:box.height()/2;break;
                case MotionEvent.ACTION_MOVE:break;
                case MotionEvent.ACTION_UP:performClick();getParent().requestDisallowInterceptTouchEvent(false);return true;
                default:return true;
            }
            model.x=AvatarRig.bound((x-stage.left-dx)/Math.max(1,stage.width()-box.width()),0,1);
            model.y=AvatarRig.bound((y-stage.top-dy)/Math.max(1,stage.height()-box.height()),0,1);
            invalidate();return true;
        }
        public boolean performClick(){super.performClick();return true;}
    }
}
