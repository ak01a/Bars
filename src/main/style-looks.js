'use strict';

const styles = new Set(require('../shared/presets').STYLES.map(style => style.id));
const keys = ['theme', 'accent', 'density', 'glow', 'cardOpacity', 'showTrack', 'trackStyle', 'artBackdrop'];

function appearance(values) {
  return Object.fromEntries(keys.map(key => [key, values[key]]));
}

// Keep geometry and audio routing shared. A profile supplies its own complete collection.
function withStyleLook(current, patch, defaults) {
  if (Object.hasOwn(patch, 'styleLooks')) return patch;
  const target = patch.style ?? current.style;
  if (!styles.has(target)) return patch;
  const switching = current.style !== target;
  if (!switching && !keys.some(key => Object.hasOwn(patch, key))) return patch;
  const looks = { ...current.styleLooks };
  if (switching) looks[current.style] = appearance(current);
  const restored = switching ? looks[target] ?? appearance(defaults) : {};
  const changes = { ...restored, ...patch };
  looks[target] = appearance({ ...current, ...changes });
  return { ...changes, styleLooks: looks };
}

module.exports = { withStyleLook };
