'use strict';

/**
 * Owns the WASAPI loopback helper process and fans its PCM out to every window
 * that asks for it — the widget, and the settings dashboard's live preview.
 *
 * The helper exists because Chromium's own loopback tap fails on some output
 * devices, multi-channel endpoints in particular. See tools/PulseLoopback.cs.
 */

const fs = require('fs');
const { spawn, execFile } = require('child_process');

const { build, OUTPUT } = require('../../scripts/build-helper');

// Exit code the helper uses when Windows invalidates the endpoint, which is
// what happens when the user switches output device mid-stream.
const EXIT_DEVICE_CHANGED = 3;
const RESPAWN_DELAY_MS = 600;

const subscribers = new Set();
const cleanupBound = new WeakSet();

// When the stream last carried sound above a whisper, for widgets that fade
// when the music stops: a game or Discord plays without telling Windows'
// media controls, so those alone can't say whether anything is playing.
let lastSoundAt = 0;
let streamBytes = 0;
const SOUND_FLOOR = 0.004;

/** Look at a few samples of a chunk of mono float32, wherever it starts in the stream. */
function listen(chunk) {
  const skew = (4 - (streamBytes % 4)) % 4;
  streamBytes += chunk.length;
  // Every 32nd sample is plenty to notice music.
  for (let i = skew; i + 4 <= chunk.length; i += 128) {
    if (Math.abs(chunk.readFloatLE(i)) > SOUND_FLOOR) {
      lastSoundAt = Date.now();
      return;
    }
  }
}

// Which sound to capture: null for everything the output plays, or one app,
// { mode: 'include' | 'exclude', exe }. Set from the source setting.
let target = null;
// The helper was stopped on purpose to change target: start the new one at once.
let retargeting = false;

let child = null;
let info = null;
let starting = null;
let respawnTimer = null;
// Unexpected stops in the last minute, so a helper that keeps dying is left alone.
let crashes = 0;
let lastCrashAt = 0;
const MAX_CRASHES = 5;
// Paused for a game (setPaused): no helper runs, and pages that ask meanwhile
// wait on `resumed`, keeping their place among the subscribers.
let paused = false;
let resumed = null;
let resume = null;

function helperPath() {
  if (fs.existsSync(OUTPUT)) return OUTPUT;
  // First run after a fresh clone: compile on demand rather than failing.
  return build({ quiet: true }).loopback;
}

function broadcast(channel, payload) {
  for (const webContents of subscribers) {
    if (webContents.isDestroyed()) subscribers.delete(webContents);
    else webContents.send(channel, payload);
  }
}

/**
 * Launch the helper and resolve once its header line names the format.
 * `respawn`: it replaces one that stopped, so the pages already listening are
 * told the (possibly new) format with loopback:start.
 */
function spawnHelper(respawn = false) {
  const exe = helperPath();
  if (!exe) return Promise.resolve({ ok: false, error: 'loopback helper unavailable' });

  return new Promise((resolve) => {
    let settled = false;
    let header = '';
    let headerDone = false;
    let stderr = '';

    const settle = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    let proc;
    try {
      const args = target ? [`--${target.mode}`, target.exe] : [];
      proc = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      child = proc;
    } catch (error) {
      return settle({ ok: false, error: error.message });
    }

    child.stdout.on('data', (chunk) => {
      if (headerDone) {
        listen(chunk);
        broadcast('loopback:data', chunk);
        return;
      }

      const newline = chunk.indexOf(0x0a);
      if (newline === -1) {
        header += chunk.toString('ascii');
        return;
      }
      header += chunk.slice(0, newline).toString('ascii');
      headerDone = true;

      const [tag, rate, channels] = header.trim().split(/\s+/);
      if (tag !== 'PULSE1') {
        stop();
        return settle({ ok: false, error: `unexpected helper header: ${header.trim()}` });
      }

      info = { ok: true, sampleRate: Number(rate), channels: Number(channels) };
      // A respawn needs to reach listeners that are already attached, not
      // just the caller that triggered this spawn.
      settle(info);
      if (respawn) broadcast('loopback:start', info);

      const rest = chunk.slice(newline + 1);
      streamBytes = 0;
      if (rest.length) {
        listen(rest);
        broadcast('loopback:data', rest);
      }
    });

    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-2000);
    });

    child.on('error', (error) => settle({ ok: false, error: error.message }));

    child.on('exit', (code) => {
      // Stopped for a game: not a crash, and a new helper may already be up.
      if (proc.pausedForGame) {
        if (child === proc) child = null;
        settle({ ok: false, paused: true, error: 'paused' });
        return;
      }
      child = null;
      if (retargeting) {
        retargeting = false;
        const next = subscribers.size ? spawnHelper(true) : null;
        starting = next;
        // Swapped before it had even started: whoever waited gets the new one.
        if (!settled) {
          if (next) next.then(settle);
          else settle({ ok: false, error: 'stopped' });
        }
        return;
      }
      if (subscribers.size === 0) return;

      if (code === EXIT_DEVICE_CHANGED) {
        // Expected when the output device changes; pick the new one up.
        respawnTimer = setTimeout(() => {
          respawnTimer = null;
          starting = spawnHelper(true);
        }, RESPAWN_DELAY_MS);
        return;
      }

      const reason = stderr.trim().split('\n').pop() || `helper exited (${code})`;
      info = null;
      if (!settled) {
        settle({ ok: false, error: reason });
        return;
      }
      broadcast('loopback:end', { reason });
      // It stopped while in use (a crash, antivirus, the audio service
      // restarting): start it again, waiting longer each time, and give up if
      // it keeps dying, rather than leaving every visualizer frozen.
      starting = null;
      crashes = Date.now() - lastCrashAt < 60000 ? crashes + 1 : 1;
      lastCrashAt = Date.now();
      if (crashes > MAX_CRASHES) {
        console.warn('[loopback] the helper keeps stopping; not restarting it:', reason);
        return;
      }
      respawnTimer = setTimeout(() => {
        respawnTimer = null;
        if (subscribers.size && !child) starting = spawnHelper(true);
      }, 1000 * crashes);
    });
  });
}

