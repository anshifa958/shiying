package cn.jiexi.browser;

import java.io.*;
import java.net.*;
import java.util.*;
import java.util.regex.*;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.*;
import static java.nio.charset.StandardCharsets.UTF_8;
import static cn.jiexi.browser.Renderer.*;

/** In-memory receiver. No DNS, multicast, physical receiver, credentials or media are used. */
public final class RendererTest {
    private static int checks;
    private static final String PEER="192.168.42.6";
    private static final URI DESC=URI.create("http://"+PEER+":1400/api/description.xml?x=%2B42");
    private static final String URL="https://media.example/clip.mp4?x=1%2B2&test=1";
    private static final String LOCATION="HTTP/1.1 200 OK\r\nST: "+DEVICE+"\r\nLoCaTiOn: ";
    private static final String SERVICE=AV+"1";

    private static void check(boolean b,String name){
        if(!b)throw new AssertionError(name);
        checks++;
    }
    interface Try {void run()throws Exception;}
    private static void reject(Try f,String name)throws Exception{
        try{f.run();}catch(IOException ok){checks++;return;}
        throw new AssertionError("Expected rejection for "+name);
    }
    private static InetAddress ip(int a,int b,int c,int d)throws IOException{
        return InetAddress.getByAddress(new byte[]{(byte)a,(byte)b,(byte)c,(byte)d});
    }
    private static String description(String url,String type,String base){
        return "<root xmlns=\"urn:schemas-upnp-org:device-1-0\">"+(base==null?"":"<URLBase>"+base+"</URLBase>")+
            "<device><deviceType>"+DEVICE+"</deviceType><friendlyName>客厅 &amp; 电视</friendlyName><serviceList>"+
            "<service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/wrong</controlURL></service>"+
            "<service><serviceType>"+type+"</serviceType><controlURL>"+escape(url)+"</controlURL></service>"+
            "</serviceList></device></root>";
    }
    private static String envelope(String action,String payload){
        return "<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\"><s:Body><u:"+action+
            "Response xmlns:u=\""+SERVICE+"\">"+payload+"</u:"+action+"Response></s:Body></s:Envelope>";
    }
    private static String packet(String body){
        return "HTTP/1.1 200 OK\r\nContent-Type: text/xml; charset=\"utf-8\"\r\nContent-Length: "+body.getBytes(UTF_8).length+
            "\r\n\r\n"+body;
    }
    private static ByteArrayInputStream stream(String data){return new ByteArrayInputStream(data.getBytes(UTF_8));}
    private static Element document(String xml)throws Exception{
        DocumentBuilderFactory f=DocumentBuilderFactory.newInstance();f.setNamespaceAware(true);
        return f.newDocumentBuilder().parse(stream(xml)).getDocumentElement();
    }
    private static String value(Element e,String tag){
        NodeList nodes=e.getElementsByTagNameNS("*",tag);
        check(nodes.getLength()==1,"Unique tag "+tag);
        return nodes.item(0).getTextContent();
    }
    private static final class Receiver implements Wire {
        final ArrayDeque<String> replies=new ArrayDeque<>();
        final ArrayList<String> requests=new ArrayList<>();
        final ArrayList<InetSocketAddress> targets=new ArrayList<>();
        int closed;
        Runnable connected=()->{};
        void reply(String action,String body){replies.add(packet(envelope(action,body)));}
        void position(String uri,String time){
            String field=uri==null?"":"<TrackURI>"+escape(uri)+"</TrackURI>";
            reply("GetPositionInfo",field+"<RelTime>"+time+"</RelTime>");
        }
        @Override public Socket open(){
            String reply=replies.removeFirst();
            return new Socket(){
                final ByteArrayOutputStream out=new ByteArrayOutputStream();
                @Override public void connect(SocketAddress addr,int timeout){
                    if(timeout<=0)throw new AssertionError("Unbounded connect timeout");
                    targets.add((InetSocketAddress)addr);
                    connected.run();
                }
                @Override public void setSoTimeout(int ms){if(ms<=0)throw new AssertionError("Unbounded read timeout");}
                @Override public InputStream getInputStream(){
                    requests.add(out.toString(UTF_8));return stream(reply);
                }
                @Override public OutputStream getOutputStream(){return out;}
                @Override public void close(){closed++;}
            };
        }
        Element request(int index,String action)throws Exception{
            String[] request=requests.get(index).split("\r\n\r\n",2);
            check(request.length==2,"Request framing");
            String headers=request[0],body=request[1];
            check(headers.startsWith("POST /control?x=1&y=%2F HTTP/1.1\r\nHost: "+PEER+":1400\r\n"),"Control endpoint");
            check(headers.contains("SOAPAction: \""+SERVICE+"#"+action+"\""),"SOAP action");
            check(!headers.toLowerCase(Locale.ROOT).matches("(?s).*(cookie|authorization|referer):.*"),"No account headers");
            Matcher length=Pattern.compile("Content-Length: (\\d+)").matcher(headers);
            check(length.find()&&Integer.parseInt(length.group(1))==body.getBytes(UTF_8).length,"UTF-8 byte length");
            Element root=document(body);
            check(root.getElementsByTagNameNS(SERVICE,action).getLength()==1,"Operation namespace");
            check(value(root,"InstanceID").equals("0"),"Instance ID");
            return root;
        }
    }
    private static void progressChecks(){
        CastProgress c=new CastProgress(0,0);
        Position edge=new Position(119,true,120);
        c.observe("PLAYING",edge,0);
        check(c.duration==120&&c.needsPower(),"TV duration and background power");
        check(c.observe("STOPPED",Position.UNKNOWN,1500)==CastProgress.Result.END,"confirmed end");
        CastProgress reset=new CastProgress(1440,0);
        reset.observe("PLAYING",new Position(1437,true),0);
        reset.observe("PLAYING",new Position(0,false),800);
        reset.observe("TRANSITIONING",Position.UNKNOWN,1500);
        check(reset.observe("NO_MEDIA_PRESENT",Position.UNKNOWN,2800)==CastProgress.Result.END,"clock cleared before stop");
        reset.observe("PLAYING",new Position(1433,true),4000);
        check(reset.observe("STOPPED",new Position(1440,true),8000)==CastProgress.Result.END,"last timestamp in STOPPED");
        reset.observe("PLAYING",new Position(1439,true),10000);
        reset.observe("PLAYING",new Position(42,true),11500);
        check(reset.observe("STOPPED",Position.UNKNOWN,12000)==CastProgress.Result.STOP,"seek back cancels end");
        reset.observe("PLAYING",new Position(1439,true),15000);
        check(reset.observe("PLAYING",new Position(1440,true),16500)==CastProgress.Result.CONTINUE,"final frame grace");
        check(reset.observe("PLAYING",new Position(1440,true),19000)==CastProgress.Result.END,"receiver stuck at final frame");
        reset.observe("PLAYING",new Position(1439,true),20000);
        reset.observe("TRANSITIONING",Position.UNKNOWN,24000);
        check(reset.observe("STOPPED",Position.UNKNOWN,26500)==CastProgress.Result.STOP,"transition does not refresh stale end");
        c.observe("PLAYING",edge,3000);
        c.unavailable();
        check(c.observe("STOPPED",Position.UNKNOWN,4500)==CastProgress.Result.STOP,"no advance after disconnect");
        c.observe("PLAYING",edge,6000);
        c.observe("PAUSED_PLAYBACK",edge,7500);
        check(!c.needsPower(),"pause releases power");
        check(c.observe("STOPPED",Position.UNKNOWN,9000)==CastProgress.Result.STOP,"paused at end");
        c.observe("PLAYING",new Position(119,false),10500);
        check(c.observe("STOPPED",Position.UNKNOWN,12000)==CastProgress.Result.STOP,"unknown track");
        c.observe("PLAYING",edge,13000);
        check(c.observe("STOPPED",Position.UNKNOWN,23000)==CastProgress.Result.STOP,"stale sample");
        c.observe("PLAYING",edge,24000);
        c.gap();
        check(c.observe("STOPPED",Position.UNKNOWN,25500)==CastProgress.Result.STOP,"seek invalidates end");
        for(int i=0;i<4;i++)c.unavailable();
        check(!c.needsPower(),"offline TV cannot hold CPU indefinitely");
        Position stuck=new Position(20,true);
        for(int i=0;i<6;i++)
            check(c.observe("PLAYING",stuck,30000+i*1500)==CastProgress.Result.CONTINUE,"stall grace");
        check(c.needsPower(),"reconnect renews power");
        check(c.observe("PLAYING",stuck,39000)==CastProgress.Result.STALL,"confirmed stall");
        check(c.observe("PLAYING",stuck,40500)==CastProgress.Result.CONTINUE,"one recovery per stall");
        check(c.observe("PLAYING",new Position(21,true),42000)==CastProgress.Result.CONTINUE,"normal progress");
    }
    public static void main(String[] args)throws Exception{
        progressChecks();
        check(location(LOCATION+DESC+"\r\n\r\n",PEER).equals(DESC),"local announcement");
        check(location(LOCATION+DESC+"\r\n\r\n","192.168.42.7")==null,"foreign endpoint");
        check(!localPeer(ip(192,168,42,5),24,ip(192,168,22,6)),"other subnet");
        check(!castable("blob:https://local.test/video")&&!castable("file:///x"),"no local files");
        Receiver tv=new Receiver();
        reject(()->Renderer.parse(DESC,tv,description("http://192.168.42.8/control",SERVICE,null)),"foreign control");
        Renderer device=Renderer.parse(DESC,tv,description("/control?x=1&y=%2F",SERVICE,null));
        check(device.name.equals("客厅 & 电视"),"name");
        for(boolean hls:new boolean[]{false,true}){
            String url=hls?URL.replace(".mp4",".m3u8"):URL;
            int base=tv.requests.size();
            Renderer.Control c=device.new Control(url,()->true);
            tv.reply("SetAVTransportURI","");tv.reply("Play","");
            c.start("<电影> & 第二集",hls);
            Element root=tv.request(base,"SetAVTransportURI");
            check(value(root,"CurrentURI").equals(url),"media URL");
            Element meta=document(value(root,"CurrentURIMetaData"));
            check(value(meta,"title").equals("<电影> & 第二集"),"metadata");
            check(value(meta,"res").equals(url)&&value(root,"CurrentURIMetaData").contains(
                hls?"application/vnd.apple.mpegurl":"video/mp4"),"media type");
            tv.request(base+1,"Play");
            tv.position(url,"00:01:00");tv.reply("Seek","");c.seek(69);
            check(value(tv.request(base+3,"Seek"),"Target").equals("00:01:09"),"seek");
            tv.position(url,"00:01:09");tv.reply("Pause","");c.pause();tv.request(base+5,"Pause");
            tv.position(url,"00:01:09");tv.reply("Play","");c.play();tv.request(base+7,"Play");
            tv.reply("GetTransportInfo","<CurrentTransportState>PLAYING</CurrentTransportState>");
            check(c.state().equals("PLAYING"),"state");
            tv.reply("GetPositionInfo","<TrackURI>"+escape(url)+"</TrackURI><RelTime>00:01:59.02</RelTime>"+
                "<TrackDuration>00:02:00.000</TrackDuration>");
            Position p=c.position();
            check(p.duration==120,"duration for background advance");
            check(p.matches&&p.seconds==119,"position");
            tv.reply("GetPositionInfo","<TrackURI>NOT_IMPLEMENTED</TrackURI><AbsTime>00:01:59</AbsTime>");
            tv.reply("GetMediaInfo","<CurrentURI>"+escape(url)+"</CurrentURI>");
            Position verified=c.sample("PLAYING");
            check(verified.matches&&verified.seconds==119,"receiver supplies CurrentURI and AbsTime only");
            tv.replies.add("HTTP/1.1 500 Error\r\n\r\n");
            check(c.sample("STOPPED")==Position.UNKNOWN,"position no longer available after stop");
            if(hls){
                tv.position(URL,"00:00:20");reject(c::position,"takeover");
                int n=tv.requests.size();c.stop();check(c.taken()&&tv.requests.size()==n,"no stop on takeover");
            }else{
                tv.position(url,"00:02:00");tv.reply("Stop","");c.stop();tv.request(tv.requests.size()-1,"Stop");
            }
        }
        check(tv.closed==tv.requests.size(),"no socket leaks");
        System.out.println("Passed "+checks+" DLNA checks");
    }
}
