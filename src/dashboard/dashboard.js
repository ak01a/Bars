'use strict';

/**
 * The settings dashboard.
 *
 * It shares the widget's audio engine and drawing code, so every preview here
 * is the real visualizer running on the real signal rather than a mock-up.
 * Closing this window leaves the widget running; the main process keeps the
 * app alive from the tray.
 */

const {
  STYLES,
  SCENES,
  CLOCK_STYLES,
  CLOCK_FONTS,
  LYRICS_STYLES,
  THEMES,
  TRACK_STYLES,
  STAGE_BACKGROUNDS,
  themeById,
  trackStyleById,
  saverThemeFor,
  randomPalette,
} = window.PulsePresets;
const { AudioEngine, listInputs, cleanLabel, BAND_COUNT } = window.PulseAudio;
const visualizers = window.PulseVisualizers;
const scenes = window.PulseScenes;

const engine = new AudioEngine();

const $ = (id) => document.getElementById(id);
let settings = null;
for (const [id, name, color] of [['default','Default','#a855f7'],['ocean','Ocean','#30cdc6'],['rose','Rosewood','#f88fa3'],['minimal','Minimalist','#eee']]) {
  const button = document.createElement('button');
  button.dataset.skinChoice = id;
  button.style.setProperty('--sample', color);
  button.textContent = name;
  button.onclick = () => patch({appTheme:id});
  $('appThemes').append(button);
}
function islandOption(key, name, choices) {
  const row = document.createElement('label');
  row.className = 'island-option';
  row.textContent = name;
  const input = document.createElement(Array.isArray(choices) ? 'select' : 'input');
  input.dataset.islandKey = key;
  if (Array.isArray(choices)) for (const [value,label] of choices) input.add(new Option(label,value));
  else if (choices) Object.assign(input, {type:'range', ...choices});
  else input.type = 'checkbox';
  input.onchange = () => patch({[key]:input.type === 'checkbox' ? input.checked : ['range','number'].includes(input.type) ? Number(input.value) : input.value});
  row.append(input);
  if (input.type === 'range') {
    row.append(document.createElement('output'));
    input.oninput = () => input.nextElementSibling.textContent = input.value + (islandUnit(key));
  }
  $('islandOptions').append(row);
  return input;
}
function islandUnit(key) {
  if (['islandScale','islandOpacity','islandFont'].includes(key)) return '%';
  if (['islandSpeed','islandHoverDelay','islandLyricsShift'].includes(key)) return ' ms';
  if (key === 'islandTimeout') return ' s';
  return key === 'islandCapacity' ? '' : ' px';
}
function islandHeading(text){
  const heading=document.createElement('h2');
  heading.textContent=text;
  $('islandOptions').append(heading);
}
islandOption('islandEnabled','Show Dynamic Island');
islandOption('islandAutoHide','Auto-hide until the pointer reaches the top edge');
islandOption('islandTimeout','Auto-hide delay',{min:2,max:30});
islandOption('islandQuick','Quick controls page');
islandOption('islandMinimal','Open directly to media');
islandOption('islandMode','Opening behavior',[['hover','Hover or click'],['click','Click only'],['fixed','Stay expanded']]);
islandOption('islandTone','Appearance',[['dark','Obsidian'],['light','Porcelain'],['art','Album colors'],['app','Match app'],['graphite','Graphite'],['slate','Slate'],['nord','Nord'],['evergreen','Evergreen'],['espresso','Espresso'],['plum','Plum'],['custom','Custom colors']]);
const displays = islandOption('islandDisplay','Display',[['primary','Primary display']]);
window.pulse.island('displays').then(items => {
  for (const item of items) displays.add(new Option(item.label,item.id));
  displays.value = settings?.islandDisplay || 'primary';
});
islandOption('islandScale','Size',{min:75,max:125,step:5});
islandOption('islandOffset','Top margin',{min:0,max:80});
islandOption('islandOpacity','Background opacity',{min:60,max:100});
islandOption('islandMotion','Animate transitions');
islandOption('islandDock','Show pinned apps');
islandOption('islandLyrics','Show synced lyrics');
islandOption('islandAlerts','Track and charging alerts');
islandHeading('Position and behavior');
islandOption('islandPosition','Anchor',[['left','Top left'],['center','Top center'],['right','Top right']]);
islandOption('islandX','Horizontal offset',{min:-800,max:800});
islandOption('islandSeparateY','Separate expanded margin');
islandOption('islandOpenY','Expanded margin',{min:0,max:220});
islandOption('islandFollow','Follow pointer between displays');
islandOption('islandAlwaysTop','Always on top');
islandOption('islandHideFull','Hide during full-screen apps');
islandOption('islandExpandSong','Expand on track change');
islandOption('islandAutoApps','Exclude apps or titles, separated by commas',{type:'text',placeholder:'Browser, game'});
islandHeading('Animation and appearance');
islandOption('islandShape','Shape',[['pill','Pill'],['notch','Notch'],['square','Windows']]);
islandOption('islandCurve','Opening animation',[['balanced','Balanced'],['smooth','Smooth'],['spring','Bouncy'],['snap','Snappy']]);
islandOption('islandCloseCurve','Closing animation',[['balanced','Balanced'],['smooth','Smooth'],['spring','Bouncy'],['snap','Snappy']]);
islandOption('islandPageMotion','Page changes',[['slide','Slide'],['fade','Fade'],['none','Instant']]);
islandOption('islandSpeed','Transition duration',{min:120,max:550,step:10});
islandOption('islandHoverDelay','Hover delay',{min:0,max:500,step:10});
islandOption('islandMaterial','Windows material',[['none','Solid'],['acrylic','Acrylic'],['mica','Mica']]);
islandOption('islandShadow','Depth shading');
for(const [key,label] of [['Custom','Background'],['Accent','Accent'],['Ink','Text']]) islandOption('island'+key,label+' · Custom colors',{type:'color'});
islandOption('islandFont','Text size',{min:85,max:115,step:5});
islandOption('islandShowClock','Show clock');
islandOption('islandClock','Clock format',[['auto','System'],['12','12 hour'],['24','24 hour']]);
islandOption('islandSeconds','Show seconds');
islandOption('islandDate','Date format',[['short','Short'],['long','Long'],['iso','YYYY-MM-DD']]);
islandHeading('Modules');
islandOption('islandIdle','When idle',[['clock','Clock and weather'],['name','Bars'],['stats','Hardware summary']]);
for(const [key,label] of Object.entries({CollapsedLyrics:'Lyrics on collapsed island',Progress:'Playback progress',Calendar:'Calendar',Weather:'Weather',Stats:'Compact hardware overlay',Timer:'Timer and notes',Water:'Water reminders',Tasks:'To-do list',Files:'File shelf',Remember:'Remember shelf across restarts',Battery:'Battery status',ChangeDevices:'Media device alerts',Clipboard:'Preview copied text on screen',Privacy:'Windows camera and microphone activity indicators',Camera:'Camera dot',Mic:'Microphone dot',Lookup:'Quick lookup · search Wikipedia on Enter'})) islandOption('island'+key,label);
islandOption('islandCapacity','Shelf capacity',{min:1,max:25});
islandOption('islandLyricsShift','Island lyric offset',{min:-3000,max:3000,step:50});
islandHeading('Keyboard shortcuts');
const hotkeys='ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('').map(x=>[x,x]);
islandOption('islandHotkey','Hide or show · Ctrl + Alt +',[...hotkeys]);
islandOption('islandFindKey','Lookup · Ctrl + Alt +',[['Space','Space'],...hotkeys]);
let theme = themeById('nebula');
let saverTheme = theme;
let info = { version: '', hotkey: 'Ctrl+Alt+M', sizes: {} };
let devices = [];

const displayBands = new Float32Array(BAND_COUNT);
const displayPeaks = new Float32Array(BAND_COUNT);
const displayWave = new Float32Array(256);
let idleMix = 1;
let audioReady = false;
let visible = true;
// Room reserved in the preview for the now-playing strip.
let previewInset = 0;
// The size the widget actually resolves to, which presets alone cannot tell us.
let resolved = { width: 380, height: 380 };



/* ---------------------------------------------------------------- canvases */

/** Wrap a canvas so drawing code always works in CSS pixels. */
const visibleCards = new WeakSet();
const cardObserver = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (entry.isIntersecting) visibleCards.add(entry.target);
    else visibleCards.delete(entry.target);
  }
}, { rootMargin: '80px' });

function surface(canvas) {
  const ctx = canvas.getContext('2d', { alpha: true });
  const item = { canvas, ctx, width: 0, height: 0 };
  const resize = () => {
    const dpr = Math.min(canvas.closest(".wcard") ? 1.25 : 3, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    item.width = rect.width;
    item.height = rect.height;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  new ResizeObserver(resize).observe(canvas);
  resize();
  return item;
}

const preview = surface($('previewCanvas'));
const tiles = new Map();
const sceneTiles = new Map();

/* ------------------------------------------------------------------ sources */

const LAYERS = [
  { id: 'desktop', label: 'On the desktop', hint: 'Behind every window, hidden from Alt-Tab, survives Win+D.' },
  { id: 'top', label: 'Always on top', hint: 'Floats above other apps wherever you put it.' },
  { id: 'normal', label: 'Normal window', hint: 'Sits in the regular window stack like any other app.' },
];

const SOURCES = [
  { id: 'auto', label: 'Automatic', hint: 'Recommended. What your speakers or headset are playing, and never a microphone.' },
  { id: 'loopback', label: 'System audio only', hint: 'The same, and if Windows won’t share system audio, a Stereo Mix device instead.' },
  { id: 'microphone', label: 'Default microphone', hint: 'Whichever microphone Windows uses by default.' },
];

/* -------------------------------------------------------------------- build */

function buildStyleTiles() {
  const host = $('styles');
  host.textContent = '';
  for (const style of STYLES) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'tile';
    tile.dataset.style = style.id;

    const canvas = document.createElement('canvas');
    const name = document.createElement('span');
    name.className = 'tile__name';
    name.textContent = style.label;

    tile.append(canvas, name);
    tile.addEventListener('click', () => patch({ style: style.id }));
    host.append(tile);
    tiles.set(style.id, surface(canvas));
  }
}

function buildSceneTiles() {
  const host = $('saverScenes');
  host.textContent = '';
  for (const scene of SCENES) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'tile';
    tile.dataset.scene = scene.id;

    const canvas = document.createElement('canvas');
    const name = document.createElement('span');
    name.className = 'tile__name';
    name.textContent = scene.label;

    tile.append(canvas, name);
    tile.addEventListener('click', () => patch({ saverStyle: scene.id }));
    host.append(tile);
    sceneTiles.set(scene.id, surface(canvas));
  }
}

let customChip = null;
let artChip = null;
let stageArtChip = null;

/** The visualizer's colours: "Album colours" uses the playing cover, else a theme. */
function widgetTheme(next) {
  if (next.theme === 'art') return stageArtTheme || THEMES[0];
  return themeById(next.theme, next.accent);
}

/** The Album colours chip shows the playing cover's colours, or a rainbow with nothing playing. */
function paintArtChip() {
  const stops = stageArtTheme ? stageArtTheme.stops : ['#ff5f6d', '#ffc371', '#47e5bc', '#5b8cff', '#c86bff'];
  for (const chip of [artChip, stageArtChip]) {
    if (chip) chip.style.background = `linear-gradient(135deg, ${stops.join(', ')})`;
  }
}

