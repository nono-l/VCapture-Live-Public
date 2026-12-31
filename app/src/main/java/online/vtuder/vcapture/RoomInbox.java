package online.vtuder.vcapture;

import java.net.*;
import java.util.*;


/** Session-only queue. The renderer reads immutable items, never the network. */
final class RoomInbox {
    static final int OFF=0,PICK=1,AUTO=2;
    private static final java.util.concurrent.atomic.AtomicLong sequence=new java.util.concurrent.atomic.AtomicLong();
    static final class Entry {
        final long serial=sequence.incrementAndGet();
        final String name,text,group,image,uid;
        final long count,total,time,price;
        final boolean gift,estimate,event,listener,memo;
        boolean done;
        Entry(String who,String content,long n){this(who,content,n,n,"",-1,false);}
        Entry(String who,String content,long n,long all,String id,long sg,boolean approx){
            this(who,content,n,all,id,sg,approx,"");
        }
        Entry(String who,String content,long n,long all,String id,long sg,boolean approx,String art){
            this(who,content,n,all,id,sg,approx,art,"");
        }
        Entry(String who,String content,long n,long all,String id,long sg,boolean approx,String art,String uid){
            this(who,content,n,all,id,sg,approx,art,false,System.currentTimeMillis(),false,uid,false);
        }
        static Entry event(String message){return event(message,"");}
        static Entry event(String message,String uid){
            return new Entry("イベント",message,0,0,"",-1,false,"",true,System.currentTimeMillis(),false,uid,false);
        }
        private Entry(String who,String content,long n,long all,String id,long sg,boolean approx,String art,boolean isEvent,long stamp,boolean history,String user,boolean isMemo){
            memo=isMemo;
            uid=user;
            listener=history;
            event=isEvent;
            image=art;
            name=who;text=content;count=n;total=all;group=id;price=sg;estimate=approx;
            gift=n>0;time=stamp;
        }
        Entry value(long n,long all){return new Entry(name,text,n,all,group,price,estimate,image,uid);}
        Entry merge(Entry other,long all){
            if(other==null)return value(count,all);
            boolean unnamed=text.equals("ギフト") || text.startsWith("ギフト #");
            return new Entry(name,unnamed?other.text:text,count+other.count,all,group,
                price<0?other.price:price,price<0?other.estimate:estimate,image.isEmpty()?other.image:image,uid);
        }
        String cost(long n){
            if(price<0 || n>Long.MAX_VALUE/Math.max(1,price))return "価格不明";
            if(price==0)return "無料";
            return String.format(Locale.JAPAN,"%,d SG",price*n)+(estimate?"相当":"");
        }
        String unit(){return price>0?"単価 "+cost(1):cost(1);}
        String amount(){return "＋"+count+"個  "+cost(count)+"  ／ 累計 "+total+"個"+(count!=total && price>0?"  "+cost(total):"");}
        String remoteAmount(){
            String first=unit()+"　"+(done?"お礼済 ":"＋")+count+"個";
            if(price>0)first+="　合計 "+cost(count);
            return first+(total!=count?"\n累計 "+total+"個"+(price>0?"　"+cost(total):""):"");
        }
        String details(){
            if(!gift)return text;
            return text+"　"+unit()+"\n"+
                (done?"お礼済 ":"未対応 ＋")+count+"個  "+cost(count)+"　累計 "+total+"個  "+cost(total);
        }
        String line(){return event?text:name+"　"+text+(gift?"　"+amount():"");}
    }
    static final class Display {
        final Entry comment,gift;
        final long untilComment,untilGift;
        final boolean top;
        Display(Entry c,long ce,Entry g,long ge,boolean t){comment=c;untilComment=ce;gift=g;untilGift=ge;top=t;}
    }
    static final class Settings {
        final String room;
        final boolean enabled,top,gifts;
        final int mode;
        Settings(String s,boolean on,int m,boolean g,boolean up){
            room=s;enabled=on && !s.isEmpty();mode=m;gifts=g;top=up;
        }
    }
    static String normalize(String value){
        String raw=value.trim();
        if(raw.matches("[1-9][0-9]{0,11}"))return raw;
        if(raw.length()>1024)return "";
        try{
            URI u=URI.create(raw);
            if(!"https".equalsIgnoreCase(u.getScheme()) || u.getRawUserInfo()!=null || u.getPort()!=-1 ||
                !("www.showroom-live.com".equalsIgnoreCase(u.getHost()) || "showroom-live.com".equalsIgnoreCase(u.getHost())))return "";
            String path=u.getRawPath();
            if(path.equals("/room/profile") || path.equals("/room/profile/") || path.equals("/room/fan_club")){
                for(String q:u.getRawQuery().split("&"))if(q.matches("room_id=[1-9][0-9]{0,11}"))return q.substring(8);
                return "";
            }
            if(path.matches("/(r/)?[a-zA-Z0-9_.~-]{1,128}/?")){
                String slug=path.replaceFirst("^/(r/)?","").replaceFirst("/$","");
                if(!slug.equals(".") && !slug.equals(".."))return "https://www.showroom-live.com/r/"+slug;
            }
        }catch(RuntimeException ignored){}
        return "";
    }
    static String viewerId(org.json.JSONObject data){
        String uid=data.optString("u",data.optString("user_id",""));
        return uid.matches("[1-9][0-9]{0,19}")?uid:"";
    }
    static String clean(Object field,int limit){
        if(!(field instanceof String))return "";
        String s=(String)field;
        if(s.length()>limit)s=s.substring(0,s.offsetByCodePoints(0,Math.min(limit,s.codePointCount(0,s.length()))))+"…";
        return s.replaceAll("[\\p{Cntrl}\\u2028-\\u202e\\u2066-\\u2069]"," ").trim();
    }
    // History stays outside the pending queue. Only explicit selection can put it on air.
    private final LinkedHashMap<String,Entry> visits=new LinkedHashMap<>();
    private String stageState="";
    private String liveKey="";
    synchronized void newSubscription(RoomStream source,String key){
        if(!current(source))return;
        if(!liveKey.isEmpty() && !liveKey.equals(key)){visits.clear();forgetRemovedVisit();}
        liveKey=key;stageState="確認待ち";revision++;
    }
    synchronized String stageStatus(){return stageState.isEmpty()?"":"壇上API "+stageState;}
    synchronized void stageResult(RoomStream source,StageUsers task,Map<String,String> users,String label,long stamp){
        if(!current(source) || !source.activeStage(task))return;
        stageState=label;
        if(users!=null)addStage(users,stamp,false);
        revision++;
    }
    interface History { void record(String room,String kind,Entry e); }
    volatile History history;
    private void record(String kind,Entry e){
        History sink=history;
        if(sink!=null && active && !local && !closed && settings.enabled && !e.uid.isEmpty())
            sink.record(settings.room,kind,e);
    }
    private void addStage(Map<String,String> users,long stamp,boolean demo){
        Set<String> notified=new HashSet<>();
        for(String key:visits.keySet())if(!key.startsWith("api:"))notified.add(key.substring(0,key.indexOf(':')));
        for(Map.Entry<String,String> user:users.entrySet()){
            String uid=user.getKey(),key="api:"+uid;
            if(notified.contains(uid) || visits.containsKey(key))continue;
            visits.put(key,new Entry("壇上API・初確認",user.getValue(),0,0,"",-1,false,"",true,stamp,true,demo?"demo-stage":uid,false));
            record("stage",visits.get(key));
        }
        trimHistory();
    }
    private void trimHistory(){
        while(visits.size()>500)visits.remove(visits.keySet().iterator().next());
        forgetRemovedVisit();
    }
    private void forgetRemovedVisit(){
        Entry e=screen.comment;
        if(e!=null && e.listener && !visits.containsValue(e))hide(e);
    }
    private void resetHistory(){visits.clear();stageState="";liveKey="";}
    private static final java.util.regex.Pattern arrival=java.util.regex.Pattern.compile(
        "^.+(?:さん|様)が[ 　]*(初訪問|初入室|再入室|再訪問|再訪|[0-9０-９,，]+[ 　]*回目の?(?:訪問|入室|来訪)|入室|訪問|来訪|遊びに来ました)(?:しました|されました|です|してくれました)?[\\p{P}\\p{S}\\p{M}\\s　]*$");
    static String renamedVisit(String message,String alias){
        java.util.regex.Matcher m=arrival.matcher(message);
        // Unknown event formats can contain an arbitrary full display name. Only use a known suffix.
        return m.matches()?alias+"さんが"+message.substring(m.start(1)):alias;
    }
    static String visitClock(Entry e){
        java.text.SimpleDateFormat fmt=new java.text.SimpleDateFormat("HH:mm",Locale.JAPAN);
        fmt.setTimeZone(TimeZone.getTimeZone("Asia/Tokyo"));
        return fmt.format(new Date(e.time));
    }
    synchronized void visit(org.json.JSONObject data){
        String m=RoomEvents.message(data);
        if(closed || m.isEmpty())return;
        long raw=data.optLong("created_at",0);
        if(raw>=1356998400L && raw<4102444800L)raw*=1000L;
        addVisit(m,viewerId(data),raw);
    }
    private void addVisit(String m,String uid,long stamp){
        java.util.regex.Matcher match=arrival.matcher(m);
        if(!match.matches())return;
        String word=match.group(1);
        String tag=word.startsWith("初")?"初訪問":word.startsWith("再")?"再訪":"入室";
        if(word.contains("回目")){
            String n=java.text.Normalizer.normalize(word,java.text.Normalizer.Form.NFKC).replaceAll("[^0-9]","");
            tag="1".equals(n)?"初訪問":"再訪";
        }
        boolean fallback=stamp<1356998400000L || stamp>=4102444800000L;
        long time=fallback?System.currentTimeMillis():stamp;
        String prefix=uid+":"+m+":";
        String key=prefix+(fallback?"local:":"")+time;
        if(visits.containsKey(key))return;
        if(fallback)for(Map.Entry<String,Entry> old:visits.entrySet()){
            if(old.getKey().startsWith(prefix+"local:") && Math.abs(time-old.getValue().time)<2000)return;
        }
        if(!uid.isEmpty())visits.remove("api:"+uid);
        visits.put(key,new Entry(tag+(fallback?"・受信時刻":""),m,0,0,"",-1,false,"",true,time,true,uid,false));
        record("visit",visits.get(key));
        trimHistory();
        revision++;
    }
    private final LinkedList<Entry> items=new LinkedList<>();
    private final Map<String,Long> totals=new HashMap<>();
    private final Map<String,Entry> pending=new HashMap<>();
    private int comments,events,giftRows,skipped;
    private long units;
    final RoomEvents monitor=new RoomEvents();
    synchronized boolean observe(RoomStream source,String raw,org.json.JSONObject data){
        if(!current(source))return false;
        monitor.add(raw,data);visit(data);return true;
    }
    synchronized void webRequest(String path){
        if(active && !closed && !local && worker!=null)monitor.request(path);
    }
    private RoomStream worker;
    private String probe="";
    synchronized boolean testing(){return !probe.isEmpty();}
    synchronized String probeRoom(){return probe;}
    private void clearQueue(){
        items.clear();resetHistory();totals.clear();pending.clear();comments=events=giftRows=skipped=0;units=0;clearScreen();
    }
    private void listenPublic(){
        state="他ルームを確認中";
        worker=new RoomStream(this,probe,null);
        worker.start();revision++;
    }
    synchronized boolean trial(String value){
        if(!active || !local || closed)return false;
        String room=normalize(value);
        if(!value.isEmpty() && room.isEmpty())return false;
        disconnect();monitor.clear();clearQueue();probe=room;
        if(testing())listenPublic();else state="テスト・受信なし";
        return true;
    }
    GiftImages<?> images;
    synchronized void imageReady(){if(!closed)revision++;}
    ShowroomPolicy.Session session;
    private boolean active,closed,local,copy;
    volatile String state="未接続";
    volatile int revision;
    volatile Display screen=new Display(null,0,null,0,false);
    volatile Settings settings=new Settings("",false,OFF,false,false);
    volatile boolean paused;
    private static long now(){return System.nanoTime()/1000000;}
    synchronized void start(Settings s,boolean rehearsal,boolean pass){
        if(closed)return;
        active=true;local=rehearsal;copy=pass;apply(s);
    }
    synchronized void apply(Settings next){
        if(closed)return;
        if(local && testing()){settings=next;paused=false;clearScreen();return;}
        boolean changed=!settings.room.equals(next.room);
        if(changed || !next.enabled){
            disconnect();
            if(!local)monitor.clear();
        }
        if(changed){items.clear();resetHistory();totals.clear();pending.clear();comments=events=giftRows=skipped=0;units=0;}
        settings=next;paused=false;clearScreen();
        if(!active)return;
        if(local){state="テスト・受信なし";return;}
        if(!next.enabled){state="受信オフ";return;}
        if(worker==null){
            state="ルームを確認中";
            worker=new RoomStream(this,next.room,session);
            worker.start();
        }
    }
    synchronized void restart(){if(!closed){disconnect();if(testing())listenPublic();else apply(settings);}}
    private void disconnect(){
        stageState="";RoomStream old=worker;worker=null;if(old!=null)old.cancelStream();
    }
    synchronized void close(){
        closed=true;history=null;monitor.clear();if(images!=null)images.close();active=false;disconnect();if(testing()){probe="";clearQueue();}state="受信終了";clearScreen();
    }
    synchronized boolean current(RoomStream source){return !closed && worker==source && source!=null;}
    synchronized void state(RoomStream source,String message){
        if(current(source)){state=message;revision++;}
    }
    synchronized void receive(RoomStream source,Entry entry){
        if(current(source))accept(entry,now());
    }
    private void count(Entry e,int delta){
        if(e.gift){giftRows+=delta;units+=delta*e.count;}else if(e.event)events+=delta;else comments+=delta;
    }
    volatile java.util.function.Consumer<Entry> onReaction;
    interface Projection { void shown(Entry row,boolean manual); }
    volatile Projection onProjection;
    synchronized void accept(Entry item,long time){
        if(closed)return;
        // Before gift coalescing. t=18 visits have already been recorded from the notification.
        if(!item.event)record(item.gift?"gift":"comment",item);
        java.util.function.Consumer<Entry> listener=onReaction;
        if(listener!=null)listener.accept(item);
        if(!item.group.isEmpty()){
            long sum=totals.getOrDefault(item.group,0L)+item.count;
            totals.put(item.group,sum);
            Entry old=pending.get(item.group);
            if(old!=null){
                count(old,-1);items.remove(old);
                item=item.merge(old,sum);
            }else item=item.value(item.count,sum);
            pending.put(item.group,item);
        }
        if(items.size()>=2000){
            Entry old=null;
            for(Entry e:items)if(e.done){old=e;break;}
            if(old!=null)items.remove(old);
            else{Entry lost=items.removeFirst();count(lost,-1);pending.remove(lost.group);skipped++;}
        }
        items.addLast(item);count(item,1);revision++;
        if(images!=null && !item.image.isEmpty())images.lookup(item.image);
        if(settings.mode==AUTO && (!item.gift || settings.gifts))project(item,time,false);
    }
    synchronized void sample(){
        if(!active || !local || closed || testing())return;
        long sampleTime=System.currentTimeMillis();
        addVisit("テスト さくら🌸さんが初訪問✨","demo",sampleTime-120000);
        addVisit("テスト さくら🌸さんが再入室しました","demo",sampleTime);
        addStage(Collections.singletonMap("12345","テスト みなと🍀"),sampleTime-60000,true);
        accept(Entry.event("テスト さくら🌸さんが初訪問✨","demo"),now());
        accept(new Entry("テスト 太郎","こんばんは！ 音もきれいに届いています",0,0,"",-1,false,"","demo-comment"),now());
        accept(new Entry("テスト 花子","花束",5,5,"demo",10,true,GiftImages.SAMPLE,"demo-gift"),now());
    }
    synchronized boolean hasItems(){return !items.isEmpty();}
    synchronized String giftInfo(){
        String last=worker==null?"":worker.giftInfo();
        return last.isEmpty()?"ギフトの受信情報はまだありません。":last;
    }
    synchronized String diagnostics(){return worker==null?"":"\n"+worker.info();}
    synchronized String counts(){
        return "未対応　コメ "+comments+"　イベント "+events+"　ギフト "+giftRows+" 件 / "+units+" 個"+(skipped>0?"　上限超過 "+skipped+" 件":"");
    }
    synchronized List<Entry> list(boolean done,int kind){
        if(kind==4){
            List<Entry> history=new ArrayList<>(visits.values());
            history.sort(Comparator.comparingLong(e->e.time));
            return history;
        }
        ArrayList<Entry> result=new ArrayList<>();
        for(Entry e:items)if(e.done==done && (kind==0 || kind==(e.gift?2:e.event?3:1)))result.add(e);
        return result;
    }
    synchronized int commentCount(){return comments;}
    synchronized Entry latestComment(){
        if(comments==0)return null;
        Iterator<Entry> it=items.descendingIterator();
        while(it.hasNext()){
            Entry e=it.next();
            if(!e.done && !e.gift && !e.event)return e;
        }
        return null;
    }
    synchronized Entry latest(boolean gift){
        if((gift?giftRows:comments+events)==0)return null;
        Iterator<Entry> it=items.descendingIterator();
        while(it.hasNext()){Entry e=it.next();if(!e.done && e.gift==gift)return e;}
        return null;
    }
    synchronized void mark(Entry item,boolean done){
        if(item.done==done)return;
        if(!items.contains(item)){
            // A tap acknowledges only the amount the operator saw before another gift arrived.
            Entry current=pending.get(item.group);
            if(!done || current==null || current.total-current.count!=item.total-item.count || current.count<=item.count)return;
            items.remove(current);count(current,-1);
            Entry rest=current.value(current.count-item.count,current.total);
            items.addLast(rest);pending.put(item.group,rest);count(rest,1);
            item.done=true;items.addLast(item);revision++;
            if(screen.gift==current)screen=new Display(screen.comment,screen.untilComment,rest,screen.untilGift,screen.top);
            return;
        }
        if(!item.group.isEmpty()){
            if(done)pending.remove(item.group);
            else{
                Entry other=pending.get(item.group);
                if(other!=null){items.remove(other);count(other,-1);}
                items.remove(item);
                item=other==null?item.value(item.count,totals.get(item.group)):other.merge(item,totals.get(item.group));
                items.addLast(item);pending.put(item.group,item);
            }
        }
        item.done=done;count(item,done?-1:1);revision++;
        Display d=screen;
        if(done && (item==d.comment || item==d.gift || (!item.group.isEmpty() && d.gift!=null && item.group.equals(d.gift.group))))
            screen=new Display(item==d.comment?null:d.comment,d.untilComment,item.gift?null:d.gift,d.untilGift,d.top);
    }
    synchronized boolean overlay(){return active && !copy && !closed && settings.mode!=OFF && (local || settings.enabled);}
    synchronized boolean available(){return overlay() && !paused;}
    synchronized boolean openForRemote(){return active && !closed;}
    synchronized Entry find(long id){
        for(Entry e:items)if(e.serial==id)return e;
        return null;
    }
    synchronized boolean hide(Entry e){
        Display d=screen;
        if(e==null || (e!=d.comment && e!=d.gift))return false;
        screen=new Display(e==d.comment?null:d.comment,d.untilComment,e==d.gift?null:d.gift,d.untilGift,d.top);
        revision++;return true;
    }
    synchronized boolean show(Entry item){
        if(!items.contains(item))return false;
        return project(item,now(),true);
    }
    synchronized Entry findVisit(long id){
        for(Entry e:visits.values())if(e.serial==id)return e;
        return null;
    }
    synchronized boolean showMemo(String text){
        if(text==null || text.trim().isEmpty() || !available())return false;
        Entry memo=new Entry("メモ",text,0,0,"",-1,false,"",true,System.currentTimeMillis(),false,"",true);
        Display d=screen;
        // MemoScroll owns expiry. Gift refreshes and remote polling must not restart its clock.
        screen=new Display(memo,Long.MAX_VALUE,d.gift,d.untilGift,settings.top);
        revision++;return true;
    }
    synchronized boolean hideMemo(){
        Entry item=screen.comment;
        return item!=null && item.memo && hide(item);
    }
    synchronized boolean showVisit(Entry e){
        return e!=null && e.listener && visits.containsValue(e) && project(e,now(),true);
    }
    private boolean project(Entry item,long t,boolean manual){
        if(!available() || item.done || (item.gift && !settings.gifts))return false;
        Display d=screen;
        if(!manual && !item.gift && d.comment!=null && d.comment.memo)return false;
        screen=item.gift?new Display(d.comment,d.untilComment,item,t+10000,settings.top):
            new Display(item,t+10000,d.gift,d.untilGift,settings.top);
        revision++;
        Projection action=onProjection;
        if(action!=null)action.shown(item,manual);
        return true;
    }
    synchronized void pause(boolean value){paused=value;clearScreen();}
    private void clearScreen(){screen=new Display(null,0,null,0,settings.top);revision++;}
    Display visible(long t){
        Display d=screen;
        if((d.comment!=null && t>=d.untilComment) || (d.gift!=null && t>=d.untilGift)){
            synchronized(this){
                if(d==screen){
                    screen=new Display(t>=d.untilComment?null:d.comment,d.untilComment,
                        t>=d.untilGift?null:d.gift,d.untilGift,d.top);revision++;
                }
            }
        }
        return screen;
    }
}
