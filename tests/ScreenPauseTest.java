package online.vtuder.vcapture;
public final class ScreenPauseTest {
    public static void main(String[] args){
        assert CastName.valid(" 配信用 １号 ").equals("配信用 １号");
        assert CastName.valid("あ".repeat(15))!=null && CastName.valid("あ".repeat(16))==null;
        assert CastName.valid("a".repeat(46))!=null && CastName.valid("b".repeat(47))==null;
        for(String s:new String[]{null,"","　 ","@host","a.b","a\nb","name🎁","foo\u202ebar"})
            assert CastName.valid(s)==null;
        ScreenPause p=new ScreenPause(true,40);
        assert !p.hidden() && p.request(20)==-1 && p.mask==40;
        assert p.message.equals("今通知を開いてます、見られて困るエロイプのお誘いとかあるかもしれないので見せられないよ！");
        p.checking=true;assert p.hidden();p.checking=false;
        p.hide();assert p.hidden() && !p.confirmed();p.submitted();assert p.confirmed();
        int old=p.request(100);assert p.resuming() && p.hidden() && !p.finish(old,5099);
        p.hide();assert !p.resuming() && !p.finish(old,5500) && p.hidden();
        int now=p.request(6000);assert !p.finish(old,12000);
        assert p.finish(now,11000) && !p.hidden() && !p.resuming() && !p.confirmed();
        ScreenPause n=new ScreenPause(false,-3);assert n.mask==0 && n.message.equals(ScreenPause.SHORT);
        assert !n.id.equals(p.id);
        for(int fps:new int[]{1,8,15,24,30,60}){
            FrameDelay q=new FrameDelay(fps);
            long[] data=new long[q.slots];
            for(int i=0;i<fps*5;i++){
                long ms=i*1000L/fps;data[q.index()]=ms;
                int slot=q.push(ms);
                if(ms<750)assert slot<0;
                else assert slot>=0 && ms-data[slot]>=750 && ms-data[slot]<751+1000/fps;
            }
            q.reset();assert q.push(6000)<0 && q.push(6749)<0 && q.push(6750)>=0;
        }
        ScreenPause g=new ScreenPause(true,0,true,true);
        short[] pcm=new short[72000];java.util.Arrays.fill(pcm,(short)9);
        g.audio(pcm,72000,48000);for(short v:pcm)assert v==0;
        g.audio(pcm,2,48000);assert pcm[0]==9 && pcm[1]==9;
        g.detect(false);assert g.hidden();
        int token=g.request(400);g.detect(true);assert !g.finish(token,6000);
        assert g.finish(g.request(8000),13000);
        g.audio(pcm,72000,48000);for(short v:pcm)assert v==0;
        n.detect(true);n.detect(false);assert !n.hidden();
        g=new ScreenPause(false,0,true,false);g.detect(true);assert !g.hidden();g.detect(false);assert g.hidden();
        g=new ScreenPause(false,0,false,true);g.detect(false);assert !g.hidden();g.detect(true);assert g.hidden();
        System.out.println("PASS 750ms video quarantine 1-60fps, PCM flush, arrival and shade, isolation, stale resume");
        System.out.println("PASS cast names and UTF-8 byte limits, privacy card, 5 sec delay, stale resume, cancel, reset");
    }
}
