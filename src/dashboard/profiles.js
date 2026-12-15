'use strict';

/**
 * The Profiles page: saved layouts, and when each one switches on by itself.
 * The profiles are part of the settings (`profiles`, `profileActive`,
 * `profileAuto`), kept and applied by src/main/profiles.js; this only shows
 * them and asks for changes. Loaded after more.js.
 */

(function () {
  const features = window.WeyvFeatures;
  const list = $('profileList');
  const status = $('profileStatus');

  toggles.profileAuto = bindToggle('profileAuto', 'profileAuto');

  function say(text) {
    status.textContent = text || '';
  }

  /** Run a request to the main process and show why it didn't work, if it didn't. */
  async function ask(request) {
    const result = await request;
    say(result && !result.ok ? result.error : '');
    return result;
  }

  async function saveNew() {
    const input = $('profileName');
    const result = await ask(window.pulse.saveProfile(input.value));
    if (result?.ok) input.value = '';
  }
  $('profileSave').addEventListener('click', saveNew);
  $('profileName').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') saveNew();
  });

  /* ------------------------------------------------------------- maps */

  const { PLACEABLE } = window.PulsePresets;
  const num = (value) => typeof value === 'number' && Number.isFinite(value);

  /** Every screen's place on the desktop; this one alone until the app says. */
  function screens() {
    const list = Array.isArray(info.screens) && info.screens.length ? info.screens : null;
    return list || [{ x: 0, y: 0, width: window.screen.width || 1920, height: window.screen.height || 1080 }];
  }

  /** The widgets a layout puts on the desktop, each with its box in desktop pixels. */
  function placed(values) {
    const out = [];
    if (values.visualizerEnabled && num(values.x) && num(values.y)) {
      const preset = info.sizes?.[values.size];
      const size = values.size === 'custom'
        ? { width: values.customWidth, height: values.customHeight }
        : values.size === 'banner'
          ? { width: screens()[0].width, height: 220 }
          : preset || { width: 380, height: 380 };
      out.push({ id: 'visualizer', label: 'Visualizer', x: values.x, y: values.y, width: size.width, height: size.height });
    }
    for (const prefix of PLACEABLE) {
      const widget = WIDGETS.find((entry) => entry.id === prefix);
      if (!widget || unreleased(widget) || !values[`${prefix}Enabled`]) continue;
      const box = ['X', 'Y', 'Width', 'Height'].map((key) => values[prefix + key]);
      if (!box.every(num)) continue;
      out.push({ id: prefix, label: widget.label, x: box[0], y: box[1], width: box[2], height: box[3] });
    }
    return out;
  }

  /** Scenes that fill the wallpaper rather than sit in a box (Waves, Environments…). */
  function scenes(values) {
    return WIDGETS.filter((widget) => widget.enabledKey && widget.id !== 'visualizer' && !PLACEABLE.includes(widget.id)
      && !unreleased(widget) && values[widget.enabledKey]).map((widget) => widget.label);
  }

  /**
   * A small picture of a layout: the screens as they are arranged, tinted
   * with the layout's colours, and each widget as a box where it sits.
   */
  function deskMap(values, { labels = false, height: tall = 104 } = {}) {
    const list = screens();
    const left = Math.min(...list.map((d) => d.x));
    const top = Math.min(...list.map((d) => d.y));
    const width = Math.max(...list.map((d) => d.x + d.width)) - left;
    const height = Math.max(...list.map((d) => d.y + d.height)) - top;
    const pct = (value, of) => `${((value / of) * 100).toFixed(2)}%`;

    const map = document.createElement('div');
    map.className = 'deskmap';
    // A set height and the screens' own shape; the frame centres it.
    map.style.height = `${tall}px`;
    map.style.width = `${Math.round((tall * width) / height)}px`;
    let theme = null;
    try {
      theme = values.theme === 'art' ? THEMES[0] : themeById(values.theme, values.accent);
    } catch {
      theme = null;
    }
    const stops = theme?.stops || ['#8a1cf8', '#2b7cff', '#00e9fb'];
    map.style.setProperty('--map-a', stops[0]);
    map.style.setProperty('--map-b', stops[stops.length - 1]);

    for (const display of list) {
      const node = document.createElement('div');
      node.className = 'deskmap__screen';
      node.style.left = pct(display.x - left, width);
      node.style.top = pct(display.y - top, height);
      node.style.width = pct(display.width, width);
      node.style.height = pct(display.height, height);
      map.append(node);
    }

    const boxes = placed(values);
    boxes.forEach((box, index) => {
      const node = document.createElement('div');
      node.className = 'deskmap__widget';
      if (box.id === 'visualizer') node.classList.add('is-main');
      node.style.left = pct(box.x - left, width);
      node.style.top = pct(box.y - top, height);
      node.style.width = pct(Math.max(box.width, width * 0.012), width);
      node.style.height = pct(Math.max(box.height, height * 0.02), height);
      node.style.setProperty('--tint', stops[index % stops.length]);
      node.title = box.label;
      if (labels) node.textContent = box.label;
      map.append(node);
    });

    const extra = scenes(values);
    if (extra.length) {
      const chip = document.createElement('span');
      chip.className = 'deskmap__scene';
      chip.textContent = extra.length === 1 ? extra[0] : `${extra[0]} +${extra.length - 1}`;
      chip.title = `On the wallpaper: ${extra.join(', ')}`;
      map.append(chip);
    }
    if (!boxes.length && !extra.length) {
      const none = document.createElement('span');
      none.className = 'deskmap__empty';
      none.textContent = 'No widgets on';
      map.append(none);
    }
    const frame = document.createElement('div');
    frame.className = 'deskmap-frame';
    frame.append(map);
    return frame;
  }

  /** The key a map depends on, so it is only rebuilt when the picture changes. */
  function mapKey(values) {
    return JSON.stringify([screens(), placed(values), scenes(values), values.theme, values.accent]);
  }

  /** "Your desktop now", beside the save box. */
  let nowKey = '';
  function renderNow(next) {
    const key = mapKey(next);
    if (key === nowKey) return;
    nowKey = key;
    $('profileNowMap').replaceChildren(deskMap(next, { labels: true, height: 150 }));
    const count = placed(next).length + scenes(next).length;
    $('profileNowCount').textContent = count ? ` · ${count} widget${count === 1 ? '' : 's'}` : '';
  }

  /** Before any profile is saved: what profiles are, in three pictures. */
  function howTo() {
    const steps = [
      {
        title: 'Set up your desktop',
        text: 'Turn on the widgets you want and drag them where you like.',
        icon: '<rect x="3" y="4.5" width="18" height="12" rx="2" /><rect x="5.5" y="7" width="5" height="4" rx="1" /><rect x="13" y="11" width="5.5" height="3" rx="1" /><path d="M9 20h6" />',
      },
      {
        title: 'Save it with a name',
        text: 'Type a name above, like Work or Gaming, and press Save profile.',
        icon: '<path d="M6.5 3.5h11a1 1 0 0 1 1 1v16l-6.5-4-6.5 4v-16a1 1 0 0 1 1-1z" /><path d="M12 7.5v5M9.5 10h5" />',
      },
      {
        title: 'Switch any time',
        text: 'From here or the tray icon, or let it switch on at a time or when a game opens.',
        icon: '<path d="M4 8h13l-3.5-3.5M20 16H7l3.5 3.5" />',
      },
    ];
    const wrap = document.createElement('div');
    wrap.className = 'howto';
    steps.forEach((step, index) => {
      const node = document.createElement('div');
      node.className = 'howto__step';
      node.innerHTML = `<span class="howto__icon"><svg viewBox="0 0 24 24" aria-hidden="true">${step.icon}</svg><b>${index + 1}</b></span><strong></strong><span class="howto__text"></span>`;
      node.querySelector('strong').textContent = step.title;
      node.querySelector('.howto__text').textContent = step.text;
      wrap.append(node);
    });
    return wrap;
  }

  /** "Visualizer, Clock and 3 more", from the widgets a profile turns on. */
  function summary(profile) {
    const on = WIDGETS.filter((widget) => widget.enabledKey && profile.values?.[widget.enabledKey]).map((widget) => widget.label);
    if (!on.length) return 'No widgets on';
    const shown = on.slice(0, 4).join(', ');
    return on.length > 4 ? `${shown} and ${on.length - 4} more` : shown;
  }

  function button(label, className) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = className ? `button ${className}` : 'button';
    node.textContent = label;
    return node;
  }

  const ICONS = {
    share: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="12" r="2.6" /><circle cx="18" cy="5.5" r="2.6" /><circle cx="18" cy="18.5" r="2.6" /><path d="M8.3 10.8l7.4-4M8.3 13.2l7.4 4" /></svg>',
    remove: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5" /></svg>',
  };

  /** A small icon button in a card's corner, with its name as the tooltip. */
  function iconButton(icon, title) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'profile__icon';
    node.title = title;
    node.setAttribute('aria-label', title);
    node.innerHTML = ICONS[icon];
    return node;
  }

  function field(label, input) {
    const wrap = document.createElement('label');
    wrap.className = 'textfield profile__field';
    const text = document.createElement('span');
    text.textContent = label;
    wrap.append(text, input);
    return wrap;
  }

  function card(profile, active) {
    const node = document.createElement('div');
    node.className = 'profile';
    node.classList.toggle('is-active', active);

    const head = document.createElement('div');
    head.className = 'profile__head';
    const name = document.createElement('input');
    name.type = 'text';
    name.className = 'profile__name';
    name.value = profile.name;
    name.maxLength = 40;
    name.spellcheck = false;
    name.title = 'Rename';
    name.addEventListener('change', () => ask(window.pulse.updateProfile(profile.id, { name: name.value })));
    name.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') name.blur();
    });
    const badge = document.createElement('span');
    badge.className = 'profile__badge';
    badge.textContent = 'On now';
    badge.hidden = !active;
    // A share code for this profile, to paste to a friend (see share.js).
    const share = iconButton('share', 'Copy a share code for this profile');
    share.addEventListener('click', async () => {
      const result = await ask(window.pulse.copyLayout({ profileId: profile.id }));
      if (result?.ok) say(`Copied a share code for ${profile.name}. A friend pastes it under Profiles → Share with friends.`);
    });
    // Two clicks to delete, since there is no way back.
    const remove = iconButton('remove', 'Delete');
    remove.classList.add('profile__icon--danger');
    let armed = null;
    remove.addEventListener('click', () => {
      if (armed) {
        clearTimeout(armed);
        ask(window.pulse.deleteProfile(profile.id));
        return;
      }
      remove.classList.add('is-armed');
      remove.textContent = 'Delete?';
      armed = setTimeout(() => {
        armed = null;
        remove.classList.remove('is-armed');
        remove.innerHTML = ICONS.remove;
      }, 3000);
    });
    head.append(name, share, remove);

    const meta = document.createElement('p');
    meta.className = 'profile__meta';
    meta.textContent = summary(profile);

    const rules = document.createElement('div');
    rules.className = 'profile__rules';
    const time = document.createElement('input');
    time.type = 'time';
    time.value = profile.time || '';
    time.addEventListener('change', () => ask(window.pulse.updateProfile(profile.id, { time: time.value })));
    const app = document.createElement('input');
    app.type = 'text';
    app.value = profile.app || '';
    app.placeholder = 'Pick an open app, or type its .exe';
    app.setAttribute('list', 'profileApps');
    app.spellcheck = false;
    app.autocomplete = 'off';
    app.addEventListener('change', () => ask(window.pulse.updateProfile(profile.id, { app: app.value })));
    app.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') app.blur();
    });
    rules.append(field('Switches on at', time), field('Or while this app is open', app));

    const actions = document.createElement('div');
    actions.className = 'profile__actions';
    const apply = button(active ? 'Apply again' : 'Switch to it', active ? '' : 'button--primary');
    apply.addEventListener('click', () => ask(window.pulse.applyProfile(profile.id)));
    const update = button('Update from desktop', 'button--quiet');
    update.title = 'Save the layout on your desktop now over this profile';
    update.addEventListener('click', async () => {
      const result = await ask(window.pulse.updateProfile(profile.id, { capture: true }));
      if (result?.ok) say(`${profile.name} now holds the layout on your desktop.`);
    });
    actions.append(apply, update);

    const map = deskMap(profile.values || {});
    map.classList.add('profile__map');
    // On the picture, so a long name keeps the whole line.
    map.append(badge);
    // Clicking the picture switches to it, like the button.
    map.title = active ? `${profile.name} is on now` : `Switch to ${profile.name}`;
    map.addEventListener('click', () => ask(window.pulse.applyProfile(profile.id)));

    node.append(map, head, meta, rules, actions);
    return node;
  }

  let shown = '';

  function render(next) {
    // A time and an app only mean something while profiles switch on their own.
    list.classList.toggle('is-manual', !next.profileAuto);
    const profiles = Array.isArray(next.profiles) ? next.profiles : [];
    const active = profiles.find((p) => p.id === next.profileActive);
    $('profileCount').textContent = profiles.length
      ? `${profiles.length} saved${active ? ` · ${active.name} on now` : ''}`
      : 'None saved yet';
    // Only what the cards show, so a slider elsewhere doesn't rebuild them
    // (and nothing is rebuilt under someone typing a name).
    renderNow(next);
    const key = JSON.stringify([next.profileActive, profiles.map((p) => [p.id, p.name, p.time, p.app, mapKey(p.values || {})])]);
    if (key === shown) return;
    if (list.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
    shown = key;
    if (!profiles.length) {
      list.replaceChildren(howTo());
      return;
    }
    list.replaceChildren(...profiles.map((profile) => card(profile, profile.id === next.profileActive)));
  }

  // Leaving a field can be what a skipped rebuild was waiting for.
  list.addEventListener('focusout', () => setTimeout(() => settings && render(settings), 0));

  async function loadApps() {
    const names = await window.pulse.listApps();
    const host = $('profileApps');
    host.textContent = '';
    for (const name of Array.isArray(names) ? names : []) {
      const option = document.createElement('option');
      option.value = name;
      host.append(option);
    }
  }

  const baseApply = features.apply.bind(features);
  const baseShown = features.shown.bind(features);

  features.apply = function (next) {
    baseApply(next);
    render(next);
  };
  features.shown = function (id) {
    baseShown(id);
    if (id === 'profiles') loadApps();
  };

  if (settings) render(settings);
  // Repaint once the app has said where the screens are.
  window.pulse.getAppInfo().then((next) => {
    info.screens = next?.screens;
    shown = '';
    nowKey = '';
    if (settings) render(settings);
  }).catch(() => {});
})();
