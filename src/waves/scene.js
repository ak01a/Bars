'use strict';

(function () {
  /**
   * Waves: a widget of its own. Ribbons of light that run the whole width of
   * the desk, behind the icons, in a band you place up or down the screen.
   * They roll on their own, swell with the bass, and every kick sends a bump
   * out towards both edges. Wherever another widget sits over the band, the
   * ribbons fade away around it, over a soft shade, so that widget sits on top
   * of them rather than in among them. Shared by the desktop page and the
   * dashboard's previews.
   *
   *   const scene = WeyvWaves.create();
   *   scene.draw(ctx, frame, settings, theme, layout);
   *
   * `layout` places this canvas in the whole picture, all in canvas pixels:
   *   x, deskW  where the canvas starts in the desk, and how wide the desk is,
   *             so the ribbons carry on unbroken from one screen to the next
   *   centreY   the middle of the band
   *   band      how tall the band is
   *   anchors   the widgets over it: [{ x, y, width, height, round, source }].
   *             `round` is one that only fills a circle in the middle of its
   *             box; `source` is the one the kicks start from
   *
   * The canvas is see-through: the wallpaper stays where it is.
   */

  const TAU = Math.PI * 2;
  const RIBBONS = 6;
  const PULSE_MS = 2600;   // how long a kick takes to run out of sight
  const REACH = 1500;      // and how far it gets, in pixels
  const SPAN = 1500;       // the ribbons' wavelengths are set against this width

  /** How tall the band is on a display of this height. Mirrored in main.js (wavesFrame). */
  function bandFor(size, displayHeight) {
    return Math.min(displayHeight * 0.7, 380 * (size ?? 1));
  }

  function create() {
    const lines = [];
    const pulses = [];
    let seen = 0;
    // The soft glow round the ribbons is drawn here at half size and scaled
    // up: it is blurry anyway, so it looks the same, and it was most of the
    // cost of drawing the Waves (a quarter of the pixels to fill).
    const GLOW_SCALE = 0.5;
    let glowCanvas = null;
    let glowCtx = null;

    function draw(ctx, f, s, theme, layout) {
      const { width: w, height: h } = f;
      ctx.clearRect(0, 0, w, h);
      if (w < 2 || h < 2) return;

      const deskX = layout.x || 0;
      const deskW = layout.deskW || w;
      const centreY = layout.centreY ?? h / 2;
      const band = layout.band ?? bandFor(s.wavesSize, h);
      // Only the widgets that reach into the band matter.
      const reach = band * 0.6;
      const anchors = (layout.anchors || []).filter((a) =>
        a.x < w && a.x + a.width > 0 && a.y < centreY + reach && a.y + a.height > centreY - reach);
      const opacity = Math.min(1, Math.max(0, s.wavesOpacity ?? 0.9));
      const t = f.time / 1000;

      if (f.live > 0.5 && f.beatAt && f.beatAt !== seen) {
        seen = f.beatAt;
        pulses.push(f.time);
        if (pulses.length > 4) pulses.shift();
      }

      // Kicks start from the visualizer when it is on the band, or from the
      // middle of the desk.
      const source = anchors.find((a) => a.source);
      const origin = source ? source.x + source.width / 2 : deskW / 2 - deskX;

      // A point every 12 pixels or so, joined by curves: fewer and the curves show their corners.
      const count = Math.max(24, Math.min(400, Math.round(w / 12)));
      const dx = w / (count - 1);
      const swell = 0.5 + f.bass * 0.9 + f.level * 0.4;
      const bump = 110;

      for (let r = 0; r < RIBBONS; r++) {
        if (!lines[r] || lines[r].length !== count) lines[r] = new Float32Array(count);
        const ys = lines[r];
        const p = r / (RIBBONS - 1);
        const dir = r % 2 ? -1 : 1;
        const amp = band * (0.085 + 0.07 * Math.sin(p * Math.PI)) * swell;
        const k = (TAU / SPAN) * (1.15 + p * 0.9);
        const speed = (0.42 + p * 0.3) * dir;
        const lift = (p - 0.5) * band * 0.27;

        for (let i = 0; i < count; i++) {
          const x = i * dx;
          const X = x + deskX;   // the same wave on every screen
          let push = 0;
          if (pulses.length) {
            const out = Math.abs(x - origin);
            for (let n = 0; n < pulses.length; n++) {
              const age = (f.time - pulses[n]) / PULSE_MS;
              if (age < 0 || age > 1) continue;
              const d = (out - age * REACH) / bump;
              push += Math.exp(-d * d) * (1 - age);
            }
          }
          ys[i] =
            centreY + lift +
            amp * (
              Math.sin(X * k + t * speed + r * 1.7) * 0.62 +
              Math.sin(X * k * 2.3 - t * speed * 1.5 + r * 0.9) * 0.26 +
              Math.sin(X * k * 0.5 + t * 0.21 + r * 2.6) * 0.3
            ) -
            push * band * 0.085 * dir;
        }
      }

      // The palette out and back across the desk, so both ends finish on the same colour.
      const paint = ctx.createLinearGradient(-deskX, 0, deskW - deskX, 0);
      const ramp = theme.stops.concat(theme.stops.slice(0, -1).reverse());
      ramp.forEach((stop, i) => paint.addColorStop(i / (ramp.length - 1), stop));

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineJoin = 'round';

      // Sheets of colour between neighbouring ribbons, like light through silk.
      ctx.fillStyle = paint;
      ctx.globalAlpha = (0.055 + f.level * 0.05) * opacity;
      for (let r = 0; r < RIBBONS - 1; r++) {
        const a = lines[r];
        const b = lines[r + 1];
        ctx.beginPath();
        ctx.moveTo(0, a[0]);
        for (let i = 1; i < count; i++) ctx.lineTo(i * dx, a[i]);
        for (let i = count - 1; i >= 0; i--) ctx.lineTo(i * dx, b[i]);
        ctx.closePath();
        ctx.fill();
      }

      // Then each ribbon: its glow, stacked from wide and faint to narrow so it
      // fades off softly instead of ending in a hard-edged band, then a bright
      // line, then a hot core down the middle.
      // The light adds up, so the glow can all go down first in one layer.
      const paths = [];
      const weights = [];
      for (let r = 0; r < RIBBONS; r++) {
        const ys = lines[r];
        const path = new Path2D();
        path.moveTo(0, ys[0]);
        for (let i = 1; i < count - 1; i++) {
          path.quadraticCurveTo(i * dx, ys[i], (i + 0.5) * dx, (ys[i] + ys[i + 1]) / 2);
        }
        path.lineTo(w, ys[count - 1]);
        paths.push(path);
        weights.push(0.45 + 0.35 * Math.sin((r / (RIBBONS - 1)) * Math.PI));
      }

      const glow = f.glow !== false ? (1 + f.beat * 0.7) * opacity : 0;
      if (glow > 0) {
        const gw = Math.max(1, Math.ceil(w * GLOW_SCALE));
        const gh = Math.max(1, Math.ceil(h * GLOW_SCALE));
        if (!glowCanvas) {
          glowCanvas = document.createElement('canvas');
          glowCtx = glowCanvas.getContext('2d');
        }
        if (glowCanvas.width !== gw || glowCanvas.height !== gh) {
          glowCanvas.width = gw;
          glowCanvas.height = gh;
        } else {
          glowCtx.setTransform(1, 0, 0, 1, 0, 0);
          glowCtx.clearRect(0, 0, gw, gh);
        }
        glowCtx.setTransform(GLOW_SCALE, 0, 0, GLOW_SCALE, 0, 0);
        glowCtx.globalCompositeOperation = 'lighter';
        glowCtx.lineJoin = 'round';
        glowCtx.lineCap = 'round';
        const glowPaint = glowCtx.createLinearGradient(-deskX, 0, deskW - deskX, 0);
        ramp.forEach((stop, i) => glowPaint.addColorStop(i / (ramp.length - 1), stop));
        glowCtx.strokeStyle = glowPaint;
        for (const [width, alpha] of [[18, 0.025], [10, 0.045], [5, 0.075]]) {
          glowCtx.lineWidth = width;
          for (let r = 0; r < RIBBONS; r++) {
            glowCtx.globalAlpha = alpha * weights[r] * glow;
            glowCtx.stroke(paths[r]);
          }
        }
        ctx.globalAlpha = 1;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'medium';
        ctx.drawImage(glowCanvas, 0, 0, gw / GLOW_SCALE, gh / GLOW_SCALE);
      }

      ctx.strokeStyle = paint;
      ctx.lineCap = 'round';
      for (let r = 0; r < RIBBONS; r++) {
        const path = paths[r];
        const weight = weights[r];
        ctx.globalAlpha = Math.min(1, weight + f.beat * 0.12) * opacity;
        ctx.lineWidth = 1.6;
        ctx.stroke(path);
        ctx.globalAlpha = Math.min(1, weight * 0.55 + f.beat * 0.1) * opacity;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = 0.6;
        ctx.stroke(path);
        ctx.strokeStyle = paint;
      }
      ctx.restore();

      // Both ends of the desk fade out instead of stopping at the screen edge.
      const edge = Math.min(w * 0.14, 320);
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      if (deskX <= 0) {
        const g = ctx.createLinearGradient(0, 0, edge, 0);
        g.addColorStop(0, 'rgba(0, 0, 0, 1)');
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, edge, h);
      }
      if (deskX + w >= deskW) {
        const g = ctx.createLinearGradient(w - edge, 0, w, 0);
        g.addColorStop(0, 'rgba(0, 0, 0, 0)');
        g.addColorStop(1, 'rgba(0, 0, 0, 1)');
        ctx.fillStyle = g;
        ctx.fillRect(w - edge, 0, edge, h);
      }
      ctx.restore();

      for (const anchor of anchors) fadeAround(ctx, anchor, s, h);

      // The shade under a widget is often taller than this strip; without
      // this it would stop in a hard straight line at the strip's top and
      // bottom. Everything thins to nothing before the canvas ends instead.
      if (anchors.length) {
        const soft = Math.min(h * 0.22, 90);
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        const top = ctx.createLinearGradient(0, 0, 0, soft);
        top.addColorStop(0, 'rgba(0, 0, 0, 1)');
        top.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = top;
        ctx.fillRect(0, 0, w, soft);
        const bottom = ctx.createLinearGradient(0, h - soft, 0, h);
        bottom.addColorStop(0, 'rgba(0, 0, 0, 0)');
        bottom.addColorStop(1, 'rgba(0, 0, 0, 1)');
        ctx.fillStyle = bottom;
        ctx.fillRect(0, h - soft, w, soft);
        ctx.restore();
      }
    }

    /**
     * A widget over the band sits on top: the ribbons thin out to nothing as
     * they reach it, and a soft shade under it darkens the wallpaper there, so
     * the ribbons read as passing behind.
     */
    function fadeAround(ctx, anchor, s, h) {
      const fade = Math.min(1, Math.max(0, s.wavesFade ?? 0.5));
      const shade = Math.min(0.9, Math.max(0, s.wavesShade ?? 0.4));
      if (fade <= 0 && shade <= 0) return;
      // An ellipse round what the widget draws: its whole box, or for a round
      // one the circle in the middle of it.
      const rx = anchor.round ? Math.min(anchor.width, anchor.height) * 0.33 : anchor.width / 2;
      const ry = anchor.round ? rx : anchor.height / 2;
      const spread = 0.9 + fade * 1.4;
      ctx.save();
      ctx.translate(anchor.x + anchor.width / 2, anchor.y + anchor.height / 2);
      ctx.scale(rx * spread, ry * spread);
      if (fade > 0) {
        const hole = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        hole.addColorStop(0, 'rgba(0, 0, 0, 1)');
        hole.addColorStop(0.58, 'rgba(0, 0, 0, 1)');
        hole.addColorStop(0.72, 'rgba(0, 0, 0, 0.8)');
        hole.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = hole;
        ctx.fillRect(-1, -1, 2, 2);
      }
      if (shade > 0) {
        // No taller than the strip, so it fades out top and bottom rather
        // than filling the strip edge to edge.
        if (h) ctx.scale(1, Math.min(1, (h * 0.5) / (ry * spread)));
        const dark = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        dark.addColorStop(0, `rgba(0, 0, 0, ${shade})`);
        dark.addColorStop(0.5, `rgba(0, 0, 0, ${shade * 0.85})`);
        dark.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = dark;
        ctx.fillRect(-1, -1, 2, 2);
      }
      ctx.restore();
    }

    return { draw };
  }

  window.WeyvWaves = { create, bandFor };
})();
