'use strict';

/**
 * Shared layouts: a whole desktop setup as a short piece of text (a "share
 * code") or a small .weyvlayout file, so friends can pass layouts around in
 * Discord or a DM with no server in between.
 *
 * A code is `weyv-layout:1:` + base64url(deflateRaw(JSON)), where the JSON is
 *   { v: 1, n: name, s: { key: value }, p: { posKey: [display, fx, fy] }, d: [[w, h], ...] }
 *   s  the layout settings that differ from the defaults (see SKIP for what never goes in)
 *   p  where each widget that is on sits, as fractions of its display's work area
 *   d  the work-area size of each display it mentions; 0 is the primary display,
 *      then the others left to right, so a layout lands on the matching screen
 *
 * Positions are made relative because a friend's screens are not yours:
 * pixel positions from a 2560-wide monitor would put widgets off a laptop's
 * screen. Widgets also shrink (never grow) when the screen is smaller.
 *
 *
 *
 * put back.
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { app, screen } = require('electron');
const settings = require('./settings');
const profiles = require('./profiles');
const { PLACEABLE } = require('../shared/presets');

const PREFIX = 'weyv-layout:1:';
const FILE_EXT = 'weyvlayout';
const MAX_CODE = 64 * 1024;
const MAX_JSON = 256 * 1024;

// Belong to this PC, not to a layout a friend would want: how hard it may
// work, and anything that would carry the sender's files or places.
const SKIP = new Set([
  ...profiles.LAYOUT_SKIP,
  'frameRate', 'pauseWhenCovered', 'pauseWhenGaming', 'performanceMode',
  'widgetOrder',
]);

// [x key, y key, prefix of its width/height keys or null for the visualizer, its enabled key]
const SPOTS = [
  ['x', 'y', null, 'visualizerEnabled'],
  ...PLACEABLE.map((prefix) => [`${prefix}X`, `${prefix}Y`, prefix, `${prefix}Enabled`]),
];
const SPOT_KEYS = new Set(SPOTS.flatMap(([x, y]) => [x, y]));

// Ids and colours: 'bars', 'nebula', '#a855f7'. No setting a layout carries holds free text.
const WORD = /^[#\w.-]{1,40}$/;

const options = { patch: () => {} };

/* ------------------------------------------------------------------ helpers */

/** Primary first, then the others left to right, top to bottom. */
function displays() {
  const primary = screen.getPrimaryDisplay();
  const others = screen
    .getAllDisplays()
    .filter((display) => display.id !== primary.id)
    .sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y);
  return [primary, ...others];
}

/** The visualizer's size for a set of values. */
function visualizerSize(values) {
  if (values.size === 'custom') return settings.clampSize(values.customWidth, values.customHeight);
  if (values.size === 'banner') return { width: 0, height: 280 };
  return settings.dimensions(values.size);
}

function boxSize(values, prefix) {
  if (!prefix) return visualizerSize(values);
  return { width: Number(values[`${prefix}Width`]) || 300, height: Number(values[`${prefix}Height`]) || 200 };
}

