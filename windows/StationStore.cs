using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

internal sealed class StationFile {
 public string id {get;set;}
 public string text {get;set;}
}
internal sealed class StationEdits {
 public StationFile[] put {get;set;}
 public string[] remove {get;set;}
}
internal sealed class StationStore {
 readonly string presets,custom;
 public StationStore(string root){
  presets=Path.Combine(root,"ui","stations");
  custom=Path.Combine(root,"Data","stations");
 }
 static string FileName(string id){
  if(!Regex.IsMatch(id,@"\A[a-zA-Z0-9_-]{1,80}\z")||
     Regex.IsMatch(id,@"^(CON|NUL|AUX|PRN|COM[0-9]|LPT[0-9])$",RegexOptions.IgnoreCase))throw new InvalidDataException();
  return id+".json";
 }
 static List<StationFile> Read(string dir){
  var files=new List<StationFile>();
  if(!Directory.Exists(dir))return files;
  var paths=Directory.GetFiles(dir,"*.json");
  Array.Sort(paths,StringComparer.Ordinal);
  foreach(var path in paths){
   string id=Path.GetFileNameWithoutExtension(path),text="";
   try{
    if(FileName(id)==Path.GetFileName(path)&&new FileInfo(path).Length<=262144&&
       (File.GetAttributes(path)&FileAttributes.ReparsePoint)==0)text=File.ReadAllText(path,Encoding.UTF8);
   }catch(IOException){}catch(UnauthorizedAccessException){}catch(InvalidDataException){}
   files.Add(new StationFile{id=id,text=text});
  }
  return files;
 }
 public object Snapshot(){
  return new {builtins=Read(presets),custom=Read(custom)};
 }
 public void Apply(StationEdits edits){
  Directory.CreateDirectory(custom);
  foreach(var entry in edits.put){
   string path=Path.Combine(custom,FileName(entry.id));
   if(Encoding.UTF8.GetByteCount(entry.text)>262144)throw new InvalidDataException();
   string temp=Path.Combine(custom,Guid.NewGuid().ToString("N")+".tmp");
   try{
    File.WriteAllText(temp,entry.text,new UTF8Encoding(false));
    if(File.Exists(path))File.Replace(temp,path,null);
    else File.Move(temp,path);
   }finally{if(File.Exists(temp))File.Delete(temp);}
  }
  foreach(string id in edits.remove)File.Delete(Path.Combine(custom,FileName(id)));
 }
}
