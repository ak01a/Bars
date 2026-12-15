'use strict';

const path = require('path');
const { screen } = require('electron');

const settings = require('./settings');
const win32 = require('./win32');
const { clampToDisplays, snapToEdges, setChildBounds } = require('./geometry');
const widgetHost = require('./widget-host');
const gaming = require('./gaming');

/**
 * A desktop widget in a box the user drags and resizes. Every widget that
 * sits in a box uses it, the clock and the lyrics included, so a new widget
 * is a settings prefix and a page. Settings follow the same names as the lyrics:
 * <prefix>Enabled, X, Y, Width, Height, Layer, Locked. `query` is added to
 * the page's URL, for pages shared by several widgets. Locked means fixed in
 * place and click-through (see applyLock): the mouse reaches what is underneath.
 *
 * Full screen: while the full-screen visualizer is open (setStage), a widget
 * that belongs there (<prefix>Stage, or stageDesktopWidgets and it is on the
 * desktop) leaves the desktop and floats above it, at its own spot:
 * stageLayout[prefix], fractions of that display, or where it sits on the
 * desktop if it has none. Dragging and resizing it there changes only that
 * spot. When full screen closes it goes back, or away if it was only there.
 *
 * IPC: <prefix>:drag-start / drag-move / drag-end, <prefix>:resize and
 * <prefix>:reset-position, the same messages the lyrics box uses, plus
 * <prefix>:hot-zones: parts of the page (the Now playing card's buttons) that
 * stay clickable when it is locked, while the rest lets clicks through.
 */
