'use strict';
const api=window.pulse;
const $=id=>document.getElementById(id);
const call=api.island;
let config={}, expanded=false, pinned=false, page='home', leave, hover, message='', clearMessage;
let song={}, timeline, lines=[], trackKey='', end=0, poll, library={pins:[],files:[]};
const icon='../../assets/icon.png';
function flash(text){
  message=text; clearTimeout(clearMessage);
  clearMessage=setTimeout(()=>{message='';tick();},3200);
  tick();
}
let dragging=false, pending=0, currentAnimation, idleWeather='';
const seek=$('progress');
seek.oninput=()=>{dragging=true;seek.title=Math.round(seek.value*timeline.duration/1000)+' s';};
seek.onpointercancel=seek.onblur=()=>dragging=false;
seek.onchange=()=>{
 dragging=false;
 if(!timeline?.duration)return;
 const position=Math.round(seek.value*timeline.duration);
 pending=Date.now()+800;
 timeline={...timeline,position,updated:Date.now()};
 api.mediaCommand('seek:'+position);
 setTimeout(async()=>{if(Date.now()>=pending){timeline=await api.getTimeline();tick();}},1100);
};
const pages={home:'Quick',apps:'Dock',tools:'Timer',files:'Files',tasks:'Tasks',water:'Water',calendar:'Calendar',forecastPage:'Weather',hardware:'Stats',verses:'Lyrics',lookup:'Lookup'};
const buttons=[...document.querySelectorAll('[data-page]')];
function theme(){document.body.dataset.material=config.islandMaterial;
  document.body.dataset.shape=config.islandShape;
  document.body.classList.toggle('depth',config.islandShadow);
  document.body.style.fontSize=13*config.islandFont/100+'px';
  for(const b of buttons)b.hidden=!!pages[b.dataset.page]&&!config['island'+pages[b.dataset.page]];
  if(pages[page]&&!config['island'+pages[page]])select('music');
  seek.hidden=!config.islandProgress;
  $('forecast').hidden=!config.islandWeather;
  $('battery').hidden=!config.islandBattery;
  $('privacy').hidden=!config.islandPrivacy;
  if(config.islandWeather&&!idleWeather)weather();

  if(config.islandCollapsedLyrics&&song.title)loadLyrics();

  const tone=config.islandTone;
  document.body.classList.toggle('light',tone==='light');
  document.body.classList.toggle('still',!config.islandMotion);
  const style=document.body.style;
  style.setProperty('--alpha',String(config.islandOpacity/100));
  style.removeProperty('--base');
  const hex=({graphite:'#202124',slate:'#202637',nord:'#2e3440',evergreen:'#102921',espresso:'#30221e',plum:'#311e35',custom:config.islandCustom,dark:'#060606'})[tone];
  if(hex)style.setProperty('--base',hex.slice(1).match(/../g).map(x=>parseInt(x,16)).join(','));
  style.color=tone==='custom'?config.islandInk:'';
  style.setProperty('--accent',tone==='custom'?config.islandAccent:'');
  if(tone==='app')style.setProperty('--base',({rose:'39,20,31',ocean:'8,33,41',minimal:'19,19,19'})[config.appTheme]||'14,12,22');
  if(tone==='art'&&song.art&&$('cover').naturalWidth){
    const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
    const ctx=canvas.getContext('2d');ctx.drawImage($('cover'),0,0,1,1);
    style.setProperty('--base',Array.from(ctx.getImageData(0,0,1,1).data.slice(0,3),v=>Math.round(v*.36)).join(','));
  }
  palette();
  $('dock').hidden=!config.islandDock;
  $('line').hidden=!config.islandLyrics;
}
function tick(){
  const date=new Date();
  const time=date.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:config.islandSeconds?'2-digit':undefined,hour12:config.islandClock==='auto'?undefined:config.islandClock==='12'});
  const remaining=Math.max(0,Math.ceil((end-Date.now())/1000));
  const timer=Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0');
  const position=(timeline?.position||0)+(song.status==='Playing'&&timeline?Date.now()-timeline.updated:0);
  const lyric=lines.findLast(x=>x.time<=position+(config.lyricsOffset||0)+config.islandLyricsShift)?.text;
  const summary=message||(config.islandCollapsedLyrics&&lyric)||song.title||(config.islandIdle==='name'?'Bars':config.islandIdle==='stats'?'CPU '+$('cpu').textContent+' · RAM '+$('ram').textContent:config.islandWeather?idleWeather:'');
  $('tiny').hidden=!song.title&&!expanded;
  $('settings').hidden=!expanded;
  if(!expanded&&!summary)$('time').style.margin='auto';else $('time').style.margin='';
  if($('summary').textContent!==summary)$('summary').textContent=summary;
  if($('time').textContent!==(remaining?timer:time))$('time').textContent=remaining?timer:time;
  renderPill(summary,position,lyric);
  if(!expanded)return;
  $('bigTime').textContent=time;
  $('date').textContent=config.islandDate==='iso' ? date.toLocaleDateString('sv-SE'):date.toLocaleDateString([],{weekday:config.islandDate,month:config.islandDate,day:'numeric'});
  $('count').textContent=remaining?timer:'Focus timer';
  seek.disabled=!timeline?.duration;
  if(!dragging)seek.value=timeline?.duration?Math.min(1,position/timeline.duration):0;
  if(page==='water')renderWater();
  if(page==='verses')$('verses').textContent=lyric||'No synchronized lyrics available';
  if(page==='music'&&config.islandLyrics){
    const current=lines.findLast(item=>item.time<=position+(config.lyricsOffset||0));
    $('line').textContent=lyric||song.artist||'Start playback in a media app';
  }
}
async function updateSong(next){
  song=next||{};
  if(expanded&&page==='music'&&song.status==='Playing')waveOn();else waveOff();
  if(config.islandAutoApps.toLowerCase().split(',').some(x=>x.trim()&&[song.title,song.source,song.app].join(' ').toLowerCase().includes(x.trim())))song={};
  const key=[song.title,song.artist,song.album].join('|');
  $('title').textContent=song.title||'Nothing playing';
  $('artist').textContent=song.artist||'Windows media';
  $('play').textContent=song.status==='Playing'?'Ⅱ':'▶';
  $('tiny').src=$('cover').src=song.art||icon;
  if(key!==trackKey){
    if(trackKey&&config.islandAlerts&&song.title)flash(song.title);
    trackKey=key;lines=[];timeline=null;
    pending=0;dragging=false;
    if(config.islandExpandSong&&song.title&&!expanded)call('open',true);
    if(config.islandCollapsedLyrics||expanded)loadLyrics();
  }
  tick();
}
async function loadLyrics(){
  if(!song.title||(!config.islandLyrics&&!config.islandCollapsedLyrics)||lines.length)return;
  const key=trackKey;
  const {title,artist,album,app}=song;
  const result=await api.lookupLyrics({title,artist,album,app,duration:timeline?.duration||0});
  if(key===trackKey)lines=result?.lines||[];
}
async function monitor(){
  if(!(expanded&&['home','hardware'].includes(page))&&config.islandIdle!=='stats')return;
  const sample=(await api.getMonitor()).at(-1);
  if(!sample){if(expanded&&page==='hardware')setTimeout(()=>{if(expanded&&page==='hardware')monitor();},1100);return;}renderHardware(sample);
  $('cpu').textContent=Math.round(sample.cpu)+'%';
  $('ram').textContent=Math.round(sample.ram.used/sample.ram.total*100)+'%';
  $('net').textContent=sample.net?Math.round(sample.net.down/1024)+' KB/s':'—';
  $('meters').textContent='CPU '+$('cpu').textContent+'   ·   RAM '+$('ram').textContent+'   ·   Download '+$('net').textContent;
}
$('search').onsubmit=async e=>{e.preventDefault();$('answer').textContent='Searching…';$('answer').textContent=await call('lookup',$('query').value);};
$('clearShelf').onclick=async()=>list(await call('clear'));
document.addEventListener('wheel',e=>{
 if(!expanded||e.target.closest('input,textarea,#files,#tools,#tasks,#apps,#lookup,#water')||Math.abs(e.deltaY)<1)return;
 if(performance.now()-wheelTime<220)return;wheelTime=performance.now();
 const visible=buttons.filter(b=>!b.hidden),i=visible.findIndex(b=>b.dataset.page===page);
 const b=visible[(i+Math.sign(e.deltaY)+visible.length)%visible.length];select(b.dataset.page);
},{passive:true});
async function weather(){
 const w=await api.getWeather(false);
 if(!w?.current)return;
 idleWeather=Math.round(w.current.temperature)+'°';renderWeather(w);
 $('forecast').textContent=idleWeather;
 $('city').textContent=idleWeather;
 $('week').replaceChildren(...w.days.slice(0,7).map(d=>{const row=document.createElement('div');row.textContent=d.date+'    '+Math.round(d.low)+'° – '+Math.round(d.high)+'°';return row;}));
}
function select(next){
  if(pages[next]&&!config['island'+pages[next]])return;
  for(const el of document.querySelectorAll('.extra'))el.hidden=el.id!==next;
  if(next==='calendar'){
    const d=new Date(),y=d.getFullYear(),m=d.getMonth();
    $('month').textContent=d.toLocaleDateString([],{month:'long',year:'numeric'});
    $('days').replaceChildren(...['Su','Mo','Tu','We','Th','Fr','Sa',...Array(new Date(y,m,1).getDay()).fill(''),...Array.from({length:new Date(y,m+1,0).getDate()},(_,i)=>i+1)].map(n=>{const e=document.createElement('span');e.textContent=n;return e;}));
  }
  if(next==='forecastPage')weather();
  if(next==='lookup'){ $('query').focus();suggest(); }
  if(next==='verses')loadLyrics();
  if(next!==page&&config.islandMotion&&config.islandPageMotion!=='none')$(next==='home'||next==='music'?'grid':next).animate([{opacity:0,transform:config.islandPageMotion==='slide'?'translateY(7px)':'none'},{opacity:1,transform:'none'}],{duration:150,easing:'ease-out'});

  page=next;renderPage(next);
  document.body.classList.toggle('clean',config.islandMinimal&&page==='music'&&!config.islandLyrics);
  if(expanded&&page==='home')call('read');
  $('grid').hidden=!['home','music'].includes(page);
  $('grid').classList.toggle('music',page==='music');
  for(const id of ['music','tools','apps','files','water','tasks'])$(id).hidden=id!==page;
  for(const button of document.querySelectorAll('[data-page]'))button.classList.toggle('active',button.dataset.page===page);
  if(expanded&&page==='music')loadLyrics();
  if(expanded&&['home','hardware'].includes(page)){
    monitor();
    if(config.islandWeather)api.getWeather(false).then(result=>{
      $('forecast').textContent=result?.current?Math.round(result.current.temperature)+'° · '+result.place:'Set weather location';
    });
  }
  tick();
}
function show(open){
  if(open&&!expanded)page=config.islandMinimal||!config.islandQuick?'music':'home';
  document.body.classList.toggle('opened',open||innerHeight>100);
  if(!open)waveOff();
  expanded=open;
  if(!open)pinned=false;
  const main=document.querySelector('main');
  const panel=$('panel');
  const header=document.querySelector('header');
  const from=currentAnimation ? getComputedStyle(main).clipPath : null;
  const oldOpacity=currentAnimation ? Number(getComputedStyle(panel).opacity) : open ? 0 : 1;
  currentAnimation?.cancel();
  currentAnimation=null;
  for(const layer of [header,panel]) for(const animation of layer.getAnimations())animation.cancel();
  const width=config.islandCollapsedLyrics?340:246;
  const inset=400-width;
  const left=config.islandPosition==='left'?0:config.islandPosition==='right'?inset:inset/2;
  const radius=config.islandShape==='square'?'10px':config.islandShape==='notch'?'0 0 22px 22px':'21px';
  const small='inset(0 '+(inset-left)+'px 152px '+left+'px round '+radius+')';
  const large='inset(0 0 0 0 round '+(config.islandShape==='pill'?'45px':radius)+')';
  header.style.setProperty('--compact-width',width+'px');
  header.style.setProperty('--compact-left',left+'px');
  const curve=open?config.islandCurve:config.islandCloseCurve;
  const easing={snap:'cubic-bezier(.15,.85,.25,1)',balanced:'cubic-bezier(.22,.75,.2,1)',smooth:'ease-in-out',spring:'cubic-bezier(.2,.92,.3,1.07)'}[curve];
  if(config.islandMotion&&(open||!$('panel').hidden)){
    panel.hidden=false;
    main.classList.add('morph');
    const duration=config.islandSpeed*(curve==='snap'?.72:1);
    const a=currentAnimation=main.animate([
      {clipPath:from||(open?small:large)},
      {clipPath:open?large:small}
    ],{duration,easing,fill:'forwards'});
    panel.animate([{opacity:oldOpacity},{opacity:open?1:0}],{duration:duration*.58,easing:'ease-out',fill:'forwards'});
    header.animate([{opacity:1-oldOpacity},{opacity:open?0:1}],{duration:duration*.65,easing:'ease-in-out',fill:'forwards'});
    a.onfinish=()=>{
      if(open){
        main.classList.remove('morph');
        a.cancel();
        currentAnimation=null;
      }else panel.hidden=true;
    };
  }else{
    main.classList.remove('morph');
    panel.hidden=!open;
  }
  clearInterval(poll);
  if(open){select(page);poll=setInterval(monitor,2500);}
  tick();
}
window.onresize=()=>{if(!expanded&&innerHeight<100){document.body.classList.remove('opened');
document.querySelector('main').classList.remove('morph');
for(const a of document.querySelector('header').getAnimations())a.cancel();currentAnimation?.cancel();currentAnimation=null;$('panel').hidden=true;}};
function list(state){
  library=state;end=state.end;
  $('dock').replaceChildren();
  for(const kind of ['pins','files']){
    const host=kind==='pins'?$('pins'):$('shelf');
    host.replaceChildren();
    state[kind].forEach((name,index)=>{
      const row=document.createElement('div');
      const launch=document.createElement('button');
      launch.textContent=name.replace(/\.(exe|lnk)$/i,'');
      launch.onclick=async()=>{const error=await call('launch',{kind,index});if(error)flash(error);};
      const remove=document.createElement('button');remove.textContent='×';remove.title='Remove shortcut';
      remove.onclick=async()=>list(await call('remove',{kind,index}));
      if(kind==='files'){launch.draggable=true;launch.ondragstart=e=>{e.preventDefault();call('drag',index);};}row.append(launch,remove);host.append(row);
      if(kind==='pins'){
        const shortcut=launch.cloneNode(true);shortcut.onclick=launch.onclick;$('dock').append(shortcut);
      }
    });
  }
}
for(const [key,label] of [['volume','Volume'],['mic','Mic level'],['brightness','Brightness']]){
  const row=document.createElement('label');row.textContent=label;
  const slider=document.createElement('input');slider.type='range';slider.id=key;slider.disabled=true;
  const output=document.createElement('output');output.textContent='—';
  slider.oninput=()=>output.textContent=slider.value+'%';
  slider.onchange=()=>call('level',key+' '+slider.value);
  row.append(slider,output);$('levels').append(row);
}
api.islandEvent(({type,value})=>{
  if(type==='settings')api.openDashboard('island');
  if(type==='open')show(value);
  if(type==='page')select(value);
  if(type==='copy')flash(value);
  if(type==='privacy')privacy(value);
  if(type==='config'){config=value;theme();}
  if(type==='alert'||type==='error')flash(value);
  if(type==='levels')value.forEach((v,i)=>{
    const input=$(['volume','mic','brightness'][i]);
    input.disabled=v<0;
    if(v>=0)input.value=v;
    input.nextElementSibling.textContent=v<0?'N/A':v+'%';
  });
});
$('toggle').onclick=()=>{pinned=!expanded||(!pinned&&config.islandMode==='hover');call('open',pinned);};
document.documentElement.onmouseenter=()=>{
  clearTimeout(leave);
  if(!expanded&&config.islandMode==='hover')hover=setTimeout(()=>call('open',true),config.islandHoverDelay);
};
document.documentElement.onmouseleave=()=>{
  clearTimeout(hover);
  if(!pinned&&config.islandMode==='hover')leave=setTimeout(()=>call('open',false),190);
};
document.onkeydown=e=>{if(e.key==='Escape')call('open',false);};
$('settings').onclick=()=>api.openDashboard('island');
$('forecast').onclick=()=>api.openDashboard('weather');
$('cover').onload=theme;
document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>select(b.dataset.page));
document.querySelectorAll('[data-link]').forEach(b=>b.onclick=()=>call('link',b.dataset.link));
document.querySelectorAll('[data-command]').forEach(b=>b.onclick=()=>api.mediaCommand(b.dataset.command));
$('start').onclick=async()=>{end=await call('timer',Math.max(1,Number($('minutes').value)||25)*60);tick();};
$('cancel').onclick=async()=>{end=await call('timer',0);tick();};
$('note').value=localStorage.getItem('barsNote')||'';
$('note').oninput=()=>localStorage.setItem('barsNote',$('note').value);
$('pin').onclick=async()=>list(await call('pick'));
document.ondragover=e=>{e.preventDefault();if(!expanded&&config.islandFiles)call('open',true);};
document.ondrop=async e=>{
  e.preventDefault();if(!config.islandFiles)return;pinned=true;
  list(await api.dropFiles(Array.from(e.dataTransfer.files)));select('files');
};
api.onNowPlaying(updateSong);
api.onTimeline(value=>{if(Date.now()>=pending)timeline=value;tick();});
async function start(){
  config=await api.getSettings();theme();
  const state=await call('state');list(state);show(state.expanded);
  await updateSong(await api.watchNowPlaying());
  timeline=await api.getTimeline();
  if(navigator.getBattery){
    const battery=await navigator.getBattery();
    const refresh=()=>$('battery').textContent=(battery.charging?'⚡ ':'')+Math.round(battery.level*100)+'%';
    battery.onlevelchange=battery.onchargingchange=refresh;refresh();
  }
}
const tasks=JSON.parse(localStorage.getItem('barsTasks')||'[]');
function renderTasks(){
  $('taskList').replaceChildren();
  tasks.forEach((task,index)=>{
    const row=document.createElement('div');
    const done=document.createElement('input');
    done.type='checkbox';done.checked=task.done;
    done.onchange=()=>{task.done=done.checked;renderTasks();};
    const text=document.createElement(task.done?'s':'span');
    text.textContent=task.text;
    const remove=document.createElement('button');
    remove.textContent='×';remove.title='Remove task';
    remove.onclick=()=>{tasks.splice(index,1);renderTasks();};
    row.append(done,text,remove);$('taskList').append(row);
  });
  localStorage.setItem('barsTasks',JSON.stringify(tasks));
}
$('taskForm').onsubmit=e=>{
  e.preventDefault();
  const text=$('taskInput').value.trim();
  if(text)tasks.unshift({text,done:false});
  $('taskInput').value='';renderTasks();
};
renderTasks();
let water=JSON.parse(localStorage.getItem('barsWater')||'{}');
let previousWater='';
function renderWater(){
  const day=new Date().toDateString();
  if(water.day!==day)water={day,drinks:[]};
  const goal=Number($('goal').value)||2000;
  const total=water.drinks.length*250;
  const key=[day,total,goal].join('|');
  if(key===previousWater)return;
  previousWater=key;
  $('waterTotal').textContent=total+' / '+goal+' ml today';
  $('waterBar').max=goal;$('waterBar').value=total;
  $('history').replaceChildren();
  for(let hour=0;hour<24;hour++){
    const bar=document.createElement('i');
    const amount=water.drinks.filter(h=>h===hour).length;
    bar.style.height=Math.min(16,2+amount*4)+'px';
    bar.title=hour+':00 · '+amount*250+' ml';
    $('history').append(bar);
  }
  localStorage.setItem('barsWater',JSON.stringify(water));
}
$('goal').value=localStorage.getItem('waterGoal')||2000;
$('goal').onchange=()=>{
  $('goal').value=Math.min(10000,Math.max(250,Number($('goal').value)||2000));
  localStorage.setItem('waterGoal',$('goal').value);renderWater();
};
$('drink').onclick=()=>{renderWater();water.drinks.push(new Date().getHours());renderWater();};
$('undoDrink').onclick=()=>{renderWater();water.drinks.pop();renderWater();};
let reminderTimer;
$('reminder').value=localStorage.getItem('waterReminder')||'0';
$('reminder').onchange=()=>{
  clearInterval(reminderTimer);
  const minutes=Number($('reminder').value);
  localStorage.setItem('waterReminder',String(minutes));
  if(minutes)reminderTimer=setInterval(()=>{
    renderWater();
    if(water.drinks.length*250<Number($('goal').value))flash('Water break');
  },minutes*60000);
};
$('reminder').onchange();
navigator.mediaDevices?.addEventListener('devicechange',()=>{
  if(config.islandChangeDevices)flash('Media devices changed');
});
window.addEventListener("DOMContentLoaded",start);
setInterval(()=>{tick();if(!expanded&&config.islandIdle==='stats'&&new Date().getSeconds()%4===0)monitor();},1000);
setInterval(()=>{if(config.islandWeather)weather();},900000);
