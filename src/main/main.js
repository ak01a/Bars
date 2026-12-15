'use strict';

const fs = require('fs');
const path = require('path');
const {
  app, BrowserWindow, ipcMain, screen, desktopCapturer,
  globalShortcut, shell, session, dialog, nativeImage, net, clipboard, Menu,
} = require('electron');

// An installed copy has no developer mode and no DevTools: they only help
// someone poke at it. Stripped before any module reads the flags.
if (app.isPackaged) {
  process.argv = process.argv.filter((arg) => arg !== '--dev' && arg !== '--pulse-dev');
  app.on('web-contents-created', (_e, contents) => {
    contents.on('devtools-opened', () => contents.closeDevTools());
  });
}

app.setName('Bars');
app.setPath('userData', path.join(app.getPath('appData'), 'BarsDesktop'));
const settings = require('./settings');
const island = require('./island');
const win32 = require('./win32');
const { buildTray, destroyTray, refreshTray, setAudioDevices } = require('./tray');
const loopback = require('./loopback');
const nowplaying = require('./nowplaying');
const artwork = require('./artwork');
const screensaver = require('./screensaver');
const lyrics = require('./lyrics');
const lyricsOffline = require('./lyrics-offline');
const { createSceneSet } = require('./scene-window');
const { createBoxWidget } = require('./box-widget');
const widgetHost = require('./widget-host');
const stats = require('./stats');
const weather = require('./weather');
const sysmon = require('./sysmon');
const disks = require('./disks');
const gaming = require('./gaming');
const profiles = require('./profiles');
const share = require('./share');
const deskWallpaper = require('./desk-wallpaper');
const { PLACEABLE } = require('../shared/presets');
const { clampToDisplays, snapToEdges, setChildBounds } = require('./geometry');

// Full-screen pieces, one window per monitor. The first three are moving
// wallpapers behind the icons, and only one of those runs at a time.
const environments = createSceneSet({ key: 'env', page: 'env/index.html', title: 'Bars Environment', mode: 'desktop' });
const livingWallpaper = createSceneSet({ key: 'wallpaper', page: 'wallpaper/index.html', title: 'Bars Wallpaper', mode: 'desktop' });
const span = createSceneSet({ key: 'span', page: 'span/index.html', title: 'Bars Span', mode: 'desktop' });
const screenGlow = createSceneSet({ key: 'glow', page: 'glow/index.html', title: 'Bars Glow', mode: 'overlay' });
const backdrop = createSceneSet({ key: 'backdrop', page: 'backdrop/index.html', title: 'Bars Backdrop', mode: 'desktop' });
const cursorTrail = createSceneSet({ key: 'trail', page: 'trail/index.html', title: 'Bars Trail', mode: 'overlay' });
// Ribbons of light over the wallpaper (not instead of it). Its windows are
// strips, only as tall as the band of ribbons: a see-through window is
// redrawn whole, and a full screen of one costs more than everything else.
const waves = createSceneSet({
  key: 'waves', page: 'waves/index.html', title: 'Bars Waves', mode: 'desktop', transparent: true, frame: wavesFrame,
});
// Snow over the whole desktop, behind the icons. See-through, so it costs
// what Waves would at full height: its Smoothness setting caps the frames.
const snowfall = createSceneSet({
  key: 'snow', page: 'snow/index.html', title: 'Bars Snow', mode: 'desktop', transparent: true, query: { kind: 'snow' },
});
const DESKTOP_SCENES = [
  ['envEnabled', environments], ['wallpaperEnabled', livingWallpaper], ['spanEnabled', span], ['backdropEnabled', backdrop],
];
const SCENE_SETS = [environments, livingWallpaper, span, screenGlow, backdrop, cursorTrail, waves, snowfall];

// The clock and the lyrics, in the same box as every other widget.
const clock = createBoxWidget({
  prefix: 'clock',
  page: 'clock/index.html',
  title: 'Bars Clock',
  min: { width: 120, height: 60 },
  max: { width: 4000, height: 3000 },
  place: (area) => ({ x: area.x + 64, y: area.y + 56 }),
});
const lyricsWindow = createBoxWidget({
  prefix: 'lyrics',
  page: 'lyrics/index.html',
  title: 'Bars Lyrics',
  min: { width: 200, height: 80 },
  max: { width: 4000, height: 3000 },
  // Centred along the bottom, like subtitles.
  place: (area, size) => ({ x: area.x + (area.width - size.width) / 2, y: area.y + area.height - size.height - 72 }),
});

const fluid = createBoxWidget({
  prefix: 'fluid',
  page: 'fluid/index.html',
  title: 'Bars Fluid',
  min: { width: 180, height: 140 },
  max: { width: 4000, height: 3000 },
  place: (area, size) => ({ x: area.x + 64, y: area.y + area.height - size.height - 96 }),
});

// Visualizers in a box, all on one page (src/boxviz) told which one by ?kind=.
const boxVisualizers = [
  { kind: 'orb', title: 'Bars Orb', place: (area, size) => ({ x: area.x + area.width - size.width - 80, y: area.y + area.height * 0.3 }) },
  { kind: 'vinyl', title: 'Bars Vinyl', place: (area, size) => ({ x: area.x + area.width - size.width - 80, y: area.y + area.height - size.height - 96 }) },
  { kind: 'waterfall', title: 'Bars Waterfall', place: (area, size) => ({ x: area.x + (area.width - size.width) / 2, y: area.y + area.height - size.height - 96 }) },
  { kind: 'scope', title: 'Bars Scope', place: (area, size) => ({ x: area.x + 80, y: area.y + area.height * 0.3 }) },
  { kind: 'particles', title: 'Bars Particles', place: (area, size) => ({ x: area.x + (area.width - size.width) / 2, y: area.y + area.height * 0.2 }) },
  { kind: 'terrain', title: 'Bars Terrain', place: (area, size) => ({ x: area.x + (area.width - size.width) / 2, y: area.y + area.height - size.height - 96 }) },
  { kind: 'meters', title: 'Bars Meters', place: (area, size) => ({ x: area.x + 80, y: area.y + area.height - size.height - 96 }) },
  { kind: 'cymatics', title: 'Bars Cymatics', place: (area, size) => ({ x: area.x + area.width - size.width - 80, y: area.y + (area.height - size.height) / 2 }) },
].map(({ kind, title, place }) => createBoxWidget({
  prefix: kind,
  page: 'boxviz/index.html',
  query: { kind },
  title,
  min: { width: 160, height: 120 },
  max: { width: 4000, height: 3000 },
  place,
}));

// Information widgets, all on one page (src/info) told which by ?kind=.
const infoWidgets = [
  { kind: 'player', title: 'Bars Now Playing', min: { width: 240, height: 90 }, place: (area, size) => ({ x: area.x + 64, y: area.y + area.height - size.height - 96 }) },
  { kind: 'nowtext', title: 'Bars Now Playing Text', min: { width: 160, height: 50 }, place: (area, size) => ({ x: area.x + 64, y: area.y + area.height - size.height - 260 }) },
  { kind: 'stats', title: 'Bars Stats', min: { width: 220, height: 160 }, place: (area, size) => ({ x: area.x + area.width - size.width - 80, y: area.y + 80 }) },
  { kind: 'calendar', title: 'Bars Calendar', min: { width: 200, height: 200 }, place: (area, size) => ({ x: area.x + area.width - size.width - 80, y: area.y + area.height * 0.4 }) },
  { kind: 'worldtime', title: 'Bars World clock', min: { width: 200, height: 200 }, place: (area, size) => ({ x: area.x + area.width - size.width - 80, y: area.y + area.height * 0.6 }) },
  { kind: 'daymeter', title: 'Bars Day progress', min: { width: 200, height: 200 }, place: (area, size) => ({ x: area.x + area.width - size.width - 80, y: area.y + area.height * 0.2 }) },
  { kind: 'weather', title: 'Bars Weather', min: { width: 220, height: 120 }, place: (area, size) => ({ x: area.x + 80, y: area.y + 80 }) },
  { kind: 'monitor', title: 'Bars System Monitor', min: { width: 200, height: 90 }, place: (area, size) => ({ x: area.x + 80, y: area.y + area.height * 0.4 }) },
  { kind: 'disk', title: 'Bars Disk Space', min: { width: 200, height: 80 }, place: (area, size) => ({ x: area.x + area.width - size.width - 80, y: area.y + area.height - size.height - 120 }) },
].map(({ kind, title, min, place }) => createBoxWidget({
  prefix: kind,
  page: 'info/index.html',
  query: { kind },
  title,
  min,
  max: { width: 2400, height: 1600 },
  place,
}));

