package cn.jiexi.browser;

// Adapted from QingYing for the ShiYing Android player.

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.BooleanSupplier;
import java.util.regex.*;
import javax.xml.parsers.*;
import org.w3c.dom.*;
import org.xml.sax.InputSource;
import org.xml.sax.SAXException;

/** The UPnP control connection always targets the IPv4 address that advertised the renderer. */
final class Renderer {
    static final String DEVICE="urn:schemas-upnp-org:device:MediaRenderer:1";
    static final String AV="urn:schemas-upnp-org:service:AVTransport:";
    static final int MAX=192*1024;
    interface Wire {Socket open() throws IOException;}
    private final Wire wire;
    private final BooleanSupplier permitted;
    final String name,host;
    final URI control;
    final String service;
    private Renderer(Wire factory,String label,URI controlUri,String type){
        this(factory,label,controlUri,type,()->true);
    }
    private Renderer(Wire factory,String label,URI controlUri,String type,BooleanSupplier permitted){
        wire=factory;name=label;control=controlUri;service=type;host=control.getHost();this.permitted=permitted;
    }
    static String discovery(String target){
        if(!target.equals(DEVICE)&&!target.equals(AV+"1"))throw new IllegalArgumentException();
        return "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: "+target+"\r\n\r\n";
    }
    static boolean localPeer(InetAddress ours,int prefix,InetAddress peer){
        if(!(ours instanceof Inet4Address)||!(peer instanceof Inet4Address)||prefix<1||prefix>30
             ||!ours.isSiteLocalAddress()||!peer.isSiteLocalAddress()||ours.equals(peer))return false;
        int a=java.nio.ByteBuffer.wrap(ours.getAddress()).getInt();
        int b=java.nio.ByteBuffer.wrap(peer.getAddress()).getInt();
        int mask=-1<<(32-prefix);
        return (a&mask)==(b&mask)&&(b&~mask)!=0&&(b&~mask)!=~mask;
    }
    private static boolean endpoint(URI u,String ip){
        if(ip==null||!ip.matches("[0-9]{1,3}(?:\\.[0-9]{1,3}){3}"))return false;
        int port=u.getPort();
        return "http".equalsIgnoreCase(u.getScheme())&&ip.equals(u.getHost())
            &&u.getRawUserInfo()==null&&u.getRawFragment()==null&&port!=0&&port<=65535
            &&u.getRawAuthority().equals(ip+(port==-1?"":":"+port))&&u.toASCIIString().length()<=2048;
    }
    static URI location(String response,String ip){
        if(response==null||response.length()>8192||!response.startsWith("HTTP/1.")||
            !response.split("\\r?\\n",2)[0].matches("HTTP/1\\.[01] 200( .*)?"))return null;
        URI location=null;
        for(String line:response.split("\\r?\\n")){
            if(line.isEmpty())break;
            if(!line.regionMatches(true,0,"location:",0,9))continue;
            if(location!=null)return null;
            try{location=URI.create(line.substring(9).trim());if(!endpoint(location,ip))return null;}
            catch(IllegalArgumentException bad){return null;}
        }
        return location;
    }
    private static Document xml(String body)throws IOException{
        if(body==null||body.length()>MAX||body.indexOf('\0')>=0||
            Pattern.compile("<!\\s*(DOCTYPE|ENTITY)",Pattern.CASE_INSENSITIVE).matcher(body).find())throw new IOException("XML");
        try{
            DocumentBuilderFactory factory=DocumentBuilderFactory.newInstance();
            factory.setNamespaceAware(true);factory.setExpandEntityReferences(false);
            DocumentBuilder builder=factory.newDocumentBuilder();
            builder.setEntityResolver((p,s)->{throw new SAXException("Unexpected entity");});
            // A malformed reply must not print device data or media URLs to the error stream.
            builder.setErrorHandler(new org.xml.sax.helpers.DefaultHandler(){
                @Override public void error(org.xml.sax.SAXParseException e)throws SAXException{throw e;}
                @Override public void fatalError(org.xml.sax.SAXParseException e)throws SAXException{throw e;}
            });
            if(body.startsWith("\ufeff"))body=body.substring(1);
            return builder.parse(new InputSource(new StringReader(body)));
        }catch(Exception bad){throw new IOException("Invalid TV response");}
    }
    private static String field(Element e,String name){
        NodeList list=e.getElementsByTagNameNS("*",name);
        if(list.getLength()==0)return "";
        return list.item(0).getTextContent().trim();
    }
    static Renderer load(URI where,Wire wire)throws IOException{
        return load(where,wire,wire);
    }
    static Renderer load(URI where,Wire description,Wire controls)throws IOException{
        return parse(where,controls,send(description,where,null,null,()->true));
    }
    static Renderer parse(URI where,Wire factory,String raw)throws IOException{
        if(!endpoint(where,where.getHost()))throw new IOException("Description endpoint");
        Element doc=xml(raw).getDocumentElement();
        URI base=where;String advertised=field(doc,"URLBase");
        if(!advertised.isEmpty()){
            try{URI alt=URI.create(advertised);if(endpoint(alt,where.getHost()))base=alt;}
            catch(IllegalArgumentException ignored){}
        }
        NodeList devices=doc.getElementsByTagNameNS("*","device");
        for(int i=0;i<devices.getLength()&&i<32;i++){
            Element device=(Element)devices.item(i);
            if(!field(device,"deviceType").matches("urn:schemas-upnp-org:device:MediaRenderer:[1-9][0-9]?"))continue;
            NodeList services=device.getElementsByTagNameNS("*","service");
            for(int n=0;n<services.getLength()&&n<48;n++){
                Element entry=(Element)services.item(n);
                String type=field(entry,"serviceType"),path=field(entry,"controlURL");
                if(!type.matches(AV+"[1-9][0-9]?")||path.isEmpty())continue;
                // Older Lebo receivers return a relative path whose first segment contains a colon.
                if(path.startsWith("_urn:schemas-upnp-org:service:"))path="./"+path;
                try{
                    URI control=base.resolve(path);
                    if(!endpoint(control,where.getHost()))continue;
                    String name=field(device,"friendlyName").replaceAll("[\\p{Cc}\\p{Cf}]"," ").trim();
                    if(name.isEmpty())name="电视";
                    Renderer result=new Renderer(factory,shorten(name,62),control,type);
                    return result;
                }catch(IllegalArgumentException ignored){}
            }
        }
        throw new IOException("No media renderer");
    }
    private static String shorten(String s,int limit){
        if(s==null)return "";
        if(s.length()<=limit)return s;
        return s.substring(0,Character.isHighSurrogate(s.charAt(limit-1))?limit-1:limit);
    }
    static String escape(String s){
        return s.replaceAll("[\\p{Cc}]"," ").replace("&","&amp;").replace("<","&lt;").replace(">","&gt;")
            .replace("\"","&quot;").replace("'","&apos;");
    }
    private Element soap(String name,String content)throws IOException{
        return soap(control,service,name,"<InstanceID>0</InstanceID>"+content);
    }
    private Element soap(URI control,String service,String name,String content)throws IOException{
        String request="<?xml version=\"1.0\" encoding=\"utf-8\"?>"+
            "<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\">"+
            "<s:Body><u:"+name+" xmlns:u=\""+service+"\">"+content+"</u:"+name+"></s:Body></s:Envelope>";
        String raw=send(wire,control,service+"#"+name,request.getBytes(StandardCharsets.UTF_8),permitted);
        if(raw.isEmpty()&&!name.startsWith("Get"))return null;
        Element out=xml(raw).getDocumentElement();
        if(out.getElementsByTagNameNS("*","Fault").getLength()>0)throw new IOException("Device refused action");
        NodeList bodies=out.getElementsByTagNameNS("*","Body");
        if(!"Envelope".equals(out.getLocalName())||bodies.getLength()!=1)throw new IOException("Invalid SOAP envelope");
        NodeList replies=((Element)bodies.item(0)).getElementsByTagNameNS("*",name+"Response");
        if(replies.getLength()!=1)throw new IOException("Unexpected SOAP response");
        return (Element)replies.item(0);
    }
    static boolean castable(String url){
        if(url==null||url.length()>16384)return false;
        try{
            URI uri=URI.create(url);
            String host=uri.getHost();
            return ("https".equalsIgnoreCase(uri.getScheme())||"http".equalsIgnoreCase(uri.getScheme()))
                    &&host!=null&&host.contains(".")&&uri.getRawUserInfo()==null
                    &&uri.getPort()!=0&&uri.getPort()<=65535&&uri.getRawFragment()==null;
        }catch(IllegalArgumentException bad){return false;}
    }
    private void sendMedia(String url,String title,String mime)throws IOException{
        if(!castable(url)||!("video/mp4".equals(mime)||"application/vnd.apple.mpegurl".equals(mime)))
            throw new IOException("Media");
        String data="<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" "+
            "xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\"><item id=\"1\" parentID=\"0\" restricted=\"1\"><dc:title>"+
            escape(shorten(title,180))+"</dc:title><upnp:class>object.item.videoItem</upnp:class>"+
            "<res protocolInfo=\"http-get:*:"+mime+":*\">"+escape(url)+"</res></item></DIDL-Lite>";
        soap("SetAVTransportURI","<CurrentURI>"+escape(url)+"</CurrentURI><CurrentURIMetaData>"+escape(data)+"</CurrentURIMetaData>");
    }
    void play()throws IOException{soap("Play","<Speed>1</Speed>");}
    void pause()throws IOException{soap("Pause","");}
    void stop()throws IOException{soap("Stop","");}
    void seek(int second)throws IOException{
        int v=Math.max(0,Math.min(359999,second));
        String t=String.format(Locale.ROOT,"%02d:%02d:%02d",v/3600,v%3600/60,v%60);
        soap("Seek","<Unit>REL_TIME</Unit><Target>"+t+"</Target>");
    }
    static int seconds(String s){
        Matcher m=Pattern.compile("([0-9]{1,3}):([0-5][0-9]):([0-5][0-9])(?:[.][0-9]+)?").matcher(s);
        if(!m.matches())return -1;
        return Integer.parseInt(m.group(1))*3600+Integer.parseInt(m.group(2))*60+Integer.parseInt(m.group(3));
    }
    static final class Position {
        static final Position UNKNOWN=new Position(-1,false),OTHER=new Position(-2,false);
        final int seconds,duration;
        final boolean matches;
        Position(int seconds,boolean matches){this(seconds,matches,0);}
        Position(int seconds,boolean matches,int duration){
            this.seconds=seconds;this.matches=matches;this.duration=duration;
        }
    }
    private static String parameter(Element reply,String name)throws IOException{
        NodeList fields=reply.getElementsByTagNameNS("*",name);
        if(fields.getLength()==0)return "";
        Element value=(Element)fields.item(0);
        if(fields.getLength()!=1||value.getParentNode()!=reply||value.getElementsByTagName("*").getLength()!=0)
            throw new IOException("Ambiguous transport response");
        return value.getTextContent().trim();
    }
    private static boolean hasUri(String uri){
        return !uri.isEmpty()&&!"NOT_IMPLEMENTED".equalsIgnoreCase(uri)&&!"0".equals(uri);
    }
    Position inspect(String expectedUrl)throws IOException{
        Element reply=soap("GetPositionInfo","");
        String track=parameter(reply,"TrackURI");
        boolean known=expectedUrl!=null&&hasUri(track);
        if(known&&!track.equals(expectedUrl))return Position.OTHER;
        int time=seconds(parameter(reply,"RelTime"));
        if(time<0)time=seconds(parameter(reply,"AbsTime"));
        return new Position(time,known,seconds(parameter(reply,"TrackDuration")));
    }
    String state()throws IOException{return parameter(soap("GetTransportInfo",""),"CurrentTransportState");}

