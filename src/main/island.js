'use strict';
const {app, BrowserWindow, screen, ipcMain, dialog, shell, globalShortcut, Notification, powerMonitor} = require('electron');
const fs = require('fs');
const path = require('path');
const {Menu,clipboard,net}=require('electron');
const {spawn} = require('child_process');
let win, config, expanded = false, picker = false, timer, end = 0, controls;
let library = {pins:[],files:[]};
const storage = () => path.join(app.getPath('userData'),'island-library.json');
function send(type,value) {
  if (win && !win.isDestroyed()) win.webContents.send('bars:island-event',{type,value});
}
let collapse, refresh, hidden=false, automatic=false, lastActive=0, displayId;
let shortcuts=[], patch, lastCopy='', privacyProcess;
function targetDisplay(){
  if(config.islandFollow)return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  return screen.getAllDisplays().find(d=>String(d.id)===config.islandDisplay)||screen.getPrimaryDisplay();
}
function place(){
  if(!win)return;
  const display=targetDisplay();
  displayId=display.id;
  const area=display.workArea;
  const margin=expanded&&config.islandSeparateY?config.islandOpenY:config.islandOffset;
  const scale=Math.min(config.islandScale/100,area.width/400,(area.height-margin)/194);
  const width=Math.round((expanded?400:config.islandCollapsedLyrics?340:246)*scale);
  const anchor={left:0,center:.5,right:1}[config.islandPosition]??.5;
  const offset=Math.round((area.width-width)*anchor)+config.islandX;
  win.webContents.setZoomFactor(scale);
  win.setBounds({x:area.x+Math.max(0,Math.min(area.width-width,offset)),y:area.y+margin,width,height:Math.round((expanded?194:42)*scale)});
}
function expand(value){
  if(!win||picker)return;
  clearTimeout(collapse);
  const wasOpen=expanded;
  expanded=config.islandMode==='fixed'||value;
  lastActive=Date.now();
  if(expanded){
    place();
    send('open',true);
  }else{
    send('open',false);
    if(wasOpen&&config.islandMotion)collapse=setTimeout(place,config.islandSpeed+30);
    else place();
    if(controls){controls.stdin.end();controls=null;}
  }
}
function toggleVisibility(){
  hidden=!hidden;
  if(hidden)win.hide();
  else{lastActive=Date.now();automatic=false;place();win.showInactive();}
}
let boundKeys='';
function bindings(){
  const keys=JSON.stringify([config.islandHotkey,config.islandFindKey,config.islandLookup]);
  if(keys===boundKeys&&shortcuts.length)return;
  boundKeys=keys;
  for(const shortcut of shortcuts)globalShortcut.unregister(shortcut);
  shortcuts=[];
  function bind(key,fn){
    const shortcut='Control+Alt+'+key;
    if(globalShortcut.register(shortcut,fn))shortcuts.push(shortcut);
    else console.warn('Shortcut unavailable',shortcut);
  }
  bind('I',()=>{if(hidden)toggleVisibility();expand(!expanded);});
  bind(config.islandHotkey,toggleVisibility);
  if(config.islandLookup)bind(config.islandFindKey,()=>{
    if(hidden)toggleVisibility();
    expand(true);win.show();send('page','lookup');
  });
}
function background(){
  if(!win||hidden||picker)return;
  if(config.islandFollow&&displayId!==targetDisplay().id)place();
  const point=screen.getCursorScreenPoint(), box=win.getBounds();
  if(point.x>=box.x&&point.x<box.x+box.width&&point.y>=targetDisplay().workArea.y&&point.y<=box.y+box.height)lastActive=Date.now();
  const hide=(config.islandHideFull&&!!require('./win32').fullscreenApp())||
    (config.islandAutoHide&&Date.now()-lastActive>config.islandTimeout*1000);
  if(hide!==automatic){
    automatic=hide;
    if(hide)win.hide();else win.showInactive();
  }
  if(!hide&&config.islandClipboard){
    const text=clipboard.readText().slice(0,160);
    if(text!==lastCopy){lastCopy=text;if(text)send('copy',text);}
  }
}
function context(){
  const choice=(label,key,values)=>({label,submenu:values.map(value=>({
    label:({dark:'Obsidian',light:'Porcelain',square:'Windows 11'})[value]||String(value),type:'radio',checked:config[key]===value,click:()=>patch({[key]:value})
  }))});
  Menu.buildFromTemplate([
    choice('Theme','islandTone',['dark','graphite','slate','nord','evergreen','espresso','plum','light','art','custom']),
    choice('Shape','islandShape',['pill','notch','square']),
    choice('Opening','islandMode',['hover','click','fixed']),
    ...[['Collapsed lyrics','islandCollapsedLyrics'],['Depth shading','islandShadow']].map(([label,key])=>({label,type:'checkbox',checked:config[key],click:()=>patch({[key]:!config[key]})})),
    {label:'Island settings',click:()=>send('settings')},
    {label:'Pin open',type:'checkbox',checked:config.islandMode==='fixed',click:item=>patch({islandMode:item.checked?'fixed':'hover'})},
    choice('Opacity','islandOpacity',[60,75,85,95,100]),
    choice('Lyrics sync (ms)','islandLyricsShift',[-1000,-500,0,500,1000]),
    {label:'Hide island',click:toggleVisibility}
  ]).popup({window:win});
}
function readControls() {
  if (!win || !expanded) return;
  if (!controls) {
    controls = spawn(path.join(__dirname,'../../tools/BarsControls.exe'),[],{windowsHide:true});
    let pending='';
    controls.stdout.on('data',chunk=>{
      const parts=(pending+chunk).split('\n');
      pending=parts.pop();
      for(const line of parts) {
        try {send('levels',JSON.parse(line));}catch{}
      }
    });
    controls.stdin.on('error',()=>{});
    controls.on('error',()=>send('error','Audio controls unavailable'));
    const child = controls;
    child.on('close',()=>{if(controls===child)controls=null;});
  }
  controls.stdin.write('read\n');
}
function stop() {
  clearTimeout(timer);
  end=0;
  if (controls) {controls.stdin.end();controls=null;}
  if (win) win.destroy();
  win=null;
  clearTimeout(collapse);clearInterval(refresh);
  privacyProcess?.kill();privacyProcess=null;
  for(const shortcut of shortcuts)globalShortcut.unregister(shortcut);
  shortcuts=[];lastCopy='';hidden=false;automatic=false;expanded=false;
}
function sync(next) {
  config=next;
  if (!config.islandEnabled) {if(win)stop();return;}
  if (!win) {
    win=new BrowserWindow({show:false,frame:false,transparent:true,backgroundColor:"#00000000",roundedCorners:false,skipTaskbar:true,resizable:false,
      alwaysOnTop:true,hasShadow:false,webPreferences:{preload:path.join(__dirname,'preload.js'),sandbox:true,contextIsolation:true}});
    win.setAlwaysOnTop(true,'floating');
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',event=>event.preventDefault());
    const created=win;
    win.on('closed',()=>{if(win===created)win=null;});
    win.once('ready-to-show',()=>{if(win===created){place();win.showInactive();send('open',expanded);}});
    win.loadFile(path.join(__dirname,'../island/index.html'));
    win.webContents.on('context-menu',context);
  }
  lastActive=Date.now();
  win.setAlwaysOnTop(config.islandAlwaysTop,'floating');

  bindings();
  clearInterval(refresh);
  if(config.islandClipboard)lastCopy=clipboard.readText().slice(0,160);
  else lastCopy='';
  if(config.islandFollow||config.islandHideFull||config.islandAutoHide||config.islandClipboard)refresh=setInterval(background,400);
  else if(automatic&&!hidden){automatic=false;win.showInactive();}
  if(config.islandPrivacy&&!privacyProcess){
    privacyProcess=spawn(path.join(__dirname,'../../tools/BarsControls.exe'),['privacy'],{windowsHide:true});
    privacyProcess.stdout.on('data',chunk=>send('privacy',chunk.toString().trim()));
    privacyProcess.on('error',()=>send('error','Indicators unavailable'));
  }else if(!config.islandPrivacy&&privacyProcess){
    privacyProcess.kill();privacyProcess=null;send('privacy','');
  }
  if(win.webContents.isLoading()) {expanded=config.islandMode==='fixed'; place(); return;}
  send('config',config);
  expand(config.islandMode==='fixed');
}
function alert(text) {
  if(config.islandAlerts)send('alert',text);
}
function init(next,update) {
  patch=update;
  try {library=JSON.parse(fs.readFileSync(storage(),'utf8'));}catch{}
  if(!next.islandRemember)library.files=[];
  for(const event of ['display-added','display-removed','display-metrics-changed'])screen.on(event,place);
  powerMonitor.on('on-ac',()=>alert('Charger connected'));
  powerMonitor.on('on-battery',()=>alert('On battery'));
  ipcMain.handle('bars:island',async(event,action,value)=>{
    if(action==='displays')return screen.getAllDisplays().map((d,i)=>({id:String(d.id),label:d.label||'Display '+(i+1)}));
    if(event.sender!==win?.webContents)return;
    if(action==='clipboard'&&config.islandLookup)return clipboard.readText().slice(0,150);
    if(action==='lookup'&&config.islandLookup){
      const q=String(value).trim().slice(0,150);
      if(!q)return '';
      try{
        const response=await net.fetch('https://en.wikipedia.org/api/rest_v1/page/summary/'+encodeURIComponent(q));
        return (await response.json()).extract||'No summary found.';
      }catch{return 'Lookup unavailable.';}
    }
    if(action==='drag'&&library.files[value])event.sender.startDrag({file:library.files[value],icon:path.join(__dirname,'../../assets/icon.png')});
    if(action==='clear')library.files=[];
    if(action==='open')return expand(Boolean(value));
    if(action==='read')return readControls();
    if(action==='level'&&controls&&/^(volume|mic|brightness) \d{1,3}$/.test(value))controls.stdin.write(value+'\n');
    if(action==='timer'){
      clearTimeout(timer);
      end=value?Date.now()+Math.min(86400,Math.max(1,Number(value)))*1000:0;
      if(end)timer=setTimeout(()=>{
        end=0;send('alert','Timer finished');
        if(Notification.isSupported())new Notification({title:'Bars',body:'Timer finished'}).show();
      },end-Date.now());
      return end;
    }
    const links={wifi:'ms-settings:network-wifi',bluetooth:'ms-settings:bluetooth',sound:'ms-settings:sound',display:'ms-settings:display',focus:'ms-settings:quiethours',power:'ms-settings:batterysaver',notifications:'ms-settings:notifications'};
    if(action==='link'&&Object.hasOwn(links,value))return shell.openExternal(links[value]);
    if(action==='pick'){
      picker=true;
      try{
        const result=await dialog.showOpenDialog(win,{properties:['openFile','multiSelections'],filters:[{name:'Apps and shortcuts',extensions:['exe','lnk']}]});
        library.pins=[...new Set([...library.pins,...result.filePaths])].slice(0,12);
      } finally{picker=false;}
    }
    if(action==='drop'&&config.islandFiles)library.files=[...new Set([...value.filter(p=>path.isAbsolute(p)),...library.files])].slice(0,config.islandCapacity);
    if(action==='remove'||action==='launch'){
      const list=value.kind==='pins'?library.pins:library.files;
      if(!list[value.index])return;
      if(action==='remove')list.splice(value.index,1);
      else if(value.kind==='pins')return shell.openPath(list[value.index]);
      else return shell.openPath(list[value.index]);
    }
    if(['pick','drop','remove','clear'].includes(action)){
      fs.mkdirSync(app.getPath('userData'),{recursive:true});
      fs.writeFileSync(storage(),JSON.stringify({...library,files:config.islandRemember?library.files:[]}));
    }
    if(['state','pick','drop','remove','clear'].includes(action))return {end,expanded,pins:library.pins.map(p=>path.basename(p)),files:library.files.map(p=>path.basename(p))};
  });
  sync(next);
}
module.exports={init,sync,stop};
