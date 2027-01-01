/* ==========================================================================
   FLAPTAP IMMERSE
   The full-screen studio layout. The player, controls and transcript are the
   studio's own elements; this module only arranges them, so switching layouts
   never reloads the video.

   The transcript is a window the learner owns:
     window  free on the picture, any size, any place
     beside  docked next to the picture, nothing overlaps
     line    a small window with only the sentence being spoken
     icon    a round button that brings it back
   ========================================================================== */

(function () {
  'use strict';

  const STORAGE_KEY = 'flaptap_immerse';
  /** The name these settings had before the layout was called Immerse. */
  const OLD_STORAGE_KEY = 'flaptap_cinema';
  const IDLE_MS = 2600;
  const EDGE = 12;
  const BUBBLE = 52;
  const CHOICES = {
    panel: { label: 'Transcript', values: { window: 'Window', beside: 'Beside', line: 'One line', icon: 'Icon' } },
    captions: { label: 'Caption', values: { line: 'One line', stack: 'Stacked', off: 'Off' } },
    place: { label: 'Position', values: { over: 'On video', below: 'Below video' } },
    size: { label: 'Text size', values: { s: 'Small', m: 'Medium', l: 'Large' } },
    picture: { label: 'Picture', values: { fit: 'Fit', fill: 'Fill' } },
  };
  // A phone on its side has no room for a window over the picture.
  const DEFAULTS = { panel: window.innerHeight <= 550 ? 'icon' : 'window', captions: 'line', place: 'over', size: 'm', picture: 'fit', side: 'right', translation: false };
  const MIN = { window: { w: 280, h: 200 }, beside: { w: 300, h: 200 }, line: { w: 260, h: 0 }, icon: { w: BUBBLE, h: BUBBLE } };

  const prefs = loadPrefs();
  let workspace = null;
  let idleTimer = null;
  /** Unknown until the first look: the page can already be dark from the early script in studio.html. */
  let entered = null;
  let layoutBefore = 'watch';
  let lastOpenPanel = prefs.panel === 'icon' ? 'window' : prefs.panel;

  const el = (id) => document.getElementById(id);
  const isActive = () => document.documentElement.hasAttribute('data-immerse');
  /** The caption would give the answers away, and the questions need the whole window. */
  const inTest = () => document.querySelector('.studio-canvas').dataset.activeMode === 'test';
  const captions = () => (inTest() ? 'off' : prefs.captions);

  function loadPrefs() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || localStorage.getItem(OLD_STORAGE_KEY) || '{}') || {};
    } catch {}
    saved.panel = { over: 'window', hidden: 'icon' }[saved.panel] || saved.panel;
    const valid = Object.entries(saved).filter(([key, value]) => key === 'translation' || key === 'side' || key === 'rects' || CHOICES[key]?.values[value]);
    return { ...DEFAULTS, rects: {}, ...Object.fromEntries(valid) };
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {}
  }

  function setPref(key, value) {
    if (key === 'panel' && value !== 'icon') lastOpenPanel = value;
    prefs[key] = value;
    save();
    apply();
  }

  /* ---- The transcript window ---- */

  const cssPx = (name) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;

  function bounds() {
    return { left: EDGE, top: prefs.panel === 'beside' ? cssPx('--cine-top') : EDGE, right: innerWidth - EDGE, bottom: innerHeight - EDGE };
  }

  function defaultRect(kind) {
    const w = Math.round(Math.max(320, Math.min(440, innerWidth * 0.28)));
    const top = cssPx('--cine-top');
    const bottom = innerHeight - cssPx('--cine-bar');
    if (kind === 'line') return { w: 420, h: 150, x: innerWidth - 420 - 24, y: top + 8 };
    if (kind === 'icon') return { w: BUBBLE, h: BUBBLE, x: innerWidth - BUBBLE - 20, y: top + 8 };
    return { w, h: bottom - top - 12, x: innerWidth - w - 16, y: top + 4 };
  }

  function readRect() {
    const kind = prefs.panel;
    const box = bounds();
    if (kind === 'beside') {
      const w = Math.min(prefs.rects.beside?.w || defaultRect('beside').w, innerWidth * 0.6);
      return { w, h: box.bottom - box.top, x: prefs.side === 'right' ? box.right - w : box.left, y: box.top };
    }
    const rect = window.FlaptapFloatingWindow.fit(prefs.rects[kind] || defaultRect(kind), box, MIN[kind]);
    // The one-line window is as tall as its sentence.
    if (kind === 'line') rect.h = el('cine-frame').offsetHeight || rect.h;
    return rect;
  }

  function writeRect(rect) {
    const dragged = prefs.panel === 'beside' && rect.h !== bounds().bottom - bounds().top;
    if (dragged) return;
    ['x', 'y', 'w', 'h'].forEach((key) => workspace.style.setProperty(`--cw-${key}`, `${Math.round(rect[key])}px`));
    placeCaption(rect);
  }

  function commitRect(rect) {
    if (prefs.panel === 'beside') {
      prefs.rects.beside = { w: Math.round(rect.w) };
      prefs.side = rect.x + rect.w / 2 > innerWidth / 2 ? 'right' : 'left';
    } else {
      prefs.rects[prefs.panel] = rect;
    }
    save();
    apply();
  }

  /** The caption keeps to the free part of the picture when the window leaves enough of it. */
  function placeCaption(rect) {
    const onRight = rect.x + rect.w / 2 > innerWidth / 2;
    const halfPicture = prefs.picture === 'fill' ? innerWidth / 2 : (innerHeight * window.FlaptapPlayer.ratio()) / 2;
    const besidePicture = onRight ? rect.x >= innerWidth / 2 + halfPicture : rect.x + rect.w <= innerWidth / 2 - halfPicture;
    const covers = prefs.panel === 'beside' || (prefs.panel === 'window' && !besidePicture && rect.y + rect.h > innerHeight - cssPx('--cine-bar') - 120);
    const left = covers && !onRight ? rect.x + rect.w : 0;
    const right = covers && onRight ? innerWidth - rect.x : 0;
    const roomy = innerWidth - left - right > 300;
    workspace.style.setProperty('--cap-left', `${roomy ? left : 0}px`);
    workspace.style.setProperty('--cap-right', `${roomy ? right : 0}px`);
  }

  const PANEL_TITLES = { window: 'Transcript', beside: 'Transcript', line: 'Now', icon: '' };

  function renderFrame() {
    const kind = prefs.panel;
    const action = (panel, icon, label) =>
      `<button type="button" class="cf-btn" data-cine-key="panel" data-cine-value="${panel}" title="${label}" aria-label="${label}">${window.FlaptapIcon(icon)}</button>`;
    el('cf-title').textContent = inTest() && kind !== 'icon' ? 'Test' : PANEL_TITLES[kind];
    el('cf-actions').innerHTML = [
      inTest() ? '' : kind === 'line' ? action('window', 'window-grow', 'Show all lines') : action('line', 'window-shrink', 'Show only the current line'),
      kind === 'beside' ? action('window', 'window', 'Float on the video') : action('beside', 'dock', 'Dock beside the video'),
      action('icon', 'minus', 'Shrink to an icon'),
    ].join('');
  }

  /** One element shows the spoken line; it moves into the small window instead of being drawn twice. */
  function placeLiveLines() {
    const home = isActive() && prefs.panel === 'line' ? el('cf-line') : document.querySelector('.live-lines-slot');
    if (el('live-lines').parentElement !== home) home.append(el('live-lines'));
  }

  function apply() {
    const active = isActive();
    ['captions', 'place', 'size', 'panel', 'side', 'picture'].forEach(
      (key) => (workspace.dataset[`cine${key[0].toUpperCase()}${key.slice(1)}`] = prefs[key]),
    );
    workspace.dataset.cineCaptions = captions();
    placeLiveLines();
    const mode = prefs.panel === 'line' ? 'line' : captions();
    window.FlaptapLiveLines.configure(active ? { mode, translation: prefs.translation } : { mode: 'line', translation: false });
    el('cine-panel-btn').setAttribute('aria-pressed', String(prefs.panel !== 'icon'));
    renderDisplay();
    renderFrame();
    if (active) writeRect(readRect());
  }

  /* ---- Entering and leaving ---- */

  function sync() {
    const active = workspace.dataset.layout === 'immerse' && !window.FlaptapStudioLayouts.isMobileViewport();
    if (active === entered) {
      if (active) writeRect(readRect());
      return;
    }
    entered = active;
    const root = document.documentElement;
    root.toggleAttribute('data-immerse', active);
    // A light interface over moving video is unreadable, so Immerse is always dark. The saved theme is untouched.
    root.dataset.theme = active ? 'dark' : window.studioState?.theme || 'light';
    el('cine-display').hidden = true;
    if (!active && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    apply();
    wake();
    window.dispatchEvent(new Event('resize'));
  }

  function leave() {
    window.FlaptapStudioLayouts.setLayout(layoutBefore);
  }

  let openedForFullscreen = false;

  /** Full screen is Immerse without the browser around it, so any layout can go there and come back. */
  async function toggleFullscreen() {
    if (document.fullscreenElement) return document.exitFullscreen();
    openedForFullscreen = !isActive();
    if (openedForFullscreen) window.FlaptapStudioLayouts.setLayout('immerse');
    return document.documentElement.requestFullscreen().catch(() => {});
  }

  /* ---- Controls fade while the video plays and nobody touches anything ---- */

  function wake() {
    clearTimeout(idleTimer);
    document.documentElement.removeAttribute('data-immerse-idle');
    if (isActive()) idleTimer = setTimeout(rest, IDLE_MS);
  }

  function rest() {
    const playing = window.FlaptapStudioBridge?.getPlaybackState().isPlaying;
    const busy =
      document.querySelector('.scb-popover:not([hidden]), .studio-slide-drawer:not([hidden]), dialog[open]') ||
      window.FlaptapLensInspector.isOpen() ||
      window.FlaptapPopup.isOpen() ||
      document.querySelector(':is(.studio-topbar, .studio-media-console, .cine-frame .cf-bar):is(:hover, :has(:focus-visible))');
    if (playing && !busy) document.documentElement.setAttribute('data-immerse-idle', '');
    else idleTimer = setTimeout(rest, IDLE_MS);
  }

  /* ---- Display options ---- */

  function renderDisplay() {
    const row = ([key, { label, values }]) => `
      <div class="cd-row" role="radiogroup" aria-label="${label}"><span>${label}</span>
        <div class="lc-seg">${Object.entries(values).map(([value, text]) => `<button type="button" role="radio" data-cine-key="${key}" data-cine-value="${value}" aria-checked="${prefs[key] === value}" aria-selected="${prefs[key] === value}">${text}</button>`).join('')}</div>
      </div>`;
    const captionInWindow = prefs.panel === 'line';
    const rows = Object.entries(CHOICES).filter(([key]) => {
      if (key === 'captions') return !captionInWindow;
      if (key === 'place' || key === 'size') return !captionInWindow && prefs.captions !== 'off';
      return true;
    });
    el('cine-display').innerHTML = `${rows.map(row).join('')}
      <label class="lc-switch"><input type="checkbox" data-cine-translation ${prefs.translation ? 'checked' : ''} /><span>Show translation under the line</span></label>
      ${Object.keys(prefs.rects).length ? '<button type="button" class="cd-reset" data-cine-reset>Reset window size and position</button>' : ''}`;
  }

  function toggleDisplay(open = el('cine-display').hidden) {
    el('cine-display').hidden = !open;
    el('cine-display-btn').setAttribute('aria-expanded', String(open));
  }

  /* ---- Shortcuts ---- */

  const cycle = (key) => {
    const values = Object.keys(CHOICES[key].values);
    setPref(key, values[(values.indexOf(prefs[key]) + 1) % values.length]);
  };

  const togglePanel = () => setPref('panel', prefs.panel === 'icon' ? lastOpenPanel : 'icon');

  const KEYS = { KeyF: toggleFullscreen, KeyO: togglePanel, KeyK: () => cycle('captions') };

  function onKeydown(e) {
    if (!isActive()) return;
    wake();
    const typing = e.target.closest?.('input, textarea, select, [contenteditable="true"], dialog');
    if (typing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const action = e.code === 'Escape' && !el('cine-display').hidden ? () => toggleDisplay(false) : KEYS[e.code];
    if (!action) return;
    e.preventDefault();
    e.stopPropagation();
    action();
  }

  function onChoice(e) {
    const { cineKey, cineValue } = e.target.closest('[data-cine-key]')?.dataset || {};
    if (cineKey) setPref(cineKey, cineValue);
    if (e.target.closest('[data-cine-reset]')) setPref('rects', {});
  }

  document.addEventListener('DOMContentLoaded', () => {
    workspace = el('studio-main-content');
    new MutationObserver(([change]) => {
      if (change.oldValue && change.oldValue !== 'immerse') layoutBefore = change.oldValue;
      sync();
    }).observe(workspace, { attributes: true, attributeOldValue: true, attributeFilter: ['data-layout'] });
    new MutationObserver(() => {
      if (!isActive()) return;
      if (inTest() && !['window', 'beside'].includes(prefs.panel)) setPref('panel', 'window');
      else apply();
    }).observe(document.querySelector('.studio-canvas'), { attributes: true, attributeFilter: ['data-active-mode'] });
    window.addEventListener('resize', sync);
    ['pointermove', 'pointerdown', 'wheel'].forEach((type) => document.addEventListener(type, wake, { passive: true }));
    document.addEventListener('keydown', onKeydown, true);
    document.addEventListener('flaptap:playback-state', (e) => {
      if (!e.detail.isPlaying) wake();
    });
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && openedForFullscreen) leave();
      if (!document.fullscreenElement) openedForFullscreen = false;
    });

    const frame = el('cine-frame');
    window.FlaptapFloatingWindow.attach(frame, { read: readRect, write: writeRect, commit: commitRect, bounds, min: () => MIN[prefs.panel] });
    frame.addEventListener('click', onChoice);
    frame.querySelector('.cf-bar').addEventListener('dblclick', (e) => {
      if (!e.target.closest('.cf-btn') && !inTest()) setPref('panel', prefs.panel === 'line' ? 'window' : 'line');
    });
    el('cf-bubble').addEventListener('click', togglePanel);
    el('cine-panel-btn').addEventListener('click', togglePanel);
    el('cine-exit-btn').addEventListener('click', leave);
    el('cine-display-btn').addEventListener('click', () => toggleDisplay());
    el('cine-display').addEventListener('click', onChoice);
    el('cine-display').addEventListener('change', (e) => {
      if (e.target.matches('[data-cine-translation]')) setPref('translation', e.target.checked);
    });
    document.addEventListener('pointerdown', (e) => {
      if (!el('cine-display').hidden && !e.target.closest('#cine-display, #cine-display-btn')) toggleDisplay(false);
    });
    apply();
    sync();
  });

  window.FlaptapImmerse = { toggleFullscreen };
})();
