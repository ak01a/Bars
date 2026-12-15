'use strict';

/**
 * The welcome tour and the What's new card.
 *
 * The first time Bars runs, the dashboard opens on a short tour of what it
 * can do. After an update, the first launch of the new version opens it on
 * What's new instead: the notes below for every version since the one the
 * user last saw. Either is marked seen (settings.seenVersion) when closed, and
 * both can be opened again from the System page.
 *
 * main.js opens the dashboard on startup whenever seenVersion isn't the
 * running version; app:info's firstRun says the settings file is brand new.
 *
 * NOTES: newest first. An item with `widget` (a card id) is left out while
 * that widget is held back (UNRELEASED in main.js), so a release can't
 * announce something that isn't in it. `show` is the panel its button opens.
 */
(function () {
  const NOTES = [
    {
      version: '1.1.27',
      items: [
        {
          title: 'Lyrics without the internet',
          text: 'Lyrics are now saved on your PC the first time a song plays, so they still show when your connection drops. You can also point Bars at a folder of .lrc files, like the ones LRCGET downloads.',
          show: 'lyrics',
          widget: 'lyrics',
        },
        {
          title: 'Cymatics',
          text: 'A new visualizer: sand on a vibrating plate that draws patterns from the music, changing with the notes or on the beat.',
          show: 'cymatics',
          widget: 'cymatics',
        },
        {
          title: 'Turn and flip any widget',
          text: 'Fine-tune on every widget now has Angle and Flip, so a record or a card can sit at any angle or face the other way.',
          show: 'vinyl',
        },
        {
          title: 'Steps aside for games',
          text: 'With Pause when gaming on, widgets that stay on top move out of the way, the screen glow and cursor trail hide, and audio capture stops until you finish playing.',
          show: 'system',
        },
        {
          title: 'Halo preview fixed',
          text: 'The Visualizer page preview now looks the same as the Halo style on your desktop.',
          show: 'visualizer',
        },
      ],
    },
    {
      version: '1.1.26',
      items: [
        {
          title: 'Right-click to paste',
          text: 'Text boxes now have a right-click menu with Cut, Copy and Paste, so you can paste text without Ctrl+V.',
          show: 'system',
        },
      ],
    },
    {
      version: '1.1.25',
      items: [
        {
          title: 'Now playing buttons work when locked',
          text: 'Lock the card and previous, play/pause and next still take clicks, while the rest of it lets them through to your desktop. It also keeps the last song up when the music stops.',
          show: 'player',
          widget: 'player',
        },
        {
          title: 'Move and slow down the Vinyl and CD',
          text: 'Put them at the left, right, top or bottom of their box. The record goes down to 16⅔ rpm, and the CD spins slow, fast or not at all.',
          show: 'vinyl',
          widget: 'vinyl',
        },
        {
          title: 'Starfield and Constellations hit harder',
          text: 'Choose how hard each beat lands, and Starfield sends a ring out on every kick.',
          show: 'starwarp',
          widget: 'starwarp',
        },
        {
          title: 'Fixes',
          text: 'Covers from YouTube Music Desktop and other players now show on every widget, not only in full screen, and the album colours follow. Less flicker alongside Wallpaper Engine.',
        },
      ],
    },
    {
      version: '1.1.24',
      items: [
        {
          title: 'Listen to just one app',
          text: 'Leave Discord or a game out of the visualizers, or have them follow Spotify alone. Pick the app on the Audio page.',
          show: 'audio',
        },
        {
          title: 'Fine-tune every widget',
          text: 'How hard it moves to the music, how see-through it is, and whether it fades or hides when the music stops. Reset look puts it back how it came.',
          show: 'widgets',
        },
        {
          title: 'Four new widgets',
          text: 'Starfield warp, Hex pulse, Glitch box and Constellations, under Visualizers.',
          show: 'widgets',
          widget: 'starwarp',
        },
        {
          title: 'Draw your own honeycomb',
          text: 'Hex pulse has a pattern editor: paint the cells, mirror them, and choose which ones follow the bass, the mids or the highs.',
          show: 'hexpulse',
          widget: 'hexpulse',
        },
        {
          title: 'Now playing, text only',
          text: 'A free widget with just the song and the artist, straight on the wallpaper.',
          show: 'nowtext',
          widget: 'nowtext',
        },
        {
          title: 'Six new Screen glow styles',
          text: 'Prism pulse, Shockwave, Flash, Lightning, Peaks and Tide. Your own colours now take three, and no stray red sneaks in.',
          show: 'glow',
          widget: 'glow',
        },
        {
          title: 'A new Full screen page',
          text: 'A live preview of exactly what you will get, with the shortcuts beside it.',
          show: 'stage',
        },
        {
          title: 'Profiles you can see, and share',
          text: 'Each profile shows a little map of your desktop. Share your layout as a code or a .weyvlayout file a friend can open, from the same page.',
          show: 'profiles',
        },
        {
          title: 'Lighter and steadier',
          text: 'Widgets share one process and use well under half the memory, and the visualizers recover on their own if the audio stops.',
        },
      ],
    },
    {
      version: '1.1.23',
      items: [
        { title: 'Widgets stay above Environments', text: 'And always-on-top widgets stay on top.' },
      ],
    },
    {
      version: '1.1.22',
      items: [
        { title: 'No more black-box flicker', text: 'See-through widgets no longer flash a dark box, and Waves is smoother and lighter.' },
      ],
    },
  ];

  const ICONS = {
    widgets: '<rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2" /><rect x="13" y="3.5" width="7.5" height="7.5" rx="2" /><rect x="3.5" y="13" width="7.5" height="7.5" rx="2" /><rect x="13" y="13" width="7.5" height="7.5" rx="2" />',
    audio: '<path d="M4 9v6h4l5 4V5L8 9H4z" /><path d="M17 8a5 5 0 0 1 0 8" />',
    stage: '<path d="M3.5 9V5.5a2 2 0 0 1 2-2H9M15 3.5h3.5a2 2 0 0 1 2 2V9M20.5 15v3.5a2 2 0 0 1-2 2H15M9 20.5H5.5a2 2 0 0 1-2-2V15" /><circle cx="12" cy="12" r="2.6" />',
    share: '<circle cx="6" cy="12" r="2.6" /><circle cx="18" cy="5.5" r="2.6" /><circle cx="18" cy="18.5" r="2.6" /><path d="M8.3 10.8l7.4-4M8.3 13.2l7.4 4" />',
    tray: '<rect x="3" y="15" width="18" height="5.5" rx="1.6" /><circle cx="17" cy="17.75" r="1" /><path d="M12 3.5v8M8.5 8.5L12 12l3.5-3.5" />',
  };

  // The tour. `visual` is a live honeycomb ('live') or one of ICONS.
  const SLIDES = [
    {
      visual: 'live',
      title: 'Welcome to Bars',
      text: 'Your music, alive on your desktop. Bars’s widgets sit on your wallpaper, behind every window, and move with whatever is playing.',
    },
    {
      visual: 'widgets',
      title: 'Pick what goes on your desktop',
      text: 'Open a widget on the Widgets page and switch it on. Drag it anywhere, resize it from the corner, and lock it when it’s right, so clicks go through to your icons.',
      show: 'widgets',
      showLabel: 'Open Widgets',
    },
    {
      visual: 'audio',
      title: 'It listens to what you play',
      text: 'Spotify, a browser tab, a game: Bars follows your speakers or headset, never your microphone. Want only Spotify, or everything except Discord? Pick one app on the Audio page.',
      show: 'audio',
      showLabel: 'Open Audio',
    },
    {
      visual: 'stage',
      title: 'Go full screen',
      text: 'Press <kbd>Ctrl+Alt+F</kbd> to turn the whole screen into a stage for the song. <kbd>Ctrl+Alt+M</kbd> hides or shows the visualizer.',
      show: 'stage',
      showLabel: 'Open Full screen',
    },
    {
      visual: 'share',
      title: 'Save it, share it',
      text: 'Profiles keep whole layouts and can switch on their own for a game or a time of day. A code from the same page turns your desktop into something a friend can open.',
      show: 'share',
      showLabel: 'Open Profiles',
    },
    {
      visual: 'tray',
      title: 'It keeps running in the tray',
      text: 'Closing this window leaves your widgets on the desktop. Click the Bars icon in the tray to come back here.',
    },
  ];

  /* ------------------------------------------------------------ versions */

  const parse = (v) => String(v || '').split(/[-+]/)[0].split('.').map((n) => Number(n) || 0);
  function compare(a, b) {
    const x = parse(a);
    const y = parse(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
    }
    return 0;
  }

  /** The notes between what was seen and what's running; just this version's when nothing was recorded. */
  function notesSince(seen, current) {
    const held = new Set(info.unreleased || []);
    return NOTES
      .filter((note) => (seen ? compare(note.version, seen) > 0 : compare(note.version, current) === 0) && compare(note.version, current) <= 0)
      .map((note) => ({ ...note, items: note.items.filter((item) => !item.widget || !held.has(item.widget)) }))
      .filter((note) => note.items.length);
  }

  /* -------------------------------------------------------------- markup */

  const root = document.createElement('div');
  root.className = 'tour';
  root.id = 'tour';
  root.hidden = true;
  root.innerHTML = `
    <div class="tour__scrim" data-tour-close></div>
    <div class="tour__card" role="dialog" aria-modal="true" aria-labelledby="tourTitle">
      <button type="button" class="tour__x" data-tour-close aria-label="Close">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
      <div class="tour__body" id="tourBody"></div>
      <div class="tour__foot" id="tourFoot"></div>
    </div>`;
  document.body.append(root);

  const body = root.querySelector('#tourBody');
  const foot = root.querySelector('#tourFoot');
  let mode = null; // 'tour' | 'news'
  let slide = 0;
  let live = null;
  let raf = 0;

  function button(label, className, onClick) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `button ${className || ''}`.trim();
    el.textContent = label;
    el.addEventListener('click', onClick);
    return el;
  }

  function icon(name) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  }

  /* ---------------------------------------------------------------- tour */

  function renderSlide() {
    stopLive();
    const s = SLIDES[slide];
    body.innerHTML = `
      <div class="tour__visual">${s.visual === 'live' ? '<canvas id="tourLive"></canvas>' : `<div class="tour__icon">${icon(s.visual)}</div>`}</div>
      <p class="tour__step">${slide + 1} of ${SLIDES.length}</p>
      <h2 class="tour__title" id="tourTitle"></h2>
      <p class="tour__text">${s.text}</p>`;
    body.querySelector('#tourTitle').textContent = s.title;
    if (s.visual === 'live') startLive(body.querySelector('#tourLive'));

    foot.textContent = '';
    const dots = document.createElement('div');
    dots.className = 'tour__dots';
    SLIDES.forEach((_, i) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'tour__dot' + (i === slide ? ' is-active' : '');
      dot.setAttribute('aria-label', `Step ${i + 1}`);
      dot.addEventListener('click', () => { slide = i; renderSlide(); });
      dots.append(dot);
    });
    foot.append(dots);

    const actions = document.createElement('div');
    actions.className = 'tour__actions';
    if (s.show) actions.append(button(s.showLabel, '', () => close(s.show)));
    if (slide > 0) actions.append(button('Back', '', () => { slide -= 1; renderSlide(); }));
    const last = slide === SLIDES.length - 1;
    actions.append(button(last ? 'Get started' : 'Next', 'button--primary', () => {
      if (last) close('widgets');
      else { slide += 1; renderSlide(); }
    }));
    foot.append(actions);
    foot.querySelector('.button--primary')?.focus();
  }

  /** The first slide's honeycomb, moving with whatever the dashboard hears. */
  function startLive(canvas) {
    if (!window.WeyvLab || !canvas) return;
    try {
      live = window.WeyvLab.create('hexpulse', canvas);
    } catch {
      live = null;
      return;
    }
    const look = { hexpulseSize: 'medium', hexpulseFrom: 'centre', hexpulseGrid: true };
    const theme = { stops: ['#8a1cf8', '#2b7cff', '#00e9fb'] };
    let last = performance.now();
    const tick = (now) => {
      const step = Math.min(4, (now - last) / (1000 / 60));
      last = now;
      const f = typeof frame !== 'undefined' ? frame : {};
      live?.draw(
        { bass: f.bass || 0, mid: f.mid || 0, treble: f.treble || 0, level: f.level || 0, beat: f.beat || 0, bands: f.bands, time: now / 1000, step },
        look,
        theme,
        { preview: true, dprCap: 2 },
      );
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  function stopLive() {
    cancelAnimationFrame(raf);
    live = null;
  }

  /* ---------------------------------------------------------- What's new */

  function renderNews(notes) {
    stopLive();
    const newest = notes[0];
    body.innerHTML = `
      <p class="tour__step">What’s new</p>
      <h2 class="tour__title" id="tourTitle"></h2>
      <div class="tour__news" id="tourNews"></div>`;
    body.querySelector('#tourTitle').textContent = `Bars ${newest.version}`;
    const list = body.querySelector('#tourNews');
    for (const note of notes) {
      if (notes.length > 1) {
        const head = document.createElement('p');
        head.className = 'tour__version';
        head.textContent = note.version;
        list.append(head);
      }
      for (const item of note.items) {
        const row = document.createElement('div');
        row.className = 'tour__item';
        const text = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = item.title;
        const detail = document.createElement('span');
        detail.textContent = item.text;
        text.append(title, detail);
        row.append(text);
        if (item.show && document.getElementById(item.show)) {
          const go = document.createElement('button');
          go.type = 'button';
          go.className = 'tour__show';
          go.textContent = 'Show me';
          go.addEventListener('click', () => close(item.show));
          row.append(go);
        }
        list.append(row);
      }
    }

    foot.textContent = '';
    const actions = document.createElement('div');
    actions.className = 'tour__actions tour__actions--full';
    actions.append(button('Take the tour', '', () => openTour()));
    actions.append(button('Got it', 'button--primary', () => close()));
    foot.append(actions);
    foot.querySelector('.button--primary')?.focus();
  }

  /* ----------------------------------------------------------- open/close */

  function show(nextMode) {
    mode = nextMode;
    root.hidden = false;
    root.classList.toggle('tour--news', mode === 'news');
    requestAnimationFrame(() => root.classList.add('is-open'));
  }

  function openTour() {
    slide = 0;
    show('tour');
    renderSlide();
  }

  function openNews(notes) {
    const list = notes && notes.length ? notes : NOTES.slice(0, 1);
    show('news');
    renderNews(list);
  }

  /** Close, remember this version as seen, and optionally go to a page. */
  function close(page) {
    if (root.hidden) return;
    stopLive();
    root.classList.remove('is-open');
    root.hidden = true;
    mode = null;
    if (info.version && settings?.seenVersion !== info.version) window.pulse.setSettings({ seenVersion: info.version });
    if (page) showPanel(page);
  }

  root.addEventListener('click', (event) => {
    if (event.target.closest('[data-tour-close]')) close();
  });
  document.addEventListener('keydown', (event) => {
    if (root.hidden) return;
    if (event.key === 'Escape') close();
    else if (mode === 'tour' && event.key === 'ArrowRight' && slide < SLIDES.length - 1) { slide += 1; renderSlide(); }
    else if (mode === 'tour' && event.key === 'ArrowLeft' && slide > 0) { slide -= 1; renderSlide(); }
  });

  // System page: both again, whenever.
  const about = document.getElementById('version')?.closest('.facts');
  if (about) {
    const row = document.createElement('div');
    row.className = 'row';
    row.append(button('What’s new', '', () => openNews(notesSince(null, info.version).length ? notesSince(null, info.version) : null)));
    row.append(button('Take the tour', '', () => openTour()));
    about.after(row);
  }

  /* ------------------------------------------------------------- on open */

  // Wait for dashboard.js to have the app's info and the settings.
  const ready = setInterval(() => {
    if (!info.version || !settings) return;
    clearInterval(ready);
    if (settings.seenVersion === info.version) return;
    if (info.firstRun || (!settings.seenVersion && info.firstRun !== false)) {
      openTour();
      return;
    }
    const notes = notesSince(settings.seenVersion, info.version);
    if (notes.length) openNews(notes);
    // Nothing written for this version: just remember it, quietly.
    else window.pulse.setSettings({ seenVersion: info.version });
  }, 100);

  window.WeyvWelcome = { openTour, openNews: () => openNews(null) };
})();
