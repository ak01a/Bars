'use strict';

/**
 * Watches the Windows media session and pushes track details to the renderers.
 *
 * The helper reads SMTC — the same source behind the volume flyout's media
 * controls — so this works for Spotify, a YouTube tab, VLC, anything that
 * registers a session. See tools/PulseNowPlaying.cs.
 *
 * The helper is optional: it needs the Windows SDK metadata to compile. When it
 * is missing, the widget simply never shows track details.
 */

const fs = require('fs');
const { spawn } = require('child_process');

const { build, NOW_PLAYING } = require('../../scripts/build-helper');

const RESTART_DELAY_MS = 4000;

const subscribers = new Set();
const cleanupBound = new WeakSet();
// Main-process listeners (listening stats), which keep the helper running too.
const listeners = new Set();

let child = null;
let current = { playing: false };
// { position, duration, updated } from the player, or null when it gives none.
// Sent on its own channel: it changes far more often than the track, and the
// track payload carries the album art.
let timeline = null;
let restartTimer = null;
let stopped = false;

// The songs before this one, newest first, for Now playing's "Recently played"
// style. Windows' media session has no queue, so what came before is all
// there is to show. Kept for this run of the app only.
const RECENT_MAX = 6;
let recent = [];
let lastSong = null; // { id, title, artist, art } of the latest track reported

/** When the track changes, the one that was playing moves onto `recent`. */
function remember(payload) {
  if (!payload.playing || !payload.title) return;
  const song = {
    id: `${payload.title}\u0000${payload.artist || ''}`,
    title: payload.title,
    artist: payload.artist || payload.album || '',
    art: payload.art || '',
  };
  if (lastSong && lastSong.id === song.id) {
    // Same track; its cover can arrive in a later update.
    if (song.art) lastSong.art = song.art;
    return;
  }
  if (lastSong) recent = [lastSong, ...recent.filter((entry) => entry.id !== lastSong.id)].slice(0, RECENT_MAX);
  // Playing it again takes it off the list; it is back on top.
  recent = recent.filter((entry) => entry.id !== song.id);
  lastSong = song;
}

/**
 * Apple Music for Windows reports no album and puts it in the artist instead,
 * as "Artist — Album". Left like that, the name matches nothing when the
 * lyrics and the sharper cover are looked up, so it is taken apart here.
 */
function splitArtistAlbum(payload) {
  if (!payload.playing || payload.album || !payload.artist) return;
  const at = payload.artist.indexOf(' — ');
  if (at <= 0) return;
  payload.album = payload.artist.slice(at + 3).trim();
  payload.artist = payload.artist.slice(0, at).trim();
}

/**
 * A song that comes with no cover gets one looked up by name, the same lookup
 * full screen uses for sharper covers (src/main/artwork.js). Spotify read off
 * its window title (SpotifyFallback in the helper) never has one, and some
 * players hand Windows a cover the helper can't read: YouTube Music Desktop
 * for one, whose covers otherwise showed only in full screen, and with them
 * the album colours. The helper re-sends the song on every pause and resume,
 * still without a cover, so the found one is kept for it. A cover the player
 * sends later always wins.
 *
 * Except for the window fallback, which has no other way to a cover, this
 * follows full screen's "sharper covers" setting (stageHiRes), which is what
 * lets Bars look songs up online.
 */
let missingArt = { key: '', art: '' };

/**
 * The helper labels a cover with the type the player gave it, and some give
 * none that is an image ("application/octet-stream" and the like). Such a
 * cover can fail to show, so the label is put right from the image's first
 * bytes. Anything that isn't a known image is dropped, so a cover is looked up.
 */
function fixArtType(payload) {
  const art = payload.art;
  if (typeof art !== 'string' || !art.startsWith('data:')) return;
  const comma = art.indexOf(',');
  const head = art.slice(5, comma);
  if (comma < 0 || /^image\/(jpeg|png|webp|gif|bmp)/i.test(head)) return;
  const bytes = Buffer.from(art.slice(comma + 1, comma + 25), 'base64');
  const hex = bytes.toString('hex');
  let type = '';
  if (hex.startsWith('ffd8ff')) type = 'image/jpeg';
  else if (hex.startsWith('89504e47')) type = 'image/png';
  else if (hex.startsWith('47494638')) type = 'image/gif';
  else if (hex.startsWith('424d')) type = 'image/bmp';
  else if (hex.startsWith('52494646') && bytes.toString('latin1', 8, 12) === 'WEBP') type = 'image/webp';
  payload.art = type ? `data:${type};base64,${art.slice(comma + 1)}` : '';
}

function fillMissingArt(payload) {
  if (!payload.playing || !payload.title || payload.art) return;
  if (payload.source !== 'window' && require('./settings').load().stageHiRes === false) return;
  const key = payload.title + '\n' + payload.artist;
  if (missingArt.key === key) {
    payload.art = missingArt.art;
    return;
  }
  missingArt = { key, art: '' };
  require('./artwork').lookup({ title: payload.title, artist: payload.artist, album: payload.album || '', app: payload.app })
    .then((found) => {
      if (!found || !found.art || missingArt.key !== key) return;
      missingArt.art = found.art;
      if (current.playing && !current.art && current.title + '\n' + current.artist === key) {
        current = { ...current, art: found.art };
        if (lastSong && lastSong.id === `${current.title}\u0000${current.artist || ''}`) lastSong.art = found.art;
        broadcast();
      }
    })
    .catch(() => {});
}

