package online.vtuder.vcapture;

import android.app.*;
import android.content.*;
import android.widget.*;
import android.text.InputType;

final class CastSettings {
    static String name(Context ctx){
        String saved=CastName.valid(ctx.getSharedPreferences("mirror",0).getString("name",null));
        return saved==null?CastName.DEFAULT:saved;
    }
    static void edit(Activity host,Runnable updated){
        EditText input=new EditText(host);
        input.setSingleLine(true);input.setSaveEnabled(false);
        input.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        input.setText(name(host));input.selectAll();
        AlertDialog d=new AlertDialog.Builder(host).setTitle("iPhone・Android に表示する名前")
            .setMessage("同じネットワークの人にも見える名前です。個人情報は避けてください。すべての受信方法で次の接続から使います。")
            .setView(input).setNegativeButton("戻る",null).setNeutralButton("初期値",null)
            .setPositiveButton("保存",null).show();
        d.getButton(-3).setOnClickListener(v->input.setText(CastName.DEFAULT));
        d.getButton(-1).setOnClickListener(v->{
            String n=CastName.valid(input.getText().toString());
            if(n==null){input.setError("日本語約15文字・半角英数46文字まで。空欄、絵文字、@、.、斜線は使えません");return;}
            host.getSharedPreferences("mirror",0).edit().putString("name",n).apply();
            d.dismiss();updated.run();
        });
    }
}