const round = (n) => Math.round(n * 10000) / 10000;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function cleanName(name) {
  return String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

/* -------------------------------------------------------------------- write */

/** A share code for a set of layout values (the current desktop, or a profile's). */
function encode(values, name) {
  const full = { ...settings.DEFAULTS, ...values };
  const s = {};
  for (const [key, fallback] of Object.entries(settings.DEFAULTS)) {
    if (SKIP.has(key) || fallback === null || SPOT_KEYS.has(key)) continue;
    if (!(key in values) || same(values[key], fallback)) continue;
    s[key] = values[key];
  }

  const screens = displays();
  const used = new Map(); // index in `screens` -> index in d
  const d = [];
  const p = {};
  for (const [xKey, yKey, prefix, enabledKey] of SPOTS) {
    const x = full[xKey];
    const y = full[yKey];
    const shown = full[enabledKey] || (prefix && full[`${prefix}Stage`]);
    if (!shown || typeof x !== 'number' || typeof y !== 'number') continue;
    const size = boxSize(full, prefix);
    const centre = { x: Math.round(x + size.width / 2), y: Math.round(y + size.height / 2) };
    const nearest = screen.getDisplayNearestPoint(centre);
    const index = Math.max(0, screens.findIndex((display) => display.id === nearest.id));
    if (!used.has(index)) {
      used.set(index, d.length);
      d.push([screens[index].workArea.width, screens[index].workArea.height, index]);
    }
    const area = screens[index].workArea;
    p[xKey] = [used.get(index), round((x - area.x) / area.width), round((y - area.y) / area.height)];
  }

  const payload = { v: 1, n: cleanName(name) || 'Shared layout', a: app.getVersion(), s, p, d };
  const packed = zlib.deflateRawSync(Buffer.from(JSON.stringify(payload)), { level: 9 });
  return PREFIX + packed.toString('base64url');
}

/** The current desktop as a code, or one profile's layout. */
function code({ profileId, name } = {}) {
  if (profileId) {
    const list = Array.isArray(settings.load().profiles) ? settings.load().profiles : [];
    const profile = list.find((entry) => entry.id === profileId);
    if (!profile) return { ok: false, error: 'That profile no longer exists.' };
    return { ok: true, code: encode(profile.values || {}, name || profile.name), name: profile.name };
  }
  return { ok: true, code: encode(profiles.capture(), name) };
}

/* --------------------------------------------------------------------- read */

/** A value from a code, if it has the same shape as the setting's default; undefined if not. */
function cleanValue(key, value) {
  const fallback = settings.DEFAULTS[key];
  if (typeof fallback === 'boolean') return typeof value === 'boolean' ? value : undefined;
  if (typeof fallback === 'number') return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  if (typeof fallback === 'string') return typeof value === 'string' && WORD.test(value) ? value : undefined;
  if (Array.isArray(fallback)) {
    if (!Array.isArray(value) || value.length > 16) return undefined;
    return value.every((item) => typeof item === 'string' && WORD.test(item)) ? [...value] : undefined;
  }
  if (key === 'stageLayout') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const out = {};
    for (const prefix of PLACEABLE) {
      const rect = value[prefix];
      if (!rect || typeof rect !== 'object') continue;
      const parts = ['x', 'y', 'w', 'h'].map((k) => rect[k]);
      if (parts.every((n) => typeof n === 'number' && n >= -1 && n <= 2)) {
        out[prefix] = { x: parts[0], y: parts[1], w: parts[2], h: parts[3] };
      }
    }
    return out;
  }
  return undefined;
}

/**
 * Pull a layout out of pasted text: the code on its own, inside a message,
 * or broken over lines by a chat app. { ok, layout } or { ok: false, error }.
 */
function decode(text) {
  const raw = String(text || '').slice(0, MAX_CODE);
  const at = raw.indexOf(PREFIX);
  if (at < 0) {
    return { ok: false, error: raw.trim() ? 'That isn’t a Bars layout code. They start with “weyv-layout:”.' : '' };
  }
  const body = (/^[A-Za-z0-9_\-\s]+/.exec(raw.slice(at + PREFIX.length)) || [''])[0].replace(/\s+/g, '');
  let data;
  try {
    const json = zlib.inflateRawSync(Buffer.from(body, 'base64url'), { maxOutputLength: MAX_JSON });
    data = JSON.parse(json.toString('utf8'));
  } catch {
    return { ok: false, error: 'That code is cut off or damaged. Ask for it again, and copy all of it.' };
  }
  if (!data || data.v !== 1 || typeof data.s !== 'object' || !data.s) {
    return { ok: false, error: 'That code was made by a newer Bars. Update Bars, then try it again.' };
  }

  const values = {};
  for (const [key, value] of Object.entries(data.s)) {
    if (!(key in settings.DEFAULTS) || SKIP.has(key) || SPOT_KEYS.has(key) || settings.DEFAULTS[key] === null) continue;
    const clean = cleanValue(key, value);
    if (clean !== undefined) values[key] = clean;
  }

  const sizes = Array.isArray(data.d)
    ? data.d.slice(0, 8).map((entry) => (Array.isArray(entry) ? entry : []))
    : [];
  const spots = {};
  const p = data.p && typeof data.p === 'object' ? data.p : {};
  for (const [xKey, yKey] of SPOTS) {
    const spot = p[xKey];
    if (!Array.isArray(spot) || spot.length !== 3) continue;
    const [index, fx, fy] = spot;
    const size = sizes[index];
    if (!Number.isInteger(index) || !size) continue;
    if (![fx, fy].every((n) => typeof n === 'number' && n >= -1 && n <= 2)) continue;
    const [w, h, screenIndex] = size;
    if (![w, h].every((n) => typeof n === 'number' && n > 100 && n < 20000)) continue;
    spots[xKey] = { yKey, fx, fy, width: w, height: h, screen: Number.isInteger(screenIndex) ? screenIndex : 0 };
  }

  return { ok: true, layout: { name: cleanName(data.n) || 'Shared layout', values, spots, version: String(data.a || '').slice(0, 20) } };
}


function describe(layout) {
  const full = { ...settings.DEFAULTS, ...layout.values };
  const on = Object.keys(settings.DEFAULTS).filter((key) => key.endsWith('Enabled') && !SKIP.has(key) && full[key] === true);

  return { name: layout.name, on, version: layout.version };
}