/** Full screen's colours: the same chips as the widget's, without Custom. */
function buildStageSwatches() {
  const host = $('stageTheme');
  host.textContent = '';
  for (const entry of [{ id: 'art', label: 'Album colours' }, ...THEMES]) {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'swatch';
    swatch.dataset.value = entry.id;
    const chip = document.createElement('span');
    chip.className = 'swatch__chip';
    if (entry.stops) chip.style.background = `linear-gradient(135deg, ${entry.stops.join(', ')})`;
    else {
      stageArtChip = chip;
      swatch.title = 'The colours of whatever song is playing';
    }
    const name = document.createElement('span');
    name.className = 'swatch__name';
    name.textContent = entry.label;
    swatch.append(chip, name);
    swatch.addEventListener('click', () => patch({ stageTheme: entry.id }));
    host.append(swatch);
  }
  paintArtChip();
}

function buildSwatches() {
  const host = $('swatches');
  host.textContent = '';
  const all = [{ id: 'art', label: 'Album colours' }, ...THEMES, { id: 'custom', label: 'Custom' }];

  for (const entry of all) {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'swatch';
    swatch.dataset.theme = entry.id;

    const chip = document.createElement('span');
    chip.className = 'swatch__chip';

    const name = document.createElement('span');
    name.className = 'swatch__name';
    name.textContent = entry.label;

    swatch.append(chip, name);
    swatch.addEventListener('click', () => patch({ theme: entry.id }));
    host.append(swatch);

    if (entry.id === 'custom') customChip = chip;
    else if (entry.id === 'art') {
      artChip = chip;
      swatch.title = 'The colours of whatever song is playing';
      paintArtChip();
    }
    else chip.style.background = `linear-gradient(135deg, ${entry.stops.join(', ')})`;
  }
}

const saverChips = new Map();

function buildSaverSwatches() {
  const host = $('saverSwatches');
  host.textContent = '';
  const all = [{ id: 'follow', label: 'Widget' }, ...THEMES, { id: 'custom', label: 'Custom' }];

  for (const entry of all) {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'swatch';
    swatch.dataset.theme = entry.id;
    if (entry.id === 'follow') swatch.title = 'Whatever colour the widget is using';

    const chip = document.createElement('span');
    chip.className = 'swatch__chip';
    if (entry.stops) chip.style.background = `linear-gradient(135deg, ${entry.stops.join(', ')})`;

    const name = document.createElement('span');
    name.className = 'swatch__name';
    name.textContent = entry.label;

    swatch.append(chip, name);
    swatch.addEventListener('click', () => patch({ saverTheme: entry.id }));
    host.append(swatch);
    saverChips.set(entry.id, chip);
  }
}

/** The widget and custom chips depend on other settings, so repaint them. */
function paintSaverChips(next) {
  if (!saverChips.size) return;
  const widget = widgetTheme(next).stops;
  const custom = saverThemeFor({ ...next, saverTheme: 'custom' }).stops;
  saverChips.get('follow').style.background = `linear-gradient(135deg, ${widget.join(', ')})`;
  saverChips.get('custom').style.background = `linear-gradient(135deg, ${custom.join(', ')})`;
  $('saverPaletteBar').style.background = `linear-gradient(90deg, ${custom.join(', ')})`;
  custom.forEach((colour, i) => {
    $('saverColor' + i).value = colour;
  });
}

/** The custom chip tracks the accent picker, so it repaints on its own. */
function paintCustomChip(accent) {
  if (!customChip) return;
  const stops = themeById('custom', accent).stops;
  customChip.style.background = `linear-gradient(135deg, ${stops.join(', ')})`;
}

function buildCards(host, entries, key) {
  host.textContent = '';
  for (const entry of entries) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'card';
    card.dataset.value = entry.id;

    const title = document.createElement('strong');
    title.textContent = entry.label;
    card.append(title);
    if (entry.hint) {
      const hint = document.createElement('span');
      hint.textContent = entry.hint;
      card.append(hint);
    }
    card.addEventListener('click', () => patch({ [key]: entry.id }));
    host.append(card);
  }
}

const SAVER_TIMEOUTS = [1, 5, 10, 15, 30];

/** Build a segmented control from a list of {id,label} entries. */
function buildSegments(host, entries, key) {
  host.textContent = '';
  for (const entry of entries) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.value = String(entry.id);
    button.textContent = entry.label;
    button.addEventListener('click', () => patch({ [key]: entry.id }));
    host.append(button);
  }
}

function buildSizes() {
  const host = $('sizes');
  host.textContent = '';
  for (const [id, box] of Object.entries(info.sizes)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.value = id;
    button.textContent = id[0].toUpperCase() + id.slice(1);
    button.title = `${box.width} × ${box.height}`;
    button.addEventListener('click', () => patch({ size: id }));
    host.append(button);
  }

  for (const extra of [{ id: 'banner', label: 'Banner' }, { id: 'custom', label: 'Custom' }]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.value = extra.id;
    button.textContent = extra.label;
    button.title = extra.id === 'banner' ? 'Span the width of the display' : 'Whatever you drag it to';
    button.addEventListener('click', () => patch({ size: extra.id }));
    host.append(button);
  }
}

/** Rebuild the source list whenever the device names change. */
function buildSources() {
  // What the machine plays first; every microphone in a quieter list under it.
  buildCards($('sources'), SOURCES.filter((entry) => entry.id !== 'microphone'), 'source');
  const mics = [
    SOURCES.find((entry) => entry.id === 'microphone'),
    ...devices.map((device) => ({ id: `device:${device.deviceId}`, label: device.label, hint: '' })),
  ];
  buildCards($('sourceDevices'), mics, 'source');
  $('sourceDevicesCount').textContent = String(mics.length);
  markSource(settings?.source);
}

/** Mark the chosen source in both lists, open the microphones if it is one, and name it up top. */
function markSource(value) {
  markActive($('sources'), value);
  markActive($('sourceDevices'), value);
  const chosen = [...$('sources').children, ...$('sourceDevices').children].find((card) => card.dataset.value === value);
  if (chosen && chosen.parentElement === $('sourceDevices')) $('sourceDevicesBox').open = true;
  const app = appSource(value);
  if (app) {
    appMode = app.mode;
    const name = appName(app.exe);
    $('audioSummary').textContent = app.mode === 'app' ? `Listening to: only ${name}` : `Listening to: everything except ${name}`;
  } else {
    $('audioSummary').textContent = chosen ? `Listening to: ${chosen.querySelector('strong').textContent}` : '';
  }
  renderApps();
}

/* --------------------------------------------------------------- one app */

// The apps with sound right now, from the audio helper: [{ exe, name, playing, icon }].
let audioApps = [];
// What picking an app does: 'app' listens to it alone, 'except' to everything but it.
let appMode = 'app';
// Names of apps seen this session, so a chosen app that has closed keeps its name.
const appNames = new Map();
let appTimer = null;

const APP_MODES = [
  { id: 'app', label: 'Only this app' },
  { id: 'except', label: 'Everything except it' },
];

function appSource(value) {
  const match = /^(app|except):(.+)$/.exec(value || '');
  return match ? { mode: match[1], exe: match[2] } : null;
}

function appName(exe) {
  return appNames.get(exe.toLowerCase()) || exe.replace(/\.exe$/i, '');
}

function buildAppModes() {
  const host = $('appMode');
  host.textContent = '';
  for (const entry of APP_MODES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.value = entry.id;
    button.textContent = entry.label;
    button.addEventListener('click', () => {
      appMode = entry.id;
      // Already on an app: switch it over rather than waiting for a new pick.
      const app = appSource(settings?.source);
      if (app && app.mode !== entry.id) patch({ source: `${entry.id}:${app.exe}` });
      else renderApps();
    });
    host.append(button);
  }
}

function renderApps() {
  const host = $('appList');
  if (!host) return;
  markActive($('appMode'), appMode);
  const chosen = appSource(settings?.source);
  const list = [...audioApps];
  // The chosen app stays in the list while it isn't running.
  if (chosen && !list.some((app) => app.exe.toLowerCase() === chosen.exe.toLowerCase())) {
    list.unshift({ exe: chosen.exe, name: appName(chosen.exe), playing: false, icon: '', away: true });
  }
  list.sort((a, b) => (b.playing - a.playing) || a.name.localeCompare(b.name));

  host.textContent = '';
  for (const app of list) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'approw';
    const value = `${appMode}:${app.exe}`;
    const active = !!chosen && chosen.exe.toLowerCase() === app.exe.toLowerCase();
    row.classList.toggle('is-active', active);

    const icon = document.createElement(app.icon ? 'img' : 'span');
    icon.className = 'approw__icon';
    if (app.icon) icon.src = app.icon;
    else icon.textContent = app.name.slice(0, 1).toUpperCase();

    const text = document.createElement('span');
    text.className = 'approw__text';
    const name = document.createElement('strong');
    name.textContent = app.name;
    const exe = document.createElement('em');
    exe.textContent = app.exe;
    text.append(name, exe);

    const state = document.createElement('span');
    state.className = 'approw__state' + (app.playing ? ' is-playing' : '');
    state.textContent = app.away ? 'Not running' : app.playing ? 'Playing' : 'Quiet';

    row.append(icon, text, state);
    row.addEventListener('click', () => {
      // Clicking the chosen app again goes back to everything.
      if (active && chosen.mode === appMode) patch({ source: 'auto' });
      else patch({ source: value });
    });
    host.append(row);
  }

  if (!list.length) {
    const empty = document.createElement('p');
    empty.className = 'apppick__empty';
    empty.textContent = 'No app is making sound right now. Play something and it shows up here.';
    host.append(empty);
  }

  const note = $('appNote');
  if (chosen) {
    const name = appName(chosen.exe);
    const away = !audioApps.some((app) => app.exe.toLowerCase() === chosen.exe.toLowerCase());
    note.textContent = chosen.mode === 'app'
      ? (away
        ? `${name} isn't running. The widgets stay still until it starts, then pick it up on their own.`
        : `Only ${name} reaches the widgets. Click it again to go back to everything.`)
      : `Everything except ${name} reaches the widgets. Click it again to go back to everything.`;
  } else {
    note.textContent = 'Needs Windows 11, or Windows 10 version 21H2 or later.';
  }
}

/** Ask the helper which apps have sound; keeps asking while the Audio page is open. */
async function refreshApps() {
  clearTimeout(appTimer);
  if ($('audio').hidden || !visible) return;
  try {
    audioApps = await window.pulse.listAudioApps();
  } catch {
    audioApps = [];
  }
  for (const app of audioApps) appNames.set(app.exe.toLowerCase(), app.name);
  markSource(settings?.source);
  appTimer = setTimeout(refreshApps, 4000);
}

/* ------------------------------------------------------------------ binding */

function markActive(host, value) {
  for (const child of host.children) {
    child.classList.toggle('is-active', child.dataset.value === String(value));
  }
}

function patch(changes) {
  window.pulse.setSettings(changes);
}

/** Wire a range input to a setting, with a live read-out. */
function bindRange(id, key, format) {
  const input = $(id);
  const output = $(`${id}Value`);
  input.addEventListener('input', () => {
    const value = Number(input.value);
    output.textContent = format(value);
    patch({ [key]: value });
  });
  return { input, output, format };
}

function bindToggle(id, key) {
  const input = $(id);
  input.addEventListener('change', () => patch({ [key]: input.checked }));
  return input;
}

const percent = (value) => `${Math.round(value * 100)}%`;
const shiftText = (v) => (v === 0 ? 'In sync' : `${(Math.abs(v) / 1000).toFixed(1)} s ${v > 0 ? 'earlier' : 'later'}`);

/** Dragging a dimension means the size is no longer a preset. */
function bindDimension(id, key, otherKey) {
  const input = $(id);
  const output = $(id + 'Value');
  input.addEventListener('input', () => {
    const value = Number(input.value);
    output.textContent = value + ' px';
    const patched = { size: 'custom', [key]: value };
    // Switching away from a preset has to carry the other dimension over,
    // otherwise the widget jumps to a stale custom value.
    if (settings && settings.size !== 'custom') patched[otherKey] = Number($(otherKey).value);
    patch(patched);
  });
  return { input, output, format: (v) => v + ' px' };
}

