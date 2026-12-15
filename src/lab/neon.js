'use strict';

/**
 *
 * wall, the artist in a second colour under it.
 *
 * It behaves like a real sign. When the song changes, the old one goes dark
 * and the new one sputters on a letter at a time. Pausing switches it off,
 * leaving the dark glass, and playing switches it on again. While it is lit
 * it can stay steady, dip a letter now and then (neonFlicker 'subtle'), or
 * have one letter that keeps cutting out ('broken').
 *
 * How it takes the music (neonReact): 'chase' runs a pulse of light along the
 * letters on every beat, like a marquee; 'eq' makes it an equalizer, each
 * letter as bright as its slice of the sound, bass on the left; 'surge'
 * dims and swells with how loud it is, and stutters on the big kicks, as if
 * the music were on the same circuit; 'flare' flares the whole sign on the
 * beat; 'off' leaves it to glow.
 *
 * Looks: the tubing's lettering (neonFont: script, block, tall), its colours
 * (neonColorMode: classic pink and blue, warm white, the visualizer's or the
 * album's), and what it hangs on (neonBacking: nothing, or a clear acrylic
 * panel on standoffs). neonNote adds a music note that pulses with the beat,
 * neonArtist the artist's line.
 *
 * Registers with WeyvLab (scenes.js). audio and extra are as in retro.js.
 * The glowing sign is drawn once into an offscreen canvas whenever the song,
 * size or colours change; each frame only lays it down a letter at a time at
 * that letter's brightness.
 */
