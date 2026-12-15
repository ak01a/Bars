'use strict';

/**
 *
 *
 * Every cell listens to one slice of the sound, picked by how far it is from
 * the middle: the bass in the centre, the highs at the rim, so the comb
 * glows outward as the mix fills in. Each kick sends a wave of light rippling
 * out across the cells, from the middle or from a cell picked at random
 * (hexpulseFrom). Loud kicks send stronger waves that travel further.
 *
 * There is no box: the comb thins out towards the edges and fades away.
 *
 * Or the comb is the user's own pattern (hexpulseShape 'pattern'): cells
 * painted in the dashboard's editor, fitted to the box. Each painted cell
 * listens by its distance from the pattern's middle, or to the bass, the
 * mids or the highs if it was painted with that brush.
 *
 * Settings: hexpulseSize (small | medium | large cells), hexpulseFrom
 * (centre | scattered), hexpulseGrid (the faint comb shows when it's quiet),
 * hexpulseColorMode (art | widget), hexpulseShape (fill | pattern),
 * hexpulsePattern (see WeyvHexPattern below).
 *
 * Registers with WeyvLab (scenes.js). audio and extra are as in retro.js.
 */
(function () {
  const { stopsOf, along, css, fit } = window.WeyvLab.tools;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const SIZES = { small: 11, medium: 17, large: 26 };
  const SLICES = 24;
  const MAX_WAVES = 8;

  /* --------------------------------------------------------------- patterns */

  /*
   * A pattern is a grid of pointy-topped hexagons in offset rows, COLS wide
   * and ROWS tall; odd rows sit half a cell to the right and are one cell
   * shorter, so the grid mirrors exactly both ways. It is stored as one
   * character per cell, row by row (COLS per row, the last one unused on odd
   * rows): '0' empty, '1' listens by distance, '2' bass, '3' mids, '4' highs.
   */
  const COLS = 17;
  const ROWS = 13;
  const ROOT3 = Math.sqrt(3);
  const EMPTY = '0'.repeat(COLS * ROWS);
  // The slices each brush listens to.
  const BAND_SLICES = { 2: [0, 5], 3: [7, 14], 4: [15, SLICES - 1] };

  const colsIn = (row) => (row % 2 ? COLS - 1 : COLS);
  const inGrid = (col, row) => row >= 0 && row < ROWS && col >= 0 && col < colsIn(row);

  /** A cell's centre with a cell radius of 1, the grid's middle at 0,0. */
  function unit(col, row) {
    return {
      x: (col - (COLS - 1) / 2) * ROOT3 + (row % 2 ? ROOT3 / 2 : 0),
      y: (row - (ROWS - 1) / 2) * 1.5,
    };
  }

  function normalise(pattern) {
    const text = typeof pattern === 'string' ? pattern.replace(/[^0-4]/g, '') : '';
    let out = (text + EMPTY).slice(0, COLS * ROWS).split('');
    for (let row = 1; row < ROWS; row += 2) out[row * COLS + COLS - 1] = '0';
    return out.join('');
  }

  function get(pattern, col, row) {
    return inGrid(col, row) ? Number(pattern[row * COLS + col]) || 0 : 0;
  }

  function set(pattern, col, row, band) {
    if (!inGrid(col, row)) return pattern;
    const i = row * COLS + col;
    return pattern.slice(0, i) + String(band) + pattern.slice(i + 1);
  }

  /** The cells a brush lands on: the one touched, plus its mirror images. */
  function mirrored(col, row, mode) {
    const out = [[col, row]];
    const flipX = (c, r) => [colsIn(r) - 1 - c, r];
    const flipY = (c, r) => [c, ROWS - 1 - r];
    if (mode === 'x' || mode === 'both') out.push(flipX(col, row));
    if (mode === 'both') {
      out.push(flipY(col, row));
      out.push(flipY(...flipX(col, row)));
    }
    return out;
  }

  /** Every painted cell: [{ col, row, band }]. */
  function cellsOf(pattern) {
    const text = normalise(pattern);
    const out = [];
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < colsIn(row); col++) {
        const band = Number(text[row * COLS + col]);
        if (band) out.push({ col, row, band });
      }
    }
    return out;
  }

  /** Paint every cell where test(x, y) holds; x and y are about -1.5..1.5 by -1..1. */
  function shape(test, band) {
    let text = EMPTY;
    const scale = ((ROWS - 1) / 2) * 1.5;
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < colsIn(row); col++) {
        const { x, y } = unit(col, row);
        const b = test(x / scale, y / scale, col, row);
        if (b) text = set(text, col, row, b === true ? band || 1 : b);
      }
    }
    return text;
  }

  // Ready-made patterns to start from (the editor's Start from buttons).
  const STARTERS = [
    {
      id: 'heart',
      label: 'Heart',
      make: () => shape((x, y) => {
        const X = x * 1.25;
        const Y = -y * 1.25 + 0.2;
        return Math.pow(X * X + Y * Y - 1, 3) - X * X * Y * Y * Y <= 0;
      }),
    },
    {
      id: 'ring',
      label: 'Rings',
      // Bass in the middle, the mids around it, the highs on the rim.
      make: () => shape((x, y) => {
        const d = Math.hypot(x, y);
        if (d < 0.3) return 2;
        if (d > 0.45 && d < 0.66) return 3;
        if (d > 0.8 && d < 1.0) return 4;
        return 0;
      }),
    },
    {
      id: 'diamond',
      label: 'Diamond',
      make: () => shape((x, y) => Math.abs(x) * 0.8 + Math.abs(y) <= 1.02),
    },
    {
      id: 'star',
      label: 'Star',
      make: () => shape((x, y) => {
        const d = Math.hypot(x, y);
        const a = Math.atan2(y, x) + Math.PI / 2;
        const points = Math.pow((Math.cos(5 * a) + 1) / 2, 3);
        return d <= 0.38 + 0.66 * points;
      }),
    },
    {
      id: 'wave',
      label: 'Wave',
      make: () => shape((x, y) => Math.abs(y - 0.5 * Math.sin(x * 2.4)) < 0.27),
    },
    {
      id: 'bars',
      label: 'Equalizer',
      // Columns from the bottom: the bass on the left, the highs on the right.
      make: () => shape((x, y, col) => {
        if (col % 3 === 2) return 0;
        const height = 0.35 + 0.6 * Math.abs(Math.sin(col * 1.7 + 0.6));
        if (y < 1 - height * 2) return 0;
        return col < COLS / 3 ? 2 : col < (COLS * 2) / 3 ? 3 : 4;
      }),
    },
    {
      id: 'cross',
      label: 'Cross',
      make: () => shape((x, y) => Math.abs(Math.abs(x) * 0.75 - Math.abs(y)) < 0.17 && Math.hypot(x, y) < 1.15),
    },
    {
      id: 'full',
      label: 'Every cell',
      make: () => shape(() => true),
    },
  ];

  window.WeyvHexPattern = {
    COLS, ROWS, EMPTY, STARTERS, BAND_SLICES,
    colsIn, inGrid, unit, normalise, get, set, mirrored, cellsOf,
    isEmpty: (pattern) => !/[1-4]/.test(pattern || ''),
  };

  function hexpulse(canvas) {
    const ctx = canvas.getContext('2d');
    let cells = [];
    let layout = '';
    let hexR = 0;
    let corners = [];
    let reachMax = 1;
    // Where a wave from the middle starts: the box's centre, or the pattern's.
    let originX = 0;
    let originY = 0;
    const levels = new Float32Array(SLICES);
    const waves = [];
    let kick = 0;
    let lastBeat = 0;
    let lastWaveAt = -10;

    /** Lay the comb over the box: pointy-topped hexagons in offset rows. */
    function build(W, H, r) {
      hexR = r;
      const w = Math.sqrt(3) * r;
      const h = r * 1.5;
      const cx = W / 2;
      const cy = H / 2;
      const rows = Math.ceil(H / h / 2) + 1;
      const cols = Math.ceil(W / w / 2) + 1;
      const fade = Math.min(W, H) * 0.22;
      cells = [];
      originX = cx;
      originY = cy;
      reachMax = Math.hypot(W / 2, H / 2);
      for (let row = -rows; row <= rows; row++) {
        for (let col = -cols; col <= cols; col++) {
          const x = cx + col * w + (Math.abs(row) % 2 ? w / 2 : 0);
          const y = cy + row * h;
          // An oval falloff as well as the edges, so the comb never reads as a rectangle.
          const q = Math.hypot((x - cx) / (W / 2), (y - cy) / (H / 2));
          const edge = Math.min(clamp(Math.min(x, W - x, y, H - y) / fade, 0, 1), clamp((1.02 - q) / 0.45, 0, 1));
          if (edge <= 0.02) continue;
          const d = Math.hypot(x - cx, y - cy) / reachMax;
          cells.push({ x, y, edge: edge * edge * (3 - 2 * edge), d, slice: Math.min(SLICES - 1, Math.floor(d * SLICES * 1.15)), seed: Math.random() });
        }
      }
      setCorners(r);
    }

    /** The six corners, a touch inside the cell so neighbours show a seam. */
    function setCorners(r) {
      const inner = r * 0.9;
      corners = Array.from({ length: 6 }, (_, i) => {
        const a = Math.PI / 6 + (i * Math.PI) / 3;
        return [Math.cos(a) * inner, Math.sin(a) * inner];
      });
    }

    /** Lay the user's pattern over the box, as big as fits. */
    function buildPattern(W, H, pattern) {
      const painted = window.WeyvHexPattern.cellsOf(pattern);
      const points = painted.map((cell) => ({ ...cell, ...window.WeyvHexPattern.unit(cell.col, cell.row) }));
      // Rubbed out completely: nothing to draw until something is painted.
      if (!points.length) {
        cells = [];
        originX = W / 2;
        originY = H / 2;
        reachMax = Math.hypot(W / 2, H / 2);
        hexR = Math.min(W, H) / 10;
        setCorners(hexR);
        return;
      }
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const p of points) {
        minX = Math.min(minX, p.x - ROOT3 / 2);
        maxX = Math.max(maxX, p.x + ROOT3 / 2);
        minY = Math.min(minY, p.y - 1);
        maxY = Math.max(maxY, p.y + 1);
      }
      const r = Math.min((W * 0.94) / (maxX - minX), (H * 0.94) / (maxY - minY), Math.min(W, H) / 3);
      hexR = r;
      const midX = (minX + maxX) / 2;
      const midY = (minY + maxY) / 2;
      // The pattern's own middle, by its cells, is where waves and the bass start.
      const meanX = points.reduce((sum, p) => sum + p.x, 0) / points.length;
      const meanY = points.reduce((sum, p) => sum + p.y, 0) / points.length;
      originX = W / 2 + (meanX - midX) * r;
      originY = H / 2 + (meanY - midY) * r;
      let far = 0;
      for (const p of points) far = Math.max(far, Math.hypot(p.x - meanX, p.y - meanY));
      reachMax = Math.max(r * 2, (far + 1) * r);
      cells = points.map((p) => {
        const x = W / 2 + (p.x - midX) * r;
        const y = H / 2 + (p.y - midY) * r;
        const d = far ? Math.hypot(p.x - meanX, p.y - meanY) / far : 0;
        const range = BAND_SLICES[p.band];
        const slice = range
          ? range[0] + Math.min(range[1] - range[0], Math.floor(d * (range[1] - range[0] + 1)))
          : Math.min(SLICES - 1, Math.floor(d * SLICES * 0.98));
        return { x, y, edge: 1, d: d * 0.8, slice, seed: Math.random() };
      });
      setCorners(r);
    }

    function hex(x, y, scale) {
      ctx.moveTo(x + corners[0][0] * scale, y + corners[0][1] * scale);
      for (let i = 1; i < 6; i++) ctx.lineTo(x + corners[i][0] * scale, y + corners[i][1] * scale);
      ctx.closePath();
    }

    function follow(bands, step, idle) {
      const usable = Math.max(1, Math.floor((bands?.length || 0) * 0.7));
      const rise = 1 - Math.pow(0.5, step);
      const fall = 1 - Math.pow(0.9, step);
      for (let i = 0; i < SLICES; i++) {
        let v = 0;
        if (usable > 1 && !idle) {
          const from = Math.floor((i / SLICES) * usable);
          const to = Math.max(from + 1, Math.floor(((i + 1) / SLICES) * usable));
          for (let b = from; b < to; b++) v = Math.max(v, bands[b] || 0);
          v = clamp(v * (1 + (i / SLICES) * 0.9), 0, 1);
        }
        levels[i] += (v - levels[i]) * (v > levels[i] ? rise : fall);
      }
    }

    return {
      draw(audio, settings, theme, extra) {
        const dpr = fit(canvas, extra?.dprCap);
        const W = canvas.width;
        const H = canvas.height;
        if (!W || !H) return;
        const step = Math.min(audio.step || 1, 4);
        const t = audio.time || performance.now() / 1000;
        const now = extra?.now || {};
        const rolling = (!!now.playing && !now.paused) || !!extra?.preview;
        const beat = audio.beat || 0;
        kick += (beat - kick) * (1 - Math.pow(0.7, step));

        const size = SIZES[settings?.hexpulseSize] || SIZES.medium;
        // The dashboard's card is small: keep enough cells in it to read as a comb.
        const r = Math.max(5, Math.min(size * dpr, Math.min(W, H) / 7));
        const pattern = settings?.hexpulseShape === 'pattern' ? window.WeyvHexPattern.normalise(settings.hexpulsePattern) : '';
        const own = settings?.hexpulseShape === 'pattern';
        const key = own ? `${W}x${H}:${pattern}` : `${W}x${H}:${r}`;
        if (key !== layout) {
          layout = key;
          if (own) buildPattern(W, H, pattern);
          else build(W, H, r);
        }
        follow(audio.bands, step, !rolling);

        // A kick sends a wave out across the comb.
        if (rolling && beat > 0.5 && lastBeat <= 0.5 && t - lastWaveAt > 0.12) {
          lastWaveAt = t;
          const scattered = settings?.hexpulseFrom === 'scattered';
          const from = scattered && cells.length ? cells[Math.floor(Math.random() * cells.length)] : { x: originX, y: originY };
          const strength = clamp(0.55 + (audio.bass || 0) * 0.6 + (audio.level || 0) * 0.3, 0.4, 1.3);
          waves.push({ x: from.x, y: from.y, at: t, strength, hue: Math.random() });
          if (waves.length > MAX_WAVES) waves.shift();
        }
        lastBeat = beat;
        const speed = reachMax * 1.1;  // px a second
        const band = hexR * 2.6;       // how thick the bright ring is
        for (let i = waves.length - 1; i >= 0; i--) {
          const age = t - waves[i].at;
          if (age < 0 || age * speed > reachMax * 2.2 * waves[i].strength) waves.splice(i, 1);
        }

        const stops = stopsOf(theme);
        const grid = settings?.hexpulseGrid !== false;
        const breathe = rolling ? 0 : 0.5 + 0.5 * Math.sin(t * 0.8);

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, W, H);

        // Cells grouped by how lit they are, so each group is one fill.
        const BUCKETS = 12;
        const lit = Array.from({ length: BUCKETS }, () => []);
        for (const cell of cells) {
          let light = levels[cell.slice] * (0.75 - cell.d * 0.35);
          let tint = cell.d;
          for (const wave of waves) {
            const age = t - wave.at;
            const front = age * speed;
            const dist = Math.hypot(cell.x - wave.x, cell.y - wave.y);
            const off = (dist - front) / band;
            if (off > 1 || off < -3) continue;
            // A sharp leading edge and a softer glow left behind it.
            const k = off > 0 ? 1 - off : Math.exp(off * 1.2);
            const fadeOut = Math.max(0, 1 - front / (reachMax * 2.2 * wave.strength));
            const add = k * wave.strength * fadeOut;
            if (add > light * 0.5) tint = (tint + wave.hue) % 1;
            light += add;
          }
          light = clamp(light, 0, 1.4) * cell.edge;
          if (!rolling) light = Math.max(light, 0.05 * cell.edge * (0.6 + breathe * 0.4));
          const b = Math.min(BUCKETS - 1, Math.floor(clamp(light / 1.2, 0, 1) * (BUCKETS - 1) + 0.5));
          lit[b].push(cell, tint);
        }

        // The faint comb at rest.
        if (grid) {
          ctx.lineWidth = Math.max(1, dpr * 0.8);
          ctx.strokeStyle = css(along(stops, 0.4), 0.09);
          ctx.beginPath();
          for (const cell of cells) if (cell.edge > 0.15) hex(cell.x, cell.y, 1);
          ctx.stroke();
        }

        // The lit cells: colour from the middle outwards, swelling a little
        // and going white-hot the brighter they are.
        for (let b = 1; b < BUCKETS; b++) {
          const group = lit[b];
          if (!group.length) continue;
          const level = b / (BUCKETS - 1);
          // Within a bucket the colour still follows each cell's place: draw
          // in a few colour steps.
          const STEPS = 6;
          for (let s = 0; s < STEPS; s++) {
            ctx.beginPath();
            let any = false;
            for (let i = 0; i < group.length; i += 2) {
              const tint = group[i + 1];
              if (Math.min(STEPS - 1, Math.floor(tint * STEPS)) !== s) continue;
              hex(group[i].x, group[i].y, 0.82 + level * 0.16 + kick * 0.04 * level);
              any = true;
            }
            if (!any) continue;
            const colour = along(stops, (s + 0.5) / STEPS).map((v) => v + (1 - v) * level * level * 0.45);
            ctx.fillStyle = css(colour, clamp(0.08 + level * 0.8, 0, 0.92));
            ctx.fill();
          }
        }

        // A soft bloom over the brightest cells.
        // Capped, since a gradient per cell is the dearest thing drawn here.
        ctx.globalCompositeOperation = 'lighter';
        let blooms = 0;
        for (let b = BUCKETS - 1; b >= BUCKETS - 4; b--) {
          for (let i = 0; i < lit[b].length && blooms < 160; i += 2, blooms++) {
            const cell = lit[b][i];
            const g = hexR * 2.2;
            const colour = along(stops, lit[b][i + 1]);
            const bloom = ctx.createRadialGradient(cell.x, cell.y, 0, cell.x, cell.y, g);
            bloom.addColorStop(0, css(colour, 0.05 * (b - BUCKETS + 5)));
            bloom.addColorStop(1, css(colour, 0));
            ctx.fillStyle = bloom;
            ctx.fillRect(cell.x - g, cell.y - g, g * 2, g * 2);
          }
        }
        ctx.globalCompositeOperation = 'source-over';
      },
    };
  }

  window.WeyvLab.register('hexpulse', hexpulse);
})();