const ranges = {
  density: bindRange('density', 'density', percent),
  cardOpacity: bindRange('cardOpacity', 'cardOpacity', percent),
  opacity: bindRange('opacity', 'opacity', percent),
  customWidth: bindDimension('customWidth', 'customWidth', 'customHeight'),
  customHeight: bindDimension('customHeight', 'customHeight', 'customWidth'),
  sensitivity: bindRange('sensitivity', 'sensitivity', (v) => `${v.toFixed(2)}×`),
  smoothing: bindRange('smoothing', 'smoothing', (v) => v.toFixed(2)),
  clockWidth: bindRange('clockWidth', 'clockWidth', (v) => v + ' px'),
  clockHeight: bindRange('clockHeight', 'clockHeight', (v) => v + ' px'),
  clockWeight: bindRange('clockWeight', 'clockWeight', (v) => String(v)),
  clockTracking: bindRange('clockTracking', 'clockTracking', (v) => `${v.toFixed(2)} em`),
  clockOpacity: bindRange('clockOpacity', 'clockOpacity', percent),
  lyricsWidth: bindRange('lyricsWidth', 'lyricsWidth', (v) => v + ' px'),
  lyricsHeight: bindRange('lyricsHeight', 'lyricsHeight', (v) => v + ' px'),
  lyricsWeight: bindRange('lyricsWeight', 'lyricsWeight', (v) => String(v)),
  lyricsOffset: bindRange('lyricsOffset', 'lyricsOffset', shiftText),
};

const toggles = {
  glow: bindToggle('visualizerGlow', 'glow'),
  showTrack: bindToggle('showTrack', 'showTrack'),
  artBackdrop: bindToggle('artBackdrop', 'artBackdrop'),
  stageRipple: bindToggle('stageRipple', 'stageRipple'),
  stageHiRes: bindToggle('stageHiRes', 'stageHiRes'),
  saverEnabled: bindToggle('saverEnabled', 'saverEnabled'),
  saverClock: bindToggle('saverClock', 'saverClock'),
  pauseWhenCovered: bindToggle('pauseWhenCovered', 'pauseWhenCovered'),
  pauseWhenGaming: bindToggle('pauseWhenGaming', 'pauseWhenGaming'),
  performanceMode: bindToggle('performanceMode', 'performanceMode'),
  locked: bindToggle('locked', 'locked'),
  launchAtLogin: bindToggle('launchAtLogin', 'launchAtLogin'),
  clockEnabled: bindToggle('clockEnabled', 'clockEnabled'),
  clock24h: bindToggle('clock24h', 'clock24h'),
  clockSeconds: bindToggle('clockSeconds', 'clockSeconds'),
  clockDate: bindToggle('clockDate', 'clockDate'),
  clockShadow: bindToggle('clockShadow', 'clockShadow'),
  clockGlow: bindToggle('clockGlow', 'clockGlow'),
  clockLocked: bindToggle('clockLocked', 'clockLocked'),
  clockBeat: bindToggle('clockBeat', 'clockBeat'),
  lyricsEnabled: bindToggle('lyricsEnabled', 'lyricsEnabled'),
  lyricsShadow: bindToggle('lyricsShadow', 'lyricsShadow'),
  lyricsGlow: bindToggle('lyricsGlow', 'lyricsGlow'),
  lyricsBeat: bindToggle('lyricsBeat', 'lyricsBeat'),
  lyricsLocked: bindToggle('lyricsLocked', 'lyricsLocked'),
};

$('accent').addEventListener('input', (event) => {
  patch({ accent: event.target.value, theme: 'custom' });
});

for (let i = 0; i < 3; i++) {
  $('saverColor' + i).addEventListener('input', (event) => {
    const colours = [0, 1, 2].map((j) => $('saverColor' + j).value);
    colours[i] = event.target.value;
    patch({ saverColors: colours, saverTheme: 'custom' });
  });
}
$('saverSurprise').addEventListener('click', () => {
  patch({ saverColors: randomPalette(), saverTheme: 'custom' });
});
$('saverBackground').addEventListener('input', (event) => {
  patch({ saverBackground: event.target.value });
});
$('saverBackgroundReset').addEventListener('click', () => patch({ saverBackground: '#000000' }));

$('clockColor').addEventListener('input', (event) => {
  patch({ clockColor: event.target.value, clockColorMode: 'solid' });
});
for (let i = 0; i < 2; i++) {
  $('clockGradient' + i).addEventListener('input', () => {
    patch({ clockGradient: [$('clockGradient0').value, $('clockGradient1').value], clockColorMode: 'gradient' });
  });
}
$('clockSurprise').addEventListener('click', () => {
  const colours = randomPalette();
  patch({ clockGradient: [colours[0], colours[2]], clockColorMode: 'gradient' });
});
$('clockResetPosition').addEventListener('click', () => window.pulse.resetClockPosition());

$('lyricsColor').addEventListener('input', (event) => {
  patch({ lyricsColor: event.target.value, lyricsColorMode: 'solid' });
});
for (let i = 0; i < 2; i++) {
  $('lyricsGradient' + i).addEventListener('input', () => {
    patch({ lyricsGradient: [$('lyricsGradient0').value, $('lyricsGradient1').value], lyricsColorMode: 'gradient' });
  });
}
$('lyricsSurprise').addEventListener('click', () => {
  const colours = randomPalette();
  patch({ lyricsGradient: [colours[0], colours[2]], lyricsColorMode: 'gradient' });
});
$('lyricsResetPosition').addEventListener('click', () => window.pulse.resetLyricsPosition());

/* --------------------------------------------------------------- navigation */

/*
 * Only .content is meant to scroll. The document itself is overflow:hidden,
 * which stops the wheel but not the browser scrolling something into view —
 * and once that happens there is no way for the user to scroll back.
 */
window.addEventListener('scroll', () => {
  if (document.scrollingElement && document.scrollingElement.scrollTop !== 0) {
    document.scrollingElement.scrollTop = 0;
  }
  if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0);
});

// Old section names still arrive from the tray and the widgets themselves.
// Old page names, and parts of a page that are asked for by name: Share is a
// section of Profiles now, and opening it scrolls there.
const PANEL_ALIASES = { appearance: 'visualizer', layout: 'visualizer', share: 'profiles' };

/** Show one panel; widget pages keep "Widgets" lit in the rail. */
function showPanel(id) {
  const target = $(PANEL_ALIASES[id] || id);
  if (!target || !target.classList.contains('panel')) return;
  for (const panel of document.querySelectorAll('.panel')) panel.hidden = panel !== target;
  for (const item of $('rail').children) {
    item.classList.toggle('is-active', item.dataset.target === target.dataset.rail);
  }
  // The live visualizer preview only belongs beside pages that change it.
  const withPreview = target.hasAttribute('data-preview');
  $('preview').hidden = !withPreview;
  document.querySelector('.shell').classList.toggle('shell--wide', !withPreview);
  $('content').scrollTop = 0;
  const section = PANEL_ALIASES[id] && $(id);
  if (section && target.contains(section)) section.scrollIntoView({ block: 'start' });
  paintClock();
  paintWidgetCards(false);
  if (target.id === 'audio') refreshApps();
  if (target.id === 'lyrics') refreshLyricsOffline();
  window.WeyvFeatures?.shown(target.id);
}

/* ----------------------------------------------------- lyrics offline */

function showLyricsOffline(info) {
  if (!info) return;
  $('lyricsSavedCount').textContent = info.saved === 1 ? '1 song saved so far.' : `${info.saved.toLocaleString()} songs saved so far.`;
  $('lyricsClearFolder').hidden = !info.folder;
  $('lyricsPickFolder').textContent = info.folder ? 'Choose another folder' : 'Choose lyrics folder';
  $('lyricsFolderInfo').hidden = !info.folder;
  if (info.folder) {
    const count = info.scanning ? 'looking for .lrc files…' : `${info.files.toLocaleString()} .lrc file${info.files === 1 ? '' : 's'}`;
    $('lyricsFolderInfo').textContent = `Using ${info.folder} · ${count}`;
  }
}

function refreshLyricsOffline() {
  window.pulse.lyricsOffline().then(showLyricsOffline);
}

$('lyricsPickFolder').addEventListener('click', () => {
  window.pulse.pickLyricsFolder().then((info) => info && showLyricsOffline(info));
});
$('lyricsClearFolder').addEventListener('click', () => {
  patch({ lyricsFolder: null });
  setTimeout(refreshLyricsOffline, 100);
});

$('rail').addEventListener('click', (event) => {
  const button = event.target.closest('.rail__item');
  if (button) showPanel(button.dataset.target);
});

$('content').addEventListener('click', (event) => {
  const back = event.target.closest('[data-back]');
  if (back) showPanel(back.dataset.back);
});

$('minimize').addEventListener('click', () => window.pulse.minimizeDashboard());
$('close').addEventListener('click', () => window.pulse.closeDashboard());
$('quit').addEventListener('click', () => window.pulse.quit());
$('reveal').addEventListener('click', () => window.pulse.reveal());
$('resetPosition').addEventListener('click', () => window.pulse.resetPosition());
$('saverPreview').addEventListener('click', () => window.pulse.previewScreenSaver());
$('stageOpen').addEventListener('click', () => window.pulse.openStage());

/** Report what Windows actually has configured, not just what we asked for. */
async function refreshSaverStatus() {
  const line = $('saverStatus');
  try {
    const state = await window.pulse.saverStatus();
    if (!state.available) {
      line.textContent = 'The screen saver stub could not be built on this machine.';
    } else if (state.registered) {
      const minutes = Math.round(state.timeoutSeconds / 60);
      line.textContent = 'Windows is set to use Bars after ' + minutes + ' minutes idle.';
    } else if (state.current) {
      line.textContent = `Windows is currently using ${state.current.replace(/^.*[\\/]/, '')}.`;
    } else {
      line.textContent = 'No screen saver is set in Windows right now.';
    }
  } catch {
    line.textContent = '';
  }
}

/* ------------------------------------------------------------------- render */


const frame = {
  ctx: null,
  width: 0,
  height: 0,
  bands: displayBands,
  peaks: displayPeaks,
  wave: displayWave,
  level: 0,
  bass: 0,
  mid: 0,
  treble: 0,
  beat: 0,
  time: 0,
  theme,
  glow: true,
  density: 1,
};

function paint(target, style, density, bottomInset) {
  if (!target.width) return;
  frame.ctx = target.ctx;
  frame.width = target.width;
  frame.height = target.height - (bottomInset || 0);
  frame.density = density;
  // The song's cover, as the widget has it (Halo draws it in its middle).
  frame.cover = previewCover();
  target.ctx.clearRect(0, 0, target.width, target.height);
  (visualizers[style] || visualizers.bars)(frame);
  frame.cover = null;
}

/** The playing song's cover once it has loaded, or null, as the widget's frame.cover. */
function previewCover() {
  const art = nowPlaying.playing ? nowPlaying.art : '';
  return art && stageCoverSrc === art ? stageCover : null;
}

/** Whether the widget shows its title line: Halo leaves it off (renderer.js applyNowPlaying). */
const previewShowsTrack = () => !!(settings && settings.showTrack && nowPlaying.playing && settings.style !== 'halo');

// Animation constants are written per 60fps frame; this rescales them to how
// long the frame actually took, so motion looks identical on a small widget
// at 70fps and a full-screen saver at 45.
let lastFrameAt = 0;

function frameStep(time) {
  const dt = lastFrameAt ? Math.min(50, Math.max(4, time - lastFrameAt)) : 16.667;
  lastFrameAt = time;
  return dt / 16.667;
}
// Six canvases at once, only one of which the eye is really on. The preview
// runs at the configured rate and the tiles at half that.
let lastDrawAt = 0;
let tileTurn = 0;

