package online.vtuder.vcapture;

import android.app.Activity;
import android.app.PendingIntent;
import android.app.StatusBarManager;
import android.content.ComponentName;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;
import android.widget.Toast;
import online.vtuder.vcapture.live.R;

public final class CastTile extends TileService {
    static void offer(Activity host){
        if(Build.VERSION.SDK_INT>=33)try{
            host.getSystemService(StatusBarManager.class).requestAddTileService(
                new ComponentName(host,CastTile.class),"V キャスト",Icon.createWithResource(host,R.drawable.cast_tile),
                host.getMainExecutor(),result->{
                    if(host.isDestroyed())return;
                    String message=result==StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED?"V キャストを追加しました":
                        result==StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED?"V キャストは追加済みです":"クイック設定の編集からも追加できます";
                    Toast.makeText(host,message,Toast.LENGTH_LONG).show();
                });return;
        }catch(RuntimeException ignored){}
        Toast.makeText(host,"クイック設定を開き、編集から「V キャスト」を追加してください",Toast.LENGTH_LONG).show();
    }
    @Override public void onStartListening(){
        Tile tile=getQsTile();if(tile==null)return;
        Broadcast b=Broadcast.active;
        boolean busy=b!=null && !b.done;
        tile.setState(!busy?Tile.STATE_INACTIVE:b.castOut==null?Tile.STATE_UNAVAILABLE:Tile.STATE_ACTIVE);
        tile.setSubtitle(!busy?"送信先を選択":b.castOut==null?"配信中":"送信を管理");
        tile.updateTile();
    }
    @Override public void onClick(){
        if(isLocked())unlockAndRun(this::open);else open();
    }
    @SuppressWarnings("deprecation")
    private void open(){
        Broadcast b=Broadcast.active;
        if(b!=null && b.castOut==null)return;
        Intent i=new Intent(this,CastSendActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_REORDER_TO_FRONT|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if(Build.VERSION.SDK_INT>=34)startActivityAndCollapse(PendingIntent.getActivity(this,821,i,PendingIntent.FLAG_IMMUTABLE));
        else startActivityAndCollapse(i);
    }
}
