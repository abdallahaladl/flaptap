/* ==========================================================================
   FLAPTAP PLAYER
   Volume, the cover shown before playback, and the picture's true shape.
   Transport, speed, zoom and flow are wired in studio.js.
   ========================================================================== */

(function () {
  'use strict';

  const VOLUME_KEY = 'flaptap_player_volume';
  const RATIO_KEY = 'flaptap_video_ratios';
  const YT_ENDED = 0;
  const YT_PLAYING = 1;

  const el = (id) => document.getElementById(id);
  const player = () => window.studioState?.ytPlayer;

  /* ---- Volume ---- */

  let volume = readVolume();

  function readVolume() {
    const saved = Number(localStorage.getItem(VOLUME_KEY) ?? 100);
    return saved >= 0 && saved <= 100 ? saved : 100;
  }

  function renderVolume() {
    const silent = window.studioState?.userMuted || volume === 0;
    const icon = silent ? 'volume-off' : volume < 50 ? 'volume-low' : 'volume-2';
    const button = el('player-mute-btn');
    button.querySelector('use').setAttribute('href', `/icons.svg#${icon}`);
    button.setAttribute('aria-pressed', String(Boolean(silent)));
    button.title = silent ? 'Unmute (M)' : 'Mute (M)';
    button.setAttribute('aria-label', silent ? 'Unmute' : 'Mute');
    const shown = silent ? 0 : volume;
    el('player-volume').value = String(shown);
    el('player-volume').style.setProperty('--fill', `${shown}%`);
  }

  function applyVolume() {
    player()?.setVolume?.(volume);
    renderVolume();
  }

  function setVolume(next) {
    volume = Math.max(0, Math.min(100, Number(next) || 0));
    localStorage.setItem(VOLUME_KEY, String(volume));
    if (window.studioState.userMuted && volume > 0) window.toggleStudioMute();
    applyVolume();
  }

  /* ---- Shape: the frame may only be oversized when the true ratio is known ---- */

  function readRatios() {
    try {
      return JSON.parse(localStorage.getItem(RATIO_KEY) || '{}') || {};
    } catch {
      return {};
    }
  }

  /** Reported sizes are rounded; snapping to the common shapes avoids hairline gaps. */
  const COMMON = [16 / 9, 9 / 16, 4 / 3, 1];
  const exact = (ratio) => COMMON.find((common) => Math.abs(common / ratio - 1) < 0.02) || ratio;

  /** `isKnown` is false while the shape is only a guess from the address. */
  function setRatio(reported, isKnown = true) {
    const ratio = exact(reported);
    const workspace = el('studio-main-content');
    el('video-zoom-viewport').toggleAttribute('data-ratio', isKnown);
    workspace.style.setProperty('--ratio', String(ratio));
    workspace.dataset.videoShape = ratio < 1 ? 'tall' : 'wide';
    window.dispatchEvent(new Event('resize'));
  }

  /** A tall picture in its own column leaves a narrow bar; everywhere else the bar is one row. */
  function syncRows() {
    const workspace = el('studio-main-content');
    const hasPicture = el('video-zoom-viewport').offsetHeight > 2;
    const isTwoRows = workspace.dataset.videoShape === 'tall' && hasPicture && !document.documentElement.hasAttribute('data-immerse');
    const bar = el('studio-control-bar');
    bar.parentElement.classList.toggle('pb-two-rows', isTwoRows);
    bar.parentElement.classList.toggle('pb-one-row', !isTwoRows);
  }

  const loadImage = (src) =>
    new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });

  /** Vertical videos are the only ones with an "original aspect ratio" thumbnail; the rest report their size. */
  async function detectRatio(videoId) {
    const vertical = await loadImage(thumbnail(videoId, 'oardefault'));
    if (vertical && vertical.naturalHeight > vertical.naturalWidth) return vertical.naturalWidth / vertical.naturalHeight;
    const watchUrl = encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`);
    const response = await fetch(`https://www.youtube.com/oembed?format=json&url=${watchUrl}`);
    if (!response.ok) return null;
    const { width, height } = await response.json();
    return width / height || null;
  }

  async function shapePicture(videoId) {
    const known = readRatios()[videoId];
    if (known) return setRatio(known);
    if (/\/shorts\//.test(window.FlaptapStudioBridge.getItem().sourceUrl || '')) setRatio(9 / 16, false);
    const ratio = await detectRatio(videoId).catch(() => null);
    if (!ratio) return;
    try {
      localStorage.setItem(RATIO_KEY, JSON.stringify({ ...readRatios(), [videoId]: Number(ratio.toFixed(4)) }));
    } catch {}
    setRatio(ratio);
    return undefined;
  }

  /* ---- Cover ---- */

  const thumbnail = (videoId, size) => `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/${size}.jpg`;

  async function showCover(videoId) {
    el('player-poster').hidden = false;
    const isTall = el('studio-main-content').dataset.videoShape === 'tall';
    for (const size of isTall ? ['oardefault', 'hqdefault'] : ['maxresdefault', 'hqdefault']) {
      const img = await loadImage(thumbnail(videoId, size));
      // Missing sizes come back as a 120 px placeholder.
      if (img && img.naturalWidth > 120) {
        el('player-poster-img').src = img.src;
        return;
      }
    }
  }

  let openVideoId = null;

  async function onLessonRendered() {
    const videoId = window.FlaptapStudioBridge?.getItem()?.videoId;
    // An uploaded file has an id too, and its name is nobody else's business.
    if (!/^[\w-]{11}$/.test(videoId || '') || videoId === openVideoId || el('studio-html5-player')) return;
    openVideoId = videoId;
    await shapePicture(videoId);
    if (!window.studioState.isPlaying) await showCover(videoId);
  }

  /** The active line shows how far through it the speaker is. */
  function showLineProgress(nowMs) {
    const line = window.studioState.activeSentence;
    const button = line && document.querySelector('.sentence-driller-card.active-drilling .sent-play-btn');
    if (!button) return;
    const share = (nowMs / 1000 - line.startSec) / Math.max(0.1, line.endSec - line.startSec);
    button.style.setProperty('--p', Math.max(0, Math.min(1, share)).toFixed(3));
  }

  function onFrame(e) {
    showLineProgress(e.detail.nowMs);
    if (!el('player-poster').hidden && player()?.getPlayerState?.() === YT_PLAYING) el('player-poster').hidden = true;
  }

  function onState() {
    applyVolume();
    void onLessonRendered();
    if (openVideoId && player()?.getPlayerState?.() === YT_ENDED) el('player-poster').hidden = false;
  }

  const ratio = () => parseFloat(el('studio-main-content').style.getPropertyValue('--ratio')) || 16 / 9;
  window.FlaptapPlayer = { setRatio, ratio };

  document.addEventListener('DOMContentLoaded', () => {
    el('player-mute-btn').addEventListener('click', () => (volume === 0 ? setVolume(60) : window.toggleStudioMute()));
    el('player-volume').addEventListener('input', (e) => setVolume(e.target.value));
    el('player-poster').addEventListener('click', () => el('deck-play-active-btn').click());
    // The provider's frame ignores the pointer, so a click on the picture lands here.
    el('video-zoom-viewport').addEventListener('click', (e) => {
      if (e.target.closest('#player-poster, #video-zoom-surface, .studio-html5-video')) return;
      el('deck-play-active-btn').click();
    });
    el('player-full-btn').addEventListener('click', () => window.FlaptapImmerse.toggleFullscreen());
    document.addEventListener('fullscreenchange', () => {
      const full = Boolean(document.fullscreenElement);
      el('player-full-btn').querySelector('use').setAttribute('href', `/icons.svg#${full ? 'minimize' : 'maximize'}`);
      el('player-full-btn').title = full ? 'Exit full screen (Esc)' : 'Full screen';
    });
    const watcher = new MutationObserver(syncRows);
    watcher.observe(el('studio-main-content'), { attributeFilter: ['data-video-shape', 'data-video-hidden', 'data-video-float', 'data-layout', 'data-mobile-layout'] });
    watcher.observe(document.documentElement, { attributeFilter: ['data-immerse'] });
    syncRows();
    document.addEventListener('flaptap:volume', renderVolume);
    document.addEventListener('flaptap:playback-state', onState);
    document.addEventListener('flaptap:transcript-rendered', onLessonRendered);
    document.addEventListener('flaptap:playback-frame', onFrame);
    renderVolume();
  });
})();