// Still in the lab (see UNRELEASED): one page, src/lab, told which by ?kind=.
const labWidgets = [
  { kind: 'murmur', title: 'Bars Murmuration', min: { width: 300, height: 200 }, place: (area, size) => ({ x: area.x + (area.width - size.width) / 2, y: area.y + 60 }) },

  { kind: 'cassette', title: 'Bars Cassette', min: { width: 200, height: 130 }, place: (area, size) => ({ x: area.x + area.width - size.width - 80, y: area.y + area.height - size.height - 80 }) },
  { kind: 'neon', title: 'Bars Neon Sign', min: { width: 220, height: 110 }, place: (area, size) => ({ x: area.x + (area.width - size.width) / 2, y: area.y + 80 }) },
  { kind: 'cd', title: 'Bars CD Player', min: { width: 180, height: 160 }, place: (area, size) => ({ x: area.x + area.width - size.width - 120, y: area.y + area.height - size.height - 120 }) },

  { kind: 'starwarp', title: 'Bars Starfield Warp', min: { width: 180, height: 140 }, place: (area, size) => ({ x: area.x + (area.width - size.width) / 2, y: area.y + (area.height - size.height) / 2 }) },
  { kind: 'hexpulse', title: 'Bars Hex Pulse', min: { width: 180, height: 140 }, place: (area, size) => ({ x: area.x + area.width - size.width - 80, y: area.y + 80 }) },
  { kind: 'glitch', title: 'Bars Glitch Box', min: { width: 160, height: 140 }, place: (area, size) => ({ x: area.x + 80, y: area.y + 80 }) },
  { kind: 'constellation', title: 'Bars Constellations', min: { width: 240, height: 160 }, place: (area, size) => ({ x: area.x + (area.width - size.width) / 2, y: area.y + 40 }) },
].map(({ kind, title, min, place }) => createBoxWidget({
  prefix: kind,
  page: 'lab/index.html',
  query: { kind },
  title,
  min,
  max: { width: 6000, height: 4000 },
  place,
}));

/**
 * Widgets on the desktop right now that can be stacked, as { id, hwnd, layer }:
 * the visualizer and every widget in a box. Ones floating in full screen are
 * left out; full screen has its own stacking.
 */
function stackables() {
  const config = settings.load();
  const list = [];
  if (widget && !widget.isDestroyed() && hwnd && config.visualizerEnabled && widget.isVisible()) {
    list.push({ id: 'visualizer', hwnd, layer: config.layer });
  }
  for (const box of [clock, lyricsWindow, fluid, ...boxVisualizers, ...infoWidgets, ...labWidgets]) {
    const win = box.window();
    if (!win || box.isOnStage() || !config[`${box.prefix}Enabled`]) continue;
    list.push({ id: box.prefix, hwnd: win32.toHwnd(win.getNativeWindowHandle()), layer: config[`${box.prefix}Layer`] });
  }
  return list;
}

/**
 * Keep the widgets in the order the user set on the Widgets home
 * (widgetOrder), within each layer. Cheap when nothing moved: it only walks
 * the z-order to check, and restacks when that's wrong.
 */
function keepStackOrder() {
  try {
    const order = settings.load().widgetOrder || [];
    const rank = (id) => order.indexOf(id);  // -1, not listed: in front
    const all = stackables();
    for (const layer of ['desktop', 'top']) {
      // Mid-game the top ones have stepped aside; restacking would lift them over the game.
      if (layer === 'top' && gaming.state().pause) continue;
      let group = all.filter((entry) => entry.layer === layer);
      // Desktop widgets must share a parent to be stacked against each other.
      if (layer === 'desktop') {
        const parent = win32.desktopHost();
        group = group.filter((entry) => win32.getParent(entry.hwnd) === parent);
      }
      if (group.length < 2) continue;
      const hwnds = group.sort((a, b) => rank(a.id) - rank(b.id)).map((entry) => entry.hwnd);
      if (!win32.inStackOrder(hwnds)) win32.stackInOrder(hwnds, layer === 'top');
    }
  } catch (error) {
    console.warn('[stack]', error.message);
  }
}

/** Every widget in a box, by settings prefix: the ones full screen and the presets can place. */
function placeableBoxes() {
  const all = [clock, lyricsWindow, fluid, ...boxVisualizers, ...infoWidgets, ...labWidgets];
  return PLACEABLE.map((prefix) => all.find((box) => box.prefix === prefix)).filter(Boolean);
}

/* ------------------------------------------------- when the music stops */

// Listening to the media session only while some widget dims or hides when
// the music stops (its Fine-tune section), so nobody else pays for it.
let idleUnlisten = null;
let idlePoll = null;
let idlePlaying = null;

function isPlaying(state) {
  return !!state?.playing && (!state.status || state.status === 'Playing');
}

/**
 * Music is playing if Windows' media controls say so, or if sound is coming
 * through the audio stream: games, Discord and some players never tell the
 * media controls anything.
 */
function tellIdle() {
  const playing = isPlaying(nowplaying.peek()) || loopback.heardWithin(2500);
  idlePlaying = playing;
  // Told every time, not only on a change: a widget turned on meanwhile has to hear it too.
  for (const box of placeableBoxes()) box.setPlaying(playing);
}

function syncIdleWatch() {
  const config = settings.load();
  const wanted = PLACEABLE.some((prefix) => config[prefix + 'Idle'] === 'dim' || config[prefix + 'Idle'] === 'hide');
  if (wanted && !idleUnlisten) {
    idleUnlisten = nowplaying.listen(tellIdle);
    idlePoll = setInterval(tellIdle, 1000);
    idlePlaying = null;
    tellIdle();
  } else if (!wanted && idleUnlisten) {
    idleUnlisten();
    idleUnlisten = null;
    clearInterval(idlePoll);
    idlePoll = null;
    idlePlaying = null;
    for (const box of placeableBoxes()) box.setPlaying(true);
  }
}

/**
 * Settings that only change how a widget looks, back to how it came: all of
 * its own keys except whether it is on, where it is, its size and its lock.
 */
// Also kept: things people made or looked up, not looks (lyric timings, the
// weather's place and units, a honeycomb pattern drawn by hand).
const KEEP_ON_RESET = ['Enabled', 'Stage', 'X', 'Y', 'Width', 'Height', 'Layer', 'Locked', 'Offset', 'SongOffsets', 'Units', 'Place', 'Pattern'];
function lookDefaults(prefix) {
  const out = {};
  for (const [name, value] of Object.entries(settings.DEFAULTS)) {
    if (!name.startsWith(prefix)) continue;
    const rest = name.slice(prefix.length);
    // A capital next: this widget's own key, not one that only starts the same.
    if (!/^[A-Z]/.test(rest) || KEEP_ON_RESET.includes(rest)) continue;
    out[name] = JSON.parse(JSON.stringify(value));
  }
  return out;
}

/** Every window that renders from the settings or reacts to effects. */
function featureWindows() {
  return [
    ...environments.windows(),
    ...livingWallpaper.windows(),
    ...span.windows(),
    ...screenGlow.windows(),
    ...backdrop.windows(),
    ...cursorTrail.windows(),
    ...waves.windows(),
    ...snowfall.windows(),
    fluid.window(),
    ...boxVisualizers.map((box) => box.window()),
    ...infoWidgets.map((box) => box.window()),
    ...labWidgets.map((box) => box.window()),
  ].filter(Boolean);
}

let widget = null;
let dashboard = null;
let quitting = false;
let saverWindows = [];
let stageWindow = null;
// The display full screen is open on (its bounds), while it is.
let stageArea = null;

// Launched by the .scr stub: show only the screen saver, no widget, no tray.
const SCREEN_SAVER_MODE = process.argv.includes('--screensaver');
const DEV = process.argv.includes('--dev');

// Renderers get their own argv, so dev-ness has to be handed to them.
const DEV_ARGS = DEV ? ['--pulse-dev'] : [];
widgetHost.setDevArgs(DEV_ARGS);
let hwnd = 0;
let desktopParent = 0;
let reattachTimer = null;
let coverTimer = null;
let covered = false;
let drag = null;

// Transparent, GPU-composited windows behave better on Windows with this on.
app.commandLine.appendSwitch('enable-transparent-visuals');
app.commandLine.appendSwitch('enable-low-end-device-mode');
app.commandLine.appendSwitch('js-flags', '--optimize-for-size');

/* ------------------------------------------------------------------ geometry */

