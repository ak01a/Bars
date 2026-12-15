'use strict';

/**
 * Snow over the whole desktop: a see-through window per monitor, behind the
 * icons (main.js, a scene set like Waves). The drawing is the Snow scene in
 * src/boxviz/scenes.js, shared with the dashboard's previews; here it is told
 * it has the whole screen, so it moves in screen pixels and keeps its edges.
 *
 * ?kind=snow, so live.js applies snowReacts ("Reacts to the music").
 */

const canvas = document.getElementById('canvas');
const scene = window.WeyvBoxViz.create('snow');

// Frames a second for each Smoothness choice. A see-through window the size
// of the screen costs almost all of its processor time per frame.
const RATES = { smooth: 60, balanced: 30, light: 20 };
const rateFor = (s) => Math.min(RATES[s.snowRate] || RATES.balanced, s.frameRate > 0 ? s.frameRate : 60);

window.WeyvLive.start({
  canvas,
  // Flakes are a pixel or two across: the display's own pixels, no more.
  maxDpr: 1,
  // Low-latency canvases can drop their alpha on Windows (a black screen here).
  desynchronized: false,
  frameRate: rateFor,
  // With nothing playing it still snows, gently.
  idleRate: 20,
  draw(frame, api) {
    const s = api.settings();
    frame.wholeScreen = true;
    scene.draw(frame.ctx, frame, s, api.themeFor(s.snowColorMode, s.snowColors));
  },
});