function preview(text) {
  const result = decode(text);
  if (!result.ok) return result;
  return { ok: true, ...describe(result.layout) };
}

/* -------------------------------------------------------------------- apply */

function backupPath() {
  return path.join(app.getPath('userData'), 'layout-before-share.json');
}

/** The settings patch that puts `layout` on this PC's screens. */
function patchFor(layout) {
  const patch = {};
  // Everything a layout covers goes back to the defaults first, so it looks
  // the way it did for the sender, not like a mix of both.
  for (const [key, fallback] of Object.entries(settings.DEFAULTS)) {
    if (SKIP.has(key) || fallback === null || SPOT_KEYS.has(key)) continue;
    patch[key] = JSON.parse(JSON.stringify(fallback));
  }
  Object.assign(patch, JSON.parse(JSON.stringify(layout.values)));

  const screens = displays();
  for (const [xKey, yKey, prefix] of SPOTS) {
    const spot = layout.spots[xKey];
    if (!spot) continue;
    const area = (screens[spot.screen] || screens[0]).workArea;
    // Only ever shrink: a widget made for a big screen fits a small one.
    const k = Math.min(1, area.width / spot.width, area.height / spot.height);
    let size;
    if (prefix) {
      const width = Math.round((Number(patch[`${prefix}Width`]) || 300) * k);
      const height = Math.round((Number(patch[`${prefix}Height`]) || 200) * k);
      patch[`${prefix}Width`] = width;
      patch[`${prefix}Height`] = height;
      size = { width, height };
    } else {
      if (k < 1 && patch.size === 'custom') {
        patch.customWidth = Math.round(patch.customWidth * k);
        patch.customHeight = Math.round(patch.customHeight * k);
      }
      size = visualizerSize(patch);
    }
    const x = area.x + spot.fx * area.width;
    const y = area.y + spot.fy * area.height;
    patch[xKey] = Math.round(Math.max(area.x, Math.min(x, area.x + area.width - size.width)));
    patch[yKey] = Math.round(Math.max(area.y, Math.min(y, area.y + area.height - size.height)));
  }
  // It isn't any of the saved profiles any more.
  patch.profileActive = null;
  return patch;
}

/** Put a shared layout on the desktop. `keep` also saves it as a profile. */
function apply(text, { keep = false } = {}) {
  const result = decode(text);
  if (!result.ok) return result;
  const { layout } = result;
  const info = describe(layout);

  try {
    fs.writeFileSync(backupPath(), JSON.stringify({ at: Date.now(), values: profiles.capture() }));
  } catch {
    // No way back is worse than no layout; stop here.
    return { ok: false, error: 'Bars couldn’t keep a copy of your current layout, so it left it as it is.' };
  }

  options.patch(patchFor(layout));
  settings.saveNow();

  let kept = false;
  if (keep) kept = !!profiles.save(layout.name)?.ok;
  return { ok: true, name: layout.name, skipped: [], kept };
}

/** Whether there is a layout from before the last import to go back to. */
function canUndo() {
  return fs.existsSync(backupPath());
}

/** Put back the layout that was on before the last shared one. */
function undo() {
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(backupPath(), 'utf8'));
  } catch {
    return { ok: false, error: 'There’s no earlier layout to go back to.' };
  }
  const patch = {};
  for (const [key, value] of Object.entries(saved.values || {})) {
    if (key in settings.DEFAULTS && !profiles.LAYOUT_SKIP.has(key)) patch[key] = value;
  }
  options.patch(patch);
  settings.saveNow();
  try {
    fs.unlinkSync(backupPath());
  } catch {}
  return { ok: true };
}

/* --------------------------------------------------------------------- files */

/** The text of a .weyvlayout file, or null if it isn't one Bars can read. */
function readFile(file) {
  try {
    if (path.extname(file).toLowerCase() !== `.${FILE_EXT}`) return null;
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > MAX_CODE) return null;
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** The file contents for a code: the code, plus a line for anyone who opens it in Notepad. */
function fileText(shareCode, name) {
  return `${shareCode}\r\n\r\n${name ? `"${cleanName(name)}", a` : 'A'} Bars widget layout. Open it with Bars, or paste this whole file into Bars → Share.\r\n`;
}

/** A layout file named on the command line (double-clicked in Explorer), if any. */
function fileFromArgs(argv) {
  const file = (argv || []).find((arg) => typeof arg === 'string' && arg.toLowerCase().endsWith(`.${FILE_EXT}`));
  return file ? readFile(file) : null;
}

function init(opts) {
  Object.assign(options, opts);
}

module.exports = {
  init, code, preview, apply, undo, canUndo, readFile, fileText, fileFromArgs,
  decode, encode, patchFor, FILE_EXT,
};
