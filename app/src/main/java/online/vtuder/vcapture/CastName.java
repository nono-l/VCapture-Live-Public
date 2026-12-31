package online.vtuder.vcapture;

import java.nio.charset.StandardCharsets;
import java.text.Normalizer;

/** Leave room for the RAOP device prefix and mDNS conflict suffix. */
final class CastName {
    static final String DEFAULT="VCapture";
    static String valid(String raw){
        if(raw==null || raw.length()>100)return null;
        String name=Normalizer.normalize(raw,Normalizer.Form.NFC).trim();
        if(name.isEmpty() || name.getBytes(StandardCharsets.UTF_8).length>46)return null;
        // JNI uses modified UTF-8. Restrict to printable BMP to keep the DNS name identical.
        for(int i=0;i<name.length();i++){
            char c=name.charAt(i);
            int t=Character.getType(c);
            if(Character.isSurrogate(c) || Character.isISOControl(c) || t==Character.FORMAT ||
                t==Character.LINE_SEPARATOR || t==Character.PARAGRAPH_SEPARATOR || "@/\\.".indexOf(c)>=0)return null;
        }
        return name.replace('　',' ').trim().isEmpty()?null:name;
    }
}
