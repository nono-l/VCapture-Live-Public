package online.vtuder.vcapture;
import android.app.*;
import android.os.Bundle;

/** Information only. External intents must never activate or change a rule. */
public final class QuietActivity extends Activity {
    protected void onCreate(Bundle state){
        super.onCreate(state);
        new AlertDialog.Builder(this).setTitle("V Capture 画面共有")
            .setMessage("画面共有中にポップアップを抑える設定です。次回の設定は「ライブ配信」→「画面共有」→「通知対策」から変更できます。")
            .setPositiveButton("閉じる",null).setOnDismissListener(d->finish()).show();
    }
}
