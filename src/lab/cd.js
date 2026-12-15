'use strict';

/**
 *
 * (retro.js) sibling: a disc with the song on it that spins while it plays,
 * faster near the start of the song and slower near the end (a CD reads from
 * the middle out at a steady speed along the track), and a rainbow sheen that
 * stays where the light is while the disc turns under it, brightening with
 * the music.
 *
 * Looks: the disc's face (cdFace: printed, album art, a burned CD-R written
 * on with a marker, or the shiny underside), what it sits in (cdSetup: on its
 * own, half out of its jewel case, or in a player of cdPlayer portable or
 * hifi), and recently played songs fanned out behind it as jewel cases.
 * cdView 'wheel' is the Vinyl's Song wheel instead: the disc on the left,
 * the song playing and the ones before it fanned round its edge.
 *
 * Registers with WeyvLab (scenes.js). audio and extra are as in retro.js.
 * Drawing is in the disc's millimetres: a CD is 120 across.
 */
(function () {
  const { stopsOf, along, css, fit } = window.WeyvLab.tools;

  const TAU = Math.PI * 2;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

  const HAND = '"Segoe Print", "Ink Free", "Segoe UI", sans-serif';
  const PRINT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';
  const MONO = 'Consolas, "Cascadia Mono", monospace';

  // How much room each setup takes, in millimetres.
  const SETUP_SIZES = {
    disc: { w: 120, h: 120 },
    case: { w: 206, h: 125 },
    portable: { w: 136, h: 164 },
    hifi: { w: 214, h: 140 },
  };

  // The disc's radii: the hole, the clear hub, where the label starts, the edge.
  const R_HOLE = 7.5;
  const R_HUB = 17;
  const R_LABEL = 19;
  const R_DISC = 60;

  // Turns a second: about this fast at the start of the song, slowing to
  // RPS_END by its end. Real discs spin 3 to 8 times faster, which a screen
  // can only show as a blur.
  const RPS_START = 1.1;
  const RPS_END = 0.5;
  // cdSpin: how fast it turns against that, or not at all.
  const SPIN = { still: 0, slow: 0.45, normal: 1, fast: 2 };

  const timeText = (ms) => {
    const seconds = Math.max(0, Math.floor((ms || 0) / 1000));
    return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  };

  function cd(canvas) {
    const ctx = canvas.getContext('2d');
    let angle = 0;
    let spin = 0;      // 0 stopped .. 1 at speed, eased so it spins up and down
    let kick = 0;
    let glow = 0;      // the music's level, smoothed, for the sheen
    let hue = 0;       // where the rainbow's colours are, drifting with the bass
    let scroll = 0;    // the hi-fi display's title, when it doesn't fit

    /* -------------------------------------------------------------- helpers */

    function roundBox(x, y, w, h, r) {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
    }

    /** A ring from r0 to r1 about the origin, to fill or clip with 'evenodd'. */
    function ring(r0, r1) {
      ctx.beginPath();
      ctx.arc(0, 0, r1, 0, TAU);
      ctx.moveTo(r0, 0);
      ctx.arc(0, 0, r0, 0, TAU, true);
    }

    /** An image cropped to fill a box, like CSS's object-fit: cover. */
    function cover(image, x, y, w, h) {
      const iw = image.naturalWidth || image.width;
      const ih = image.naturalHeight || image.height;
      if (!iw || !ih) return;
      const scale = Math.max(w / iw, h / ih);
      const sw = w / scale;
      const sh = h / scale;
      ctx.drawImage(image, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
    }

    /** Text squeezed (then cut short) to fit `width`. */
    function fitText(text, x, y, width, size, minSize, family, weight) {
      let px = size;
      ctx.font = `${weight} ${px}px ${family}`;
      while (ctx.measureText(text).width > width && px > minSize) {
        px -= 0.2;
        ctx.font = `${weight} ${px}px ${family}`;
      }
      let shown = text;
      while (ctx.measureText(shown).width > width && shown.length > 1) shown = shown.slice(0, -2) + '…';
      ctx.fillText(shown, x, y);
    }

    function glare(x, y, w, h, strength) {
      const g = ctx.createLinearGradient(x, y, x + w * 0.6, y + h);
      g.addColorStop(0, `rgba(255, 255, 255, ${strength})`);
      g.addColorStop(0.45, `rgba(255, 255, 255, ${strength * 0.15})`);
      g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
    }

    /* ----------------------------------------------------------------- disc */

    // Polished metal: light and dark wedges that stay put while the disc turns,
    // the way the room's reflection does.
    function metal(dark) {
      const g = ctx.createConicGradient(-0.6, 0, 0);
      const tones = dark
        ? ['#555963', '#a9adb6', '#3f434c', '#8d919a', '#555963']
        : ['#c9ccd3', '#f1f2f5', '#a6aab3', '#e4e6ea', '#c9ccd3'];
      tones.forEach((tone, i) => g.addColorStop(i / (tones.length - 1), tone));
      ctx.fillStyle = g;
      ring(R_HUB, R_DISC - 0.6);
      ctx.fill('evenodd');
    }

    /**
     * The rainbow: two lobes across from each other, where the light catches
     * the tracks, with a white glint in the middle of each.
     */
    function sheen(strength, light) {
      if (strength <= 0.002) return;
      const rainbow = ctx.createConicGradient(light, 0, 0);
      const glint = ctx.createConicGradient(light, 0, 0);
      const N = 48;
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * TAU;
        const lobe = Math.pow(Math.abs(Math.cos(a)), 5);
        const shade = (hue + (i / N) * 720) % 360;
        rainbow.addColorStop(i / N, `hsla(${shade.toFixed(1)}, 95%, 62%, ${(lobe * strength).toFixed(3)})`);
        glint.addColorStop(i / N, `rgba(255, 255, 255, ${(Math.pow(Math.abs(Math.cos(a)), 40) * strength * 0.9).toFixed(3)})`);
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ring(R_HUB + 1, R_DISC - 1);
      ctx.fillStyle = rainbow;
      ctx.fill('evenodd');
      ctx.fillStyle = glint;
      ctx.fill('evenodd');
      ctx.restore();
    }

    // The label's writing, in the disc's turning frame.
    function writing(look, ink, sub, family, weight, upper) {
      const title = upper ? look.title.toUpperCase() : look.title;
      const artist = upper ? look.artist.toUpperCase() : look.artist;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = ink;
      fitText(title, 0, -28, 74, family === HAND ? 8 : 6.4, 3.6, family, weight);
      ctx.fillStyle = sub;
      fitText(artist, 0, 37, 66, family === HAND ? 5.4 : 4.4, 3, family, family === HAND ? '400' : '600');
    }

    // The face of the disc, drawn turned; it is clipped to the disc already.
    function face(look) {
      const { stops, bands } = look;
      const type = look.face === 'art' && !look.art ? 'printed' : look.face;

      if (type === 'printed' || type === 'art') {
        ctx.save();
        ring(R_LABEL, R_DISC - 1.5);
        ctx.clip('evenodd');
        if (type === 'art') {
          cover(look.art, -R_DISC, -R_DISC, R_DISC * 2, R_DISC * 2);
          // Darker at the top and bottom, where the song is printed.
          const shade = ctx.createLinearGradient(0, -R_DISC, 0, R_DISC);
          shade.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
          shade.addColorStop(0.3, 'rgba(0, 0, 0, 0.05)');
          shade.addColorStop(0.7, 'rgba(0, 0, 0, 0.05)');
          shade.addColorStop(1, 'rgba(0, 0, 0, 0.6)');
          ctx.fillStyle = shade;
          ctx.fillRect(-R_DISC, -R_DISC, R_DISC * 2, R_DISC * 2);
        } else {
          const print = ctx.createLinearGradient(-R_DISC, -R_DISC, R_DISC, R_DISC);
          stops.forEach((s, i) => print.addColorStop(i / (stops.length - 1), css(s, 1)));
          ctx.fillStyle = print;
          ctx.fillRect(-R_DISC, -R_DISC, R_DISC * 2, R_DISC * 2);
          const depth = ctx.createRadialGradient(0, 0, R_LABEL, 0, 0, R_DISC);
          depth.addColorStop(0, 'rgba(0, 0, 0, 0.3)');
          depth.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = depth;
          ctx.fillRect(-R_DISC, -R_DISC, R_DISC * 2, R_DISC * 2);
          // Printed rings that swell with the bass, the mids and the highs.
          [[0, 8], [16, 26], [34, 48]].forEach(([from, to], i) => {
            let v = 0;
            for (let b = from; b < to; b++) v += bands[b] || 0;
            v = clamp(v / (to - from), 0, 1);
            ctx.strokeStyle = `rgba(255, 255, 255, ${0.18 + 0.4 * v})`;
            ctx.lineWidth = 0.35 + v * 1.8;
            ctx.beginPath();
            ctx.arc(0, 0, 45 + i * 4.2, 0, TAU);
            ctx.stroke();
          });
        }
        ctx.restore();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
        ctx.shadowBlur = 1.6;
        writing(look, '#ffffff', 'rgba(255, 255, 255, 0.85)', PRINT, '700', true);
        ctx.shadowBlur = 0;
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
        ctx.font = `600 2.3px ${PRINT}`;
        ctx.fillText('WEYV  DIGITAL AUDIO', 0, 46.5);
      } else if (type === 'burned') {
        // A CD-R: the maker's ring printed round the edge, and the song in marker.
        ctx.fillStyle = 'rgba(70, 80, 110, 0.55)';
        ctx.font = `700 2.6px ${PRINT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const brand = 'WEYV  CD-R  80 MIN  ·  700 MB  ·  1x-52x  ·  ';
        const chars = brand.repeat(2);
        const step = 2.2 / 55;
        for (let i = 0; i < chars.length; i++) {
          const a = -Math.PI / 2 + (i - chars.length / 2) * step;
          ctx.save();
          ctx.rotate(a + Math.PI / 2);
          ctx.fillText(chars[i], 0, -55);
          ctx.restore();
        }
        ctx.save();
        ctx.rotate(-0.07);
        writing(look, '#1d2a6e', 'rgba(29, 42, 110, 0.8)', HAND, '600', false);
        ctx.restore();
        // A little underline under the title, done in one go.
        ctx.strokeStyle = 'rgba(29, 42, 110, 0.7)';
        ctx.lineWidth = 0.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-26, -22);
        ctx.quadraticCurveTo(0, -19.5, 28, -23.5);
        ctx.stroke();
      } else {
        // The underside: the mirror band round the hub, and where the music ends.
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
        ctx.lineWidth = 0.4;
        ctx.beginPath();
        ctx.arc(0, 0, 22.5, 0, TAU);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.18)';
        ctx.beginPath();
        ctx.arc(0, 0, 54, 0, TAU);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.font = `600 1.7px ${PRINT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('WEYV 0001 · MADE IN WINDOWS', 0, -19.7);
      }
    }

    /**
     * The disc, centred on the current origin, 120 across. Its hole is left
     * empty, so whatever it sits on shows through.
     */
    function disc(look) {
      if (look.shadow) {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
        ctx.shadowBlur = look.shadow;
        ctx.shadowOffsetY = look.shadow * 0.3;
        ctx.fillStyle = 'rgba(120, 124, 132, 0.6)';
        ring(R_HOLE, R_DISC);
        ctx.fill('evenodd');
        ctx.restore();
      }
      ctx.save();
      ring(R_HOLE, R_DISC);
      ctx.clip('evenodd');
      // The clear plastic hub and edge.
      ctx.fillStyle = 'rgba(214, 220, 230, 0.32)';
      ctx.fillRect(-R_DISC, -R_DISC, R_DISC * 2, R_DISC * 2);
      metal(look.face === 'shiny');
      ctx.save();
      ctx.rotate(look.angle);
      face(look);
      ctx.restore();
      const strength = { shiny: 0.5, burned: 0.16, printed: 0.07, art: 0.06 }[look.face] ?? 0.07;
      sheen(strength * (0.75 + 0.9 * look.glow + 0.5 * look.kick), -0.7);
      ctx.restore();

      // The edges: the rim, the stacking ring, the hole.
      ctx.lineWidth = 0.4;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.beginPath();
      ctx.arc(0, 0, R_DISC - 0.2, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.beginPath();
      ctx.arc(0, 0, R_HUB - 0.6, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)';
      ctx.beginPath();
      ctx.arc(0, 0, R_HOLE + 0.2, 0, TAU);
      ctx.stroke();
    }

    /* ----------------------------------------------------------- jewel case */

    /**
     * A jewel case, 142 x 125 from the current origin: the cover on its
     * booklet behind the clear lid, the hinge down the left.
     */
    function jewelCase(art, title, artist, stops, shadow) {
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
      ctx.shadowBlur = shadow;
      ctx.shadowOffsetY = shadow * 0.25;
      ctx.fillStyle = 'rgba(16, 16, 20, 0.94)';
      roundBox(0, 0, 142, 125, 2);
      ctx.fill();
      ctx.restore();

      // The booklet.
      ctx.save();
      ctx.beginPath();
      ctx.rect(14, 2.5, 120, 120);
      ctx.clip();
      const print = ctx.createLinearGradient(14, 2.5, 134, 122.5);
      stops.forEach((s, i) => print.addColorStop(i / (stops.length - 1), css(s, 1)));
      ctx.fillStyle = print;
      ctx.fillRect(14, 2.5, 120, 120);
      if (art) {
        cover(art, 14, 2.5, 120, 120);
      } else {
        // No cover: the disc's rings, and the song printed under them.
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 0.7;
        for (let r = 8; r < 60; r += 7) {
          ctx.beginPath();
          ctx.arc(74, 52, r, 0, TAU);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.fillRect(14, 92, 120, 30.5);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        fitText(title.toUpperCase(), 20, 104, 108, 7, 3.6, PRINT, '700');
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        fitText(artist.toUpperCase(), 20, 113, 108, 4.6, 3, PRINT, '600');
      }
      ctx.restore();

      // The hinge: a spine with its pegs.
      const spine = ctx.createLinearGradient(0, 0, 12, 0);
      spine.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
      spine.addColorStop(1, 'rgba(255, 255, 255, 0.04)');
      ctx.fillStyle = spine;
      ctx.fillRect(0.5, 0.5, 11.5, 124);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
      for (const y of [4, 116]) ctx.fillRect(3, y, 6, 5);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 0.4;
      ctx.beginPath();
      ctx.moveTo(12.2, 1);
      ctx.lineTo(12.2, 124);
      ctx.stroke();

      // The lid: a glint, its edge, and the tabs that hold the booklet.
      glare(0, 0, 142, 125, 0.18);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
      ctx.lineWidth = 0.6;
      roundBox(0.3, 0.3, 141.4, 124.4, 1.8);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
      for (const y of [20, 98]) ctx.fillRect(136.5, y, 2.2, 7);
    }

    /* -------------------------------------------------------------- players */

    // A small transport button: its symbol, pressed in while it is the active one.
    function key(x, y, w, h, symbol, down, face, round) {
      const sink = down ? h * 0.25 : 0;
      ctx.fillStyle = face;
      roundBox(x, y + sink, w, h - sink, round ? Math.min(w, h) / 2 : 1.2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 0.3;
      ctx.stroke();
      ctx.fillStyle = down ? 'rgba(255, 255, 255, 0.95)' : 'rgba(255, 255, 255, 0.6)';
      const cx = x + w / 2;
      const cy = y + sink + (h - sink) / 2;
      const s = Math.min(w, h - sink) * 0.22;
      ctx.beginPath();
      if (symbol === 'play') {
        ctx.moveTo(cx - s * 0.8, cy - s);
        ctx.lineTo(cx + s, cy);
        ctx.lineTo(cx - s * 0.8, cy + s);
      } else if (symbol === 'pause') {
        ctx.rect(cx - s * 0.8, cy - s * 0.85, s * 0.55, s * 1.7);
        ctx.rect(cx + s * 0.25, cy - s * 0.85, s * 0.55, s * 1.7);
      } else if (symbol === 'stop') {
        ctx.rect(cx - s * 0.8, cy - s * 0.8, s * 1.6, s * 1.6);
      } else if (symbol === 'next' || symbol === 'prev') {
        const d = symbol === 'next' ? 1 : -1;
        ctx.moveTo(cx - s * 0.9 * d, cy - s * 0.8);
        ctx.lineTo(cx + s * 0.4 * d, cy);
        ctx.lineTo(cx - s * 0.9 * d, cy + s * 0.8);
        ctx.rect(d > 0 ? cx + s * 0.45 : cx - s * 0.75, cy - s * 0.8, s * 0.3, s * 1.6);
      } else if (symbol === 'open') {
        ctx.moveTo(cx - s, cy + s * 0.1);
        ctx.lineTo(cx, cy - s);
        ctx.lineTo(cx + s, cy + s * 0.1);
        ctx.rect(cx - s, cy + s * 0.45, s * 2, s * 0.45);
      }
      ctx.fill();
    }

    // The spindle the disc sits on, showing through its hole.
    function spindle(turn) {
      const g = ctx.createRadialGradient(-1.5, -1.5, 0.5, 0, 0, 9);
      g.addColorStop(0, '#e6e7ea');
      g.addColorStop(1, '#5d6068');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
      for (let i = 0; i < 3; i++) {
        const a = turn + (i / 3) * TAU;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 5, Math.sin(a) * 5, 1.1, 0, TAU);
        ctx.fill();
      }
    }

    /** A portable player: round, the disc under a tinted lid, a small LCD in front. */
    function portable(look) {
      const base = mix(along(look.stops, 0.15), [0.16, 0.16, 0.18], 0.6);
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
      ctx.shadowBlur = look.shadow;
      ctx.shadowOffsetY = look.shadow * 0.3;
      const body = ctx.createLinearGradient(0, 0, 0, 164);
      body.addColorStop(0, css(base.map((v) => Math.min(1, v * 1.6 + 0.06)), 1));
      body.addColorStop(1, css(base.map((v) => v * 0.7), 1));
      ctx.fillStyle = body;
      roundBox(0, 0, 136, 164, 30);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 0.6;
      roundBox(0.6, 0.6, 134.8, 162.8, 29.5);
      ctx.stroke();

      // The well under the lid, the disc in it.
      ctx.save();
      ctx.translate(68, 67);
      ctx.fillStyle = '#09090b';
      ctx.beginPath();
      ctx.arc(0, 0, 63.5, 0, TAU);
      ctx.fill();
      spindle(look.angle);
      disc({ ...look, shadow: 0 });
      // The lid over it: tinted, with a glint and a rim.
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, 63.5, 0, TAU);
      ctx.clip();
      ctx.fillStyle = css(along(look.stops, 0.5), 0.08);
      ctx.fillRect(-64, -64, 128, 128);
      glare(-64, -64, 128, 128, 0.16);
      ctx.restore();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, 63.5, 0, TAU);
      ctx.stroke();
      ctx.restore();

      // The LCD: play or pause, the track, the time, and a little level meter.
      ctx.fillStyle = '#9fae96';
      roundBox(34, 136, 68, 13, 1.6);
      ctx.fill();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.fillRect(34, 136, 68, 1.4);
      const ink = 'rgba(28, 36, 26, 0.88)';
      ctx.fillStyle = ink;
      ctx.beginPath();
      if (look.rolling) {
        ctx.moveTo(37.5, 139.2);
        ctx.lineTo(41.5, 142.5);
        ctx.lineTo(37.5, 145.8);
      } else {
        ctx.rect(37.5, 139.2, 1.3, 6.6);
        ctx.rect(40, 139.2, 1.3, 6.6);
      }
      ctx.fill();
      ctx.font = `700 6.4px ${MONO}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(String(look.track).padStart(2, '0'), 44, 142.8);
      ctx.fillText(timeText(look.elapsed), 59, 142.8);
      for (let i = 0; i < 6; i++) {
        const v = clamp(look.bands[i * 7] || 0, 0, 1);
        const h = 1 + v * 8;
        ctx.fillRect(87 + i * 2.2, 147 - h, 1.4, h);
      }

      // Buttons either side of it, and the maker's mark under it.
      const face = css(base.map((v) => v * 0.75), 1);
      key(12, 137, 16, 11, look.rolling ? 'pause' : 'play', false, face, true);
      key(108, 137, 16, 11, 'stop', !look.rolling, face, true);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.font = `800 4px ${PRINT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('WEYV', 68, 155.5);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
      ctx.font = `600 2px ${PRINT}`;
      ctx.fillText('ANTI-SKIP  ·  DIGITAL', 68, 159.6);
    }

    /** A hi-fi top-loader: brushed metal, the disc under a smoked lid, a glowing display. */
    function hifi(look) {
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
      ctx.shadowBlur = look.shadow;
      ctx.shadowOffsetY = look.shadow * 0.3;
      const body = ctx.createLinearGradient(0, 0, 0, 140);
      body.addColorStop(0, '#2c2d31');
      body.addColorStop(1, '#151619');
      ctx.fillStyle = body;
      roundBox(0, 0, 214, 140, 4);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.025)';
      ctx.lineWidth = 0.25;
      for (let y = 2; y < 138; y += 1.3) {
        ctx.beginPath();
        ctx.moveTo(2, y);
        ctx.lineTo(212, y);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.lineWidth = 0.5;
      roundBox(0.5, 0.5, 213, 139, 3.6);
      ctx.stroke();

      // The well and the disc.
      ctx.save();
      ctx.translate(70, 70);
      ctx.fillStyle = '#08080a';
      ctx.beginPath();
      ctx.arc(0, 0, 64, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
      spindle(look.angle);
      disc({ ...look, shadow: 0 });
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, 64, 0, TAU);
      ctx.clip();
      ctx.fillStyle = 'rgba(20, 16, 12, 0.22)';
      ctx.fillRect(-64, -64, 128, 128);
      glare(-64, -64, 128, 128, 0.12);
      ctx.restore();
      ctx.restore();

      // The display: the track, the time, the song scrolling, a little spectrum.
      const tint = mix(along(look.stops, 0.55), [0.55, 1, 0.95], 0.35);
      ctx.fillStyle = '#050607';
      roundBox(142, 10, 64, 46, 2);
      ctx.fill();
      ctx.save();
      roundBox(142, 10, 64, 46, 2);
      ctx.clip();
      ctx.shadowColor = css(tint, 0.85);
      ctx.shadowBlur = 2.5;
      ctx.fillStyle = css(tint, 0.95);
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.font = `600 2.6px ${PRINT}`;
      ctx.fillText('TRACK', 146, 16);
      ctx.fillText(look.rolling ? '▶ PLAY' : '❚❚ PAUSE', 185, 16);
      ctx.font = `700 9px ${MONO}`;
      ctx.fillText(String(look.track).padStart(2, '0'), 146, 24.5);
      ctx.textAlign = 'right';
      ctx.fillText(timeText(look.elapsed), 203, 24.5);
      // The song, scrolling when it doesn't fit.
      ctx.textAlign = 'left';
      ctx.font = `600 4.4px ${PRINT}`;
      const line = look.artist ? `${look.title}  ·  ${look.artist}` : look.title;
      const width = ctx.measureText(line).width;
      if (width <= 56) {
        ctx.fillText(line, 146, 36);
      } else {
        const loop = width + 20;
        const off = scroll % loop;
        ctx.fillText(line, 146 - off, 36);
        ctx.fillText(line, 146 - off + loop, 36);
      }
      ctx.shadowBlur = 0;
      for (let i = 0; i < 16; i++) {
        const v = clamp(look.bands[Math.floor((i / 16) * 48)] || 0, 0, 1);
        const segs = Math.round(v * 6);
        for (let k = 0; k < 6; k++) {
          ctx.fillStyle = css(tint, k < segs ? 0.95 : 0.1);
          ctx.fillRect(146 + i * 3.6, 52 - k * 1.7, 2.6, 1.1);
        }
      }
      ctx.restore();

      // Keys: two rows of three.
      const keyFace = '#3a3b40';
      [['prev', false], [look.rolling ? 'pause' : 'play', false], ['next', false], ['stop', !look.rolling], ['open', false]].forEach(([symbol, down], i) => {
        const col = i % 3;
        const row = Math.floor(i / 3);
        key(142 + col * 22, 64 + row * 15, 20, 12, symbol, down, keyFace);
      });
      // The play light and the maker's mark.
      const lamp = look.rolling ? 0.6 + 0.4 * look.kick : 0.15;
      ctx.fillStyle = `rgba(90, 255, 140, ${lamp})`;
      ctx.beginPath();
      ctx.arc(196, 85, 1.4, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.font = `800 5px ${PRINT}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('WEYV', 206, 126);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.font = `600 2.1px ${PRINT}`;
      ctx.fillText('DIGITAL AUDIO DISC PLAYER', 206, 131);
    }

    /* ----------------------------------------------- the recently played fan */

    // Covers arrive as data URLs; each is decoded once and kept while it's in the fan.
    const covers = new Map();
    function coverFor(src) {
      if (!src) return null;
      let entry = covers.get(src);
      if (!entry) {
        const image = new Image();
        entry = { image, ready: false };
        image.onload = () => {
          entry.ready = true;
        };
        image.src = src;
        covers.set(src, entry);
      }
      return entry.ready ? entry.image : null;
    }
    function forgetCovers(recent) {
      const keep = new Set(recent.map((song) => song.art));
      for (const src of covers.keys()) if (!keep.has(src)) covers.delete(src);
    }

    const FAN_MAX = 6;
    const FAN_STEP = 0.15;
    const FAN_OUT = 0.5;
    let fanTop = '';
    let slide = 0;

    // Like the cassette's: cases held like a hand of cards from below the setup.
    function fanLayout(size, count) {
      const caseH = size.h * 0.86;
      const caseW = (caseH * 142) / 125;
      const pivot = { x: size.w / 2, y: size.h * 1.15 };
      const lift = pivot.y - caseH * (1 - FAN_OUT);
      const spread = (count - 1) / 2;
      const angleOf = (slot) => (slot - spread) * FAN_STEP;
      return { caseW, caseH, pivot, lift, angle: angleOf };
    }

    function fanCorners(fan, slot) {
      const a = fan.angle(slot);
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      return [[-fan.caseW / 2, -fan.lift - fan.caseH], [fan.caseW / 2, -fan.lift - fan.caseH], [-fan.caseW / 2, -fan.lift], [fan.caseW / 2, -fan.lift]]
        .map(([x, y]) => [fan.pivot.x + x * cos - y * sin, fan.pivot.y + x * sin + y * cos]);
    }

    function fanBehind(recent, size, look) {
      const fan = fanLayout(size, recent.length);
      for (let i = recent.length - 1; i >= 0; i--) {
        const song = recent[i];
        ctx.save();
        ctx.globalAlpha = i === 0 ? 1 - slide : 1;
        ctx.translate(fan.pivot.x, fan.pivot.y);
        ctx.rotate(fan.angle(i - slide));
        ctx.translate(-fan.caseW / 2, -fan.lift - fan.caseH);
        ctx.scale(fan.caseW / 142, fan.caseH / 125);
        jewelCase(coverFor(song.art), song.title || '', song.artist || '', look.stops, look.shadow * 0.6);
        ctx.restore();
      }
    }

    /* ----------------------------------------------------------- song wheel */

    const FONT = '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif';
    const WHEEL_MAX = 12;
    let wheelId = '';
    let roll = 0;

    // Text cut to fit, kept until the text or the room for it changes.
    const fitted = new Map();
    function cutToFit(text, room) {
      const key = `${ctx.font}|${Math.round(room)}|${text}`;
      let value = fitted.get(key);
      if (value === undefined) {
        value = text;
        if (ctx.measureText(value).width > room) {
          while (value.length > 1 && ctx.measureText(value + '…').width > room) value = value.slice(0, -1);
          value = value.trimEnd() + '…';
        }
        if (fitted.size > 200) fitted.clear();
        fitted.set(key, value);
      }
      return value;
    }

    /**
     * Song wheel, the Vinyl's view (src/boxviz/scenes.js): the disc on the
     * left, the song playing and the ones before it fanned round its edge like
     * a dial, rolling on a notch when the song changes. In canvas pixels.
     */
    function drawWheel(W, H, look, now, step) {
      const songs = [];
      if (now.playing && now.title) songs.push({ title: now.title, artist: now.artist || '', now: true });
      const recent = Array.isArray(now.recent) ? now.recent.slice(0, WHEEL_MAX) : [];
      forgetCovers(recent);
      for (const song of recent) songs.push(song);

      const id = songs[0] && songs[0].now ? `${songs[0].title}\u0000${songs[0].artist}` : wheelId;
      if (id !== wheelId) {
        if (wheelId) roll -= 1;
        wheelId = id;
      }
      roll += (0 - roll) * (1 - Math.pow(1 - 0.07, step));

      const radius = Math.max(4, Math.min(H * 0.44, W * 0.42));
      const cx = Math.max(radius * 0.45, W * 0.06 + radius * 0.3);
      const cy = H / 2;
      const glowColour = along(look.stops, 0.6);

      const halo = ctx.createRadialGradient(cx, cy, radius * 0.85, cx, cy, radius * 1.3);
      halo.addColorStop(0, css(glowColour, 0.2 + look.glow * 0.3 + look.kick * 0.25));
      halo.addColorStop(1, css(glowColour, 0));
      // Only round the edge: a CD's hub and hole are see-through.
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.3, 0, TAU);
      ctx.moveTo(cx + radius * 0.97, cy);
      ctx.arc(cx, cy, radius * 0.97, 0, TAU, true);
      ctx.fill('evenodd');

      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(radius / R_DISC, radius / R_DISC);
      disc({ ...look, shadow: 0 });
      ctx.restore();

      const titleSize = Math.max(9, radius * 0.1);
      const artistSize = Math.max(8, radius * 0.075);
      ctx.save();
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      if (!songs.length) {
        ctx.font = `600 ${titleSize}px ${FONT}`;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
        ctx.shadowBlur = 6;
        ctx.fillText('Play something', cx + radius * 1.12, cy);
        ctx.restore();
        return;
      }

      // Notches round the rim, from just above the middle on down.
      const GAP = 0.34;
      const START = -0.55;
      const ring = radius * 1.1;
      const accent = css(look.stops[look.stops.length - 1], 1);
      for (let i = songs.length - 1; i >= 0; i--) {
        const song = songs[i];
        const turn = START + (i - roll) * GAP;
        const away = Math.abs(turn);
        if (away > 1.45) continue;
        const near = Math.cos(Math.min(1.45, away));
        const scale = 0.55 + 0.45 * near;
        const alpha = clamp(1.35 - away * 0.85, 0, 1) * (song.now ? 1 : 0.82);
        if (alpha <= 0.01) continue;
        const reach = ring + radius * 0.12 * away;
        const x = cx + Math.cos(turn) * reach;
        const y = cy + Math.sin(turn) * reach * 0.92;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(x, y);
        ctx.rotate(turn * 0.62);
        ctx.scale(scale, scale);

        const size = radius * (song.now ? 0.26 : 0.2);
        const art = song.now ? look.art : coverFor(song.art);
        ctx.save();
        ctx.shadowColor = song.now ? css(glowColour, 0.7) : 'rgba(0, 0, 0, 0.5)';
        ctx.shadowBlur = song.now ? radius * 0.12 * (0.6 + look.kick * 0.6) : radius * 0.05;
        roundBox(0, -size / 2, size, size, size * 0.14);
        ctx.fillStyle = '#16161b';
        ctx.fill();
        ctx.restore();
        ctx.save();
        roundBox(0, -size / 2, size, size, size * 0.14);
        ctx.clip();
        if (art) {
          cover(art, 0, -size / 2, size, size);
        } else {
          const print = ctx.createLinearGradient(0, -size / 2, size, size / 2);
          look.stops.forEach((s, k) => print.addColorStop(k / (look.stops.length - 1), css(s, 1)));
          ctx.fillStyle = print;
          ctx.fillRect(0, -size / 2, size, size);
        }
        ctx.restore();

        const tx = size * 1.22;
        const room = Math.max(20, (W - x - radius * 0.08) / scale - tx);
        ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
        ctx.shadowBlur = 6;
        const big = song.now ? 1.18 : 1;
        if (song.now) {
          ctx.font = `700 ${artistSize * 0.85}px ${FONT}`;
          ctx.fillStyle = accent;
          ctx.fillText(cutToFit('NOW PLAYING', room), tx, -titleSize * 1.15);
        }
        ctx.font = `650 ${titleSize * big}px ${FONT}`;
        ctx.fillStyle = '#ffffff';
        ctx.fillText(cutToFit(song.title || '', room), tx, song.now ? 0 : -titleSize * 0.42);
        ctx.font = `${artistSize * big}px ${FONT}`;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
        ctx.fillText(cutToFit(song.artist || '', room), tx, song.now ? titleSize * 1.05 : titleSize * 0.55);
        ctx.restore();
      }
      ctx.restore();
    }

    /* ----------------------------------------------------------------- draw */

    return {
      draw(audio, settings, theme, extra) {
        fit(canvas, extra?.dprCap);
        const W = canvas.width;
        const H = canvas.height;
        if (!W || !H) return;
        const step = Math.min(audio.step || 1, 4);
        const stops = stopsOf(theme);
        const now = extra?.now || {};
        const rolling = !!now.playing && !now.paused;
        const progress = now.progress == null ? 0.3 : clamp(now.progress, 0, 1);

        kick += ((audio.beat || 0) - kick) * (1 - Math.pow(0.8, step));
        glow += ((audio.level || 0) - glow) * (1 - Math.pow(0.85, step));
        hue = (hue + step * (0.15 + 1.6 * (audio.bass || 0))) % 360;
        scroll += step * 0.12;

        // Spins up over about half a second and winds down a little slower.
        spin += ((rolling ? 1 : 0) - spin) * (1 - Math.pow(rolling ? 0.93 : 0.96, step));
        if (spin < 0.001) spin = 0;
        const rps = (RPS_START + (RPS_END - RPS_START) * progress) * (SPIN[settings?.cdSpin] ?? 1);
        angle = (angle + (TAU * rps * spin * step) / 60) % TAU;

        // The Song wheel is just the disc and the songs: no case, player or fan.
        const wheel = settings?.cdView === 'wheel';
        const setup = wheel ? 'disc' : settings?.cdSetup || 'disc';
        const player = settings?.cdPlayer || 'portable';
        const size = SETUP_SIZES[setup === 'player' ? player : setup] || SETUP_SIZES.disc;

        // Recently played: jewel cases fanned out behind, sticking out above.
        const recentOn = !!settings?.cdRecent && !wheel;
        const recent = recentOn && Array.isArray(now.recent) ? now.recent.slice(0, FAN_MAX) : [];
        if (recentOn) {
          forgetCovers(recent);
          const top = recent[0] ? recent[0].id || recent[0].title : '';
          if (top !== fanTop) {
            if (fanTop && top) slide = 1;
            fanTop = top;
          }
          slide *= Math.pow(0.88, step);
          if (slide < 0.002) slide = 0;
        }

        let left = 0;
        let topY = 0;
        let right = size.w;
        let bottom = size.h;
        if (recent.length) {
          const fan = fanLayout(size, recent.length);
          for (let i = 0; i < recent.length; i++) {
            for (const [x, y] of fanCorners(fan, i)) {
              left = Math.min(left, x);
              right = Math.max(right, x);
              topY = Math.min(topY, y);
              bottom = Math.max(bottom, y);
            }
          }
        }
        const wholeW = right - left;
        const wholeH = bottom - topY;

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, W, H);
        const unit = Math.min(W / (wholeW * 1.08), H / (wholeH * 1.1));
        // Where in the box it sits (cdAlign), keeping the centred fit's margin.
        const align = settings?.cdAlign || 'center';
        let cx = W / 2;
        let cy = H / 2;
        if (align === 'left') cx = wholeW * unit * 0.54;
        else if (align === 'right') cx = W - wholeW * unit * 0.54;
        else if (align === 'top') cy = wholeH * unit * 0.55;
        else if (align === 'bottom') cy = H - wholeH * unit * 0.55;
        ctx.translate(cx, cy);
        ctx.scale(unit, unit);
        ctx.translate(-(left + wholeW / 2), -(topY + wholeH / 2));
        if (recent.length) fanBehind(recent, size, { stops, shadow: 5 * unit });
        const bump = 1 + 0.01 * kick;
        ctx.translate(size.w / 2, size.h / 2);
        ctx.scale(bump, bump);
        ctx.translate(-size.w / 2, -size.h / 2);

        const playing = now.playing && now.title;
        const look = {
          face: settings?.cdFace || 'art',
          stops,
          title: playing ? now.title : 'Bars mix',
          artist: playing ? now.artist || '' : 'disc one',
          art: playing ? extra?.art || null : null,
          bands: audio.bands || [],
          angle,
          kick,
          glow: clamp(glow * 1.4, 0, 1),
          rolling,
          elapsed: now.elapsed,
          // Counts up a song at a time, for the players' displays.
          track: (Array.isArray(now.recent) ? now.recent.length : 0) % 99 + 1,
          shadow: 5 * unit,
        };

        if (wheel) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, W, H);
          drawWheel(W, H, look, now, step);
        } else if (setup === 'case') {
          // Half out of its case, the case in front.
          ctx.save();
          ctx.translate(144, 62.5);
          disc(look);
          ctx.restore();
          jewelCase(look.art, look.title, look.artist, stops, look.shadow);
        } else if (setup === 'player' && player === 'hifi') {
          hifi(look);
        } else if (setup === 'player') {
          portable(look);
        } else {
          ctx.translate(60, 60);
          disc(look);
        }
      },
    };
  }

  window.WeyvLab.register('cd', cd);
})();
