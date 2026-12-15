'use strict';

/**
 * The dashboard side of the lab widgets (src/lab): Murmuration, the cassette,
 * the CD player and the neon sign. Works like more.js: cards go into WIDGETS, panels in
 * index.html are bound with dashboard.js's helpers, and it hooks
 * WeyvFeatures' apply and frame. The previews draw with src/lab/scenes.js.
 *
 * Still in the lab: an installed copy leaves these out (UNRELEASED in main.js).
 */

(function () {
  const features = window.WeyvFeatures;
  const themeFor = features.themeFor;
  const KINDS = ['murmur', 'cassette', 'cd', 'neon', 'starwarp', 'hexpulse', 'glitch', 'constellation'];
  const pct = (v) => `${Math.round(v * 100)}%`;
  const placeLabel = (layer) => (layer === 'top' ? 'Always on top' : 'On the desktop');
  const LAYERS = [{ id: 'desktop', label: 'On the desktop' }, { id: 'top', label: 'Always on top' }];

  /* ------------------------------------------------------------ bindings */

  for (const kind of KINDS) {
    ranges[`${kind}Width`] = bindRange(`${kind}Width`, `${kind}Width`, (v) => v + ' px');
    ranges[`${kind}Height`] = bindRange(`${kind}Height`, `${kind}Height`, (v) => v + ' px');
    for (const name of ['Enabled', 'Locked']) toggles[kind + name] = bindToggle(kind + name, kind + name);
    $(`${kind}ResetPosition`).addEventListener('click', () => window.pulse.boxResetPosition(kind));
  }
  toggles.cassetteClick = bindToggle('cassetteClick', 'cassetteClick');
  toggles.cassetteRecent = bindToggle('cassetteRecent', 'cassetteRecent');
  toggles.cdClick = bindToggle('cdClick', 'cdClick');
  toggles.cdRecent = bindToggle('cdRecent', 'cdRecent');
  for (const name of ['neonNote', 'neonArtist', 'neonClick', 'starwarpGlow', 'starwarpRings', 'hexpulseGrid', 'glitchScanlines', 'constellationShooting', 'murmurRipples', 'murmurHawk']) toggles[name] = bindToggle(name, name);
  Object.assign(ranges, {
    murmurBirds: bindRange('murmurBirds', 'murmurBirds', pct),
  });

  const SEGMENTS = {
    murmurLayer: LAYERS,
    murmurInk: [
      { id: 'auto', label: 'From the wallpaper' },
      { id: 'dark', label: 'Dark' },
      { id: 'light', label: 'Light' },
      { id: 'colour', label: 'Colour' },
    ],
    cassetteLayer: LAYERS,
    cdLayer: LAYERS,
    neonLayer: LAYERS,
    starwarpLayer: LAYERS,
    starwarpColorMode: [{ id: 'art', label: 'Album colours' }, { id: 'white', label: 'Starlight' }, { id: 'widget', label: 'Match the visualizer' }],
    starwarpSpeed: [{ id: 'calm', label: 'Cruise' }, { id: 'normal', label: 'Fast' }, { id: 'hyper', label: 'Hyperspace' }],
    starwarpPunch: [{ id: 'gentle', label: 'Gentle' }, { id: 'punchy', label: 'Punchy' }, { id: 'huge', label: 'Huge' }],
    hexpulseLayer: LAYERS,
    hexpulseColorMode: [{ id: 'art', label: 'Album colours' }, { id: 'widget', label: 'Match the visualizer' }],
    hexpulseSize: [{ id: 'small', label: 'Small' }, { id: 'medium', label: 'Medium' }, { id: 'large', label: 'Large' }],
    hexpulseFrom: [{ id: 'centre', label: 'From the middle' }, { id: 'scattered', label: 'Anywhere' }],
    glitchLayer: LAYERS,
    glitchColorMode: [{ id: 'art', label: 'Album colours' }, { id: 'widget', label: 'Match the visualizer' }],
    glitchShow: [{ id: 'art', label: 'Album cover' }, { id: 'title', label: 'Song title' }],
    glitchAmount: [{ id: 'subtle', label: 'Subtle' }, { id: 'medium', label: 'Medium' }, { id: 'heavy', label: 'Heavy' }],
    constellationLayer: LAYERS,
    constellationColorMode: [{ id: 'art', label: 'Album colours' }, { id: 'white', label: 'Starlight' }, { id: 'widget', label: 'Match the visualizer' }],
    constellationStars: [{ id: 'few', label: 'A few' }, { id: 'some', label: 'Some' }, { id: 'many', label: 'Lots' }],
    constellationLines: [{ id: 'beat', label: 'On the beat' }, { id: 'always', label: 'Always faintly' }],
    constellationBeat: [{ id: 'calm', label: 'Calm' }, { id: 'lively', label: 'Lively' }, { id: 'wild', label: 'Wild' }],
    cassetteShell: [
      { id: 'smoke', label: 'Smoke' },
      { id: 'black', label: 'Black' },
      { id: 'white', label: 'White' },
      { id: 'clear', label: 'Clear' },
      { id: 'colour', label: 'Tinted' },
    ],
    cassetteSetup: [
      { id: 'tape', label: 'Just the tape' },
      { id: 'case', label: 'With its case' },
      { id: 'deck', label: 'In a player' },
    ],
    cassetteDeck: [{ id: 'walkman', label: 'Portable' }, { id: 'hifi', label: 'Hi-fi deck' }],
    cassetteLabel: [
      { id: 'hand', label: 'Handwritten' },
      { id: 'printed', label: 'Printed' },
      { id: 'art', label: 'Album art' },
    ],
    cassetteColorMode: [{ id: 'widget', label: 'Match the visualizer' }, { id: 'art', label: 'Album colours' }],
    neonFont: [{ id: 'script', label: 'Script' }, { id: 'block', label: 'Block' }, { id: 'tall', label: 'Tall capitals' }],
    neonColorMode: [
      { id: 'classic', label: 'Pink and blue' },
      { id: 'white', label: 'Warm white' },
      { id: 'widget', label: 'Match the visualizer' },
      { id: 'art', label: 'Album colours' },
    ],
    neonFlicker: [{ id: 'steady', label: 'Steady' }, { id: 'subtle', label: 'Now and then' }, { id: 'broken', label: 'Broken letter' }],
    neonBacking: [{ id: 'none', label: 'On the wall' }, { id: 'acrylic', label: 'Acrylic panel' }],
    neonReact: [
      { id: 'chase', label: 'Chase' },
      { id: 'eq', label: 'Equalizer' },
      { id: 'surge', label: 'Power surge' },
      { id: 'flare', label: 'Flare' },
      { id: 'off', label: 'Just glow' },
    ],
    cdFace: [
      { id: 'art', label: 'Album art' },
      { id: 'printed', label: 'Printed' },
      { id: 'burned', label: 'Burned CD-R' },
      { id: 'shiny', label: 'Shiny side' },
    ],
    cdView: [{ id: 'top', label: 'From above' }, { id: 'wheel', label: 'Song wheel' }],
    cdSetup: [
      { id: 'disc', label: 'Just the disc' },
      { id: 'case', label: 'With its case' },
      { id: 'player', label: 'In a player' },
    ],
    cdPlayer: [{ id: 'portable', label: 'Portable' }, { id: 'hifi', label: 'Hi-fi' }],
    cdAlign: [{ id: 'center', label: 'Centre' }, { id: 'left', label: 'Left' }, { id: 'right', label: 'Right' }, { id: 'top', label: 'Top' }, { id: 'bottom', label: 'Bottom' }],
    cdSpin: [{ id: 'still', label: 'Still' }, { id: 'slow', label: 'Slow' }, { id: 'normal', label: 'Normal' }, { id: 'fast', label: 'Fast' }],
    cdColorMode: [{ id: 'widget', label: 'Match the visualizer' }, { id: 'art', label: 'Album colours' }],
  };
  for (const [key, entries] of Object.entries(SEGMENTS)) buildSegments($(key), entries, key);

  /* ------------------------------------------------------------ previews */

  // The flock picks its ink from the wallpaper.
  const extra = { preview: true, dprCap: 1.5 };
  window.pulse.labTone().then((value) => { extra.tone = value; }).catch(() => {});

  function make(kind, canvas) {
    try {
      return window.WeyvLab.create(kind, canvas);
    } catch (error) {
      console.error('[lab]', kind, error.message);
      return { draw() {} };
    }
  }

  const panelScenes = Object.fromEntries(KINDS.map((kind) => [kind, make(kind, $(`${kind}Preview`))]));

  // Any mode that isn't a colour theme falls back to the widget's.
  const THEMES = new Set(['widget', 'art', 'custom']);

  // The cover, for the cassette's and the CD's cases and album-art labels, loaded once per cover.
  let artSrc = '';
  let artImage = null;
  function coverImage() {
    const src = nowPlaying.playing ? nowPlaying.art || '' : '';
    if (src !== artSrc) {
      artSrc = src;
      artImage = null;
      if (src) {
        const image = new Image();
        image.onload = () => {
          if (artSrc === src) artImage = image;
        };
        image.src = src;
      }
    }
    return artImage;
  }

  let step = 1;
  function draw(scene, kind) {
    const s = settings;
    if (!s) return;
    const mode = s[`${kind}ColorMode`];
    const theme = themeFor(THEMES.has(mode) ? mode : 'widget', s[`${kind}Colors`]);
    // The retro ones show the song; the dashboard has no position, so the tape sits still.
    extra.now = {
      title: nowPlaying.title || '',
      artist: nowPlaying.artist || '',
      playing: !!nowPlaying.playing,
      paused: !!nowPlaying.status && nowPlaying.status !== 'Playing',
      progress: null,
      elapsed: null,
      recent: Array.isArray(nowPlaying.recent) ? nowPlaying.recent : [],
    };
    extra.art = coverImage();
    scene.draw(
      {
        bass: frame.bass, mid: frame.mid, treble: frame.treble, level: frame.level, beat: frame.beat,
        bands: frame.bands, peaks: frame.peaks, wave: frame.wave,
        time: performance.now() / 1000, step,
      },
      s,
      theme,
      extra,
    );
  }

  /* ---------------------------------------------------------------- cards */

  function cardCanvas(host) {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;height:100%';
    host.append(canvas);
    return canvas;
  }

  const CARDS = [
    {
      kind: 'murmur',
      // Free, by the user's call (2026-11-16).
      free: true,
      label: 'Murmuration',
      switchTitle: 'Put the flock on the desktop',
      describe: (s) => SEGMENTS.murmurInk.find((m) => m.id === s.murmurInk)?.label || '',
    },

    {
      kind: 'cassette',
      label: 'Cassette',
      switchTitle: 'Put the cassette on the desktop',
      describe: (s) => (s.cassetteSetup === 'deck'
        ? SEGMENTS.cassetteDeck.find((m) => m.id === s.cassetteDeck)?.label || 'In a player'
        : `${SEGMENTS.cassetteShell.find((m) => m.id === s.cassetteShell)?.label || ''} shell`),
    },
    {
      kind: 'cd',
      label: 'CD player',
      switchTitle: 'Put the CD on the desktop',
      describe: (s) => (s.cdView === 'wheel' ? 'Song wheel' : s.cdSetup === 'player'
        ? SEGMENTS.cdPlayer.find((m) => m.id === s.cdPlayer)?.label || 'In a player'
        : SEGMENTS.cdFace.find((m) => m.id === s.cdFace)?.label || 'Disc'),
    },
    {
      kind: 'neon',
      label: 'Neon sign',
      switchTitle: 'Put the neon sign on the desktop',
      describe: (s) => SEGMENTS.neonColorMode.find((m) => m.id === s.neonColorMode)?.label || 'Neon',
    },
    {
      kind: 'starwarp',
      label: 'Starfield warp',
      switchTitle: 'Put the starfield on the desktop',
      describe: (s) => SEGMENTS.starwarpSpeed.find((m) => m.id === s.starwarpSpeed)?.label || 'Fast',
    },
    {
      kind: 'hexpulse',
      label: 'Hex pulse',
      switchTitle: 'Put the honeycomb on the desktop',
      describe: (s) => (s.hexpulseShape === 'pattern' ? 'Your pattern' : `${SEGMENTS.hexpulseSize.find((m) => m.id === s.hexpulseSize)?.label || 'Medium'} cells`),
    },
    {
      kind: 'glitch',
      label: 'Glitch box',
      switchTitle: 'Put the glitch box on the desktop',
      describe: (s) => `${SEGMENTS.glitchShow.find((m) => m.id === s.glitchShow)?.label || 'Album cover'}, ${(SEGMENTS.glitchAmount.find((m) => m.id === s.glitchAmount)?.label || 'Medium').toLowerCase()}`,
    },
    {
      kind: 'constellation',
      label: 'Constellations',
      switchTitle: 'Put the constellations on the desktop',
      describe: (s) => SEGMENTS.constellationColorMode.find((m) => m.id === s.constellationColorMode)?.label || 'Album colours',
    },
  ].map(({ kind, free, label, switchTitle, describe }) => ({
    id: kind,

    label,
    enabledKey: `${kind}Enabled`,
    switchTitle,
    animated: true,
    mount(host) {
      this.scene = make(kind, cardCanvas(host));
    },
    paint() {
      draw(this.scene, kind);
    },
    status(s) {
      if (!s[`${kind}Enabled`]) return { on: false, text: 'Not on the desktop' };
      return { on: true, text: `${describe(s)} · ${placeLabel(s[`${kind}Layer`])}` };
    },
  }));

  /* ------------------------------------------------- Hex pulse: pattern editor */

  const hexEditor = (() => {
    const P = window.WeyvHexPattern;
    const canvas = $('hexEditCanvas');
    const ctx = canvas.getContext('2d');
    const ROOT3 = Math.sqrt(3);
    // The brush colours, also used for the starters' thumbnails.
    const INK = { 1: '#e8e6f5', 2: '#f43f5e', 3: '#a855f7', 4: '#22d3ee' };
    const BRUSHES = [
      { id: 1, label: 'Auto' },
      { id: 2, label: 'Bass' },
      { id: 3, label: 'Mids' },
      { id: 4, label: 'Highs' },
      { id: 0, label: 'Eraser' },
    ];
    const MIRRORS = [
      { id: 'off', label: 'Off' },
      { id: 'x', label: 'Left and right' },
      { id: 'both', label: 'Four ways' },
    ];

    let pattern = P.EMPTY;
    let brush = 1;
    let mirror = 'x';
    let hover = null;
    let stroke = null; // { value } while the pointer is down
    let lastSent = 0;
    let sendTimer = null;
    const undo = [];

    /** Where each cell sits on the canvas, for drawing and hit tests. */
    function geometry() {
      const dpr = Math.min(1.25, window.devicePixelRatio || 1);
      const width = canvas.clientWidth;
      const spanX = P.COLS * ROOT3;
      const spanY = (P.ROWS - 1) * 1.5 + 2;
      const r = Math.min(width / (spanX + 0.4), 360 / spanY);
      const height = Math.round(spanY * r + 8);
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        canvas.style.height = height + 'px';
      }
      return { dpr, r, cx: width / 2, cy: height / 2 };
    }

    function centre(g, col, row) {
      const u = P.unit(col, row);
      return { x: g.cx + u.x * g.r, y: g.cy + u.y * g.r };
    }

    function hexPath(c, x, y, r) {
      c.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 6 + (i * Math.PI) / 3;
        const px = x + Math.cos(a) * r;
        const py = y + Math.sin(a) * r;
        if (i) c.lineTo(px, py);
        else c.moveTo(px, py);
      }
      c.closePath();
    }

    function cellAt(event) {
      const g = geometry();
      const box = canvas.getBoundingClientRect();
      const x = event.clientX - box.left;
      const y = event.clientY - box.top;
      let best = null;
      let bestD = Infinity;
      for (let row = 0; row < P.ROWS; row++) {
        for (let col = 0; col < P.colsIn(row); col++) {
          const p = centre(g, col, row);
          const d = Math.hypot(p.x - x, p.y - y);
          if (d < bestD) {
            bestD = d;
            best = [col, row];
          }
        }
      }
      return bestD <= g.r ? best : null;
    }

    function draw() {
      if (!canvas.clientWidth) return;
      const g = geometry();
      ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // The mirror lines.
      if (mirror !== 'off') {
        ctx.save();
        ctx.setLineDash([4, 5]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(g.cx, 4);
        ctx.lineTo(g.cx, canvas.height / g.dpr - 4);
        if (mirror === 'both') {
          ctx.moveTo(4, g.cy);
          ctx.lineTo(canvas.width / g.dpr - 4, g.cy);
        }
        ctx.stroke();
        ctx.restore();
      }

      const lit = hover ? P.mirrored(hover[0], hover[1], mirror).map(([c, r]) => c + ',' + r) : [];
      for (let row = 0; row < P.ROWS; row++) {
        for (let col = 0; col < P.colsIn(row); col++) {
          const { x, y } = centre(g, col, row);
          const band = P.get(pattern, col, row);
          hexPath(ctx, x, y, g.r * 0.9);
          if (band) {
            ctx.fillStyle = INK[band];
            ctx.globalAlpha = 0.85;
            ctx.fill();
            ctx.globalAlpha = 1;
          } else {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
            ctx.fill();
          }
          if (lit.includes(col + ',' + row)) {
            ctx.strokeStyle = brush ? INK[brush] : 'rgba(255, 255, 255, 0.7)';
            ctx.lineWidth = 1.6;
            ctx.stroke();
          }
        }
      }
      const count = P.cellsOf(pattern).length;
      $('hexCount').textContent = count === 1 ? '1 cell' : `${count} cells`;
      $('hexUndo').disabled = !undo.length;
    }

    /** Send the pattern to the widget: straight away, or at most every 150 ms mid-stroke. */
    function send(now) {
      clearTimeout(sendTimer);
      const go = () => {
        lastSent = performance.now();
        if (settings) settings.hexpulsePattern = pattern;
        window.pulse.setSettings({ hexpulsePattern: pattern });
      };
      if (now || performance.now() - lastSent > 150) go();
      else sendTimer = setTimeout(go, 150);
    }

    function remember() {
      undo.push(pattern);
      if (undo.length > 60) undo.shift();
    }

    function paint(cell) {
      if (!cell || !stroke) return;
      let next = pattern;
      for (const [c, r] of P.mirrored(cell[0], cell[1], mirror)) next = P.set(next, c, r, stroke.value);
      if (next !== pattern) {
        pattern = next;
        send(false);
      }
    }

    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('pointerdown', (event) => {
      const cell = cellAt(event);
      if (!cell) return;
      try { canvas.setPointerCapture(event.pointerId); } catch { /* a pen or touch that already let go */ }
      remember();
      // Right button rubs out; clicking a cell already painted with this brush rubs it out too.
      const erase = event.button === 2 || brush === 0 || P.get(pattern, cell[0], cell[1]) === brush;
      stroke = { value: erase ? 0 : brush };
      paint(cell);
      draw();
    });
    canvas.addEventListener('pointermove', (event) => {
      const cell = cellAt(event);
      const moved = String(cell) !== String(hover);
      hover = cell;
      if (stroke) paint(cell);
      if (moved || stroke) draw();
    });
    const finish = () => {
      if (!stroke) return;
      stroke = null;
      // A stroke that changed nothing is not worth an undo step.
      if (undo.length && undo[undo.length - 1] === pattern) undo.pop();
      send(true);
      draw();
    };
    canvas.addEventListener('pointerup', finish);
    canvas.addEventListener('pointercancel', finish);
    canvas.addEventListener('pointerleave', () => {
      hover = null;
      if (!stroke) draw();
    });

    function setPattern(next) {
      remember();
      pattern = P.normalise(next);
      if (undo[undo.length - 1] === pattern) undo.pop();
      send(true);
      draw();
    }

    $('hexUndo').addEventListener('click', () => {
      if (!undo.length) return;
      pattern = undo.pop();
      send(true);
      draw();
    });
    $('hexClear').addEventListener('click', () => setPattern(P.EMPTY));
    document.addEventListener('keydown', (event) => {
      if ($('hexpulse').hidden || $('hexEdit').hidden) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && undo.length) {
        event.preventDefault();
        $('hexUndo').click();
      }
    });

    function segments(host, entries, current, choose) {
      host.textContent = '';
      for (const entry of entries) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.value = String(entry.id);
        button.textContent = entry.label;
        button.addEventListener('click', () => {
          choose(entry.id);
          markActive(host, String(entry.id));
          draw();
        });
        host.append(button);
      }
      markActive(host, String(current));
    }
    segments($('hexBrush'), BRUSHES, brush, (id) => { brush = id; });
    segments($('hexMirror'), MIRRORS, mirror, (id) => { mirror = id; });
    for (const button of $('hexBrush').children) button.style.setProperty('--ink', INK[button.dataset.value] || 'transparent');

    // Starters, each with a small picture of itself.
    for (const starter of P.STARTERS) {
      const made = starter.make();
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'hexstarter';
      button.title = `Start from ${starter.label.toLowerCase()} (replaces your pattern; Undo brings it back)`;
      const thumb = document.createElement('canvas');
      thumb.width = 96;
      thumb.height = 66;
      const t = thumb.getContext('2d');
      const r = Math.min(96 / (P.COLS * ROOT3 + 0.4), 66 / ((P.ROWS - 1) * 1.5 + 2));
      for (const cell of P.cellsOf(made)) {
        const u = P.unit(cell.col, cell.row);
        hexPath(t, 48 + u.x * r, 33 + u.y * r, r * 0.92);
        t.fillStyle = INK[cell.band];
        t.fill();
      }
      const name = document.createElement('span');
      name.textContent = starter.label;
      button.append(thumb, name);
      button.addEventListener('click', () => setPattern(made));
      $('hexStarters').append(button);
    }

    // Fill or My pattern. Picking My pattern with nothing drawn yet starts from the heart.
    buildSegments($('hexpulseShape'), [{ id: 'fill', label: 'Fill the box' }, { id: 'pattern', label: 'Draw my own' }], 'hexpulseShape');
    $('hexpulseShape').addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (button?.dataset.value === 'pattern' && settings && P.isEmpty(settings.hexpulsePattern) && P.isEmpty(pattern)) {
        pattern = P.STARTERS[0].make();
        send(true);
      }
    }, true);

    return {
      apply(next) {
        const own = next.hexpulseShape === 'pattern';
        markActive($('hexpulseShape'), next.hexpulseShape || 'fill');
        $('hexEdit').hidden = !own;
        $('hexCta').hidden = own;
        $('hexpulseSizeRow').hidden = own;
        // Mid-stroke the editor is ahead of the settings; don't snap back.
        if (!stroke && (performance.now() - lastSent > 400 || !sendTimer)) {
          const incoming = P.normalise(next.hexpulsePattern);
          if (incoming !== pattern) pattern = incoming;
        }
        draw();
      },
      draw,
    };
  })();
  window.addEventListener('resize', () => hexEditor.draw());
  // The card under Shape: the same as picking "Draw my own", then the editor in view.
  $('hexCtaOpen').addEventListener('click', () => {
    $('hexpulseShape').querySelector('[data-value="pattern"]').click();
    setTimeout(() => $('hexEdit').scrollIntoView({ block: 'start', behavior: 'smooth' }), 120);
  });

  /* -------------------------------------------------------------- hooks */

  const baseApply = features.apply.bind(features);
  const baseFrame = features.frame.bind(features);

  features.apply = function (next) {
    baseApply(next);
    for (const key of Object.keys(SEGMENTS)) markActive($(key), next[key]);
    // Which player only matters when it's in one.
    $('cassetteDeckField').hidden = next.cassetteSetup !== 'deck';
    $('cdPlayerField').hidden = next.cdSetup !== 'player';
    // The Song wheel is just the disc and the songs, like the Vinyl's.
    $('cdSetupRow').hidden = next.cdView === 'wheel';
    hexEditor.apply(next);
  };

  features.frame = function (f, frameStep, time, live) {
    baseFrame(f, frameStep, time, live);
    step = frameStep;
    for (const kind of KINDS) {
      if (!$(kind).hidden) draw(panelScenes[kind], kind);
    }
  };

  WIDGETS.push(...CARDS);
  if ($('widgetGrid').children.length) buildWidgetGrid();
  
  if (settings) applySettings(settings);
})();
