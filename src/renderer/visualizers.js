'use strict';

(function () {

  /**
   * Drawing routines. Each one receives the same immutable frame description and
   * is responsible only for painting it, so styles can be swapped at any time.
   *
   * frame = { ctx, width, height, bands, peaks, wave, level, bass, mid, treble,
   *           beat, time, theme, glow, density }
   */

  /* ------------------------------------------------------------------ helpers */

  function hexToRgb(hex) {
    const value = hex.replace('#', '');
    const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value;
    const int = parseInt(full, 16);
    return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
  }

  const rgbaCache = new Map();

  function rgba(hex, alpha) {
    const key = hex + '|' + alpha;
    let value = rgbaCache.get(key);
    if (value === undefined) {
      const [r, g, b] = hexToRgb(hex);
      value = `rgba(${r}, ${g}, ${b}, ${alpha})`;
      if (rgbaCache.size > 512) rgbaCache.clear();
      rgbaCache.set(key, value);
    }
    return value;
  }

  /** Sample a theme's stop list as a continuous ramp. */
  function sampleStops(stops, t) {
    const clamped = Math.min(1, Math.max(0, t));
    const scaled = clamped * (stops.length - 1);
    const index = Math.min(stops.length - 2, Math.floor(scaled));
    const local = scaled - index;
    const a = hexToRgb(stops[index]);
    const b = hexToRgb(stops[index + 1]);
    return `rgb(${Math.round(a[0] + (b[0] - a[0]) * local)}, ${Math.round(
      a[1] + (b[1] - a[1]) * local,
    )}, ${Math.round(a[2] + (b[2] - a[2]) * local)})`;
  }

  // Gradients only change when the theme or the geometry does, but building
  // one allocates and parses colours, so they are kept between frames.
  const gradientCache = new Map();

  function linearGradient(ctx, stops, x0, y0, x1, y1, alpha = 1) {
    const key = stops.join('') + x0 + ',' + y0 + ',' + x1 + ',' + y1 + ',' + alpha;
    const cached = gradientCache.get(key);
    if (cached) return cached;

    const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
    stops.forEach((stop, index) => {
      gradient.addColorStop(index / (stops.length - 1), rgba(stop, alpha));
    });
    // Geometry changes on resize, so the cache must not grow without bound.
    if (gradientCache.size > 48) gradientCache.clear();
    gradientCache.set(key, gradient);
    return gradient;
  }

  // Resampling runs several times a frame; handing back a shared buffer per
  // size keeps the render loop free of allocations.
  const scratch = new Map();

  function buffer(key, count) {
    const id = key + count;
    let value = scratch.get(id);
    if (!value || value.length !== count) {
      value = new Float32Array(count);
      scratch.set(id, value);
    }
    return value;
  }

  /** Resample a band array down (or up) to `count` values. */
  function resample(source, count, key) {
    const out = buffer(key || 'a', count);
    const ratio = source.length / count;
    for (let i = 0; i < count; i++) {
      const from = Math.floor(i * ratio);
      const to = Math.max(from + 1, Math.floor((i + 1) * ratio));
      let peak = 0;
      for (let j = from; j < to && j < source.length; j++) {
        if (source[j] > peak) peak = source[j];
      }
      out[i] = peak;
    }
    return out;
  }

  function applyGlow(ctx, colour, amount) {
    ctx.shadowColor = colour;
    ctx.shadowBlur = amount;
  }

  function clearGlow(ctx) {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
  }

  /**
   * Dissolve whatever was drawn as it approaches the canvas edge.
   *
   * The widget floats directly on the wallpaper, so anything that runs off the
   * side — a glow, an aurora blob, the end of a bar row — would otherwise stop
   * against an invisible rectangle and give the box away. Four linear wipes in
   * destination-out fade each edge; the overlaps round the corners off for free.
   */
  function featherEdges(ctx, width, height) {
    const inset = Math.max(6, Math.min(width, height) * 0.085);
    const opaque = 'rgba(0, 0, 0, 1)';
    const clear = 'rgba(0, 0, 0, 0)';

    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';

    const wipe = (x0, y0, x1, y1, x, y, w, h) => {
      const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
      gradient.addColorStop(0, opaque);
      gradient.addColorStop(1, clear);
      ctx.fillStyle = gradient;
      ctx.fillRect(x, y, w, h);
    };

    wipe(0, 0, inset, 0, 0, 0, inset, height);
    wipe(width, 0, width - inset, 0, width - inset, 0, inset, height);
    wipe(0, 0, 0, inset, 0, 0, width, inset);
    wipe(0, height, 0, height - inset, 0, height - inset, width, inset);

    ctx.restore();
  }

  /**
   * Circular falloff from the centre. Edge feathering alone leaves a big soft
   * field looking like a rounded rectangle, because that is the shape it is
   * being cut to; this dissolves it outward instead, which reads as light.
   */
  function radialFalloff(ctx, width, height, innerRatio) {
    const cx = width / 2;
    const cy = height / 2;
    const outer = Math.hypot(width, height) / 2;
    const gradient = ctx.createRadialGradient(cx, cy, outer * innerRatio, cx, cy, outer);
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 1)');

    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  /** A rule that fades out at both ends instead of stopping dead. */
  function fadedRule(ctx, x0, x1, y, alpha) {
    const gradient = ctx.createLinearGradient(x0, y, x1, y);
    gradient.addColorStop(0, rgba('#ffffff', 0));
    gradient.addColorStop(0.5, rgba('#ffffff', alpha));
    gradient.addColorStop(1, rgba('#ffffff', 0));
    ctx.strokeStyle = gradient;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, y + 0.5);
    ctx.lineTo(x1, y + 0.5);
    ctx.stroke();
  }

  /**
   * Rotation for the ring, integrated rather than derived from absolute time,
   * so it can speed up with the music without jumping. Advanced once per
   * distinct timestamp, since a page may draw several canvases per frame.
   */
  let spin = 0;
  let spinAt = 0;

  function advanceSpin(frame) {
    if (frame.time !== spinAt) {
      const dt = spinAt ? Math.min(50, Math.max(4, frame.time - spinAt)) : 16.667;
      spinAt = frame.time;
      spin += (0.00022 + frame.level * 0.0012) * dt;
    }
    return spin;
  }

  // Enough colour steps that the ring still reads as a gradient.
  const RING_COLOUR_GROUPS = 14;

  /* --------------------------------------------------------------------- bars */

  function drawBars(frame) {
    const { ctx, width, height, theme, glow, beat } = frame;
    const padX = width * 0.09;
    const padTop = height * 0.16;
    const baseline = height * 0.80;

    const density = frame.density || 1;
    const count = Math.max(14, Math.min(84, Math.round(((width - padX * 2) * density) / 9)));
    const values = resample(frame.bands, count, 'v');
    const peaks = resample(frame.peaks, count, 'p');

    const slot = (width - padX * 2) / count;
    const barWidth = Math.max(2, slot * 0.62);
    const radius = barWidth / 2;
    const maxHeight = baseline - padTop;

    const gradient = linearGradient(ctx, theme.stops, 0, baseline, 0, padTop);

    // Reflection first so the bars sit on top of their own glow.
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = linearGradient(ctx, theme.stops, 0, baseline, 0, baseline + maxHeight * 0.4, 1);
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const h = values[i] * maxHeight * 0.34;
      if (h < 1) continue;
      const x = padX + i * slot + (slot - barWidth) / 2;
      ctx.roundRect(x, baseline + 4, barWidth, h, radius);
    }
    ctx.fill();
    ctx.restore();

    // Reflection fade.
    const fade = ctx.createLinearGradient(0, baseline, 0, height);
    fade.addColorStop(0, 'rgba(0, 0, 0, 0)');
    fade.addColorStop(1, 'rgba(0, 0, 0, 1)');
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = fade;
    ctx.fillRect(0, baseline, width, height - baseline);
    ctx.restore();

    ctx.save();
    if (glow) applyGlow(ctx, rgba(theme.glow, 0.55), 10 + beat * 14);
    ctx.fillStyle = gradient;
    // One path for every bar: a shadowed fill is rasterised per call, so this
    // is the difference between one blur pass and several dozen.
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const h = Math.max(barWidth * 0.5, values[i] * maxHeight);
      const x = padX + i * slot + (slot - barWidth) / 2;
      ctx.roundRect(x, baseline - h, barWidth, h, radius);
    }
    ctx.fill();
    ctx.restore();

    // Peak markers hang above each bar and drift back down.
    ctx.save();
    ctx.fillStyle = rgba('#ffffff', 0.32);
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const h = peaks[i] * maxHeight;
      if (h < barWidth) continue;
      const x = padX + i * slot + (slot - barWidth) / 2;
      ctx.roundRect(x, baseline - h - 3, barWidth, 2, 1);
    }
    ctx.fill();
    ctx.restore();

    // Baseline rule, fading out at both ends.
    ctx.save();
    fadedRule(ctx, padX, width - padX, baseline, 0.10);
    ctx.restore();

    featherEdges(ctx, width, height);
  }


  /* ------------------------------------------------------------------- mirror */

  /**
   * The spectrum mirrored about a centre line. Symmetric shapes hold together
   * when the widget is stretched right across a screen, where a row of bars
   * growing off one edge starts to look lopsided.
   */
  function drawMirror(frame) {
    const { ctx, width, height, theme, glow, beat } = frame;
    const padX = width * 0.05;
    const cy = height * 0.5;
    const usable = width - padX * 2;

    const density = frame.density || 1;
    const count = Math.max(16, Math.min(120, Math.round((usable * density) / 8)));
    const values = resample(frame.bands, count, 'v');
    const peaks = resample(frame.peaks, count, 'p');

    const slot = usable / count;
    const barWidth = Math.max(2, slot * 0.58);
    const radius = barWidth / 2;
    const maxReach = height * 0.42;

    ctx.save();
    if (glow) applyGlow(ctx, rgba(theme.glow, 0.5), 9 + beat * 14);
    ctx.fillStyle = linearGradient(ctx, theme.stops, padX, 0, width - padX, 0);

    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const reach = Math.max(barWidth * 0.5, values[i] * maxReach);
      const x = padX + i * slot + (slot - barWidth) / 2;
      ctx.roundRect(x, cy - reach, barWidth, reach * 2, radius);
    }
    ctx.fill();
    ctx.restore();

    // Peak ghosts above and below, so the shape keeps its outline on a decay.
    ctx.save();
    ctx.fillStyle = rgba('#ffffff', 0.26);
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const reach = peaks[i] * maxReach;
      if (reach < barWidth) continue;
      const x = padX + i * slot + (slot - barWidth) / 2;
      ctx.roundRect(x, cy - reach - 3, barWidth, 2, 1);
      ctx.roundRect(x, cy + reach + 1, barWidth, 2, 1);
    }
    ctx.fill();
    ctx.restore();

    featherEdges(ctx, width, height);
  }

  /* ------------------------------------------------------------------- blocks */

  /**
   * An LED matrix: every band is a column of cells that light from the bottom
   * up. The unlit cells stay faintly visible so the grid reads as a physical
   * panel rather than floating dashes.
   */
  function drawBlocks(frame) {
    const { ctx, width, height, theme, glow, beat } = frame;
    const padX = width * 0.05;
    const padY = height * 0.12;
    const usable = width - padX * 2;
    const tall = height - padY * 2;

    const density = frame.density || 1;
    const columns = Math.max(10, Math.min(80, Math.round((usable * density) / 16)));
    const rows = Math.max(6, Math.min(22, Math.round(tall / 18)));

    const values = resample(frame.bands, columns, 'v');
    const peaks = resample(frame.peaks, columns, 'p');

    const slotX = usable / columns;
    const slotY = tall / rows;
    const cellW = Math.max(2, slotX * 0.76);
    const cellH = Math.max(2, slotY * 0.66);
    const radius = Math.min(cellW, cellH) * 0.28;

    // Unlit grid first, as a single path so it costs one fill. It fades out
    // toward the top, where cells are rarely reached, so a wide panel
    // dissolves instead of sitting there as a dark rectangle.
    ctx.save();
    const grid = ctx.createLinearGradient(0, padY, 0, padY + tall);
    grid.addColorStop(0, rgba('#ffffff', 0.012));
    grid.addColorStop(0.55, rgba('#ffffff', 0.042));
    grid.addColorStop(1, rgba('#ffffff', 0.075));
    ctx.fillStyle = grid;
    ctx.beginPath();
    for (let c = 0; c < columns; c++) {
      const x = padX + c * slotX + (slotX - cellW) / 2;
      for (let r = 0; r < rows; r++) {
        const y = padY + tall - (r + 1) * slotY + (slotY - cellH) / 2;
        ctx.roundRect(x, y, cellW, cellH, radius);
      }
    }
    ctx.fill();
    ctx.restore();

    // Lit cells, coloured by how high up the column they sit.
    ctx.save();
    if (glow) applyGlow(ctx, rgba(theme.glow, 0.45), 7 + beat * 12);
    for (let r = 0; r < rows; r++) {
      const level = r / Math.max(1, rows - 1);
      ctx.fillStyle = sampleStops(theme.stops, level);
      ctx.beginPath();
      let any = false;
      for (let c = 0; c < columns; c++) {
        const lit = Math.round(values[c] * rows);
        if (r >= lit) continue;
        const x = padX + c * slotX + (slotX - cellW) / 2;
        const y = padY + tall - (r + 1) * slotY + (slotY - cellH) / 2;
        ctx.roundRect(x, y, cellW, cellH, radius);
        any = true;
      }
      if (any) ctx.fill();
    }
    ctx.restore();

    // The cell a column reached most recently, held brighter as it falls back.
    ctx.save();
    ctx.fillStyle = rgba('#ffffff', 0.55);
    ctx.beginPath();
    for (let c = 0; c < columns; c++) {
      const top = Math.round(peaks[c] * rows) - 1;
      if (top < 0) continue;
      const x = padX + c * slotX + (slotX - cellW) / 2;
      const y = padY + tall - (top + 1) * slotY + (slotY - cellH) / 2;
      ctx.roundRect(x, y, cellW, cellH, radius);
    }
    ctx.fill();
    ctx.restore();

    featherEdges(ctx, width, height);
  }

  /* --------------------------------------------------------------------- ring */

  function drawRing(frame) {
    const { ctx, width, height, theme, glow, bass, beat, time } = frame;
    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.min(width, height) * 0.26;
    const maxSpoke = Math.min(width, height) * 0.19;

    const half = Math.max(18, Math.min(84, Math.round(48 * (frame.density || 1))));
    const values = resample(frame.bands, half, 'v');

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(advanceSpin(frame));

    // Mirrored spokes make the ring symmetric regardless of the spectrum shape.
    //
    // They are grouped into a handful of colour bands rather than stroked one
    // by one: a shadowed stroke is rasterised per call, so ~100 of them means
    // ~100 blur passes a frame. The banding is invisible against a gradient
    // that only shifts a few degrees of hue across the whole ring.
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(2, ((Math.PI * radius) / half) * 0.5);
    if (glow) applyGlow(ctx, rgba(theme.glow, 0.5), 8 + beat * 16);

    const groups = Math.min(RING_COLOUR_GROUPS, half);
    for (let group = 0; group < groups; group++) {
      ctx.strokeStyle = sampleStops(theme.stops, group / Math.max(1, groups - 1));
      ctx.beginPath();

      for (let i = 0; i < half; i++) {
        const t = i / (half - 1);
        if (Math.min(groups - 1, Math.floor(t * groups)) !== group) continue;

        const length = maxSpoke * values[i];
        const outer = radius + Math.max(1.5, length);
        for (let side = 0; side < 2; side++) {
          const angle = (side === 0 ? t : -t) * Math.PI - Math.PI / 2;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          ctx.moveTo(cos * radius, sin * radius);
          ctx.lineTo(cos * outer, sin * outer);
        }
      }
      ctx.stroke();
    }
    clearGlow(ctx);

    // Inner disc breathes with the low end.
    const core = radius * (0.74 + bass * 0.16 + beat * 0.05);
    const disc = ctx.createRadialGradient(0, 0, core * 0.1, 0, 0, core);
    disc.addColorStop(0, rgba(theme.stops[0], 0.45));
    disc.addColorStop(1, rgba(theme.stops[theme.stops.length - 1], 0.04));
    ctx.fillStyle = disc;
    ctx.beginPath();
    ctx.arc(0, 0, core, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = rgba('#ffffff', 0.16 + beat * 0.2);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(0, 0, radius - 5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();

    featherEdges(ctx, width, height);
  }

  /* --------------------------------------------------------------------- halo */

  /**
   * The spectrum in a ring round the album cover, bass at the top and
   * mirrored down both sides. The cover breathes with the kick. Pages that
   * have no cover to hand (frame.cover unset) get a soft disc of colour.
   */
  function drawHalo(frame) {
    const { ctx, width, height, theme, glow, bass, beat } = frame;
    if (width < 2 || height < 2) return;
    const cx = width / 2;
    const cy = height / 2;
    const inner = Math.min(width, height) * 0.24 * (1 + beat * 0.04);
    const reach = Math.min(width, height) * 0.22;
    const half = Math.max(24, Math.min(80, Math.round(56 * (frame.density || 1))));
    const values = resample(frame.bands, half, 'halo');
    const total = half * 2;
    const arc = (Math.PI * 2) / total;
    const turn = advanceSpin(frame);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // Ends inside the canvas, or the edges slice the wash off flat top and bottom.
    const washR = Math.max(inner * 0.9, Math.min(inner + reach * 1.2, Math.min(width, height) * 0.5));
    const wash = ctx.createRadialGradient(cx, cy, inner * 0.8, cx, cy, washR);
    wash.addColorStop(0, rgba(theme.glow, Math.min(1, 0.18 + bass * 0.25 + beat * 0.15)));
    wash.addColorStop(1, rgba(theme.glow, 0));
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, width, height);

    // Grouped by colour, as in the ring, so the glow costs a few passes, not one per bar.
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1.5, inner * arc * 0.55);
    if (glow) applyGlow(ctx, rgba(theme.glow, 0.5), 6 + beat * 12);
    const groups = Math.min(RING_COLOUR_GROUPS, half);
    for (let group = 0; group < groups; group++) {
      ctx.strokeStyle = sampleStops(theme.stops, group / Math.max(1, groups - 1));
      ctx.beginPath();
      for (let i = 0; i < half; i++) {
        const t = i / (half - 1);
        if (Math.min(groups - 1, Math.floor(t * groups)) !== group) continue;
        const outer = inner + 6 + Math.max(1.5, values[i] * reach);
        for (let side = 0; side < 2; side++) {
          const a = (side === 0 ? i : total - 1 - i) * arc - Math.PI / 2 + turn;
          const cos = Math.cos(a);
          const sin = Math.sin(a);
          ctx.moveTo(cx + cos * (inner + 4), cy + sin * (inner + 4));
          ctx.lineTo(cx + cos * outer, cy + sin * outer);
        }
      }
      ctx.stroke();
    }
    clearGlow(ctx);
    ctx.restore();

    const cover = frame.cover;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, inner, 0, Math.PI * 2);
    ctx.clip();
    if (cover && cover.complete && cover.naturalWidth) {
      const scale = (inner * 2) / Math.min(cover.naturalWidth, cover.naturalHeight);
      const dw = cover.naturalWidth * scale;
      const dh = cover.naturalHeight * scale;
      ctx.drawImage(cover, cx - dw / 2, cy - dh / 2, dw, dh);
    } else {
      const disc = ctx.createRadialGradient(cx, cy - inner * 0.3, 0, cx, cy, inner);
      disc.addColorStop(0, rgba(theme.stops[theme.stops.length - 1], 0.5));
      disc.addColorStop(1, rgba(theme.stops[0], 0.15));
      ctx.fillStyle = disc;
      ctx.fillRect(cx - inner, cy - inner, inner * 2, inner * 2);
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, inner, 0, Math.PI * 2);
    ctx.strokeStyle = rgba('#ffffff', Math.min(1, 0.18 + beat * 0.3));
    ctx.lineWidth = 1.5;
    ctx.stroke();

    featherEdges(ctx, width, height);
  }

  /* ----------------------------------------------------------------- waveform */

  function drawWave(frame) {
    const { ctx, width, height, theme, glow, wave, level, beat } = frame;
    const cy = height / 2;
    const padX = width * 0.08;
    const usable = width - padX * 2;

    // Three passes at decreasing amplitude give the line depth without needing
    // any real blur.
    const layers = [
      { scale: 1.0, alpha: 0.95, lineWidth: 2.4 },
      { scale: 0.62, alpha: 0.45, lineWidth: 1.6 },
      { scale: 0.32, alpha: 0.22, lineWidth: 1.2 },
    ];

    const amplitude = height * 0.30 * (0.35 + level * 0.9);
    const samples = Math.max(2, Math.min(wave.length, Math.round(usable * (frame.density || 1))));

    for (const layer of layers) {
      ctx.save();
      ctx.globalAlpha = layer.alpha;
      ctx.lineWidth = layer.lineWidth;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = linearGradient(ctx, theme.stops, padX, 0, width - padX, 0);
      if (glow && layer.scale === 1) applyGlow(ctx, rgba(theme.glow, 0.6), 10 + beat * 14);

      ctx.beginPath();
      for (let i = 0; i < samples; i++) {
        const t = i / (samples - 1);
        const x = padX + t * usable;
        // Taper the ends so the trace does not clip against the card edge.
        const envelope = Math.sin(t * Math.PI);
        const y = cy + wave[Math.round(t * (wave.length - 1))] * amplitude * layer.scale * envelope;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    fadedRule(ctx, padX, width - padX, cy, 0.08);
    ctx.restore();

    featherEdges(ctx, width, height);
  }

  /* ------------------------------------------------------------------- aurora */

  function drawAurora(frame) {
    const { ctx, width, height, theme, bass, mid, treble, beat, time } = frame;
    const t = time * 0.0004;

    const blobs = [
      { energy: bass, phase: 0, speed: 1.0, size: 0.44, stop: 0 },
      { energy: mid, phase: 2.1, speed: 1.35, size: 0.36, stop: 0.5 },
      { energy: treble, phase: 4.2, speed: 1.7, size: 0.29, stop: 1 },
    ];

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.filter = 'blur(12px)';

    for (const blob of blobs) {
      const wobble = 0.16 + blob.energy * 0.3;
      const x = width * (0.5 + Math.cos(t * blob.speed + blob.phase) * wobble);
      const y = height * (0.5 + Math.sin(t * blob.speed * 1.3 + blob.phase) * wobble);
      const radius = Math.min(width, height) * blob.size * (0.5 + blob.energy * 0.55 + beat * 0.08);

      const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
      const colour = sampleStops(theme.stops, blob.stop);
      gradient.addColorStop(0, colour.replace('rgb(', 'rgba(').replace(')', `, ${0.52 + blob.energy * 0.35})`));
      gradient.addColorStop(0.55, colour.replace('rgb(', 'rgba(').replace(')', ', 0.18)'));
      gradient.addColorStop(1, colour.replace('rgb(', 'rgba(').replace(')', ', 0)'));

      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    radialFalloff(ctx, width, height, 0.42);

    // A mirrored spectrum silhouette along the bottom keeps the style readable
    // as a *music* visualizer rather than drifting into screensaver territory.
    const half = Math.max(12, Math.min(52, Math.round(30 * (frame.density || 1))));
    const values = resample(frame.bands, half, 'v');
    const points = [];
    // Past the bottom edge on purpose: a visible flat base would read as a slab.
    const baseline = height * 1.04;
    const maxRise = height * 0.52;
    const total = half * 2;

    for (let i = 0; i < total; i++) {
      // Bass meets in the middle and the highs run out to both edges.
      const index = i < half ? half - 1 - i : i - half;
      points.push({
        x: (i / (total - 1)) * width,
        y: baseline - Math.pow(values[index], 1.1) * maxRise,
      });
    }

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, baseline);
    traceSmooth(ctx, points);
    ctx.lineTo(width, baseline);
    ctx.closePath();

    // Additive so the silhouette glows through the colour fields behind it.
    const fill = ctx.createLinearGradient(0, baseline - maxRise, 0, baseline);
    fill.addColorStop(0, rgba(theme.stops[theme.stops.length - 1], 0.78));
    fill.addColorStop(0.45, rgba(theme.stops[1] || theme.stops[0], 0.46));
    fill.addColorStop(1, rgba(theme.stops[0], 0));
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';

    // Bright crest so the silhouette keeps a crisp edge over the blobs.
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    traceSmooth(ctx, points);
    ctx.strokeStyle = rgba('#ffffff', 0.55 + beat * 0.3);
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    applyGlow(ctx, rgba(theme.glow, 0.7), 8 + beat * 12);
    ctx.stroke();
    ctx.restore();

    featherEdges(ctx, width, height);
  }

  /** Quadratic smoothing through point midpoints — no cusps, no overshoot. */
  function traceSmooth(ctx, points) {
    ctx.lineTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length - 1; i++) {
      const midX = (points[i].x + points[i + 1].x) / 2;
      const midY = (points[i].y + points[i + 1].y) / 2;
      ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x, last.y);
  }

  /**
   * With nothing playing everything would sit perfectly still and look
   * broken, so the display breathes on a slow synthetic curve instead.
   */
  function fillAmbient(bands, peaks, wave, time) {
    for (let i = 0; i < bands.length; i++) {
      const p = i / (bands.length - 1);
      const value =
        0.055 +
        0.042 * Math.sin(time * 0.0019 + p * 6.8) +
        0.026 * Math.sin(time * 0.0011 - p * 3.1);
      bands[i] = Math.max(0.015, value * (1 - p * 0.45));
      peaks[i] = bands[i];
    }
    for (let i = 0; i < wave.length; i++) {
      const p = i / (wave.length - 1);
      wave[i] =
        0.1 * Math.sin(time * 0.0026 + p * Math.PI * 4) +
        0.05 * Math.sin(time * 0.0015 - p * Math.PI * 7);
    }
  }

  function drawBraid({ ctx, width, height, theme, wave, time, bass, density, glow }) {
    const count = Math.max(36, Math.min(156, Math.round(width * (density || 1) / 4)));
    ctx.save();
    ctx.strokeStyle = linearGradient(ctx, theme.stops, 0, 0, width, 0);
    ctx.lineWidth = Math.max(1, height / 160);
    if (glow) applyGlow(ctx, theme.glow, 5);
    for (let strand = 0; strand < 5; strand++) {
      ctx.beginPath();
      ctx.globalAlpha = 1 - strand * 0.16;
      for (let i = 0; i <= count; i++) {
        const p = i / count;
        const sample = wave[Math.floor(p * (wave.length - 1))];
        const twist = Math.sin(p * 13 - time * 0.0016 + strand * 0.68);
        const offset = (0.12 + 0.17 * bass) * twist + sample * 0.16;
        ctx.lineTo(width * (0.05 + p * 0.9), height * (0.5 + Math.sin(Math.PI * p) * offset));
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawPrism({ ctx, width, height, theme, bands, beat, time, density, glow }) {
    const size = Math.min(width, height);
    const spokes = Math.max(12, Math.min(64, Math.round(32 * (density || 1))));
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.strokeStyle = linearGradient(ctx, theme.stops, -size / 2, 0, size / 2, 0);
    ctx.lineWidth = Math.max(1, size / 210);
    if (glow) applyGlow(ctx, theme.glow, 4);
    for (let layer = 0; layer < 4; layer++) {
      ctx.beginPath();
      ctx.globalAlpha = 1 - layer * 0.19;
      for (let i = 0; i < spokes; i++) {
        const angle = i * Math.PI * 2 / spokes + time * 0.00022 + layer * 0.12;
        const bin = Math.floor(Math.abs(2 * i / spokes - 1) * (bands.length - 1));
        const radius = size * (0.12 + layer * 0.043 + bands[bin] * 0.16 + beat * 0.04);
        ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
  }

  // Each preview owns its history. Closed windows and discarded canvases can be collected.
  const cascades = new WeakMap();
  function drawCascade({ ctx, width, height, time, bands, theme, density }) {
    let history = cascades.get(ctx);
    const columns = Math.min(72, Math.max(16, Math.round(width * (density || 1) / 10)));
    const rows = 18;
    if (!history || history.columns !== columns || time - history.time > 1500) {
      history = { columns, time: -Infinity, samples: new Float32Array(rows * columns) };
      cascades.set(ctx, history);
    }
    const data = history.samples;
    if (time - history.time >= 55) {
      data.copyWithin(columns, 0, data.length - columns);
      for (let i = 0; i < columns; i++) data[i] = bands[Math.floor(i * bands.length / columns)];
      history.time = time;
    }
    ctx.save();
    ctx.fillStyle = linearGradient(ctx, theme.stops, 0, 0, width, 0);
    const spacing = width * 0.9 / columns;
    for (let row = 0; row < rows; row++) {
      ctx.globalAlpha = (1 - row / rows) * 0.95;
      ctx.beginPath();
      for (let col = 0; col < columns; col++) {
        const value = data[row * columns + col];
        if (value < 0.012) continue;
        const radius = Math.min(spacing, height / rows) * (0.08 + value * 0.4);
        const x = width * 0.05 + (col + 0.5) * spacing;
        const y = height * (0.07 + row * 0.048);
        ctx.moveTo(x + radius, y);
        ctx.arc(x, y, radius, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    ctx.restore();
  }

  window.PulseVisualizers = {
    braid: drawBraid,
    prism: drawPrism,
    cascade: drawCascade,
    bars: drawBars,
    mirror: drawMirror,
    blocks: drawBlocks,
    ring: drawRing,
    halo: drawHalo,
    wave: drawWave,
    aurora: drawAurora,
    fillAmbient,
    // For the box widgets in src/boxviz, which draw in the same language.
    helpers: { rgba, sampleStops, resample, featherEdges, radialFalloff },
  };
})();

