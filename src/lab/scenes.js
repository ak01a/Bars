'use strict';

/**
 * Murmuration, a widget still in the lab, and the shared helpers for the
 * others (retro.js, cd.js).
 * One drawing module for the widget page (src/lab) and the dashboard's
 * previews, the way src/boxviz/scenes.js serves the box visualizers.
 *
 *   const scene = WeyvLab.create(kind, canvas);
 *   scene.draw(audio, settings, theme, extra);
 *
 * Each scene owns its canvas (a 2D one, for all of them so far).
 * audio is { bass, mid, level, beat, time (s), step (60fps frames) }.
 * extra carries what only some need: the wallpaper's brightness (flock).
 */
(function () {
  const WEYV = ['#8a1cf8', '#2b7cff', '#00e9fb'];

  /** '#rrggbb', '#rgb' or 'rgb(r, g, b)' as [0..1, 0..1, 0..1]. */
  function rgb(colour) {
    const text = String(colour || '').trim();
    const fn = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(text);
    if (fn) return [Number(fn[1]) / 255, Number(fn[2]) / 255, Number(fn[3]) / 255];
    let hex = text.replace('#', '');
    if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
    const n = parseInt(hex.slice(0, 6), 16);
    if (!Number.isFinite(n)) return [0.5, 0.5, 0.5];
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function stopsOf(theme) {
    const stops = theme && Array.isArray(theme.stops) && theme.stops.length >= 2 ? theme.stops : WEYV;
    return stops.map(rgb);
  }

  /** A colour along the stops, x in 0..1. */
  function along(stops, x) {
    const at = Math.min(0.9999, Math.max(0, x)) * (stops.length - 1);
    const i = Math.floor(at);
    const f = at - i;
    return stops[i].map((v, k) => v + (stops[i + 1][k] - v) * f);
  }

  const css = ([r, g, b], a) => `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;

  /** Match the canvas to its laid-out size. Returns its device pixel ratio. */
  function fit(canvas, cap) {
    const dpr = Math.min(cap || 2, window.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (w && h && (canvas.width !== w || canvas.height !== h)) {
      canvas.width = w;
      canvas.height = h;
    }
    return dpr;
  }

  /* ----------------------------------------------------------- murmuration */

  /*
   * Thousands of starlings flocking as one, moved by the music the way a real
   * flock is moved by a predator:
   *
   *  - Loudness sets its size and pace. Quiet music draws it into a tight,
   *    slow ball; loud music spreads it wide and fast, swooping further.
   *  - Every kick sends a ripple through it (murmurRipples): the agitation
   *    wave real flocks show, a band of birds banking at once that sweeps
   *    across in a split second. The banking birds catch the light, in the
   *    theme's colour, so the beat can be seen running through the flock.
   *  - A sudden jump in the music sends a falcon diving through (murmurHawk),
   *    and the flock splits around it and closes up behind.
   *  - The treble flickers their wings.
   */

  const MAX_BIRDS = 7000;
  const CELL = 26;
  const MAX_WAVES = 4;

  function murmur(canvas) {
    const ctx = canvas.getContext('2d');
    const x = new Float32Array(MAX_BIRDS), y = new Float32Array(MAX_BIRDS);
    const vx = new Float32Array(MAX_BIRDS), vy = new Float32Array(MAX_BIRDS);
    // How lit up each bird is by a passing ripple, 0..1, and its own wing phase.
    const flash = new Float32Array(MAX_BIRDS);
    const wing = new Float32Array(MAX_BIRDS);
    const next = new Int32Array(MAX_BIRDS);
    let head = new Int32Array(1);
    let count = 0;

    // The music, smoothed: how loud lately (energy), and much more slowly (calm),
    // so a jump from one to the other is a drop.
    let energy = 0;
    let calm = 0;
    let lastBeat = 0;
    let lastRipple = -10;
    let lastHawk = -10;
    const waves = [];
    // The falcon: off screen unless diving. (x, y) moves along (dx, dy).
    const hawk = { on: false, x: 0, y: 0, dx: 0, dy: 0, flap: 0 };
    // The flock's middle, for aiming ripples and the falcon.
    let midX = 0, midY = 0;

    function spawn(i, w, h, cx, cy) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * Math.min(w, h) * 0.2;
      x[i] = cx + Math.cos(a) * d * 1.6;
      y[i] = cy + Math.sin(a) * d;
      vx[i] = 2 + Math.random() * 0.5;
      vy[i] = (Math.random() - 0.5) * 0.6;
      flash[i] = 0;
      wing[i] = Math.random() * Math.PI * 2;
    }

    /** A falcon from one side of the box, aimed through the flock. */
    function launchHawk(w, h) {
      const fromLeft = midX > w / 2 ? true : midX < w / 2 ? false : Math.random() < 0.5;
      const startX = fromLeft ? -20 : w + 20;
      const startY = h * (0.15 + Math.random() * 0.25);
      const ax = midX - startX, ay = midY - startY;
      const d = Math.hypot(ax, ay) || 1;
      // Fast enough to cross the box in about a second and a half.
      const speed = Math.max(w, h) / 85;
      Object.assign(hawk, { on: true, x: startX, y: startY, dx: (ax / d) * speed, dy: (ay / d) * speed, flap: 0 });
    }

    /**
     * The falcon: a slim body and long pointed wings swept back in a curve,
     * beating as it dives. Sized to the box so it reads as bigger than a starling.
     */
    function drawHawk(colour, size) {
      const a = Math.atan2(hawk.dy, hawk.dx);
      const lift = Math.sin(hawk.flap);
      ctx.save();
      ctx.translate(hawk.x, hawk.y);
      ctx.rotate(a);
      ctx.scale(size, size);
      ctx.fillStyle = colour;
      // Body: head forward, tapering to a fanned tail.
      ctx.beginPath();
      ctx.moveTo(7, 0);
      ctx.quadraticCurveTo(5, -1.5, 1, -1.6);
      ctx.lineTo(-7, -1);
      ctx.lineTo(-10, -2.2);
      ctx.lineTo(-10, 2.2);
      ctx.lineTo(-7, 1);
      ctx.lineTo(1, 1.6);
      ctx.quadraticCurveTo(5, 1.5, 7, 0);
      ctx.fill();
      // Wings: from the shoulders, curving out and back to sharp tips.
      for (const side of [-1, 1]) {
        const tipX = -9 + lift * 1.5;
        const tipY = side * (11 + lift * 3);
        ctx.beginPath();
        ctx.moveTo(2.5, side * 1.2);
        ctx.quadraticCurveTo(1, side * (8 + lift * 2), tipX, tipY);
        ctx.quadraticCurveTo(-3, side * (6 + lift), -3.5, side * 1.2);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    return {
      draw(audio, settings, theme, extra) {
        const dpr = fit(canvas, extra?.dprCap);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (!w || !h) return;
        const t = audio.time;
        const s = Math.min(audio.step || 1, 3);
        const ripples = settings?.murmurRipples !== false;
        const hawkOn = settings?.murmurHawk !== false;

        energy += (Math.min(1, (audio.level || 0) * 1.5) - energy) * (1 - Math.pow(0.94, s));
        calm += (energy - calm) * (1 - Math.pow(0.995, s));
        const e = energy;

        // How many: the setting, scaled by the area so a small box isn't a solid blob.
        const area = Math.min(1.6, Math.max(0.12, (w * h) / (900 * 520)));
        const wanted = Math.min(MAX_BIRDS, Math.max(150, Math.round(3500 * (settings?.murmurBirds ?? 1) * area)));
        // Where the flock is headed: a slow loop, wider and quicker when it's loud.
        const reach = 0.1 + e * 0.16;
        const tx = w * (0.5 + reach * Math.sin(t * 0.13) + 0.05 * Math.sin(t * 0.41));
        const ty = h * (0.48 + reach * 0.7 * Math.sin(t * 0.17 + 1.3) + 0.04 * Math.cos(t * 0.53));
        if (wanted > count) {
          for (let i = count; i < wanted; i++) spawn(i, w, h, count ? x[(Math.random() * count) | 0] : tx, count ? y[(Math.random() * count) | 0] : ty);
        }
        count = wanted;

        // A kick: a ripple from the side of the flock it lands on.
        const beat = audio.beat || 0;
        if (ripples && beat > 0.5 && lastBeat <= 0.5 && t - lastRipple > 0.22) {
          lastRipple = t;
          const j = (Math.random() * count) | 0;
          // From a bird out at the edge, so it sweeps across rather than out from the middle.
          const ex = x[j] + (x[j] - midX) * 0.6, ey = y[j] + (y[j] - midY) * 0.6;
          waves.push({ x: ex, y: ey, r: 0, life: 1, strength: 0.55 + beat * 0.45, turn: Math.random() < 0.5 ? -1 : 1 });
          if (waves.length > MAX_WAVES) waves.shift();
        }
        lastBeat = beat;
        // A drop: the music jumps well above where it has been. A falcon dives.
        if (hawkOn && !hawk.on && t - lastHawk > 6 && e > 0.35 && e > calm * 1.45 + 0.08) {
          lastHawk = t;
          launchHawk(w, h);
        }
        const wavesSpeed = Math.min(w, h) * 0.03 + 5;
        for (const wave of waves) {
          wave.r += wavesSpeed * s;
          wave.life -= 0.022 * s;
        }
        while (waves.length && waves[0].life <= 0) waves.shift();
        if (hawk.on) {
          hawk.x += hawk.dx * s;
          hawk.y += hawk.dy * s;
          hawk.flap += 0.45 * s;
          if (hawk.x < -60 || hawk.x > w + 60 || hawk.y < -60 || hawk.y > h + 60) hawk.on = false;
        }

        const gw = Math.ceil(w / CELL) + 1;
        const gh = Math.ceil(h / CELL) + 1;
        if (head.length !== gw * gh) head = new Int32Array(gw * gh);
        head.fill(-1);
        for (let i = 0; i < count; i++) {
          const cx = Math.min(gw - 1, Math.max(0, (x[i] / CELL) | 0));
          const cy = Math.min(gh - 1, Math.max(0, (y[i] / CELL) | 0));
          const c = cy * gw + cx;
          next[i] = head[c];
          head[c] = i;
        }

        // Quiet: tight, slow and close. Loud: spread out, fast and loose.
        const coh = 0.0009 - e * 0.0005;
        const SEP = 9 + e * 5;
        const ali = 0.09 - e * 0.03;
        const maxV = 2.2 + e * 2.6;
        const minV = 1.5 + e * 0.8;
        const R2 = 30 * 30;
        const margin = Math.min(w, h) * (0.1 + e * 0.06);
        const turnBack = 0.07 + e * 0.1;
        const span = Math.min(w, h) * (0.17 + e * 0.2);
        const roll = 0.01 + (audio.mid || 0) * 0.02;
        const fade = Math.pow(0.8, s);
        const band = 9 + e * 6;
        const hawkR = Math.min(w, h) * 0.2;

        let sumX = 0, sumY = 0;
        for (let i = 0; i < count; i++) {
          const xi = x[i], yi = y[i];
          sumX += xi;
          sumY += yi;
          const cx = (xi / CELL) | 0, cy = (yi / CELL) | 0;
          let n = 0, sx = 0, sy = 0, ax = 0, ay = 0, px = 0, py = 0;
          search:
          for (let gy = cy - 1; gy <= cy + 1; gy++) {
            if (gy < 0 || gy >= gh) continue;
            for (let gx = cx - 1; gx <= cx + 1; gx++) {
              if (gx < 0 || gx >= gw) continue;
              for (let j = head[gy * gw + gx]; j !== -1; j = next[j]) {
                if (j === i) continue;
                const dx = x[j] - xi, dy = y[j] - yi;
                const d2 = dx * dx + dy * dy;
                if (d2 > R2) continue;
                n++;
                sx += dx; sy += dy;
                ax += vx[j]; ay += vy[j];
                if (d2 < SEP * SEP) {
                  const d = Math.sqrt(d2) + 0.01;
                  px -= (dx / d) * (1 - d / SEP);
                  py -= (dy / d) * (1 - d / SEP);
                }
                if (n >= 10) break search;
              }
            }
          }
          let fx = px * 0.22, fy = py * 0.22;
          if (n) {
            fx += (ax / n - vx[i]) * ali + (sx / n) * coh;
            fy += (ay / n - vy[i]) * ali + (sy / n) * coh;
          }
          const ox = tx - xi, oy = (ty - yi) * 1.6;
          const dist = Math.sqrt(ox * ox + oy * oy) + 0.01;
          if (dist > span) {
            const pull = (dist - span) * 0.0016;
            fx += (ox / dist) * pull;
            fy += (oy / dist) * pull;
          }
          fx += (-oy / dist) * roll;
          fy += (ox / dist) * roll * 0.6;

          // Ripples: a bird the wave front reaches banks hard for a moment and lights up.
          flash[i] *= fade;
          for (const wave of waves) {
            const d = Math.hypot(xi - wave.x, yi - wave.y);
            const off = Math.abs(d - wave.r);
            if (off < band) {
              const k = (1 - off / band) * wave.strength * wave.life;
              if (k > flash[i]) flash[i] = k;
              // Banking: turn the bird a little, the way the whole band turns.
              const turn = k * 0.09 * wave.turn * s;
              const c = Math.cos(turn), sn = Math.sin(turn);
              const rx = vx[i] * c - vy[i] * sn;
              vy[i] = vx[i] * sn + vy[i] * c;
              vx[i] = rx;
            }
          }

          // The falcon: everything near it scatters, hardest right in front of it.
          if (hawk.on) {
            const dx = xi - hawk.x, dy = yi - hawk.y;
            const d = Math.sqrt(dx * dx + dy * dy) + 0.01;
            if (d < hawkR) {
              const push = (1 - d / hawkR) * 0.85;
              fx += (dx / d) * push;
              fy += (dy / d) * push;
              if (push > 0.4 && flash[i] < push * 0.6) flash[i] = push * 0.6;
            }
          }
          // Turn back well before the edge of the box; nothing is drawn there.
          // Harder the further past the line, so not even a falcon chases them out.
          if (xi < margin) fx += turnBack * (1 + ((margin - xi) / margin) * 4);
          else if (xi > w - margin) fx -= turnBack * (1 + ((xi - w + margin) / margin) * 4);
          if (yi < margin) fy += turnBack * (1 + ((margin - yi) / margin) * 4);
          else if (yi > h - margin) fy -= turnBack * (1 + ((yi - h + margin) / margin) * 4);

          let nvx = vx[i] + fx * s, nvy = vy[i] + fy * s;
          const sp = Math.sqrt(nvx * nvx + nvy * nvy) + 1e-4;
          const clamped = Math.min(maxV + (hawk.on ? 1.5 : 0), Math.max(minV, sp));
          vx[i] = (nvx * clamped) / sp;
          vy[i] = (nvy * clamped) / sp;
        }
        for (let i = 0; i < count; i++) {
          x[i] += vx[i] * s;
          y[i] += vy[i] * s;
        }
        if (count) {
          midX = sumX / count;
          midY = sumY / count;
        }

        // Ink: dark birds on a light wallpaper and light ones on a dark one,
        // unless the setting says otherwise. Colour runs the theme across the flock.
        const ink = settings?.murmurInk || 'auto';
        const tone = extra?.tone ?? 0.3;
        const dark = ink === 'dark' || (ink === 'auto' && tone > 0.5);
        const stops = stopsOf(theme);
        const plain = dark ? [0.05, 0.05, 0.07] : [0.88, 0.91, 1];
        const buckets = ink === 'colour' ? 6 : 1;
        // Wings: the treble makes them flicker faster.
        const flutter = 0.35 + (audio.treble || 0) * 0.9;
        for (let i = 0; i < count; i++) wing[i] += flutter * s * (0.8 + (i % 7) * 0.06);

        ctx.clearRect(0, 0, w, h);
        ctx.lineCap = 'round';
        for (let b = 0; b < buckets; b++) {
          const colour = ink === 'colour' ? along(stops, (b + 0.5) / buckets) : plain;
          for (const near of [false, true]) {
            ctx.strokeStyle = css(colour, near ? 0.88 : 0.48);
            ctx.lineWidth = near ? 1.8 : 1.1;
            const base = near ? 1.8 : 1.2;
            ctx.beginPath();
            for (let i = 0; i < count; i++) {
              if ((i % 3 === 0) === near) continue;
              if (flash[i] > 0.4) continue; // drawn lit, below
              if (buckets > 1 && Math.min(buckets - 1, Math.max(0, ((x[i] / w) * buckets) | 0)) !== b) continue;
              const sp = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]) + 1e-4;
              // A wingbeat shows as the bird briefly drawn longer: wings out.
              const len = base * (1 + Math.max(0, Math.sin(wing[i])) * 0.55);
              const ux = (vx[i] / sp) * len, uy = (vy[i] / sp) * len;
              ctx.moveTo(x[i] - ux, y[i] - uy);
              ctx.lineTo(x[i] + ux, y[i] + uy);
            }
            ctx.stroke();
          }
        }

        // The birds a ripple is passing through: banked, catching the light.
        // Light adds up, so where the band is thick it glows.
        const lit = along(stops, 0.55);
        const hot = lit.map((v) => v + (1 - v) * 0.45);
        ctx.save();
        ctx.globalCompositeOperation = dark ? 'source-over' : 'lighter';
        for (const [lo, hi, alpha, width] of [[0.4, 0.7, 0.6, 1.8], [0.7, 2, 0.95, 2.2]]) {
          ctx.strokeStyle = css(hi > 1 ? hot : lit, alpha);
          ctx.lineWidth = width;
          ctx.beginPath();
          for (let i = 0; i < count; i++) {
            const f = flash[i];
            if (f <= lo || f > hi) continue;
            const sp = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]) + 1e-4;
            // Banked: seen side on, so wider across than along.
            const len = 1.2 + f * 1.3;
            const ux = (vy[i] / sp) * len, uy = (-vx[i] / sp) * len;
            ctx.moveTo(x[i] - ux, y[i] - uy);
            ctx.lineTo(x[i] + ux, y[i] + uy);
          }
          ctx.stroke();
        }
        ctx.restore();

        // In the birds' own ink, so it reads on any wallpaper; bigger is what marks it out.
        if (hawk.on) drawHawk(css(plain, 0.95), Math.max(1.3, Math.min(w, h) / 230));
      },
    };
  }

  const MAKERS = { murmur };

  window.WeyvLab = {
    get KINDS() {
      return Object.keys(MAKERS);
    },
    create(kind, canvas) {
      return MAKERS[kind](canvas);
    },
    // More scenes come from other files (retro.js), sharing the helpers here.
    register(kind, maker) {
      MAKERS[kind] = maker;
    },
    tools: { rgb, stopsOf, along, css, fit },
  };
})();