    /** All commands are serialized. A different track means that another sender took over. */
    final class Control {
        private final String url;
        private final Renderer guarded;
        private volatile boolean taken,finished;
        private boolean opened,started;
        Control(String url,BooleanSupplier current){
            this.url=url;
            guarded=new Renderer(wire,name,control,service,()->!taken&&!finished&&current.getAsBoolean());
        }
        boolean taken(){return taken;}
        void start(String title,boolean hls)throws IOException{
            guarded.sendMedia(url,title,hls?"application/vnd.apple.mpegurl":"video/mp4");
            opened=true;
            guarded.play();
            started=true;
        }
        Position position()throws IOException{
            if(!opened||taken)throw new IOException("No current track");
            Position p=guarded.inspect(url);
            if(p==Position.OTHER){taken=true;throw new IOException("Track changed");}
            return p;
        }
        Position sample(String state)throws IOException{
            Position p;
            try{p=position();}
            catch(IOException unavailable){
                // Some TVs discard position information before reporting the end.
                if(!taken&&(CastProgress.stopped(state)||"TRANSITIONING".equals(state)))return Position.UNKNOWN;
                throw unavailable;
            }
            if(p.matches||p.seconds<=0)return p;
            // A missing TrackURI is not a match. Ask for the transport URI instead.
            String current;
            try{current=parameter(guarded.soap("GetMediaInfo",""),"CurrentURI");}
            catch(IOException unsupported){return p;}
            if(!hasUri(current))return p;
            if(!url.equals(current)){taken=true;throw new IOException("Track changed");}
            return new Position(p.seconds,true,p.duration);
        }
        String state()throws IOException{return guarded.state();}
        void play()throws IOException{position();guarded.play();}
        void pause()throws IOException{position();guarded.pause();}
        void seek(int seconds)throws IOException{position();guarded.seek(seconds);}
        void stop(){
            if(finished||taken||!opened)return;
            finished=true;
            try{
                Position last=Renderer.this.inspect(url);
                if(last==Position.OTHER)taken=true;
                else if(started||last.matches)Renderer.this.stop();
            }catch(IOException|RuntimeException ignored){}
        }
    }

