package cn.jiexi.browser;

import android.content.Context;
import android.content.res.AssetManager;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.Arrays;

final class StationStore {
    private final File dir;
    private final AssetManager assets;
    StationStore(Context context){
        dir=new File(context.getFilesDir(),"stations");
        assets=context.getAssets();
    }
    private File path(String id)throws IOException{
        if(!id.matches("[a-zA-Z0-9_-]{1,80}"))throw new IOException("Invalid station id");
        return new File(dir,id+".json");
    }
    private JSONArray read(boolean builtin)throws Exception{
        String[] files=builtin?assets.list("stations"):dir.list();
        JSONArray result=new JSONArray();
        if(files==null)return result;
        Arrays.sort(files);
        for(String file:files){
            if(!file.endsWith(".json"))continue;
            String id=file.substring(0,file.length()-5);
            String text="";
            try(InputStream in=builtin?assets.open("stations/"+file):new FileInputStream(path(id))){
                ByteArrayOutputStream bytes=new ByteArrayOutputStream();
                byte[] buf=new byte[4096];
                int n;
                while((n=in.read(buf))!=-1){
                    if(bytes.size()+n>262144)throw new IOException("Station too large");
                    bytes.write(buf,0,n);
                }
                text=bytes.toString("UTF-8");
            }catch(IOException ignored){}
            result.put(new JSONObject().put("id",id).put("text",text));
        }
        return result;
    }
    synchronized String snapshot(){
        try{return new JSONObject().put("builtins",read(true)).put("custom",read(false)).toString();}
        catch(Exception e){return "{\"builtins\":[],\"custom\":[]}";}
    }
    synchronized void apply(String json)throws Exception{
        JSONObject edits=new JSONObject(json);
        JSONArray put=edits.getJSONArray("put"),remove=edits.getJSONArray("remove");
        if(!dir.isDirectory()&&!dir.mkdirs())throw new IOException("Cannot create station directory");
        for(int i=0;i<put.length();i++){
            JSONObject entry=put.getJSONObject(i);
            File target=path(entry.getString("id"));
            byte[] text=entry.getString("text").getBytes(StandardCharsets.UTF_8);
            if(text.length>262144)throw new IOException("Station too large");
            Path temp=Files.createTempFile(dir.toPath(),"station",".tmp");
            try{
                Files.write(temp,text);
                Files.move(temp,target.toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
            }finally{Files.deleteIfExists(temp);}
        }
        for(int i=0;i<remove.length();i++)Files.deleteIfExists(path(remove.getString(i)).toPath());
    }
}
