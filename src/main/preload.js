'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/**
 * The renderer is sandboxed from Node; everything it may do to the window or
 * to persisted state goes through this narrow surface.
 */
/** Subscribe to a main-process channel, returning an unsubscribe function. */
function subscribe(channel, handler) {
  const listener = (_event, value) => handler(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('pulse', {
  island: (action, value) => ipcRenderer.invoke('bars:island', action, value),
  islandEvent: handler => subscribe('bars:island-event', handler),
  dropFiles: files => ipcRenderer.invoke('bars:island', 'drop', files.map(file => require('electron').webUtils.getPathForFile(file))),
  isDev: process.argv.includes('--pulse-dev'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),

  onSettingsChanged: (handler) => subscribe('settings:changed', handler),
  onCovered: (handler) => subscribe('widget:covered', handler),
  // { pause, slow } while a game is being played (src/main/gaming.js): what
  // it is now, then each change.
  onGaming: (handler) => {
    ipcRenderer.invoke('gaming:get').then(handler).catch(() => {});
    return subscribe('widget:gaming', handler);
  },

  dragStart: (point) => ipcRenderer.send('widget:drag-start', point),
  dragMove: (point) => ipcRenderer.send('widget:drag-move', point),
  dragEnd: () => ipcRenderer.send('widget:drag-end'),
  resize: (size) => ipcRenderer.send('widget:resize', size),

  openLoopback: () => ipcRenderer.invoke('loopback:open'),
  listAudioApps: () => ipcRenderer.invoke('audio:apps'),
  closeLoopback: () => ipcRenderer.send('loopback:close'),
  onLoopbackData: (handler) => subscribe('loopback:data', handler),
  onLoopbackStart: (handler) => subscribe('loopback:start', handler),
  onLoopbackEnd: (handler) => subscribe('loopback:end', handler),

  watchNowPlaying: () => ipcRenderer.invoke('nowplaying:watch'),
  onNowPlaying: (handler) => subscribe('nowplaying:changed', handler),
  getTimeline: () => ipcRenderer.invoke('nowplaying:timeline'),
  onSources: handler=>subscribe('media:sources',handler),
  onTimeline: (handler) => subscribe('nowplaying:timeline', handler),
  lookupLyrics: (track) => ipcRenderer.invoke('lyrics:lookup', track),

  reportAudio: (status) => ipcRenderer.send('audio:status', status),
  reportDevices: (devices) => ipcRenderer.send('audio:devices', devices),
  reportBeat: (strength) => ipcRenderer.send('audio:beat', strength),
  onBeat: (handler) => subscribe('audio:beat', handler),

  openDashboard: (section) => ipcRenderer.send('dashboard:open', section),
  onNavigate: (handler) => subscribe('dashboard:navigate', handler),

  clockDragStart: (point) => ipcRenderer.send('clock:drag-start', point),
  clockDragMove: (point) => ipcRenderer.send('clock:drag-move', point),
  clockDragEnd: () => ipcRenderer.send('clock:drag-end'),
  clockResize: (size) => ipcRenderer.send('clock:resize', size),
  resetClockPosition: () => ipcRenderer.invoke('clock:reset-position'),
  lyricsDragStart: (point) => ipcRenderer.send('lyrics:drag-start', point),
  lyricsDragMove: (point) => ipcRenderer.send('lyrics:drag-move', point),
  lyricsDragEnd: () => ipcRenderer.send('lyrics:drag-end'),
  lyricsResize: (size) => ipcRenderer.send('lyrics:resize', size),
  resetLyricsPosition: () => ipcRenderer.invoke('lyrics:reset-position'),
  closeDashboard: () => ipcRenderer.send('dashboard:close'),
  minimizeDashboard: () => ipcRenderer.send('dashboard:minimize'),
  onDashboardVisibility: (handler) => subscribe('dashboard:visibility', handler),
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  getUpdate: () => ipcRenderer.invoke('update:get'),
  checkForUpdate: () => ipcRenderer.send('update:check'),
  installUpdate: () => ipcRenderer.send('update:install'),
  onUpdate: (handler) => subscribe('update:changed', handler),
  saverStatus: () => ipcRenderer.invoke('saver:status'),
  previewScreenSaver: () => ipcRenderer.send('saver:preview'),
  exitScreenSaver: () => ipcRenderer.send('saver:exit'),
  openStage: () => ipcRenderer.send('stage:open'),
  exitStage: () => ipcRenderer.send('stage:exit'),
  mediaCommand: (name) => ipcRenderer.send('media:command', name),
  lookupArtwork: (track) => ipcRenderer.invoke('artwork:lookup', track),
  resetPosition: () => ipcRenderer.invoke('app:reset-position'),

  // Box widgets built on box-widget.js (the fluid), by settings prefix.
  boxDragStart: (prefix, point) => ipcRenderer.send(`${prefix}:drag-start`, point),
  boxDragMove: (prefix, point) => ipcRenderer.send(`${prefix}:drag-move`, point),
  boxDragEnd: (prefix) => ipcRenderer.send(`${prefix}:drag-end`),
  boxResize: (prefix, size) => ipcRenderer.send(`${prefix}:resize`, size),
  // Parts of a locked box that still take clicks, as fractions of the window.
  boxHotZones: (prefix, zones) => ipcRenderer.send(`${prefix}:hot-zones`, zones),
  boxResetPosition: (prefix) => ipcRenderer.invoke(`${prefix}:reset-position`),
  resetWidgetLook: (prefix) => ipcRenderer.invoke('widget:reset-look', prefix),

  reportMood: (mood) => ipcRenderer.send('env:mood', mood),
  getMood: () => ipcRenderer.invoke('env:mood'),
  onMood: (handler) => subscribe('env:mood', handler),
  spanBeat: (strength) => ipcRenderer.send('span:beat', strength),
  onSpanPulse: (handler) => subscribe('span:pulse', handler),
  onGlowFocus: (handler) => subscribe('glow:focus', handler),
  getGlowFocus: () => ipcRenderer.invoke('glow:focus'),
  pickWallpaper: () => ipcRenderer.invoke('wallpaper:pick'),
  lyricsOffline: () => ipcRenderer.invoke('lyrics:offline'),
  pickLyricsFolder: () => ipcRenderer.invoke('lyrics:pick-folder'),
  getWallpaperImage: (thumbnail) => ipcRenderer.invoke('wallpaper:image', thumbnail),
  getStats: () => ipcRenderer.invoke('stats:get'),
  resetStats: () => ipcRenderer.invoke('stats:reset'),
  onStats: (handler) => subscribe('stats:changed', handler),
  searchWeather: (name) => ipcRenderer.invoke('weather:search', name),
  getWeather: (force) => ipcRenderer.invoke('weather:get', force),
  onWeather: (handler) => subscribe('weather:changed', handler),
  onTrailCursor: (handler) => subscribe('trail:cursor', handler),
  onWavesLayout: (handler) => subscribe('waves:layout', handler),
  getWavesLayout: () => ipcRenderer.invoke('waves:layout'),
  getMonitor: () => ipcRenderer.invoke('monitor:get'),
  // The lab widgets (src/lab): the Windows wallpaper and where the box sits on it.
  labTone: () => ipcRenderer.invoke('lab:tone'),
  onMonitor: (handler) => subscribe('monitor:changed', handler),
  // Disk space: every drive's size and free space (src/main/disks.js).
  getDisks: () => ipcRenderer.invoke('disk:get'),
  onDisks: (handler) => subscribe('disk:changed', handler),

  // Profiles: saved layouts (src/main/profiles.js). The list itself is in the settings.
  saveProfile: (name) => ipcRenderer.invoke('profiles:save', name),
  applyProfile: (id) => ipcRenderer.invoke('profiles:apply', id),
  updateProfile: (id, changes) => ipcRenderer.invoke('profiles:update', id, changes),
  deleteProfile: (id) => ipcRenderer.invoke('profiles:delete', id),
  listApps: () => ipcRenderer.invoke('profiles:apps'),
  // Shared layouts (src/main/share.js). request: { name } for the desktop, or { profileId }.
  copyLayout: (request) => ipcRenderer.invoke('share:copy', request),
  saveLayoutFile: (request) => ipcRenderer.invoke('share:save', request),
  openLayoutFile: () => ipcRenderer.invoke('share:open'),
  pasteText: () => ipcRenderer.invoke('share:paste'),
  previewLayout: (text) => ipcRenderer.invoke('share:preview', text),
  applyLayout: (text, opts) => ipcRenderer.invoke('share:apply', text, opts),
  undoLayout: () => ipcRenderer.invoke('share:undo'),
  canUndoLayout: () => ipcRenderer.invoke('share:can-undo'),
  pendingLayout: () => ipcRenderer.invoke('share:pending'),

  reveal: () => ipcRenderer.send('widget:reveal'),
  hide: () => ipcRenderer.send('widget:hide'),
  quit: () => ipcRenderer.send('widget:quit'),
});