/**
 * Resolve the configured size. Presets are fixed, 'banner' spans the display
 * the widget currently sits on, and 'custom' is whatever it was dragged to.
 */
function homeDisplay() {
  const config = settings.load();
  if (config.x === null || config.y === null) return screen.getPrimaryDisplay();
  return screen.getDisplayMatching({ x: config.x, y: config.y, width: 200, height: 120 });
}

function widgetSize() {
  const config = settings.load();

  if (config.size === 'custom') {
    return settings.clampSize(config.customWidth, config.customHeight);
  }

  if (config.size === 'banner') {
    const area = homeDisplay().workArea;
    return settings.clampSize(area.width, Math.round(Math.min(280, area.height * 0.26)));
  }

  return settings.dimensions(config.size);
}

/** First-run placement: inset from the top-right of the primary display. */
function defaultPosition(width, height) {
  const area = screen.getPrimaryDisplay().workArea;
  return {
    x: Math.round(area.x + area.width - width - 48),
    y: Math.round(area.y + 64),
  };
}

/**
 * Apply the stored position and size. While parented into the wallpaper layer
 * we position with raw Win32 in parent-relative coordinates, because Electron
 * still believes the window is top-level.
 */
function applyBounds() {
  if (!widget || widget.isDestroyed()) return;
  const config = settings.load();
  const { width, height } = widgetSize();

  if (config.x === null || config.y === null) {
    Object.assign(config, defaultPosition(width, height));
  }
  if (config.size === 'banner') {
    // A banner is meant to span its display, so pin it to that edge rather
    // than letting the generic clamp drag it toward a neighbouring monitor.
    const area = homeDisplay().workArea;
    config.x = area.x;
    config.y = Math.round(Math.min(Math.max(config.y, area.y), area.y + area.height - height));
  } else {
    const clamped = clampToDisplays(config.x, config.y, width, height);
    config.x = clamped.x;
    config.y = clamped.y;
  }

  if (desktopParent) {
    setChildBounds(widget, hwnd, { x: config.x, y: config.y, width, height });
  } else {
    widget.setBounds({ x: config.x, y: config.y, width, height });
  }
}

/* --------------------------------------------------------------- layer modes */

/**
 * `desktop` glues the widget to the wallpaper, `top` floats it above
 * everything, `normal` leaves it in the regular window stack.
 */
function applyLayer() {
  if (!widget || widget.isDestroyed()) return;
  const mode = settings.load().layer;

  if (reattachTimer) {
    clearInterval(reattachTimer);
    reattachTimer = null;
  }

  if (mode !== 'desktop' && desktopParent) {
    win32.detachFromDesktop(hwnd);
    desktopParent = 0;
  }

  if (mode === 'desktop') {
    widget.setAlwaysOnTop(false);
    desktopParent = win32.attachToDesktop(hwnd);
    if (!desktopParent) {
      // The shell is not cooperating (rare). Degrade to a bottom-most window so
      // the widget stays usable rather than failing outright.
      console.warn('[layer] wallpaper layer unavailable, falling back to bottom-most');
      win32.sendToBottom(hwnd);
    }
    win32.setNoActivate(hwnd, true);
    // Explorer restarts and wallpaper changes destroy WorkerW; re-attach.
    reattachTimer = setInterval(() => {
      if (!widget || widget.isDestroyed()) return;
      if (settings.load().layer !== 'desktop') return;
      if (desktopParent && win32.isOnDesktop(hwnd)) {
        if (!win32.isAboveIcons(hwnd)) win32.raiseOnDesktop(hwnd);
        return;
      }
      desktopParent = win32.attachToDesktop(hwnd);
      if (desktopParent) applyBounds();
    }, 1000);
  } else if (mode === 'top' && gaming.state().pause) {
    // A full-screen game is being played: out of its way until it ends
    // (gamingChanged calls this again then).
    win32.setNoActivate(hwnd, true);
    widget.setAlwaysOnTop(false);
    win32.sendToBottom(hwnd);
  } else if (mode === 'top') {
    win32.setNoActivate(hwnd, true);
    widget.setAlwaysOnTop(true, 'screen-saver');
    // Windows sometimes stacks ordinary windows over it anyway; put it back.
    reattachTimer = setInterval(() => {
      if (!widget || widget.isDestroyed() || settings.load().layer !== 'top') return;
      if (gaming.state().pause) return;
      if (win32.isBuriedTopMost(hwnd)) win32.sendToTopMost(hwnd);
    }, 1000);
  } else {
    win32.setNoActivate(hwnd, false);
    widget.setAlwaysOnTop(false);
    win32.clearTopMost(hwnd);
  }

  win32.makeToolWindow(hwnd);
  // Locked: clicks go through to what is under it, desktop icons included.
  win32.setClickThrough(hwnd, !!settings.load().locked);
  // Turned off, it stays hidden: this also runs when the window is made again
  // (the widget process restarted), when the layer changes, and after a reveal.
  if (settings.load().visualizerEnabled !== false) win32.show(hwnd);
  else if (widget.isVisible()) widget.hide();
  applyBounds();
  if (process.argv.includes('--dev')) {
    console.log(`[layer] mode=${mode} hwnd=${hwnd} parent=${win32.getParent(hwnd)} target=${desktopParent}`);
  }
  refreshTray();
  broadcastSettings();
}

/** Bring the widget somewhere the user can definitely see it. */
function revealWidget() {
  if (!widget || widget.isDestroyed()) return;
  if (!widget.isVisible()) widget.showInactive();

  if (settings.load().layer === 'desktop') {
    // It cannot be raised above apps while it lives on the wallpaper, so hop to
    // the top-most layer briefly and let the user see where it sits.
    win32.detachFromDesktop(hwnd);
    desktopParent = 0;
    widget.setAlwaysOnTop(true, 'screen-saver');
    applyBounds();
    setTimeout(() => {
      if (widget && !widget.isDestroyed() && settings.load().layer === 'desktop') applyLayer();
    }, 2500);
  } else {
    win32.show(hwnd);
  }
}

/* ------------------------------------------------------------- idle savings */

/**
 * A widget on the wallpaper is hidden whenever anything is maximised over it,
 * which is most of the time. Rendering then costs a full core for pixels that
 * cannot be seen, so the renderer is told to stop until it is uncovered.
 */
function watchCoverage() {
  if (coverTimer) clearInterval(coverTimer);

  coverTimer = setInterval(() => {
    if (!widget || widget.isDestroyed() || !hwnd) return;

    const config = settings.load();
    const eligible = config.pauseWhenCovered && config.layer === 'desktop' && widget.isVisible();
    // isCovered reports the class name of whatever is on top, which is worth
    // seeing in the log when this misbehaves.
    const by = eligible ? win32.isCovered(hwnd, win32.windowRect(hwnd)) : false;
    const next = !!by;

    if (next === covered) return;
    covered = next;
    widget.webContents.send('widget:covered', covered);
    if (DEV) {
      console.log(covered ? '[cover] paused, hidden behind ' + by : '[cover] resumed, visible again');
    }
  }, 700);
}

/* -------------------------------------------------------------------- window */

let widgetOpening = false;

/** The visualizer widget, in the shared widget process (widget-host.js). */
async function createWidget() {
  if (settings.load().visualizerEnabled === false) return;
  if ((widget && !widget.isDestroyed()) || widgetOpening) return;
  const { width, height } = widgetSize();

  widgetOpening = true;
  const opened = await widgetHost.openWidgetWindow({
    width,
    height,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    acceptFirstMouse: true,
    roundedCorners: false,
    title: 'Bars',
    icon: path.join(__dirname, '..', '..', 'assets', 'icon.png'),
  }, path.join(__dirname, '..', 'renderer', 'index.html'));
  widgetOpening = false;
  if (!opened) return;
  widget = opened;

  widget.setMenu(null);
  widget.setOpacity(settings.load().opacity);

  widget.once('ready-to-show', () => {
    hwnd = win32.toHwnd(widget.getNativeWindowHandle());
    if (settings.load().visualizerEnabled !== false) widget.showInactive();
    applyLayer();
    watchCoverage();
  });

  const mine = widget;
  widget.on('closed', () => {
    if (widget === mine) widget = null;
  });

  widget.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  if (process.argv.includes('--dev')) {
    // Mirror renderer logs into the terminal so `npm run dev` shows everything.
    widget.webContents.on('console-message', (_e, level, message, line, source) => {
      console.log(`[renderer] ${message}  (${source}:${line})`);
    });
    if (!process.argv.includes('--no-devtools')) {
      widget.webContents.openDevTools({ mode: 'detach' });
    }
  }
}

