package online.vtuder.vcapture;

import java.util.Locale;

/** Immutable voice effector settings. The recording thread only ever sees a complete set. */
final class VoiceSettings {
    static final int PITCH=0,FORMANT=1,REVERB=2,GAIN=3,
        GATE=4,GATE_ATTACK=5,GATE_HOLD=6,GATE_RELEASE=7,GATE_FLOOR=8,
        NOISE=9,NOISE_LINK=10,
        LOW_HZ=11,LOW=12,MID_HZ=13,MID_Q=14,MID=15,HIGH_HZ=16,HIGH=17,
        COMP=18,COMP_RATIO=19,COMP_ATTACK=20,COMP_RELEASE=21,COMP_KNEE=22,COMP_MAKEUP=23,
        LIFT=24,CEILING=25,LOOKAHEAD=26,LIMIT_RELEASE=27,ROOM=28,COUNT=29;
    private static final float[] MIN={-12,-12,0,0, -80,.5f,0,10,0, 0,-80, 40,-12,200,.3f,-12,1500,-12, -60,1,.5f,20,0,0, 0,-12,0,10, 0};
    private static final float[] MAX={ 12, 12,1,1.5f, 0,40,400,800,1, 1,0, 800,12,4000,8,12,16000,12, 0,20,80,1000,40,24, 1,0,15,400, 1};
    /** Gate -80, expander link -80, ratio 1 and ceiling 0 mean "not used". */
    private static final float[] PLAIN={0,0,0,1, -80,2,40,80,.05f, 0,-80, 200,0,1000,.8f,0,5000,0, -19,1,8,180,8,0, 0,0,2,60, .7f};
    static final String[] CHAINS={"なし","配信","歌","通話","待機"};
    static final String[] CHAIN_NOTES={"音量やノイズの処理をしません","トーク向け。ノイズを抑え、音量差をならします",
        "語尾を残しつつ厚みを出します","声を前に、ファンの音を後ろへ","離席中。ゲートを強めて部屋の音を落とします"};
    // GATE .. LIMIT_RELEASE, in index order.
    private static final float[][] RACK={
        {-80,2,40,80,.05f, 0,-80,       200,0,1000,.8f,0,5000,0,           -19,1,8,180,8,0,  0, 0,2,60},
        {-38,2,40,80,.08f, .45f,-38,    200,-1,1000,.8f,1.5f,5000,1,       -18,4,8,150,8,2,  0, -1.5f,2,60},
        {-42,2,80,120,.12f,.28f,-80,    180,1.5f,1100,.7f,.5f,6500,2,      -16,3,12,220,10,1,0, -3,3,80},
        {-34,2,30,60,.05f, .55f,-36,    160,-2.5f,1250,.9f,2,5500,-.5f,    -20,5,6,120,6,3,  0, -1,1,50},
        {-28,2,20,40,.03f, .65f,-30,    200,0,1000,.8f,0,5000,0,           -19,1,8,180,8,0,  0, -1,1,40}};
    static final String[] TONES={"そのまま","スタジオ","ラジオ","ホール","ささやき","明るい声"};
    private static final float[][] TONE={{0,0,.05f},{0,1,.16f},{0,4,.08f},{0,0,.42f},{-1,-3,.22f},{1,6,.12f}};

    final boolean on;
    final int chain,tone;
    private final float[] values;
    private final float[] room;
    final int roomRate;
    private VoiceSettings(boolean on,int chain,int tone,float[] values,float[] room,int roomRate){
        this.on=on;this.chain=chain;this.tone=tone;this.values=values;this.room=room;this.roomRate=roomRate;
    }
    static VoiceSettings initial(){return new VoiceSettings(false,0,0,PLAIN.clone(),null,0).chain(1).tone(0);}
    float get(int key){return values[key];}
    static float min(int key){return MIN[key];}
    static float max(int key){return MAX[key];}
    boolean hasRoom(){return room!=null;}
    /** Learned magnitude for one spectrum bin at the current sample rate. */
    float room(int bin,int rate){
        if(room==null)return 0;
        int source=Math.round(bin*(float)rate/roomRate);
        return source<room.length?room[source]:0;
    }
    VoiceSettings enabled(boolean value){return new VoiceSettings(value,chain,tone,values,room,roomRate);}
    VoiceSettings with(int key,float value){
        float[] next=values.clone();next[key]=clamp(key,value);
        return new VoiceSettings(on,chain,tone,next,room,roomRate);
    }
    VoiceSettings chain(int id){
        float[] next=values.clone();System.arraycopy(RACK[id],0,next,GATE,RACK[id].length);
        return new VoiceSettings(on,id,tone,next,room,roomRate);
    }
    VoiceSettings tone(int id){
        float[] next=values.clone();System.arraycopy(TONE[id],0,next,PITCH,3);
        return new VoiceSettings(on,chain,id,next,room,roomRate);
    }
    VoiceSettings learned(float[] magnitudes,int rate){
        return new VoiceSettings(on,chain,tone,values,magnitudes==null?null:magnitudes.clone(),rate);
    }
    private static float clamp(int key,float v){
        return Float.isNaN(v)?PLAIN[key]:Math.max(MIN[key],Math.min(MAX[key],v));
    }
    String encode(){
        StringBuilder s=new StringBuilder("1;").append(on?1:0).append(';').append(chain).append(';').append(tone).append(';');
        for(int i=0;i<COUNT;i++)s.append(i==0?"":",").append(values[i]);
        s.append(';').append(roomRate).append(';');
        if(room!=null)for(int i=0;i<room.length;i++)s.append(i==0?"":",").append(String.format(Locale.ROOT,"%.4g",room[i]));
        return s.toString();
    }
    /** Anything unreadable falls back to the initial state, which is off. */
    static VoiceSettings decode(String text){
        try{
            String[] part=text.split(";",-1),number=part[4].split(",");
            if(!part[0].equals("1") || part.length!=7 || number.length!=COUNT)return initial();
            int chain=Integer.parseInt(part[2]),tone=Integer.parseInt(part[3]),rate=Integer.parseInt(part[5]);
            if(chain<0 || chain>=RACK.length || tone<0 || tone>=TONE.length)return initial();
            float[] v=new float[COUNT];
            for(int i=0;i<COUNT;i++)v[i]=clamp(i,Float.parseFloat(number[i]));
            float[] room=null;
            if(!part[6].isEmpty()){
                String[] bins=part[6].split(",");
                if(bins.length!=VoiceFx.BINS || rate<8000)return initial();
                room=new float[bins.length];
                for(int i=0;i<room.length;i++){
                    room[i]=Float.parseFloat(bins[i]);
                    if(!(room[i]>=0 && room[i]<1e6f))return initial();
                }
            }
            return new VoiceSettings(part[1].equals("1"),chain,tone,v,room,rate);
        }catch(RuntimeException e){return initial();}
    }
}
