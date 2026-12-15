'use strict';

/**
 * One page for the lab widgets: Murmuration, the cassette, the CD player and
 * the neon sign.
 * Which one is in the URL (?kind=murmur), and it is also the settings prefix
 * and the box-widget.js IPC prefix. It handles like the box visualizers
 * (src/boxviz/boxviz.js): drag anywhere to move, the corner grip to resize,
 * double-click for its settings. The drawing is src/lab/scenes.js.
 */

const kind = new URLSearchParams(location.search).get('kind');
const key = (name) => kind + name;

const stage = document.getElementById('stage');
const controls = document.getElementById('controls');
const grip = document.getElementById('grip');

let scene = { draw() {} };
try {
  scene = window.WeyvLab.create(kind, document.getElementById('scene'));
} catch (error) {
  console.error('[lab]', error.message);
}
const extra = {};

// Where the song is, for the cassette's reels: the player's last report,
// counted on while it plays (the lyrics do the same, src/lyrics/lyrics.js).
let timeline = null;
let timelineSong = '';
window.pulse.onTimeline((next) => {
  timeline = next;
});
window.pulse.getTimeline?.().then((next) => {
  timeline = timeline || next;
}).catch(() => {});

/** A new song: the old one's position no longer applies. Its own follows it. */
function songChanged(np) {
  const song = np && np.playing ? [np.title, np.artist].join('\n') : '';
  if (song === timelineSong) return;
  timelineSong = song;
  timeline = null;
}

function songNow(api) {
  const np = api.nowPlaying() || {};
  const paused = !!np.status && np.status !== 'Playing';
  let progress = null;
  let elapsed = null;
  if (timeline && timeline.duration > 0) {
    elapsed = Math.min(timeline.duration, Math.max(0, timeline.position + (paused ? 0 : Date.now() - timeline.updated)));
    progress = elapsed / timeline.duration;
  }
  return {
    title: np.title || '', artist: np.artist || '', playing: !!np.playing, paused, progress, elapsed,
    // The songs before this one, newest first (main/nowplaying.js keeps them).
    recent: Array.isArray(np.recent) ? np.recent : [],
  };
}

// Any mode that isn't a colour theme falls back to the widget's.
const THEMES = new Set(['widget', 'art', 'custom']);

const live = window.WeyvLive.start({
  canvas: document.getElementById('canvas'),
  draw(frame, api) {
    const s = api.settings();
    const mode = s[key('ColorMode')];
    const theme = api.themeFor(THEMES.has(mode) ? mode : 'widget', s[key('Colors')]);
    extra.now = songNow(api);
    extra.art = api.artImage();
    scene.draw(
      {
        bass: frame.bass, mid: frame.mid, treble: frame.treble, level: frame.level, beat: frame.beat,
        bands: frame.bands, peaks: frame.peaks, wave: frame.wave,
        time: frame.time / 1000, step: frame.step,
      },
      s,
      theme,
      extra,
    );
  },
  idleRate: 30,
  onNowPlaying: songChanged,
  onSettings(next) {
    stage.classList.toggle('is-locked', !!next[key('Locked')]);
  },
});

const locked = () => !!live.settings()?.[key('Locked')];

/* ---------------------------------------------------------------- the desk */

// The flock picks dark or light birds from how bright the wallpaper is.
if (kind === 'murmur') {
  const tone = () => window.pulse.labTone().then((value) => { extra.tone = value; }).catch(() => {});
  tone();
  setInterval(tone, 30000);
}

/* ---------------------------------------------------------------- controls */

controls.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button || !live.settings()) return;
  const action = button.dataset.action;
  if (action === 'settings') window.pulse.openDashboard(kind);
  if (action === 'lock') window.pulse.setSettings({ [key('Locked')]: true });
  if (action === 'hide') window.pulse.setSettings({ [key('Enabled')]: false });
});

