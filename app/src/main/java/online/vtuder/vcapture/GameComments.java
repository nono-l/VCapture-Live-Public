package online.vtuder.vcapture;

import android.graphics.Typeface;
import android.text.TextUtils;
import android.view.*;
import android.widget.*;

/** A sibling of the game WebView. Neither incoming text nor operator controls go into game JS. */
final class GameComments extends LinearLayout {
    private final RoomInbox inbox;
    private final TextView sender,message;
    private final Button project,done;
    private RoomInbox.Entry entry;
    private boolean showing;
    private int revision=-1,nameRevision=-1;
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}

    GameComments(StudioActivity host,RoomInbox box){
        super(host);inbox=box;
        setGravity(Gravity.CENTER_VERTICAL);setBackgroundColor(0xff172531);
        LinearLayout content=new LinearLayout(host);
        content.setOrientation(VERTICAL);content.setGravity(Gravity.CENTER_VERTICAL);
        content.setPadding(dp(8),0,dp(4),0);
        sender=new TextView(host);sender.setTextSize(12);sender.setTextColor(0xff88eed2);
        sender.setTypeface(Typeface.DEFAULT_BOLD);sender.setSingleLine();sender.setEllipsize(TextUtils.TruncateAt.END);
        sender.setIncludeFontPadding(false);content.addView(sender,-1,-2);
        message=new TextView(host);message.setTextSize(15);message.setTextColor(0xffffffff);
        message.setIncludeFontPadding(false);message.setMaxLines(2);message.setEllipsize(TextUtils.TruncateAt.END);
        content.addView(message,-1,-2);
        content.setOnClickListener(v->host.gameComments());PressHelp.bind(host,content,"ゲームコメント");
        addView(content,new LayoutParams(0,-1,1));
        project=button(host,"映す","ゲーム映す",50,v->{
            RoomInbox.Entry item=entry;
            if(item==null)return;
            if(showing)inbox.hide(item);
            else if(!inbox.show(item))host.toast("受信一覧で最新のコメントと表示設定を確認してください");
            refresh();
        });
        done=button(host,"済","済 ✓",44,v->{
            if(entry!=null)inbox.mark(entry,true);
            refresh();
        });
        button(host,"受信\n一覧","ゲームコメント",48,v->host.gameComments());
        refresh();
    }
    private Button button(StudioActivity host,String text,String help,int width,View.OnClickListener click){
        Button b=new Button(host);b.setText(text);b.setTextSize(13);b.setTextColor(0xffa0f5de);
        b.setPadding(0,0,0,0);b.setMinimumWidth(0);b.setMinWidth(0);b.setBackgroundColor(0xff233c48);
        b.setIncludeFontPadding(false);b.setOnClickListener(click);PressHelp.bind(host,b,help);
        LayoutParams p=new LayoutParams(dp(width),dp(48));p.leftMargin=dp(2);addView(b,p);return b;
    }
    void refresh(){
        // Keep the displayed target stable from finger down to click.
        if(project.isPressed() || done.isPressed())return;
        synchronized(inbox){
            if(revision==inbox.revision && nameRevision==ListenerNames.revision())return;
            nameRevision=ListenerNames.revision();
            revision=inbox.revision;
            entry=inbox.latestComment();
            int count=inbox.commentCount();
            showing=entry!=null && inbox.screen.comment==entry;
            sender.setText(entry==null?"コメント":count+"件　"+ListenerNames.label(entry));
            message.setText(entry!=null?entry.text:"受信オフ".equals(inbox.state)?"受信一覧 → 設定":"未対応のコメントはありません");
            project.setVisibility(entry!=null && inbox.available()?VISIBLE:GONE);
            project.setText(showing?"隠す":"映す");
            done.setVisibility(entry==null?GONE:VISIBLE);
        }
    }
}
