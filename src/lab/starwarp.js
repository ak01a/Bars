'use strict';

/**
 *
 *
 * Stars come at you out of the middle of the box and stretch into streaks as
 * they pass. How fast is the music: quiet parts drift, loud parts rush, and
 * every kick is a short jump to warp that settles back. The highs make the
 * stars twinkle, and a soft light in the middle swells with the bass.
 *
 * There is no box: stars fade out before they reach its edges.
 *
 * Settings: starwarpSpeed (calm | normal | hyper), starwarpColorMode (art |
 * white | widget), starwarpGlow (the light in the middle), starwarpPunch
 * (gentle | punchy | huge: how hard each kick hits) and starwarpRings (a ring
 * of light out of the middle on every kick).
 *
 * On a kick: a jump to warp, a flash that brightens and thickens every star,
 * a little push forward (the view zooms in and settles), the middle flares,
 * and, with rings on, a ring rushes out to the edges.
 *
 * Registers with WeyvLab (scenes.js). audio and extra are as in retro.js.
 */
(function () {
  const { stopsOf, along, css, fit } = window.WeyvLab.tools;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const MAX_STARS = 900;
  const SPEEDS = { calm: 0.16, normal: 0.32, hyper: 0.6 };
  const WHITE = [0.86, 0.92, 1];
  // How hard a kick hits, by starwarpPunch.
  const PUNCH = { gentle: 0.55, punchy: 1, huge: 1.75 };
  const MAX_RINGS = 6;

  function starwarp(canvas) {
    const ctx = canvas.getContext('2d');
    const stars = [];
    let kick = 0;
    let loud = 0;
    let surge = 0;
    let lastBeat = 0;
    let lastT = 0;
    // The kick's flash (brighter, thicker stars) and push (a small zoom), 0..1.
    let flash = 0;
    let push = 0;
    // Rings of light on their way out: their age in seconds and strength.
    const rings = [];

    /** A star somewhere out in front, `far` deep (1 is the back of the field). */
    function spawn(star, far) {
      // Spread wide, but not straight down the middle, where a star never moves.
      const a = Math.random() * Math.PI * 2;
      const r = 0.06 + Math.sqrt(Math.random()) * 1.1;
      star.x = Math.cos(a) * r;
      star.y = Math.sin(a) * r;
      star.z = far;
      star.pz = far;
      star.hue = Math.random();
      star.size = 0.5 + Math.random() * Math.random() * 1.6;
      star.twinkle = Math.random() * 10;
      return star;
    }

    return {
      draw(audio, settings, theme, extra) {
        fit(canvas, extra?.dprCap);
        const W = canvas.width;
        const H = canvas.height;
        if (!W || !H) return;
        const step = Math.min(audio.step || 1, 4);
        const t = audio.time || performance.now() / 1000;
        const dt = lastT ? clamp(t - lastT, 0, 0.1) : 1 / 60;
        lastT = t;
        const now = extra?.now || {};
        const rolling = (!!now.playing && !now.paused) || !!extra?.preview;
        const beat = audio.beat || 0;
        kick += (beat - kick) * (1 - Math.pow(0.7, step));
        loud += ((rolling ? audio.level || 0 : 0) - loud) * (1 - Math.pow(0.9, step));
        const punch = PUNCH[settings?.starwarpPunch] || PUNCH.punchy;
        // A kick jumps to warp, flashes the stars and pushes forward; each settles back.
        if (rolling && beat > 0.5 && lastBeat <= 0.5) {
          const hit = 0.65 + (audio.bass || 0) * 0.7;
          surge = Math.min(1.4 + punch, surge + hit * punch);
          flash = Math.min(1, flash + hit * 0.9);
          push = Math.min(1, push + hit * 0.8);
          if (settings?.starwarpRings !== false) {
            rings.push({ age: 0, strength: Math.min(1, hit) });
            if (rings.length > MAX_RINGS) rings.shift();
          }
        }
        lastBeat = beat;
        // The jump eases off over most of a second; the flash and push are quicker.
        surge *= Math.pow(0.2, dt);
        flash *= Math.pow(0.012, dt);
        push *= Math.pow(0.04, dt);

        const want = Math.round(clamp((W * H) / 1000, 120, MAX_STARS));
        while (stars.length < want) stars.push(spawn({}, Math.random()));
        if (stars.length > want) stars.length = want;

        const base = SPEEDS[settings?.starwarpSpeed] || SPEEDS.normal;
        const speed = rolling ? base * (0.35 + loud * 1.9 + surge * 2.2) : base * 0.18;
        const mode = settings?.starwarpColorMode || 'art';
        const stops = stopsOf(theme);
        const highs = clamp((audio.treble || 0) * 1.8, 0, 1);

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, W, H);

        const cx = W / 2;
        const cy = H / 2;
        const focal = Math.min(W, H) * 0.42 * (1 + push * 0.07 * punch);
        const fade = Math.max(8, Math.min(W, H) * 0.16);
        const unit = Math.min(W, H) / 400;

        // The light in the middle, where the stars come from.
        if (settings?.starwarpGlow !== false) {
          const c = mode === 'white' ? WHITE : along(stops, 0.5);
          const r = Math.min(W, H) * (0.18 + (audio.bass || 0) * 0.14 + surge * 0.05 + flash * 0.1 * punch);
          const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
          const a = rolling ? Math.min(0.75, 0.1 + (audio.bass || 0) * 0.22 + surge * 0.08 + flash * 0.3 * punch) : 0.06;
          glow.addColorStop(0, css(c, a));
          glow.addColorStop(1, css(c, 0));
          ctx.fillStyle = glow;
          ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
        }

        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';

        // Rings: out of the middle to past the edges in under a second, fading as they go.
        const reach = Math.hypot(W, H) * 0.55;
        for (let i = rings.length - 1; i >= 0; i--) {
          const ring = rings[i];
          ring.age += dt;
          const p = ring.age / 0.85;
          if (p >= 1) {
            rings.splice(i, 1);
            continue;
          }
          const eased = 1 - Math.pow(1 - p, 2.2);
          const radius = Math.min(W, H) * 0.05 + eased * reach;
          const c = mode === 'white' ? WHITE : along(stops, 0.35 + p * 0.5);
          const fadeOut = Math.pow(1 - p, 1.6) * ring.strength * Math.min(1, punch);
          ctx.lineWidth = Math.max(1, unit * (2.5 + (1 - p) * 5) * Math.min(1.4, punch));
          ctx.strokeStyle = css(c, 0.55 * fadeOut);
          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.stroke();
          // A softer, wider ring just behind it, for a glow without a blur.
          ctx.lineWidth *= 3.5;
          ctx.strokeStyle = css(c, 0.12 * fadeOut);
          ctx.stroke();
        }

        const bright = 1 + flash * 0.9 * punch;
        const thick = 1 + flash * 0.6 * punch;
        for (const star of stars) {
          star.pz = star.z;
          star.z -= speed * dt;
          if (star.z <= 0.02) {
            spawn(star, 1);
            continue;
          }
          const x = cx + (star.x / star.z) * focal;
          const y = cy + (star.y / star.z) * focal;
          if (x < -20 || x > W + 20 || y < -20 || y > H + 20) {
            spawn(star, 1);
            continue;
          }
          // The tail: where it was a little while back, longer the faster it goes.
          const tz = Math.min(1.2, star.z + speed * (0.02 + speed * 0.09 + surge * 0.03));
          const px = cx + (star.x / tz) * focal;
          const py = cy + (star.y / tz) * focal;

          const near = 1 - star.z;
          const edge = clamp(Math.min(x, W - x, y, H - y) / fade, 0, 1);
          const twinkle = 0.75 + 0.25 * Math.sin(t * (4 + highs * 14) + star.twinkle) * (0.3 + highs);
          const alpha = clamp(Math.pow(near, 1.6) * 1.7 * edge * twinkle * bright, 0, 1);
          if (alpha < 0.02) continue;
          const tint = mode === 'white' ? WHITE : along(stops, star.hue);
          // Stars run white-hot at the head and keep their colour in the tail.
          const head = tint.map((v) => v + (1 - v) * Math.min(0.9, 0.55 + flash * 0.35));

          // A faint tail, then a short bright head over its last third. Plain
          // colours rather than a gradient per star, which is far cheaper.
          const width = Math.max(0.6, unit * star.size * (0.4 + near * 1.8) * thick);
          ctx.strokeStyle = css(tint, alpha * 0.4);
          ctx.lineWidth = width;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(x, y);
          ctx.stroke();
          ctx.strokeStyle = css(head, alpha);
          ctx.beginPath();
          ctx.moveTo(x + (px - x) * 0.3, y + (py - y) * 0.3);
          ctx.lineTo(x, y);
          ctx.stroke();
        }
        ctx.globalCompositeOperation = 'source-over';
      },
    };
  }

  window.WeyvLab.register('starwarp', starwarp);
})();
