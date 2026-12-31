package online.vtuder.vcapture;

/** Uses the local microphone envelope only. Gift amount is per notification. */
final class AvatarMotion {
    static float level(boolean live,int peak,int gain,float previous){
        return live?Math.max(peak*gain*.01f,previous*.42f):0;
    }
    static int mouth(float envelope){return envelope>=3200?2:envelope>=600?1:0;}
    static int classify(boolean event,boolean gift,long price,long count){
        if(!gift)return event?2:1;
        return price>0 && count>0 && price>999/count?4:3;
    }
    static String pose(int n){
        switch(n){
            case 1:return "首をかしげる";
            case 2:return "ピンッ";
            case 3:return "うれしい";
            case 4:return "両手を広げる";
            case 5:return "うとうと";
            default:return "";
        }
    }
    static String label(int n){
        switch(n){
            case 1:return "コメント";
            case 2:return "初訪問";
            case 3:return "ギフト";
            case 4:return "大きなギフト";
            case 5:return "うとうと";
            default:return "";
        }
    }
}
