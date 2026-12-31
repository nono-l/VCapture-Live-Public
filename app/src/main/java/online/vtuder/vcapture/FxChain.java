package online.vtuder.vcapture;

import java.util.*;

/** An immutable effect list, applied from the top. The audio thread only ever sees a complete list. */
final class FxChain {
    static final int LIMIT=16,LOWEST=20,HIGHEST=20000;
    /** One adjustable value. A unit of "sw" is an on/off switch, "key" and "scale" are choices. */
    static final class Param {
        final String name,unit;final float min,max,step,initial;
        Param(String name,float min,float max,float step,float initial,String unit){
            this.name=name;this.min=min;this.max=max;this.step=step;this.initial=initial;this.unit=unit;
        }
        float clamp(float v){return Float.isNaN(v)?initial:Math.max(min,Math.min(max,v));}
        String show(float v){
            if(name.equals("下限") && v<=LOWEST || name.equals("上限") && v>=HIGHEST)return "なし";
            if(unit.equals("sw"))return v>=.5f?"オン":"オフ";
            if(unit.equals("key"))return KEYS[Math.round(v)];
            if(unit.equals("scale"))return SCALES[Math.round(v)];
            if(unit.equals("%"))return Math.round(v*100)+"%";
            if(unit.equals("Hz"))return v>=1000?String.format(Locale.ROOT,"%.1f kHz",v/1000):Math.round(v)+" Hz";
            String n=step<.1f?String.format(Locale.ROOT,"%.2f",v):step<1?String.format(Locale.ROOT,"%.1f",v):String.valueOf(Math.round(v));
            if(n.matches("-0\\.?0*"))n=n.substring(1);
            return n+(unit.isEmpty()?"":" "+unit);
        }
    }
    static final String[] KEYS={"C","C#","D","D#","E","F","F#","G","G#","A","A#","B"},SCALES={"半音","長調","短調"};
    static final class Kind {
        final String id,name,role;final Param[] params;
        /** Every kind ends with the range it works on. Sound outside the range passes unchanged. */
        Kind(String id,String name,String role,Param... own){
            this.id=id;this.name=name;this.role=role;params=Arrays.copyOf(own,own.length+2);
            params[own.length]=p("下限",LOWEST,16000,1,LOWEST,"Hz");params[own.length+1]=p("上限",40,HIGHEST,1,HIGHEST,"Hz");
        }
        int index(String param){for(int i=0;i<params.length;i++)if(params[i].name.equals(param))return i;throw new IllegalArgumentException(id+"."+param);}
    }
    private static Param p(String name,double min,double max,double step,double initial,String unit){
        return new Param(name,(float)min,(float)max,(float)step,(float)initial,unit);
    }
    private static final Param MIX=p("混ぜ",0,1,.01,1,"%"),HZ=p("周波数",40,16000,1,1000,"Hz");
    private static Param[] cut(double hz,double q){return new Param[]{p("周波数",20,16000,1,hz,"Hz"),p("鋭さ",.3,18,.1,q,""),p("スロープ",12,48,12,12,"dB/oct")};}
    static final Kind[] KINDS={
        new Kind("gain","ゲイン","音量を上げ下げする。何段でも置ける",p("音量",-24,24,.5,0,"dB")),
        new Kind("gate","ノイズゲート","一定より小さい音を閉じる",p("スレッショルド",-80,0,.5,-36,"dB"),p("アタック",.5,40,.5,2,"ms"),
            p("ホールド",0,400,5,40,"ms"),p("リリース",10,800,5,80,"ms"),p("フロア",0,1,.01,.05,"%"),MIX),
        new Kind("denoise","ノイズ抑制","低いゴロゴロと高いヒスを減らす。声向けで、ベースの低音も減る",p("攻撃性",0,1,.01,.4,"%"),
            p("ゲート連動",0,1,1,0,"sw"),p("連動スレッショルド",-80,0,1,-38,"dB"),MIX),
        new Kind("room","部屋の音を引く","覚えたファンやテレビの音を引く。約21ms遅れる",p("引く量",0,1,.01,.7,"%")),
        new Kind("howl","ハウリングキャンセラー","鳴きそうな音を自動で切る。楽器の伸びる音も切るため声向け",p("速さ",0,1,.01,.5,"%"),p("深さ",0,1,.01,.55,"%"),p("ホールド",0,1,.01,.45,"%")),
        new Kind("eq3","3バンドEQ","低音・中音・高音のバランス",p("低 周波数",40,800,1,200,"Hz"),p("低 ゲイン",-12,12,.5,0,"dB"),
            p("中 周波数",200,4000,1,1000,"Hz"),p("中 鋭さ",.3,8,.1,.8,""),p("中 ゲイン",-12,12,.5,0,"dB"),p("高 周波数",1500,16000,1,5000,"Hz"),p("高 ゲイン",-12,12,.5,0,"dB")),
        new Kind("compressor","コンプレッサー","大きい音を抑えて粒をそろえる",p("スレッショルド",-60,0,.5,-19,"dB"),p("レシオ",1,20,.1,6,": 1"),p("アタック",.5,80,.5,8,"ms"),
            p("リリース",20,1000,5,180,"ms"),p("ニー",0,40,.5,8,"dB"),p("メイクアップ",0,24,.5,0,"dB"),MIX),
        new Kind("upward","アップワードコンプレッサー","小さい音を持ち上げる",p("スレッショルド",-80,0,.5,-18,"dB"),p("レシオ",1,8,.1,2,": 1"),p("アタック",.5,80,.5,8,"ms"),p("リリース",10,800,5,100,"ms"),MIX),
        new Kind("expander","エキスパンダー","小さい不要な音をさらに小さくする",p("スレッショルド",-80,0,.5,-40,"dB"),p("レシオ",1,8,.1,2,": 1"),p("アタック",.5,80,.5,5,"ms"),p("リリース",10,800,5,80,"ms"),MIX),
        new Kind("limiter","リミッター","ピークに上限を付ける",p("シーリング",-12,0,.1,-3.4,"dB"),p("ルックアヘッド",0,15,.1,2,"ms"),p("リリース",10,400,5,60,"ms"),p("メイクアップ",0,24,.5,0,"dB"),MIX),
        new Kind("phase","位相反転","音の極性を反転する"),
        new Kind("lowpass","ここより上を消す","ローパス",cut(8000,.7)),
        new Kind("highpass","ここより下を消す","ハイパス",cut(80,.7)),
        new Kind("notch","この付近を消す","ノッチ",cut(1000,6)),
        new Kind("bandpass","この帯だけ残す","バンドパス",HZ,p("鋭さ",.3,18,.1,1.4,"")),
        new Kind("peak","この帯を上げ下げ","ピーク",HZ,p("鋭さ",.3,18,.1,1.4,""),p("ゲイン",-18,18,.5,6,"dB")),
        new Kind("reverb","リバーブ","残響を足す",p("残響の量",0,1,.01,.44,"%"),p("長さ",.4,4,.1,1.2,"秒"),p("プリディレイ",0,80,1,18,"ms"),
            p("明るさ",0,1,.01,.62,"%"),p("サイズ",0,1,.01,.4,"%"),p("ローカット",40,400,1,120,"Hz"),p("ハイカット",1500,16000,1,8500,"Hz")),
        new Kind("delay","ディレイ","やまびこを足す",p("ディレイの量",0,1,.01,.39,"%"),p("タイム",20,1800,1,280,"ms"),p("フィードバック",0,1,.01,.32,"%"),
            p("ローカット",40,400,1,90,"Hz"),p("ハイカット",800,16000,1,6500,"Hz"),p("ドライブ",0,1,.01,0,"%"),p("揺れの深さ",0,1,.01,.08,"%"),p("揺れの速さ",.1,8,.05,.65,"Hz ")),
        new Kind("offset","音をずらす","繰り返しなしで後ろへずらす",p("ずらした音の割合",0,1,.01,1,"%"),p("ずらす時間",5,1500,1,80,"ms")),
        new Kind("deess","ディエッサー","サ行や弦の擦れる音を潰す",p("潰す量",0,1,.01,.78,"%"),p("始める大きさ",-60,0,.5,-24,"dB"),p("潰し方",1.5,20,.1,6,": 1"),
            p("立ち上がり",.2,20,.1,1.5,"ms"),p("戻り",10,250,5,55,"ms")),
        new Kind("formant","フォルマント","母音の響きを付ける",p("強さ",-18,18,.5,6,"dB"),p("F1",200,1200,1,700,"Hz"),p("F2",500,3200,1,1200,"Hz"),p("F3",1400,4500,1,2500,"Hz"),
            p("F1 鋭さ",.4,8,.1,1.2,""),p("F2 鋭さ",.4,8,.1,1,""),p("F3 鋭さ",.4,8,.1,.9,""),p("声道の長さ",0,1,.01,.5,"%"),MIX),
        new Kind("pitch","ピッチシフト","音の高さを変える。混ぜるとハモリやオクターバーになる。約30ms遅れる",p("半音",-12,12,1,0,"半音"),p("微調整",-50,50,1,0,"セント"),MIX),
        new Kind("autotune","キーに吸いつける","単音の高さをキーの音へ寄せる。約30ms遅れる",p("キー",0,11,1,0,"key"),p("スケール",0,2,1,1,"scale"),p("吸いつき",0,1,.01,.72,"%"),p("速さ",0,1,.01,.55,"%"),MIX)
    };
    static int kind(String id){for(int i=0;i<KINDS.length;i++)if(KINDS[i].id.equals(id))return i;return -1;}

