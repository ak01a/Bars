'use strict';

/**
 * Profiles → Share with friends: hand your layout to a friend as a code or a file, and put
 *
 *
 * after profiles.js.
 */

(function () {
  const features = window.WeyvFeatures;
  const code = $('shareCode');
  const status = $('shareStatus');
  const error = $('shareError');
  const card = $('shareCard');

  const labelFor = (key) => WIDGETS.find((widget) => widget.enabledKey === key)?.label || null;
  const labels = (keys) => keys.map(labelFor).filter(Boolean);

  function list(names) {
    if (names.length <= 1) return names.join('');
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  }

  /* ------------------------------------------------------------ your layout */

  function request() {
    return { name: $('shareName').value.trim() };
  }

  $('shareCopy').addEventListener('click', async () => {
    const result = await window.pulse.copyLayout(request());
    status.textContent = result?.ok
      ? 'Copied. Send it to a friend; they paste it under Profiles → Share with friends.'
      : result?.error || 'Couldn’t make a code.';
  });

  $('shareSave').addEventListener('click', async () => {
    const result = await window.pulse.saveLayoutFile(request());
    if (result?.canceled) return;
    status.textContent = result?.ok ? 'Saved. Send the file to a friend; double-clicking it opens it in Bars.' : result?.error || 'Couldn’t save it.';
  });

  /* -------------------------------------------------------- a friend's one */

  // The code the card below describes, so Apply uses exactly what was checked.
  let checked = null;
  let timer = null;

  async function check() {
    const text = code.value;
    checked = null;
    card.hidden = true;
    if (!text.trim()) {
      error.textContent = '';
      return;
    }
    const result = await window.pulse.previewLayout(text);
    if (text !== code.value) return; // typed over while it was checking
    if (!result?.ok) {
      error.textContent = result?.error || '';
      return;
    }
    error.textContent = '';
    checked = text;

    $('shareCardName').textContent = result.name;
    const on = labels(result.on);
    $('shareCardWidgets').textContent = on.length ? `Turns on ${list(on)}.` : 'No widgets on. It turns yours off.';
    $('shareKeepWrap').hidden = false;
    card.hidden = false;
  }

  code.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(check, 200);
  });

  function load(text) {
    code.value = text || '';
    check();
  }

  $('sharePaste').addEventListener('click', async () => load(await window.pulse.pasteText()));
  $('shareOpen').addEventListener('click', async () => {
    const result = await window.pulse.openLayoutFile();
    if (result?.ok) load(result.text);
    else if (result?.error) error.textContent = result.error;
  });

  // Drop a .weyvlayout on the page. Anything dropped elsewhere is ignored
  // rather than letting the window navigate to it.
  const drop = $('shareDrop');
  for (const name of ['dragover', 'drop']) document.addEventListener(name, (event) => event.preventDefault());
  drop.addEventListener('dragover', () => drop.classList.add('is-over'));
  drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
  drop.addEventListener('drop', async (event) => {
    drop.classList.remove('is-over');
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    if (file.size > 64 * 1024) {
      error.textContent = 'That file is too big to be a Bars layout.';
      return;
    }
    load(await file.text());
  });

  $('shareApply').addEventListener('click', async () => {
    if (!checked) return;
    const keep = $('shareKeep').checked;
    const result = await window.pulse.applyLayout(checked, { keep });
    if (!result?.ok) {
      error.textContent = result?.error || 'Couldn’t use that layout.';
      return;
    }
    card.hidden = true;
    code.value = '';
    checked = null;
    const parts = [`${result.name} is on your desktop.`];
    if (result.kept) parts.push('It’s saved in Profiles too.');
    $('shareDone').textContent = `${parts.join(' ')} Changed your mind? Your layout from before is kept.`;
    refreshUndo();
  });

  async function refreshUndo() {
    $('shareUndoWrap').hidden = !(await window.pulse.canUndoLayout());
  }

  $('shareUndo').addEventListener('click', async () => {
    const result = await window.pulse.undoLayout();
    $('shareDone').textContent = result?.ok ? 'Your old layout is back.' : result?.error || '';
    if (result?.ok) setTimeout(refreshUndo, 2500);
    else refreshUndo();
  });

  const baseShown = features.shown.bind(features);
  features.shown = function (id) {
    baseShown(id);
    if (id !== 'profiles') return;
    refreshUndo();
    // A file double-clicked in Explorer opened this page.
    window.pulse.pendingLayout().then((text) => {
      if (text) load(text);
    });
  };
})();
