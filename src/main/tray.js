'use strict';

const path = require('path');
const { Tray, Menu, nativeImage, app } = require('electron');

// Left out of an installed copy's menu, to match UNRELEASED in main.js.
const DEV_ONLY = new Set(['snowEnabled']);

const { THEMES, STYLES } = require('../shared/presets');

let tray = null;
let ctx = null;
let audioStatus = { ok: false, kind: null, message: 'starting up' };
let audioDevices = [];

const LAYERS = [
  { id: 'desktop', label: 'On the desktop (behind windows)' },
  { id: 'top', label: 'Always on top' },
  { id: 'normal', label: 'Normal window' },
];

const SIZE_LABELS = [
  { id: 'small', label: 'Small' },
  { id: 'medium', label: 'Medium' },
  { id: 'large', label: 'Large' },
  { id: 'wide', label: 'Wide' },
];

const OPACITIES = [1, 0.85, 0.7, 0.5];

function radio(label, checked, click) {
  return { label, type: 'radio', checked, click };
}

/** Saved layouts: switch to one, or save the desktop as it is now. */
function profilesMenu(s) {
  const profiles = Array.isArray(s.profiles) ? s.profiles : [];
  return {
    label: 'Profiles',
    submenu: [
      ...(profiles.length
        ? profiles.map((profile) => ({
          label: profile.name,
          type: 'checkbox',
          checked: s.profileActive === profile.id,
          click: () => ctx.applyProfile(profile.id),
        }))
        : [{ label: 'No profiles yet', enabled: false }]),
      { type: 'separator' },
      { label: 'Save this layout as a new profile', click: () => ctx.saveProfile() },
      { label: 'Manage profiles…', click: () => ctx.openDashboard('profiles') },
    ],
  };
}

