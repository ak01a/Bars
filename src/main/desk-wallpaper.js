'use strict';

/**
 * The Windows wallpaper as the lab widgets see it (src/lab): the picture,
 * how Windows lays it on the screen, and how bright it is. Only the
 * brightness is used now (the flock's ink); the picture and layout were for
 * the black hole widget, since removed. Windows keeps the picture it is
 * showing in TranscodedWallpaper and the layout in the registry
 * (WallpaperStyle, TileWallpaper).
 */

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { app, nativeImage } = require('electron');

const file = () => path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper');

// WallpaperStyle values: 0 centre (or tile, with TileWallpaper=1), 2 stretch,
// 6 fit, 10 fill, 22 span.
const STYLES = { 0: 'center', 2: 'stretch', 6: 'fit', 10: 'fill', 22: 'span' };

let style = 'fill';
let styleAt = 0;
let tone = null;
let toneVersion = null;

/** Re-read the layout now and then; it only changes from Settings. */
function refreshStyle() {
  if (Date.now() - styleAt < 5000) return;
  styleAt = Date.now();
  execFile('reg', ['query', 'HKCU\\Control Panel\\Desktop'], { windowsHide: true, timeout: 4000 }, (error, out) => {
    if (error) return;
    const value = (name) => {
      const match = new RegExp(`\\s${name}\\s+REG_SZ\\s+(\\S+)`, 'i').exec(out);
      return match ? Number(match[1]) : NaN;
    };
    const tiled = value('TileWallpaper') === 1;
    const wallpaperStyle = value('WallpaperStyle');
    style = tiled && wallpaperStyle === 0 ? 'tile' : STYLES[wallpaperStyle] || 'fill';
  });
}

/** Changes whenever the picture or its layout does, so pages know to fetch it again. */
function version() {
  refreshStyle();
  try {
    return `${fs.statSync(file()).mtimeMs}:${style}`;
  } catch {
    return `none:${style}`;
  }
}

function layout() {
  refreshStyle();
  return style;
}

/** The picture as a data URL (the pages' CSP only allows images that way), or null. */
function image() {
  try {
    const data = fs.readFileSync(file());
    const type = data[0] === 0x89 && data[1] === 0x50 ? 'image/png' : data[0] === 0x42 && data[1] === 0x4d ? 'image/bmp' : 'image/jpeg';
    return `data:${type};base64,${data.toString('base64')}`;
  } catch {
    return null;
  }
}

/** Average brightness, 0 (black) .. 1 (white). 0.3 when it can't be read. */
function brightness() {
  const current = version();
  if (tone !== null && toneVersion === current) return tone;
  toneVersion = current;
  tone = 0.3;
  try {
    const picture = nativeImage.createFromBuffer(fs.readFileSync(file()));
    if (!picture.isEmpty()) {
      const bitmap = picture.resize({ width: 24, height: 24, quality: 'good' }).toBitmap();
      let sum = 0;
      for (let i = 0; i < bitmap.length; i += 4) sum += 0.0722 * bitmap[i] + 0.7152 * bitmap[i + 1] + 0.2126 * bitmap[i + 2];
      tone = sum / (bitmap.length / 4) / 255;
    }
  } catch {}
  return tone;
}

module.exports = { version, layout, image, brightness };