/* -------------------------------------------------------------- screen saver */

/**
 * Cover every display. Each monitor gets its own window so the visualizer fills
 * the screen it is on rather than being stretched across the whole desktop.
 */
function openScreenSaver() {
  if (saverWindows.length) return;

  for (const display of screen.getAllDisplays()) {
    const window = new BrowserWindow({
      x: display.bounds.x,
      y: display.bounds.y,
      width: display.bounds.width,
      height: display.bounds.height,
      show: false,
      frame: false,
      fullscreen: true,
      skipTaskbar: true,
      backgroundColor: '#000000',
      title: 'Bars Screen Saver',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
      additionalArguments: DEV_ARGS,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
      },
    });

    window.setMenu(null);
    window.setAlwaysOnTop(true, 'screen-saver');
    window.loadFile(path.join(__dirname, '..', 'saver', 'index.html'));
    window.once('ready-to-show', () => {
      window.show();
      window.focus();
    });

    if (process.argv.includes('--dev')) {
      window.webContents.on('console-message', (_e, _l, message, line, source) => {
        console.log(`[saver] ${message}  (${source}:${line})`);
      });
    }

    saverWindows.push(window);
  }
}

/** Tear the saver down; in dedicated saver mode that ends the process too. */
function closeScreenSaver() {
  const windows = saverWindows;
  saverWindows = [];
  for (const window of windows) {
    if (!window.isDestroyed()) {
      loopback.close(window.webContents);
      nowplaying.unwatch(window.webContents);
      window.destroy();
    }
  }
  if (SCREEN_SAVER_MODE) app.quit();
}

/* ---------------------------------------------------------------- fullscreen */

/**
 * The visualizer full screen over the current track's cover art, with media
 * controls: a "now playing" layer for Spotify or whatever else is playing.
 *
 * Unlike the screen saver it is interactive and stays until closed (Esc, the
 * close button or Ctrl+Alt+F), and it opens on the display the cursor is on.
 */
function openStage() {
  if (stageWindow && !stageWindow.isDestroyed()) {
    stageWindow.show();
    stageWindow.focus();
    return;
  }

  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const window = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    show: false,
    frame: false,
    fullscreen: true,
    backgroundColor: '#000000',
    title: 'Bars',
    icon: path.join(__dirname, '..', '..', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      additionalArguments: DEV_ARGS,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });

  window.setMenu(null);
  window.loadFile(path.join(__dirname, '..', 'stage', 'index.html'));
  window.once('ready-to-show', () => {
    window.show();
    window.focus();
    // Its widgets come over once it is up, so they land above it.
    stageArea = { ...display.bounds };
    for (const box of placeableBoxes()) box.setStage(stageArea);
    refreshFeeds();
  });

  // Above the desktop widgets while in use, with its own widgets above it;
  // Alt-Tab to another app and all of it steps back like a normal window.
  window.on('focus', () => {
    window.setAlwaysOnTop(true, 'screen-saver');
    for (const box of placeableBoxes()) box.raise(true);
  });
  window.on('blur', () => {
    window.setAlwaysOnTop(false);
    for (const box of placeableBoxes()) box.raise(false);
  });
  window.on('closed', () => {
    if (stageWindow === window) stageWindow = null;
    leaveStage();
  });

  if (DEV) {
    window.webContents.on('console-message', (_e, _l, message, line, source) => {
      console.log(`[stage] ${message}  (${source}:${line})`);
    });
  }

  stageWindow = window;
}

/** Send full screen's widgets back to the desktop, or away if they were only there. */
function leaveStage() {
  if (!stageArea) return;
  stageArea = null;
  for (const box of placeableBoxes()) box.setStage(null);
  refreshFeeds();
}

function closeStage() {
  const window = stageWindow;
  stageWindow = null;
  leaveStage();
  if (window && !window.isDestroyed()) {
    loopback.close(window.webContents);
    nowplaying.unwatch(window.webContents);
    window.destroy();
  }
}

function toggleStage() {
  if (stageWindow && !stageWindow.isDestroyed()) closeStage();
  else openStage();
}

/**
 * Whether a widget's data should be gathered: it is on the desktop, or it is
 * in full screen while that is open.
 */
function widgetShown(prefix) {
  const config = settings.load();
  if (config[`${prefix}Enabled`]) return true;
  const box = placeableBoxes().find((b) => b.prefix === prefix);
  return !!stageArea && !!box && box.wantedOnStage(config);
}

/** Start or stop the stats, weather and system readings to match. */
function refreshFeeds() {
  stats.setActive(widgetShown('stats'));
  weather.setActive(widgetShown('weather'), weatherSettings);
  sysmon.setActive(widgetShown('monitor'));
  disks.setActive(widgetShown('disk'));
}

/* ---------------------------------------------------------------- dashboard */

/**
 * The settings window is a normal app window: it can be closed and reopened
 * freely while the widget keeps running on the desktop behind it.
 */
function openDashboard() {
  if (dashboard && !dashboard.isDestroyed()) {
    if (dashboard.isMinimized()) dashboard.restore();
    dashboard.show();
    dashboard.focus();
    return dashboard;
  }

  // Opens on the display the cursor is on, shrunk to fit it: a 1366×768
  // laptop at 125% leaves under 580px above the taskbar.
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width = Math.min(1020, area.width);
  const height = Math.min(700, area.height);
  dashboard = new BrowserWindow({
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    width,
    height,
    minWidth: Math.min(900, area.width),
    minHeight: Math.min(620, area.height),
    show: false,
    frame: false,
    resizable: true,
    backgroundColor: '#0a0a0f',
    roundedCorners: true,
    title: 'Bars',
    icon: path.join(__dirname, '..', '..', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      additionalArguments: DEV_ARGS,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });

  dashboard.setMenu(null);
  // Electron has no right-click menu of its own, so without this people

  dashboard.webContents.on('context-menu', (_e, params) => {
    if (!params.isEditable && !params.selectionText) return;
    const flags = params.editFlags;
    const items = params.isEditable
      ? [
        { role: 'cut', label: 'Cut', enabled: flags.canCut },
        { role: 'copy', label: 'Copy', enabled: flags.canCopy },
        { role: 'paste', label: 'Paste', enabled: flags.canPaste },
        { type: 'separator' },
        { role: 'selectAll', label: 'Select all', enabled: flags.canSelectAll },
      ]
      : [{ role: 'copy', label: 'Copy', enabled: flags.canCopy }];
    Menu.buildFromTemplate(items).popup({ window: dashboard });
  });
  dashboard.loadFile(path.join(__dirname, '..', 'dashboard', 'index.html'));
  dashboard.once('ready-to-show', () => { dashboard.maximize(); dashboard.show(); });

  // Only keep a renderer while the dashboard is open.
  const panel = dashboard;
  panel.on('minimize', () => {
    loopback.close(panel.webContents);
    nowplaying.unwatch(panel.webContents);
    panel.webContents.send('dashboard:visibility', false);
  });
  panel.on('restore', () => panel.webContents.send('dashboard:visibility', true));
  panel.on('close', () => {
    loopback.close(panel.webContents);
    nowplaying.unwatch(panel.webContents);
  });

  dashboard.on('closed', () => {
    dashboard = null;
  });

  dashboard.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  if (process.argv.includes('--dev')) {
    dashboard.webContents.on('console-message', (_e, _level, message, line, source) => {
      console.log(`[dashboard] ${message}  (${source}:${line})`);
    });
  }

  return dashboard;
}

/** Open the dashboard, optionally straight onto one panel (e.g. 'clock'). */
// A shared layout from a double-clicked file, until Profiles → Share with friends asks for it.
let pendingLayout = null;

/** Open Profiles → Share with friends on a .weyvlayout named in argv. True if there was one. */
function openLayoutFile(argv) {
  const text = share.fileFromArgs(argv);
  if (!text) return false;
  pendingLayout = text;
  showDashboard('share');
  return true;
}

function showDashboard(section) {
  const window = openDashboard();
  if (!section) return;
  // A freshly created dashboard is not listening yet; send once it loads.
  if (window.webContents.isLoading()) {
    window.webContents.once('did-finish-load', () => window.webContents.send('dashboard:navigate', section));
  } else {
    window.webContents.send('dashboard:navigate', section);
  }
}

/* ------------------------------------------------------------- audio capture */

/**
 * Routes getDisplayMedia() to WASAPI loopback so the visualizer reacts to
 * whatever the system is playing, with no window picker in the way.
 */
function installLoopbackHandler() {
  session.defaultSession.setDisplayMediaRequestHandler(
    (request, callback) => {
      desktopCapturer
        .getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
        .then((sources) => {
          callback({ video: sources[0], audio: 'loopback' });
        })
        .catch((err) => {
          console.error('[audio] could not enumerate sources:', err.message);
          callback({});
        });
    },
    { useSystemPicker: false },
  );

  // The renderer only ever asks for loopback or the microphone; grant silently.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, done) => {
    done(permission === 'media' || permission === 'audioCapture');
  });
}

