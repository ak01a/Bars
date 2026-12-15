'use strict';

/**
 * Fine-tune: the same few controls on every widget that sits in a box, put
 * on its page just above Size. Loaded last, once every page is built.
 *
 *   <prefix>Reacts  how hard the music moves it (src/shared/live.js), on the
 *                   pages whose widget doesn't already have a slider for it
 *   <prefix>Alpha   how solid its window is (src/main/box-widget.js)
 *   <prefix>Idle    when the music stops: stay | dim | hide (box-widget.js)
 *   <prefix>Tilt    the angle it is turned to, and <prefix>Flip / TiltFit
 *                   (box-widget.js turns the page's content; buttons stay upright)
 *
 * Also here: "My own" colours for the newer widgets that only offered the
 * visualizer's or the album's, and "Reset look" at the foot of each page
 * (main.js widget:reset-look, which keeps where it is and how big).
 */

(function () {
  const features = window.WeyvFeatures;
  const { PLACEABLE, randomPalette } = window.PulsePresets;

  // Drawn by src/shared/live.js with a ?kind=, and without a "music moves it" slider of their own.
  const REACTS = [
    'vinyl', 'waterfall', 'scope', 'particles', 'terrain', 'meters', 'cymatics',
    'murmur', 'cassette', 'cd', 'neon', 'starwarp', 'hexpulse', 'glitch', 'constellation',
  ];
  // The clock has an opacity slider of its own.
  const NO_ALPHA = ['clock'];
  // Newer widgets whose colour choice had no "My own".
  const OWN_COLOURS = ['starwarp', 'hexpulse', 'glitch', 'constellation', 'cassette', 'cd', 'neon'];

  const IDLE = [
    { id: 'stay', label: 'Stay as it is' },
    { id: 'dim', label: 'Fade back' },
    { id: 'hide', label: 'Hide' },
  ];

  const FLIP = [
    { id: 'none', label: 'Normal' },
    { id: 'vertical', label: 'Upside down' },
    { id: 'horizontal', label: 'Mirrored' },
    { id: 'both', label: 'Both' },
  ];
  const FIT = [
    { id: true, label: 'Shrink to fit' },
    { id: false, label: 'Keep its size' },
  ];
  // The angle slider settles on these when it comes within a few degrees.
  const SNAPS = [-180, -135, -90, -45, 0, 45, 90, 135, 180];
  const tiltText = (v) => (v === 0 ? 'Straight' : `${v > 0 ? '+' : ''}${v}°`);

  const reactText = (v) => `${Math.round(v * 100)}% · ${v < 0.75 ? 'Gentle' : v > 1.35 ? 'Wild' : 'Normal'}`;
  const alphaText = (v) => (v >= 0.995 ? 'Solid' : `${Math.round(v * 100)}%`);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function slider(id, label, min, max, step) {
    const field = el('div', 'field');
    const head = el('div', 'field__head');
    const name = el('label', '', label);
    name.htmlFor = id;
    const output = el('output');
    output.id = `${id}Value`;
    head.append(name, output);
    const input = document.createElement('input');
    input.type = 'range';
    input.id = id;
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    field.append(head, input);
    return field;
  }

  /** The heading above a page's size sliders: Fine-tune goes in front of it. */
  function sizeHeading(panel, prefix) {
    const width = $(`${prefix}Width`);
    if (!width) return null;
    let node = width.closest('.fields');
    while (node && node.parentElement !== panel) node = node.parentElement;
    let heading = node?.previousElementSibling;
    while (heading && !heading.matches('h2.panel__title')) heading = heading.previousElementSibling;
    return heading || node;
  }

  /* --------------------------------------------------------- fine-tune */

  const idleHosts = [];
  const segmentHosts = [];

  for (const prefix of PLACEABLE) {
    const panel = $(prefix);
    const anchor = panel && sizeHeading(panel, prefix);
    if (!anchor) continue;

    const title = el('h2', 'panel__title', 'Fine-tune');
    const fields = el('div', 'fields');
    if (REACTS.includes(prefix)) fields.append(slider(`${prefix}Reacts`, 'Reacts to the music', 0.3, 2.5, 0.05));
    if (!NO_ALPHA.includes(prefix)) fields.append(slider(`${prefix}Alpha`, 'Opacity', 0.15, 1, 0.01));

    const idleHead = el('p', 'subhead', 'When the music stops');
    const idle = el('div', 'segmented');
    idle.id = `${prefix}Idle`;
    buildSegments(idle, IDLE, `${prefix}Idle`);
    idleHosts.push(idle);
    const idleHint = el('p', 'panel__hint tune__hint', 'After a few seconds without music it fades back or gets out of the way, and comes back as soon as a song plays.');

    const angleFields = el('div', 'fields');
    angleFields.append(slider(`${prefix}Tilt`, 'Angle', -180, 180, 1));
    const flipHead = el('p', 'subhead', 'Flip');
    const flip = el('div', 'segmented');
    flip.id = `${prefix}Flip`;
    buildSegments(flip, FLIP, `${prefix}Flip`);
    const fitHead = el('p', 'subhead', 'When it is turned');
    const fit = el('div', 'segmented');
    fit.id = `${prefix}TiltFit`;
    buildSegments(fit, FIT, `${prefix}TiltFit`);
    const fitHint = el('p', 'panel__hint tune__hint', 'Shrink to fit keeps its corners inside its box. Double-click the angle to straighten it.');
    segmentHosts.push({ host: flip, key: `${prefix}Flip`, fallback: 'none' });
    segmentHosts.push({ host: fit, key: `${prefix}TiltFit`, fallback: true });

    const parts = [title];
    if (fields.children.length) parts.push(fields);
    parts.push(idleHead, idle, idleHint, angleFields, flipHead, flip, fitHead, fit, fitHint);
    anchor.before(...parts);

    const tilt = $(`${prefix}Tilt`);
    // Before bindRange's listener, so it sends the snapped value.
    tilt.addEventListener('input', () => {
      const value = Number(tilt.value);
      const near = SNAPS.find((s) => Math.abs(s - value) <= 3);
      if (near !== undefined && near !== value) tilt.value = String(near);
    });
    ranges[`${prefix}Tilt`] = bindRange(`${prefix}Tilt`, `${prefix}Tilt`, tiltText);
    tilt.addEventListener('dblclick', () => {
      tilt.value = '0';
      tilt.dispatchEvent(new Event('input'));
    });

    if (REACTS.includes(prefix)) ranges[`${prefix}Reacts`] = bindRange(`${prefix}Reacts`, `${prefix}Reacts`, reactText);
    if (!NO_ALPHA.includes(prefix)) ranges[`${prefix}Alpha`] = bindRange(`${prefix}Alpha`, `${prefix}Alpha`, alphaText);

    /* "Reset look", beside "Reset position" when there is one. */
    const reset = el('button', 'button button--quiet tune__reset', 'Reset look');
    reset.type = 'button';
    reset.title = 'Every setting on this page back to how it came. It stays where it is, at the same size';
    let armed = null;
    reset.addEventListener('click', async () => {
      if (!armed) {
        reset.textContent = 'Click again to reset';
        reset.classList.add('is-armed');
        armed = setTimeout(() => {
          armed = null;
          reset.textContent = 'Reset look';
          reset.classList.remove('is-armed');
        }, 3000);
        return;
      }
      clearTimeout(armed);
      armed = null;
      reset.classList.remove('is-armed');
      const result = await window.pulse.resetWidgetLook(prefix);
      reset.textContent = result?.ok ? 'Back to how it came' : 'Reset look';
      setTimeout(() => { reset.textContent = 'Reset look'; }, 2200);
    });
    const position = $(`${prefix}ResetPosition`) || panel.querySelector('[id$="ResetPosition"]');
    if (position?.parentElement) position.after(reset);
    else {
      const row = el('div', 'row');
      row.append(reset);
      panel.append(row);
    }
  }

  /* ----------------------------------------------------- my own colours */

  const palettes = [];
  for (const prefix of OWN_COLOURS) {
    const host = $(`${prefix}ColorMode`);
    if (!host) continue;
    const own = document.createElement('button');
    own.type = 'button';
    own.dataset.value = 'custom';
    own.textContent = 'My own';
    own.addEventListener('click', () => patch({ [`${prefix}ColorMode`]: 'custom' }));
    host.append(own);

    const box = el('div', 'palette');
    box.hidden = true;
    const bar = el('div', 'palette__bar');
    const stops = el('div', 'palette__stops');
    const inputs = ['One', 'Two', 'Three'].map((name) => {
      const label = el('label', 'palette__stop');
      const input = document.createElement('input');
      input.type = 'color';
      input.className = 'accent__input';
      label.append(input, el('span', '', name));
      stops.append(label);
      return input;
    });
    const surprise = el('button', 'button', 'Surprise me');
    surprise.type = 'button';
    stops.append(surprise);
    box.append(bar, stops);
    // After the colour choice and any hint that explains it.
    let after = host;
    while (after.nextElementSibling?.matches('p.panel__hint')) after = after.nextElementSibling;
    after.after(box);

    const read = () => inputs.map((input) => input.value);
    for (const input of inputs) {
      input.addEventListener('input', () => patch({ [`${prefix}Colors`]: read(), [`${prefix}ColorMode`]: 'custom' }));
    }
    surprise.addEventListener('click', () => patch({ [`${prefix}Colors`]: randomPalette().slice(0, 3), [`${prefix}ColorMode`]: 'custom' }));
    palettes.push({ prefix, box, bar, inputs, own });
  }

  /* -------------------------------------------------------------- hooks */

  const baseApply = features.apply.bind(features);
  features.apply = function (next) {
    baseApply(next);
    for (const host of idleHosts) markActive(host, next[host.id] || 'stay');
    for (const { host, key, fallback } of segmentHosts) markActive(host, next[key] ?? fallback);
    for (const { prefix, box, bar, inputs, own } of palettes) {
      const custom = next[`${prefix}ColorMode`] === 'custom';
      own.classList.toggle('is-active', custom);
      box.hidden = !custom;
      const colours = Array.isArray(next[`${prefix}Colors`]) ? next[`${prefix}Colors`] : [];
      inputs.forEach((input, i) => {
        if (colours[i] && document.activeElement !== input) input.value = colours[i];
      });
      if (colours.length) bar.style.background = `linear-gradient(90deg, ${colours.join(', ')})`;
    }
  };

  
  if (settings) applySettings(settings);
})();