function shouldDraw(time) {
  if (!settings || !visible) return false;
  const target = Math.min(settings.frameRate > 0 ? settings.frameRate : 60, idleMix > 0.98 ? 20 : 60);
  if (time - lastDrawAt < 1000 / target - 1) return false;
  lastDrawAt = time;
  return true;
}

function render(time) {
  requestAnimationFrame(render);
  if (!shouldDraw(time)) return;


  if (audioReady) engine.update();
  const idle = !audioReady || engine.silent;
  const step = frameStep(time);
  idleMix += ((idle ? 1 : 0) - idleMix) * (1 - Math.pow(1 - 0.045, step));

  const live = 1 - idleMix;
  visualizers.fillAmbient(displayBands, displayPeaks, displayWave, time);
  if (audioReady && live > 0) {
    for (let i = 0; i < BAND_COUNT; i++) {
      displayBands[i] = displayBands[i] * idleMix + engine.bands[i] * live;
      displayPeaks[i] = displayPeaks[i] * idleMix + engine.peaks[i] * live;
    }
    for (let i = 0; i < displayWave.length; i++) {
      displayWave[i] = displayWave[i] * idleMix + engine.wave[i] * live;
    }
  }

  frame.level = engine.level * live + 0.12 * idleMix;
  frame.bass = engine.bass * live + 0.1 * idleMix;
  frame.mid = engine.mid * live + 0.08 * idleMix;
  frame.treble = engine.treble * live + 0.06 * idleMix;
  frame.beat = engine.beat * live;
  frame.time = time;
  frame.theme = theme;
  frame.glow = settings.glow;
  pulseClockPreview(live);
  paintLyrics();

  if (!$('preview').hidden) paint(preview, settings.style, settings.density, previewInset);
  paintWidgetCards(true);
  // Previews for the newer widgets live in features.js.
  window.WeyvFeatures?.frame(frame, step, time, live);
  // Tiles are small, so they read better with a slightly coarser spectrum,
  // and they only need half the preview's frame rate.
  tileTurn = (tileTurn + 1) % 2;
  if (tileTurn === 0) {
    if (!$('visualizer').hidden) {
      for (const [id, target] of tiles) {
        const look = settings.styleLooks?.[id];
        if (look && id !== settings.style) {
          frame.theme = widgetTheme({ ...settings, ...look });
          frame.glow = look.glow;
        }
        paint(target, id, Math.min(1, look?.density ?? settings.density) * 0.55);
        frame.theme = theme;
        frame.glow = settings.glow;
      }
    }
  } else if (!$('saver').hidden) {
    // Scenes are only drawn while their panel is open. They clear their own
    // canvas, and several leave trails, so no clearRect here.
    // They preview the saver's own palette, not the widget's.
    frame.theme = saverTheme;
    for (const [id, target] of sceneTiles) {
      if (!target.width) continue;
      frame.ctx = target.ctx;
      frame.width = target.width;
      frame.height = target.height;
      frame.density = Math.min(1, settings.density);
      scenes[id](frame);
    }
    frame.theme = theme;
  } else if (!$('stage').hidden) {
    // Drawn every other frame, so they move twice as far each time.
    paintStageTiles(step * 2, time);
  }

  $('meterFill').style.width = `${Math.min(100, Math.round(frame.level * 140))}%`;
}

requestAnimationFrame(render);

let seenBeatAt = 0;

/** The clock and lyrics previews pulse on the same kicks the desktop widgets will. */
function pulseClockPreview(live) {
  if (engine.lastBeatAt === seenBeatAt) return;
  seenBeatAt = engine.lastBeatAt;
  if (live < 0.5) return;
  const strength = Math.min(1, 0.45 + engine.bass);
  if (settings.clockBeat && !$('clock').hidden) window.WeyvClock.pulse($('clockPreviewFace'), strength);
  if (settings.lyricsBeat && !$('lyrics').hidden) lyricsViews[0]?.view.pulse(strength);
}

/* -------------------------------------------------------------- full screen */

/*
 * Live miniatures of the full-screen stage, one per mode and one per
 * background, drawn with the stage's own code. Each shows the current settings
 * with only its own choice swapped in, laid out the way the stage lays out
 * this display once the track text has faded, then scaled into the tile.
 */
const STAGE_MODES = [
  { id: 'visualizer', label: 'Visualizer', hint: 'The bars or ring around a small cover.' },
  { id: 'artwork', label: 'Album art', hint: 'The cover takes the screen, its lights glowing with the music.' },
];

/**
 * The display full screen will open on, in the CSS pixels the stage lays out
 * in. The dashboard's own display is the best guess: "Go full screen" opens on
 * the one under the cursor.
 */
let stageScreen = { width: 1920, height: 1080 };

function measureStageScreen() {
  const width = window.screen.width || 1920;
  const height = window.screen.height || 1080;
  if (width === stageScreen.width && height === stageScreen.height) return;
  stageScreen = { width, height };
  // Tiles take the display's shape, so an ultrawide or a portrait monitor
  // previews as one.
  for (const tile of stageTiles) tile.target.canvas.style.aspectRatio = width + ' / ' + height;
}
// Thinner gas than the stage's 700: the tile is a fraction of the area.
const TILE_GAS = 240;

const stageArtwork = window.WeyvStageArtwork;
const stageHoles = window.WeyvStageBackgrounds;
const stageTiles = [];
let stageCover = null;
let stageCoverSrc = null;
let stageArtTheme = null;
let stagePulse = 0;

function buildStageTiles() {
  const groups = [
    { host: $('stageMode'), key: 'stageMode', entries: STAGE_MODES },
    { host: $('stageBackgrounds'), key: 'stageBackground', entries: STAGE_BACKGROUNDS },
  ];
  for (const { host, key, entries } of groups) {
    host.textContent = '';
    for (const entry of entries) {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'tile';
      tile.dataset.value = entry.id;
      tile.title = entry.hint;

      const canvas = document.createElement('canvas');
      const name = document.createElement('span');
      name.className = 'tile__name';
      name.textContent = entry.label;
      const hint = document.createElement('span');
      hint.className = 'tile__hint';
      hint.textContent = entry.hint;

      tile.append(canvas, name, hint);
      tile.addEventListener('click', () => patch({ [key]: entry.id }));
      host.append(tile);
      stageTiles.push({
        key,
        value: entry.id,
        target: surface(canvas),
        // Backdrop and foreground are separate layers, as on the stage: the
        // black hole keeps trails, and the visualizers erase what is beneath them.
        back: document.createElement('canvas'),
        layer: document.createElement('canvas'),
        backKind: '',
        hole: null,
      });
    }
  }
  stageTiles.push({
    key: null,
    target: surface($('stagePreview')),
    back: document.createElement('canvas'),
    layer: document.createElement('canvas'),
    backKind: '',
    hole: null,
  });
}

/**
 * Something to show when nothing is playing: a night skyline, so the album
 * art mode has lights to make glow.
 */
function standInCover() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext('2d');

  const sky = c.createLinearGradient(0, 0, 0, size);
  sky.addColorStop(0, '#0a0f2c');
  sky.addColorStop(0.7, '#3b1650');
  sky.addColorStop(1, '#7a2a4f');
  c.fillStyle = sky;
  c.fillRect(0, 0, size, size);

  const moon = c.createRadialGradient(360, 150, 0, 360, 150, 120);
  moon.addColorStop(0, 'rgba(255, 244, 220, 1)');
  moon.addColorStop(0.28, 'rgba(255, 214, 170, 0.9)');
  moon.addColorStop(0.32, 'rgba(255, 150, 140, 0.25)');
  moon.addColorStop(1, 'rgba(255, 120, 140, 0)');
  c.fillStyle = moon;
  c.fillRect(0, 0, size, size);

  // Fixed, not random, so the preview looks the same every time it opens.
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let x = 0;
  while (x < size) {
    const w = 34 + next() * 50;
    const top = 300 + next() * 120;
    c.fillStyle = '#07071a';
    c.fillRect(x, top, w, size - top);
    for (let wy = top + 10; wy < size - 12; wy += 16) {
      for (let wx = x + 6; wx < x + w - 8; wx += 12) {
        if (next() < 0.3) {
          c.fillStyle = next() < 0.75 ? '#ffd27a' : '#8ee8ff';
          c.fillRect(wx, wy, 5, 7);
        }
      }
    }
    x += w + 3;
  }
  return canvas.toDataURL('image/png');
}

let standInUrl = '';

/** The cover the previews use: what is playing, or the stand-in. */
function setStageCover(src) {
  const real = !!src;
  if (!real) src = standInUrl || (standInUrl = standInCover());
  if (src === stageCoverSrc) return;
  stageCoverSrc = src;

  const image = new Image();
  image.onload = () => {
    if (stageCoverSrc !== src) return;
    stageCover = image;
    stageArtwork.setImage(image);
    try {
      // With nothing playing the stage falls back to the widget's colours.
      stageArtTheme = real ? window.WeyvCoverPalette.fromImage(image) : null;
    } catch {
      stageArtTheme = null;
    }
    for (const tile of stageTiles) tile.backKind = '';
    paintArtChip();
    if (settings && settings.theme === 'art') applySettings(settings);
  };
  image.src = src;
}

function stageThemeFor(next) {
  const choice = next.stageTheme || 'art';
  if (choice === 'art') return stageArtTheme || widgetTheme(next);
  return themeById(choice);
}

/** Where the stage puts things, in display pixels; mirrors stage.js updateLayout. */
function stageLayout(style, mode) {
  const { width: STAGE_W, height: STAGE_H } = stageScreen;
  // The room above the track text, which sizes everything. The stage measures
  // it; its text block sits 4vh up and, with vw-based type, is about 190px
  // tall on a 1080-wide display and 218px from 1920 up.
  const textBlock = Math.min(218, 160 + STAGE_W * 0.03);
  const sizeRoom = Math.max(STAGE_H * 0.3, STAGE_H * 0.94 - textBlock);
  const room = STAGE_H; // the text has faded, so it is centred on screen
  const gap = STAGE_H * 0.02;
  const out = {};

  let size = Math.min(360, Math.max(150, STAGE_H * 0.26));
  if (style === 'ring' || style === 'halo') {
    if (style === 'ring') {
      const radius = 0.26 * Math.min(STAGE_W, sizeRoom);
      size = Math.min(size, Math.max(120, (radius - 14) * 2));
    } else {
      // The halo draws the cover itself, in a disc 0.24 of its short side across.
      size = 0.48 * Math.min(STAGE_W, sizeRoom);
    }
    out.ringHeight = sizeRoom;
    out.artCentre = room / 2;
  } else {
    const band = Math.max(STAGE_H * 0.12, (sizeRoom - size - gap) * 0.55);
    const group = size + gap + band;
    out.artCentre = Math.max(size / 2 + gap, (room - group) / 2 + size / 2);
    out.top = out.artCentre + size / 2 + gap;
    out.height = band;
  }
  out.artSize = size;
  out.coverSize = Math.max(160, Math.min(sizeRoom * 0.8, STAGE_W * 0.7));
  if (mode === 'artwork') out.artCentre = room / 2;
  return out;
}

