'use strict';

/**
 * Lyrics without the internet, for places where the connection comes and goes.
 *
 * Saved: every song's lyrics are written to <userData>/lyrics/ the first time
 * they are found online, and read from there after that, so a song played once
 * works offline from then on. "Nothing found" is saved too, but tried online
 * again after a week, since LRCLIB keeps growing.
 *   <userData>/lyrics/<song>-<seconds>.json  { savedAt, title, artist, result }
 *   <userData>/lyrics/<song>-<seconds>.none  { savedAt }: nothing found then
 * <song> is a hash of the artist and title, so another version of the same
 * song (a different length) can stand in while offline.
 *
 * A folder of .lrc files: what LRCGET (or anything like it) downloads next to
 * a music library. It is searched by file name, as "Artist - Title.lrc",
 * "01 Title.lrc" inside Artist\Album\, and so on, and a file there wins over
 * anything online: the user put it there.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app } = require('electron');
const { parseTrack, score } = require('./artwork');

const RETRY_MISS_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FOLDER_FILES = 100000;
const MIN_SCORE = 0.75;

const dir = () => path.join(app.getPath('userData'), 'lyrics');
const norm = (text) => String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
const songId = (wanted) => crypto.createHash('sha1').update(`${norm(wanted.artist)}\n${norm(wanted.title)}`).digest('hex').slice(0, 20);

/* ------------------------------------------------------------------ saved */

const fileFor = (track, ext) => {
  const wanted = parseTrack(track);
  return wanted.title ? path.join(dir(), `${songId(wanted)}-${Math.round((track.duration || 0) / 1000)}.${ext}`) : null;
};

/** The saved lyrics for this song at this length: { result, savedAt } (result null: none found), or null. */
function readSaved(track) {
  const found = fileFor(track, 'json');
  if (!found) return null;
  try {
    return JSON.parse(fs.readFileSync(found, 'utf8'));
  } catch {
    // Not saved, or saved as not found, which is tried online again after a week.
  }
  try {
    const miss = JSON.parse(fs.readFileSync(fileFor(track, 'none'), 'utf8'));
    return Date.now() - miss.savedAt > RETRY_MISS_MS ? null : { savedAt: miss.savedAt, result: null };
  } catch {
    return null;
  }
}

/** Any saved version of this song, whatever its length, for when nothing better can be had. */
function readAnyVersion(track) {
  const wanted = parseTrack(track);
  if (!wanted.title) return null;
  const prefix = `${songId(wanted)}-`;
  let names;
  try {
    names = fs.readdirSync(dir()).filter((name) => name.startsWith(prefix) && name.endsWith('.json'));
  } catch {
    return null;
  }
  const seconds = Math.round((track.duration || 0) / 1000);
  // The closest length first.
  names.sort((a, b) => Math.abs(parseInt(a.slice(prefix.length), 10) - seconds) - Math.abs(parseInt(b.slice(prefix.length), 10) - seconds));
  for (const name of names) {
    try {
      const entry = JSON.parse(fs.readFileSync(path.join(dir(), name), 'utf8'));
      if (entry.result) return entry.result;
    } catch {
      // A half-written file: skip it.
    }
  }
  return null;
}

/** Keep what was found online (null for nothing) for next time. */
function save(track, result) {
  const wanted = parseTrack(track);
  const file = fileFor(track, result ? 'json' : 'none');
  if (!file) return;
  const body = JSON.stringify(result ? { savedAt: Date.now(), title: wanted.title, artist: wanted.artist, result } : { savedAt: Date.now() });
  fs.promises.mkdir(dir(), { recursive: true })
    // Written beside it and renamed, so a crash never leaves half a file.
    .then(() => fs.promises.writeFile(file + '.tmp', body))
    .then(() => fs.promises.rename(file + '.tmp', file))
    .catch((error) => console.warn('[lyrics] could not save:', error.message));
}

/** How many songs have lyrics saved. */
function savedCount() {
  try {
    return fs.readdirSync(dir()).filter((name) => name.endsWith('.json')).length;
  } catch {
    return 0;
  }
}

/* ----------------------------------------------------------------- folder */

let folder = null;
let index = [];        // [{ file, readings: [{ title, artist, album }] }]
let indexing = null;   // Promise while a scan runs
let indexedAt = 0;

const TRACK_NUMBER = /^\s*(?:disc\s*\d+\s*[-.]?\s*)?\d{1,3}\s*[-._)]?\s+/i;

/** The ways a file's name and folders could say what song it is. */
function readingsFor(file, root) {
  const base = path.basename(file, path.extname(file));
  const parts = path.relative(root, path.dirname(file)).split(path.sep).filter((p) => p && p !== '.');
  const parent = parts[parts.length - 1] || '';
  const grand = parts[parts.length - 2] || '';
  const name = base.replace(TRACK_NUMBER, '');
  const out = [];
  const dash = name.split(/\s+[-–—]\s+/);
  if (dash.length >= 2) {
    // "Artist - Title", or "Artist - Album - Title".
    out.push({ artist: dash[0], title: dash.slice(1).join(' - '), album: parent });
    out.push({ artist: dash[0], title: dash[dash.length - 1], album: dash.length > 2 ? dash[1] : parent });
    // "Title - Artist", now and then.
    out.push({ artist: dash[dash.length - 1], title: dash[0], album: parent });
  }
  // Artist\Album\01 Title.lrc, or Artist\Title.lrc.
  if (grand) out.push({ artist: grand, title: name, album: parent });
  if (parent) out.push({ artist: parent, title: name, album: '' });
  return out;
}

async function walk(root) {
  const found = [];
  const queue = [root];
  while (queue.length && found.length < MAX_FOLDER_FILES) {
    const current = queue.shift();
    let entries;
    try {
      entries = await fs.promises.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) queue.push(full);
      else if (entry.isFile() && /\.lrc$/i.test(entry.name)) found.push({ file: full, readings: readingsFor(full, root) });
    }
  }
  return found;
}

/** Use this folder of .lrc files (null for none), and scan it. */
function setFolder(next) {
  folder = next || null;
  index = [];
  indexedAt = 0;
  indexing = null;
  if (folder) rescan();
}

function rescan() {
  if (!folder) return Promise.resolve([]);
  const scanning = folder;
  indexing = walk(scanning).then((found) => {
    if (folder !== scanning) return index;
    index = found;
    indexedAt = Date.now();
    console.log(`[lyrics] ${found.length} .lrc files in ${scanning}`);
    return index;
  });
  return indexing;
}

/** The best .lrc file in the folder for this track, as LRC text, or null. */
async function fromFolder(track) {
  if (!folder) return null;
  if (indexing) await indexing;
  // New downloads turn up while the app runs: look again every 10 minutes.
  if (Date.now() - indexedAt > 10 * 60 * 1000) await rescan();
  const wanted = parseTrack(track);
  if (!wanted.title) return null;
  let best = null;
  let bestValue = MIN_SCORE;
  for (const item of index) {
    for (const reading of item.readings) {
      const value = score(wanted, reading);
      if (value > bestValue) {
        bestValue = value;
        best = item.file;
      }
    }
  }
  if (!best) return null;
  try {
    return await fs.promises.readFile(best, 'utf8');
  } catch {
    return null;
  }
}

/** Once the folder's current scan is done. */
const scanned = () => indexing || Promise.resolve();

const folderInfo = () => ({ folder, files: index.length, scanning: !!folder && !indexedAt });

module.exports = { readSaved, readAnyVersion, save, savedCount, setFolder, rescan, scanned, fromFolder, folderInfo };