    private static String line(InputStream in)throws IOException{
        StringBuilder s=new StringBuilder();
        for(int i=0;i<4096;i++){
            int x=in.read();if(x<0)throw new EOFException();
            if(x=='\n')return s.toString();
            if(x!='\r')s.append((char)x);
        }
        throw new IOException("Header limit");
    }
    private static void take(InputStream in,ByteArrayOutputStream out,int length)throws IOException{
        if(length>MAX-out.size()||length<0)throw new IOException("Size");
        byte[] buf=new byte[8192];
        while(length>0){
            int n=in.read(buf,0,Math.min(buf.length,length));
            if(n<=0)throw new EOFException();
            out.write(buf,0,n);length-=n;
        }
    }
    private static int size(String token,int base)throws IOException{
        try{int result=Integer.parseInt(token.trim(),base);if(result>=0&&result<=MAX)return result;}
        catch(NumberFormatException ignored){}
        throw new IOException("Size");
    }
    static String response(InputStream in)throws IOException{
        String status=line(in);
        if(!status.matches("HTTP/1\\.[01] 2[0-9][0-9]( .*)?"))throw new IOException("HTTP");
        boolean chunked=false;int length=-1;
        for(int i=0;;i++){
            if(i>=64)throw new IOException("Header count");
            String header=line(in);if(header.isEmpty())break;
            int colon=header.indexOf(':');if(colon<=0)continue;
            String name=header.substring(0,colon).trim(),value=header.substring(colon+1).trim();
            if("Content-Length".equalsIgnoreCase(name)){
                int n=size(value,10);
                if(length>=0&&length!=n)throw new IOException("Conflicting lengths");
                length=n;
            }
            if("Transfer-Encoding".equalsIgnoreCase(name)){
                if(!"chunked".equalsIgnoreCase(value))throw new IOException("Unsupported transfer");
                chunked=true;
            }
        }
        ByteArrayOutputStream body=new ByteArrayOutputStream();
        if(chunked){
            for(int i=0;;i++){
                if(i>=1024)throw new IOException("Chunks");
                int chunk=size(line(in).split(";",2)[0],16);
                if(chunk==0)break;
                take(in,body,chunk);if(!line(in).isEmpty())throw new IOException("Bad chunk");
            }
        }else if(length>=0)take(in,body,length);
        else{
            byte[] buf=new byte[4096];int n;
            while((n=in.read(buf))!=-1){
                if(n+body.size()>MAX)throw new IOException("Body limit");body.write(buf,0,n);
            }
        }
        String value=body.toString("UTF-8");
        if(value.indexOf('\0')>=0)throw new IOException("Invalid response");
        return value.trim();
    }
    private static String send(Wire factory,URI dest,String action,byte[] body,BooleanSupplier permitted)throws IOException{
        if(!permitted.getAsBoolean())throw new InterruptedIOException("Cast cancelled");
        if(!endpoint(dest,dest.getHost()))throw new IOException("Endpoint");
        String[] parts=dest.getHost().split("\\.");
        byte[] raw=new byte[4];
        for(int i=0;i<4;i++)raw[i]=(byte)Integer.parseInt(parts[i]);
        InetAddress peer=InetAddress.getByAddress(raw);
        if(!peer.isSiteLocalAddress()||!dest.getHost().equals(peer.getHostAddress()))throw new IOException("Nonlocal endpoint");
        int port=dest.getPort()==-1?80:dest.getPort();
        String path=dest.getRawPath();
        if(path==null||path.isEmpty())path="/";
        if(dest.getRawQuery()!=null)path+="?"+dest.getRawQuery();
        String headers=(body==null?"GET ":"POST ")+path+" HTTP/1.1\r\nHost: "+dest.getHost()+":"+port+
            "\r\nConnection: close\r\nUser-Agent: Android UPnP/1.0 ShiYing/1\r\n";
        if(body!=null)headers+="Content-Type: text/xml; charset=\"utf-8\"\r\nSOAPAction: \""+action+
            "\"\r\nContent-Length: "+body.length+"\r\n";
        try(Socket socket=factory.open()){
            socket.setSoTimeout(body==null?1700:3300);
            socket.connect(new InetSocketAddress(peer,port),1500);
            OutputStream out=socket.getOutputStream();
            // A dialog dismissal, player release can race a slow socket connection.
            if(!permitted.getAsBoolean())throw new InterruptedIOException("Cast cancelled");
            out.write((headers+"\r\n").getBytes(StandardCharsets.UTF_8));
            if(body!=null)out.write(body);
            out.flush();
            // A read timeout on its own can be repeatedly reset by a slowly delivered response.
            long deadline=System.nanoTime()+(body==null?2000L:4400L)*1000000L;
            InputStream bounded=new FilterInputStream(socket.getInputStream()){
                @Override public int read(byte[] b,int off,int len)throws IOException{
                    long left=deadline-System.nanoTime();
                    if(left<=0||Thread.currentThread().isInterrupted())throw new InterruptedIOException("TV timeout");
                    socket.setSoTimeout((int)Math.max(1L,Math.min(body==null?1700L:3300L,left/1000000L)));
                    return super.read(b,off,len);
                }
            };
            return response(new BufferedInputStream(bounded));
        }
    }
}