/** Draw `image` to fill a box, cropping rather than stretching. */
function drawCovered(ctx, image, x, y, w, h) {
  const iw = image.naturalWidth || image.width;
  const ih = image.naturalHeight || image.height;
  const scale = Math.max(w / iw, h / ih);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(image, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
}

/** The blurred cover behind everything, and the scrim that darkens its edges. */
function paintCoverBackdrop(ctx, w, h, k) {
  ctx.clearRect(0, 0, w, h);
  if (stageCover) {
    ctx.save();
    ctx.filter = `blur(${Math.max(4, 80 * k)}px) saturate(1.45) brightness(0.72)`;
    drawCovered(ctx, stageCover, -w * 0.12, -h * 0.12, w * 1.24, h * 1.24);
    ctx.restore();
  }
  const top = ctx.createLinearGradient(0, 0, 0, h);
  top.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  top.addColorStop(0.28, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, w, h);
  const bottom = ctx.createLinearGradient(0, h, 0, 0);
  bottom.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  bottom.addColorStop(0.38, 'rgba(0, 0, 0, 0.28)');
  bottom.addColorStop(0.62, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = bottom;
  ctx.fillRect(0, 0, w, h);
  const edge = ctx.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h * 0.45, Math.max(w, h) * 0.6);
  edge.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
  edge.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, w, h);
}

/** The sharp cover disc in the middle of visualizer mode. */
function drawStageDisc(ctx, cx, cy, diameter, k, hole) {
  if (!stageCover) return;
  const r = diameter / 2;
  ctx.save();
  if (!hole) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = 90 * k;
    ctx.shadowOffsetY = 40 * k;
  }
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#000';
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  drawCovered(ctx, stageCover, cx - r, cy - r, diameter, diameter);
  // Over the black hole the face goes dark, lit only at its edge.
  const inset = (hole ? 70 : 40) * k;
  const shade = ctx.createRadialGradient(cx, cy, Math.max(0, r - inset), cx, cy, r);
  shade.addColorStop(0, 'rgba(0, 0, 0, 0)');
  shade.addColorStop(1, `rgba(0, 0, 0, ${hole ? 0.75 : 0.25})`);
  ctx.fillStyle = shade;
  ctx.fillRect(cx - r, cy - r, diameter, diameter);
  ctx.restore();

  ctx.strokeStyle = `rgba(255, 255, 255, ${hole ? 0.14 : 0.1})`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
}

function sizeLayer(canvas, target) {
  if (canvas.width === target.canvas.width && canvas.height === target.canvas.height) return false;
  canvas.width = target.canvas.width;
  canvas.height = target.canvas.height;
  return true;
}

function paintStageTile(tile, step, time) {
  const { target } = tile;
  if (!target.width) return;
  const next = tile.key ? { ...settings, [tile.key]: tile.value } : settings;
  const mode = next.stageMode === 'artwork' ? 'artwork' : 'visualizer';
  const background = next.stageBackground || 'cover';
  const style = !next.stageStyle || next.stageStyle === 'follow' ? next.style : next.stageStyle;
  const stageTheme = stageThemeFor(next);

  const w = target.width;
  const h = target.height;
  const k = w / stageScreen.width;
  const dpr = target.canvas.width / w;
  const layout = stageLayout(style, mode);
  const cx = w / 2;
  const cy = layout.artCentre * k;

  // Backdrop: the blurred cover is painted once, the black hole every frame.
  const backResized = sizeLayer(tile.back, target);
  const resized = sizeLayer(tile.layer, target) || backResized;
  const bctx = tile.back.getContext('2d');
  bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const kind = background === 'blackhole' ? 'blackhole' : 'cover';
  if (resized || tile.backKind !== kind) {
    if (kind === 'blackhole') {
      bctx.clearRect(0, 0, w, h);
      tile.hole = tile.hole || stageHoles.createBlackhole(tile.key ? TILE_GAS : 700);
      tile.hole.reset();
    }
    tile.backKind = kind;
  }
  if (kind === 'blackhole') {
    tile.hole.draw(bctx, {
      width: w,
      height: h,
      cx,
      cy,
      core: Math.max(40, (mode === 'artwork' ? layout.coverSize : layout.artSize) / 2) * k,
      bass: frame.bass,
      level: frame.level,
      pulse: stagePulse,
      step,
      time,
      theme: stageTheme,
      scale: k,
    });
  } else if (tile.backDrawn !== stageCoverSrc || resized) {
    paintCoverBackdrop(bctx, w, h, k);
    tile.backDrawn = stageCoverSrc;
  }
  if (kind !== 'cover') tile.backDrawn = null;

  // Foreground: the album art mode's cover, or the disc and the visualizer.
  const lctx = tile.layer.getContext('2d');
  lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  lctx.clearRect(0, 0, w, h);
  if (mode === 'artwork') {
    stageArtwork.draw(lctx, {
      width: w,
      height: h,
      cx,
      cy,
      size: layout.coverSize * k,
      maxWidth: w * 0.86,
      bass: frame.bass,
      level: frame.level,
      treble: frame.treble,
      pulse: stagePulse,
      time,
    });
  } else {
    lctx.save();
    frame.ctx = lctx;
    frame.width = w;
    frame.theme = stageTheme;
    frame.density = Math.min(1, settings.density) * 0.55;
    // Ring and Halo go round the cover; everything else rises beneath it.
    if (style === 'ring' || style === 'halo') {
      frame.height = layout.ringHeight * k;
      lctx.translate(0, cy - frame.height / 2);
    } else {
      frame.height = layout.height * k;
      lctx.translate(0, layout.top * k);
    }
    // As on the stage, the halo draws the cover in its own middle.
    frame.cover = style === 'halo' ? stageCover : null;
    (visualizers[style] || visualizers.bars)(frame);
    frame.cover = null;
    lctx.restore();
    frame.theme = theme;
  }

  const ctx = target.ctx;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(tile.back, 0, 0, w, h);
  if (mode === 'visualizer' && style !== 'halo') {
    drawStageDisc(ctx, cx, cy, layout.artSize * k * (1 + frame.bass * 0.022), k, kind === 'blackhole');
  }
  ctx.drawImage(tile.layer, 0, 0, w, h);
}

function paintStageTiles(step, time) {
  measureStageScreen();
  // The same beat decay the stage uses for the black hole's pull.
  stagePulse = Math.max(frame.beat, stagePulse - 0.055 * step);
  for (const tile of stageTiles) paintStageTile(tile, step, time);
}

/* -------------------------------------------------------------------- clock */

// Each style shrunk to fit its tile; they differ a lot in natural size.
const CLOCK_TILE_SCALE = { digital: 0.42, stacked: 0.3, minimal: 0.72, analog: 0.25, words: 0.34 };

function buildClockTiles() {
  const host = $('clockStyles');
  host.textContent = '';
  for (const style of CLOCK_STYLES) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'clocktile';
    tile.dataset.value = style.id;

    const face = document.createElement('div');
    face.className = 'clocktile__face';
    face.append(document.createElement('div'));

    const name = document.createElement('span');
    name.className = 'clocktile__name';
    name.textContent = style.label;

    tile.append(face, name);
    tile.addEventListener('click', () => patch({ clockStyle: style.id }));
    host.append(tile);
  }
}

/** Font buttons are set in their own typeface, so the choice is visible. */
function buildClockFonts() {
  buildSegments($('clockFont'), CLOCK_FONTS, 'clockFont');
  for (const button of $('clockFont').children) {
    const font = CLOCK_FONTS.find((f) => f.id === button.dataset.value);
    button.style.fontFamily = font.family;
    if (font.stretch) button.style.fontStretch = font.stretch;
  }
}

/** Repaint the preview and the tiles; runs every second while the panel is open. */
function paintClock() {
  if (!settings || $('clock').hidden) return;
  const now = new Date();
  // The preview is real size up to a point; beyond that it would not fit.
  window.WeyvClock.render($('clockPreviewFace'), { ...settings, clockScale: 1 }, now, stageArtTheme);
  for (const tile of $('clockStyles').children) {
    const id = tile.dataset.value;
    window.WeyvClock.render(tile.firstChild.firstChild, {
      ...settings,
      clockStyle: id,
      clockScale: CLOCK_TILE_SCALE[id],
      clockDate: false,
      clockShadow: false,
      clockGlow: false,
    }, now, stageArtTheme);
  }
}

setInterval(paintClock, 1000);

/* ------------------------------------------------------------------- lyrics */

/*
 * The previews sing a few lines written for them (real lyrics can't ship in
 * the app), on a loop, through the same view the desktop widget uses.
 */
const LYRICS_DEMO = {
  synced: true,
  instrumental: false,
  lines: [
    { time: 300, text: 'City lights are fading into blue' },
    { time: 3500, text: 'Every road I take leads back to you' },
    { time: 6900, text: 'Turn it up and let the night decide' },
    { time: 10300, text: "We're alive, we're alive tonight" },
  ],
};
const LYRICS_DEMO_LENGTH = 14200;

// [{ view, style }]: the big preview first (style null = the chosen one), then a tile per style.
const lyricsViews = [];

/* The "Shift this song" slider follows whatever is playing. */
const MAX_SONG_OFFSETS = 500;

function syncSongShift() {
  if (!settings) return;
  const input = $('lyricsSongOffset');
  const playing = !!(nowPlaying.playing && nowPlaying.title);
  const value = playing ? Number(settings.lyricsSongOffsets?.[window.PulsePresets.lyricsSongKey(nowPlaying)]) || 0 : 0;
  input.disabled = !playing;
  input.value = String(value);
  $('lyricsSongOffsetValue').textContent = shiftText(value);
  $('lyricsSongName').textContent = playing
    ? [nowPlaying.title, nowPlaying.artist].filter(Boolean).join(' — ')
    : 'Play a song to adjust it.';
}

$('lyricsSongOffset').addEventListener('input', (event) => {
  const value = Number(event.target.value);
  $('lyricsSongOffsetValue').textContent = shiftText(value);
  const key = window.PulsePresets.lyricsSongKey(nowPlaying);
  const offsets = { ...settings.lyricsSongOffsets };
  // Re-added last, so the songs dropped at the limit are the longest untouched.
  delete offsets[key];
  if (value) offsets[key] = value;
  for (const old of Object.keys(offsets).slice(0, -MAX_SONG_OFFSETS)) delete offsets[old];
  patch({ lyricsSongOffsets: offsets });
});

function buildLyricsPreviews() {
  const preview = window.WeyvLyrics.create($('lyricsPreview'));
  preview.load(LYRICS_DEMO);
  lyricsViews.push({ view: preview, style: null });

  const host = $('lyricsStyles');
  host.textContent = '';
  for (const style of LYRICS_STYLES) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'clocktile';
    tile.dataset.value = style.id;

    const face = document.createElement('div');
    face.className = 'clocktile__face lyricstile__face';
    const view = window.WeyvLyrics.create(face);
    view.load(LYRICS_DEMO);
    lyricsViews.push({ view, style: style.id });

    const name = document.createElement('span');
    name.className = 'clocktile__name';
    name.textContent = style.label;

    tile.append(face, name);
    tile.addEventListener('click', () => {
      patch({ lyricsStyle: style.id });
    });
    host.append(tile);
  }
}

function configureLyrics(next) {
  for (const { view, style } of lyricsViews) {
    // Tiles stay plain so the styles can be told apart at a glance.
    view.configure(style ? { ...next, lyricsStyle: style, lyricsGlow: false } : next, stageArtTheme);
  }
  WIDGETS.find((widget) => widget.id === 'lyrics').view?.configure(next, stageArtTheme);
}

/** Advance the demo song; runs every frame, but only draws while the page is open. */
function paintLyrics() {
  if (!settings || $('lyrics').hidden) return;
  const t = performance.now() % LYRICS_DEMO_LENGTH;
  for (const { view } of lyricsViews) view.frame(t);
}

/* ------------------------------------------------------------------ widgets */

/*
 * Every desktop widget, as the Widgets home shows it. Adding a widget means
 * one entry here plus a panel with the same id (and data-rail="widgets") in
 * index.html; the grid, navigation and back button come for free.
 *
 *   mount(host)       builds the live preview inside the card
 *   paint(time)       redraws it; animated widgets every frame, others each second
 *   status(settings)  { on, text } for the line under the name
 */
