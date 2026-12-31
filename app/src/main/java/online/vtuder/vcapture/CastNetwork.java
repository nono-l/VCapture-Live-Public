package online.vtuder.vcapture;
import java.net.*;
import java.util.*;

final class CastNetwork {
    static final String TYPE="_vcapture._tcp.";
    static List<InterfaceAddress> addresses(){
        List<InterfaceAddress> all=new ArrayList<>();
        try{
            Enumeration<NetworkInterface> ifs=NetworkInterface.getNetworkInterfaces();
            while(ifs!=null && ifs.hasMoreElements()){
                NetworkInterface nic=ifs.nextElement();
                if(!nic.isUp() || !nic.getName().matches("(?i)(wlan|swlan|wifi|softap|ap|br_ap|br_wlan|hotspot|tether|wl|eth|bridge|br[0-9]).*"))continue;
                for(InterfaceAddress i:nic.getInterfaceAddresses())
                    if(i.getAddress() instanceof Inet4Address && i.getAddress().isSiteLocalAddress() &&
                        i.getNetworkPrefixLength()>0 && i.getNetworkPrefixLength()<=32)all.add(i);
            }
        }catch(Exception ignored){}
        return all;
    }
    static boolean same(InetAddress me,int bits,InetAddress other){
        if(!(other instanceof Inet4Address) || !other.isSiteLocalAddress() || other.equals(me) || bits<=0 || bits>32)return false;
        byte[] a=me.getAddress(),b=other.getAddress();
        for(int i=0;i<bits;i++)if(((a[i/8]^b[i/8])&(128>>(i%8)))!=0)return false;
        return true;
    }
    static InterfaceAddress local(InetAddress peer){
        for(InterfaceAddress i:addresses())if(same(i.getAddress(),i.getNetworkPrefixLength(),peer))return i;
        return null;
    }
    static InetSocketAddress parse(String input)throws Exception{
        String s=input.trim();
        if(!s.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}:[0-9]{1,5}"))throw new IllegalArgumentException();
        String[] parts=s.split(":");int port=Integer.parseInt(parts[1]);
        if(port<1024 || port>65535)throw new IllegalArgumentException();
        String[] digits=parts[0].split("\\.");byte[] ip=new byte[4];
        for(int i=0;i<4;i++){int n=Integer.parseInt(digits[i]);if(n>255)throw new IllegalArgumentException();ip[i]=(byte)n;}
        InetAddress host=InetAddress.getByAddress(ip);
        if(!host.isSiteLocalAddress())throw new IllegalArgumentException();
        return new InetSocketAddress(host,port);
    }
}