/**
 * Subscribe `webContents` to the PCM stream, starting the helper if this is the
 * first listener. Safe to call repeatedly.
 */
async function open(webContents) {
  subscribers.add(webContents);
  if (!cleanupBound.has(webContents)) {
    cleanupBound.add(webContents);
    webContents.once('destroyed', () => close(webContents));
  }

  for (;;) {
    // Asked mid-game: answer when it ends.
    if (resumed) await resumed;
    if (!subscribers.has(webContents)) return { ok: false, error: 'closed' };
    if (info && child) return info;
    if (!starting) starting = spawnHelper();

    const result = await starting;
    // A game paused it while it was starting: wait for the one after.
    if (result.paused) continue;
    if (!result.ok) {
      starting = null;
      subscribers.delete(webContents);
    }
    return result;
  }
}

/**
 * Stop the helper while a full-screen game is played (gaming.js), and start
 * it again afterwards. Pages stay subscribed and hear loopback:start with the
 * format when it is back, as after any restart.
 */
function setPaused(on) {
  if (!!on === paused) return;
  paused = !!on;
  if (paused) {
    resumed = new Promise((done) => {
      resume = done;
    });
    retargeting = false;
    starting = null;
    info = null;
    if (respawnTimer) {
      clearTimeout(respawnTimer);
      respawnTimer = null;
    }
    if (child) {
      const ending = child;
      child = null;
      ending.pausedForGame = true;
      ending.kill();
    }
    return;
  }
  const done = resume;
  resumed = null;
  resume = null;
  if (subscribers.size && !child && !starting) starting = spawnHelper(true);
  done();
}

/** Unsubscribe; the helper shuts down once nobody is listening. */
function close(webContents) {
  subscribers.delete(webContents);
  if (subscribers.size === 0) stop();
}

function stop() {
  subscribers.clear();
  retargeting = false;
  starting = null;
  info = null;
  if (respawnTimer) {
    clearTimeout(respawnTimer);
    respawnTimer = null;
  }
  if (child) {
    child.kill();
    child = null;
  }
}

/**
 * What to listen to, from the source setting: 'app:<exe>' is only that app,
 * 'except:<exe>' everything but it, anything else the whole output. A helper
 * already running is swapped for one with the new target; every page keeps
 * its subscription and is told the format again with loopback:start.
 */
function setTarget(source) {
  const match = /^(app|except):(.+)$/.exec(source || '');
  // Only an exe's own name ever reaches the helper, whatever the settings file says.
  const exe = match ? match[2].trim().replace(/^.*[\\/]/, '') : '';
  const next = exe ? { mode: match[1] === 'app' ? 'include' : 'exclude', exe } : null;
  if (JSON.stringify(next) === JSON.stringify(target)) return;
  target = next;
  if (child) {
    retargeting = true;
    info = null;
    child.kill();
  }
}

/**
 * The apps that have sound sessions right now, for the Audio page's picker:
 * [{ exe, name, playing, icon }]. Empty when the helper can't tell.
 */
function listApps() {
  const exe = helperPath();
  if (!exe) return Promise.resolve([]);
  return new Promise((resolve) => {
    execFile(exe, ['--list'], { windowsHide: true, timeout: 8000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
      if (error) return resolve([]);
      try {
        const apps = JSON.parse(stdout);
        resolve(Array.isArray(apps) ? apps : []);
      } catch {
        resolve([]);
      }
    });
  });
}

/** Whether sound came through in the last `ms` (false while nothing is listening). */
function heardWithin(ms) {
  return !!child && Date.now() - lastSoundAt < ms;
}

module.exports = { open, close, stop, setTarget, setPaused, listApps, heardWithin };