stage.addEventListener('dblclick', (event) => {
  if (event.target.closest('button') || locked()) return;
  window.pulse.openDashboard(kind);
});

// Clicking the cassette, the CD or the neon sign plays or pauses, the way clicking the Vinyl
// does (src/boxviz/boxviz.js): a press that doesn't move, and isn't half of a
// double-click. It works on a locked one too.
if (kind === 'cassette' || kind === 'cd' || kind === 'neon') {
  const DRAG_SLOP = 4;
  const DOUBLE_CLICK_MS = 260;
  let press = null;
  let toggleTimer = null;
  stage.addEventListener('pointerdown', (event) => {
    press = event.button === 0 && !event.target.closest('button') ? { x: event.screenX, y: event.screenY } : null;
  });
  stage.addEventListener('pointerup', (event) => {
    const start = press;
    press = null;
    if (!start || live.settings()?.[key('Click')] === false) return;
    if (Math.hypot(event.screenX - start.x, event.screenY - start.y) > DRAG_SLOP) return;
    if (toggleTimer) return;
    toggleTimer = setTimeout(() => {
      toggleTimer = null;
      window.pulse.mediaCommand('play-pause');
    }, DOUBLE_CLICK_MS);
  });
  stage.addEventListener('dblclick', () => {
    clearTimeout(toggleTimer);
    toggleTimer = null;
  });
}

/* -------------------------------------------------------------------- move */

let dragging = false;
let pendingPoint = null;
let dragFrame = 0;

function flushDrag() {
  dragFrame = 0;
  if (dragging && pendingPoint) window.pulse.boxDragMove(kind, pendingPoint);
}

stage.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || event.target.closest('button') || locked()) return;
  dragging = true;
  pendingPoint = null;
  stage.classList.add('is-dragging');
  stage.setPointerCapture(event.pointerId);
  window.pulse.boxDragStart(kind, { x: event.screenX, y: event.screenY });
});

stage.addEventListener('pointermove', (event) => {
  if (!dragging) return;
  pendingPoint = { x: event.screenX, y: event.screenY };
  if (!dragFrame) dragFrame = requestAnimationFrame(flushDrag);
});

function endDrag(event) {
  if (!dragging) return;
  dragging = false;
  stage.classList.remove('is-dragging');
  if (event?.pointerId !== undefined && stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
  if (dragFrame) {
    cancelAnimationFrame(dragFrame);
    dragFrame = 0;
  }
  if (pendingPoint) window.pulse.boxDragMove(kind, pendingPoint);
  window.pulse.boxDragEnd(kind);
}

stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);
window.addEventListener('blur', () => endDrag());

/* ------------------------------------------------------------------ resize */

let resizing = null;
let resizeFrame = 0;

function flushResize() {
  resizeFrame = 0;
  if (resizing && resizing.pending) window.pulse.boxResize(kind, resizing.pending);
}

grip.addEventListener('pointerdown', (event) => {
  event.stopPropagation();
  if (event.button !== 0 || locked()) return;
  resizing = { mouseX: event.screenX, mouseY: event.screenY, width: window.innerWidth, height: window.innerHeight, pending: null };
  grip.setPointerCapture(event.pointerId);
});

grip.addEventListener('pointermove', (event) => {
  if (!resizing) return;
  resizing.pending = {
    width: resizing.width + (event.screenX - resizing.mouseX),
    height: resizing.height + (event.screenY - resizing.mouseY),
  };
  if (!resizeFrame) resizeFrame = requestAnimationFrame(flushResize);
});

function endResize(event) {
  if (!resizing) return;
  if (resizing.pending) window.pulse.boxResize(kind, resizing.pending);
  resizing = null;
  if (resizeFrame) {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = 0;
  }
  if (event && grip.hasPointerCapture(event.pointerId)) grip.releasePointerCapture(event.pointerId);
}

grip.addEventListener('pointerup', endResize);
grip.addEventListener('pointercancel', endResize);
