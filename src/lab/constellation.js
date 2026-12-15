'use strict';

/**
 *
 * light up with the music.
 *
 * Stars are scattered across the box and each is joined to its nearest
 * neighbours. Every kick picks a star, and light runs out from it along the
 * lines, star to star, so a constellation draws itself on the beat and fades.
 * Loud kicks light bigger ones. The highs make the stars twinkle and the bass
 * swells the bright ones. Now and then, on a big moment, a shooting star
 * crosses (constellationShooting).
 *
 * Made to be stretched large: it fills whatever box it's given, and the stars
 * thin out towards its edges so there is no box to see.
 *
 * Settings: constellationStars (few | some | many), constellationLines
 * (beat: lines only show while lit | always: faint lines stay),
 * constellationShooting, constellationColorMode (art | white | widget),
 * constellationBeat (calm | lively | wild: how readily it hears a beat and how
 * much a beat lights up).
 *
 * A beat is the audio engine's kick, or the bass jumping well above where it
 * has been sitting (many songs' kicks never reach the engine's threshold). On
 * each one the whole sky flashes a little as well as lighting a constellation.
 *
 * Registers with WeyvLab (scenes.js). audio and extra are as in retro.js.
 */
(function () {
  const { stopsOf, along, css, fit } = window.WeyvLab.tools;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const DENSITY = { few: 9000, some: 5200, many: 3000 };  // px² of sky per star
  const MAX_STARS = 420;
  const HOP = 0.085;     // seconds for the light to cross one line
  const MAX_WAVES = 6;
  const WHITE = [0.9, 0.94, 1];
  /*
   * How readily it hears a beat and what a beat does, by constellationBeat:
   *   kick  the engine's beat level that counts      jump  bass over its running level, as a ratio
   *   gap   seconds between two beats at least       hop   seconds for light to cross one line
   *   deep  extra lines a constellation reaches      flash how much the whole sky lights on a beat
   *   twin  strength from which a beat lights two    swell how much the bass grows every star
   */
  const BEATS = {
    calm: { kick: 0.5, jump: 1.6, gap: 0.3, hop: 0.085, deep: 0, flash: 0.12, twin: 9, swell: 0.4 },
    lively: { kick: 0.38, jump: 1.32, gap: 0.17, hop: 0.065, deep: 1, flash: 0.35, twin: 0.95, swell: 1 },
    wild: { kick: 0.28, jump: 1.18, gap: 0.11, hop: 0.05, deep: 2, flash: 0.6, twin: 0.7, swell: 1.6 },
  };

  function constellation(canvas) {
    const ctx = canvas.getContext('2d');
    let stars = [];
    let links = [];      // [a, b] index pairs
    let near = [];       // neighbours of each star
    let layout = '';
    const waves = [];
    const meteors = [];
    let kick = 0;
    let loud = 0;
    let lastBeat = 0;
    let lastWaveAt = -10;
    let lastMeteorAt = -10;
    let lastT = 0;
    let wasLoud = 0;
    // Where the bass has been sitting lately, to hear it jump; and the whole sky's flash.
    let bassFloor = 0;
    let flash = 0;

    /** Scatter the stars over the box and join each to its nearest neighbours. */
    function build(W, H, perStar) {
      const count = Math.round(clamp((W * H) / perStar, 24, MAX_STARS));
      const fade = Math.min(W, H) * 0.14;
      stars = [];
      // Spread them out a little: a few tries each for the spot furthest from the rest.
      const min = Math.sqrt((W * H) / count) * 0.45;
      for (let i = 0; i < count; i++) {
        let best = null;
        for (let k = 0; k < 6; k++) {
          const x = Math.random() * W;
          const y = Math.random() * H;
          let d = Infinity;
          for (const s of stars) d = Math.min(d, Math.hypot(s.x - x, s.y - y));
          if (!best || d > best.d) best = { x, y, d };
          if (d > min) break;
        }
        const edge = clamp(Math.min(best.x, W - best.x, best.y, H - best.y) / fade, 0, 1);
        stars.push({
          x: best.x, y: best.y,
          edge: edge * edge * (3 - 2 * edge),
          // Most stars are faint; a few are bright.
          mag: Math.pow(Math.random(), 3),
          phase: Math.random() * 10,
          hue: Math.random(),
        });
      }
      // Up to three neighbours each, within reach, no line crossing the whole sky.
      const reach = Math.sqrt((W * H) / count) * 2.1;
      near = stars.map(() => []);
      links = [];
      const seen = new Set();
      stars.forEach((s, i) => {
        const order = stars
          .map((o, j) => [j, Math.hypot(o.x - s.x, o.y - s.y)])
          .filter(([j, d]) => j !== i && d < reach)
          .sort((a, b) => a[1] - b[1])
          .slice(0, 1 + Math.floor(Math.random() * 3));
        for (const [j] of order) {
          const k = i < j ? `${i},${j}` : `${j},${i}`;
          if (seen.has(k)) continue;
          seen.add(k);
          links.push([i, j]);
          near[i].push(j);
          near[j].push(i);
        }
      });
    }

    /** How many lines each star is from `from`, out to `depth` lines; -1 if further. */
    function hopsFrom(from, depth) {
      const hops = new Int16Array(stars.length).fill(-1);
      hops[from] = 0;
      let ring = [from];
      for (let d = 1; d <= depth && ring.length; d++) {
        const next = [];
        for (const i of ring) {
          for (const j of near[i]) {
            if (hops[j] !== -1) continue;
            hops[j] = d;
            next.push(j);
          }
        }
        ring = next;
      }
      return hops;
    }

    return {
      draw(audio, settings, theme, extra) {
        const dpr = fit(canvas, extra?.dprCap);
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

        // Star counts are per CSS pixel, so a sharper screen doesn't get more.
        const perStar = (DENSITY[settings?.constellationStars] || DENSITY.some) * dpr * dpr;
        const key = `${W}x${H}:${perStar}`;
        if (key !== layout) {
          layout = key;
          build(W, H, perStar);
          waves.length = 0;
        }

        const feel = BEATS[settings?.constellationBeat] || BEATS.lively;
        const bassNow = rolling ? audio.bass || 0 : 0;

        // A beat: the engine's kick, or the bass jumping above where it has been sitting.
        const kicked = beat > feel.kick && lastBeat <= feel.kick;
        const jumped = bassNow > 0.12 && bassNow > bassFloor * feel.jump + 0.04;
        bassFloor += (bassNow - bassFloor) * (1 - Math.pow(bassNow > bassFloor ? 0.9 : 0.97, step));
        if (rolling && (kicked || jumped) && t - lastWaveAt > feel.gap && stars.length) {
          lastWaveAt = t;
          const strength = clamp(0.5 + bassNow * 0.6 + loud * 0.4 + (kicked ? 0.15 : 0), 0.4, 1.3);
          flash = Math.min(1, Math.max(flash, strength * 0.85));
          // A strong beat lights two constellations at once, from opposite sides.
          const count = strength >= feel.twin ? 2 : 1;
          let last = -1;
          for (let n = 0; n < count; n++) {
            // Start from one of the brighter stars well inside the box, away from the last.
            let from = 0;
            for (let k = 0; k < 10; k++) {
              const i = Math.floor(Math.random() * stars.length);
              const far = last < 0 || Math.hypot(stars[i].x - stars[last].x, stars[i].y - stars[last].y) > Math.min(W, H) * 0.3;
              if (stars[i].edge > 0.6 && far && stars[i].mag >= (stars[from]?.mag || 0)) from = i;
            }
            last = from;
            const depth = 2 + feel.deep + Math.round(strength * 3);
            waves.push({ at: t, hops: hopsFrom(from, depth), depth, hop: feel.hop, hue: Math.random(), strength });
          }
          while (waves.length > MAX_WAVES) waves.shift();
        }
        lastBeat = beat;
        flash *= Math.pow(0.015, dt);
        for (let i = waves.length - 1; i >= 0; i--) if (t - waves[i].at > waves[i].depth * waves[i].hop + 2.5) waves.splice(i, 1);

        // A shooting star when the music jumps up, no more than every few seconds.
        const rise = loud - wasLoud;
        wasLoud += (loud - wasLoud) * (1 - Math.pow(0.97, step));
        if (rolling && settings?.constellationShooting !== false && rise > 0.12 && t - lastMeteorAt > 4) {
          lastMeteorAt = t;
          const a = Math.PI * (0.15 + Math.random() * 0.2) * (Math.random() < 0.5 ? 1 : -1) + (Math.random() < 0.5 ? 0 : Math.PI);
          meteors.push({ at: t, x: W * (0.2 + Math.random() * 0.6), y: H * (0.15 + Math.random() * 0.4), a, len: Math.min(W, H) * (0.5 + Math.random() * 0.4) });
        }
        for (let i = meteors.length - 1; i >= 0; i--) if (t - meteors[i].at > 1.2) meteors.splice(i, 1);

        const mode = settings?.constellationColorMode || 'art';
        const stops = stopsOf(theme);
        const tintOf = (u) => (mode === 'white' ? WHITE : along(stops, u));
        const highs = clamp((audio.treble || 0) * 1.8, 0, 1);
        const bass = rolling ? audio.bass || 0 : 0;
        const unit = dpr * Math.max(0.7, Math.min(1.4, Math.sqrt(W * H) / (900 * dpr)));

        // How lit each star is, and in what colour, from the waves running through.
        const light = new Float32Array(stars.length);
        const hue = new Float32Array(stars.length);
        for (const wave of waves) {
          const age = t - wave.at;
          for (let i = 0; i < stars.length; i++) {
            const h = wave.hops[i];
            if (h < 0) continue;
            const since = age - h * (wave.hop || HOP);
            if (since < 0) continue;
            // Bright as the light arrives, then a slow fade; further stars a little dimmer.
            const v = Math.exp(-since * 1.6) * Math.min(1, since * 25) * wave.strength * (1 - (h / (wave.depth + 1)) * 0.45);
            if (v > light[i]) {
              light[i] = v;
              hue[i] = wave.hue;
            }
          }
        }

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.lineCap = 'round';

        // The lines. A line is lit once the light has reached both its ends.
        const always = settings?.constellationLines === 'always';
        if (always) {
          ctx.strokeStyle = css(tintOf(0.5), 0.07);
          ctx.lineWidth = unit * 0.8;
          ctx.beginPath();
          for (const [a, b] of links) {
            if (Math.min(stars[a].edge, stars[b].edge) < 0.2) continue;
            ctx.moveTo(stars[a].x, stars[a].y);
            ctx.lineTo(stars[b].x, stars[b].y);
          }
          ctx.stroke();
        }
        ctx.globalCompositeOperation = 'lighter';
        for (const [a, b] of links) {
          const v = Math.min(light[a], light[b]) * Math.min(stars[a].edge, stars[b].edge);
          if (v < 0.03) continue;
          const c = tintOf(hue[a]);
          ctx.strokeStyle = css(c.map((x) => x + (1 - x) * v * 0.35), clamp(v * 1.1, 0, 0.95));
          ctx.lineWidth = unit * (1 + v * 2);
          ctx.beginPath();
          ctx.moveTo(stars[a].x, stars[a].y);
          ctx.lineTo(stars[b].x, stars[b].y);
          ctx.stroke();
        }

        // The stars: a dot, and a glow round the bright and the lit ones.
        for (let i = 0; i < stars.length; i++) {
          const s = stars[i];
          const twinkle = 0.7 + 0.3 * Math.sin(t * (1.5 + highs * 9) * (0.6 + s.hue) + s.phase);
          const lit = light[i];
          // The beat's flash lights every star a little, the faint ones most.
          const pop = flash * feel.flash * (1.2 - s.mag * 0.6);
          const shine = clamp((0.25 + s.mag * 0.75) * twinkle + lit * 0.9 + pop, 0, 1.6) * s.edge;
          if (shine < 0.02) continue;
          const c = lit > 0.05 ? tintOf(hue[i]) : tintOf(s.hue).map((v) => v + (1 - v) * 0.6);
          const r = unit * (0.8 + s.mag * 1.6 + lit * 2 + (0.25 + s.mag) * bass * 1.4 * feel.swell + pop * 1.5);
          if (shine > 0.4 || s.mag > 0.3) {
            const g = r * (4 + lit * 5);
            const glow = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, g);
            glow.addColorStop(0, css(c, clamp(shine * 0.45, 0, 0.7)));
            glow.addColorStop(1, css(c, 0));
            ctx.fillStyle = glow;
            ctx.fillRect(s.x - g, s.y - g, g * 2, g * 2);
          }
          ctx.fillStyle = css(c.map((v) => v + (1 - v) * 0.5), clamp(shine, 0, 1));
          ctx.beginPath();
          ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
          ctx.fill();
        }

        // Shooting stars: a bright head with a tail, burning out as they go.
        for (const m of meteors) {
          const k = (t - m.at) / 1.2;
          const head = k * 1.3;
          const x = m.x + Math.cos(m.a) * m.len * head;
          const y = m.y + Math.sin(m.a) * m.len * head;
          const tail = m.len * 0.35;
          const tx = x - Math.cos(m.a) * tail;
          const ty = y - Math.sin(m.a) * tail;
          // Gone before it reaches the box's edge.
          const fade = Math.min(W, H) * 0.14;
          const edge = clamp(Math.min(x, W - x, y, H - y) / fade, 0, 1);
          const alpha = Math.sin(Math.min(1, k) * Math.PI) * 0.9 * edge;
          if (alpha < 0.02) continue;
          const c = tintOf(0.8).map((v) => v + (1 - v) * 0.6);
          const streak = ctx.createLinearGradient(tx, ty, x, y);
          streak.addColorStop(0, css(c, 0));
          streak.addColorStop(1, css(c, alpha));
          ctx.strokeStyle = streak;
          ctx.lineWidth = unit * 1.6;
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(x, y);
          ctx.stroke();
        }
        ctx.globalCompositeOperation = 'source-over';
      },
    };
  }

  window.WeyvLab.register('constellation', constellation);
})();
