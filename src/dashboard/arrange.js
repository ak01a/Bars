'use strict';

/**
 * Widgets in full screen. Loaded after
 * profiles.js, once every widget card is in WIDGETS.
 *
 *  - Each widget that sits in a box (PulsePresets.PLACEABLE) gets a "Show in
 *    full screen" switch under its "Put it on the desktop" one.
 *  - The Full screen page gets "Bring my desktop widgets" and a picker of
 *    widgets to show there.
 */

(function () {
  const features = window.WeyvFeatures;
  const { PLACEABLE } = window.PulsePresets;
  const card = (prefix) => WIDGETS.find((widget) => widget.id === prefix);
  const labelOf = (prefix) => card(prefix)?.label || prefix;

  function toggle(id, title, hint) {
    const node = document.createElement('label');
    node.className = 'toggle';
    node.innerHTML = `<input type="checkbox" id="${id}" /><span class="toggle__track"></span><span class="toggle__text"><strong></strong><em></em></span>`;
    node.querySelector('strong').textContent = title;
    node.querySelector('em').textContent = hint;
    return node;
  }

  /** A section head like the Widgets home's shelves: title, short note, rule. */
  function heading(text, note) {
    const node = document.createElement('div');
    node.className = 'sect';
    const title = document.createElement('h2');
    title.className = 'sect__title';
    title.textContent = text;
    node.append(title);
    if (note) {
      const small = document.createElement('span');
      small.className = 'sect__note';
      small.textContent = note;
      node.append(small);
    }
    return node;
  }

  function hint(text) {
    const node = document.createElement('p');
    node.className = 'panel__hint';
    node.textContent = text;
    return node;
  }

  /* --------------------------------------------- on each widget's page */

  for (const prefix of PLACEABLE) {
    const enabled = $(`${prefix}Enabled`);
    const row = enabled?.closest('label.toggle');
    if (!row) continue;
    row.after(toggle(
      `${prefix}Stage`,
      'Show in full screen',
      'Floats over the full-screen visualizer while it is open, whether or not it is on the desktop. Drag it there to give it a spot of its own',
    ));
    toggles[`${prefix}Stage`] = bindToggle(`${prefix}Stage`, `${prefix}Stage`);
  }

  /* -------------------------------------------- on the Full screen page */

  const stagePanel = $('stage');
  const bring = document.createElement('div');
  bring.className = 'toggles';
  bring.append(toggle(
    'stageDesktopWidgets',
    'Bring my desktop widgets',
    'Every widget on your desktop comes along, at the same spot on the screen until you drag it somewhere else',
  ));
  const picks = document.createElement('div');
  picks.className = 'fspicks';
  picks.id = 'stageWidgetPicks';
  // Free widgets first, so what anyone can pick is at the top.
  const ordered = PLACEABLE.filter(card);
  for (const prefix of ordered) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'fspick';
    button.dataset.value = prefix;
    button.innerHTML = '<span class="fspick__check" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7" /></svg></span><span class="fspick__name"></span>';
    button.querySelector('.fspick__name').textContent = labelOf(prefix);
    button.addEventListener('click', () => patch({ [`${prefix}Stage`]: !settings?.[`${prefix}Stage`] }));
    picks.append(button);
  }
  const picksHead = document.createElement('p');
  picksHead.className = 'subhead';
  picksHead.textContent = 'Pick widgets to float over it, whether or not they are on the desktop';
  const footer = hint('Drag and resize them in full screen without moving them on the desktop.');
  footer.classList.add('panel__hint--after');
  const widgetsHead = heading('Widgets on top', '');
  const widgetsNote = document.createElement('span');
  widgetsNote.className = 'sect__note';
  widgetsHead.append(widgetsNote);
  stagePanel.append(
    widgetsHead,
    bring,
    picksHead,
    picks,
    footer,
  );
  toggles.stageDesktopWidgets = bindToggle('stageDesktopWidgets', 'stageDesktopWidgets');

  /* --------------------------------------------------------------- hooks */

  const baseApply = features.apply.bind(features);
  features.apply = function (next) {
    baseApply(next);
    let chosen = 0;
    for (const button of picks.children) {
      const on = !!next[`${button.dataset.value}Stage`];
      button.classList.toggle('is-active', on);
      // Widgets held back from this copy (UNRELEASED in main.js) aren't offered.
      button.hidden = unreleased(card(button.dataset.value));
      if (on && !button.hidden) chosen += 1;
    }
    widgetsNote.textContent = chosen ? `${chosen} picked` : 'None picked yet';
  };

  if (settings) applySettings(settings);
})();