const WIDGETS = [
  {
    id: 'visualizer',
    label: 'Visualizer',
    enabledKey: 'visualizerEnabled',
    animated: true,
    mount(host) {
      const canvas = document.createElement('canvas');
      host.append(canvas);
      this.target = surface(canvas);
    },
    paint() {
      paint(this.target, settings.style, Math.min(1, settings.density) * 0.7);
    },
    status(s) {
      if (!s.visualizerEnabled) return { on: false, text: 'Not on the desktop' };
      const style = STYLES.find((entry) => entry.id === s.style)?.label || s.style;
      const place = LAYERS.find((entry) => entry.id === s.layer)?.label || s.layer;
      return { on: true, text: `${style} · ${place}` };
    },
  },
  {
    id: 'clock',
    label: 'Clock',
    enabledKey: 'clockEnabled',
    animated: false,
    mount(host) {
      this.face = document.createElement('div');
      host.append(this.face);
    },
    paint() {
      window.WeyvClock.render(this.face, {
        ...settings,
        clockScale: CLOCK_TILE_SCALE[settings.clockStyle] * 1.35,
        clockDate: false,
      }, new Date(), stageArtTheme);
    },
    status(s) {
      if (!s.clockEnabled) return { on: false, text: 'Not on the desktop' };
      const style = CLOCK_STYLES.find((entry) => entry.id === s.clockStyle)?.label || s.clockStyle;
      return { on: true, text: `${style} · ${s.clockLayer === 'top' ? 'Always on top' : 'On the desktop'}` };
    },
  },
  {
    id: 'lyrics',
    label: 'Lyrics',
    enabledKey: 'lyricsEnabled',
    animated: true,
    mount(host) {
      host.classList.add('wcard__stage--lyrics');
      this.view = window.WeyvLyrics.create(host);
      this.view.load(LYRICS_DEMO);
    },
    paint() {
      this.view.frame(performance.now() % LYRICS_DEMO_LENGTH);
    },
    status(s) {
      if (!s.lyricsEnabled) return { on: false, text: 'Not on the desktop' };
      const style = LYRICS_STYLES.find((entry) => entry.id === s.lyricsStyle)?.label || s.lyricsStyle;
      return { on: true, text: `${style} · ${s.lyricsLayer === 'top' ? 'Always on top' : 'On the desktop'}` };
    },
  },
];

/**
 * Widgets still being worked on: there when Bars is run from source, left out
 * of an installed copy. The main process decides which (UNRELEASED in main.js).
 */
const unreleased = (widget) => !!info.unreleased && info.unreleased.includes(widget.id);

/*
 * The Widgets home groups the cards onto shelves by what they are, so a list
 * of thirty-odd widgets reads as a handful of short rows. A widget not named
 * here lands on the last shelf, so a new one still shows up before it is
 * sorted. `words` are extra search terms beyond the name.
 */
const SHELVES = [
  {
    id: 'visual',
    title: 'Visualizers',
    note: 'Shapes that move with whatever is playing',
    ids: ['visualizer', 'orb', 'waterfall', 'scope', 'particles', 'terrain', 'meters', 'cymatics', 'waves', 'fluid', 'murmur', 'starwarp', 'hexpulse', 'glitch', 'constellation'],
  },
  {
    id: 'objects',
    title: 'Music objects',
    note: 'Records, tapes and signs that play along',
    ids: ['vinyl', 'cassette', 'cd', 'neon'],
  },
  {
    id: 'screen',
    title: 'Whole screen',
    note: 'Behind your icons, or around your windows',
    ids: ['env', 'wallpaper', 'span', 'backdrop', 'glow', 'trail', 'snow'],
  },
  {
    id: 'info',
    title: 'Words and info',
    note: 'Time, lyrics, weather and your PC',
    ids: ['clock', 'lyrics', 'player', 'nowtext', 'stats', 'calendar', 'daymeter', 'worldtime', 'weather', 'monitor', 'disk'],
  },
  { id: 'more', title: 'Extras', note: 'Change how every widget looks at once', ids: [] },
];

const SEARCH_WORDS = {
  cymatics: 'sand chladni plate pattern figures water geometry',
  visualizer: 'bars spectrum audio',
  env: 'environments scene stars synthwave retro',
  wallpaper: 'living background',
  glow: 'ambilight light edges border',
  span: 'monitors screens',
  fluid: 'liquid smoke',
  backdrop: 'album art cover',
  trail: 'mouse cursor',
  murmur: 'murmuration birds flock',
  player: 'now playing spotify song track',
  nowtext: 'now playing song title artist text spotify track',
  stats: 'listening history',
  monitor: 'cpu gpu ram network system',
  disk: 'drive storage space',
  cd: 'compact disc',
  neon: 'sign text',
  starwarp: 'stars space warp tunnel hyperspace',
  hexpulse: 'hexagon honeycomb grid',
  glitch: 'rgb static cover vhs',
  constellation: 'constellations stars sky night',
  mood: 'colours colors palette',
};

const shelfOf = (widget) => SHELVES.find((shelf) => shelf.ids.includes(widget.id)) || SHELVES[SHELVES.length - 1];

/** Turn a widget on or off from anywhere on the home page. */
function setWidgetOn(widget, on) {
  if (widget.enabledKey) patch({ [widget.enabledKey]: on });
}

function buildCard(widget) {
  // A div, not a button: it carries the on/off switch, and nesting a control
  // inside a button is invalid and swallows its clicks.
  const card = document.createElement('div');
  card.className = 'wcard';
  card.setAttribute('role', 'button');
  card.tabIndex = 0;
  card.addEventListener('click', (event) => {
    if (event.target.closest('.wcard__switch')) return;
    showPanel(widget.id);
  });
  card.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (event.target.closest('.wcard__switch')) return;
    event.preventDefault();
    showPanel(widget.id);
  });

  const stage = document.createElement('div');
  stage.className = 'wcard__stage';
  widget.mount(stage);

  const name = document.createElement('span');
  name.className = 'wcard__name';
  name.textContent = widget.label;

  widget.metaEl = document.createElement('span');
  widget.metaEl.className = 'wcard__meta';

  const body = document.createElement('div');
  body.className = 'wcard__body';
  body.append(name);

  widget.switchEl = null;
  if (widget.enabledKey) {
    // Turn each widget on or off without opening its page.
    const control = document.createElement('label');
    control.className = 'toggle wcard__switch';
    control.title = widget.switchTitle || `Show the ${widget.label.toLowerCase()} on the desktop`;
    widget.switchEl = document.createElement('input');
    widget.switchEl.type = 'checkbox';
    widget.switchEl.addEventListener('change', () => setWidgetOn(widget, widget.switchEl.checked));
    const switchTrack = document.createElement('span');
    switchTrack.className = 'toggle__track';
    control.append(widget.switchEl, switchTrack);
    body.append(control);
  }
  body.append(widget.metaEl);

  card.append(stage, body);
  widget.cardEl = card;
  cardObserver.observe(card);
  widget.searchText = `${widget.label} ${shelfOf(widget).title} ${SEARCH_WORDS[widget.id] || ''}`.toLowerCase();
  return card;
}

function buildWidgetGrid() {
  const host = $('widgetGrid');
  host.textContent = '';
  const shown = WIDGETS.filter((widget) => !unreleased(widget));
  for (const shelf of SHELVES) {
    const members = shown.filter((widget) => shelfOf(widget) === shelf);
    if (!members.length) continue;

    const section = document.createElement('section');
    section.className = 'shelf';
    section.dataset.shelf = shelf.id;

    const head = document.createElement('header');
    head.className = 'shelf__head';
    const title = document.createElement('h3');
    title.className = 'shelf__title';
    title.textContent = shelf.title;
    const note = document.createElement('span');
    note.className = 'shelf__note';
    note.textContent = shelf.note;
    const count = document.createElement('span');
    count.className = 'shelf__count';
    head.append(title, note, count);

    const grid = document.createElement('div');
    grid.className = 'widgets';
    for (const widget of members) grid.append(buildCard(widget));

    section.append(head, grid);
    host.append(section);
  }
  filterWidgets();
}

/** Show only the cards whose name (or kind) holds every word typed. */
function filterWidgets() {
  const words = $('widgetSearch').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let any = false;
  for (const section of $('widgetGrid').children) {
    let visible = 0;
    let on = 0;
    for (const card of section.querySelectorAll('.wcard')) {
      const widget = WIDGETS.find((entry) => entry.cardEl === card);
      const match = !widget || words.every((word) => widget.searchText.includes(word));
      card.hidden = !match;
      if (match) visible += 1;
      if (match && widget?.switchEl?.checked) on += 1;
    }
    section.hidden = visible === 0;
    section.querySelector('.shelf__count').textContent = on ? `${visible} · ${on} on` : String(visible);
    if (visible) any = true;
  }
  $('widgetNone').hidden = any;
}

/*
 * Running now: the widgets that are on, as a stack. Widgets in a box (and the
 * visualizer) are listed front first, and dragging them, or the arrows, sets
 * which sits on top of which (widgetOrder; main.js keepStackOrder does the
 * stacking). Always-on-top widgets are their own group above the desktop ones,
 * since nothing on the desktop can go over them. Whole-screen effects
 * (Environments, Screen glow…) can't be stacked, so they are chips underneath.
 */
const POWER_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M7.2 7.2a7 7 0 1 0 9.6 0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
const ARROW_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 14l5-5 5 5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const HANDLE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>';

/** Can it be stacked against the others? The visualizer and every widget in a box can. */
const stackable = (widget) => widget.id === 'visualizer' || window.PulsePresets.PLACEABLE.includes(widget.id);
const layerOf = (widget, s) => ((widget.id === 'visualizer' ? s.layer : s[`${widget.id}Layer`]) === 'top' ? 'top' : 'desktop');