    static final class Slot {
        final int id,kind;final boolean on;private final float[] value;
        private Slot(int id,int kind,boolean on,float[] value){this.id=id;this.kind=kind;this.on=on;this.value=value;}
        Kind type(){return KINDS[kind];}
        float get(int i){return value[i];}
        float low(){return value[value.length-2];}
        float high(){return value[value.length-1];}
        boolean everywhere(){return low()<=LOWEST && high()>=HIGHEST;}
        private String range(){Param[] p=type().params;return low()<=LOWEST?p[p.length-1].show(high())+"より下":high()>=HIGHEST?p[p.length-2].show(low())+"より上":p[p.length-2].show(low())+"〜"+p[p.length-1].show(high());}
        float get(String name){return value[type().index(name)];}
        private Slot with(int i,float v){float[] n=value.clone();n[i]=type().params[i].clamp(v);return new Slot(id,kind,on,n);}
        /** The two values that say most about this step. */
        String summary(){
            StringBuilder s=new StringBuilder(everywhere()?"":"【"+range()+"だけ】");Param[] all=type().params;
            int shown=Math.min(2,all.length-2);
            if(type().id.equals("eq3"))return s+"低 "+all[1].show(value[1])+" ・ 中 "+all[4].show(value[4])+" ・ 高 "+all[6].show(value[6]);
            for(int i=0;i<shown;i++)s.append(i==0?"":" ・ ").append(all[i].name).append(' ').append(all[i].show(value[i]));
            return s.toString();
        }
    }
    final List<Slot> slots;
    /** Numbers are never shared, so a screen for one input cannot change a step of another. */
    private static final java.util.concurrent.atomic.AtomicInteger NEXT=new java.util.concurrent.atomic.AtomicInteger(1);
    static final FxChain EMPTY=new FxChain(Collections.emptyList());
    private FxChain(List<Slot> slots){this.slots=Collections.unmodifiableList(slots);}
    Slot find(int id){for(Slot s:slots)if(s.id==id)return s;return null;}
    private int at(int id){for(int i=0;i<slots.size();i++)if(slots.get(i).id==id)return i;return -1;}
    boolean full(){return slots.size()>=LIMIT;}
    /** Adds to the bottom, so it is applied last. Values are name, number pairs. */
    FxChain add(String kind,Object... values){
        int k=kind(kind);if(k<0)throw new IllegalArgumentException(kind);
        if(full())return this;
        float[] v=new float[KINDS[k].params.length];
        for(int i=0;i<v.length;i++)v[i]=KINDS[k].params[i].initial;
        for(int i=0;i<values.length;i+=2){int n=KINDS[k].index((String)values[i]);v[n]=KINDS[k].params[n].clamp(((Number)values[i+1]).floatValue());}
        List<Slot> list=new ArrayList<>(slots);list.add(new Slot(NEXT.getAndIncrement(),k,true,v));return new FxChain(list);
    }
    private FxChain replace(int id,Slot s){List<Slot> list=new ArrayList<>(slots);int i=at(id);if(i<0)return this;list.set(i,s);return new FxChain(list);}
    FxChain set(int id,int param,float value){Slot s=find(id);return s==null?this:replace(id,s.with(param,value));}
    FxChain reset(int id){
        Slot s=find(id);if(s==null)return this;
        for(int i=0;i<s.value.length;i++)s=s.with(i,s.type().params[i].initial);
        return replace(id,s);
    }
    FxChain enable(int id,boolean on){Slot s=find(id);return s==null?this:replace(id,new Slot(id,s.kind,on,s.value));}
    FxChain remove(int id){int i=at(id);if(i<0)return this;List<Slot> list=new ArrayList<>(slots);list.remove(i);return new FxChain(list);}
    FxChain move(int id,int by){
        int i=at(id),to=i+by;if(i<0 || to<0 || to>=slots.size())return this;
        List<Slot> list=new ArrayList<>(slots);list.add(to,list.remove(i));return new FxChain(list);
    }
    /** Listen to one step alone without changing what is saved. */
    FxChain solo(int id){
        if(find(id)==null)return this;
        List<Slot> list=new ArrayList<>();for(Slot s:slots)list.add(new Slot(s.id,s.kind,s.id==id,s.value));return new FxChain(list);
    }
    String encode(){
        StringBuilder s=new StringBuilder("fx2");
        for(Slot t:slots){
            s.append('|').append(t.type().id).append(',').append(t.on?1:0);
            for(float v:t.value)s.append(',').append(v);
        }
        return s.toString();
    }
    /** Unknown steps are skipped and values are limited, so an old or damaged save cannot make a loud chain. */
    static FxChain decode(String text){
        FxChain chain=EMPTY;
        if(text==null || !text.startsWith("fx2"))return chain;
        for(String part:text.split("\\|")){
            String[] f=part.split(",");int k=kind(f[0]);
            if(k<0 || f.length<2 || chain.full())continue;
            chain=chain.add(f[0]);Slot s=chain.slots.get(chain.slots.size()-1);
            for(int i=0;i<s.value.length && i+2<f.length;i++)try{chain=chain.set(s.id,i,Float.parseFloat(f[i+2]));}catch(NumberFormatException ignored){}
            if(!f[1].equals("1"))chain=chain.enable(s.id,false);
        }
        return chain;
    }