function helperPath() {
  if (fs.existsSync(NOW_PLAYING)) return NOW_PLAYING;
  return build({ quiet: true }).nowPlaying;
}

function broadcast(channel = 'nowplaying:changed', value = current) {
  if (channel === 'nowplaying:changed') {
    for (const listener of listeners) {
      try {
        listener(value);
      } catch (error) {
        console.warn('[nowplaying] listener:', error.message);
      }
    }
  }
  for (const webContents of subscribers) {
    if (webContents.isDestroyed()) subscribers.delete(webContents);
    else webContents.send(channel, value);
  }
}

function spawnHelper() {
  const exe = helperPath();
  if (!exe) return false;

  let buffer = '';

  try {
    child = spawn(exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    // Writing to a helper that has just exited must not crash the app.
    child.stdin.on('error', () => {});
  } catch (error) {
    console.warn('[nowplaying] could not start helper:', error.message);
    return false;
  }

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let newline = buffer.indexOf('\n');
    while (newline !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf('\n');
      if (!line) continue;

      try {
        const payload = JSON.parse(line);
        if(payload.sources){for(const wc of subscribers)if(!wc.isDestroyed()&&wc.getURL().includes('/island/'))wc.send('media:sources',payload.sources);continue;}
        if (payload.timeline) {
          // `updated` is the player's word for when the position was true.
          // Some never set it, or leave it at a time long gone; counting on
          // from that would put the song at its end. Then the position is
          // taken as true now, which is as close as can be known.
          const now = Date.now();
          const sane = payload.updated <= now + 2000 && payload.updated >= now - payload.duration - 5000;
          // `reported` keeps the player's own stamp, so a report that is
          // simply sent again can still be told from a new one.
          timeline = {
            position: payload.position,
            duration: payload.duration,
            updated: sane ? payload.updated : now,
            reported: payload.updated,
          };
          broadcast('nowplaying:timeline', timeline);
          continue;
        }
        splitArtistAlbum(payload);
        fixArtType(payload);
        fillMissingArt(payload);
        remember(payload);
        current ={ ...payload, recent: recent.slice() };
        // The helper follows a new track with its position; until then the
        // old track's would be wrong.
        timeline = null;
        if (process.argv.includes('--dev')) {
          console.log('[nowplaying] ' + (current.playing
            ? current.title + ' — ' + current.artist + '  [' + current.app + ', ' + current.status +
              ', art ' + (current.art ? current.art.length + ' chars' : 'none') + ']'
            : 'nothing playing'));
        }
        broadcast();
      } catch (error) {
        console.warn('[nowplaying] bad payload:', error.message);
      }
    }
  });

  child.on('error', (error) => console.warn('[nowplaying]', error.message));

  child.on('exit', () => {
    child = null;
    current = { playing: false };
    timeline = null;
    broadcast();
    // The media session service can restart; keep trying quietly.
    if (!stopped && (subscribers.size > 0 || listeners.size > 0)) {
      restartTimer = setTimeout(() => {
        restartTimer = null;
        spawnHelper();
      }, RESTART_DELAY_MS);
    }
  });

  return true;
}

/** Subscribe a window. Returns the latest state so it can render immediately. */
function watch(webContents) {
  stopped = false;
  subscribers.add(webContents);
  if (!cleanupBound.has(webContents)) {
    cleanupBound.add(webContents);
    webContents.once('destroyed', () => unwatch(webContents));
  }
  if (!child) spawnHelper();
  return current;
}

/** The player's last reported position, for a window that has just opened. */
function getTimeline() {
  return timeline;
}

function unwatch(webContents) {
  subscribers.delete(webContents);
  if (subscribers.size === 0 && listeners.size === 0) stop();
}

/** Follow track changes from the main process. Returns a function that stops. */
function listen(listener) {
  stopped = false;
  listeners.add(listener);
  if (!child) spawnHelper();
  return () => {
    listeners.delete(listener);
    if (subscribers.size === 0 && listeners.size === 0) stop();
  };
}

function stop() {
  stopped = true;
  subscribers.clear();
  listeners.clear();
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
  if (child) {
    child.kill();
    child = null;
  }
}

const COMMANDS = new Set(['play-pause', 'next', 'previous']);

/** Media keys for whatever is playing: play-pause | next | previous. */
function command(name) {
  if ((!COMMANDS.has(name) && !(typeof name==='string' && /^(?:seek:[0-9]{1,12}|source:[0-9]{1,2})$/.test(name))) || !child || !child.stdin.writable) return false;
  child.stdin.write(name + '\n');
  return true;
}

/** The latest state, without subscribing. */
function peek() {
  return current;
}

module.exports = { watch, unwatch, listen, stop, command, getTimeline, peek };