/* ------------------------------------------------------------------ features */

/**
 * Screen glow follows the window in use, and steps aside for full-screen
 * apps. Polled, because Windows has no cheap
 * "foreground moved" event.
 */
let foregroundTimer = null;
let lastForeground = '';
let foregroundValue = { frame: null, fullscreen: false, displayId: 0 };

/**
 * A full-screen game started or ended while "Pause when gaming" is on
 * (gaming.js). Drawing is paused in the pages themselves; here, everything
 * that floats above other apps gets out of the game's way, and the helpers
 * that keep running in the background stop until it is over.
 */
function gamingChanged({ pause }) {
  if (widget && !widget.isDestroyed() && settings.load().layer === 'top') applyLayer();
  for (const box of [clock, lyricsWindow, fluid, ...boxVisualizers, ...infoWidgets, ...labWidgets]) box.gamingChanged();
  screenGlow.stepAside(pause);
  cursorTrail.stepAside(pause);
  loopback.setPaused(pause);
  sysmon.setPaused(pause);
}

function watchForeground() {
  const config = settings.load();
  const needed = (config.glowEnabled && (config.glowWindow || !config.glowFullscreen));
  if (!needed) {
    if (foregroundTimer) clearInterval(foregroundTimer);
    foregroundTimer = null;
    lastForeground = '';
    return;
  }
  if (foregroundTimer) return;
  foregroundTimer = setInterval(() => {
    const raw = win32.foregroundFrame();
    // Win32 measures in physical pixels; the pages lay out in DIPs.
    const frame = raw ? { ...screen.screenToDipRect(null, raw), maximized: raw.maximized } : null;
    let fullscreen = false;
    let displayId = 0;
    if (frame) {
      const { bounds, id } = screen.getDisplayMatching(frame);
      displayId = id;
      fullscreen = frame.x <= bounds.x && frame.y <= bounds.y &&
        frame.x + frame.width >= bounds.x + bounds.width && frame.y + frame.height >= bounds.y + bounds.height;
    }
    const value = { frame, fullscreen, displayId };
    const signature = JSON.stringify(value);
    if (signature === lastForeground) return;
    lastForeground = signature;
    foregroundValue = value;
    for (const window of screenGlow.windows()) window.webContents.send('glow:focus', value);
  }, 120);
}

/**
 * The cursor trail can't see the mouse (its windows ignore it), so the
 * position is polled here and sent along, only while the trail is on.
 */
let cursorTimer = null;
let lastCursor = '';

function watchCursor() {
  if (!settings.load().trailEnabled) {
    if (cursorTimer) clearInterval(cursorTimer);
    cursorTimer = null;
    return;
  }
  if (cursorTimer) return;
  cursorTimer = setInterval(() => {
    const point = screen.getCursorScreenPoint();
    const signature = point.x + ',' + point.y;
    if (signature === lastCursor) return;
    lastCursor = signature;
    for (const window of cursorTrail.windows()) window.webContents.send('trail:cursor', point);
  }, 16);
}

/**
 * The strip of a display the Waves cover: the full width, centred on the
 * band's place up the main screen (so it lines up from one monitor to the
 * next), and a little taller than the band so a loud ribbon isn't cut off.
 * The band's height mirrors bandFor in src/waves/scene.js.
 */
function wavesFrame(display) {
  const config = settings.load();
  const { bounds } = display;
  const main = screen.getPrimaryDisplay().bounds;
  const band = Math.min(bounds.height * 0.7, 380 * (config.wavesSize ?? 1));
  const height = Math.min(bounds.height, Math.round(band * 1.15));
  const centre = main.y + main.height * (config.wavesY ?? 0.5);
  const y = Math.round(Math.min(Math.max(centre - height / 2, bounds.y), bounds.y + bounds.height - height));
  return { x: bounds.x, y, width: bounds.width, height };
}

/**
 * The ribbons fade out around any widget that sits over them, so the Waves
 * windows need to know where every widget is, including while one is being
 * dragged. Their boxes are read here, in screen coordinates, only while
 * Waves is on.
 */
let boxTimer = null;
let lastBoxes = '';
let boxValue = [];
const handles = new WeakMap();

function widgetBoxes() {
  const all = [
    [widget, 'visualizer'],
    [clock.window(), 'clock'],
    [lyricsWindow.window(), 'lyrics'],
    [fluid.window(), 'fluid'],
    ...boxVisualizers.map((box) => [box.window(), box.prefix]),
    ...infoWidgets.map((box) => [box.window(), box.prefix]),
    ...labWidgets.map((box) => [box.window(), box.prefix]),
  ];
  const boxes = [];
  for (const [win, kind] of all) {
    if (!win || win.isDestroyed() || !win.isVisible()) continue;
    if (!handles.has(win)) handles.set(win, win32.toHwnd(win.getNativeWindowHandle()));
    const rect = win32.windowRect(handles.get(win));
    if (!rect) continue;
    // Win32 measures in physical pixels; the pages lay out in DIPs.
    const box = screen.screenToDipRect(null, {
      x: rect.left, y: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top,
    });
    boxes.push({ kind, x: box.x, y: box.y, width: box.width, height: box.height });
  }
  return boxes;
}

/** What one Waves window needs: where it is, and the widgets. */
const wavesLayout = (rect) => ({ origin: { x: rect.x, y: rect.y }, boxes: boxValue });

function sendWavesLayout() {
  for (const { win, rect } of waves.layouts()) win.webContents.send('waves:layout', wavesLayout(rect));
}

function watchBoxes() {
  if (!settings.load().wavesEnabled) {
    if (boxTimer) clearInterval(boxTimer);
    boxTimer = null;
    lastBoxes = '';
    return;
  }
  if (boxTimer) return;
  boxTimer = setInterval(() => {
    const boxes = widgetBoxes();
    const signature = JSON.stringify(boxes);
    if (signature === lastBoxes) return;
    lastBoxes = signature;
    boxValue = boxes;
    sendWavesLayout();
  }, 40);
}

/** Send the stats to the stats widget, at most twice a second. */
let statsPending = null;
function statsChanged() {
  if (statsPending) return;
  statsPending = setTimeout(() => {
    statsPending = null;
    const value = stats.summary();
    for (const box of infoWidgets) {
      const window = box.window();
      if (window && box.prefix === 'stats') window.webContents.send('stats:changed', value);
    }
  }, 500);
}

function weatherChanged(value) {
  for (const window of [dashboard, infoWidgets.find((box) => box.prefix === 'weather').window()]) {
    if (window && !window.isDestroyed()) window.webContents.send('weather:changed', value);
  }
}

const weatherSettings = () => ({ place: settings.load().weatherPlace, units: settings.load().weatherUnits });

/** Each new reading of the drives goes to the Disk space widget. */
function disksChanged(value) {
  const window = infoWidgets.find((box) => box.prefix === 'disk').window();
  if (window) window.webContents.send('disk:changed', value);
}

/** Each new reading goes to the System monitor widget. */
function monitorChanged(value) {
  const window = infoWidgets.find((box) => box.prefix === 'monitor').window();
  if (window) window.webContents.send('monitor:changed', value);
}

const WALLPAPER_DIR = () => path.join(app.getPath('userData'), 'wallpapers');
const IMAGE_TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.bmp': 'image/bmp', '.gif': 'image/gif' };

/** Copy the chosen picture into the app's own folder, so moving the original is harmless. */
async function pickWallpaper() {
  const parent = dashboard && !dashboard.isDestroyed() ? dashboard : undefined;
  const result = await dialog.showOpenDialog(parent, {
    title: 'Choose a wallpaper',
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: Object.keys(IMAGE_TYPES).map((ext) => ext.slice(1)) }],
  });
  if (result.canceled || !result.filePaths[0]) return null;
  const source = result.filePaths[0];
  const ext = path.extname(source).toLowerCase();
  if (!IMAGE_TYPES[ext]) return null;
  fs.mkdirSync(WALLPAPER_DIR(), { recursive: true });
  const target = path.join(WALLPAPER_DIR(), `wallpaper-${Date.now()}${ext}`);
  fs.copyFileSync(source, target);
  const previous = settings.load().wallpaperImage;
  patchSettings({ wallpaperImage: target });
  if (previous && previous !== target && path.dirname(previous) === WALLPAPER_DIR()) {
    fs.promises.unlink(previous).catch(() => {});
  }
  return target;
}