    static final String[] PRESETS={"ベース クリーン","ベース オクターバー","配信トーク","歌","通話","離席・待機","ホール","ラジオ","テレビのある部屋で雑談"};
    static final String[] PRESET_NOTES={"低音を残して粒をそろえる","1オクターブ下を足して太くする","ノイズを抑えて音量差をならす","語尾を残しつつ厚みを出す","声を前に、ファンを後ろへ","ゲートを強めて部屋の音を落とす","歌に広い残響を足す","帯域を絞った声","話していない間のテレビ音を閉じる。ノイズゲートを開いて騒音に合わせる"};
    static FxChain preset(int n){
        switch(n){
            case 0:return EMPTY.add("highpass","周波数",30).add("compressor","スレッショルド",-22,"レシオ",4,"アタック",20,"リリース",150,"ニー",10)
                .add("eq3","低 周波数",90,"低 ゲイン",2,"中 周波数",400,"中 ゲイン",-1.5,"高 周波数",2500,"高 ゲイン",1.5).add("limiter","シーリング",-2,"ルックアヘッド",1);
            case 1:return EMPTY.add("highpass","周波数",25).add("compressor","スレッショルド",-24,"レシオ",5,"アタック",12,"リリース",160)
                .add("pitch","半音",-12,"混ぜ",.4).add("lowpass","周波数",5000).add("limiter","シーリング",-2,"ルックアヘッド",1);
            case 2:return EMPTY.add("gate","スレッショルド",-38,"フロア",.08).add("denoise","攻撃性",.45,"ゲート連動",1)
                .add("eq3","低 ゲイン",-1,"中 ゲイン",1.5,"高 ゲイン",1).add("compressor","スレッショルド",-18,"レシオ",4,"リリース",150,"メイクアップ",2).add("limiter","シーリング",-1.5);
            case 3:return EMPTY.add("gate","スレッショルド",-42,"ホールド",80,"リリース",120,"フロア",.12).add("denoise","攻撃性",.28)
                .add("eq3","低 周波数",180,"低 ゲイン",1.5,"中 周波数",1100,"中 鋭さ",.7,"中 ゲイン",.5,"高 周波数",6500,"高 ゲイン",2)
                .add("compressor","スレッショルド",-16,"レシオ",3,"アタック",12,"リリース",220,"ニー",10,"メイクアップ",1).add("limiter","シーリング",-3,"ルックアヘッド",3,"リリース",80);
            case 4:return EMPTY.add("gate","スレッショルド",-34,"ホールド",30,"リリース",60).add("denoise","攻撃性",.55,"ゲート連動",1,"連動スレッショルド",-36)
                .add("eq3","低 周波数",160,"低 ゲイン",-2.5,"中 周波数",1250,"中 鋭さ",.9,"中 ゲイン",2,"高 周波数",5500,"高 ゲイン",-.5)
                .add("compressor","スレッショルド",-20,"レシオ",5,"アタック",6,"リリース",120,"ニー",6,"メイクアップ",3).add("limiter","シーリング",-1,"ルックアヘッド",1,"リリース",50);
            case 5:return EMPTY.add("gate","スレッショルド",-28,"ホールド",20,"リリース",40,"フロア",.03).add("denoise","攻撃性",.65,"ゲート連動",1,"連動スレッショルド",-30).add("limiter","シーリング",-1,"ルックアヘッド",1,"リリース",40);
            case 6:return preset(3).add("reverb","残響の量",.42,"長さ",2,"サイズ",.8);
            case 8:return EMPTY.add("highpass","周波数",110,"スロープ",24).add("gate","スレッショルド",-34,"アタック",3,"ホールド",180,"リリース",160,"フロア",.04)
                .add("room","引く量",.6).add("eq3","低 周波数",180,"低 ゲイン",-2,"中 周波数",2500,"中 ゲイン",2)
                .add("compressor","スレッショルド",-18,"レシオ",2.5,"アタック",10,"リリース",180).add("limiter","シーリング",-1.5);
            default:return EMPTY.add("highpass","周波数",250,"スロープ",24).add("lowpass","周波数",4500,"スロープ",24).add("compressor","スレッショルド",-23,"レシオ",8).add("limiter");
        }
    }
}
