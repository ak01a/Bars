using System;
using System.Management;
using System.Runtime.InteropServices;
[ComImport,Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class Devices {}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface Enumerator {
 void All(); void Default(int flow,int role,out Device device);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface Device {
 void Activate(ref Guid id,int context,IntPtr args,[MarshalAs(UnmanagedType.IUnknown)] out object result);
}
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface Endpoint {
 void Register(); void Unregister(); void Count(); void SetDb();
 void Set(float level,ref Guid context); void GetDb(); void Get(out float level);
}
class Controls {
 static int Audio(int flow,int set){
 try{
 Device dev;((Enumerator)new Devices()).Default(flow,1,out dev);
 object obj;Guid id=typeof(Endpoint).GUID;dev.Activate(ref id,23,IntPtr.Zero,out obj);
 var ep=(Endpoint)obj;float value;Guid context=Guid.Empty;
 if(set>=0)ep.Set(set/100f,ref context);
 ep.Get(out value);return (int)Math.Round(value*100);
 }catch{return -1;}
 }
 static int Light(int set){
 try{
 string name=set<0?"WmiMonitorBrightness":"WmiMonitorBrightnessMethods";
 using(var query=new ManagementObjectSearcher(@"root\WMI","SELECT * FROM "+name)){
 foreach(ManagementObject item in query.Get()){
 if(set<0)return Convert.ToInt32(item["CurrentBrightness"]);
 item.InvokeMethod("WmiSetBrightness",new object[]{(uint)0,(byte)set});return set;
 }}
 }catch{}
 return -1;
 }
 static bool Active(Microsoft.Win32.RegistryKey key){
 if(key==null)return false;
 long started=Convert.ToInt64(key.GetValue("LastUsedTimeStart",0L));
 if(started>0&&Convert.ToInt64(key.GetValue("LastUsedTimeStop",0L))==0)return true;
 foreach(string name in key.GetSubKeyNames()){
 using(var sub=key.OpenSubKey(name)){if(Active(sub))return true;}
 }
 return false;
 }
 static bool InUse(string sensor){
 try{
 using(var key=Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\"+sensor))return Active(key);
 }catch{return false;}
 }
 static void Main(string[] args){
 if(args.Length>0&&args[0]=="privacy"){
 string previous=null;
 while(true){
 string state=(InUse("microphone")?"mic ":"")+(InUse("webcam")?"camera":"");
 if(state!=previous){Console.WriteLine(state);previous=state;}
 System.Threading.Thread.Sleep(2000);
 }
 }
 string line;
 while((line=Console.ReadLine())!=null){
 var pair=line.Split(' ');int v=pair.Length==2?Math.Min(100,int.Parse(pair[1])):-1;
 int volume=Audio(0,pair[0]=="volume"?v:-1);
 int mic=Audio(1,pair[0]=="mic"?v:-1);
 int brightness=Light(pair[0]=="brightness"?v:-1);
 Console.WriteLine("[{0},{1},{2}]",volume,mic,brightness);
 }}
}
