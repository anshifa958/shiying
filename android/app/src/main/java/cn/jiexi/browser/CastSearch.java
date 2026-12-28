package cn.jiexi.browser;

// Adapted from QingYing for the ShiYing Android player.

import android.content.*;
import android.net.*;
import android.net.wifi.WifiManager;
import android.os.SystemClock;
import java.io.IOException;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.Consumer;

/** A bounded SSDP search on the user's active Wi-Fi or Ethernet link, while the chooser is open. */
final class CastSearch implements AutoCloseable {
    private final Context application;
    private volatile DatagramSocket socket;
    private volatile Socket pending;
    private volatile boolean closed;
    CastSearch(Context context){application=context.getApplicationContext();}
    static boolean accepts(NetworkCapabilities caps){
        return caps!=null&&!caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
            &&(caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)||caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET));
    }
    void discover(Consumer<Renderer> found)throws Exception{
        if(closed)return;
        ConnectivityManager cm=application.getSystemService(ConnectivityManager.class);
        Network network=cm==null?null:cm.getActiveNetwork();
        NetworkCapabilities caps=network==null?null:cm.getNetworkCapabilities(network);
        if(!accepts(caps))throw new IOException("请让手机和电视连接同一个 Wi-Fi");
        LinkProperties props=cm.getLinkProperties(network);LinkAddress origin=null;
        if(props!=null)for(LinkAddress link:props.getLinkAddresses()){
            InetAddress addr=link.getAddress();
            if(addr instanceof Inet4Address&&addr.isSiteLocalAddress()&&link.getPrefixLength()>0&&link.getPrefixLength()<=30){origin=link;break;}
        }
        if(origin==null)throw new IOException("当前网络不支持局域网投屏");
        WifiManager radio=caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)?application.getSystemService(WifiManager.class):null;
        WifiManager.MulticastLock lock=radio!=null?radio.createMulticastLock("ShiYing:TV"):null;
        if(closed)return;
        try(MulticastSocket ds=new MulticastSocket(null)){
            socket=ds;
            if(closed)return;
            if(lock!=null){lock.setReferenceCounted(false);lock.acquire();}
            network.bindSocket(ds);ds.bind(new InetSocketAddress(origin.getAddress(),0));ds.setSoTimeout(470);
            ds.setTimeToLive(1);
            InetAddress group=InetAddress.getByName("239.255.255.250");
            Set<String> tried=new HashSet<>(),devices=new HashSet<>();
            long start=SystemClock.elapsedRealtime(),next=0;
            byte[] data=new byte[8192];
            while(!closed&&!Thread.currentThread().isInterrupted()&&SystemClock.elapsedRealtime()-start<12000&&tried.size()<24){
                long now=SystemClock.elapsedRealtime();
                if(now>=next){
                    for(String type:new String[]{Renderer.DEVICE,Renderer.AV+"1"}){
                        byte[] query=Renderer.discovery(type).getBytes(StandardCharsets.US_ASCII);
                        ds.send(new DatagramPacket(query,query.length,group,1900));
                    }
                    next=now+3800;
                }
                DatagramPacket packet=new DatagramPacket(data,data.length);
                try{ds.receive(packet);}catch(SocketTimeoutException waiting){continue;}
                InetAddress peer=packet.getAddress();
                if(!Renderer.localPeer(origin.getAddress(),origin.getPrefixLength(),peer))continue;
                URI where=Renderer.location(new String(data,0,packet.getLength(),StandardCharsets.ISO_8859_1),peer.getHostAddress());
                if(where==null||!tried.add(where.toASCIIString()))continue;
                try{
                    Renderer device=Renderer.load(where,()->descriptionSocket(network),()->network.getSocketFactory().createSocket());
                    if(!closed&&devices.add(device.control.toASCIIString()))found.accept(device);
                }catch(IOException unsupported){/* Ignore non-renderers and old announcements. */}
                finally{pending=null;}
            }
        }catch(SecurityException denied){
            throw new IOException("无法访问局域网，请检查系统的附近设备权限");
        }catch(IOException failed){
            if(!closed)throw new IOException("未能搜索投屏设备，请检查网络后重试");
        }finally{
            socket=null;
            if(lock!=null&&lock.isHeld())lock.release();
        }
    }
    private Socket descriptionSocket(Network network)throws IOException{
        Socket request=network.getSocketFactory().createSocket();
        pending=request;
        if(closed){request.close();throw new IOException("Search closed");}
        return request;
    }
    @Override public void close(){
        closed=true;DatagramSocket s=socket;if(s!=null)s.close();
        Socket request=pending;
        if(request!=null)try{request.close();}catch(IOException ignored){}
    }
}