(function () {
  const { stopsOf, along, css, fit } = window.WeyvLab.tools;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

  // Monoline faces that Windows ships, so the tubes come out an even width.
  // `tube` is the tube's width as a share of the type size.
  const FONTS = {
    script: { family: '"Segoe Script", "Ink Free", "Segoe Print", cursive', weight: 400, tube: 0.028, upper: false },
    block: { family: '"Bahnschrift Light", Bahnschrift, "Segoe UI Light", "Segoe UI", sans-serif', weight: 300, tube: 0.045, upper: false },
    tall: { family: '"Bahnschrift SemiLight Condensed", "Bahnschrift Condensed", Bahnschrift, "Segoe UI", sans-serif', weight: 300, tube: 0.04, upper: true },
  };

  // Fixed colour pairs: the title's tube and the artist's.
  const PAIRS = {
    classic: [[1, 0.24, 0.78], [0.25, 0.85, 1]],
    white: [[1, 0.86, 0.66], [1, 0.72, 0.45]],
  };

  const NOTE = '♪';
  const MAX_CHARS = 48;

  const shorten = (text) => (text.length > MAX_CHARS ? text.slice(0, MAX_CHARS - 1).trimEnd() + '…' : text);

  function neon(canvas) {
    const ctx = canvas.getContext('2d');

    // The sign as it is built now, and the song it was built for.
    let built = null;
    let buildKey = '';
    let shownKey = null;
    let shown = { title: '', artist: '' };

    // Power: lit or not, when it last switched, and a switch to a new song.
    let lit = false;
    let litAt = 0;
    let darkAt = -10;
    let swapping = false;
    let swapAt = 0;
    let kick = 0;
    let brokenAt = 0;
    let brokenUntil = 0;

    // The music: beats as they land (for the chase), and how loud it is.
    let lastBeat = 0;
    let lastOnset = -10;
    let onsets = [];
    let loud = 0;

    // One entry per letter of the sign, in reading order.
    let letters = [];

    /* ------------------------------------------------------------- layout */

    /** Where each line goes, sized to fill the box. */
    function layout(W, H, title, artist, font, note) {
      const face = FONTS[font] || FONTS.script;
      const fix = (text) => (face.upper ? text.toUpperCase() : text);
      const head = (note ? `${NOTE} ` : '') + fix(shorten(title));
      const foot = artist ? fix(shorten(artist)) : '';
      const pad = Math.min(W, H) * 0.1;
      const maxW = W - pad * 2;
      const maxH = H - pad * 2;
      const footRatio = foot ? 0.42 : 0;
      const LINE = 1.15;

      const widthAt100 = (text) => {
        ctx.font = `${face.weight} 100px ${face.family}`;
        return ctx.measureText(text).width / 100;
      };
      const attempt = (lines) => {
        const widest = Math.max(...lines.map(widthAt100));
        const tall = lines.length * LINE + (foot ? 0.2 + footRatio * LINE : 0);
        return { lines, size: Math.min(maxH / tall, maxW / Math.max(0.01, widest)) };
      };

      // One line, or two if that lets the letters be noticeably bigger.
      let best = attempt([head]);
      const body = head.slice(note ? 2 : 0);
      const spaces = [...body.matchAll(/ /g)].map((m) => m.index);
      if (spaces.length) {
        const middle = body.length / 2;
        const at = spaces.reduce((a, b) => (Math.abs(b - middle) < Math.abs(a - middle) ? b : a));
        const first = (note ? `${NOTE} ` : '') + body.slice(0, at);
        const two = attempt([first, body.slice(at + 1)]);
        if (two.size > best.size * 1.2) best = two;
      }

      const size = best.size;
      let footSize = size * footRatio;
      if (foot) footSize = Math.min(footSize, maxW / Math.max(0.01, widthAt100(foot)));
      const blockH = best.lines.length * size * LINE + (foot ? size * 0.2 + footSize * LINE : 0);
      let y = (H - blockH) / 2;
      const lines = best.lines.map((text) => {
        const line = { text, size, cy: y + (size * LINE) / 2, colour: 0 };
        y += size * LINE;
        return line;
      });
      if (foot) {
        y += size * 0.2;
        lines.push({ text: foot, size: footSize, cy: y + (footSize * LINE) / 2, colour: 1 });
      }
      // Each line owns the band from halfway to the line above to halfway to the one below.
      lines.forEach((line, i) => {
        line.top = i === 0 ? 0 : (lines[i - 1].cy + line.cy) / 2;
        line.bottom = i === lines.length - 1 ? H : (line.cy + lines[i + 1].cy) / 2;
      });
      return { face, lines };
    }

    /* -------------------------------------------------------------- build */

    function setFont(g, face, size) {
      g.font = `${face.weight} ${size}px ${face.family}`;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.lineCap = 'round';
    }

    /** The sign switched off (dark glass), and each letter lit, as its own picture. */
    function build(W, H, plan, colours, backing) {
      const off = document.createElement('canvas');
      off.width = W;
      off.height = H;
      const o = off.getContext('2d');
      const { face, lines } = plan;

      for (const line of lines) {
        setFont(ctx, face, line.size);
        line.width = ctx.measureText(line.text).width;
        line.x = (W - line.width) / 2;
        // Where each letter starts and ends, for lighting them one at a time.
        line.edges = [];
        for (let i = 0; i <= line.text.length; i++) line.edges.push(line.x + ctx.measureText(line.text.slice(0, i)).width);
      }

      // The acrylic panel it is mounted on, with a standoff in each corner.
      if (backing === 'acrylic') {
        const left = Math.min(...lines.map((l) => l.x)) - lines[0].size * 0.45;
        const right = Math.max(...lines.map((l) => l.x + l.width)) + lines[0].size * 0.45;
        const top = lines[0].cy - lines[0].size * 0.85;
        const last = lines[lines.length - 1];
        const bottom = last.cy + last.size * 0.85;
        const r = Math.min(W, H) * 0.035;
        o.beginPath();
        o.roundRect(left, top, right - left, bottom - top, r);
        o.fillStyle = 'rgba(255, 255, 255, 0.045)';
        o.fill();
        o.lineWidth = Math.max(1, r * 0.08);
        o.strokeStyle = 'rgba(255, 255, 255, 0.2)';
        o.stroke();
        const bolt = r * 0.42;
        for (const [x, y] of [[left + r * 1.1, top + r * 1.1], [right - r * 1.1, top + r * 1.1], [left + r * 1.1, bottom - r * 1.1], [right - r * 1.1, bottom - r * 1.1]]) {
          const metal = o.createRadialGradient(x - bolt * 0.3, y - bolt * 0.3, 0, x, y, bolt);
          metal.addColorStop(0, '#e9eaee');
          metal.addColorStop(1, '#6b6e76');
          o.fillStyle = metal;
          o.beginPath();
          o.arc(x, y, bolt, 0, Math.PI * 2);
          o.fill();
        }
      }

      for (const line of lines) {
        const tube = line.size * face.tube;
        const colour = colours[line.colour];

        setFont(o, face, line.size);
        // The tubes stand a couple of centimetres off the wall: a soft shadow down and to the right.
        o.save();
        o.filter = `blur(${Math.max(1, tube * 0.9).toFixed(1)}px)`;
        o.strokeStyle = 'rgba(0, 0, 0, 0.32)';
        o.fillStyle = o.strokeStyle;
        o.lineWidth = tube * 1.1;
        o.strokeText(line.text, line.x + tube * 1.3, line.cy + tube * 2);
        o.fillText(line.text, line.x + tube * 1.3, line.cy + tube * 2);
        o.restore();
        // Switched off: coloured neon is coated inside, so the glass looks milky,
        // a pale wash of its colour, with darker edges where the glass is thickest.
        o.strokeStyle = css(mix(colour, [0.35, 0.37, 0.42], 0.6), 0.45);
        o.fillStyle = o.strokeStyle;
        o.lineWidth = tube * 1.05;
        o.strokeText(line.text, line.x, line.cy);
        o.fillText(line.text, line.x, line.cy);
        o.strokeStyle = css(mix(colour, [0.94, 0.94, 0.96], 0.72), 0.42);
        o.lineWidth = tube * 0.6;
        o.strokeText(line.text, line.x, line.cy);
        // And the shine along the top of the glass.
        o.strokeStyle = 'rgba(255, 255, 255, 0.38)';
        o.lineWidth = Math.max(0.6, tube * 0.2);
        o.strokeText(line.text, line.x - tube * 0.18, line.cy - tube * 0.24);

        // Lit: each letter on its own, with all of its glow, so one can dim
        // without its light being cut off in a straight line at its neighbours.
        // A wide glow on the wall, the tube's own colour, then its white-hot core.
        const passes = [
          { blur: line.size * 0.9, shadow: css(colour, 0.5), stroke: css(colour, 0.25), width: tube * 2.2 },
          { blur: line.size * 0.32, shadow: css(colour, 0.95), stroke: css(colour, 0.95), width: tube * 1.1 },
          { blur: line.size * 0.06, shadow: css(mix(colour, [1, 1, 1], 0.5), 1), stroke: css(mix(colour, [1, 1, 1], 0.72), 1), width: tube * 0.45 },
          // The glass catching the light along its top edge: a thin streak, just off the core.
          { blur: 0, shadow: 'transparent', stroke: 'rgba(255, 255, 255, 0.55)', width: Math.max(0.6, tube * 0.16), dx: -tube * 0.2, dy: -tube * 0.3, line: true },
        ];
        // Room round the letter for its glow to fade out completely.
        const pad = Math.ceil(line.size * 1.5);
        line.sprites = [];
        for (let i = 0; i < line.text.length; i++) {
          const ch = line.text[i];
          if (ch === ' ') {
            line.sprites.push(null);
            continue;
          }
          const left = Math.floor(line.edges[i]) - pad;
          const top = Math.floor(line.cy - line.size) - pad;
          const sprite = document.createElement('canvas');
          sprite.width = Math.max(1, Math.ceil(line.edges[i + 1] - line.edges[i]) + pad * 2);
          sprite.height = Math.ceil(line.size * 2) + pad * 2;
          const g = sprite.getContext('2d');
          // The tube is the whole line's text cut to this letter's width, not the
          // letter set alone: script faces shape a letter by its neighbours, and
          // the lit tube has to land exactly on the dark glass under it. The glow
          // comes from that cut shape, so it still fades out softly all round.
          const shape = document.createElement('canvas');
          shape.width = sprite.width;
          shape.height = sprite.height;
          const s = shape.getContext('2d');
          for (const pass of passes) {
            s.clearRect(0, 0, shape.width, shape.height);
            s.save();
            s.beginPath();
            s.rect(line.edges[i] - left, 0, line.edges[i + 1] - line.edges[i], shape.height);
            s.clip();
            setFont(s, face, line.size);
            s.strokeStyle = pass.stroke;
            s.fillStyle = pass.stroke;
            s.lineWidth = pass.width;
            const x = line.x - left + (pass.dx || 0);
            const y = line.cy - top + (pass.dy || 0);
            s.strokeText(line.text, x, y);
            if (!pass.line) s.fillText(line.text, x, y);
            s.restore();
            g.shadowBlur = pass.blur;
            g.shadowColor = pass.shadow;
            g.drawImage(shape, 0, 0);
          }
          line.sprites.push({ canvas: sprite, x: left, y: top });
        }
      }
      // Where its light falls on the wall: an oval round the lettering, in the title's colour.
      const first = lines[0];
      const last = lines[lines.length - 1];
      const left = Math.min(...lines.map((l) => l.x));
      const right = Math.max(...lines.map((l) => l.x + l.width));
      // It fades to nothing inside the box, or its edge would show as a rectangle.
      const cx = (left + right) / 2;
      const cy = (first.cy + last.cy) / 2;
      const wash = {
        cx,
        cy,
        rx: Math.min((right - left) * 0.62 + first.size, cx, W - cx),
        ry: Math.min((last.cy - first.cy) / 2 + first.size * 1.4, cy, H - cy),
        colour: colours[0],
      };
      return { off, lines, wash };
    }

    /* ------------------------------------------------------------ flicker */

    function resetLetters(t) {
      letters = [];
      built.lines.forEach((line, li) => {
        for (let i = 0; i < line.text.length; i++) {
          const ch = line.text[i];
          const centre = (line.edges[i] + line.edges[i + 1]) / 2;
          letters.push({
            line: li,
            index: i,
            along: line.width ? clamp((centre - line.x) / line.width, 0, 1) : 0.5,
            eq: 0,
            surgeUntil: 0,
            blank: ch === ' ',
            note: ch === NOTE,
            start: t,
            settle: t,
            state: 1,
            flipAt: 0,
            dipUntil: 0,
            dipLevel: 1,
          });
        }
      });
      // The broken letter, for 'broken': one in the title, never a space.
      const candidates = letters.filter((l) => !l.blank && !l.note && l.line === 0);
      const broken = candidates[Math.floor(Math.random() * candidates.length)];
      for (const l of letters) l.broken = l === broken;
      brokenAt = t + 2 + Math.random() * 3;
      brokenUntil = 0;
    }

    /** Lights the letters in a ragged order, each sputtering before it holds. */
    function powerOn(t) {
      lit = true;
      litAt = t;
      const order = letters.filter((l) => !l.blank);
      order.forEach((l, k) => {
        l.start = t + (k / Math.max(1, order.length)) * 0.45 + Math.random() * 0.25;
        l.settle = l.start + 0.12 + Math.random() * 0.3;
        l.flipAt = l.start;
      });
    }

    /** On and off at random, every few hundredths of a second. */
    function sputter(l, t, low) {
      if (t >= l.flipAt) {
        l.state = l.state > 0.5 ? low : 1;
        l.flipAt = t + 0.03 + Math.random() * 0.07;
      }
      return l.state;
    }

    function level(l, t, dt, mode) {
      if (l.blank) return 0;
      if (!lit) {
        // Switching off: a last stutter as the tubes die, then dark.
        const since = t - darkAt;
        return since < 0.3 ? sputter(l, t, 0) * (1 - since / 0.3) * 0.8 : 0;
      }
      if (t < l.start) return 0;
      if (t < l.settle) return sputter(l, t, 0.06);
      if (l.note) return clamp(0.82 + kick * 0.5, 0, 1);
      if (mode === 'broken' && l.broken) {
        if (t >= brokenAt && !brokenUntil) brokenUntil = t + 0.3 + Math.random() * 0.7;
        if (brokenUntil) {
          if (t < brokenUntil) return sputter(l, t, 0.05);
          brokenUntil = 0;
          brokenAt = t + 2 + Math.random() * 4;
        }
        return 0.9;
      }
      if (mode === 'subtle') {
        // Now and then a letter dips, as if its tube were tired.
        if (t > l.dipUntil && Math.random() < dt * 0.035) {
          l.dipUntil = t + 0.06 + Math.random() * 0.18;
          l.dipLevel = 0.2 + Math.random() * 0.45;
        }
        if (t < l.dipUntil) return sputter(l, t, l.dipLevel);
      }
      return 1;
    }

    /* --------------------------------------------------------------- draw */

    return {
      draw(audio, settings, theme, extra) {
        fit(canvas, extra?.dprCap);
        const W = canvas.width;
        const H = canvas.height;
        if (!W || !H) return;
        const step = Math.min(audio.step || 1, 4);
        const dt = step / 60;
        const t = audio.time || performance.now() / 1000;
        const now = extra?.now || {};
        const playing = !!now.playing && !!now.title;
        const rolling = playing && !now.paused;
        kick += ((audio.beat || 0) - kick) * (1 - Math.pow(0.75, step));
        loud += ((audio.level || 0) - loud) * (1 - Math.pow(0.85, step));
        const react = settings?.neonReact || 'chase';
        // A beat lands when it rises through the line, not too soon after the last.
        const beatNow = audio.beat || 0;
        const onset = beatNow > 0.5 && lastBeat <= 0.5 && t - lastOnset > 0.2;
        lastBeat = beatNow;
        if (onset) {
          lastOnset = t;
          onsets.push(t);
        }
        onsets = onsets.filter((at) => t - at < 1);

        const mode = settings?.neonFlicker || 'subtle';
        const font = settings?.neonFont || 'script';
        const colourMode = settings?.neonColorMode || 'classic';
        const stops = stopsOf(theme);
        const colours = PAIRS[colourMode] || [along(stops, 0.15), along(stops, 0.85)];
        const note = settings?.neonNote !== false;
        const showArtist = settings?.neonArtist !== false;

        // The song the sign should say. Nothing playing: an unlit sign with the name on it.
        const wantTitle = playing ? now.title : 'Bars';
        const wantArtist = playing && showArtist ? now.artist || '' : '';
        const wantKey = `${wantTitle}\n${wantArtist}`;

        // A new song: switch the old one off first, then put up the new one.
        if (shownKey !== null && wantKey !== shownKey && lit && !swapping) {
          swapping = true;
          swapAt = t;
          lit = false;
          darkAt = t;
        }
        if (shownKey === null || (wantKey !== shownKey && (!swapping || t - swapAt > 0.35))) {
          shownKey = wantKey;
          shown = { title: wantTitle, artist: wantArtist };
          swapping = false;
          buildKey = '';
        }

        const key = [W, H, shownKey, font, note, settings?.neonBacking, colours.map((c) => c.join()).join('|')].join(';');
        if (key !== buildKey) {
          buildKey = key;
          built = build(W, H, layout(W, H, shown.title, shown.artist, font, note), colours, settings?.neonBacking || 'none');
          resetLetters(t);
          if (lit) {
            // Rebuilt while lit (a resize, new colours): stay on, no sputter.
            for (const l of letters) l.start = l.settle = t - 1;
          }
        }

        // On while the music plays, off while it is paused or stopped.
        if (rolling && !lit && !swapping) powerOn(t);
        if (!rolling && lit) {
          lit = false;
          darkAt = t;
        }

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(built.off, 0, 0);

        // 60 Hz hum: the tiniest shimmer across the whole sign.
        const hum = 0.96 + 0.04 * Math.random();
        // Each letter's light, glow and all, at its own brightness. Light adds
        // up, so where two letters' glows meet it is brighter, not covered.
        const levels = letters.map((l) => level(l, t, dt, mode));
        const boost = new Float32Array(letters.length);
        if (lit) {
          const bands = audio.bands || [];
          // The top quarter of the bands is mostly hiss: the equalizer spreads the rest.
          const usable = Math.max(1, Math.floor(bands.length * 0.75));
          const ease = 1 - Math.pow(0.55, step);
          const loudness = clamp(loud * 1.8, 0, 1);
          letters.forEach((l, i) => {
            if (l.blank || l.note || levels[i] <= 0) return;
            if (react === 'chase') {
              // Each beat sends a pulse along every line, left to right, in about half a second.
              for (const at of onsets) {
                const age = t - at;
                const head = (age / 0.5) * 1.3 - 0.15;
                const d = (l.along - head) / 0.12;
                boost[i] += Math.exp(-d * d) * 1.2 * (1 - age);
              }
            } else if (react === 'eq') {
              const band = bands.length ? bands[Math.min(usable - 1, Math.round(l.along * (usable - 1)))] : 0;
              l.eq += (clamp(band * 1.3, 0, 1) - l.eq) * ease;
              // Never fully out, so the words stay readable.
              levels[i] *= 0.3 + 0.7 * l.eq;
              boost[i] = Math.max(0, l.eq - 0.65) * 1.2;
            } else if (react === 'surge') {
              // A big kick knocks a letter or two out for a blink.
              if (onset && beatNow > 0.75 && Math.random() < 2.5 / Math.max(4, letters.length)) l.surgeUntil = t + 0.08 + Math.random() * 0.1;
              const blink = t < l.surgeUntil ? (Math.random() < 0.5 ? 0.08 : 0.8) : 1;
              levels[i] *= (0.45 + 0.55 * loudness) * blink;
              boost[i] = kick * 0.3;
            } else if (react === 'flare') {
              boost[i] = kick * 0.35;
            }
          });
        }
        // How much the music is lighting it up on top, for the wall.
        let pump = 0;
        let pumped = 0;
        letters.forEach((l, i) => {
          if (l.blank) return;
          pump += boost[i] * levels[i];
          pumped++;
        });
        pump = pumped ? pump / pumped : 0;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        // The wall lit by the sign: brighter the more of it is on, and on the beat.
        let on = 0;
        let lettersOn = 0;
        letters.forEach((l, i) => {
          if (l.blank) return;
          on += levels[i];
          lettersOn++;
        });
        const share = lettersOn ? on / lettersOn : 0;
        if (share > 0.01) {
          const { cx, cy, rx, ry, colour } = built.wash;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(rx / ry, 1);
          const light = ctx.createRadialGradient(0, 0, 0, 0, 0, ry);
          const strength = share * hum * (0.16 + 0.12 * Math.min(1, pump * 2.5));
          light.addColorStop(0, css(colour, strength));
          light.addColorStop(0.55, css(colour, strength * 0.45));
          light.addColorStop(1, css(colour, 0));
          ctx.fillStyle = light;
          ctx.fillRect(-ry, -ry, ry * 2, ry * 2);
          ctx.restore();
        }
        const lay = (alphaOf) => {
          for (let i = 0; i < letters.length; i++) {
            const l = letters[i];
            const sprite = built.lines[l.line].sprites[l.index];
            if (!sprite) continue;
            const a = clamp(alphaOf(levels[i], i), 0, 1);
            if (a < 0.01) continue;
            ctx.globalAlpha = a;
            ctx.drawImage(sprite.canvas, sprite.x, sprite.y);
          }
        };
        lay((v) => v * hum);

        // The music's light on top: the same letters again, laid over themselves.
        if (pump > 0.002) lay((v, i) => v * boost[i]);
        ctx.restore();
      },
    };
  }

  window.WeyvLab.register('neon', neon);
})();
