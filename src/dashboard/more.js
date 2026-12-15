'use strict';

/**
 * The dashboard side of the information widgets (Now playing, Listening
 * stats, Calendar, Weather, System monitor), Album backdrop, Cursor trail,
 * Waves and Mood sync.
 * Box visualizers like Scope and Meters live in features.js with the others.
 *
 * Works like features.js: cards go into WIDGETS, panels in index.html are
 * bound with dashboard.js's helpers, and it hooks WeyvFeatures' apply and
 * frame so it runs on every settings change and every drawn frame.
 * Loaded after features.js.
 */

(function () {
  const { INFO_STYLES, PLAYER_STYLES, MONITOR_LOOKS, DISK_LOOKS, TRAIL_STYLES, randomPalette } = window.PulsePresets;
  const { rgba } = window.PulseVisualizers.helpers;
  const features = window.WeyvFeatures;
  const themeFor = features.themeFor;

  const INFO_KINDS = ['player', 'nowtext', 'stats', 'calendar', 'daymeter', 'worldtime', 'weather', 'monitor', 'disk'];
  const pct = (v) => `${Math.round(v * 100)}%`;
  const placeLabel = (layer) => (layer === 'top' ? 'Always on top' : 'On the desktop');
  const DISPLAYS = [{ id: 'all', label: 'Every screen' }, { id: 'primary', label: 'Main screen only' }];
  const LAYERS = [{ id: 'desktop', label: 'On the desktop' }, { id: 'top', label: 'Always on top' }];

  /* ------------------------------------------------------------ bindings */

  for (const kind of INFO_KINDS) {
    ranges[`${kind}Width`] = bindRange(`${kind}Width`, `${kind}Width`, (v) => v + ' px');
    ranges[`${kind}Height`] = bindRange(`${kind}Height`, `${kind}Height`, (v) => v + ' px');
    for (const name of ['Enabled', 'Locked', 'Pulse']) toggles[kind + name] = bindToggle(kind + name, kind + name);
    $(`${kind}ResetPosition`).addEventListener('click', () => window.pulse.boxResetPosition(kind));
  }
  toggles.playerButtons = bindToggle('playerButtons', 'playerButtons');
  toggles.playerKeep = bindToggle('playerKeep', 'playerKeep');
  toggles.playerTilt = bindToggle('playerTilt', 'playerTilt');
  toggles.nowtextTint = bindToggle('nowtextTint', 'nowtextTint');
  for (const key of ['backdropEnabled', 'backdropPulse', 'trailEnabled', 'wavesEnabled', 'moodSync']) toggles[key] = bindToggle(key, key);
  for (const key of ['monitorCpu', 'monitorGpu', 'monitorRam', 'monitorNet', 'diskRemovable']) toggles[key] = bindToggle(key, key);
  Object.assign(ranges, {
    backdropMotion: bindRange('backdropMotion', 'backdropMotion', pct),
    diskWarn: bindRange('diskWarn', 'diskWarn', (v) => `${v}% full`),
    backdropDim: bindRange('backdropDim', 'backdropDim', pct),
    trailSize: bindRange('trailSize', 'trailSize', pct),
    wavesY: bindRange('wavesY', 'wavesY', (v) => (v < 0.4 ? 'Upper' : v > 0.6 ? 'Lower' : 'Middle') + ' · ' + pct(v)),
    wavesSize: bindRange('wavesSize', 'wavesSize', pct),
    wavesOpacity: bindRange('wavesOpacity', 'wavesOpacity', pct),
    wavesFade: bindRange('wavesFade', 'wavesFade', pct),
    wavesShade: bindRange('wavesShade', 'wavesShade', pct),
  });

  const COLOUR_MODES = [
    { id: 'widget', label: 'Match the visualizer' },
    { id: 'art', label: 'Album colours' },
    { id: 'custom', label: 'My own' },
  ];

  const SEGMENTS = {
    playerTiltSide: [{ id: 'left', label: 'Facing left' }, { id: 'right', label: 'Facing right' }],
    nowtextAlign: [{ id: 'left', label: 'Left' }, { id: 'center', label: 'Centre' }, { id: 'right', label: 'Right' }],
    daymeterMode: [{'id': 'day', 'label': 'Today'}, {'id': 'week', 'label': 'Week'}, {'id': 'year', 'label': 'Year'}],
    worldtimeMode: [{'id': 'UTC', 'label': 'UTC'}, {'id': 'Asia/Kolkata', 'label': 'India'}, {'id': 'America/New_York', 'label': 'New York'}, {'id': 'Europe/London', 'label': 'London'}, {'id': 'Asia/Tokyo', 'label': 'Tokyo'}, {'id': 'Australia/Sydney', 'label': 'Sydney'}],
    calendarWeekStart: [{ id: 'mon', label: 'Monday' }, { id: 'sun', label: 'Sunday' }],
    weatherUnits: [{ id: 'c', label: '°C' }, { id: 'f', label: '°F' }],
    backdropDisplays: DISPLAYS,
    trailDisplays: DISPLAYS,
    trailColorMode: COLOUR_MODES,
    wavesDisplays: DISPLAYS,
    wavesColorMode: COLOUR_MODES,
    wavesRate: [{ id: 'smooth', label: 'Smooth' }, { id: 'balanced', label: 'Balanced' }, { id: 'light', label: 'Light' }],
  };
  for (const kind of INFO_KINDS) SEGMENTS[`${kind}Layer`] = LAYERS;
  for (const [key, entries] of Object.entries(SEGMENTS)) buildSegments($(key), entries, key);

  const readTrail = () => [0, 1, 2].map((i) => $(`trailColor${i}`).value);
  for (let i = 0; i < 3; i++) {
    $(`trailColor${i}`).addEventListener('input', () => patch({ trailColors: readTrail(), trailColorMode: 'custom' }));
  }
  $('trailSurprise').addEventListener('click', () => patch({ trailColors: randomPalette().slice(0, 3), trailColorMode: 'custom' }));

  const readWaves = () => [0, 1, 2].map((i) => $(`wavesColor${i}`).value);
  for (let i = 0; i < 3; i++) {
    $(`wavesColor${i}`).addEventListener('input', () => patch({ wavesColors: readWaves(), wavesColorMode: 'custom' }));
  }
  $('wavesSurprise').addEventListener('click', () => patch({ wavesColors: randomPalette().slice(0, 3), wavesColorMode: 'custom' }));

  $('statsReset').addEventListener('click', async () => {
    const value = await window.pulse.resetStats();
    for (const card of statsCards) card.stats(value);
  });

  /* -------------------------------------------------------------- weather */

  async function findPlace(kind) {
    const query = $(`${kind}Query`).value.trim();
    const host = $(`${kind}Results`);
    const note = $(`${kind}PlaceNote`);
    if (query.length < 2) return;
    host.textContent = '';
    note.textContent = 'Looking…';
    const results = await window.pulse.searchWeather(query);
    if (!Array.isArray(results)) {
      note.textContent = results?.error || 'Couldn’t look that up.';
      return;
    }
    if (!results.length) {
      note.textContent = `Nothing found for “${query}”. Try the nearest city.`;
      return;
    }
    note.textContent = 'Pick one:';
    for (const place of results) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'card';
      const title = document.createElement('strong');
      title.textContent = place.name;
      const hint = document.createElement('span');
      hint.textContent = place.detail;
      card.append(title, hint);
      card.addEventListener('click', () => {
        host.textContent = '';
        $(`${kind}Query`).value = '';
        patch({ [`${kind}Place`]: { name: place.name, latitude: place.latitude, longitude: place.longitude } });
        // The forecast for the new place, for the previews.
        if (kind === 'weather') setTimeout(refreshWeather, 300);
      });
      host.append(card);
    }
  }
  for (const kind of ['weather']) {
    $(`${kind}Find`).addEventListener('click', () => findPlace(kind));
    $(`${kind}Query`).addEventListener('keydown', (event) => {
      if (event.key === 'Enter') findPlace(kind);
    });
  }

  /* ---------------------------------------------------- info card previews */

  const statsCards = [];
  const weatherCards = [];
  const playerCards = [];
  const monitorCards = [];
  const diskCards = [];
  const allInfo = [];

  /** `overrides` are settings a style tile shows instead of the real ones. */
  function mountInfo(kind, host, glowCanvas, overrides) {
    host.classList.add(`icard--${kind}`);
    const card = window.WeyvInfoCards.create(kind, host);
    const entry = { kind, host, card, glow: glowCanvas ? surface(glowCanvas) : null, overrides: overrides || null };
    allInfo.push(entry);
    if (kind === 'stats') statsCards.push(card);
    if (kind === 'weather') weatherCards.push(card);
    if (kind === 'player') playerCards.push(card);
    if (kind === 'nowtext') {
      // With nothing playing the widget shows nothing; a preview shows a stand-in song.
      const show = card.nowPlaying;
      card.nowPlaying = (state) => show(state && state.playing ? state : { playing: true, status: 'Playing', title: 'Song title', artist: 'Artist' });
      playerCards.push(card);
    }
    if (kind === 'disk') {
      diskCards.push(card);
      if (lastDisks) card.disks(lastDisks);
    }
    if (kind === 'monitor') {
      monitorCards.push(card);
      if (lastMonitor.length) card.monitor(lastMonitor);
    }
    if (settings) card.settings?.(overrides ? { ...settings, ...overrides } : settings);
    if (lastNowPlaying || kind === 'nowtext') card.nowPlaying?.(lastNowPlaying);
    if (lastTimeline) card.timeline?.(lastTimeline);
    if (kind === 'stats' && lastStats) card.stats(lastStats);
    if (kind === 'weather') card.weather(lastWeather);
    return entry;
  }

  let lastNowPlaying = null;
  let lastTimeline = null;
  let lastStats = null;
  let lastWeather = null;
  let lastMonitor = [];
  let lastDisks = null;

  window.pulse.onNowPlaying((state) => {
    lastNowPlaying = state;
    for (const card of playerCards) card.nowPlaying(state);
    showMood();
  });
  window.pulse.watchNowPlaying().then((state) => {
    lastNowPlaying = state;
    for (const card of playerCards) card.nowPlaying(state);
    showMood();
  });
  window.pulse.getTimeline().then((t) => {
    lastTimeline = t;
    for (const card of playerCards) card.timeline?.(t);
  });
  window.pulse.onTimeline((t) => {
    lastTimeline = t;
    for (const card of playerCards) card.timeline?.(t);
  });

  async function refreshStats() {
    lastStats = await window.pulse.getStats();
    for (const card of statsCards) card.stats(lastStats);
  }
  async function refreshWeather() {
    lastWeather = await window.pulse.getWeather(false);
    for (const card of weatherCards) card.weather(lastWeather);
  }
  window.pulse.onWeather((value) => {
    lastWeather = value;
    for (const card of weatherCards) card.weather(value);
  });
  refreshStats();
  refreshWeather();
  setInterval(refreshStats, 15000);

  // The System monitor only measures while something is looking, and asking
  // is what keeps it going: once a second while one of its previews is up.
  async function refreshMonitor() {
    if (!visible || ($('monitor').hidden && $('widgets').hidden)) return;
    const value = await window.pulse.getMonitor();
    if (!Array.isArray(value)) return;
    lastMonitor = value;
    for (const card of monitorCards) card.monitor(value);
  }
  setInterval(refreshMonitor, 1000);

  async function refreshDisks() {
    if (!visible && lastDisks) return;
    const value = await window.pulse.getDisks();
    if (!Array.isArray(value)) return;
    lastDisks = value;
    for (const card of diskCards) card.disks(value);
  }
  window.pulse.onDisks((value) => {
    lastDisks = value;
    for (const card of diskCards) card.disks(value);
  });
  refreshDisks();
  setInterval(refreshDisks, 30000);

  // One preview per panel, scaled like the widget's own box.
  const panelInfo = Object.fromEntries(INFO_KINDS.map((kind) => [
    kind,
    mountInfo(kind, $(`${kind}PreviewCard`), $(`${kind}PreviewGlow`)),
  ]));

  function styleInfo(entry, s, beat, level) {
    const t = themeFor('widget');
    entry.host.style.setProperty('--accent', t.stops[Math.min(1, t.stops.length - 1)]);
    entry.host.style.setProperty('--accent-2', t.stops[t.stops.length - 1]);
    entry.host.style.setProperty('--glow', t.glow);
    const pulse = s[`${entry.kind}Pulse`] !== false;
    const b = pulse ? Math.min(1, beat) : 0;
    entry.host.style.setProperty('--beat', b.toFixed(3));
    entry.host.classList.toggle('is-glass', s[`${entry.kind}Style`] === 'glass');
    entry.host.classList.toggle('is-tilted', !!s[`${entry.kind}Tilt`]);
    entry.host.classList.toggle('is-tilt-right', s[`${entry.kind}TiltSide`] === 'right');
    entry.card.tick?.();
    const g = entry.glow;
    if (!g || !g.width) return;
    g.ctx.clearRect(0, 0, g.width, g.height);
    if (!pulse) return;
    // Same as the widget: an ellipse that fades out before the card's edges.
    const box = entry.host.getBoundingClientRect();
    const frame = g.canvas ? g.canvas.getBoundingClientRect() : box;
    const ew = Math.min(g.width, box.width || g.width) / 2;
    const eh = Math.min(g.height, box.height || g.height) / 2;
    const strength = Math.min(0.55, 0.06 + b * 0.32 + level * 0.08);
    g.ctx.save();
    g.ctx.translate(box.width ? box.left - frame.left + box.width / 2 : g.width / 2, box.height ? box.top - frame.top + box.height / 2 : g.height / 2);
    g.ctx.scale(ew, eh);
    const grad = g.ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    grad.addColorStop(0, rgba(t.glow, strength));
    grad.addColorStop(0.5, rgba(t.glow, strength * 0.45));
    grad.addColorStop(1, rgba(t.glow, 0));
    g.ctx.fillStyle = grad;
    g.ctx.fillRect(-1, -1, 2, 2);
    g.ctx.restore();
  }

  /**
   * One setting of an information widget as live tiles: the card at the
   * widget's own size, shrunk to fit, with only that setting swapped.
   */
  function infoTiles(kind, key, entries) {
    features.pickTiles(key, entries, kind, (item) => {
      const canvas = document.createElement('canvas');
      const card = document.createElement('div');
      card.className = 'icard';
      item.stage.append(canvas, card);
      const entry = mountInfo(kind, card, canvas, item.overrides);
      let size = '';
      return () => {
        const s = item.settings;
        const bw = s[`${kind}Width`];
        const bh = s[`${kind}Height`];
        const sw = item.stage.clientWidth;
        const sh = item.stage.clientHeight;
        const now = `${bw}x${bh}x${sw}x${sh}`;
        if (sw && now !== size) {
          size = now;
          card.style.setProperty('--box-w', `${bw}px`);
          card.style.setProperty('--box-h', `${bh}px`);
          card.style.setProperty('--fit', String(Math.min(sw / bw, sh / bh) * 0.92));
        }
        styleInfo(entry, s, cardBeat, cardLevel);
      };
    }, null, true);
  }
  // Now playing text has no card to style: it is only ever text.
  for (const kind of INFO_KINDS) if (kind !== 'nowtext') infoTiles(kind, `${kind}Style`, kind === 'player' ? PLAYER_STYLES : INFO_STYLES);
  infoTiles('monitor', 'monitorLook', MONITOR_LOOKS);
  infoTiles('disk', 'diskLook', DISK_LOOKS);

  /* ---------------------------------------------------- backdrop & trail */

  const backdropPanel = { scene: window.WeyvBackdrop.create(), target: surface($('backdropPreview')) };
  const trailPanel = { scene: window.WeyvTrail.create(), target: surface($('trailPreview')), mouseAt: 0 };

  features.pickTiles('trailStyle', TRAIL_STYLES, 'trail', (item) => {
    const scene = window.WeyvTrail.create();
    const target = features.tileCanvas(item);
    return (f, tileStep, time) => {
      demoTrail(scene, target, time);
      paintInto(target, f, tileStep, (ctx, fr) => scene.draw(ctx, fr, item.settings, themeFor(item.settings.trailColorMode, item.settings.trailColors)));
    };
  });
  $('trailPreview').addEventListener('pointermove', (event) => {
    trailPanel.mouseAt = performance.now();
    trailPanel.scene.move(event.offsetX, event.offsetY, performance.now());
  });

  /* ---------------------------------------------------------------- waves */

  const wavesPanel = { scene: window.WeyvWaves.create(), target: surface($('wavesPreview')) };

  /**
   * Waves in a preview: the preview is the screen, with the band where it is
   * set and the visualizer in a box in the middle, so the ribbons can be seen
   * fading round it when the band is brought over it.
   */
  function paintWaves(scene, target, f, frameStep, s) {
    if (!target.width) return;
    const { width: w, height: h } = target;
    const box = { width: Math.min(w * 0.3, h * 1.3), height: h * 0.5, source: true, round: s.style === 'ring' || s.style === 'halo' };
    box.x = (w - box.width) / 2;
    box.y = (h - box.height) / 2;
    const layout = {
      x: 0,
      deskW: w,
      centreY: h * (s.wavesY ?? 0.5),
      // The band at the preview's scale: a 1080-high screen in h pixels.
      band: window.WeyvWaves.bandFor(s.wavesSize, 1080) * (h / 1080) * 1.4,
      anchors: [box],
    };
    paintInto(target, f, frameStep, (ctx, fr) => {
      scene.draw(ctx, fr, s, themeFor(s.wavesColorMode, s.wavesColors), layout);
      // The visualizer on a layer of its own, laid over the ribbons: its styles
      // clear their whole box first, which would cut a square out of them.
      const bw = Math.max(1, Math.round(box.width));
      const bh = Math.max(1, Math.round(box.height));
      if (!vizLayer) vizLayer = document.createElement('canvas');
      if (vizLayer.width !== bw || vizLayer.height !== bh) {
        vizLayer.width = bw;
        vizLayer.height = bh;
      }
      const layer = vizLayer.getContext('2d');
      layer.clearRect(0, 0, bw, bh);
      const drawStyle = window.PulseVisualizers[s.style] || window.PulseVisualizers.bars;
      drawStyle({ ...fr, ctx: layer, width: bw, height: bh, theme, glow: s.glow, density: s.density });
      ctx.drawImage(vizLayer, Math.round(box.x), Math.round(box.y));
    });
  }
  let vizLayer = null;

  /** Run a scene that draws from a live.js-style frame into a dashboard target. */
  function paintInto(target, f, step, draw) {
    if (!target.width) return;
    const keep = { width: f.width, height: f.height, ctx: f.ctx, step: f.step, live: f.live, beatAt: f.beatAt };
    f.width = target.width;
    f.height = target.height;
    f.ctx = target.ctx;
    f.step = step;
    f.live = audioReady && !engine.silent ? 1 : 0;
    f.beatAt = engine.lastBeatAt;
    draw(target.ctx, f);
    Object.assign(f, keep);
  }

  /** With no mouse over it, the trail preview draws its own figure of eight. */
  function demoTrail(scene, target, time) {
    const w = target.width;
    const h = target.height;
    const t = time * 0.0012;
    scene.move(w / 2 + Math.sin(t) * w * 0.32, h / 2 + Math.sin(t * 2) * h * 0.28, time);
  }

  /* ------------------------------------------------------------- mood sync */

  function showMood() {
    const art = lastNowPlaying?.playing ? lastNowPlaying.art : '';
    $('moodCover').style.backgroundImage = art ? `url("${art}")` : '';
    const host = $('moodSwatches');
    host.textContent = '';
    if (!art) {
      $('moodNote').textContent = 'Play something with a cover to see its colours here.';
      return;
    }
    // stageArtTheme (dashboard.js) follows the cover a moment after it changes.
    setTimeout(() => {
      host.textContent = '';
      const t = stageArtTheme;
      if (!t) return;
      for (const stop of t.stops) {
        const swatch = document.createElement('span');
        swatch.style.background = stop;
        host.append(swatch);
      }
      $('moodNote').textContent = settings?.moodSync
        ? 'Every widget is using these colours right now.'
        : 'These are the colours every widget would use. Turn it on to try it.';
    }, 400);
  }

  /* ---------------------------------------------------------------- cards */

  function infoCard(kind, label, switchTitle, describe, unused = true) {
    return {
      id: kind,
      label,
      enabledKey: `${kind}Enabled`,
      switchTitle,
      animated: true,
      mount(host) {
        host.classList.add('wcard__stage--info');
        const canvas = document.createElement('canvas');
        const card = document.createElement('div');
        card.className = 'icard';
        host.append(canvas, card);
        this.entry = mountInfo(kind, card, canvas);
      },
      paint() {
        if (!settings) return;
        const box = this.entry.host;
        const bw = settings[`${kind}Width`];
        const bh = settings[`${kind}Height`];
        const sw = box.parentElement.clientWidth;
        const sh = box.parentElement.clientHeight;
        const size = `${bw}x${bh}x${sw}x${sh}`;
        if (sw && size !== this.size) {
          this.size = size;
          box.style.setProperty('--box-w', `${bw}px`);
          box.style.setProperty('--box-h', `${bh}px`);
          box.style.setProperty('--fit', String(Math.min(sw / bw, sh / bh) * 0.94));
        }
        styleInfo(this.entry, settings, cardBeat, cardLevel);
      },
      status(s) {
        if (!s[`${kind}Enabled`]) return { on: false, text: 'Not on the desktop' };
        return { on: true, text: `${describe(s)} · ${placeLabel(s[`${kind}Layer`])}` };
      },
    };
  }

  let cardBeat = 0;
  let cardLevel = 0;
  let step = 1;

  const CARDS = [
    infoCard('player', 'Now playing', 'Put the now playing card on the desktop', (s) => (s.playerButtons === false ? 'No buttons' : 'With buttons')),
    {
      id: 'backdrop',
      label: 'Album backdrop',
      enabledKey: 'backdropEnabled',
      switchTitle: 'Put the album backdrop behind the icons',
      animated: true,
      mount(host) {
        const canvas = document.createElement('canvas');
        host.append(canvas);
        this.scene = window.WeyvBackdrop.create();
        this.target = surface(canvas);
      },
      paint() {
        paintInto(this.target, frame, step, (ctx, f) => this.scene.draw(ctx, f, settings, stageArtTheme || theme, stageCover));
      },
      status(s) {
        if (!s.backdropEnabled) return { on: false, text: 'Off' };
        return { on: true, text: s.backdropDisplays === 'primary' ? 'Main screen' : 'Every screen' };
      },
    },
    {
      id: 'trail',
      label: 'Cursor trail',
      enabledKey: 'trailEnabled',
      switchTitle: 'Turn on the cursor trail',
      animated: true,
      mount(host) {
        const canvas = document.createElement('canvas');
        host.append(canvas);
        this.scene = window.WeyvTrail.create();
        this.target = surface(canvas);
      },
      paint() {
        if (!this.target.width) return;
        demoTrail(this.scene, this.target, performance.now());
        paintInto(this.target, frame, step, (ctx, f) => this.scene.draw(ctx, f, settings, themeFor(settings.trailColorMode, settings.trailColors)));
      },
      status(s) {
        if (!s.trailEnabled) return { on: false, text: 'Off' };
        return { on: true, text: TRAIL_STYLES.find((t) => t.id === s.trailStyle)?.label || '' };
      },
    },
    {
      id: 'waves',
      // Free, by the user's call (2026-11-16).
      label: 'Waves',
      enabledKey: 'wavesEnabled',
      switchTitle: 'Put the waves on the desktop',
      animated: true,
      mount(host) {
        const canvas = document.createElement('canvas');
        host.append(canvas);
        this.scene = window.WeyvWaves.create();
        this.target = surface(canvas);
      },
      paint() {
        paintWaves(this.scene, this.target, frame, step, settings);
      },
      status(s) {
        if (!s.wavesEnabled) return { on: false, text: 'Off' };
        return { on: true, text: s.wavesDisplays === 'primary' ? 'Main screen' : 'Every screen' };
      },
    },
    infoCard('nowtext', 'Now playing text', 'Put the song and artist on the desktop', (s) => ({ center: 'Centred', right: 'Right-aligned' })[s.nowtextAlign] || 'Left-aligned', false),
    infoCard('stats', 'Listening stats', 'Put your listening stats on the desktop', () => 'Counting'),
    infoCard('daymeter', 'Day progress', 'Show Day progress on the desktop', s => s.daymeterMode),
    infoCard('worldtime', 'World clock', 'Show World clock on the desktop', s => s.worldtimeMode),
    infoCard('calendar', 'Calendar', 'Put the calendar on the desktop', (s) => (s.calendarWeekStart === 'sun' ? 'Weeks from Sunday' : 'Weeks from Monday')),
    infoCard('weather', 'Weather', 'Put the weather on the desktop', (s) => s.weatherPlace?.name || 'No place yet'),
    infoCard('monitor', 'System monitor', 'Put the system monitor on the desktop', (s) => MONITOR_LOOKS.find((look) => look.id === s.monitorLook)?.label || 'Meters'),
    infoCard('disk', 'Disk space', 'Put disk space on the desktop', (s) => DISK_LOOKS.find((look) => look.id === s.diskLook)?.label || 'Meters'),
    {
      id: 'mood',
      label: 'Mood sync',
      enabledKey: 'moodSync',
      switchTitle: 'Match every widget to the album art',
      animated: false,
      mount(host) {
        host.classList.add('wcard__stage--mood');
        this.host = host;
      },
      paint() {
        const t = stageArtTheme || theme;
        const key = t.stops.join();
        if (key === this.key) return;
        this.key = key;
        this.host.textContent = '';
        for (const stop of t.stops) {
          const swatch = document.createElement('span');
          swatch.style.background = stop;
          swatch.style.color = stop;
          this.host.append(swatch);
        }
      },
      status(s) {
        if (!s.moodSync) return { on: false, text: 'Off' };
        return { on: true, text: 'Every widget follows the cover' };
      },
    },
  ];

  /* -------------------------------------------------------------- hooks */

  const baseApply = features.apply.bind(features);
  const baseFrame = features.frame.bind(features);

  features.apply = function (next) {
    baseApply(next);
    for (const key of Object.keys(SEGMENTS)) markActive($(key), next[key]);
    $('playerTiltSide').hidden = !next.playerTilt;
    $('trailPalette').hidden = next.trailColorMode !== 'custom';
    for (let i = 0; i < 3; i++) $(`trailColor${i}`).value = next.trailColors[i];
    $('trailPaletteBar').style.background = `linear-gradient(90deg, ${next.trailColors.join(', ')})`;
    $('wavesPalette').hidden = next.wavesColorMode !== 'custom';
    for (let i = 0; i < 3; i++) $(`wavesColor${i}`).value = next.wavesColors[i];
    $('wavesPaletteBar').style.background = `linear-gradient(90deg, ${next.wavesColors.join(', ')})`;
    $('weatherPlaceNote').textContent = next.weatherPlace ? `Showing the weather for ${next.weatherPlace.name}.` : 'No place yet';
    for (const entry of allInfo) entry.card.settings?.(entry.overrides ? { ...next, ...entry.overrides } : next);
    for (const kind of INFO_KINDS) {
      const preview = panelInfo[kind].host;
      preview.style.setProperty('--box-w', `${next[`${kind}Width`]}px`);
      preview.style.setProperty('--box-h', `${next[`${kind}Height`]}px`);
    }
    const before = this.morePrevious;
    this.morePrevious = next;
    if (before && (before.weatherUnits !== next.weatherUnits || JSON.stringify(before.weatherPlace) !== JSON.stringify(next.weatherPlace))) {
      setTimeout(refreshWeather, 300);
    }
    if (!before || before.moodSync !== next.moodSync) showMood();
  };

  features.frame = function (f, frameStep, time, live) {
    baseFrame(f, frameStep, time, live);
    step = frameStep;
    cardBeat = Math.min(1, f.beat * 0.8 + f.bass * 0.35);
    cardLevel = f.level;
    for (const kind of INFO_KINDS) {
      if (!$(kind).hidden) styleInfo(panelInfo[kind], settings, cardBeat, cardLevel);
    }
    if (!$('backdrop').hidden) {
      paintInto(backdropPanel.target, f, step, (ctx, fr) => backdropPanel.scene.draw(ctx, fr, settings, stageArtTheme || theme, stageCover));
    }
    if (!$('waves').hidden) paintWaves(wavesPanel.scene, wavesPanel.target, f, step, settings);
    if (!$('trail').hidden) {
      if (time - trailPanel.mouseAt > 1500) demoTrail(trailPanel.scene, trailPanel.target, time);
      paintInto(trailPanel.target, f, step, (ctx, fr) => trailPanel.scene.draw(ctx, fr, settings, themeFor(settings.trailColorMode, settings.trailColors)));
    }
  };

  WIDGETS.push(...CARDS);
  if ($('widgetGrid').children.length) buildWidgetGrid();
  
  if (settings) applySettings(settings);
})();
