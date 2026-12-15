'use strict';

/**
 * How full each drive is, for the Disk space widget:
 *
 *   [{ letter: 'C', label: 'Windows', kind: 'fixed', total, free }]
 *
 * Bytes, straight from Windows (GetDiskFreeSpaceExW). Network drives are left
 * out, since asking a slow share can hang, and so are drives with nothing in
 * them (an empty card reader or DVD drive). Read once a minute while the
 * widget is on, and whenever the dashboard asks.
 */

const koffi = require('koffi');

const REFRESH_MS = 60 * 1000;

const kernel32 = koffi.load('kernel32.dll');
const GetLogicalDrives = kernel32.func('__stdcall', 'GetLogicalDrives', 'uint32', []);
const GetDriveTypeW = kernel32.func('__stdcall', 'GetDriveTypeW', 'uint', ['str16']);
const GetDiskFreeSpaceExW = kernel32.func('__stdcall', 'GetDiskFreeSpaceExW', 'bool', [
  'str16',
  koffi.out(koffi.pointer('uint64')),
  koffi.out(koffi.pointer('uint64')),
  koffi.out(koffi.pointer('uint64')),
]);
const GetVolumeInformationW = kernel32.func('__stdcall', 'GetVolumeInformationW', 'bool', [
  'str16', koffi.out(koffi.pointer('char16_t')), 'uint', 'void *', 'void *', 'void *', 'void *', 'uint',
]);
const SetThreadErrorMode = kernel32.func('__stdcall', 'SetThreadErrorMode', 'bool', ['uint', 'void *']);

// No "There is no disk in the drive" box for an empty card reader.
const SEM_FAILCRITICALERRORS = 0x0001;
const SEM_NOOPENFILEERRORBOX = 0x8000;

const KINDS = { 2: 'removable', 3: 'fixed', 5: 'disc', 6: 'ram' };

const labelBuffer = Buffer.alloc(520);

function read() {
  try {
    SetThreadErrorMode(SEM_FAILCRITICALERRORS | SEM_NOOPENFILEERRORBOX, null);
  } catch {}
  const mask = GetLogicalDrives();
  const drives = [];
  for (let i = 0; i < 26; i++) {
    if (!(mask & (1 << i))) continue;
    const letter = String.fromCharCode(65 + i);
    const root = `${letter}:\\`;
    const kind = KINDS[GetDriveTypeW(root)];
    if (!kind) continue; // network, unknown, no root
    const available = [0];
    const total = [0];
    const free = [0];
    if (!GetDiskFreeSpaceExW(root, available, total, free)) continue;
    const size = Number(total[0]);
    if (!size) continue;
    let label = '';
    labelBuffer.fill(0);
    if (GetVolumeInformationW(root, labelBuffer, 260, null, null, null, null, 0)) {
      label = labelBuffer.toString('ucs2').replace(/\0[\s\S]*$/, '');
    }
    drives.push({ letter, label, kind, total: size, free: Number(available[0]) });
  }
  return drives;
}

let onChange = () => {};
let timer = null;
let last = [];

function snapshot() {
  try {
    last = read();
  } catch (error) {
    console.warn('[disks] read failed:', error.message);
  }
  return last;
}

function setActive(active) {
  if (active && !timer) {
    const refresh = () => onChange(snapshot());
    timer = setInterval(refresh, REFRESH_MS);
    refresh();
  } else if (!active && timer) {
    clearInterval(timer);
    timer = null;
  }
}

function init(changed) {
  onChange = changed;
}

module.exports = { init, snapshot, setActive };
