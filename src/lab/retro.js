'use strict';

/**
 *
 * reels that wind from one side to the other as the song plays, and a label
 * stripe that moves with the music. Its sibling is the CD player (cd.js).
 *
 * It registers with WeyvLab (scenes.js) and draws on a 2D canvas.
 * audio is scenes.js's plus { bands, peaks, wave, treble }.
 * extra.now is { title, artist, playing, paused, progress } (progress 0..1, or null
 * when the player doesn't say where it is).
 */
(function () {
  const { stopsOf, along, css, fit } = window.WeyvLab.tools;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

  /* ------------------------------------------------------------ cassette deck */

  // Shell colours: the top and bottom of its gradient, and how see-through.
  const SHELLS = {
    smoke: { top: [0.17, 0.17, 0.2], bottom: [0.09, 0.09, 0.11], alpha: 0.95 },
    black: { top: [0.1, 0.1, 0.11], bottom: [0.04, 0.04, 0.05], alpha: 0.97 },
    white: { top: [0.94, 0.94, 0.95], bottom: [0.8, 0.8, 0.83], alpha: 0.97, light: true },
    clear: { top: [0.82, 0.88, 0.95], bottom: [0.6, 0.67, 0.76], alpha: 0.3, clear: true },
  };

  // How much room each setup takes, in the tape's millimetres (a cassette is 100 x 64).
  const SETUP_SIZES = {
    tape: { w: 100, h: 64 },
    case: { w: 136, h: 78 },
    walkman: { w: 126, h: 98 },
    hifi: { w: 180, h: 98 },
  };

  const HAND = '"Segoe Print", "Ink Free", "Segoe UI", sans-serif';
  const PRINT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';

  function cassette(canvas) {
    const ctx = canvas.getContext('2d');
    let turnLeft = 0;
    let turnRight = 0;
    let kick = 0;
    // The hi-fi deck's two needles, with a little weight to them.
    let needleL = 0;
    let needleR = 0;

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

    function roundBox(x, y, w, h, r) {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
    }

    function glare(x, y, w, h, strength) {
      const g = ctx.createLinearGradient(x, y, x + w * 0.6, y + h);
      g.addColorStop(0, `rgba(255, 255, 255, ${strength})`);
      g.addColorStop(0.45, `rgba(255, 255, 255, ${strength * 0.15})`);
      g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
    }

    // One tape spool: the wound tape, then the white hub and its teeth.
    function reel(x, y, packRadius, turn) {
      ctx.fillStyle = '#2b1d16';
      ctx.beginPath();
      ctx.arc(x, y, packRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 220, 190, 0.05)';
      ctx.lineWidth = 0.25;
      for (let ring = 5.4; ring < packRadius; ring += 1.1) {
        ctx.beginPath();
        ctx.arc(x, y, ring, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#ecebe6';
      ctx.beginPath();
      ctx.arc(x, y, 4.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#121214';
      ctx.beginPath();
      ctx.arc(x, y, 2.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ecebe6';
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(turn + (i / 6) * Math.PI * 2);
        ctx.fillRect(1.6, -0.45, 1.3, 0.9);
        ctx.restore();
      }
    }

    function screw(x, y) {
      const g = ctx.createRadialGradient(x - 0.4, y - 0.4, 0.1, x, y, 1.4);
      g.addColorStop(0, '#d8d8dc');
      g.addColorStop(1, '#6d6d74');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, 1.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.lineWidth = 0.28;
      ctx.beginPath();
      ctx.moveTo(x - 0.8, y - 0.3);
      ctx.lineTo(x + 0.8, y + 0.3);
      ctx.moveTo(x - 0.3, y + 0.8);
      ctx.lineTo(x + 0.3, y - 0.8);
      ctx.stroke();
    }

    /**
     * The cassette itself, in its own 100 x 64 millimetres from the current
     * origin. `look` is everything the settings and the song decide.
     */
    function tape(look) {
      const { shell, stops, labelStyle, title, artist, art, bands, packL, packR, shadow } = look;

      ctx.save();
      if (shadow) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
        ctx.shadowBlur = shadow;
        ctx.shadowOffsetY = shadow * 0.3;
      }
      const body = ctx.createLinearGradient(0, 0, 0, 64);
      body.addColorStop(0, css(shell.top, shell.alpha));
      body.addColorStop(1, css(shell.bottom, shell.alpha));
      ctx.fillStyle = body;
      roundBox(0, 0, 100, 64, 3.6);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = shell.light ? 'rgba(0, 0, 0, 0.12)' : `rgba(255, 255, 255, ${shell.clear ? 0.35 : 0.08})`;
      ctx.lineWidth = shell.clear ? 0.5 : 0.4;
      roundBox(1.3, 1.3, 97.4, 61.4, 2.8);
      ctx.stroke();
      if (shell.clear) {
        // Through clear plastic the whole of both spools shows, not just the window.
        reel(38.2, 25.7, packL, look.turnLeft);
        reel(61.8, 25.7, packR, look.turnRight);
        glare(0, 0, 100, 64, 0.12);
      }

      // The bottom ridge, the guide holes, and the tape running across the opening.
      ctx.fillStyle = shell.light ? 'rgba(0, 0, 0, 0.06)' : 'rgba(255, 255, 255, 0.05)';
      ctx.beginPath();
      ctx.moveTo(18.5, 64);
      ctx.lineTo(22.5, 48.6);
      ctx.lineTo(77.5, 48.6);
      ctx.lineTo(81.5, 64);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#3a271d';
      ctx.fillRect(20, 62.2, 60, 1.1);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
      for (const x of [31, 69]) {
        ctx.beginPath();
        ctx.arc(x, 57.5, 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillRect(41.5, 56, 2.6, 2.6);
      ctx.fillRect(55.9, 56, 2.6, 2.6);
      ctx.fillRect(48.9, 52.5, 2.2, 2.2);

      // The label.
      ctx.save();
      roundBox(5.5, 4.5, 89, 40, 2.2);
      ctx.clip();
      const useArt = labelStyle === 'art' && art;
      if (useArt) {
        cover(art, 5.5, 4.5, 89, 40);
        const shade = ctx.createLinearGradient(0, 4.5, 0, 44.5);
        shade.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
        shade.addColorStop(0.35, 'rgba(0, 0, 0, 0.1)');
        shade.addColorStop(0.75, 'rgba(0, 0, 0, 0.1)');
        shade.addColorStop(1, 'rgba(0, 0, 0, 0.6)');
        ctx.fillStyle = shade;
        ctx.fillRect(5.5, 4.5, 89, 40);
      } else {
        ctx.fillStyle = '#efe9dc';
        ctx.fillRect(5.5, 4.5, 89, 40);
        const stripe = ctx.createLinearGradient(5.5, 0, 94.5, 0);
        stops.forEach((s, i) => stripe.addColorStop(i / (stops.length - 1), css(s, 1)));
        ctx.fillStyle = stripe;
        ctx.fillRect(5.5, 15.2, 89, 22);
        // The stripe moves with the music: thin bars either side of the window.
        ctx.fillStyle = `rgba(255, 255, 255, ${0.22 + 0.15 * look.kick})`;
        const slots = 22;
        for (let i = 0; i < slots; i++) {
          const v = clamp(bands[Math.floor((i / slots) * 48)] || 0, 0, 1);
          const h = 2 + v * 18;
          ctx.fillRect(7 + i * 0.95, 37.2 - h, 0.5, h);
          ctx.fillRect(93 - i * 0.95 - 0.5, 37.2 - h, 0.5, h);
        }
      }
      ctx.restore();

      // The writing: by hand, or printed (white on the album art).
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      const ink = useArt ? '#ffffff' : '#26324a';
      if (useArt) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
        ctx.shadowBlur = 2;
      }
      ctx.fillStyle = ink;
      if (labelStyle === 'hand') {
        fitText(title, 12, 12.6, 76, 6, 3.4, HAND, '600');
        ctx.fillStyle = 'rgba(38, 50, 74, 0.75)';
        fitText(artist, 26, 42.3, 46, 3.8, 2.6, HAND, '400');
      } else {
        fitText(title.toUpperCase(), 12.5, 11.6, 76, 4.6, 2.8, PRINT, '700');
        ctx.fillStyle = useArt ? 'rgba(255, 255, 255, 0.85)' : 'rgba(38, 50, 74, 0.7)';
        fitText(artist.toUpperCase(), 26, 42, 46, 3, 2.2, PRINT, '600');
      }
      ctx.shadowBlur = 0;
      ctx.shadowColor = 'transparent';
      // The side marker and the maker's mark.
      ctx.fillStyle = useArt ? 'rgba(255, 255, 255, 0.9)' : '#26324a';
      ctx.fillRect(8, 6.6, 3, 4.2);
      ctx.fillStyle = useArt ? '#111' : '#efe9dc';
      ctx.font = `700 3.3px ${PRINT}`;
      ctx.textAlign = 'center';
      ctx.fillText('A', 9.5, 9.95);
      ctx.fillStyle = useArt ? 'rgba(255, 255, 255, 0.7)' : 'rgba(38, 50, 74, 0.55)';
      ctx.font = `600 2.4px ${PRINT}`;
      ctx.fillText('WEYV  C-60', 84, 42);

      // The window, with the spools behind it (unless the shell already showed them).
      ctx.save();
      roundBox(29, 18.2, 42, 15, 4.5);
      ctx.fillStyle = shell.clear ? 'rgba(12, 12, 14, 0.35)' : '#0c0c0e';
      ctx.fill();
      ctx.clip();
      reel(38.2, 25.7, packL, look.turnLeft);
      reel(61.8, 25.7, packR, look.turnRight);
      glare(29, 18.2, 42, 15, 0.13);
      ctx.restore();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.lineWidth = 0.5;
      roundBox(29, 18.2, 42, 15, 4.5);
      ctx.stroke();

      for (const [x, y] of [[3.6, 3.6], [96.4, 3.6], [3.6, 60.4], [96.4, 60.4], [50, 60.6]]) screw(x, y);
    }

    /* -- the setups around the tape -- */

    // The case it came in, standing beside it.
    function caseBeside(look) {
      ctx.save();
      ctx.translate(34, 7);
      tape({ ...look, shadow: look.shadow });
      ctx.restore();
      caseCard(look.art, look.title, look.artist, look.stops, look.shadow);
    }

    /**
     * A tape case, 50 x 78 from the current origin: the album art on its
     * insert, the song printed under it, all behind clear plastic.
     */
    function caseCard(art, title, artist, stops, shadow) {
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
      ctx.shadowBlur = shadow;
      ctx.shadowOffsetX = shadow * 0.25;
      ctx.fillStyle = '#101013';
      roundBox(0, 0, 50, 78, 2.6);
      ctx.fill();
      ctx.restore();
      // The insert (a J-card): cover on top, the song on a stripe below.
      ctx.save();
      roundBox(2, 2, 46, 74, 1.6);
      ctx.clip();
      const stripe = ctx.createLinearGradient(2, 0, 48, 0);
      stops.forEach((s, i) => stripe.addColorStop(i / (stops.length - 1), css(s, 1)));
      ctx.fillStyle = stripe;
      ctx.fillRect(2, 2, 46, 74);
      if (art) cover(art, 2, 2, 46, 46);
      else {
        // No cover: big soft rings, so the insert still looks designed.
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
        ctx.lineWidth = 0.6;
        for (let r = 4; r < 30; r += 4) {
          ctx.beginPath();
          ctx.arc(25, 25, r, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.fillRect(2, 48, 46, 28);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      fitText(title.toUpperCase(), 5, 57, 40, 4.4, 2.6, PRINT, '700');
      ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
      fitText(artist.toUpperCase(), 5, 63, 40, 3, 2.2, PRINT, '600');
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.font = `600 2.2px ${PRINT}`;
      ctx.fillText('WEYV  STEREO  C-60', 5, 72.5);
      ctx.restore();
      // The plastic over it: edges, the hinge, and a glint.
      glare(0, 0, 50, 78, 0.16);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 0.5;
      roundBox(0.25, 0.25, 49.5, 77.5, 2.5);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.fillRect(3, 0.8, 6, 1.2);
      ctx.fillRect(41, 0.8, 6, 1.2);
    }

    // A small transport button: its symbol, pressed in while it is the active one.
    function key(x, y, w, h, symbol, down, face) {
      const sink = down ? h * 0.35 : 0;
      ctx.fillStyle = face;
      roundBox(x, y + sink, w, h - sink, 1.2);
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
      } else if (symbol === 'stop') {
        ctx.rect(cx - s * 0.8, cy - s * 0.8, s * 1.6, s * 1.6);
      } else if (symbol === 'ff' || symbol === 'rew') {
        const d = symbol === 'ff' ? 1 : -1;
        for (const off of [-s * 0.9, s * 0.1]) {
          ctx.moveTo(cx + off * d, cy - s * 0.8);
          ctx.lineTo(cx + (off + s) * d, cy);
          ctx.lineTo(cx + off * d, cy + s * 0.8);
        }
      } else if (symbol === 'eject') {
        ctx.moveTo(cx - s, cy + s * 0.1);
        ctx.lineTo(cx, cy - s);
        ctx.lineTo(cx + s, cy + s * 0.1);
        ctx.rect(cx - s, cy + s * 0.45, s * 2, s * 0.45);
      } else if (symbol === 'rec') {
        ctx.fillStyle = 'rgba(255, 70, 70, 0.85)';
        ctx.arc(cx, cy, s * 0.75, 0, Math.PI * 2);
      }
      ctx.fill();
    }

    // A portable player: the tape behind a tinted door, buttons along the top.
    function walkman(look) {
      const base = mix(along(look.stops, 0.15), [0.13, 0.13, 0.15], 0.55);
      // The buttons stand on the top edge, so they're drawn first.
      const keys = [['rew', false], ['play', look.rolling], ['stop', !look.rolling], ['ff', false]];
      keys.forEach(([symbol, down], i) => key(56 + i * 16, 0, 13, 9, symbol, down, css(base.map((v) => v * 0.8), 1)));

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
      ctx.shadowBlur = look.shadow;
      ctx.shadowOffsetY = look.shadow * 0.3;
      const body = ctx.createLinearGradient(0, 6, 0, 98);
      body.addColorStop(0, css(base.map((v) => Math.min(1, v * 1.5 + 0.05)), 1));
      body.addColorStop(1, css(base.map((v) => v * 0.7), 1));
      ctx.fillStyle = body;
      roundBox(0, 6, 126, 92, 9);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 0.5;
      roundBox(0.6, 6.6, 124.8, 90.8, 8.5);
      ctx.stroke();

      // The door, and the tape inside it.
      ctx.save();
      roundBox(8, 15, 110, 76, 5);
      ctx.fillStyle = '#09090b';
      ctx.fill();
      ctx.clip();
      ctx.translate(13, 21);
      tape({ ...look, shadow: 0 });
      ctx.restore();
      ctx.save();
      roundBox(8, 15, 110, 76, 5);
      ctx.clip();
      ctx.fillStyle = css(along(look.stops, 0.5), 0.1);
      ctx.fillRect(8, 15, 110, 76);
      glare(8, 15, 110, 76, 0.14);
      ctx.restore();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.lineWidth = 0.8;
      roundBox(8, 15, 110, 76, 5);
      ctx.stroke();

      // The maker's mark and the play light.
      ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.font = `800 4.2px ${PRINT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('WEYV', 9, 11);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.font = `600 2.2px ${PRINT}`;
      ctx.fillText('AUTO REVERSE  ·  STEREO', 22, 11.2);
      const lamp = look.rolling ? 0.55 + 0.45 * look.kick : 0.12;
      const colour = along(look.stops, 0.6);
      ctx.fillStyle = css(colour, lamp * 0.35);
      ctx.beginPath();
      ctx.arc(116, 11, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = css(mix(colour, [1, 1, 1], 0.4), lamp);
      ctx.beginPath();
      ctx.arc(116, 11, 1, 0, Math.PI * 2);
      ctx.fill();
    }

    // One VU meter: a lit face, its scale, and a needle at `value` (0..1).
    function vu(x, y, w, h, value, label) {
      const face = ctx.createLinearGradient(x, y, x, y + h);
      face.addColorStop(0, '#f6d48e');
      face.addColorStop(1, '#d99a3c');
      ctx.fillStyle = face;
      roundBox(x, y, w, h, 1.5);
      ctx.fill();
      const px = x + w / 2;
      const py = y + h * 1.18;
      const radius = h * 0.95;
      const from = -Math.PI * 0.78;
      const to = -Math.PI * 0.22;
      ctx.strokeStyle = 'rgba(40, 24, 8, 0.75)';
      ctx.lineWidth = 0.35;
      ctx.beginPath();
      ctx.arc(px, py, radius * 0.86, from, to);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(190, 30, 20, 0.85)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.arc(px, py, radius * 0.86, from + (to - from) * 0.72, to);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(40, 24, 8, 0.75)';
      ctx.lineWidth = 0.3;
      for (let i = 0; i <= 10; i++) {
        const a = from + ((to - from) * i) / 10;
        const r0 = radius * (i % 5 === 0 ? 0.76 : 0.81);
        ctx.beginPath();
        ctx.moveTo(px + Math.cos(a) * r0, py + Math.sin(a) * r0);
        ctx.lineTo(px + Math.cos(a) * radius * 0.86, py + Math.sin(a) * radius * 0.86);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(40, 24, 8, 0.8)';
      ctx.font = `700 2.6px ${PRINT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('VU', px, y + h * 0.62);
      ctx.font = `600 2px ${PRINT}`;
      ctx.textAlign = 'left';
      ctx.fillText(label, x + 1.5, y + h - 2);
      const a = from + (to - from) * clamp(value, 0, 1.05);
      ctx.strokeStyle = '#1a1208';
      ctx.lineWidth = 0.45;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(a) * radius * 0.92, py + Math.sin(a) * radius * 0.92);
      ctx.stroke();
      // The bezel's shadow over the top of the face.
      const lid = ctx.createLinearGradient(x, y, x, y + h * 0.35);
      lid.addColorStop(0, 'rgba(0, 0, 0, 0.35)');
      lid.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = lid;
      ctx.fillRect(x, y, w, h * 0.35);
    }

    // A hi-fi deck: the tape behind a smoked door, two VU meters, a counter,
    // and a row of piano keys.
    function hifi(look) {
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
      ctx.shadowBlur = look.shadow;
      ctx.shadowOffsetY = look.shadow * 0.3;
      const body = ctx.createLinearGradient(0, 0, 0, 98);
      body.addColorStop(0, '#2c2d31');
      body.addColorStop(1, '#151619');
      ctx.fillStyle = body;
      roundBox(0, 0, 180, 98, 3);
      ctx.fill();
      ctx.restore();
      // Brushed metal.
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.025)';
      ctx.lineWidth = 0.25;
      for (let y = 2; y < 96; y += 1.3) {
        ctx.beginPath();
        ctx.moveTo(2, y);
        ctx.lineTo(178, y);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.lineWidth = 0.5;
      roundBox(0.5, 0.5, 179, 97, 2.6);
      ctx.stroke();

      // The door.
      ctx.save();
      roundBox(6, 6, 108, 72, 2.5);
      ctx.fillStyle = '#08080a';
      ctx.fill();
      ctx.clip();
      ctx.translate(10, 10);
      tape({ ...look, shadow: 0 });
      ctx.restore();
      ctx.save();
      roundBox(6, 6, 108, 72, 2.5);
      ctx.clip();
      ctx.fillStyle = 'rgba(20, 16, 12, 0.28)';
      ctx.fillRect(6, 6, 108, 72);
      glare(6, 6, 108, 72, 0.12);
      ctx.restore();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.lineWidth = 0.8;
      roundBox(6, 6, 108, 72, 2.5);
      ctx.stroke();

      // The keys under the door.
      const keyFace = '#3a3b40';
      const keys = [['rec', false], ['rew', false], ['play', look.rolling], ['ff', false], ['stop', !look.rolling], ['eject', false]];
      keys.forEach(([symbol, down], i) => key(6 + i * 18.2, 82, 16.6, 10, symbol, down, keyFace));

      // Two meters: the left one leans on the bass, the right on the mids.
      vu(120, 6, 54, 25, needleL, 'LEFT');
      vu(120, 34, 54, 25, needleR, 'RIGHT');

      // The counter: how far into the song, in amber digits.
      ctx.fillStyle = '#050505';
      roundBox(120, 63, 32, 11, 1.2);
      ctx.fill();
      const seconds = Math.max(0, Math.floor((look.elapsed || 0) / 1000));
      const counter = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
      ctx.fillStyle = '#ffb347';
      ctx.shadowColor = 'rgba(255, 160, 60, 0.8)';
      ctx.shadowBlur = 3;
      ctx.font = `700 7px Consolas, "Cascadia Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(counter, 136, 68.8);
      ctx.shadowBlur = 0;
      ctx.shadowColor = 'transparent';
      const lamp = look.rolling ? 0.6 + 0.4 * look.kick : 0.15;
      ctx.fillStyle = `rgba(90, 255, 140, ${lamp})`;
      ctx.beginPath();
      ctx.arc(160, 68.5, 1.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.font = `600 2px ${PRINT}`;
      ctx.textAlign = 'left';
      ctx.fillText('PLAY', 163, 68.6);

      ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.font = `800 5px ${PRINT}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('WEYV', 174, 88);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.font = `600 2.1px ${PRINT}`;
      ctx.fillText('STEREO CASSETTE DECK', 174, 92.5);
    }

    /* -- the recently played shelf -- */

    // Covers arrive as data URLs; each is decoded once and kept while it's on the shelf.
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
    const FAN_STEP = 0.16;   // radians between neighbouring cases
    const FAN_OUT = 0.5;     // how much of a case's height clears the top of the setup
    let fanTop = '';
    let slide = 0;

    /**
     * Where the cases fan out behind a setup of `size`: like a hand of cards
     * held from below its centre, newest on the left. Each case is placed by a
     * rotation about the pivot; `slot` may be fractional while they slide.
     */
    function fanLayout(size, count) {
      const caseH = size.h * 0.92;
      const caseW = (caseH * 50) / 78;
      const pivot = { x: size.w / 2, y: size.h * 1.15 };
      // From the pivot up to a case's foot: enough that FAN_OUT of it shows above the setup.
      const lift = pivot.y - caseH * (1 - FAN_OUT);
      const spread = (count - 1) / 2;
      const angle = (slot) => (slot - spread) * FAN_STEP;
      return { caseW, caseH, pivot, lift, angle };
    }

    /** The four corners of the case in `slot`, for working out how much room the fan needs. */
    function fanCorners(fan, slot) {
      const a = fan.angle(slot);
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      return [[-fan.caseW / 2, -fan.lift - fan.caseH], [fan.caseW / 2, -fan.lift - fan.caseH], [-fan.caseW / 2, -fan.lift], [fan.caseW / 2, -fan.lift]]
        .map(([x, y]) => [fan.pivot.x + x * cos - y * sin, fan.pivot.y + x * sin + y * cos]);
    }

    /** The recently played songs as cases fanned out behind the setup. */
    function fanBehind(recent, size, look) {
      const songs = recent.slice(0, FAN_MAX);
      if (!songs.length) return;
      const fan = fanLayout(size, songs.length);
      // Back to front: the oldest is furthest back, so draw it first.
      for (let i = songs.length - 1; i >= 0; i--) {
        const song = songs[i];
        const slot = i - slide;
        ctx.save();
        // The newest fades in as it fans out from the left.
        ctx.globalAlpha = i === 0 ? 1 - slide : 1;
        ctx.translate(fan.pivot.x, fan.pivot.y);
        ctx.rotate(fan.angle(slot));
        ctx.translate(-fan.caseW / 2, -fan.lift - fan.caseH);
        ctx.scale(fan.caseW / 50, fan.caseH / 78);
        caseCard(coverFor(song.art), song.title || '', song.artist || '', look.stops, look.shadow * 0.6);
        ctx.restore();
      }
    }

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

        // The tape moves at a steady speed, so a spool turns faster the less
        // tape it holds; a kick makes it flutter a little, the way cheap decks did.
        const rMin = 5.2;
        const rMax = 11.6;
        const packL = Math.sqrt(rMin * rMin + (rMax * rMax - rMin * rMin) * (1 - progress));
        const packR = Math.sqrt(rMin * rMin + (rMax * rMax - rMin * rMin) * progress);
        const speed = rolling ? 0.32 * step * (1 + 0.35 * kick) : 0;
        turnLeft += speed / packL;
        turnRight += speed / packR;

        // Needles: quick to rise, slower to fall, and resting at zero when stopped.
        const swing = (now, target) => now + (target - now) * (1 - Math.pow(target > now ? 0.6 : 0.85, step));
        needleL = swing(needleL, rolling ? clamp((audio.bass || 0) * 1.1 + (audio.level || 0) * 0.35, 0, 1.05) : 0);
        needleR = swing(needleR, rolling ? clamp((audio.mid || 0) * 1.2 + (audio.level || 0) * 0.35, 0, 1.05) : 0);

        const shellId = settings?.cassetteShell || 'smoke';
        let shell = SHELLS[shellId];
        if (!shell) {
          const tint = along(stops, 0.2).map((v) => v * 0.55);
          shell = { top: tint.map((v) => Math.min(1, v * 1.25 + 0.04)), bottom: tint.map((v) => v * 0.6), alpha: 0.95 };
        }
        const playing = now.playing && now.title;
        const setup = settings?.cassetteSetup || 'tape';
        const deck = settings?.cassetteDeck || 'walkman';
        const size = SETUP_SIZES[setup === 'deck' ? deck : setup] || SETUP_SIZES.tape;

        // Recently played: cases fanned out behind the setup, sticking out above it.
        const recentOn = !!settings?.cassetteRecent;
        const recent = recentOn && Array.isArray(now.recent) ? now.recent.slice(0, FAN_MAX) : [];
        if (recentOn) {
          forgetCovers(recent);
          const top = recent[0] ? recent[0].id || recent[0].title : '';
          if (top !== fanTop) {
            // Only fan a song in when one joins, not on the first fill.
            if (fanTop && top) slide = 1;
            fanTop = top;
          }
          slide *= Math.pow(0.88, step);
          if (slide < 0.002) slide = 0;
        }

        // The picture's bounds: the setup, plus wherever the fan reaches.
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
        ctx.translate(W / 2, H / 2);
        ctx.scale(unit, unit);
        ctx.translate(-(left + wholeW / 2), -(topY + wholeH / 2));
        if (recent.length) fanBehind(recent, size, { stops, shadow: 5 * unit });
        // The setup in front, bumping slightly on the kick.
        const bump = 1 + 0.01 * kick;
        ctx.translate(size.w / 2, size.h / 2);
        ctx.scale(bump, bump);
        ctx.translate(-size.w / 2, -size.h / 2);

        const look = {
          shell,
          stops,
          labelStyle: settings?.cassetteLabel || 'hand',
          title: playing ? now.title : 'Bars mixtape',
          artist: playing ? now.artist || '' : 'side A',
          art: playing ? extra?.art || null : null,
          bands: audio.bands || [],
          packL,
          packR,
          turnLeft,
          turnRight,
          kick,
          rolling,
          elapsed: now.elapsed,
          shadow: 5 * unit,
        };
        if (setup === 'case') caseBeside(look);
        else if (setup === 'deck' && deck === 'hifi') hifi(look);
        else if (setup === 'deck') walkman(look);
        else tape(look);
      },
    };
  }

  window.WeyvLab.register('cassette', cassette);
})();
