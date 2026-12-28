/* ==========================================================================
   STUDY RADAR — VIDEO-FIRST RESIZABLE STUDY PLAYER (channels/player.js)
   - Video is the primary pane (never below 50%); the study panel on the right
     is draggable from 0–50%, scrollable, and collapses into a slim edge rail
   - Radial study-mode wheel for Expressions / Notes / Paste Transcript
   - Adaptive multi-platform embeds (YouTube, TikTok, Instagram, Vimeo, Podcast)
   - Expressions (with unlimited Review Check +1), Notes, Paste Transcript -> AI
   - Clip A/B looping, speed control (0.75x / 1x / 1.25x), Open in Media Hub
   ========================================================================== */
(function (global) {
  'use strict';

  const U = global.FlaptapUtils;
  const esc = U.escapeHtml;
  const api = global.FlaptapChannelsApi;
  const speech = global.FlaptapChannelsSpeech;
  const WIDTH_STORAGE_KEY = 'flaptap_radar_side_width';
  const RAIL_STORAGE_KEY = 'flaptap_radar_side_collapsed';
  const DEFAULT_SIDE_PCT = 25;
  const MAX_SIDE_PCT = 50;
  const MIN_VIDEO_PCT = 50;
  const SIDE_SNAP_PCT = 8;

  const RATE_MIN = 0.25;
  const RATE_MAX = 2;
  const RATE_STEP = 0.25;
  const RATE_OPTIONS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  const SEEK_STEP_DEFAULT = 2;
  const SEEK_STEP_MIN = 1;
  const SEEK_STEP_MAX = 10;
  const SEEK_FINE_SEC = 0.25;
  const SEEK_JUMP_SEC = 10;
  const SEEK_STEP_STORAGE_KEY = 'flaptap_radar_seek_step';

  function formatRateValue(rate) {
    const v = Math.min(RATE_MAX, Math.max(RATE_MIN, Math.round((Number(rate) || 1) * 100) / 100));
    return `${Number.isInteger(v) ? v : v.toFixed(2).replace(/0$/, '')}×`;
  }

  function formatClock(sec) {
    const total = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function loadSavedWidth() {
    try {
      const v = Number(localStorage.getItem(WIDTH_STORAGE_KEY));
      if (Number.isFinite(v) && v > SIDE_SNAP_PCT && v <= MAX_SIDE_PCT) return v;
    } catch {}
    return DEFAULT_SIDE_PCT;
  }

  function saveWidth(pct) {
    try {
      localStorage.setItem(WIDTH_STORAGE_KEY, String(pct));
    } catch {}
  }

  function loadSavedRail() {
    try {
      return localStorage.getItem(RAIL_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  function saveRail(collapsed) {
    try {
      localStorage.setItem(RAIL_STORAGE_KEY, collapsed ? '1' : '0');
    } catch {}
  }

  function loadSeekStep() {
    try {
      const v = Number(localStorage.getItem(SEEK_STEP_STORAGE_KEY));
      if (Number.isFinite(v) && v >= SEEK_STEP_MIN && v <= SEEK_STEP_MAX) return Math.round(v);
    } catch {}
    return SEEK_STEP_DEFAULT;
  }

  function saveSeekStep(step) {
    try {
      localStorage.setItem(SEEK_STEP_STORAGE_KEY, String(step));
    } catch {}
  }

  function detectExternalEmbed(v) {
    const url = String(v?.sourceUrl || '').trim();
    if (!url) return null;
    try {
      const u = new URL(url);
      const host = u.hostname.toLowerCase();
      if (host.includes('tiktok.com')) {
        const m = /\/video\/(\d+)/.exec(u.pathname);
        if (m) return { type: 'iframe', isPortrait: true, src: `https://www.tiktok.com/embed/v2/${m[1]}` };
      }
      if (host.includes('instagram.com') || host.includes('instagr.am')) {
        const m = /\/(reel|reels|p)\/([A-Za-z0-9_-]+)/.exec(u.pathname);
        if (m) return { type: 'iframe', isPortrait: true, src: `https://www.instagram.com/${m[1] === 'p' ? 'p' : 'reel'}/${m[2]}/embed/` };
      }
      if (host.includes('vimeo.com')) {
        const m = /\/(\d+)/.exec(u.pathname);
        if (m) return { type: 'iframe', isPortrait: false, src: `https://player.vimeo.com/video/${m[1]}` };
      }
      if (/\.(mp3|m4a|wav|ogg|opus|aac|flac)(?:$|\?)/i.test(url)) {
        return { type: 'html_audio', isPortrait: false, src: url };
      }
      if (/\.(mp4|webm|mov|mkv)(?:$|\?)/i.test(url)) {
        return { type: 'html_video', isPortrait: Boolean(v?.isShort), src: url };
      }
    } catch {}
    return null;
  }

  function createController(deps) {
    const ICON = deps.ICON;
    const toast = deps.toast;
    const guarded = deps.guarded;
    const getDetail = deps.getDetail;
    const getState = deps.getState;
    const getTranslationPref = deps.getTranslationPref;
    const getAiSelection = deps.getAiSelection;
    const extractYtId = deps.extractYtId;
    const cleanShortTitle = deps.cleanShortTitle;
    const thumbImgHtml = deps.thumbImgHtml;
    const statusChip = deps.statusChip;
    const onAfterClose = deps.onAfterClose;
    const onStepPage = deps.onStepPage;
    const onToggleDone = deps.onToggleDone;
    const onReviewLogged = deps.onReviewLogged || (() => {});
    const onVaultSaved = deps.onVaultSaved || (() => {});

    const playerYt = global.FlaptapChannelsYt?.createController?.() || null;
    const htmlMedia = global.FlaptapChannelsYt?.createHtmlMediaController?.() || null;

    let modeWheelSpinAt = 0;
    let widthSaveTimer = null;
    let notesTimer = null;
    let notesSavedStatus = '';

    function syncActiveClipDom(clipId) {
      const st = getState();
      st.activeClipId = clipId || '';
      const host = document.getElementById('ch-player-host');
      if (!host) return;
      host.querySelectorAll('.ch-reel-line[data-review-id]').forEach((card) => {
        card.classList.toggle('is-playing', Boolean(st.activeClipId && card.dataset.reviewId === st.activeClipId));
      });
      host.querySelectorAll('.ch-audio-btn[data-ch-hear]').forEach((btn) => {
        btn.classList.toggle('is-playing', Boolean(st.activeClipId && btn.dataset.chHear === st.activeClipId));
      });
    }

    playerYt?.setClipStateListener?.(({ playing, clipId }) => syncActiveClipDom(playing ? clipId : ''));
    htmlMedia?.setClipStateListener?.(({ playing, clipId }) => syncActiveClipDom(playing ? clipId : ''));

    function currentVideo() {
      const detail = getDetail();
      const st = getState();
      return detail?.videos?.find((x) => x.id === st.playerVideoId) || null;
    }

    function currentIndex() {
      const detail = getDetail();
      const st = getState();
      if (!detail?.videos?.length) return -1;
      return detail.videos.findIndex((v) => v.id === st.playerVideoId);
    }

    const CHEVRON_RIGHT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
    const CHEVRON_LEFT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>';

    const SIDE_MODES = [
      {
        id: 'expressions',
        label: 'Expressions',
        icon: ICON.shelf,
      },
      {
        id: 'notes',
        label: 'Notes',
        icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4.5h9l5 5V19a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V4.5Z"/><path d="M14 4.5V10h5M8.5 13.5h7M8.5 17h4.5"/></svg>',
      },
      {
        id: 'transcript',
        label: 'Paste Transcript',
        icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M4 11h16M4 16h10M4 21h7"/></svg>',
      },
    ];

    function sideModeIndex(mode) {
      const idx = SIDE_MODES.findIndex((m) => m.id === mode);
      return idx < 0 ? 0 : idx;
    }

    // The sidebar value is the share of the body the study side owns, divider
    // included, so sidebar 25% + video 75% (capped at 50/50 to keep the video
    // dominant).
    function maxSidePct() {
      return MAX_SIDE_PCT;
    }

    function paintSideWidth(pct) {
      const shell = document.getElementById('ch-player-shell');
      if (shell) shell.style.setProperty('--ch-side-width', `${pct}%`);
      const resizer = document.getElementById('ch-split-resizer');
      if (resizer) resizer.setAttribute('aria-valuenow', String(Math.round(pct)));
    }

    function setSideCollapsed(collapsed, persist = false) {
      const st = getState();
      st.playerSideCollapsed = collapsed;
      const body = document.getElementById('ch-player-body');
      if (body) body.classList.toggle('is-side-collapsed', collapsed);
      const badge = document.getElementById('ch-split-badge');
      if (badge && collapsed) badge.hidden = true;
      if (persist) saveRail(collapsed);
    }

    function expandSide(persist = false) {
      const st = getState();
      const fallback = st.playerSideWidthPct > SIDE_SNAP_PCT ? st.playerSideWidthPct : DEFAULT_SIDE_PCT;
      const pct = Math.min(maxSidePct(), Math.max(SIDE_SNAP_PCT + 2, st.playerSideLastWidthPct || fallback));
      st.playerSideWidthPct = pct;
      paintSideWidth(pct);
      setSideCollapsed(false, persist);
      if (persist) saveWidth(pct);
      return pct;
    }

    function applySideWidth(pct, persist = false) {
      const st = getState();
      const clamped = Math.max(0, Math.min(maxSidePct(), Math.round(pct * 10) / 10));
      st.playerSideWidthPct = clamped;
      if (clamped > SIDE_SNAP_PCT) {
        st.playerSideLastWidthPct = clamped;
        scheduleSaveWidth(clamped);
      }
      paintSideWidth(clamped);
      if (persist && clamped <= SIDE_SNAP_PCT) {
        setSideCollapsed(true, true);
        return clamped;
      }
      setSideCollapsed(false, false);
      if (persist) saveWidth(clamped);
      return clamped;
    }

    function scheduleSaveWidth(pct) {
      if (widthSaveTimer) clearTimeout(widthSaveTimer);
      widthSaveTimer = setTimeout(() => {
        widthSaveTimer = null;
        saveWidth(pct);
      }, 180);
    }

    // Persist the current split and collapse state immediately, so closing the
    // player (or losing the pointer mid-drag) never loses the last width.
    function flushPlayerSplit() {
      if (widthSaveTimer) {
        clearTimeout(widthSaveTimer);
        widthSaveTimer = null;
      }
      const st = getState();
      if (st.playerSideWidthPct > SIDE_SNAP_PCT) saveWidth(st.playerSideWidthPct);
      if (st.playerSideCollapsed != null) saveRail(st.playerSideCollapsed);
    }

    function nudgeSidebar(delta) {
      const st = getState();
      if (st.playerSideCollapsed) {
        if (delta > 0) expandSide(true);
        return;
      }
      applySideWidth((st.playerSideWidthPct || DEFAULT_SIDE_PCT) + delta, true);
    }

    function buildModeWheelHtml(activeTab, itemsCount) {
      const activeIdx = sideModeIndex(activeTab);
      const active = SIDE_MODES[activeIdx];
      const orbs = SIDE_MODES.map((mode, idx) => {
        const isActive = idx === activeIdx;
        const label = mode.id === 'expressions' ? `Expressions (${itemsCount})` : mode.label;
        return `<button type="button" class="ch-mode-orb ${isActive ? 'is-active' : ''}" role="radio" aria-checked="${isActive}" aria-label="${esc(label)}" title="${esc(label)}" data-ch-player-tab="${mode.id}" style="--slot:${idx * 120}">
          <span class="ch-mode-orb-face">${mode.icon}</span>
        </button>`;
      }).join('');
      return `<div class="ch-mode-wheel" role="radiogroup" aria-label="Study panel mode" tabindex="0" data-wheel-active="${esc(active.id)}">
        <span class="ch-mode-wheel-aura" aria-hidden="true"></span>
        <span class="ch-mode-wheel-ring" aria-hidden="true"></span>
        <span class="ch-mode-wheel-arc" aria-hidden="true" style="transform:rotate(${activeIdx * 120}deg)"></span>
        <span class="ch-mode-wheel-notch" aria-hidden="true"></span>
        ${orbs}
        <button type="button" class="ch-mode-wheel-hub" data-ch-act="cycle-mode" aria-label="Next study panel mode" title="Cycle mode · Scroll the wheel">
          <span class="ch-mode-wheel-hub-icon">${active.icon}</span>
        </button>
        <span class="ch-mode-wheel-caption" aria-live="polite">${esc(active.label)}${active.id === 'expressions' ? ` · ${itemsCount}` : ''}</span>
      </div>`;
    }

    function selectSideMode(mode) {
      const idx = SIDE_MODES.findIndex((m) => m.id === mode);
      if (idx < 0) return;
      const st = getState();
      const from = sideModeIndex(st.playerSideTab || 'expressions');
      if (st.playerSideTab === mode && !st.playerSideCollapsed) return;
      st.playerSideTab = mode;
      if (st.playerSideCollapsed) expandSide(true);
      refreshSide({ wheelFrom: from, wheelTo: idx });
    }

    function cycleSideMode(dir = 1) {
      const from = sideModeIndex(getState().playerSideTab || 'expressions');
      const next = (from + (dir > 0 ? 1 : -1) + SIDE_MODES.length) % SIDE_MODES.length;
      selectSideMode(SIDE_MODES[next].id);
    }

    function initModeWheel(root) {
      const wheel = (root || document).querySelector?.('.ch-mode-wheel');
      if (!wheel || wheel.dataset.bound === '1') return;
      wheel.dataset.bound = '1';
      wheel.addEventListener(
        'wheel',
        (e) => {
          if (Math.abs(e.deltaY) < 2) return;
          e.preventDefault();
          const now = Date.now();
          if (now - modeWheelSpinAt < 420) return;
          modeWheelSpinAt = now;
          cycleSideMode(e.deltaY > 0 ? 1 : -1);
        },
        { passive: false },
      );
      wheel.addEventListener('keydown', (e) => {
        const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
        if (!keys.includes(e.key)) return;
        e.preventDefault();
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') cycleSideMode(1);
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') cycleSideMode(-1);
        else if (e.key === 'Home') selectSideMode(SIDE_MODES[0].id);
        else selectSideMode(SIDE_MODES[SIDE_MODES.length - 1].id);
      });
    }

    function initResizer() {
      const resizer = document.getElementById('ch-split-resizer');
      const body = document.getElementById('ch-player-body');
      const badge = document.getElementById('ch-split-badge');
      if (!resizer || !body) return;

      const expandBtn = document.getElementById('ch-side-expand');
      if (expandBtn && expandBtn.dataset.bound !== '1') {
        expandBtn.dataset.bound = '1';
        expandBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          expandSide(true);
        });
      }

      if (resizer.dataset.bound === '1') return;
      resizer.dataset.bound = '1';

      let dragging = false;

      const pctFromClientX = (clientX) => {
        const rect = body.getBoundingClientRect();
        if (rect.width <= 0) return DEFAULT_SIDE_PCT;
        const isRtl = document.documentElement.getAttribute('dir') === 'rtl';
        const pct = isRtl
          ? ((clientX - rect.left) / rect.width) * 100
          : ((rect.right - clientX) / rect.width) * 100;
        return Math.max(0, Math.min(maxSidePct(), Math.round(pct * 10) / 10));
      };

      const onMove = (e) => {
        if (!dragging) return;
        const next = applySideWidth(pctFromClientX(e.clientX), false);
        if (badge) {
          badge.hidden = false;
          badge.classList.toggle('is-snap', next <= SIDE_SNAP_PCT);
          badge.textContent = next <= SIDE_SNAP_PCT
            ? 'Release to hide panel'
            : `${Math.round(100 - next)}% video · ${Math.round(next)}% panel`;
        }
      };

      const endDrag = () => {
        if (!dragging) return;
        dragging = false;
        document.body.classList.remove('is-ch-resizing');
        resizer.classList.remove('is-dragging');
        if (badge) {
          badge.hidden = true;
          badge.classList.remove('is-snap');
        }
        const pct = getState().playerSideWidthPct || 0;
        if (pct <= SIDE_SNAP_PCT) setSideCollapsed(true, true);
        flushPlayerSplit();
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', endDrag);
        window.removeEventListener('pointercancel', endDrag);
        window.removeEventListener('blur', endDrag);
      };

      resizer.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        if (e.target.closest('.ch-side-expand')) return;
        e.preventDefault();
        if (getState().playerSideCollapsed) expandSide(false);
        dragging = true;
        document.body.classList.add('is-ch-resizing');
        resizer.classList.add('is-dragging');
        try {
          resizer.setPointerCapture(e.pointerId);
        } catch {}
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', endDrag);
        window.addEventListener('pointercancel', endDrag);
        window.addEventListener('blur', endDrag);
      });

      resizer.addEventListener('dblclick', () => {
        applySideWidth(DEFAULT_SIDE_PCT, true);
      });

      resizer.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const isRtl = document.documentElement.getAttribute('dir') === 'rtl';
        const delta = (e.key === 'ArrowLeft' ? 3 : -3) * (isRtl ? -1 : 1);
        nudgeSidebar(delta);
      });
    }

    function ensurePlayerHost() {
      let host = document.getElementById('ch-player-host');
      if (!host) {
        host = document.createElement('div');
        host.id = 'ch-player-host';
        host.className = 'ch-host';
        host.addEventListener('click', deps.onClick);
        host.addEventListener('submit', deps.onSubmit);
        host.addEventListener('input', onHostInput);
        bindGestures(host);
        document.body.appendChild(host);
      }
      return host;
    }

    function onHostInput(e) {
      if (e.target.id === 'ch-player-notes-input') {
        const val = e.target.value;
        const vid = e.target.dataset.videoId;
        const chId = getState().channelId;
        const v = currentVideo();
        if (v) v.notes = val;
        notesSavedStatus = 'Saving…';
        const statusEl = document.getElementById('ch-notes-status');
        if (statusEl) statusEl.textContent = notesSavedStatus;
        clearTimeout(notesTimer);
        notesTimer = setTimeout(async () => {
          const res = await guarded(() => api.saveVideoNotes(chId, vid, val));
          notesSavedStatus = res?.video ? 'Saved' : 'Could not save';
          const el = document.getElementById('ch-notes-status');
          if (el) el.textContent = notesSavedStatus;
        }, 550);
      }
    }

    function bindGestures(host) {
      let touchY = 0;
      let touchInSide = false;
      host.addEventListener(
        'touchstart',
        (e) => {
          if (!getState().playerOpen || e.touches.length !== 1) return;
          touchY = e.touches[0].clientY;
          touchInSide = Boolean(e.target.closest?.('#ch-player-side'));
        },
        { passive: true },
      );
      host.addEventListener(
        'touchend',
        (e) => {
          if (!getState().playerOpen || touchInSide || !e.changedTouches?.length) return;
          const dy = e.changedTouches[0].clientY - touchY;
          if (dy < -60) step(1);
          else if (dy > 60) step(-1);
        },
        { passive: true },
      );
    }

    function mountMedia(v, seekOpts = {}) {
      const slot = document.getElementById('ch-player-iframe-slot');
      if (!slot) return;
      const st = getState();
      const ytId = extractYtId(v);
      htmlMedia?.destroy();

      if (ytId && !st.playerError) {
        playerYt?.setLoop?.(Boolean(st.playerLoop));
        void playerYt?.mount(slot, ytId, {
          startSec: Number(seekOpts.startSec) || 0,
          endSec: Number(seekOpts.endSec) || 0,
          clipId: seekOpts.clipId || null,
          autoplay: true,
          rate: st.playerRate,
          onError: () => {
            st.playerError = true;
            mountMedia(v);
          },
        });
        return;
      }

      playerYt?.destroy();
      const ext = detectExternalEmbed(v);
      if (ext && !st.playerError) {
        if (ext.type === 'iframe') {
          slot.innerHTML = `<iframe class="ch-yt-fallback-iframe" src="${esc(ext.src)}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen loading="lazy"></iframe>`;
          return;
        }
        if (ext.type === 'html_audio' || ext.type === 'html_video') {
          htmlMedia?.setLoop?.(Boolean(st.playerLoop));
          htmlMedia?.mount(slot, ext.src, {
            isAudio: ext.type === 'html_audio',
            rate: st.playerRate,
            startSec: seekOpts.startSec,
            endSec: seekOpts.endSec,
            clipId: seekOpts.clipId,
            onError: () => {
              st.playerError = true;
              mountMedia(v);
            },
          });
          return;
        }
      }

      slot.innerHTML = `<div class="ch-reel-fallback">
        ${thumbImgHtml(v)}
        <div class="ch-reel-fallback-card">
          <p>${st.playerError ? 'Inline playback restricted by platform.' : 'External post'}</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;">
            <a class="ch-btn ch-btn-primary ch-btn-sm" href="${esc(v.sourceUrl)}" target="_blank" rel="noopener">${ICON.ext}<span>Open Source</span></a>
            <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="open-in-studio" data-video="${esc(v.id)}">${ICON.sparkle}<span>Open in Studio</span></button>
          </div>
        </div>
      </div>`;
    }

    function seekTo(startSec, endSec = 0, clipId = '') {
      const v = currentVideo();
      if (!v) return;
      if (extractYtId(v) && !getState().playerError) {
        if (playerYt && playerYt.seekAndPlay(startSec, endSec, { clipId })) return;
        mountMedia(v, { startSec, endSec, clipId });
        return;
      }
      if (htmlMedia && htmlMedia.seekAndPlay(startSec, endSec, { clipId })) return;
      mountMedia(v, { startSec, endSec, clipId });
    }

    function isPlayingClip(clipId) {
      return Boolean(playerYt?.isPlayingClip?.(clipId) || htmlMedia?.isPlayingClip?.(clipId));
    }

    function pauseMedia() {
      playerYt?.pause?.();
      htmlMedia?.pause?.();
    }

    function getCurrentPlaybackTime() {
      return playerYt?.getCurrentTime?.() || htmlMedia?.getCurrentTime?.() || 0;
    }

    function cycleRate() {
      const st = getState();
      const next = st.playerRate >= RATE_MAX - 0.001 ? RATE_MIN : st.playerRate + RATE_STEP;
      applyRate(next);
    }

    /* ---------- Playback transport ---------- */

    let hudTimer = null;

    function flashHud(label, hint = '', retry = true) {
      const el = document.getElementById('ch-player-hud');
      if (!el) {
        // A re-render can swap the stage between the transport action and this
        // paint, so retry once on the next tick.
        if (retry) setTimeout(() => flashHud(label, hint, false), 60);
        return;
      }
      el.innerHTML = `<span class="ch-hud-label">${esc(label)}</span>${hint ? `<span class="ch-hud-hint">${esc(hint)}</span>` : ''}`;
      el.classList.remove('is-visible');
      void el.offsetWidth;
      el.classList.add('is-visible');
      clearTimeout(hudTimer);
      hudTimer = setTimeout(() => {
        el.classList.remove('is-visible');
        hudTimer = null;
      }, 950);
    }

    function applyRate(nextRate, opts = {}) {
      const st = getState();
      // Number(0) is falsy: without an explicit finite check, stepping below
      // 0.25 wrapped back up to 1× instead of holding at the minimum.
      const requested = Number(nextRate);
      const base = Number.isFinite(requested) ? requested : 1;
      const snapped = Math.round(base / RATE_STEP) * RATE_STEP;
      const clamped = Math.min(RATE_MAX, Math.max(RATE_MIN, snapped));
      const value = Math.round(clamped * 100) / 100;
      if (Math.abs(value - st.playerRate) < 0.001) {
        flashHud(`${formatRateValue(value)}`, value >= RATE_MAX ? 'Fastest' : value <= RATE_MIN ? 'Slowest' : 'Playback speed');
        return value;
      }
      st.playerRate = value;
      playerYt?.setRate?.(value);
      htmlMedia?.setRate?.(value);
      refreshRailOnly();
      if (!opts.silent) {
        flashHud(formatRateValue(value), value === 1 ? 'Normal speed' : 'Playback speed');
      }
      return value;
    }

    function nudgeRate(dir = 1) {
      const st = getState();
      return applyRate((Number(st.playerRate) || 1) + (dir > 0 ? RATE_STEP : -RATE_STEP));
    }

    function getSeekStep() {
      const st = getState();
      const v = Number(st.playerSeekStep);
      if (!Number.isFinite(v) || v <= 0) return SEEK_STEP_DEFAULT;
      return Math.min(SEEK_STEP_MAX, Math.max(SEEK_STEP_MIN, Math.round(v)));
    }

    function setSeekStep(next, opts = {}) {
      const st = getState();
      // Same falsy-zero trap as playback speed: stepping below 1s used to fall
      // back to the 2s default instead of stopping at the minimum.
      const requested = Number(next);
      const base = Number.isFinite(requested) ? requested : SEEK_STEP_DEFAULT;
      const value = Math.min(SEEK_STEP_MAX, Math.max(SEEK_STEP_MIN, Math.round(base)));
      const changed = value !== getSeekStep();
      st.playerSeekStep = value;
      if (changed) saveSeekStep(value);
      refreshRailOnly();
      if (!opts.silent && changed) flashHud(`${value}s`, 'Seek step');
      return value;
    }

    function getPlaybackDuration() {
      return playerYt?.getDuration?.() || htmlMedia?.getDuration?.() || 0;
    }

    function seekRelative(seconds) {
      const delta = Number(seconds) || 0;
      if (!delta) return null;
      let applied = null;
      if (playerYt) applied = playerYt.seekBy?.(delta) ?? null;
      if (applied == null && htmlMedia) applied = htmlMedia.seekBy?.(delta) ?? null;
      if (applied == null) {
        flashHud('Seeking unavailable', 'External player');
        return null;
      }
      const duration = getPlaybackDuration();
      const label = `${delta > 0 ? '+' : '−'}${Math.abs(delta)}s`;
      flashHud(label, `${formatClock(applied)}${duration ? ` / ${formatClock(duration)}` : ''}`);
      return applied;
    }

    function togglePlay() {
      if (getState().playerError) return null;
      let nowPlaying = null;
      if (playerYt) nowPlaying = playerYt.togglePlay?.() ?? null;
      if (nowPlaying == null && htmlMedia) nowPlaying = htmlMedia.togglePlay?.() ?? null;
      if (nowPlaying == null) {
        flashHud('Playback unavailable', 'External player');
        return null;
      }
      flashHud(nowPlaying ? 'Playing' : 'Paused');
      return nowPlaying;
    }

    function toggleMute() {
      let muted = null;
      if (playerYt) muted = playerYt.toggleMute?.() ?? null;
      if (muted == null && htmlMedia) muted = htmlMedia.toggleMute?.() ?? null;
      if (muted == null) {
        flashHud('Audio unavailable', 'External player');
        return null;
      }
      flashHud(muted ? 'Muted' : 'Sound on');
      return muted;
    }

    function toggleFullscreen() {
      const el = document.getElementById('ch-player-shell');
      if (!el) return false;
      const doc = document;
      if (doc.fullscreenElement) {
        void doc.exitFullscreen?.().catch?.(() => {});
        return false;
      }
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (!req) {
        flashHud('Fullscreen unavailable');
        return false;
      }
      try {
        const res = req.call(el);
        if (res && typeof res.catch === 'function') res.catch(() => {});
        return true;
      } catch {
        return false;
      }
    }

    /* ---------- Panel modes ---------- */

    function toggleShortcuts(force) {
      const st = getState();
      const next = typeof force === 'boolean' ? force : !st.playerShortcuts;
      st.playerShortcuts = next;
      const sheet = document.getElementById('ch-shortcuts-sheet');
      if (sheet) sheet.hidden = !next;
      const btn = document.querySelector('[data-ch-act="player-shortcuts"]');
      if (btn) btn.classList.toggle('is-active', next);
      return next;
    }

    /* ---------- Keyboard focus guard ---------- */

    // A focused YouTube iframe swallows every keydown (cross-origin frames do not
    // bubble events), so the parent document reclaims focus right after any click
    // lands inside the embedded player. The click still reaches YouTube, but the
    // arrow keys keep driving our transport.
    let focusGuardBound = false;

    function isPlayerIframe(el) {
      if (!el || el.tagName !== 'IFRAME') return false;
      const host = document.getElementById('ch-player-host');
      return Boolean(host && host.contains(el));
    }

    function reclaimKeyboardFocus() {
      const active = document.activeElement;
      if (!isPlayerIframe(active)) return false;
      try {
        active.blur();
      } catch {}
      const body = document.body;
      if (!body.hasAttribute('tabindex')) body.setAttribute('tabindex', '-1');
      try {
        body.focus({ preventScroll: true });
      } catch {}
      return true;
    }

    function ensureFocusGuard() {
      if (focusGuardBound) return;
      focusGuardBound = true;
      global.addEventListener('blur', () => {
        if (!getState().playerOpen) return;
        if (getState().playerMenu) setValueMenu('');
        setTimeout(reclaimKeyboardFocus, 0);
      });
      document.addEventListener(
        'focusin',
        (e) => {
          if (!getState().playerOpen) return;
          if (isPlayerIframe(e.target)) setTimeout(reclaimKeyboardFocus, 0);
        },
        true,
      );
    }

    function scheduleFocusReclaim() {
      [0, 180, 700].forEach((ms) => setTimeout(() => {
        if (getState().playerOpen) reclaimKeyboardFocus();
      }, ms));
    }

    /* ---------- Keyboard transport map ---------- */

    function handleKeydown(e) {
      const handled = dispatchKey(e);
      if (handled) e.preventDefault();
      return handled;
    }

    function dispatchKey(e) {
      const st = getState();
      if (!st.playerOpen) return false;
      if (e.defaultPrevented) return false;
      if (e.metaKey || e.ctrlKey) return false;
      const t = e.target;
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return false;

      const key = e.key;

      if (key === 'Escape') {
        if (st.playerMenu) {
          setValueMenu('');
          return true;
        }
        if (st.playerShortcuts) {
          toggleShortcuts(false);
          return true;
        }
        return false; // the host handler closes the player
      }

      // While a value spinner is open, arrows walk its options instead of the queue.
      if (st.playerMenu && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) {
        const options = Array.from(document.querySelectorAll('.ch-value-menu .ch-value-option'));
        if (options.length) {
          const i = options.indexOf(document.activeElement);
          let next = 0;
          if (key === 'End') next = options.length - 1;
          else if (key === 'Home') next = 0;
          else if (i < 0) next = 0;
          else next = (i + (key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
          try {
            options[next].focus({ preventScroll: true });
          } catch {}
          return true;
        }
      }

      if (key === '?' || (key === '/' && e.shiftKey)) {
        toggleShortcuts();
        return true;
      }

      if (key === 'ArrowLeft' || key === 'ArrowRight') {
        const dir = key === 'ArrowRight' ? 1 : -1;
        const magnitude = e.altKey ? SEEK_JUMP_SEC : e.shiftKey ? SEEK_FINE_SEC : getSeekStep();
        seekRelative(dir * magnitude);
        return true;
      }

      if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'k' || key === 'K' || key === 'j' || key === 'J') {
        const dir = key === 'ArrowUp' || key === 'k' || key === 'K' ? -1 : 1;
        step(dir);
        return true;
      }

      if (key === ' ' || key === 'Spacebar' || key === 'p' || key === 'P') {
        if ((key === ' ' || key === 'Spacebar') && t?.closest?.('button, a, [role="button"]')) return false;
        togglePlay();
        return true;
      }

      // Shift + . / Shift + , step playback speed by exactly 0.25.
      if ((e.shiftKey && (key === '.' || key === '>')) || key === '+' || key === '=') {
        nudgeRate(1);
        return true;
      }
      if ((e.shiftKey && (key === ',' || key === '<')) || key === '-' || key === '_') {
        nudgeRate(-1);
        return true;
      }

      if (key === '0') {
        applyRate(1);
        return true;
      }

      if (key === 'r' || key === 'R') {
        toggleLoop();
        return true;
      }

      if (key === 'm' || key === 'M') {
        toggleMute();
        return true;
      }

      if (key === 'f' || key === 'F') {
        toggleFullscreen();
        return true;
      }

      if (key === 't' || key === 'T') {
        cycleSideMode(1);
        return true;
      }

      if (key === 'd' || key === 'D') {
        const v = currentVideo();
        if (v && typeof onToggleDone === 'function') {
          onToggleDone(v.id, v.status !== 'done');
          return true;
        }
        return false;
      }

      if (key === '[') {
        nudgeSidebar(-3);
        return true;
      }
      if (key === ']') {
        nudgeSidebar(3);
        return true;
      }

      return false;
    }

    function toggleLoop() {
      const st = getState();
      st.playerLoop = !st.playerLoop;
      playerYt?.setLoop?.(st.playerLoop);
      htmlMedia?.setLoop?.(st.playerLoop);
      refreshRailOnly();
      flashHud(st.playerLoop ? 'Loop on' : 'Loop off');
    }

    function mountAiSelectorIfNeeded() {
      const st = getState();
      if (!st.playerAiOpen) return;
      const langSel = document.getElementById('ch-player-lang-select');
      const dialectSel = document.getElementById('ch-player-dialect-select');
      const resetBtn = document.getElementById('ch-player-lang-reset');
      const scopeBadge = document.getElementById('ch-player-lang-scope');
      if (langSel && global.FlaptapTranslationPrefs && langSel.dataset.chBound !== '1') {
        langSel.dataset.chBound = '1';
        void global.FlaptapTranslationPrefs.ensureCatalog?.().then(() => {
          global.FlaptapTranslationPrefs.populateDualSelects({
            langSelect: langSel,
            dialectSelect: dialectSel,
            resetBtn,
            scopeBadge,
            featureId: 'channels',
          });
        });
        global.FlaptapTranslationPrefs.bindDualSelects({
          langSelect: langSel,
          dialectSelect: dialectSel,
          resetBtn,
          scopeBadge,
          featureId: 'channels',
          onChange: () => {
            const pill = document.getElementById('ch-player-lang-pill');
            if (pill) pill.textContent = getTranslationPref().shortLabel;
          },
        });
      }
      const slot = document.getElementById('ch-player-ai-slot');
      if (slot && global.FlaptapAiEngines && !slot.dataset.mounted) {
        slot.dataset.mounted = '1';
        global.FlaptapAiEngines.mount(slot);
      }
    }

    function buildDockHtml(v) {
      const st = getState();
      const review = st.videoReview.videoId === v.id ? st.videoReview : null;
      const itemsCount = review?.items?.length || v.reviewCount || 0;

      return `<div class="ch-dock-cluster ch-dock-tools" role="group" aria-label="Study tools">
          <button type="button" class="ch-dock-key ${st.playerLoop ? 'is-active' : ''}" data-ch-act="player-loop" aria-pressed="${Boolean(st.playerLoop)}" aria-label="Loop" title="Loop · R">${ICON.reset}</button>
          <button type="button" class="ch-dock-key ch-dock-count ${st.playerDrawerOpen ? 'is-active' : ''}" data-ch-act="player-drawer" aria-label="Study panel" title="Study panel · T"><span class="ch-dock-count-icon">${ICON.shelf}</span><b>${itemsCount}</b></button>
          <button type="button" class="ch-dock-key" data-ch-act="open-in-studio" data-video="${esc(v.id)}" aria-label="Open in Media Hub" title="Open in Media Hub">${ICON.sparkle}</button>
          <button type="button" class="ch-dock-key ${st.playerShortcuts ? 'is-active' : ''}" data-ch-act="player-shortcuts" aria-label="Keyboard shortcuts" title="Keyboard shortcuts · ?">${ICON.keyboard}</button>
          <a class="ch-dock-key" href="${esc(v.sourceUrl)}" target="_blank" rel="noopener" aria-label="Open original" title="Open original source">${ICON.ext}</a>
        </div>`;
    }

    /* ---------- Left value rail: speed · seek step (value circle + spinner) ---------- */

    const SEEK_OPTIONS = Array.from({ length: SEEK_STEP_MAX - SEEK_STEP_MIN + 1 }, (_, i) => SEEK_STEP_MIN + i);
    const MENU_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';

    let menuDismissBound = false;

    // Clicking anywhere outside a value pill dismisses its spinner without
    // touching the player state.
    function ensureMenuDismiss() {
      if (menuDismissBound) return;
      menuDismissBound = true;
      document.addEventListener(
        'mousedown',
        (e) => {
          if (!getState().playerMenu) return;
          if (e.target?.closest?.('.ch-vrail-pill')) return;
          setValueMenu('');
        },
        true,
      );
    }

    function setValueMenu(kind) {
      const st = getState();
      const next = kind || '';
      if ((st.playerMenu || '') === next) return;
      st.playerMenu = next;
      refreshRailOnly();
      if (next) {
        ensureMenuDismiss();
        requestAnimationFrame(() => {
          const menu = document.querySelector('.ch-value-menu');
          const target = menu?.querySelector('.ch-value-option[aria-checked="true"]') || menu?.querySelector('.ch-value-option');
          try {
            target?.focus({ preventScroll: true });
          } catch {}
        });
      }
    }

    function buildValueMenuHtml(kind) {
      const st = getState();
      if (st.playerMenu !== kind) return '';
      const isRate = kind === 'rate';
      const current = isRate ? Number(st.playerRate) || 1 : getSeekStep();
      const options = isRate ? RATE_OPTIONS : SEEK_OPTIONS;
      const label = isRate ? 'Playback speed' : 'Back / forward step';
      return `<div class="ch-value-menu" role="menu" aria-label="${label}">
        ${options
          .map((option) => {
            const selected = Math.abs(option - current) < 0.001;
            const text = isRate ? formatRateValue(option) : `${option}s`;
            return `<button type="button" role="menuitemradio" aria-checked="${selected}" class="ch-value-option${selected ? ' is-selected' : ''}" data-ch-act="${isRate ? 'rate-select' : 'seek-select'}" data-value="${option}" tabindex="${selected ? '0' : '-1'}">
              <span>${text}</span>${selected ? MENU_CHECK : ''}
            </button>`;
          })
          .join('')}
      </div>`;
    }

    // Two vertical pills on the left edge: the circle shows the current value and
    // opens the spinner; the glyph below names the control.
    function buildValueRailHtml() {
      const st = getState();
      const rate = Number(st.playerRate) || 1;
      const seek = getSeekStep();
      const pill = (kind, value, active, icon, label) => `<div class="ch-vrail-pill${active ? ' is-active' : ''}${st.playerMenu === kind ? ' is-open' : ''}">
          <button type="button" class="ch-vrail-badge" data-ch-act="${kind}-menu" aria-haspopup="menu" aria-expanded="${st.playerMenu === kind}" aria-label="${label}: ${value}. Choose a value">${value}</button>
          <span class="ch-vrail-icon" aria-hidden="true">${icon}</span>
          ${buildValueMenuHtml(kind)}
        </div>`;
      return `<div id="ch-value-rail" class="ch-vrail" role="group" aria-label="Playback values">
        ${pill('rate', formatRateValue(rate), Math.abs(rate - 1) > 0.001, ICON.gauge, 'Playback speed')}
        ${pill('seek', `${seek}s`, seek !== SEEK_STEP_DEFAULT, ICON.skip, 'Back / forward step')}
      </div>`;
    }

    // Vertical queue rail pinned to the right of the video: up = previous clip,
    // down = next clip (no completion), check = complete this clip and advance.
    function buildQueueRailHtml(v, idx) {
      const isDone = v.status === 'done';
      const justDone = getState().lastDoneId === v.id;
      const atFirst = idx <= 0 && (getDetail()?.pagination?.page || 1) <= 1;
      return `<div id="ch-queue-rail" class="ch-qrail" role="group" aria-label="Queue controls">
        <button type="button" class="ch-qrail-btn" data-ch-act="player-prev" ${atFirst ? 'disabled' : ''} aria-label="Previous video" title="Previous video · ↑">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4.5h8"/><path d="m6 14.5 6-6 6 6"/></svg>
        </button>
        <button type="button" class="ch-qrail-btn" data-ch-act="player-next" aria-label="Next video" title="Next video · ↓">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9.5 6 6 6-6"/><path d="M8 19.5h8"/></svg>
        </button>
        <button type="button" class="ch-qrail-btn ch-qrail-done ${isDone ? 'is-done' : ''} ${justDone ? 'is-burst' : ''}" data-ch-act="player-done-next" data-video="${esc(v.id)}" aria-pressed="${isDone}" aria-label="${isDone ? 'Completed — go to next video' : 'Mark complete and go to next video'}" title="${isDone ? 'Completed — go to next video' : 'Mark complete and go to next video'}">
          ${ICON.check}
        </button>
      </div>`;
    }

    function buildShortcutsHtml() {
      const seekStep = getSeekStep();
      const rows = [
        ['← / →', `Back / forward ${seekStep}s`],
        ['Shift ← →', 'Nudge 0.25s'],
        ['Alt ← →', 'Jump 10s'],
        ['↑ / ↓', 'Previous / next video'],
        ['Space', 'Play / pause'],
        ['Shift . ,', 'Speed ±0.25'],
        ['0', 'Normal speed'],
        ['R', 'Loop'],
        ['M', 'Mute'],
        ['F', 'Fullscreen'],
        ['T', 'Cycle study tab'],
        ['D', 'Toggle complete'],
        ['[ / ]', 'Panel width'],
        ['Esc', 'Close player'],
      ];
      return `<div id="ch-shortcuts-sheet" class="ch-shortcuts-sheet" ${getState().playerShortcuts ? '' : 'hidden'} role="dialog" aria-modal="false" aria-label="Keyboard shortcuts">
        <div class="ch-shortcuts-head">
          <span>Keyboard</span>
          <button type="button" class="ch-icon-btn ch-icon-btn-xs" data-ch-act="player-shortcuts" aria-label="Close shortcuts">${ICON.close}</button>
        </div>
        <div class="ch-shortcuts-grid">
          ${rows
            .map(
              ([keys, desc]) =>
                `<div class="ch-shortcut-row"><kbd>${esc(keys)}</kbd><span>${esc(desc)}</span></div>`,
            )
            .join('')}
        </div>
      </div>`;
    }

    function renderExpressionsTab(v, review) {
      const st = getState();
      const status = review?.status || v.reviewStatus || '';
      const items = review?.items || [];
      const extracting = status === 'pending' || status === 'running';
      const langPref = getTranslationPref();

      const headerBar = `<div class="ch-reel-shelf-head">
        <span>${ICON.shelf}<b>Extracted Expressions (${items.length})</b></span>
        <div class="ch-shelf-actions">
          <button type="button" class="ch-btn ch-btn-primary ch-btn-sm" data-ch-act="review-extract" data-video="${esc(v.id)}" data-force="1" ${extracting ? 'disabled' : ''}>
            ${extracting ? '<span class="ch-btn-spin"></span><span>Extracting…</span>' : `${ICON.sparkle}<span>${items.length ? 'Re-extract' : 'Extract with AI'}</span>`}
          </button>
        </div>
      </div>`;

      let cardsHtml = '';
      if (items.length) {
        const freshCls = st.freshAnimateVideoId === v.id ? 'is-fresh' : '';
        const refreshBanner = extracting
          ? `<div class="ch-reel-refresh-bar"><span class="ch-btn-spin"></span><span>Re-analyzing into ${esc(langPref.displayLabel)}…</span></div>`
          : '';

        cardsHtml = `${refreshBanner}<div class="ch-reel-lines ${extracting ? 'is-refreshing' : ''}">${items
          .map((item, idx) => {
            const examples = Array.isArray(item.examples) ? item.examples : [];
            const playing = Boolean(st.activeClipId && st.activeClipId === item.id);
            const isSaved = st.vaultedIds.has(item.id);
            const rangeLabel = global.FlaptapChannelsReview.fmtClipRange(item.startSec, item.endSec);
            const revBtn = global.FlaptapReviewCounter?.buttonHtml
              ? global.FlaptapReviewCounter.buttonHtml({
                  id: item.id,
                  count: Math.max(1, Number(item.reviewCount) || 1),
                  size: 'sm',
                })
              : `<button type="button" class="ch-rev-btn is-sm" data-ch-log-review="${esc(item.id)}">${item.reviewCount || 1}×</button>`;

            return `<article class="ch-reel-line ${freshCls} ${playing ? 'is-playing' : ''}" data-review-id="${esc(item.id)}" style="--ch-stagger:${Math.min(idx, 8)}">
              <div class="ch-reel-line-top">
                <div class="ch-review-badges">
                  <span class="ch-kind-chip is-${esc(item.kind)}">${esc(global.FlaptapChannelsReview.kindLabel(item.kind))}</span>
                </div>
                <div class="ch-reel-line-btns">
                  ${revBtn}
                  <button type="button" class="ch-speak-pill" data-ch-speak-text="${esc(item.text)}" title="Pronounce">${ICON.audio}</button>
                  <button type="button" class="ch-audio-btn ${playing ? 'is-playing' : ''}" data-ch-hear="${esc(item.id)}" title="Play clip">${ICON.play}<span>${esc(rangeLabel)}</span></button>
                  <button type="button" class="ch-icon-btn ch-icon-btn-xs ${isSaved ? 'is-saved' : ''}" data-ch-review-vault="${esc(item.id)}" title="Save to Vocabulary">${isSaved ? ICON.check : ICON.plus}</button>
                </div>
              </div>
              <div class="ch-reel-line-title">
                <strong dir="ltr">${esc(item.text)}</strong>
                ${item.ipa ? `<span class="ch-review-ipa" dir="ltr">${esc(item.ipa)}</span>` : ''}
              </div>
              ${
                item.translation || item.meaning
                  ? `<div class="ch-reel-meaning-box">
                      ${item.translation ? `<p class="ch-tr" dir="auto">${esc(item.translation)}</p>` : ''}
                      ${item.meaning ? `<p class="ch-meaning" dir="auto">${esc(item.meaning)}</p>` : ''}
                    </div>`
                  : ''
              }
              ${
                examples.length
                  ? `<div class="ch-reel-examples">${examples
                      .slice(0, 2)
                      .map(
                        (ex) => `<div class="ch-example-row is-compact">
                          <button type="button" class="ch-example-speak" data-ch-speak-text="${esc(ex.en)}" title="Pronounce example">${ICON.audio}</button>
                          <div class="ch-example-copy">
                            <span class="ch-example-en" dir="ltr">${esc(ex.en)}</span>
                            ${ex.tr ? `<span class="ch-example-tr" dir="auto">${esc(ex.tr)}</span>` : ''}
                          </div>
                        </div>`,
                      )
                      .join('')}</div>`
                  : ''
              }
              ${item.focusTip ? `<p class="ch-review-focus" dir="auto">${ICON.sparkle}<span>${esc(item.focusTip)}</span></p>` : ''}
            </article>`;
          })
          .join('')}</div>`;
      } else if (review?.loading || extracting) {
        cardsHtml = `<div class="ch-reel-shelf-loading"><span class="ch-btn-spin"></span><span>Analyzing &amp; translating into ${esc(langPref.displayLabel)}…</span></div>`;
      } else if (status === 'failed') {
        cardsHtml = `<div class="ch-reel-shelf-empty is-error"><p>${esc(review?.error || 'Could not extract expressions.')} Use <b>Paste Transcript</b> tab or add manually below.</p></div>`;
      } else {
        cardsHtml = `<div class="ch-reel-shelf-empty"><p>Press <b>Extract with AI</b> to pull grounded idioms, phrasal verbs, IPA, and clips in ${esc(langPref.displayLabel)}.</p></div>`;
      }

      const manualForm = `<details class="ch-addword-details ch-reel-addword">
        <summary>+ Add expression manually</summary>
        <form class="ch-addword-manual" data-ch-add-manual="${esc(v.id)}">
          <input name="text" placeholder="Expression (e.g. Bite the bullet)" required aria-label="Expression">
          <input name="translation" placeholder="${esc(langPref.displayLabel)} translation" aria-label="Translation">
          <input name="exampleEn" placeholder="Example sentence (optional)" aria-label="Example">
          <div style="display:flex;gap:8px;align-items:center;">
            <input name="startSec" id="ch-manual-start-sec" type="number" step="0.1" min="0" placeholder="Timestamp (sec)" style="max-width:140px;" aria-label="Start second">
            <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="grab-time">Use video time</button>
            <button class="ch-btn ch-btn-primary ch-btn-sm" type="submit" style="margin-inline-start:auto;">${ICON.plus}<span>Save (1×)</span></button>
          </div>
        </form>
      </details>`;

      return `${headerBar}${cardsHtml}${manualForm}`;
    }

    function renderNotesTab(v) {
      return `<div class="ch-player-notes-pane">
        <div class="ch-player-notes-head">
          <span>Personal study notes for this item</span>
          <span id="ch-notes-status" class="ch-notes-status">${esc(notesSavedStatus || 'Auto-saved')}</span>
        </div>
        <textarea id="ch-player-notes-input" class="ch-player-notes-area" data-video-id="${esc(v.id)}" placeholder="Write pronunciation reminders, timestamps, or situations where you'll use these idioms…">${esc(v.notes || '')}</textarea>
      </div>`;
    }

    function renderTranscriptTab(v, review) {
      const extracting = review?.status === 'pending' || review?.status === 'running';
      return `<div class="ch-player-transcript-pane">
        <p class="ch-muted">For TikTok, Instagram, X, or captionless videos — paste spoken text or captions below and the AI will extract grounded idioms, IPA, and examples.</p>
        <form class="ch-form" data-ch-manual-transcript="${esc(v.id)}">
          <textarea name="manualTranscript" rows="8" placeholder="Paste the video transcript, captions, or spoken lines here..." required></textarea>
          <div class="ch-sheet-actions">
            <button type="submit" class="ch-btn ch-btn-primary" ${extracting ? 'disabled' : ''}>
              ${extracting ? '<span class="ch-btn-spin"></span><span>Extracting…</span>' : `${ICON.sparkle}<span>Extract Idioms from Transcript</span>`}
            </button>
          </div>
        </form>
      </div>`;
    }

    function buildSideHtml(v, total) {
      const st = getState();
      const review = st.videoReview.videoId === v.id ? st.videoReview : null;
      const itemsCount = review?.items?.length || 0;
      const langPref = getTranslationPref();
      const activeTab = st.playerSideTab || 'expressions';

      return `<div class="ch-reel-side-head">
          <div>
            <span class="ch-eyebrow">${esc(v.platform || 'Media')} · #${v.queueOrderNumber} of ${total}</span>
            <h2 dir="auto">${esc(cleanShortTitle(v.title))}</h2>
          </div>
          <div class="ch-reel-side-head-actions">
            <button type="button" id="ch-player-lang-pill" class="ch-lang-badge" data-ch-act="toggle-player-ai">${esc(langPref.shortLabel)}</button>
            <button type="button" class="ch-icon-btn ch-icon-btn-sm ${st.playerAiOpen ? 'is-on' : ''}" data-ch-act="toggle-player-ai" title="AI &amp; Translation">${ICON.sparkle}</button>
            <button type="button" class="ch-icon-btn ch-player-collapse-btn" data-ch-act="collapse-side" aria-label="Hide study panel" title="Hide study panel">${CHEVRON_RIGHT}</button>
            <button type="button" class="ch-icon-btn ch-drawer-close-btn" data-ch-act="player-drawer" aria-label="Close drawer">${ICON.close}</button>
          </div>
        </div>

        ${
          st.playerAiOpen
            ? `<div class="ch-ai-drawer ch-settings-panel">
                <div class="ch-lang-drawer">
                  <div class="ch-lang-drawer-head">
                    <span>Translation language &amp; dialect</span>
                    <span id="ch-player-lang-scope" class="ch-lang-scope"></span>
                    <button type="button" id="ch-player-lang-reset" class="tp-reset-btn tp-reset-btn--inline" hidden>Use Global</button>
                  </div>
                  <div class="tp-dual-row">
                    <select id="ch-player-lang-select" class="ch-select-sm"></select>
                    <select id="ch-player-dialect-select" class="ch-select-sm tp-dialect-select"></select>
                  </div>
                </div>
                <div id="ch-player-ai-slot"></div>
              </div>`
            : ''
        }

        ${buildModeWheelHtml(activeTab, itemsCount)}

        <div class="ch-reel-shelf">
          ${
            activeTab === 'notes'
              ? renderNotesTab(v)
              : activeTab === 'transcript'
                ? renderTranscriptTab(v, review)
                : renderExpressionsTab(v, review)
          }
        </div>`;
    }

    function refreshSide(opts = {}) {
      const st = getState();
      const detail = getDetail();
      if (!st.playerOpen || !detail) return;
      const host = document.getElementById('ch-player-host');
      const v = currentVideo();
      if (!host || !v) return;
      const side = host.querySelector('#ch-player-side');
      if (side) {
        const prevScroll = side.scrollTop;
        side.innerHTML = buildSideHtml(v, detail.stats.totalVideos);
        side.scrollTop = prevScroll;
        initModeWheel(side);
        if (Number.isFinite(opts.wheelFrom) && Number.isFinite(opts.wheelTo) && opts.wheelFrom !== opts.wheelTo) {
          const arc = side.querySelector('.ch-mode-wheel-arc');
          if (arc) {
            arc.style.transform = `rotate(${opts.wheelFrom * 120}deg)`;
            void arc.offsetWidth;
            arc.style.transform = `rotate(${opts.wheelTo * 120}deg)`;
          }
        }
        mountAiSelectorIfNeeded();
        syncActiveClipDom(st.activeClipId);
      }
      refreshRailOnly();
    }

    function refreshRailOnly() {
      const st = getState();
      const detail = getDetail();
      if (!st.playerOpen || !detail) return;
      const idx = Math.max(0, currentIndex());
      const v = detail.videos?.[idx];
      if (!v) return;
      const dock = document.getElementById('ch-player-rail');
      if (dock) dock.innerHTML = buildDockHtml(v);
      const rail = document.getElementById('ch-queue-rail');
      if (rail) rail.innerHTML = buildQueueRailHtml(v, idx);
      const values = document.getElementById('ch-value-rail');
      if (values) values.outerHTML = buildValueRailHtml();
    }

    function render() {
      const host = ensurePlayerHost();
      const st = getState();
      const detail = getDetail();
      if (!st.playerOpen || !detail) {
        playerYt?.destroy();
        htmlMedia?.destroy();
        host.innerHTML = '';
        return;
      }

      const list = detail.videos || [];
      const idx = Math.max(0, currentIndex());
      const v = list[idx];
      if (!v) return close();

      if (!st.playerSideWidthPct) st.playerSideWidthPct = loadSavedWidth();
      if (st.playerSideCollapsed == null) st.playerSideCollapsed = loadSavedRail();
      if (!st.playerSeekStep) st.playerSeekStep = loadSeekStep();
      const s = detail.stats;
      const sameVideoMounted = st.playerIframeId === v.id && host.querySelector('#ch-player-iframe-slot');

      if (sameVideoMounted) {
        refreshSide();
        const topStats = host.querySelector('#ch-player-top-stats');
        if (topStats) {
          topStats.innerHTML = `<span><b>${s.completedVideos}</b>/${s.totalVideos} (${s.completionPct}%)</span>${statusChip(v.status, v.isUpNext)}`;
        }
        host.querySelector('#ch-player-shell')?.classList.toggle('is-drawer-open', st.playerDrawerOpen);
        return;
      }

      st.playerIframeId = v.id;
      const isPortrait = v.isShort !== false && !/youtube$/i.test(v.platform || '');
      const aspectCls = isPortrait ? 'is-portrait' : 'is-landscape';
      const curPct = st.playerSideWidthPct || DEFAULT_SIDE_PCT;
      const collapsed = Boolean(st.playerSideCollapsed);

      host.innerHTML = `<div id="ch-player-shell" class="ch-player-overlay ${st.playerDrawerOpen ? 'is-drawer-open' : ''}" style="--ch-side-width:${curPct}%" role="dialog" aria-modal="true" aria-label="Study Radar Studio Player">
        <header class="ch-player-top">
          <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="close-player">${ICON.back}<span>Back</span></button>
          <div class="ch-player-title">
            <strong>${esc(detail.title)}</strong>
            <span>#${v.queueOrderNumber} · <bdi dir="auto">${esc(cleanShortTitle(v.title))}</bdi></span>
          </div>
          <div id="ch-player-top-stats" class="ch-player-top-stats">
            <span><b>${s.completedVideos}</b>/${s.totalVideos} (${s.completionPct}%)</span>
            ${statusChip(v.status, v.isUpNext)}
          </div>
        </header>
        <div id="ch-player-body" class="ch-player-body${collapsed ? ' is-side-collapsed' : ''}">
          <div class="ch-reel-stage">
            <div class="ch-video-column ${aspectCls}">
              ${buildValueRailHtml()}
              <div id="ch-player-iframe-slot" class="ch-reel-frame"></div>
              ${buildQueueRailHtml(v, idx)}
            </div>
            <div id="ch-player-rail" class="ch-reel-dock">${buildDockHtml(v)}</div>
            <div id="ch-player-hud" class="ch-player-hud" aria-live="polite"></div>
            ${buildShortcutsHtml()}
          </div>
          <div id="ch-split-resizer" class="ch-split-resizer" role="separator" aria-orientation="vertical" aria-label="Resize extraction sidebar (video stays at least ${MIN_VIDEO_PCT}%)" aria-valuemin="0" aria-valuemax="${MAX_SIDE_PCT}" aria-valuenow="${Math.round(curPct)}" tabindex="0" title="Drag to resize the study panel · Drag fully to the edge to hide it · Double-click to reset to ${DEFAULT_SIDE_PCT}%">
            <span class="ch-split-grip" aria-hidden="true"></span>
            <span id="ch-split-badge" class="ch-split-badge" hidden>${100 - DEFAULT_SIDE_PCT}% video · ${DEFAULT_SIDE_PCT}% panel</span>
            <button type="button" id="ch-side-expand" class="ch-split-expand" aria-label="Show study panel" title="Show study panel">${CHEVRON_LEFT}</button>
          </div>
          <div class="ch-drawer-backdrop" data-ch-act="player-drawer" aria-hidden="true"></div>
          <aside id="ch-player-side" class="ch-reel-side">${buildSideHtml(v, s.totalVideos)}</aside>
        </div>
      </div>`;

      initResizer();
      initModeWheel();
      mountMedia(v);
      mountAiSelectorIfNeeded();
      ensureFocusGuard();
      scheduleFocusReclaim();
    }

    function open(videoId) {
      const detail = getDetail();
      const st = getState();
      const list = detail?.videos || [];
      const target = list.find((v) => v.id === videoId) || detail?.upNextVideo || list[0];
      if (!target) return toast('No items to play yet.');
      st.playerOpen = true;
      st.playerVideoId = target.id;
      st.playerError = false;
      st.playerDrawerOpen = false;
      st.playerShortcuts = false;
      st.playerMenu = '';
      st.playerSideTab = st.playerSideTab || 'expressions';
      st.activeClipId = '';
      document.body.classList.add('ch-player-lock');
      render();
      void deps.loadVideoReview(target.id);
    }

    function close() {
      const st = getState();
      if (!st.playerOpen) return;
      flushPlayerSplit();
      st.playerOpen = false;
      st.playerVideoId = '';
      st.playerIframeId = '';
      st.playerError = false;
      st.playerDrawerOpen = false;
      st.playerShortcuts = false;
      st.playerMenu = '';
      st.activeClipId = '';
      if (st.videoReview.timer) clearTimeout(st.videoReview.timer);
      st.videoReview = { videoId: '', status: '', items: [], error: '', loading: false, timer: null };
      playerYt?.destroy();
      htmlMedia?.destroy();
      speech?.stop();
      document.body.classList.remove('ch-player-lock', 'is-ch-resizing');
      const host = document.getElementById('ch-player-host');
      if (host) host.innerHTML = '';
      onAfterClose();
    }

    function step(delta) {
      const st = getState();
      const detail = getDetail();
      const list = detail?.videos || [];
      const idx = currentIndex();
      if (idx < 0) return;
      const nextIdx = idx + delta;
      if (nextIdx >= 0 && nextIdx < list.length) {
        const nextVideo = list[nextIdx];
        st.playerVideoId = nextVideo.id;
        st.playerError = false;
        st.playerMenu = '';
        st.activeClipId = '';
        render();
        flashHud(`#${nextVideo.queueOrderNumber}`, delta > 0 ? 'Next video' : 'Previous video');
        void deps.loadVideoReview(st.playerVideoId);
        return;
      }

      const p = detail?.pagination;
      if (delta > 0 && p && p.page < p.totalPages) {
        void onStepPage(p.page + 1, 'first');
      } else if (delta < 0 && p && p.page > 1) {
        void onStepPage(p.page - 1, 'last');
      } else {
        toast(delta < 0 ? 'Already at the first item.' : 'You reached the end of this feed.');
      }
    }

    function handleClick(e) {
      const t = e.target;
      const tabBtn = t.closest('[data-ch-player-tab]');
      if (tabBtn) {
        selectSideMode(tabBtn.dataset.chPlayerTab || 'expressions');
        return true;
      }
      const actEl = t.closest('[data-ch-act]');
      const act = actEl?.dataset.chAct;
      if (act === 'cycle-mode') { cycleSideMode(1); return true; }
      if (act === 'collapse-side') { setSideCollapsed(true, true); return true; }
      if (act === 'player-loop') { toggleLoop(); return true; }
      if (act === 'player-rate') { cycleRate(); return true; }
      if (act === 'player-rate-up') { nudgeRate(1); return true; }
      if (act === 'player-rate-down') { nudgeRate(-1); return true; }
      if (act === 'player-rate-reset') { applyRate(1); return true; }
      if (act === 'rate-menu') { setValueMenu(getState().playerMenu === 'rate' ? '' : 'rate'); return true; }
      if (act === 'seek-menu') { setValueMenu(getState().playerMenu === 'seek' ? '' : 'seek'); return true; }
      if (act === 'rate-select') {
        const value = Number(actEl.dataset.value);
        setValueMenu('');
        applyRate(Number.isFinite(value) ? value : 1);
        return true;
      }
      if (act === 'seek-select') {
        const value = Number(actEl.dataset.value);
        setValueMenu('');
        setSeekStep(Number.isFinite(value) ? value : SEEK_STEP_DEFAULT);
        return true;
      }
      if (act === 'player-shortcuts') { toggleShortcuts(); return true; }
      if (act === 'grab-time') {
        const inp = document.getElementById('ch-manual-start-sec');
        if (inp) inp.value = String(Math.round(getCurrentPlaybackTime() * 10) / 10);
        return true;
      }
      if (act === 'open-in-studio') {
        const v = currentVideo();
        if (v?.sourceUrl) {
          close();
          global.FlaptapRouter?.navigate?.('media-hub');
          setTimeout(() => {
            const inp = document.getElementById('youtube-url-input');
            if (inp) {
              inp.value = v.sourceUrl;
              inp.dispatchEvent(new Event('input', { bubbles: true }));
              inp.focus();
            }
          }, 80);
        }
        return true;
      }
      return false;
    }

    return {
      open,
      close,
      step,
      render,
      refreshSide,
      refreshRailOnly,
      seekTo,
      isPlayingClip,
      pauseMedia,
      applySideWidth,
      nudgeSidebar,
      handleClick,
      handleKeydown,
      togglePlay,
      seekRelative,
      nudgeRate,
      applyRate,
      toggleMute,
      toggleFullscreen,
      toggleShortcuts,
      flashHud,
      handleReviewLogged: onReviewLogged,
      handleVaultSaved: onVaultSaved,
    };
  }

  global.FlaptapChannelsPlayer = {
    createController,
  };
})(window);
