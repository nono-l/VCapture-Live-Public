package online.vtuder.vcapture;

/** Slots are stable across releases. 0 is disabled, 1..9 are AvatarAction IDs. */
final class ProjectionActions {
    static final String[] TYPES={"コメント","ギフト","イベント","リスナー"};
    private final int[] values;
    ProjectionActions(int[] selection){
        values=selection.clone();
        for(int i=0;i<values.length;i++)if(values[i]<0 || values[i]>9)values[i]=0;
    }
    int get(int i){return values[i];}
    int forEntry(RoomInbox.Entry e){return get(e.listener?3:e.event?2:e.gift?1:0);}
    boolean replacesReceipt(RoomInbox inbox,RoomInbox.Entry e){
        return inbox.settings.mode==RoomInbox.AUTO && inbox.available() && (!e.gift || inbox.settings.gifts)
            && !e.done && forEntry(e)!=0;
    }
}