/** The running widgets of one layer, front first, the way main.js stacks them. */
function inStackOrder(widgets, s) {
  const order = s.widgetOrder || [];
  return widgets
    .map((widget, i) => ({ widget, i, rank: order.indexOf(widget.id) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((entry) => entry.widget);
}

/** Save the order the rows are in now; widgets that are off keep their old place after them. */
function saveStackOrder() {
  const shown = [...$('runningList').querySelectorAll('.slot')].map((row) => row.dataset.id);
  const rest = (settings.widgetOrder || []).filter((id) => !shown.includes(id));
  $('runningList').dataset.signature = '';
  patch({ widgetOrder: [...shown, ...rest] });
}

/** Move a row one place within its group (-1 is towards the front). */
function nudgeRow(row, by) {
  const sibling = by < 0 ? row.previousElementSibling : row.nextElementSibling;
  if (!sibling || !sibling.classList.contains('slot')) return;
  if (by < 0) sibling.before(row);
  else sibling.after(row);
  saveStackOrder();
}

function buildSlot(widget, index, count) {
  const row = document.createElement('div');
  row.className = 'slot';
  row.dataset.id = widget.id;
  row.draggable = count > 1;

  const handle = document.createElement('span');
  handle.className = 'slot__handle';
  handle.innerHTML = HANDLE_ICON;
  handle.title = 'Drag to change what sits in front';

  const depth = document.createElement('span');
  depth.className = 'slot__depth';
  depth.textContent = String(index + 1);

  const thumb = document.createElement('canvas');
  thumb.className = 'slot__thumb';
  // Its first letter until its card has a picture to copy.
  thumb.dataset.letter = widget.label.slice(0, 1);

  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'slot__open';
  open.title = `Open ${widget.label}`;
  const name = document.createElement('strong');
  name.textContent = widget.label;
  const meta = document.createElement('em');
  // The card's line ends in where it is; the group heading says that here.
  meta.textContent = (widget.metaEl?.textContent || '').replace(/\s·\s(On the desktop|Always on top)$/, '');
  open.append(name, meta);
  open.addEventListener('click', () => showPanel(widget.id));

  const moves = document.createElement('span');
  moves.className = 'slot__moves';
  for (const [by, label] of [[-1, 'Bring forward'], [1, 'Send back']]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `slot__move${by > 0 ? ' slot__move--down' : ''}`;
    button.title = label;
    button.setAttribute('aria-label', `${label}: ${widget.label}`);
    button.innerHTML = ARROW_ICON;
    button.disabled = by < 0 ? index === 0 : index === count - 1;
    button.addEventListener('click', () => nudgeRow(row, by));
    moves.append(button);
  }

  const off = document.createElement('button');
  off.type = 'button';
  off.className = 'slot__off';
  off.title = `Turn ${widget.label.toLowerCase()} off`;
  off.setAttribute('aria-label', `Turn ${widget.label} off`);
  off.innerHTML = POWER_ICON;
  off.addEventListener('click', () => setWidgetOn(widget, false));

  row.append(handle, depth, thumb, open, moves, off);
  widget.thumbEl = thumb;
  return row;
}

function buildEffectChip(widget) {
  const chip = document.createElement('span');
  chip.className = 'echip';
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'echip__open';
  open.textContent = widget.label;
  open.title = `Open ${widget.label}`;
  open.addEventListener('click', () => showPanel(widget.id));
  const off = document.createElement('button');
  off.type = 'button';
  off.className = 'echip__off';
  off.title = `Turn ${widget.label.toLowerCase()} off`;
  off.setAttribute('aria-label', `Turn ${widget.label} off`);
  off.innerHTML = POWER_ICON;
  off.addEventListener('click', () => setWidgetOn(widget, false));
  chip.append(open, off);
  return chip;
}

function describeRunning(next) {
  const list = $('runningList');
  const running = WIDGETS.filter((widget) => !unreleased(widget) && widget.enabledKey && next[widget.enabledKey]);
  const total = WIDGETS.filter((widget) => !unreleased(widget)).length;
  $('homeCount').textContent = running.length
    ? `${running.length} on, ${total - running.length} more to try`
    : `${total} widgets to try`;

  const boxes = running.filter(stackable);
  const effects = running.filter((widget) => !stackable(widget));
  const groups = [
    { id: 'top', title: 'Always on top', members: inStackOrder(boxes.filter((w) => layerOf(w, next) === 'top'), next) },
    { id: 'desktop', title: 'On the desktop', members: inStackOrder(boxes.filter((w) => layerOf(w, next) === 'desktop'), next) },
  ].filter((group) => group.members.length);

  const signature = JSON.stringify([
    groups.map((g) => [g.id, g.members.map((w) => `${w.id}:${w.metaEl?.textContent || ''}`)]),
    effects.map((w) => w.id),
  ]);
  if (list.dataset.signature === signature) return;
  list.dataset.signature = signature;

  list.textContent = '';
  for (const widget of WIDGETS) widget.thumbEl = null;
  for (const group of groups) {
    // A heading only when both groups are there; one group needs no explaining.
    if (groups.length > 1) {
      const head = document.createElement('div');
      head.className = 'running__group';
      head.textContent = group.title;
      list.append(head);
    }
    const box = document.createElement('div');
    box.className = 'running__rows';
    box.dataset.group = group.id;
    group.members.forEach((widget, i) => box.append(buildSlot(widget, i, group.members.length)));
    list.append(box);
  }
  $('runningHint').hidden = !groups.some((group) => group.members.length > 1);

  const chips = $('runningChips');
  chips.textContent = '';
  for (const widget of effects) chips.append(buildEffectChip(widget));
  $('runningEffects').hidden = !effects.length;
  $('runningEmpty').hidden = running.length > 0;
}

/* Dragging a row: it moves within its own group as the pointer passes the others. */
{
  const list = $('runningList');
  let dragged = null;
  list.addEventListener('dragstart', (event) => {
    dragged = event.target.closest('.slot');
    if (!dragged) return;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', dragged.dataset.id);
    requestAnimationFrame(() => dragged?.classList.add('is-dragging'));
  });
  list.addEventListener('dragover', (event) => {
    if (!dragged) return;
    const rows = dragged.parentElement;
    if (!rows.contains(event.target)) return;
    event.preventDefault();
    const after = [...rows.querySelectorAll('.slot:not(.is-dragging)')]
      .find((row) => event.clientY < row.getBoundingClientRect().top + row.offsetHeight / 2);
    if (after) {
      if (after.previousElementSibling !== dragged) after.before(dragged);
    } else if (rows.lastElementChild !== dragged) {
      rows.append(dragged);
    }
  });
  list.addEventListener('drop', (event) => event.preventDefault());
  list.addEventListener('dragend', () => {
    if (!dragged) return;
    dragged.classList.remove('is-dragging');
    dragged = null;
    saveStackOrder();
  });
}

/** Each row's thumbnail is a copy of its card's live preview, cropped to fill. */
function paintRunningThumbs() {
  for (const widget of WIDGETS) {
    const thumb = widget.thumbEl;
    if (!thumb || !thumb.isConnected) continue;
    const ratio = Math.min(1.25, window.devicePixelRatio || 1);
    const w = Math.round(thumb.clientWidth * ratio);
    const h = Math.round(thumb.clientHeight * ratio);
    if (!w || !h) continue;
    if (thumb.width !== w || thumb.height !== h) {
      thumb.width = w;
      thumb.height = h;
    }
    const ctx = thumb.getContext('2d');
    const source = widget.cardEl?.querySelector('.wcard__stage canvas');
    ctx.clearRect(0, 0, w, h);
    if (source && source.width && source.height) {
      const scale = Math.max(w / source.width, h / source.height) * 1.15;
      const sw = w / scale;
      const sh = h / scale;
      ctx.drawImage(source, (source.width - sw) / 2, (source.height - sh) / 2, sw, sh, 0, 0, w, h);
    } else {
      // No canvas to copy (the clock and the lyrics are pages of text): the
      // time for the clock, a note for the lyrics, else its first letter.
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2b7cff';
      const now = new Date();
      const label = widget.id === 'clock'
        ? `${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`
        : widget.id === 'lyrics' ? '♪' : thumb.dataset.letter || '';
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.9;
      ctx.font = `600 ${Math.round(h * (label.length > 2 ? 0.36 : 0.5))}px "Segoe UI Variable Display", "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, w / 2, h / 2 + h * 0.03);
      ctx.globalAlpha = 1;
    }
  }
}

$('widgetSearch').addEventListener('input', filterWidgets);
$('widgetSearch').addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && event.target.value) {
    event.target.value = '';
    filterWidgets();
    event.stopPropagation();
  }
});
// "/" jumps to the search box from anywhere on the Widgets home.
document.addEventListener('keydown', (event) => {
  if (event.key !== '/' || $('widgets').hidden) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  event.preventDefault();
  $('widgetSearch').focus();
});

/** Refresh the on/off switch and summary line on every card. */
function describeWidgets(next) {
  for (const widget of WIDGETS) {
    if (!widget.metaEl) continue;
    const { on, text } = widget.status(next);
    if (widget.switchEl) widget.switchEl.checked = on;
    widget.metaEl.textContent = text;
    widget.cardEl?.classList.toggle('is-on', on);
  }
  describeRunning(next);
  filterWidgets();
}

/** Draw the card previews, but only while the grid is actually on screen. */
function paintWidgetCards(animated) {
  if (!settings || $('widgets').hidden) return;
  for (const widget of WIDGETS) {
    // Only cards already built: the settings can arrive before the grid is.
    if (widget.animated === animated && widget.cardEl && visibleCards.has(widget.cardEl) && !unreleased(widget)) widget.paint();
  }
  if (animated) paintRunningThumbs();
}

setInterval(() => paintWidgetCards(false), 1000);

/* ----------------------------------------------------------------- settings */

function applySettings(next) {
  document.documentElement.dataset.skin = next.appTheme;
  document.querySelectorAll('[data-skin-choice]').forEach(b => b.setAttribute('aria-pressed', b.dataset.skinChoice === next.appTheme));
  document.querySelectorAll('[data-island-key]').forEach(input => {
    const value = next[input.dataset.islandKey];
    if (input.type === 'checkbox') input.checked = value;
    else input.value = value;
    if (input.type === 'range') input.nextElementSibling.textContent = value + (islandUnit(input.dataset.islandKey));
  });
  const previous = settings;
  settings = next;
  theme = widgetTheme(next);

  const root = document.documentElement.style;
  root.setProperty('--accent', theme.glow);
  root.setProperty('--glow', theme.glow);
  root.setProperty('--tint', theme.tint);
  // Mirrors the widget's own surface so the preview stays honest.
  root.setProperty('--backdrop', String(Number(next.cardOpacity) || 0));

  for (const [key, range] of Object.entries(ranges)) {
    range.input.value = next[key];
    range.output.textContent = range.format(Number(next[key]));
  }

  // While a preset or banner is active the dimension sliders should show
  // what the widget really is, so dragging one continues from there rather
  // than snapping back to a stale custom value.
  if (next.size !== 'custom') {
    syncDimension(ranges.customWidth, resolved.width);
    syncDimension(ranges.customHeight, resolved.height);
  }
  for (const [key, input] of Object.entries(toggles)) input.checked = !!next[key];

  $('accent').value = next.accent;
  $('accentValue').textContent = next.accent.toUpperCase();
  $('accentRow').hidden = next.theme !== 'custom';

  for (const tile of $('styles').children) {
    tile.classList.toggle('is-active', tile.dataset.style === next.style);
  }
  for (const swatch of $('swatches').children) {
    swatch.classList.toggle('is-active', swatch.dataset.theme === next.theme);
  }
  markActive($('layers'), next.layer);
  markActive($('sizes'), next.size);
  markSource(next.source);
  markActive($('trackStyle'), next.trackStyle);
  markActive($('frameRate'), String(next.frameRate));
  markActive($('saverTimeout'), String(next.saverTimeout));
  markActive($('saverStyle'), next.saverStyle);
  markActive($('stageBackgrounds'), next.stageBackground);
  markActive($('stageStyle'), next.stageStyle);
  // Say which style "Same as widget" is right now.
  const follow = $('stageStyle').querySelector('[data-value="follow"]');
  const widgetStyle = STYLES.find((style) => style.id === next.style);
  if (follow) follow.textContent = widgetStyle ? `Same as widget (${widgetStyle.label})` : 'Same as widget';
  markActive($('stageMode'), next.stageMode);
  markActive($('stageTheme'), next.stageTheme || 'art');
  for (const tile of $('saverScenes').children) {
    tile.classList.toggle('is-active', tile.dataset.scene === next.saverStyle);
  }
  for (const swatch of $('saverSwatches').children) {
    swatch.classList.toggle('is-active', swatch.dataset.theme === (next.saverTheme || 'follow'));
  }
  saverTheme = saverThemeFor(next);
  paintSaverChips(next);
  $('saverPalette').hidden = next.saverTheme !== 'custom';
  const background = next.saverBackground || '#000000';
  $('saverBackground').value = background;
  $('saverBackgroundValue').textContent = background.toUpperCase();
  // Scene tiles sit on the same background the saver will use.
  for (const target of sceneTiles.values()) target.canvas.style.background = background;
  refreshSaverStatus();

  markActive($('clockStyles'), next.clockStyle);
  markActive($('clockFont'), next.clockFont);
  markActive($('clockColorMode'), next.clockColorMode);
  markActive($('clockDateStyle'), next.clockDateStyle);
  markActive($('clockAlign'), next.clockAlign);
  markActive($('clockLayer'), next.clockLayer);
  $('clockSolidRow').hidden = next.clockColorMode !== 'solid';
  $('clockGradientRow').hidden = next.clockColorMode !== 'gradient';
  $('clockColor').value = next.clockColor;
  $('clockColorValue').textContent = next.clockColor.toUpperCase();
  $('clockGradient0').value = next.clockGradient[0];
  $('clockGradient1').value = next.clockGradient[1];
  $('clockGradientBar').style.background = `linear-gradient(90deg, ${next.clockGradient.join(', ')})`;
  paintClock();

  markActive($('lyricsStyles'), next.lyricsStyle);
  markActive($('lyricsFont'), next.lyricsFont);
  markActive($('lyricsCase'), next.lyricsCase);
  markActive($('lyricsColorMode'), next.lyricsColorMode);
  markActive($('lyricsAlign'), next.lyricsAlign);
  markActive($('lyricsLayer'), next.lyricsLayer);
  $('lyricsSolidRow').hidden = next.lyricsColorMode !== 'solid';
  $('lyricsGradientRow').hidden = next.lyricsColorMode !== 'gradient';
  $('lyricsColor').value = next.lyricsColor;
  $('lyricsColorValue').textContent = next.lyricsColor.toUpperCase();
  $('lyricsGradient0').value = next.lyricsGradient[0];
  $('lyricsGradient1').value = next.lyricsGradient[1];
  $('lyricsGradientBar').style.background = `linear-gradient(90deg, ${next.lyricsGradient.join(', ')})`;
  configureLyrics(next);
  window.WeyvFeatures?.apply(next);
  describeWidgets(next);
  paintWidgetCards(false);

  paintCustomChip(next.accent);

  engine.setSensitivity(next.sensitivity);
  engine.setSmoothing(next.smoothing);

  $('factStyle').textContent = STYLES.find((s) => s.id === next.style)?.label || next.style;
  $('factTheme').textContent = next.theme === 'custom' ? 'Custom' : next.theme === 'art' ? 'Album colours' : themeById(next.theme).label;
  $('factLayer').textContent = LAYERS.find((l) => l.id === next.layer)?.label || next.layer;
  $('factSize').textContent = `${resolved.width} × ${resolved.height}`;
  applyNowPlaying();
  sizePreviewCard();
  $('running').textContent = LAYERS.find((l) => l.id === next.layer)?.label.toLowerCase() || '';

  if (
    !previous ||
    previous.size !== next.size ||
    previous.customWidth !== next.customWidth ||
    previous.customHeight !== next.customHeight
  ) {
    refreshResolvedSize();
  }

  if (!previous || previous.source !== next.source) startAudio(next.source);
}

function syncDimension(range, value) {
  range.input.value = String(value);
  range.output.textContent = range.format(value);
}

/** Ask the main process what the size works out to, then restate it. */
async function refreshResolvedSize() {
  try {
    const next = await window.pulse.getAppInfo();
    resolved = next.resolvedSize;
    $('factSize').textContent = resolved.width + ' × ' + resolved.height;
    if (settings && settings.size !== 'custom') {
      syncDimension(ranges.customWidth, resolved.width);
      syncDimension(ranges.customHeight, resolved.height);
    }
    sizePreviewCard();
  } catch {
    /* the window is closing */
  }
}

/** Keep the preview card in proportion with the real widget. */
function sizePreviewCard() {
  const card = $('previewCard');
  const scale = 232 / Math.max(resolved.width, resolved.height);
  card.style.width = Math.round(resolved.width * scale) + 'px';
  card.style.height = Math.round(resolved.height * scale) + 'px';
  if (settings) {
    const layout = trackStyleById(settings.trackStyle);
    previewInset = previewShowsTrack() ? Math.round(layout.inset * scale * 1.55) : 0;
  }
}

/* -------------------------------------------------------------------- audio */

let restartToken = 0;

async function startAudio(source) {
  const token = ++restartToken;
  audioReady = false;
  $('audioStatus').textContent = 'Connecting…';
  $('audioRate').textContent = '';

  const status = await engine.start(source);
  if (token !== restartToken) return;

  audioReady = status.ok;
  engine.setSensitivity(settings.sensitivity);
  engine.setSmoothing(settings.smoothing);

  $('audioStatus').textContent = status.ok ? status.message : `No audio — ${status.message}`;
  $('audioRate').textContent = status.ok ? `${(engine.sampleRate / 1000).toFixed(1)} kHz` : '';
  $('captureMode').textContent = status.ok
    ? status.kind === 'loopback'
      ? 'WASAPI loopback (system audio)'
      : status.message
    : 'unavailable';

  try {
    const inputs = await listInputs();
    devices = inputs.filter((d) => d.label).map((d) => ({ deviceId: d.deviceId, label: cleanLabel(d.label) }));
    buildSources();
  } catch {
    /* labels stay hidden until a capture grant fills them in */
  }
}

/* ------------------------------------------------------------------ startup */

/* -------------------------------------------------------------- now playing */

let nowPlaying = { playing: false };

/** Same treatment as the widget, so the preview shows the real thing. */
function applyNowPlaying() {
  syncSongShift();
  if (!settings) return;
  const art = nowPlaying.playing ? nowPlaying.art : '';

  const showTrack = previewShowsTrack();
  const card = $('previewTrack');
  card.classList.toggle('is-visible', showTrack);
  for (const entry of TRACK_STYLES) {
    card.classList.toggle('track--' + entry.id, entry.id === settings.trackStyle);
  }
  sizePreviewCard();
  $('previewArt').toggleAttribute('hidden', !art);
  if (art && $('previewArt').src !== art) $('previewArt').src = art;

  const field = settings.artBackdrop && art;
  $('previewArtfield').classList.toggle('is-visible', !!field);
  $('previewArtfield').style.backgroundImage = field ? 'url("' + art + '")' : '';

  setStageCover(art);

  $('previewTitle').textContent = nowPlaying.playing ? nowPlaying.title || nowPlaying.app || '' : '';
  $('previewArtist').textContent = nowPlaying.playing ? nowPlaying.artist || nowPlaying.album || '' : '';
}

window.pulse.onNowPlaying((state) => {
  nowPlaying = state || { playing: false };
  applyNowPlaying();
});

/* ------------------------------------------------------------------ updates */

function describeUpdate(state) {
  switch (state.status) {
    case 'checking': return 'Checking for updates…';
    case 'available': return `Bars ${state.version} is available. You have ${info.version}.`;
    case 'downloading': return `Downloading Bars ${state.version}… ${state.percent}%`;
    case 'ready': return `Installing Bars ${state.version}…`;
    case 'latest': return `You're up to date (${info.version}).`;
    case 'error': return "Couldn't check for updates. Bars will try again later.";
    case 'unavailable': return state.message;
    default: return `Version ${info.version}`;
  }
}

function applyUpdate(state) {
  if (!state) return;
  const available = state.status === 'available';
  const busy = state.status === 'checking' || state.status === 'downloading' || state.status === 'ready';
  $('updateStatus').textContent = describeUpdate(state);
  $('updateInstall').hidden = !available;
  $('updateCheck').hidden = available || state.status === 'unavailable';
  $('updateCheck').disabled = busy;
  $('updatePill').hidden = !available || state.skipped;
  $('updatePillText').textContent = `Update to ${state.version}`;
}

$('updateCheck').addEventListener('click', () => window.pulse.checkForUpdate());
$('updateInstall').addEventListener('click', () => window.pulse.installUpdate());
$('updatePill').addEventListener('click', () => window.pulse.installUpdate());
window.pulse.onUpdate(applyUpdate);


/* ------------------------------------------------------------------- wiring */

window.pulse.onSettingsChanged((next) => applySettings(next));

// Double-clicking the desktop clock opens straight onto its panel.
window.pulse.onNavigate((section) => showPanel(section));

// Closing the window drops the shared audio subscription; reopening restores it.
window.pulse.onDashboardVisibility((shown) => {
  visible = shown;
  if (shown) {
    if (!$('audio').hidden) refreshApps();
    startAudio(settings ? settings.source : 'auto');
    window.pulse.watchNowPlaying().then((state) => {
      nowPlaying = state || { playing: false };
      applyNowPlaying();
    });
  }
  else {
    audioReady = false;
    engine.stop();
  }
});

(async () => {
  info = await window.pulse.getAppInfo();
  $('version').textContent = info.version;
  $('systemSummary').textContent = `Bars ${info.version}`;
  if (info.maxSize) {
    $('customWidth').max = String(info.maxSize.width);
    $('customHeight').max = String(info.maxSize.height);
  }
  if (info.resolvedSize) resolved = info.resolvedSize;
  $('hotkey').textContent = info.hotkey;

  buildStyleTiles();
  buildCards($('layers'), LAYERS, 'layer');
  buildSizes();
  buildAppModes();
  buildSources();
  buildSegments($('trackStyle'), TRACK_STYLES, 'trackStyle');
  buildSegments(
    $('frameRate'),
    [24, 30, 60, 0].map((f) => ({ id: f, label: f === 0 ? 'Unlimited' : f + ' fps' })),
    'frameRate',
  );
  buildSegments($('saverTimeout'), SAVER_TIMEOUTS.map((m) => ({ id: m, label: m + ' min' })), 'saverTimeout');
  buildSegments(
    $('saverStyle'),
    [
      { id: 'shuffle', label: 'Shuffle scenes' },
      { id: 'follow', label: 'Same as widget' },
      ...STYLES,
    ],
    'saverStyle',
  );
  buildSegments($('stageStyle'), [{ id: 'follow', label: 'Same as widget' }, ...STYLES], 'stageStyle');
  buildStageSwatches();
  buildSceneTiles();
  buildStageTiles();
  buildSaverSwatches();
  buildClockTiles();
  buildClockFonts();
  buildSegments($('clockColorMode'), [
    { id: 'solid', label: 'Solid' },
    { id: 'gradient', label: 'Gradient' },
    { id: 'widget', label: 'Match the visualizer' },
  ], 'clockColorMode');
  buildSegments($('clockDateStyle'), [
    { id: 'long', label: 'Monday, September 21' },
    { id: 'short', label: 'Mon, Sep 21' },
  ], 'clockDateStyle');
  buildSegments($('clockAlign'), [
    { id: 'left', label: 'Left' },
    { id: 'center', label: 'Centre' },
    { id: 'right', label: 'Right' },
  ], 'clockAlign');
  buildSegments($('clockLayer'), [
    { id: 'desktop', label: 'On the desktop' },
    { id: 'top', label: 'Always on top' },
  ], 'clockLayer');

  buildLyricsPreviews();
  buildSegments($('lyricsFont'), CLOCK_FONTS, 'lyricsFont');
  for (const button of $('lyricsFont').children) {
    const font = CLOCK_FONTS.find((f) => f.id === button.dataset.value);
    button.style.fontFamily = font.family;
    if (font.stretch) button.style.fontStretch = font.stretch;
  }
  buildSegments($('lyricsCase'), [
    { id: 'normal', label: 'As written' },
    { id: 'upper', label: 'ALL CAPS' },
    { id: 'lower', label: 'all lowercase' },
  ], 'lyricsCase');
  buildSegments($('lyricsColorMode'), [
    { id: 'solid', label: 'Solid' },
    { id: 'gradient', label: 'Gradient' },
    { id: 'art', label: 'Album colours' },
    { id: 'widget', label: 'Match the visualizer' },
  ], 'lyricsColorMode');
  buildSegments($('lyricsAlign'), [
    { id: 'left', label: 'Left' },
    { id: 'center', label: 'Centre' },
    { id: 'right', label: 'Right' },
  ], 'lyricsAlign');
  buildSegments($('lyricsLayer'), [
    { id: 'desktop', label: 'On the desktop' },
    { id: 'top', label: 'Always on top' },
  ], 'lyricsLayer');

  buildSwatches();
  buildWidgetGrid();
  applyUpdate(await window.pulse.getUpdate());
  applySettings(await window.pulse.getSettings());

  nowPlaying = (await window.pulse.watchNowPlaying()) || { playing: false };
  applyNowPlaying();
})();