/**
 * The picture as a data URL: the pages' CSP only lets them load images that
 * way. With nothing chosen it is the user's current Windows wallpaper, which
 * Explorer keeps a copy of (with no extension, so sniff the type).
 */
function wallpaperImage(thumbnail) {
  let file = settings.load().wallpaperImage;
  if (!file || !fs.existsSync(file)) {
    file = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper');
    if (!fs.existsSync(file)) return null;
  }
  if (thumbnail) {
    const image = nativeImage.createFromBuffer(fs.readFileSync(file));
    // nativeImage reads JPEG and PNG only; anything else goes over whole.
    if (!image.isEmpty()) return image.resize({ width: 640, quality: 'good' }).toDataURL();
  }
  const data = fs.readFileSync(file);
  let type = IMAGE_TYPES[path.extname(file).toLowerCase()];
  if (!type) type = data[0] === 0x89 && data[1] === 0x50 ? 'image/png' : data[0] === 0x42 && data[1] === 0x4d ? 'image/bmp' : 'image/jpeg';
  return `data:${type};base64,${data.toString('base64')}`;
}

function registerFeatureIpc() {

  // Environments report the mood they settled on, for the dashboard to show.
  let mood = null;
  ipcMain.on('env:mood', (_e, value) => {
    mood = value;
    // The other monitors follow the first, so the whole desk is one world.
    for (const window of [dashboard, ...environments.windows()]) {
      if (window && !window.isDestroyed()) window.webContents.send('env:mood', value);
    }
  });
  ipcMain.handle('env:mood', () => mood);

  // One clock for every monitor: a beat heard by any span window starts the
  // same wave everywhere, stamped with the time it started.
  let lastSpanBeat = 0;
  let spanSeq = 0;
  ipcMain.on('span:beat', (_e, strength) => {
    const now = Date.now();
    if (now - lastSpanBeat < 150) return;
    lastSpanBeat = now;
    const pulse = { at: now, strength: Math.min(1, Math.max(0.2, strength || 0.6)), seq: ++spanSeq };
    for (const window of span.windows()) window.webContents.send('span:pulse', pulse);
  });

  // A window that has just opened asks, rather than wait for the focus to move.
  ipcMain.handle('glow:focus', () => foregroundValue);
  ipcMain.handle('waves:layout', (event) => {
    const mine = waves.layouts().find(({ win }) => win.webContents === event.sender);
    boxValue = widgetBoxes();
    return mine ? wavesLayout(mine.rect) : null;
  });

  ipcMain.handle('wallpaper:pick', () => pickWallpaper());
  ipcMain.handle('wallpaper:image', (_e, thumbnail) => wallpaperImage(!!thumbnail));

  ipcMain.handle('stats:get', () => stats.summary());
  ipcMain.handle('stats:reset', () => {
    stats.reset();
    return stats.summary();
  });
  ipcMain.handle('weather:search', (_e, name) => weather.search(name));
  ipcMain.handle('weather:get', (_e, force) => {
    const { place, units } = weatherSettings();
    return weather.forecast(place, units, !!force);
  });
  // Asking keeps the monitor running a few seconds, which is how the
  // dashboard's previews get readings while the widget itself is off.
  ipcMain.handle('monitor:get', () => sysmon.snapshot());
  ipcMain.handle('disk:get', () => disks.snapshot());
  ipcMain.handle('gaming:get', () => gaming.state());

  // How bright the wallpaper is, for the flock's ink.
  ipcMain.handle('lab:tone', () => deskWallpaper.brightness());

  ipcMain.handle('profiles:save', (_e, name) => profiles.save(name));
  ipcMain.handle('profiles:apply', (_e, id) => profiles.apply(id));
  ipcMain.handle('profiles:update', (_e, id, changes) => profiles.update(id, changes));
  ipcMain.handle('profiles:delete', (_e, id) => profiles.remove(id));
  ipcMain.handle('profiles:apps', () => profiles.apps());
  // Shared layouts (src/main/share.js): codes and .weyvlayout files, no server.
  ipcMain.handle('share:copy', (_e, request) => {
    const result = share.code(request || {});
    if (result.ok) clipboard.writeText(result.code);
    return result;
  });
  ipcMain.handle('share:save', async (_e, request) => {
    const result = share.code(request || {});
    if (!result.ok) return result;
    const name = (request?.name || result.name || 'My Bars layout').replace(/[\\/:*?"<>|]+/g, '').trim() || 'My Bars layout';
    const owner = dashboard && !dashboard.isDestroyed() ? dashboard : undefined;
    const picked = await dialog.showSaveDialog(owner, {
      title: 'Save layout',
      defaultPath: path.join(app.getPath('desktop'), `${name}.${share.FILE_EXT}`),
      filters: [{ name: 'Bars layout', extensions: [share.FILE_EXT] }],
    });
    if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
    try {
      fs.writeFileSync(picked.filePath, share.fileText(result.code, request?.name || result.name));
    } catch {
      return { ok: false, error: 'Bars couldn’t save the file there. Try another folder.' };
    }
    return { ok: true, file: picked.filePath };
  });
  ipcMain.handle('share:open', async () => {
    const owner = dashboard && !dashboard.isDestroyed() ? dashboard : undefined;
    const picked = await dialog.showOpenDialog(owner, {
      title: 'Open a layout',
      properties: ['openFile'],
      filters: [{ name: 'Bars layout', extensions: [share.FILE_EXT] }],
    });
    if (picked.canceled || !picked.filePaths[0]) return { ok: false, canceled: true };
    const text = share.readFile(picked.filePaths[0]);
    return text ? { ok: true, text } : { ok: false, error: 'That file isn’t a Bars layout.' };
  });
  ipcMain.handle('share:paste', () => clipboard.readText());
  ipcMain.handle('share:preview', (_e, text) => share.preview(text));
  ipcMain.handle('share:apply', (_e, text, opts) => share.apply(text, opts || {}));
  ipcMain.handle('share:undo', () => share.undo());
  ipcMain.handle('share:can-undo', () => share.canUndo());
  // A layout file double-clicked in Explorer, waiting for the sharing section to pick it up.
  ipcMain.handle('share:pending', () => {
    const text = pendingLayout;
    pendingLayout = null;
    return text;
  });

}

/* ----------------------------------------------------------------------- IPC */

/** Both windows render from the same settings, so both hear about changes. */
function broadcastSettings() {
  const value = settings.load();
  for (const window of [widget, dashboard, clock.window(), lyricsWindow.window(), stageWindow, ...saverWindows, ...featureWindows()]) {
    if (window && !window.isDestroyed()) window.webContents.send('settings:changed', value);
  }
}


/**
 * Widgets still being worked on, as [dashboard card id, the setting that
 * turns it on]. Run from source they are all there; an installed copy leaves
 * them out of the dashboard and the tray and never turns them on. Take a
 * widget off this list to release it.
 */
const UNRELEASED = app.isPackaged ? [['snow', 'snowEnabled']] : [];

const { withStyleLook } = require('./style-looks');

function patchSettings(patch) {
  patch = withStyleLook(settings.load(), patch, settings.DEFAULTS);

  for (const [, key] of UNRELEASED) {
    const stageKey = key.replace(/Enabled$/, 'Stage');
    if (patch[key]) patch = { ...patch, [key]: false };
    if (patch[stageKey]) patch = { ...patch, [stageKey]: false };
  }
  // One app's audio: just the exe's own name, and no app at all is everything.
  if (typeof patch.source === 'string') {
    const app = /^(app|except):(.*)$/.exec(patch.source);
    if (app) {
      const exe = app[2].trim().replace(/^.*[\\/]/, '');
      patch = { ...patch, source: exe ? `${app[1]}:${exe}` : 'auto' };
    }
  }
  // A copy: load() hands back the live object, which update() changes in place,
  // so comparing against it afterwards would always find nothing changed.
  const before = { ...settings.load() };
  const layerChanged = patch.layer !== undefined && patch.layer !== before.layer;
  const sizeChanged =
    (patch.size !== undefined && patch.size !== before.size) ||
    (patch.customWidth !== undefined && patch.customWidth !== before.customWidth) ||
    (patch.customHeight !== undefined && patch.customHeight !== before.customHeight);
  const opacityChanged = patch.opacity !== undefined && patch.opacity !== before.opacity;

  // Two moving wallpapers would fight over the same pixels; turning one on
  // turns the others off.
  for (const [key] of DESKTOP_SCENES) {
    if (patch[key] === true && !before[key]) {
      for (const [other] of DESKTOP_SCENES) if (other !== key) patch[other] = false;
    }
  }

  const next = settings.update(patch);
  if (Object.keys(patch).some(key => key.startsWith('island') || key === 'appTheme')) island.sync(next);

  // One app, or all but one: the shared audio helper is swapped to match.
  if (patch.source !== undefined && patch.source !== before.source) loopback.setTarget(next.source);

  if (opacityChanged && widget && !widget.isDestroyed()) widget.setOpacity(next.opacity);
  if (patch.locked !== undefined && !!patch.locked !== !!before.locked && widget && !widget.isDestroyed() && hwnd) {
    win32.setClickThrough(hwnd, !!next.locked);
  }
  if (patch.visualizerEnabled !== undefined && patch.visualizerEnabled !== before.visualizerEnabled) {
    // Turned on from the Widgets page, it should also say where it is.
    if (next.visualizerEnabled) {
      if (widget && !widget.isDestroyed()) revealWidget();
      else createWidget();
    }
    else if (widget && !widget.isDestroyed()) widget.hide();
  }
  if (patch.saverEnabled !== undefined && patch.saverEnabled !== before.saverEnabled) {
    if (next.saverEnabled) {
      const result = screensaver.enable(next.saverTimeout);
      // Remember what we displaced so disabling can put it back.
      if (result.ok && result.previous) settings.update({ saverPrevious: result.previous });
      if (!result.ok) settings.update({ saverEnabled: false });
    } else {
      screensaver.disable(before.saverPrevious);
      settings.update({ saverPrevious: null });
    }
  }
  if (patch.saverTimeout !== undefined && patch.saverTimeout !== before.saverTimeout) {
    screensaver.setTimeout(next.saverTimeout);
  }
  if (patch.launchAtLogin !== undefined && patch.launchAtLogin !== before.launchAtLogin) {
    app.setLoginItemSettings({ openAtLogin: next.launchAtLogin, path: process.execPath, args: ['--background'] });
  }
  if (Object.keys(patch).some((key) => key.startsWith('clock'))) clock.sync(before, next);
  if (Object.keys(patch).some((key) => key.startsWith('lyrics'))) lyricsWindow.sync(before, next);
  if (patch.lyricsFolder !== undefined && patch.lyricsFolder !== before.lyricsFolder) {
    lyricsOffline.setFolder(next.lyricsFolder);
    lyrics.clearCache();
  }
  const touched = (prefix) => Object.keys(patch).some((key) => key.startsWith(prefix));
  if (touched('env')) environments.sync(before, next);
  if (touched('wallpaper')) livingWallpaper.sync(before, next);
  if (touched('span')) span.sync(before, next);
  if (touched('glow')) {
    screenGlow.sync(before, next);
    watchForeground();
  }
  if (touched('fluid')) fluid.sync(before, next);
  for (const box of boxVisualizers) if (touched(box.prefix)) box.sync(before, next);
  for (const box of infoWidgets) if (touched(box.prefix)) box.sync(before, next);
  for (const box of labWidgets) if (touched(box.prefix)) box.sync(before, next);
  if (touched('backdrop')) backdrop.sync(before, next);
  if (touched('snow')) snowfall.sync(before, next);
  if (touched('trail')) {
    cursorTrail.sync(before, next);
    watchCursor();
  }
  if (touched('waves')) {
    waves.sync(before, next);
    // The band moved or changed height: move the strips, and tell them.
    waves.reflow();
    sendWavesLayout();
    watchBoxes();
  }
  // Restack after a new order, and once a widget turned on or moved layer has attached.
  if (patch.widgetOrder) keepStackOrder();
  if (Object.keys(patch).some((key) => /(Enabled|Layer)$/.test(key) || key === 'layer')) setTimeout(keepStackOrder, 700);
  if (stageArea && touched('stage')) for (const box of placeableBoxes()) box.setStage(stageArea);
  if (touched('stats') || touched('monitor') || touched('disk') || touched('stage')) refreshFeeds();
  if (touched('pauseWhenGaming') || touched('performanceMode')) gaming.sync();
  if (Object.keys(patch).some((key) => key.endsWith('Idle'))) syncIdleWatch();
  if (touched('profile')) profiles.changed();
  if (touched('weather')) {
    weather.setActive(false);
    refreshFeeds();
  }
  if (layerChanged) {
    applyLayer();
    return next;
  }
  // A profile moves the visualizer as well as resizing it.
  const moved = (patch.x !== undefined && patch.x !== before.x) || (patch.y !== undefined && patch.y !== before.y);
  if (sizeChanged || moved) applyBounds();
  refreshTray();
  broadcastSettings();
  return next;
}

function registerIpc() {
  registerFeatureIpc();
  ipcMain.handle('settings:get', () => settings.load());
  ipcMain.handle('settings:set', (_e, patch) => patchSettings(patch || {}));

  ipcMain.on('widget:drag-start', (_e, point) => {
    if (settings.load().locked) return;
    const config = settings.load();
    const { width, height } = widgetSize();
    drag = {
      originX: config.x,
      originY: config.y,
      mouseX: point.x,
      mouseY: point.y,
      width,
      height,
    };
  });

  ipcMain.on('widget:drag-move', (_e, point) => {
    if (!drag) return;
    const moved = snapToEdges(
      drag.originX + (point.x - drag.mouseX),
      drag.originY + (point.y - drag.mouseY),
      drag.width,
      drag.height,
    );
    settings.update({ x: moved.x, y: moved.y });
    applyBounds();
  });

  ipcMain.on('widget:resize', (_e, size) => {
    const clamped = settings.clampSize(size.width, size.height);
    settings.update({ size: 'custom', customWidth: clamped.width, customHeight: clamped.height });
    applyBounds();
    broadcastSettings();
    refreshTray();
  });

  ipcMain.on('widget:drag-end', () => {
    drag = null;
    settings.saveNow();
  });

  ipcMain.on('widget:reveal', () => revealWidget());
  ipcMain.on('widget:hide', () => patchSettings({ visualizerEnabled: false }));
  ipcMain.on('widget:quit', () => app.quit());

  // Surfaced in the tray tooltip so the user can tell whether capture works.
  ipcMain.on('audio:status', (_e, status) => {
    if (process.argv.includes('--dev')) {
      console.log(`[audio] ${status.ok ? 'live' : 'failed'}: ${status.message}` +
        (status.failures && status.failures.length ? `  (tried: ${status.failures.join('; ')})` : ''));
    }
    refreshTray(status);
  });
  ipcMain.on('audio:devices', (_e, devices) => setAudioDevices(devices));

  // Kicks from the visualizer, passed on to the clock and the lyrics.
  let lastBeatAt = 0;
  ipcMain.on('audio:beat', (_e, strength) => {
    const now = Date.now();
    if (now - lastBeatAt < 120) return;
    lastBeatAt = now;
    const target = clock.window();
    if (target && settings.load().clockBeat) target.webContents.send('audio:beat', strength);
    const words = lyricsWindow.window();
    const config = settings.load();
    if (words && (config.lyricsBeat || (config.lyricsMotion || 'none') !== 'none')) {
      words.webContents.send('audio:beat', strength);
    }
  });

  ipcMain.handle('loopback:open', (event) => {
    loopback.setTarget(settings.load().source);
    return loopback.open(event.sender);
  });
  ipcMain.handle('audio:apps', () => loopback.listApps());
  ipcMain.handle('nowplaying:watch', (event) => nowplaying.watch(event.sender));
  ipcMain.on('nowplaying:unwatch', (event) => nowplaying.unwatch(event.sender));
  ipcMain.handle('nowplaying:timeline', () => nowplaying.getTimeline());
  ipcMain.handle('lyrics:lookup', (_e, track) => lyrics.lookup(track));
  lyricsOffline.setFolder(settings.load().lyricsFolder);
  ipcMain.handle('lyrics:offline', () => ({ saved: lyricsOffline.savedCount(), ...lyricsOffline.folderInfo() }));
  ipcMain.handle('lyrics:pick-folder', async () => {
    const owner = dashboard && !dashboard.isDestroyed() ? dashboard : undefined;
    const picked = await dialog.showOpenDialog(owner, {
      title: 'Choose the folder with your .lrc lyrics files',
      properties: ['openDirectory'],
    });
    if (picked.canceled || !picked.filePaths[0]) return null;
    patchSettings({ lyricsFolder: picked.filePaths[0] });
    await lyricsOffline.scanned();
    return { saved: lyricsOffline.savedCount(), ...lyricsOffline.folderInfo() };
  });
  ipcMain.on('dashboard:open', (_e, section) => showDashboard(section));
  ipcMain.on('saver:preview', () => openScreenSaver());
  ipcMain.on('saver:exit', () => closeScreenSaver());
  ipcMain.handle('saver:status', () => screensaver.status());
  ipcMain.on('stage:open', () => openStage());
  ipcMain.on('stage:exit', () => closeStage());
  ipcMain.on('media:command', (_e, name) => nowplaying.command(name));
  ipcMain.handle('artwork:lookup', (_e, track) => (settings.load().stageHiRes === false ? null : artwork.lookup(track)));
  ipcMain.on('dashboard:close', () => dashboard && !dashboard.isDestroyed() && dashboard.close());
  ipcMain.on('dashboard:minimize', () => dashboard && !dashboard.isDestroyed() && dashboard.minimize());


  ipcMain.handle('update:get', () => ({ status: 'unavailable' }));
  ipcMain.handle('app:info', () => ({
    resolvedSize: widgetSize(),
    maxSize: (() => {
      const displays = screen.getAllDisplays();
      return {
        width: Math.max(...displays.map((d) => d.workArea.width)),
        height: Math.max(...displays.map((d) => d.workArea.height)),
      };
    })(),
    version: app.getVersion(),
    // No settings file when this run started: a brand new install, so the welcome tour.
    firstRun: !settings.existedOnDisk(),
    unreleased: UNRELEASED.map(([id]) => id),
    displays: screen.getAllDisplays().length,
    // Every screen's place on the desktop, for the Profiles page's little maps.
    screens: screen.getAllDisplays().map((display) => display.bounds),
    hotkey: 'Ctrl+Alt+M',
    sizes: settings.SIZES,
    launchAtLogin: app.getLoginItemSettings().openAtLogin,
  }));

  // A widget page's "Reset look": its look back to how it came, kept where it is.
  ipcMain.handle('widget:reset-look', (_e, prefix) => {
    if (!PLACEABLE.includes(prefix)) return { ok: false };
    const values = lookDefaults(prefix);
    patchSettings(values);
    return { ok: true, count: Object.keys(values).length };
  });

  ipcMain.handle('app:reset-position', () => {
    const { width, height } = widgetSize();
    const home = defaultPosition(width, height);
    settings.update(home);
    applyBounds();
    broadcastSettings();
    return home;
  });
  ipcMain.on('loopback:close', (event) => loopback.close(event.sender));
}

/* --------------------------------------------------------------- app startup */

/*
 * Screen-saver mode is its own process on purpose. Windows treats the .scr stub
 * exiting as the saver finishing, and the stub waits on whatever it launched —
 * so this must not hand off to an already-running instance and exit.
 */
if (SCREEN_SAVER_MODE) {
  app.whenReady().then(() => {
    app.setAppUserModelId('local.bars.desktop');
    registerIpc();

    openScreenSaver();
  });
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // A .weyvlayout double-clicked while Bars runs arrives here; at startup, in process.argv.
  app.on('second-instance', (_event, argv) => {
    if (!openLayoutFile(argv)) openDashboard();
  });

  app.whenReady().then(async () => {
    app.setAppUserModelId('local.bars.desktop');
    installLoopbackHandler();
    registerIpc();
    // Before any widget opens: a key that was removed (or settings copied from

    // website's time first, or it would read as paused and lose its widgets.
    // The dev build shares this settings file: a widget switched on there
    // must not open in an installed copy that doesn't offer it yet.
    for (const [, key] of UNRELEASED) {
      if (settings.load()[key]) settings.update({ [key]: false });
      const stageKey = key.replace(/Enabled$/, 'Stage');
      if (settings.load()[stageKey]) settings.update({ [stageKey]: false });
    }
    island.init(settings.load(),patchSettings);
    createWidget();
    // The shared widget process died: the visualizer opens again in a new one.
    widgetHost.onGone(() => {
      if (widget && !widget.isDestroyed()) {
        loopback.close(widget.webContents);
        nowplaying.unwatch(widget.webContents);
        if (hwnd && desktopParent) win32.detachFromDesktop(hwnd);
        widget.destroy();
      }
      widget = null;
      hwnd = 0;
      desktopParent = 0;
      createWidget();
    });
    const widgetOptions = {
      devArgs: DEV_ARGS,
      dev: DEV,
      changed: () => {
        broadcastSettings();
        refreshTray();
      },
    };
    clock.init(widgetOptions, ipcMain);
    lyricsWindow.init(widgetOptions, ipcMain);
    // Pages that subscribed to audio or now-playing must let go when closed.
    const featureOptions = {
      ...widgetOptions,
      release: (webContents) => {
        loopback.close(webContents);
        nowplaying.unwatch(webContents);
      },
    };
    for (const set of SCENE_SETS) set.init(featureOptions);
    fluid.init(featureOptions, ipcMain);
    for (const box of boxVisualizers) box.init(featureOptions, ipcMain);
    for (const box of infoWidgets) box.init(featureOptions, ipcMain);
    for (const box of labWidgets) box.init(featureOptions, ipcMain);
    stats.init(statsChanged);
    weather.init(weatherChanged);
    sysmon.init(monitorChanged);
    disks.init(disksChanged);
    refreshFeeds();
    profiles.init({ patch: patchSettings });
    syncIdleWatch();
    share.init({ patch: patchSettings });
    gaming.onChange(gamingChanged);
    gaming.sync();
    watchForeground();
    watchCursor();
    watchBoxes();
    // Windows and our own re-attach timers can shuffle the widgets; put them back in the user's order.
    setInterval(keepStackOrder, 1000);
    buildTray({
      openDashboard: showDashboard,
      getSettings: () => settings.load(),
      setSettings: patchSettings,
      reveal: revealWidget,
      openStage,
      quit: () => app.quit(),
      getUpdate: () => ({ status: "idle" }),
      installUpdate: () => {},

      applyProfile: profiles.apply,
      saveProfile: () => {
        profiles.save();
        showDashboard('profiles');
      },
    });

    if (!openLayoutFile(process.argv) && !process.argv.includes('--background')) openDashboard();
    // A first run, or the first launch of a new version: the dashboard opens
    // with the welcome tour or What's new (src/dashboard/welcome.js).
    if (settings.load().seenVersion !== app.getVersion()) openDashboard();

    // The screen saver page is hidden for now, so anyone who turned it on would
    // have no way back. Put their previous screen saver back instead.
    if (settings.load().saverEnabled) patchSettings({ saverEnabled: false });

    // Through the setting, so the Widgets page and the tray agree with it.
    globalShortcut.register('Control+Alt+M', () => {
      patchSettings({ visualizerEnabled: !settings.load().visualizerEnabled });
    });
    globalShortcut.register('Control+Alt+F', toggleStage);

    // Displays coming and going can leave the widget stranded off-screen.
    screen.on('display-metrics-changed', applyBounds);
    screen.on('display-removed', applyBounds);
    screen.on('display-added', applyBounds);
  });
}

// The tray keeps the app alive; closing the widget window should not exit.
app.on('window-all-closed', () => {});

app.on('before-quit', () => {
  quitting = true;
  island.stop();
  loopback.stop();
  nowplaying.stop();
  settings.saveNow();
  if (reattachTimer) clearInterval(reattachTimer);
  if (coverTimer) clearInterval(coverTimer);
  globalShortcut.unregisterAll();
  destroyTray();
  if (hwnd && desktopParent) win32.detachFromDesktop(hwnd);
  clock.destroy();
  lyricsWindow.destroy();
  for (const set of SCENE_SETS) set.destroy();
  fluid.destroy();
  for (const box of boxVisualizers) box.destroy();
  for (const box of infoWidgets) box.destroy();
  for (const box of labWidgets) box.destroy();
  if (foregroundTimer) clearInterval(foregroundTimer);
  if (cursorTimer) clearInterval(cursorTimer);
  stats.setActive(false);
  stats.flush();
  sysmon.stop();
  disks.setActive(false);
  gaming.stop();
  profiles.stop();
  weather.setActive(false);
});

