'use strict';

/**
 *
 * through a bad signal that the music keeps breaking up.
 *
 * At rest the picture holds steady with a slight colour fringe. Every kick
 * tears it: the red, green and blue pull apart, bands of the picture slide
 * sideways, and blocks of noise flicker in. Loud stretches crackle with small
 * glitches between the kicks. With nothing playing it shows NO SIGNAL in
 * static.
 *
 * Settings: glitchShow (art: the cover, or the title when there is none |
 * title), glitchAmount (subtle | medium | heavy), glitchScanlines (see-through
 * lines across the picture, like an old screen), glitchColorMode (art |
 * widget) for the title's colours and the glow.
 *
 * Registers with WeyvLab (scenes.js). audio and extra are as in retro.js.
 */
(function () {
  const { stopsOf, along, css, fit } = window.WeyvLab.tools;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const AMOUNTS = { subtle: 0.5, medium: 1, heavy: 1.7 };
  const FONT = '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif';

  const layer = () => document.createElement('canvas');

  /** Lines of `text` that fit `width` at the current font, at most `max` of them. */
  function wrap(ctx, text, width, max) {
    const words = text.split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= width || !line) line = next;
      else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
    if (lines.length > max) {
      lines.length = max;
      lines[max - 1] = `${lines[max - 1].replace(/\s*\S*$/, '')}…`;
    }
    return lines;
  }

  function glitch(canvas) {
    const ctx = canvas.getContext('2d');
    const source = layer();
    const channels = [layer(), layer(), layer()];
    let built = '';
    let rect = { x: 0, y: 0, w: 0, h: 0 };
    let kick = 0;
    let loud = 0;
    let burst = 0;
    let lastBeat = 0;
    let lastT = 0;
    let slices = [];  // [{ y0, y1, shift }] in 0..1 of the picture's height
    let blocks = [];  // [{ x, y, w, h, hue }] in 0..1
    let jump = 0;

    function reroll(strength) {
      const count = 4 + Math.floor(Math.random() * 10 * strength);
      const cuts = Array.from({ length: count }, () => Math.random()).sort((a, b) => a - b);
      slices = [];
      let y0 = 0;
      for (const y1 of [...cuts, 1]) {
        const moved = Math.random() < 0.45;
        slices.push({ y0, y1, shift: moved ? (Math.random() - 0.5) * 2 : 0 });
        y0 = y1;
      }
      blocks = Array.from({ length: Math.floor(Math.random() * 6 * strength) }, () => ({
        x: Math.random(), y: Math.random(), w: 0.04 + Math.random() * 0.25, h: 0.01 + Math.random() * 0.05, hue: Math.random(),
      }));
      jump = Math.random() < 0.3 * strength ? (Math.random() - 0.5) * 0.08 : 0;
    }

    /** Draw what's shown onto `source`, and split it into its three colour channels. */
    function build(W, H, what, art, now, stops) {
      const showArt = what === 'art' && art;
      const side = Math.round(Math.min(W, H) * 0.72);
      rect = showArt
        ? { x: Math.round((W - side) / 2), y: Math.round((H - side) / 2), w: side, h: side }
        : { x: Math.round(W * 0.06), y: Math.round(H * 0.15), w: Math.round(W * 0.88), h: Math.round(H * 0.7) };
      for (const c of [source, ...channels]) {
        c.width = Math.max(1, rect.w);
        c.height = Math.max(1, rect.h);
      }
      const g = source.getContext('2d');
      g.clearRect(0, 0, rect.w, rect.h);
      if (showArt) {
        // Cover the square, cropping a cover that isn't one.
        const s = Math.min(art.naturalWidth || art.width, art.naturalHeight || art.height);
        const sx = ((art.naturalWidth || art.width) - s) / 2;
        const sy = ((art.naturalHeight || art.height) - s) / 2;
        g.drawImage(art, sx, sy, s, s, 0, 0, rect.w, rect.h);
      } else {
        const title = now.playing ? (now.title || 'Untitled').toUpperCase() : 'NO SIGNAL';
        const artist = now.playing ? now.artist || '' : '';
        let size = Math.round(rect.h * 0.34);
        let lines;
        for (;;) {
          g.font = `800 ${size}px ${FONT}`;
          lines = wrap(g, title, rect.w, 2);
          const widest = Math.max(...lines.map((l) => g.measureText(l).width));
          if ((widest <= rect.w && lines.length * size * 1.05 + (artist ? size * 0.6 : 0) <= rect.h) || size <= 10) break;
          size = Math.round(size * 0.9);
        }
        const block = lines.length * size * 1.02 + (artist ? size * 0.62 : 0);
        let y = (rect.h - block) / 2 + size * 0.85;
        const fill = g.createLinearGradient(0, 0, rect.w, 0);
        stops.forEach((c, i) => fill.addColorStop(i / Math.max(1, stops.length - 1), css(c.map((v) => v + (1 - v) * 0.25), 1)));
        g.textAlign = 'center';
        g.fillStyle = now.playing ? fill : 'rgba(235, 240, 255, 0.85)';
        for (const line of lines) {
          g.fillText(line, rect.w / 2, y);
          y += size * 1.02;
        }
        if (artist) {
          g.font = `600 ${Math.round(size * 0.4)}px ${FONT}`;
          g.fillStyle = 'rgba(255, 255, 255, 0.72)';
          g.fillText(artist, rect.w / 2, y - size * 0.4);
        }
      }
      // Each channel: the picture multiplied by pure red, green or blue, cut
      // back to the picture's own shape. Added back together they make it whole.
      ['#ff0000', '#00ff00', '#0000ff'].forEach((colour, i) => {
        const c = channels[i].getContext('2d');
        c.globalCompositeOperation = 'source-over';
        c.clearRect(0, 0, rect.w, rect.h);
        c.drawImage(source, 0, 0);
        c.globalCompositeOperation = 'multiply';
        c.fillStyle = colour;
        c.fillRect(0, 0, rect.w, rect.h);
        c.globalCompositeOperation = 'destination-in';
        c.drawImage(source, 0, 0);
        c.globalCompositeOperation = 'source-over';
      });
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
        const amount = AMOUNTS[settings?.glitchAmount] || AMOUNTS.medium;
        const beat = audio.beat || 0;
        kick += (beat - kick) * (1 - Math.pow(0.7, step));
        loud += ((rolling ? audio.level || 0 : 0) - loud) * (1 - Math.pow(0.85, step));

        // A kick tears the picture; loud stretches crackle in between.
        const onset = beat > 0.5 && lastBeat <= 0.5;
        lastBeat = beat;
        if (rolling && onset) {
          burst = Math.max(burst, clamp(0.55 + (audio.bass || 0) * 0.6, 0, 1));
          reroll(amount);
        } else if (rolling && Math.random() < loud * loud * 2.2 * amount * dt) {
          burst = Math.max(burst, 0.3 + Math.random() * 0.3);
          reroll(amount * 0.5);
        } else if (!now.playing && !extra?.preview && Math.random() < 0.7 * dt) {
          burst = Math.max(burst, 0.25);
          reroll(0.4);
        }
        burst *= Math.pow(0.004, dt);

        const what = settings?.glitchShow === 'title' ? 'title' : 'art';
        const art = extra?.art && (extra.art.naturalWidth || extra.art.width) ? extra.art : null;
        const stops = stopsOf(theme);
        const key = [W, H, what, what === 'art' ? art?.src || '' : '', now.title, now.artist, now.playing, stops.flat().map((v) => v.toFixed(2)).join()].join('|');
        if (key !== built) {
          built = key;
          build(W, H, what, art, now, stops);
        }

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, W, H);

        const unit = Math.min(W, H) / 300;
        const g = burst * amount;
        const split = unit * (0.8 + g * 9 + loud * 1.5);
        const shiftMax = rect.w * 0.12 * g;
        const dy = jump * rect.h * burst;
        const slicesNow = g > 0.04 ? slices : [{ y0: 0, y1: 1, shift: 0 }];
        // Red one way, blue the other, green holding still.
        const offsets = [[-split, 0], [0, 0], [split, g > 0.3 ? unit * g * 2 : 0]];

        ctx.globalCompositeOperation = 'lighter';
        channels.forEach((channel, i) => {
          const [ox, oy] = offsets[i];
          for (const slice of slicesNow) {
            const sy = Math.floor(slice.y0 * rect.h);
            const sh = Math.max(1, Math.ceil((slice.y1 - slice.y0) * rect.h));
            // Channels slide a little differently in the same band.
            const shift = slice.shift * shiftMax * (i === 1 ? 1 : 1 + (i - 1) * 0.25);
            ctx.drawImage(channel, 0, sy, rect.w, sh, rect.x + ox + shift, rect.y + sy + oy + dy, rect.w, sh);
          }
        });

        // Blocks of broken signal.
        if (g > 0.25) {
          for (const b of blocks) {
            const c = along(stops, b.hue).map((v) => v + (1 - v) * 0.3);
            ctx.fillStyle = css(c, clamp(g * 0.5, 0, 0.6));
            ctx.fillRect(rect.x + b.x * rect.w, rect.y + b.y * rect.h, b.w * rect.w, Math.max(dpr, b.h * rect.h));
          }
        }
        ctx.globalCompositeOperation = 'source-over';

        // Static when there's no song, and a sprinkle of it in a tear.
        const noise = !now.playing && !extra?.preview ? 0.5 : g * 0.35;
        if (noise > 0.05) {
          const dots = Math.round(140 * noise);
          for (let i = 0; i < dots; i++) {
            const v = Math.random() > 0.5 ? 255 : 120;
            ctx.fillStyle = `rgba(${v}, ${v}, ${v}, ${0.15 + Math.random() * 0.3})`;
            ctx.fillRect(rect.x + Math.random() * rect.w, rect.y + Math.random() * rect.h, unit * (1 + Math.random() * 3), Math.max(1, unit * 0.8));
          }
        }

        // Scanlines: see-through lines across the picture, with a darker band
        // rolling down it.
        if (settings?.glitchScanlines !== false) {
          const gap = Math.max(2, Math.round(dpr * 3));
          const roll = ((t * 0.25) % 1.3 - 0.15) * rect.h;
          ctx.globalCompositeOperation = 'destination-out';
          for (let y = rect.y - (rect.y % gap); y < rect.y + rect.h + Math.abs(dy) + 2; y += gap) {
            const band = Math.exp(-Math.pow((y - rect.y - roll) / (rect.h * 0.08), 2));
            ctx.fillStyle = `rgba(0, 0, 0, ${0.17 + band * 0.25})`;
            ctx.fillRect(0, y, W, Math.max(1, Math.round(dpr)));
          }
          ctx.globalCompositeOperation = 'source-over';
        }

        // A glow behind it in the theme's colour, swelling with the bass.
        const c = along(stops, 0.5);
        // It fades out inside the box, or the box's edge would show as a hard line.
        const reach = Math.min(W, H) * 0.5;
        const glow = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, reach);
        glow.addColorStop(0, css(c, rolling ? 0.16 + (audio.bass || 0) * 0.2 + kick * 0.1 : 0.08));
        glow.addColorStop(1, css(c, 0));
        ctx.globalCompositeOperation = 'destination-over';
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'source-over';
      },
    };
  }

  window.WeyvLab.register('glitch', glitch);
})();
