'use strict';

const path = require('path');
const { pathToFileURL } = require('url');
const { BrowserWindow } = require('electron');

/**
 * Every widget window shares one renderer process.
 *
 * A plain `new BrowserWindow` gets its own Chromium renderer, about 80 MB
 * each, so eight widgets cost the better part of a gigabyte. A window that a
 * page opens with window.open stays in that page's process instead (measured
 * on Electron 33: six windows, one 122 MB process, against six of ~78 MB).
 * So a hidden host page opens each widget, and main gets an ordinary
 * BrowserWindow back to place, attach and show as before. IPC stays per
 * window: each has its own webContents.
 *
 * The cost: widgets share one main thread, and if that process dies they all
 * go together. onGone() lets their owners open them again.
 *
 * The full-screen visualizer, the screen saver and the dashboard keep their
 * own processes: they come and go, and a busy one shouldn't stall the desktop.
 */

const PREFERENCES = {
  preload: path.join(__dirname, 'preload.js'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: false,
  backgroundThrottling: false,
};

let host = null;
let hostReady = null;
let devArgs = [];
let counter = 0;
// window.open name -> { options, resolve }
const pending = new Map();
const goneListeners = new Set();

function setDevArgs(args) {
  devArgs = args || [];
}

function preferences() {
  return { ...PREFERENCES, additionalArguments: devArgs };
}

function ensureHost() {
  if (host && !host.isDestroyed()) return hostReady;
  host = new BrowserWindow({
    width: 1,
    height: 1,
    show: false,
    frame: false,
    skipTaskbar: true,
    focusable: false,
    title: 'Bars',
    webPreferences: preferences(),
  });
  host.setMenu(null);

  host.webContents.setWindowOpenHandler(({ frameName }) => {
    const request = pending.get(frameName);
    if (!request) return { action: 'deny' };
    return {
      action: 'allow',
      overrideBrowserWindowOptions: { ...request.options, webPreferences: preferences() },
    };
  });
  host.webContents.on('did-create-window', (win, { frameName }) => {
    const request = pending.get(frameName);
    if (!request) {
      win.destroy();
      return;
    }
    pending.delete(frameName);
    request.resolve(win);
  });

  host.webContents.on('render-process-gone', (_e, details) => {
    console.warn('[widget-host] renderer gone:', details.reason);
    const old = host;
    host = null;
    hostReady = null;
    for (const request of pending.values()) request.resolve(null);
    pending.clear();
    if (!old.isDestroyed()) old.destroy();
    // Let each owner tear down its dead window and open a new one.
    setTimeout(() => {
      for (const listener of goneListeners) {
        try {
          listener();
        } catch (error) {
          console.warn('[widget-host] reopen failed:', error);
        }
      }
    }, 500);
  });
  host.on('closed', () => {
    if (host && host.isDestroyed()) host = null;
  });

  hostReady = host.loadFile(path.join(__dirname, '..', 'host', 'index.html')).then(() => true);
  return hostReady;
}

/**
 * Open a widget window in the shared process: `options` as for a
 * BrowserWindow (webPreferences are always the widgets' own), loading `file`
 * (absolute path) with `query`. Resolves to the BrowserWindow, or null if the
 * host went away first. Listen for ready-to-show straight away: the page is
 * already loading.
 */
async function openWidgetWindow(options, file, query) {
  await ensureHost();
  if (!host || host.isDestroyed()) return null;
  const url = pathToFileURL(file);
  for (const [name, value] of Object.entries(query || {})) url.searchParams.set(name, String(value));
  const name = 'weyv-widget-' + ++counter;
  const win = new Promise((resolve) => pending.set(name, { options, resolve }));
  host.webContents
    .executeJavaScript(`window.open(${JSON.stringify(url.href)}, ${JSON.stringify(name)}) ? 1 : 0`)
    .catch(() => {
      pending.get(name)?.resolve(null);
      pending.delete(name);
    });
  return win;
}

/** Called after the shared process died and its windows are gone. */
function onGone(listener) {
  goneListeners.add(listener);
  return () => goneListeners.delete(listener);
}

/** The shared renderer's process id, or 0 before the first widget opens. */
function processId() {
  return host && !host.isDestroyed() ? host.webContents.getOSProcessId() : 0;
}

module.exports = { openWidgetWindow, onGone, setDevArgs, processId };