function buildMenu() {
  const s = ctx.getSettings();

  const update = ctx.getUpdate ? ctx.getUpdate() : null;

  return Menu.buildFromTemplate([
    // Only there while an update is on offer, and first so it gets seen.
    ...(update && update.status === 'available' && !update.skipped
      ? [{ label: `Update to Bars ${update.version}`, click: () => ctx.installUpdate() }, { type: 'separator' }]
      : []),
    ...(update && update.status === 'downloading'
      ? [{ label: `Downloading Bars ${update.version}… ${update.percent}%`, enabled: false }, { type: 'separator' }]
      : []),
    { label: `Audio: ${audioStatus.message}`, enabled: false },
    { type: 'separator' },
    { label: 'Settings…', click: () => ctx.openDashboard() },
    { label: 'Fullscreen visualizer\tCtrl+Alt+F', click: () => ctx.openStage() },
    ...(ctx.applyProfile ? [profilesMenu(s)] : []),
    { type: 'separator' },
    {
      label: 'Visualizer',
      submenu: STYLES.map((style) =>
        radio(style.label, s.style === style.id, () => ctx.setSettings({ style: style.id })),
      ),
    },
    {
      label: 'Theme',
      submenu: [
        // The colours of whatever is playing, read off its cover.
        radio('Album colours', s.theme === 'art', () => ctx.setSettings({ theme: 'art' })),
        { type: 'separator' },
        ...THEMES.map((theme) =>
          radio(theme.label, s.theme === theme.id, () => ctx.setSettings({ theme: theme.id })),
        ),
      ],
    },
    {
      label: 'Size',
      submenu: SIZE_LABELS.map((size) =>
        radio(size.label, s.size === size.id, () => ctx.setSettings({ size: size.id })),
      ),
    },
    { type: 'separator' },
    {
      label: 'Placement',
      submenu: LAYERS.map((layer) =>
        radio(layer.label, s.layer === layer.id, () => ctx.setSettings({ layer: layer.id })),
      ),
    },
    {
      label: 'Opacity',
      submenu: OPACITIES.map((value) =>
        radio(`${Math.round(value * 100)}%`, Math.abs(s.opacity - value) < 0.01, () =>
          ctx.setSettings({ opacity: value }),
        ),
      ),
    },
    {
      label: 'Lock widget',
      type: 'checkbox',
      checked: s.locked,
      click: () => ctx.setSettings({ locked: !s.locked }),
    },
    { type: 'separator' },
    {
      label: 'Audio source',
      submenu: [
        radio('Automatic (best available)', s.source === 'auto', () => ctx.setSettings({ source: 'auto' })),
        radio('System audio only', s.source === 'loopback', () => ctx.setSettings({ source: 'loopback' })),
        radio('Default microphone', s.source === 'microphone', () =>
          ctx.setSettings({ source: 'microphone' }),
        ),
        { type: 'separator' },
        ...(audioDevices.length
          ? []
          : [{ label: 'Pick a source once to see device names', enabled: false }]),
        ...audioDevices.map((device) =>
          radio(device.label, s.source === `device:${device.deviceId}`, () =>
            ctx.setSettings({ source: `device:${device.deviceId}` }),
          ),
        ),
      ],
    },
    { type: 'separator' },
    {
      label: 'Desktop clock',
      type: 'checkbox',
      checked: !!s.clockEnabled,
      click: () => ctx.setSettings({ clockEnabled: !s.clockEnabled }),
    },
    {
      label: 'Lock clock',
      type: 'checkbox',
      checked: !!s.clockLocked,
      enabled: !!s.clockEnabled,
      click: () => ctx.setSettings({ clockLocked: !s.clockLocked }),
    },
    { label: 'Clock settings…', click: () => ctx.openDashboard('clock') },
    { type: 'separator' },
    {
      label: 'Lyrics',
      type: 'checkbox',
      checked: !!s.lyricsEnabled,
      click: () => ctx.setSettings({ lyricsEnabled: !s.lyricsEnabled }),
    },
    {
      label: 'Lock lyrics',
      type: 'checkbox',
      checked: !!s.lyricsLocked,
      enabled: !!s.lyricsEnabled,
      click: () => ctx.setSettings({ lyricsLocked: !s.lyricsLocked }),
    },
    { label: 'Lyrics settings…', click: () => ctx.openDashboard('lyrics') },
    { type: 'separator' },
    {
      label: 'More widgets',
      submenu: [
        ['playerEnabled', 'Now playing', 'player'],
        ['nowtextEnabled', 'Now playing text', 'nowtext'],
        ['envEnabled', 'Environment', 'env'],
        ['wallpaperEnabled', 'Living wallpaper', 'wallpaper'],
        ['spanEnabled', 'Span every screen', 'span'],
        ['glowEnabled', 'Screen glow', 'glow'],
        ['fluidEnabled', 'Fluid', 'fluid'],
        ['orbEnabled', 'Orb', 'orb'],
        ['vinylEnabled', 'Vinyl', 'vinyl'],
        ['waterfallEnabled', 'Waterfall', 'waterfall'],
        ['scopeEnabled', 'Scope', 'scope'],
        ['particlesEnabled', 'Particles', 'particles'],
        ['terrainEnabled', 'Terrain', 'terrain'],
        ['metersEnabled', 'Meters', 'meters'],
        ['snowEnabled', 'Snow', 'snow'],
        ['cymaticsEnabled', 'Cymatics', 'cymatics'],
        ['backdropEnabled', 'Album backdrop', 'backdrop'],
        ['trailEnabled', 'Cursor trail', 'trail'],
        ['wavesEnabled', 'Waves', 'waves'],
        ['murmurEnabled', 'Murmuration', 'murmur'],
        ['cassetteEnabled', 'Cassette', 'cassette'],
        ['cdEnabled', 'CD player', 'cd'],
        ['neonEnabled', 'Neon sign', 'neon'],
        ['starwarpEnabled', 'Starfield warp', 'starwarp'],
        ['hexpulseEnabled', 'Hex pulse', 'hexpulse'],
        ['glitchEnabled', 'Glitch box', 'glitch'],
        ['constellationEnabled', 'Constellations', 'constellation'],
        ['statsEnabled', 'Listening stats', 'stats'],
        ['daymeterEnabled', 'Day progress', 'daymeter'],
        ['worldtimeEnabled', 'World clock', 'worldtime'],
        ['calendarEnabled', 'Calendar', 'calendar'],
        ['weatherEnabled', 'Weather', 'weather'],
        ['monitorEnabled', 'System monitor', 'monitor'],
        ['diskEnabled', 'Disk space', 'disk'],
        ['moodSync', 'Mood sync (album colours everywhere)', 'mood'],
      // Widgets still being worked on: only when run from source (UNRELEASED in main.js).
      ].filter(([key]) => !app.isPackaged || !DEV_ONLY.has(key)).map(([key, label]) => ({ label, type: 'checkbox', checked: !!s[key], click: () => ctx.setSettings({ [key]: !s[key] }) }
      )).concat([
        { type: 'separator' },
        { label: 'Widget settings…', click: () => ctx.openDashboard('widgets') },
      ]),
    },
    { type: 'separator' },
    { label: 'Show me where it is', click: () => ctx.reveal() },
    { label: 'Toggle visibility\tCtrl+Alt+M', enabled: false },
    { type: 'separator' },
    { label: `Bars ${app.getVersion()}`, enabled: false },
    ...(ctx.checkForUpdate && update && update.status !== 'unavailable'
      ? [{ label: 'Check for updates…', enabled: update.status !== 'checking' && update.status !== 'downloading', click: () => ctx.checkForUpdate() }]
      : []),
    { label: 'Quit', click: () => ctx.quit() },
  ]);
}

function trayImage() {
  const image = nativeImage.createFromPath(path.join(__dirname, '..', '..', 'assets', 'tray.png'));
  return image.isEmpty() ? image : image.resize({ width: 16, height: 16 });
}

function buildTray(context) {
  ctx = context;
  tray = new Tray(trayImage());
  tray.setToolTip('Bars');
  // Clicking the icon opens the dashboard; the menu still has 'Show me where it is'.
  tray.on('click', () => ctx.openDashboard());
  tray.on('double-click', () => ctx.openDashboard());
  refreshTray();
  return tray;
}

/** Rebuild the menu so radio/checkbox state matches the current settings. */
function refreshTray(status) {
  if (status) audioStatus = { ...audioStatus, ...status };
  if (!tray || tray.isDestroyed() || !ctx) return;
  tray.setContextMenu(buildMenu());
  tray.setToolTip(`Bars — ${audioStatus.message}`);
}

/** Cache the renderer's device list so the source submenu can offer it. */
function setAudioDevices(devices) {
  audioDevices = Array.isArray(devices) ? devices : [];
  refreshTray();
}

function destroyTray() {
  if (tray && !tray.isDestroyed()) tray.destroy();
  tray = null;
}

module.exports = { buildTray, refreshTray, destroyTray, setAudioDevices };