function createBoxWidget({ prefix, page, query, title, min, max, place }) {
  let win = null;
  // Set while its window is being opened in the shared process (widget-host).
  let opening = null;
  let hwnd = 0;
  let desktopParent = 0;
  let reattachTimer = null;
  let drag = null;
  let options = null;
  // The full-screen display's bounds while it is open, else null.
  let stageArea = null;
  // Whether music is playing, for "When the music stops" (setPlaying), and
  // the opacity the window shows now, eased towards its target.
  let playing = true;
  let shownAlpha = 1;
  let fadeTimer = null;
  let idleTimer = null;
  // Hot zones: [{ x, y, w, h }] as fractions of the window, and the timer that
  // watches the cursor over them while the widget is locked.
  let zones = [];
  let zoneTimer = null;
  let overZone = false;

  const key = (name) => prefix + name;

  function clampSize(width, height) {
    return {
      width: Math.round(Math.min(max.width, Math.max(min.width, width))),
      height: Math.round(Math.min(max.height, Math.max(min.height, height))),
    };
  }

  function boxSize() {
    const config = settings.load();
    return clampSize(config[key('Width')], config[key('Height')]);
  }

  function defaultPosition() {
    const area = screen.getPrimaryDisplay().workArea;
    const { x, y } = place(area, boxSize());
    return { [key('X')]: Math.round(x), [key('Y')]: Math.round(y) };
  }

  /* -------------------------------------------------------- full screen */

  /** Whether it belongs in full screen, by these settings. */
  function wantedOnStage(config) {
    return !!config[key('Stage')] || (!!config.stageDesktopWidgets && !!config[key('Enabled')]);
  }

  const onStage = () => !!stageArea && wantedOnStage(settings.load());

  /** Where it sits on the desktop, as fractions of the primary display's work area. */
  function desktopFraction() {
    const config = settings.load();
    const area = screen.getPrimaryDisplay().workArea;
    const { width, height } = boxSize();
    let x = config[key('X')];
    let y = config[key('Y')];
    if (x === null || y === null) ({ x, y } = place(area, { width, height }));
    return { x: (x - area.x) / area.width, y: (y - area.y) / area.height, w: width / area.width, h: height / area.height };
  }

  /** Its full-screen box in screen pixels (DIPs). */
  function stageRect() {
    const a = stageArea;
    const f = settings.load().stageLayout?.[prefix] || desktopFraction();
    const size = clampSize(f.w * a.width, f.h * a.height);
    const x = a.x + Math.min(Math.max(0, f.x * a.width), Math.max(0, a.width - size.width));
    const y = a.y + Math.min(Math.max(0, f.y * a.height), Math.max(0, a.height - size.height));
    return { x: Math.round(x), y: Math.round(y), ...size };
  }

  /** Remember a full-screen box, as fractions of the display. */
  function saveStageRect(rect) {
    const a = stageArea;
    const layout = { ...(settings.load().stageLayout || {}) };
    layout[prefix] = {
      x: (rect.x - a.x) / a.width,
      y: (rect.y - a.y) / a.height,
      w: rect.width / a.width,
      h: rect.height / a.height,
    };
    settings.update({ stageLayout: layout });
  }

  /* ------------------------------------------------------------ window */

  function applyBounds() {
    if (!win || win.isDestroyed()) return;
    if (onStage()) {
      win.setBounds(stageRect());
      return;
    }
    const config = settings.load();
    const { width, height } = boxSize();
    if (config[key('X')] === null || config[key('Y')] === null) Object.assign(config, defaultPosition());
    const clamped = clampToDisplays(config[key('X')], config[key('Y')], width, height);
    config[key('X')] = clamped.x;
    config[key('Y')] = clamped.y;
    const rect = { x: clamped.x, y: clamped.y, width, height };
    if (desktopParent) setChildBounds(win, hwnd, rect);
    else win.setBounds(rect);
  }

  function applyLayer() {
    if (!win || win.isDestroyed() || !hwnd) return;
    const mode = settings.load()[key('Layer')];
    if (reattachTimer) {
      clearInterval(reattachTimer);
      reattachTimer = null;
    }
    const stage = onStage();
    if ((stage || mode !== 'desktop') && desktopParent) {
      win32.detachFromDesktop(hwnd);
      desktopParent = 0;
    }
    if (stage) {
      // Over the full-screen visualizer, which is itself top-most.
      win32.setNoActivate(hwnd, true);
      win.setAlwaysOnTop(true, 'screen-saver');
      win.moveTop();
    } else if (mode === 'desktop') {
      win.setAlwaysOnTop(false);
      desktopParent = win32.attachToDesktop(hwnd);
      if (!desktopParent) win32.sendToBottom(hwnd);
      win32.setNoActivate(hwnd, true);
      reattachTimer = setInterval(() => {
        if (!win || win.isDestroyed() || settings.load()[key('Layer')] !== 'desktop' || onStage()) return;
        if (desktopParent && win32.isOnDesktop(hwnd)) {
          // Sunk under the icons (and so under a full-display Environments
          // window): come back up.
          if (!win32.isAboveIcons(hwnd)) win32.raiseOnDesktop(hwnd);
          return;
        }
        desktopParent = win32.attachToDesktop(hwnd);
        if (desktopParent) applyBounds();
      }, 1000);
    } else if (gaming.state().pause) {
      // A full-screen game is being played: get out from over it until it
      // ends (main.js calls applyLayer again then). Staying top-most would
      // sit on the game and can knock it out of exclusive full screen.
      win32.setNoActivate(hwnd, true);
      win.setAlwaysOnTop(false);
      win32.sendToBottom(hwnd);
    } else {
      win32.setNoActivate(hwnd, true);
      win.setAlwaysOnTop(true, 'screen-saver');
      // Windows sometimes stacks ordinary windows over it anyway; put it back.
      reattachTimer = setInterval(() => {
        if (!win || win.isDestroyed() || onStage() || settings.load()[key('Layer')] === 'desktop') return;
        if (gaming.state().pause) return;
        if (win32.isBuriedTopMost(hwnd)) win32.sendToTopMost(hwnd);
      }, 1000);
    }
    win32.makeToolWindow(hwnd);
    applyLock();
    win32.show(hwnd);
    applyBounds();
  }

  /**
   * A locked widget lets clicks through to what is under it, icons included.
   * Except one whose click-to-play is on (Vinyl, Cassette, CD, Neon sign): it
   * is meant to stay a play/pause button when locked.
   */
  const clickThrough = (config) => !!config[key('Locked')] && config[key('Click')] !== true;

  /** Click-through right now: locked (or hidden), unless the cursor is on a hot zone. */
  function passClicks() {
    const hidden = shownAlpha < 0.05;
    return hidden || (clickThrough(settings.load()) && !overZone);
  }

  function applyLock() {
    if (!win || win.isDestroyed() || !hwnd) return;
    // Hidden while the music is stopped counts as click-through too.
    win32.setClickThrough(hwnd, passClicks());
    watchZones();
  }

  /**
   * A click-through window gets no mouse at all, so whether the cursor is on
   * a hot zone is polled here, and the window takes clicks only while it is.
   * Runs only for a locked widget that has zones.
   */
  function watchZones() {
    const wanted = !!win && !win.isDestroyed() && !!hwnd && zones.length > 0 && clickThrough(settings.load());
    if (!wanted) {
      if (zoneTimer) clearInterval(zoneTimer);
      zoneTimer = null;
      if (overZone) {
        overZone = false;
        if (win && !win.isDestroyed() && hwnd) win32.setClickThrough(hwnd, passClicks());
      }
      return;
    }
    if (zoneTimer) return;
    zoneTimer = setInterval(() => {
      if (!win || win.isDestroyed() || !hwnd) return;
      // Both in physical pixels, so display scaling doesn't matter.
      const rect = win32.windowRect(hwnd);
      if (!rect) return;
      const point = screen.dipToScreenPoint(screen.getCursorScreenPoint());
      const width = rect.right - rect.left;
      const height = rect.bottom - rect.top;
      let over = false;
      if (width > 0 && height > 0) {
        const fx = (point.x - rect.left) / width;
        const fy = (point.y - rect.top) / height;
        over = zones.some((z) => fx >= z.x && fx <= z.x + z.w && fy >= z.y && fy <= z.y + z.h);
      }
      if (over === overZone) return;
      overZone = over;
      win32.setClickThrough(hwnd, passClicks());
    }, 40);
  }

  function create() {
    if ((win && !win.isDestroyed()) || opening) return;
    const { width, height } = boxSize();
    const request = widgetHost.openWidgetWindow({
      width,
      height,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      acceptFirstMouse: true,
      roundedCorners: false,
      title,
      icon: path.join(__dirname, '..', '..', 'assets', 'icon.png'),
    }, path.join(__dirname, '..', page), query);
    opening = request;
    request.then((opened) => {
      if (opening !== request) {
        // Closed again before it arrived.
        if (opened && !opened.isDestroyed()) opened.destroy();
        return;
      }
      opening = null;
      if (opened) setUp(opened);
    });
  }

  /* ------------------------------------------------ opacity and idling */

  // How long the music has to be stopped before the widget dims or hides.
  const IDLE_AFTER_MS = 6000;

  /** The opacity it should have now: its own, less when the music has stopped. */
  function targetAlpha() {
    const config = settings.load();
    const own = Math.min(1, Math.max(0.15, Number(config[key('Alpha')]) || 1));
    // Full screen is for watching; nothing fades away there.
    if (playing || onStage()) return own;
    const idle = config[key('Idle')];
    if (idle === 'hide') return 0;
    if (idle === 'dim') return own * 0.3;
    return own;
  }

  /** Ease the window's opacity to its target; hidden, it lets clicks through. */
  function applyAlpha(instant) {
    if (!win || win.isDestroyed()) return;
    const target = targetAlpha();
    if (fadeTimer) clearInterval(fadeTimer);
    fadeTimer = null;
    const finish = () => {
      shownAlpha = target;
      // Never fully 0: a layered window at 0 can drop out of the desktop's stack.
      win.setOpacity(Math.max(0.004, target));
      if (hwnd) win32.setClickThrough(hwnd, passClicks());
    };
    if (instant || Math.abs(target - shownAlpha) < 0.02) {
      finish();
      return;
    }
    const from = shownAlpha;
    const started = Date.now();
    const length = target < from ? 900 : 350;
    fadeTimer = setInterval(() => {
      if (!win || win.isDestroyed()) {
        clearInterval(fadeTimer);
        fadeTimer = null;
        return;
      }
      const t = Math.min(1, (Date.now() - started) / length);
      if (t >= 1) {
        clearInterval(fadeTimer);
        fadeTimer = null;
        finish();
        return;
      }
      shownAlpha = from + (target - from) * (t * t * (3 - 2 * t));
      win.setOpacity(Math.max(0.004, shownAlpha));
    }, 16);
  }

  /** The music started (true) or stopped (false). Stopping waits a moment first. */
  function setPlaying(value) {
    if (value) {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = null;
      if (!playing) {
        playing = true;
        applyAlpha();
      }
    } else if (playing && !idleTimer) {
      idleTimer = setTimeout(() => {
        idleTimer = null;
        playing = false;
        applyAlpha();
      }, IDLE_AFTER_MS);
    }
  }

  /* ------------------------------------------------------ angle and flip */

  // Every box page is a #stage holding its content plus .controls and the
  // .grip. The content turns and flips; the buttons and grip stay upright.
  // The `rotate` and `scale` properties compose with any `transform` the
  // page already uses, so nothing of the page's own is overridden.
  const TILT_CSS = `
    #stage > :not(.controls):not(.grip) {
      rotate: var(--weyv-tilt, 0deg);
      scale: calc(var(--weyv-fit, 1) * var(--weyv-flip-x, 1)) calc(var(--weyv-fit, 1) * var(--weyv-flip-y, 1));
    }`;

  // Sets the variables, and works out how far to shrink it so a turned box
  // still fits inside the window (again whenever the window is resized).
  const TILT_JS = `(() => {
    if (window.__weyvTilt) return;
    let state = { deg: 0, flip: 'none', fit: true };
    const root = document.documentElement.style;
    function apply() {
      const a = (state.deg * Math.PI) / 180;
      const c = Math.abs(Math.cos(a));
      const s = Math.abs(Math.sin(a));
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      const k = state.fit ? Math.min(1, w / (w * c + h * s), h / (w * s + h * c)) : 1;
      root.setProperty('--weyv-tilt', state.deg + 'deg');
      root.setProperty('--weyv-fit', String(k));
      root.setProperty('--weyv-flip-x', state.flip === 'horizontal' || state.flip === 'both' ? '-1' : '1');
      root.setProperty('--weyv-flip-y', state.flip === 'vertical' || state.flip === 'both' ? '-1' : '1');
      window.dispatchEvent(new Event('weyv-tilt'));
    }
    window.addEventListener('resize', apply);
    window.__weyvTilt = (next) => { state = next; apply(); };
  })()`;

  function tiltState(config) {
    const deg = Math.max(-180, Math.min(180, Math.round(Number(config[key('Tilt')]) || 0)));
    const flip = ['vertical', 'horizontal', 'both'].includes(config[key('Flip')]) ? config[key('Flip')] : 'none';
    return { deg, flip, fit: config[key('TiltFit')] !== false };
  }

  async function applyTilt() {
    if (!win || win.isDestroyed()) return;
    const contents = win.webContents;
    try {
      if (!contents.__weyvTiltCss) {
        contents.__weyvTiltCss = true;
        await contents.insertCSS(TILT_CSS);
        await contents.executeJavaScript(TILT_JS);
      }
      await contents.executeJavaScript(`window.__weyvTilt?.(${JSON.stringify(tiltState(settings.load()))})`);
    } catch {
      // Closed or navigating; dom-ready applies it again.
    }
  }

  function setUp(opened) {
    win = opened;
    win.setMenu(null);
    opened.webContents.on('dom-ready', () => {
      // A fresh document: the stylesheet and script go in again.
      opened.webContents.__weyvTiltCss = false;
      applyTilt();
    });
    // WS_EX_LAYERED: without it a child of the desktop gets no real mouse input.
    win.setOpacity(1);
    shownAlpha = 1;
    win.once('ready-to-show', () => {
      hwnd = win32.toHwnd(win.getNativeWindowHandle());
      win.showInactive();
      applyLayer();
      applyAlpha(true);
      applyTilt();
    });
    const mine = win;
    win.on('closed', () => {
      if (win !== mine) return;
      win = null;
      hwnd = 0;
      desktopParent = 0;
    });

    if (options.dev) {
      win.webContents.on('console-message', (_e, _level, message, line, source) => {
        console.log(`[${prefix}] ${message}  (${source}:${line})`);
      });
    }
  }

  function destroy() {
    opening = null;
    if (zoneTimer) clearInterval(zoneTimer);
    zoneTimer = null;
    overZone = false;
    if (fadeTimer) clearInterval(fadeTimer);
    fadeTimer = null;
    if (reattachTimer) clearInterval(reattachTimer);
    reattachTimer = null;
    if (!win || win.isDestroyed()) return;
    options.release?.(win.webContents);
    if (hwnd && desktopParent) win32.detachFromDesktop(hwnd);
    win.destroy();
    win = null;
  }

  /** Open, move or close the window to match the settings and full screen. */
  function reconcile() {
    const config = settings.load();
    const wanted = !!config[key('Enabled')] || onStage();
    if (!wanted) {
      destroy();
      return;
    }
    if (!win || win.isDestroyed()) create();
    else applyLayer();
  }

  function init(opts, ipcMain) {
    options = opts;

    ipcMain.on(`${prefix}:drag-start`, (_e, point) => {
      const config = settings.load();
      if (config[key('Locked')]) return;
      const stage = onStage();
      const rect = stage ? stageRect() : { x: config[key('X')], y: config[key('Y')], ...boxSize() };
      drag = { stage, originX: rect.x, originY: rect.y, mouseX: point.x, mouseY: point.y, width: rect.width, height: rect.height };
    });
    ipcMain.on(`${prefix}:drag-move`, (_e, point) => {
      if (!drag) return;
      const moved = snapToEdges(
        drag.originX + (point.x - drag.mouseX),
        drag.originY + (point.y - drag.mouseY),
        drag.width,
        drag.height,
      );
      if (drag.stage && stageArea) saveStageRect({ x: moved.x, y: moved.y, width: drag.width, height: drag.height });
      else settings.update({ [key('X')]: moved.x, [key('Y')]: moved.y });
      applyBounds();
    });
    ipcMain.on(`${prefix}:drag-end`, () => {
      drag = null;
      settings.saveNow();
    });
    ipcMain.on(`${prefix}:resize`, (_e, size) => {
      if (settings.load()[key('Locked')]) return;
      const clamped = clampSize(size.width, size.height);
      if (onStage()) {
        const rect = stageRect();
        saveStageRect({ x: rect.x, y: rect.y, ...clamped });
      } else {
        settings.update({ [key('Width')]: clamped.width, [key('Height')]: clamped.height });
      }
      applyBounds();
      options.changed();
    });
    ipcMain.handle(`${prefix}:reset-position`, () => {
      if (onStage()) {
        // Back to mirroring where it sits on the desktop.
        const layout = { ...(settings.load().stageLayout || {}) };
        delete layout[prefix];
        settings.update({ stageLayout: layout });
      } else {
        settings.update(defaultPosition());
      }
      applyBounds();
      return true;
    });

    ipcMain.on(`${prefix}:hot-zones`, (event, list) => {
      if (!win || win.isDestroyed() || event.sender !== win.webContents) return;
      const num = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
      zones = (Array.isArray(list) ? list.slice(0, 16) : [])
        .map((z) => ({ x: num(z?.x), y: num(z?.y), w: num(z?.w), h: num(z?.h) }))
        .filter((z) => z.w > 0 && z.h > 0);
      watchZones();
    });

    // The shared widget process died: open again in a new one.
    widgetHost.onGone(() => {
      destroy();
      hwnd = 0;
      desktopParent = 0;
      reconcile();
    });

    if (settings.load()[key('Enabled')]) create();
  }

  function sync(before, after) {
    if (!after[key('Enabled')] && !(stageArea && wantedOnStage(after))) {
      destroy();
      return;
    }
    if (!win || win.isDestroyed()) {
      create();
      return;
    }
    const stageChanged = wantedOnStage(before) !== wantedOnStage(after);
    if (before[key('Layer')] !== after[key('Layer')] || (stageArea && stageChanged)) applyLayer();
    else applyBounds();
    if (clickThrough(before) !== clickThrough(after)) applyLock();
    if (before[key('Alpha')] !== after[key('Alpha')] || before[key('Idle')] !== after[key('Idle')]) applyAlpha(before[key('Idle')] === after[key('Idle')]);
    if (['Tilt', 'Flip', 'TiltFit'].some((name) => before[key(name)] !== after[key(name)])) applyTilt();
  }

  /**
   * Full screen opened on `area` (a display's bounds), or closed (null).
   * Also called again when what belongs there may have changed.
   */
  function setStage(area) {
    stageArea = area || null;
    reconcile();
    applyAlpha(true);
  }

  /** Full screen came to the front (true) or another app did (false). */
  function raise(front) {
    if (!win || win.isDestroyed() || !onStage()) return;
    if (front) {
      win.setAlwaysOnTop(true, 'screen-saver');
      win.moveTop();
    } else {
      win.setAlwaysOnTop(false);
    }
  }

  /** Put it at `rect` (screen DIPs): on the desktop, or its full-screen spot if `stage`. */
  function placeAt(rect, stage) {
    const size = clampSize(rect.width, rect.height);
    if (stage) {
      if (stageArea) saveStageRect({ x: rect.x, y: rect.y, ...size });
    } else {
      settings.update({ [key('X')]: Math.round(rect.x), [key('Y')]: Math.round(rect.y), [key('Width')]: size.width, [key('Height')]: size.height });
    }
    applyBounds();
  }

  function window() {
    return win && !win.isDestroyed() ? win : null;
  }

  /** A game started or ended (gaming.js): an always-on-top widget steps aside or comes back. */
  function gamingChanged() {
    if (!win || win.isDestroyed() || !hwnd || onStage()) return;
    if (settings.load()[key('Layer')] === 'desktop') return;
    applyLayer();
  }

  return {
    prefix, init, sync, destroy, window, setStage, raise, placeAt, boxSize, clampSize, wantedOnStage, setPlaying,
    gamingChanged, isOnStage: onStage,
  };
}

module.exports = { createBoxWidget };

