'use strict';
let wheelTime=-300,detach,stamp=0,sourceKey='',recentQueries=[];
const nav=document.querySelector('nav'), mainNode=document.querySelector('main');
const order=['music','calendar','forecastPage','hardware','files','verses','home','tools','tasks','water','apps','lookup'];
buttons.sort((a,b)=>order.indexOf(a.dataset.page)-order.indexOf(b.dataset.page));
for(const b of buttons){b.title=b.textContent;b.setAttribute('aria-label',b.title);nav.append(b);}
const svg=(path)=>'<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="'+path+'"/></svg>';
const paths={previous:'M5 4h2v16H5zM19 4v16L8 12z',next:'M17 4h2v16h-2zM5 4v16l11-8z',pause:'M5 3h5v18H5zM14 3h5v18h-5z',play:'M6 3v18l15-9z'};
for(const b of document.querySelectorAll('[data-command]')){b.title=b.dataset.command;if(b.id!=='play')b.innerHTML=svg(paths[b.dataset.command]);}
$('player').insertAdjacentHTML('beforeend','<button id="badge" aria-label="Toggle playback">'+svg(paths.play)+'</button><div id="wave">'+ '<i></i>'.repeat(7)+'</div><span id="elapsed"></span><span id="left"></span><div id="sources"></div>');
$('badge').onclick=()=>$('play').click();
$('time').after($('privacy'));
$('time').insertAdjacentHTML('afterend','<span id="sky">'+svg('M8 13a6 6 0 1 1 5-6 6 6 0 0 0-5 6M6 21a4 4 0 0 1 0-8 7 7 0 0 1 14 0 4 4 0 0 1 0 8z')+'<b></b></span>');
$('calendar').insertAdjacentHTML('afterbegin','<div id="dayCard"></div>');
$('forecastPage').insertAdjacentHTML('afterbegin','<button id="weatherCard">Set weather location</button>');
$('weatherCard').onclick=()=>api.openDashboard('weather');
$('hardware').insertAdjacentHTML('beforeend','<div id="hardwareCards">Reading hardware…</div>');
$('verses').insertAdjacentHTML('afterend','<div id="lyricView" hidden></div>');
function privacy(value){
 $('privacy').replaceChildren();
 for(const key of ['mic','camera'])if(value.includes(key)&&config[key==='mic'?'islandMic':'islandCamera']){
  const dot=document.createElement('i');dot.className=key;dot.title=key+' active';$('privacy').append(dot);
 }
}
function palette(){
 const style=document.body.style;
 let accent=config.islandTone==='light'?'#16879b':'#59cde1';
 if(config.islandTone==='custom')accent=config.islandAccent;
 else if((page==='music'||page==='verses')&&song.art&&$('cover').complete&&$('cover').naturalWidth){
  const c=document.createElement('canvas');c.width=c.height=8;
  const ctx=c.getContext('2d');ctx.drawImage($('cover'),0,0,8,8);
  const a=ctx.getImageData(0,0,8,8).data;
  let best=0;
  for(let i=0;i<a.length;i+=4){const rgb=[a[i],a[i+1],a[i+2]],score=Math.max(...rgb)-Math.min(...rgb)+Math.max(...rgb)*.35;
   if(score>best){best=score;accent='rgb('+rgb.map(v=>Math.round(60+v*.74)).join(',')+')';}}
 }
 style.setProperty('--accent',accent);
}
function waveOff(){if(detach){detach();detach=null;api.closeLoopback();}}
function waveOn(){
 if(detach)return;
 detach=api.onLoopbackData(bytes=>{
  if(performance.now()-stamp<33)return;stamp=performance.now();
  const buf=new Uint8Array(bytes).slice(),pcm=new Float32Array(buf.buffer,0,buf.length>>2);
  const n=Math.floor(pcm.length/7);
  Array.from($('wave').children).forEach((bar,i)=>{
   let sum=0;for(let j=0;j<n;j++)sum+=pcm[i*n+j]**2;
   bar.style.height=Math.min(22,3+Math.sqrt(sum/(n||1))*95)+'px';
  });
 });
 api.openLoopback().catch(waveOff);
}
function renderPage(id){
 document.body.dataset.view=id;palette();
 if(id==='music'&&expanded&&song.status==='Playing')waveOn();else waveOff();
 $('lyricView').hidden=id!=='verses';
 if(id==='calendar'){
  const d=new Date();
  $('dayCard').innerHTML='<b>'+d.toLocaleString([],{month:'long'})+'</b><small>'+d.getFullYear()+'</small><strong>'+d.getDate()+'</strong><span>'+d.toLocaleString([],{weekday:'long'})+'</span>';
  Array.from($('days').children).forEach((e,i)=>{if(i<7)e.textContent=e.textContent[0];if(i>=7&&+e.textContent===d.getDate())e.className='today';});
 }
}
const clockText=ms=>Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0');
function renderPill(summary,pos,lyric){
 const idle=!song.title&&!message&&config.islandIdle==='clock';
 $('sky').hidden=!idle||!config.islandWeather||!idleWeather;
 $('sky').lastElementChild.textContent=idleWeather;
 $('time').hidden=config.islandShowClock===false && end<=Date.now();
  $('summary').hidden=idle;
  if(idle && $('time').hidden && $('sky').hidden){
    $('summary').hidden=false;
    $('summary').textContent='Bars';
  }
  $('toggle').classList.toggle('no-clock',$('time').hidden);
 $('time').style.margin='0';
 if(!expanded)return;
 const playing=song.status==='Playing';
 $('play').innerHTML=svg(playing?paths.pause:paths.play);
 $('play').title=playing?'Pause':'Play';
 const duration=timeline?.duration||0;
 pos=dragging?seek.value*duration:Math.max(0,Math.min(pos,duration));
 $('elapsed').textContent=duration?clockText(pos):'0:00';
 $('left').textContent=duration?'-'+clockText(duration-pos):'–:––';
 seek.style.setProperty('--played',(duration?100*pos/duration:0)+'%');
 $('elapsed').hidden=$('left').hidden=!config.islandProgress;
 if(page==='verses'){
  const index=lines.findLastIndex(l=>l.time<=pos+(config.lyricsOffset||0)+config.islandLyricsShift);
  $('lyricView').replaceChildren(...[-1,0,1].map(i=>{const e=document.createElement(i?'small':'b');e.textContent=lines[index+i]?.text||(!i?'Waiting for lyrics':'');return e;}));
 }
}
seek.addEventListener('input',()=>renderPill('',0));
api.onSources(names=>{
 const key=JSON.stringify([names,song.app]);if(key===sourceKey)return;sourceKey=key;
 $('sources').replaceChildren();
 if(names.length<2)return;
 [...names,{name:'Automatic'}].forEach(({name:n,icon},i)=>{
  const b=document.createElement('button');b.textContent=i===names.length?'↻':n.slice(0,1).toUpperCase();b.title=n;
  if(icon){const img=document.createElement('img');img.width=img.height=17;img.src=icon;b.replaceChildren(img);}
  b.classList.toggle('active',song.app===n);b.onclick=()=>api.mediaCommand('source:'+(i===names.length?99:i));$('sources').append(b);
 });
});
function renderWeather(w){
 const v=w.current, card=$('weatherCard');
 card.replaceChildren();
 const left=document.createElement('div'),right=document.createElement('div');
 const city=document.createElement('small');city.textContent=w.place;
 left.append(city);
 const temp=document.createElement('strong');temp.innerHTML=$('sky').firstElementChild.outerHTML;temp.append(Math.round(v.temperature)+'°');left.append(temp);
 left.append(v.code===0?'Clear':v.code<=3?'Partly cloudy':v.code<50?'Fog':v.code<70?'Rain':v.code<80?'Snow':'Showers');
 for(const text of ['Feels like  '+Math.round(v.feelsLike)+'°','Wind  '+Math.round(v.wind), 'High  '+Math.round(w.days[0].high)+'°   Low  '+Math.round(w.days[0].low)+'°']){
 const r=document.createElement('div');r.textContent=text;right.append(r);}
 card.append(left,right);
}
function renderHardware(s){
 const data=[['CPU',Math.round(s.cpu)+'%'],['Memory',Math.round(s.ram.used/s.ram.total*100)+'%'],['GPU',s.gpu==null?'—':Math.round(s.gpu)+'%'],['Download',Math.round((s.net?.down||0)/1024)+' KB/s'],['Upload',Math.round((s.net?.up||0)/1024)+' KB/s'],['Free RAM',((s.ram.total-s.ram.used)/1073741824).toFixed(1)+' GB']];
 $('hardwareCards').replaceChildren(...data.map(([label,v])=>{const el=document.createElement('div');el.innerHTML='<small>'+label+'</small><b>'+v+'</b>';return el;}));
}
async function suggest(){
 const clip=await call('clipboard');
 const items=[...new Set([clip,...recentQueries].filter(Boolean))].slice(0,4);
 $('recent').replaceChildren(...items.map(t=>{const b=document.createElement('button');b.textContent=t;b.onclick=()=>{$('query').value=t;$('search').requestSubmit();};return b;}));
}
$('search').addEventListener('submit',()=>{recentQueries=[$('query').value,...recentQueries].slice(0,5);});
$('lookup').onkeydown=e=>{
 if(!['ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();
 const rows=[...$('recent').children],i=rows.indexOf(document.activeElement);
 rows[(i+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length]?.focus();
};
document.addEventListener('keydown',e=>{
 if(e.target.closest('input,textarea'))return;
 if(['ArrowRight','ArrowLeft'].includes(e.key)){
 const a=buttons.filter(b=>!b.hidden),i=a.findIndex(b=>b.dataset.page===page);
 select(a[(i+(e.key==='ArrowRight'?1:-1)+a.length)%a.length].dataset.page);}
});
mainNode.addEventListener('click',e=>{if(expanded&&!e.target.closest('button,input,textarea,form,#taskList,#shelf,#pins,#lookup,nav'))$('toggle').click();});
