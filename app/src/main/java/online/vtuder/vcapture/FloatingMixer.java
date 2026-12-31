package online.vtuder.vcapture;

import android.app.*;
import android.content.*;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.view.*;
import android.widget.*;
import static online.vtuder.vcapture.SourceSwitch.*;

/** Native controls above the app's content, outside the game and studio capture surfaces. */
final class FloatingMixer extends FrameLayout {
    private static final int MINT=0xff65e7c6,WHITE=0xfff4f7ff,AMBER=0xffffc165,RED=0xffff756c;
    private static final String[] SOURCES={"待機音","動画音","画面の音","作品音","iPhone音","USB音","Android音","ゲーム音"};
    private final Activity host;
    private final MicControl control;
    private final SharedPreferences prefs;
    private final LinearLayout card,tab;
    private final TextView title,icon;
    private final Button mic;
    private final CheckBox duck;
    private final Strip[] strips=new Strip[4];
    private final LinearLayout bgmRow;
    private final TextView bgmTitle;
    private final Button bgmPlay,bgmNext;
    private final Meter small;
    private Broadcast job;
    private boolean open;
    private float xRatio,yRatio;
    private int left,top,right,bottom;
    private final int[] origin=new int[2];
    private final Rect visible=new Rect();
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private GradientDrawable box(int bg,int line){
        GradientDrawable d=new GradientDrawable();d.setColor(bg);d.setCornerRadius(dp(13));d.setStroke(dp(1),line);return d;
    }
    private LinearLayout group(boolean row){
        LinearLayout g=new LinearLayout(host);g.setOrientation(row?LinearLayout.HORIZONTAL:LinearLayout.VERTICAL);
        g.setGravity(Gravity.CENTER_VERTICAL);return g;
    }
    private TextView text(String name,int size,int color){
        TextView t=new TextView(host);t.setText(name);t.setTextSize(size);t.setTextColor(color);
        t.setSingleLine();t.setGravity(Gravity.CENTER_VERTICAL);return t;
    }
    private Button button(String name){
        Button b=new Button(host);b.setAllCaps(false);b.setText(name);b.setTextSize(13);
        b.setMinWidth(0);b.setMinimumWidth(0);b.setSingleLine();b.setPadding(0,0,0,0);
        b.setTextColor(MINT);b.setBackground(box(0xff243641,0xff365159));return b;
    }
    private void fill(LinearLayout parent,View v,int h){
        parent.addView(v,new LinearLayout.LayoutParams(0,dp(h),1));
    }
    FloatingMixer(Activity a,Window window,MicControl c){
        super(a);host=a;control=c;prefs=a.getSharedPreferences("floating-mixer",0);
        xRatio=prefs.getBoolean("right",true)?1:0;yRatio=prefs.getFloat("y",.42f);
        setVisibility(GONE);
        tab=group(false);tab.setPadding(dp(6),0,dp(6),dp(5));
        tab.setBackground(box(0xf2172936,0xff468d89));tab.setElevation(dp(5));
        icon=text("音",14,MINT);icon.setGravity(Gravity.CENTER);icon.setTypeface(Typeface.DEFAULT_BOLD);
        tab.addView(icon,-1,dp(36));small=new Meter();tab.addView(small,-1,dp(6));
        tab.setContentDescription("配信ミキサーを開く。上下に移動、内側へ引いて開く");
        tab.setOnClickListener(v->expand(true));tab.setOnTouchListener(new Drag(true));
        addView(tab,dp(44),dp(54));
        card=group(false);card.setPadding(dp(12),dp(6),dp(12),dp(10));
        card.setBackground(box(0xfa111b29,0xff436373));card.setElevation(dp(8));
        card.setClickable(true);card.setVisibility(GONE);addView(card,-2,-2);
        LinearLayout bar=group(true);card.addView(bar,-1,dp(42));
        title=text("⠿  配信ミキサー",14,MINT);title.setTypeface(Typeface.DEFAULT_BOLD);fill(bar,title,42);
        title.setContentDescription("ドラッグで移動。タップでミキサーの説明");
        title.setOnClickListener(v->help());title.setOnTouchListener(new Drag(false));
        Button info=button("？");info.setContentDescription("音量とメーターの説明");
        info.setOnClickListener(v->help());bar.addView(info,dp(38),dp(36));
        Button hide=button("端へ");hide.setOnClickListener(v->expand(false));
        hide.setOnLongClickListener(v->{help();return true;});bar.addView(hide,dp(56),dp(36));
        ScrollView scroll=new ScrollView(host);scroll.setVerticalScrollBarEnabled(true);
        card.addView(scroll,-1,-2);LinearLayout body=group(false);scroll.addView(body,-1,-2);
        for(int i=0;i<2;i++)strips[i]=new Strip(body,i);
        bgmRow=group(false);body.addView(bgmRow,-1,-2);
        strips[3]=new Strip(bgmRow,3);
        bgmTitle=text("",12,MINT);bgmTitle.setEllipsize(android.text.TextUtils.TruncateAt.END);
        bgmRow.addView(bgmTitle,-1,dp(24));
        LinearLayout row=group(true);bgmRow.addView(row,-1,dp(44));
        Button lists=button("リスト・設定");fill(row,lists,40);
        lists.setOnClickListener(v->{if(job!=null && job.bgm!=null)job.bgm.library.show(host,job);});
        bgmTitle.setOnClickListener(v->lists.performClick());
        bgmPlay=button("再生");fill(row,bgmPlay,40);
        bgmPlay.setOnClickListener(v->{if(job!=null && job.bgm!=null)job.bgm.toggle();});
        bgmNext=button("次の曲");fill(row,bgmNext,40);
        bgmNext.setOnClickListener(v->{if(job!=null && job.bgm!=null)job.bgm.next();});
        for(Button b:new Button[]{lists,bgmPlay,bgmNext})b.setOnLongClickListener(v->{BgmSettings.help(host);return true;});
        strips[2]=new Strip(body,2);
        LinearLayout actions=group(true);body.addView(actions,-1,dp(44));
        mic=button("マイク切");actions.addView(mic,dp(90),dp(40));
        mic.setOnClickListener(v->{if(job!=null)control.tap(job);});
        mic.setOnLongClickListener(v->job!=null && control.hold(job));
        duck=new CheckBox(host);duck.setText("声で入力音を下げる");duck.setTextSize(12);duck.setTextColor(WHITE);
        duck.setButtonTintList(ColorStateList.valueOf(MINT));fill(actions,duck,44);
        duck.setOnClickListener(v->{if(job!=null)job.mix.duck=duck.isChecked();});
        duck.setOnLongClickListener(v->{help();return true;});
        ViewGroup root=window.findViewById(android.R.id.content);
        root.addView(this,-1,-1);
    }
    private void help(){
        new AlertDialog.Builder(host).setTitle("配信ミキサー").setMessage(
            "上部をドラッグして移動。「端へ」で収納し、音タブをタップするか内側へ引くと戻ります。\n\n"+
            "マイクは100%が等倍です。入／切は下のボタン、オンのとき長押しで消音できます。\n\n"+
            "中央は現在送信中の入力音です。切替配信ではゲーム・動画・待機音などを別々に調整できます。「声で入力音を下げる」は話すと一時的に入力音とBGMを絞ります。\n\n"+
            "BGMは入力音と別に調整できます。0%は再生を続けたまま消音。「リスト・設定」で選曲・リピート・シャッフルを変更できます。動画とSTUDIOを映す間は自動休止します。\n\n"+
            "下段は合成後の配信全体の音量です。0%で配信は無音になります。手元の再生音量は変わりません。\n\n"+
            "棒と数値はピーク値です。0 dBFSに近いほど大きく、マイク・入力音・BGMは合成前、下段は音割れを抑えた後の値です。「音量制限」が続いたら、大きい方を下げてください。")
            .setPositiveButton("閉じる",null).show();
    }
    void bind(Broadcast next){
        if(next!=null && (!next.live || next.done || next.show.stopped))next=null;
        if(next==job)return;
        removeCallbacks(tick);job=next;
        setVisibility(job==null?GONE:VISIBLE);
        if(job!=null){for(Strip strip:strips)strip.dragging=false;expand(false);post(tick);}
    }
    void close(){bind(null);if(getParent() instanceof ViewGroup)((ViewGroup)getParent()).removeView(this);}
    protected void onDetachedFromWindow(){removeCallbacks(tick);super.onDetachedFromWindow();}
    protected void onAttachedToWindow(){super.onAttachedToWindow();if(job!=null){removeCallbacks(tick);post(tick);}}
    private void expand(boolean value){
        open=value;
        if(!open){xRatio=xRatio<.5f?0:1;save();}
        tab.setVisibility(open?GONE:VISIBLE);card.setVisibility(open?VISIBLE:GONE);
        requestLayout();if(job!=null)refresh();
    }
    private void save(){prefs.edit().putBoolean("right",xRatio>=.5f).putFloat("y",yRatio).apply();}
    protected void onMeasure(int w,int h){
        int width=MeasureSpec.getSize(w),height=MeasureSpec.getSize(h);
        setMeasuredDimension(width,height);
        left=top=0;right=width;bottom=height;
        if(isAttachedToWindow()){
            getLocationOnScreen(origin);getWindowVisibleDisplayFrame(visible);
            if(visible.intersect(origin[0],origin[1],origin[0]+width,origin[1]+height)){
                left=visible.left-origin[0];top=visible.top-origin[1];
                right=visible.right-origin[0];bottom=visible.bottom-origin[1];
            }
        }
        tab.measure(MeasureSpec.makeMeasureSpec(dp(44),MeasureSpec.EXACTLY),MeasureSpec.makeMeasureSpec(dp(54),MeasureSpec.EXACTLY));
        card.measure(MeasureSpec.makeMeasureSpec(Math.min(dp(308),right-left),MeasureSpec.EXACTLY),
                     MeasureSpec.makeMeasureSpec(bottom-top,MeasureSpec.AT_MOST));
    }
    protected void onLayout(boolean changed,int l,int t,int r,int b){
        View target=open?card:tab;
        target.layout(0,0,target.getMeasuredWidth(),target.getMeasuredHeight());place(target);
    }
    private int roomX(View v){return Math.max(0,right-left-v.getWidth());}
    private int roomY(View v){return Math.max(0,bottom-top-v.getHeight());}
    private void place(View v){v.setX(left+xRatio*roomX(v));v.setY(top+yRatio*roomY(v));}
    private float ratio(float value,int range){return Math.max(0,Math.min(1,value/Math.max(1,range)));}
    private final class Drag implements OnTouchListener {
        final boolean edge;
        float x,y,startX,startY;boolean moving;
        Drag(boolean mini){edge=mini;}
        public boolean onTouch(View handle,MotionEvent e){
            View v=edge?tab:card;
            float dx=e.getRawX()-x,dy=e.getRawY()-y;
            switch(e.getActionMasked()){
                case MotionEvent.ACTION_DOWN:
                    x=e.getRawX();y=e.getRawY();startX=v.getX();startY=v.getY();moving=false;return true;
                case MotionEvent.ACTION_MOVE:
                    if(Math.max(Math.abs(dx),Math.abs(dy))>ViewConfiguration.get(host).getScaledTouchSlop())moving=true;
                    if(moving){
                        if(!edge && roomX(v)>0)xRatio=ratio(startX+dx-left,roomX(v));
                        if(roomY(v)>0)yRatio=ratio(startY+dy-top,roomY(v));
                        place(v);
                    }
                    return true;
                case MotionEvent.ACTION_UP:
                    if(!moving)handle.performClick();
                    else if(edge && (xRatio>.5f?-dx:dx)>dp(22))expand(true);
                    else save();
                    return true;
                default:return true;
            }
        }
    }
    private static int db(int peak){return peak==0?-100:Math.round((float)(20*Math.log10(peak/32768.0)));}
    private static String reading(int n){return (n==0?"−∞":String.valueOf(db(n)))+" dBFS";}
    static String status(Broadcast job){
        Commentary mix=job.mix;
        Commentary.Meters m=mix.meters;
        if(!m.fresh(System.nanoTime()))return "音声の更新待ち";
        return (mix.mic.sending()?"マイク "+reading(m.mic):mix.mic.status())+
            "　入力音 "+reading(m.input)+(job.bgm==null?"":"　BGM "+reading(m.bgm))+"\n配信出力 "+reading(m.output)+"　画面端の「音」で調整";
    }
    private static int color(int db){return db>=-2?RED:db>=-12?AMBER:MINT;}
    private final class Meter extends View {
        final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
        int value=-100;
        Meter(){super(host);}
        void level(int d){if(value!=d){value=d;invalidate();}}
        protected void onDraw(Canvas canvas){
            float w=getWidth(),h=getHeight();int count=w<dp(50)?10:40;float step=w/count;
            for(int i=0;i<count;i++){
                int d=(int)(-60+i*step*60/w);
                paint.setColor(d<value?color(d):0xff324255);
                canvas.drawRoundRect(i*step,0,(i+1)*step-dp(1),h,dp(1),dp(1),paint);
            }
        }
    }
    private int source(){
        return job.mode==Broadcast.SWITCH && job.desk!=null?job.desk.route.live():-1;
    }
    private String label(int s){
        if(s>=0)return SOURCES[s];
        switch(job.mode){
            case Broadcast.FILE:return "動画音";
            case Broadcast.STUDIO:return "作品音";
            case Broadcast.SCREEN:return "画面の音";
            case Broadcast.USB:return "USB音";
            case Broadcast.CAST:return "iPhone音";
            case Broadcast.ANDROID_CAST:return "Android音";
            default:return "入力音";
        }
    }
    private void set(TextView t,String value){if(!value.contentEquals(t.getText()))t.setText(value);}
    private final class Strip implements SeekBar.OnSeekBarChangeListener {
        final int row;final TextView name,gain,peak;final SeekBar slider;final Meter meter;
        boolean dragging;int channel=-1;
        Strip(LinearLayout parent,int index){
            row=index;
            LinearLayout line=group(true);parent.addView(line,-1,dp(26));
            name=text("",13,WHITE);fill(line,name,26);
            gain=text("",13,WHITE);gain.setGravity(Gravity.END|Gravity.CENTER_VERTICAL);line.addView(gain,dp(49),dp(26));
            peak=text("",12,MINT);peak.setGravity(Gravity.END|Gravity.CENTER_VERTICAL);line.addView(peak,dp(90),dp(26));
            meter=new Meter();parent.addView(meter,-1,dp(8));
            slider=new SeekBar(host);slider.setMax(row==0?200:100);slider.setSplitTrack(false);
            slider.setThumbTintList(ColorStateList.valueOf(WHITE));slider.setProgressTintList(ColorStateList.valueOf(MINT));
            slider.setProgressBackgroundTintList(ColorStateList.valueOf(0xff486077));
            slider.setOnSeekBarChangeListener(this);parent.addView(slider,-1,dp(40));
        }
        public void onProgressChanged(SeekBar b,int value,boolean user){
            if(!user || job==null)return;
            if(row==0)job.mix.voice=value;
            else if(row==1)job.mix.setLevel(channel,value);
            else if(row==3){job.mix.bgmVolume=value;BgmSettings.volume(host,value);}
            else job.mix.master=value;
            set(gain,value+"%");
        }
        public void onStartTrackingTouch(SeekBar b){dragging=true;}
        public void onStopTrackingTouch(SeekBar b){dragging=false;}
        void show(String title,int amount,int sample,int s){
            if(!dragging){
                if(channel!=s || !title.contentEquals(name.getText())){
                    channel=s;name.setText(title);slider.setContentDescription(title+"の音量（%）");
                }
                if(slider.getProgress()!=amount)slider.setProgress(amount);
                set(gain,amount+"%");
            }
            int d=db(channel==s?sample:0);
            meter.level(d);set(peak,reading(channel==s?sample:0));if(peak.getCurrentTextColor()!=color(d))peak.setTextColor(color(d));
        }
    }
    private void refresh(){
        Commentary mix=job.mix;Commentary.Meters m=mix.meters;
        long now=System.nanoTime();boolean fresh=m.fresh(now),limited=fresh && now<m.limitedUntil && mix.master!=0;
        int out=fresh?m.output:0;
        if(!open){
            small.level(db(out));icon.setTextColor(mix.master==0?RED:limited?AMBER:MINT);
            set(icon,mix.master==0?"消音":"音");return;
        }
        int s=source();boolean same=fresh && (s<0 || m.source==s);
        boolean disabled=!job.program && (s<0 || s==VIDEO || s==STUDIO || s==GAME);
        set(title,mix.master==0?"⠿  配信消音中":limited?"⠿  音量制限":"⠿  配信ミキサー");
        title.setTextColor(mix.master==0?RED:limited?AMBER:MINT);
        strips[0].show("マイク",mix.voice,fresh?m.mic:0,-1);
        strips[1].show(label(s)+(disabled?"・切":same && m.ducking?" ↓":""),mix.level(s),same?m.input:0,s);
        BgmPlayer bgm=job.bgm;
        bgmRow.setVisibility(bgm==null || job.castOut!=null?GONE:VISIBLE);
        if(bgmRow.getVisibility()==VISIBLE){
            strips[3].show("BGM・"+bgm.status()+(m.ducking && m.bgm>0?" ↓":""),mix.bgmVolume,fresh?m.bgm:0,-1);
            set(bgmTitle,bgm.caption());
            set(bgmPlay,bgm.active()?(bgm.paused()?"再開":"一時停止"):"再生");
            boolean available=bgm.library.current()!=null;
            bgmPlay.setEnabled(available);bgmNext.setEnabled(available);
            bgmPlay.setAlpha(available?1f:.4f);bgmNext.setAlpha(available?1f:.4f);
        }
        strips[2].show("配信出力",mix.master,out,-1);
        if(duck.isChecked()!=mix.duck)duck.setChecked(mix.duck);
        control.update(mic,job);
    }
    private final Runnable tick=new Runnable(){
        public void run(){
            if(job==null)return;
            if(job.done || job.show.stopped){bind(null);return;}
            boolean active=isShown() && hasWindowFocus();
            if(active)refresh();
            postDelayed(this,!active?400:open?80:160);
        }
    };
}
