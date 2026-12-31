/* ==========================================================================
   FLAPTAP STUDIO — MULTI-LAYOUT ENGINE & FLOATING VIDEO WINDOW
   Zero-Remount CSS Grid Orchestration · GPU FLIP Transitions · Pro PiP Float
   4 Desktop Layouts · 4 Mobile Layouts · Split Resizer · Floating Video
   ========================================================================== */

(function () {
  'use strict';

  const STORAGE_DESKTOP_KEY = 'flaptap_studio_layout';
  const STORAGE_MOBILE_KEY = 'flaptap_studio_layout_mobile';
  const STORAGE_SPLITS_KEY = 'flaptap_studio_split_widths';
  const STORAGE_FLOAT_VIDEO_KEY = 'flaptap_studio_float_video';
  const STORAGE_FLOAT_RECT_KEY = 'flaptap_studio_float_rect';
  const STORAGE_CONSOLE_POS_KEY = 'flaptap_studio_console_pos';
  const STORAGE_CONSOLE_COLLAPSED_KEY = 'flaptap_studio_console_collapsed';

  const LEGACY_LAYOUT_MAP = {
    side: 'theater',
    top: 'theater',
    transcript: 'theater',
    'cinema-stack': 'theater',
    cockpit: 'theater',
    zen: 'theater',
    'reader-only': 'theater',
  };

  const DEFAULT_SPLITS = {
    theater: 62,
    'split-right': 40,
  };

  const FLOAT_SIZE_PRESETS = [
    { id: 'S', label: 'Small', width: 360 },
    { id: 'M', label: 'Medium', width: 448 },
    { id: 'L', label: 'Large', width: 580 },
  ];

  // `reader-only` is an internal floating-video state that removes the docked video pane.
  // `minimal` is Minimal Paragraph Mode: the text as paragraphs, no docked video.
  // `focus` shows only the active sentence, large, under the video.
  const DESKTOP_LAYOUTS = [
    {
      id: 'theater',
      tag: '62 / 38',
      en: { name: 'Theater', desc: 'Large video, all the lines beside it' },
      ar: { name: 'مسرح', desc: 'فيديو عريض يساراً وقائمة الجمل يميناً' },
    },
    {
      id: 'split-right',
      tag: '40 / 60',
      en: { name: 'Mirror', desc: 'Lines first and wider, video on the right' },
      ar: { name: 'معكوس', desc: 'الجمل يساراً للقراءة والفيديو يميناً' },
    },
    {
      id: 'focus',
      tag: 'One line',
      en: { name: 'Focus', desc: 'One big sentence at a time under the video' },
      ar: { name: 'Focus', desc: 'One big sentence at a time under the video' },
    },
    {
      id: 'minimal',
      tag: 'Text only',
      en: { name: 'Minimal', desc: 'Read the text as paragraphs, no video' },
      ar: { name: 'قراءة صافية', desc: 'فقرات متصلة بدون قوائم أو بطاقات' },
    },
    {
      id: 'cinema',
      tag: 'Full screen',
      en: { name: 'Cinema', desc: 'Video fills the screen, lines and controls on top' },
      ar: { name: 'Cinema', desc: 'Video fills the screen, lines and controls on top' },
    },
  ];

  const MOBILE_LAYOUTS = [
    {
      id: 'docked',
      tag: 'Pinned',
      en: { name: 'Pinned Top', desc: 'Compact video pinned top, free-scroll lines' },
      ar: { name: 'مثبت علوي', desc: 'فيديو مدمج بالأعلى وقائمة جمل مريحة' },
    },
    {
      id: 'mini',
      tag: 'Max Text',
      en: { name: 'Audio Mini', desc: 'Hides video box for maximum reading space' },
      ar: { name: 'شريط مصغر', desc: 'إخفاء الفيديو لأكبر مساحة قراءة وترديد' },
    },
    {
      id: 'scroll-dock',
      tag: 'Thumb Bar',
      en: { name: 'Thumb Dock', desc: 'Video scrolls smoothly, controls stay bottom' },
      ar: { name: 'تحكم سفلي', desc: 'تمرير طبيعي للفيديو وشريط تحكم سفلي ثابت' },
    },
    {
      id: 'zen',
      tag: 'Spotlight',
      en: { name: 'Teleprompter', desc: 'Spotlight active line with bottom controls' },
      ar: { name: 'تلقين', desc: 'تمييز الجملة النشطة مع شريط تحكم سفلي' },
    },
  ];

  const DESKTOP_IDS = new Set(DESKTOP_LAYOUTS.map((l) => l.id));
  const MOBILE_IDS = new Set(MOBILE_LAYOUTS.map((l) => l.id));

  const state = {
    desktopLayout: 'theater',
    lastDockedDesktopLayout: 'theater',
    mobileLayout: 'docked',
    floatingVideo: false,
    floatRect: loadSavedFloatRect(),
    consolePos: loadSavedConsolePos(),
    consoleCollapsed: loadSavedConsoleCollapsed(),
    splits: loadSavedSplits(),
    uiLang: 'en',
    lastViewportIsMobile: null,
    morphTimer: null,
    resizerBound: false,
    floatBound: false,
    resizeObserver: null,
    onChangeCallback: null,
    onClosePopoverCallback: null,
  };

  function normalizeDesktopLayout(raw) {
    const val = String(raw || '').trim().toLowerCase();
    const mapped = LEGACY_LAYOUT_MAP[val] || val;
    return DESKTOP_IDS.has(mapped) ? mapped : 'theater';
  }

  function normalizeMobileLayout(raw) {
    const val = String(raw || '').trim().toLowerCase();
    return MOBILE_IDS.has(val) ? val : 'docked';
  }

  function isMobileViewport() {
    const w = window.innerWidth || document.documentElement.clientWidth || 1024;
    const h = window.innerHeight || document.documentElement.clientHeight || 768;
    return w <= 768 && h >= 551;
  }

  function loadSavedSplits() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_SPLITS_KEY) || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveSplits() {
    try {
      localStorage.setItem(STORAGE_SPLITS_KEY, JSON.stringify(state.splits));
    } catch {}
  }

  function loadSavedFloatRect() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_FLOAT_RECT_KEY) || 'null');
      if (parsed && typeof parsed === 'object') {
        return {
          x: Number.isFinite(Number(parsed.x)) ? Number(parsed.x) : null,
          y: Number.isFinite(Number(parsed.y)) ? Number(parsed.y) : null,
          width: Number.isFinite(Number(parsed.width)) ? Number(parsed.width) : null,
          ghost: Boolean(parsed.ghost),
        };
      }
    } catch {}
    return { x: null, y: null, width: null, ghost: false };
  }

  function saveFloatRect() {
    try {
      localStorage.setItem(STORAGE_FLOAT_RECT_KEY, JSON.stringify(state.floatRect));
    } catch {}
  }

  function loadSavedConsolePos() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_CONSOLE_POS_KEY) || 'null');
      if (parsed && typeof parsed === 'object' && Number.isFinite(Number(parsed.x)) && Number.isFinite(Number(parsed.bottom))) {
        return { x: Number(parsed.x), bottom: Number(parsed.bottom) };
      }
    } catch {}
    return null;
  }

  function saveConsolePos() {
    try {
      if (state.consolePos) {
        localStorage.setItem(STORAGE_CONSOLE_POS_KEY, JSON.stringify(state.consolePos));
      } else {
        localStorage.removeItem(STORAGE_CONSOLE_POS_KEY);
      }
    } catch {}
  }

  function loadSavedConsoleCollapsed() {
    try {
      return localStorage.getItem(STORAGE_CONSOLE_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  }

  function isConsoleFloatingMode() {
    if (isFloatingVideoActive() || hasVideoMedia()) return false;
    if (!isMobileViewport() && state.desktopLayout === 'reader-only') return true;
    return false;
  }

  function syncFloatingVideoFabPosition() {
    const floatFab = document.getElementById('studio-float-video-fab');
    if (!floatFab || floatFab.hidden) return;
    const isSplitAi = document.documentElement.getAttribute('data-ai-chat-mode') === 'split';
    if (isSplitAi) {
      floatFab.style.removeProperty('--sfv-fab-bottom');
      return;
    }
    const aiFab = document.getElementById('ft-ai-fab');
    const isMobile = (window.innerWidth || 1024) <= 768;
    const edgeBottom = isMobile ? 14 : 20;
    if (aiFab && !aiFab.hidden) {
      const aiH = Math.round(aiFab.getBoundingClientRect().height || (isMobile ? 42 : 46));
      floatFab.style.setProperty(
        '--sfv-fab-bottom',
        `calc(${edgeBottom + aiH + 10}px + env(safe-area-inset-bottom, 0px))`,
      );
    } else {
      floatFab.style.setProperty(
        '--sfv-fab-bottom',
        `calc(${edgeBottom}px + env(safe-area-inset-bottom, 0px))`,
      );
    }
  }

  function mountMediaConsoleInPip(enable) {
    const consoleEl = document.getElementById('studio-media-console');
    const playerCard = document.querySelector('.player-frame-card');
    const deck = document.querySelector('.studio-deck');
    if (!consoleEl || !playerCard) return;

    if (enable) {
      if (consoleEl.parentElement !== playerCard) {
        const resizeHandle = document.getElementById('float-video-resize-handle');
        playerCard.insertBefore(consoleEl, resizeHandle && resizeHandle.parentElement === playerCard ? resizeHandle : null);
      }
    } else if (deck && consoleEl.parentElement !== deck) {
      deck.insertBefore(consoleEl, playerCard.nextSibling);
    }
  }

  function applyFloatingConsoleState() {
    const consoleEl = document.getElementById('studio-media-console');
    const dragGrip = document.getElementById('float-console-drag-handle');
    const collapseBtn = document.getElementById('float-console-collapse-btn');
    const miniPlayBtn = document.getElementById('float-console-mini-play-btn');
    const inPip = isFloatingVideoActive();
    const isFloating = !inPip && isConsoleFloatingMode();

    if (dragGrip) dragGrip.hidden = !isFloating;
    if (collapseBtn) {
      collapseBtn.hidden = !(isFloating || inPip);
      collapseBtn.setAttribute('aria-expanded', state.consoleCollapsed ? 'false' : 'true');
      collapseBtn.title = state.consoleCollapsed ? 'Expand control bar' : 'Minimize control bar';
    }
    if (miniPlayBtn) {
      miniPlayBtn.hidden = !(isFloating && state.consoleCollapsed);
    }

    if (!consoleEl) return;
    consoleEl.classList.toggle('is-console-floating', isFloating);
    consoleEl.classList.toggle('is-console-in-pip', inPip);
    consoleEl.classList.toggle('is-console-collapsed', Boolean((isFloating || inPip) && state.consoleCollapsed));

    if (!isFloating || !state.consolePos) {
      consoleEl.style.removeProperty('--console-float-x');
      consoleEl.style.removeProperty('--console-float-tx');
      consoleEl.style.removeProperty('--console-float-bottom');
      return;
    }

    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const rect = consoleEl.getBoundingClientRect();
    const cw = Math.max(240, rect.width || 680);
    const ch = Math.max(40, rect.height || 96);
    const clampedX = Math.round(Math.max(12, Math.min(vw - cw - 12, state.consolePos.x)));
    const clampedBottom = Math.round(Math.max(12, Math.min(vh - ch - 60, state.consolePos.bottom)));
    state.consolePos = { x: clampedX, bottom: clampedBottom };
    consoleEl.style.setProperty('--console-float-x', `${clampedX}px`);
    consoleEl.style.setProperty('--console-float-tx', '0px');
    consoleEl.style.setProperty('--console-float-bottom', `${clampedBottom}px`);
  }

  function getWorkspace() {
    return document.getElementById('studio-main-content');
  }

  /** Layouts that already show only text, or a tiny picture, have no video to hide. */
  function canHideVideo() {
    if (!hasVideoMedia()) return false;
    return isMobileViewport() ? state.mobileLayout !== 'mini' : !['reader-only', 'minimal'].includes(state.desktopLayout);
  }

  function hasVideoMedia() {
    const item = window.studioState?.item;
    if (item?.media?.mediaKind === 'audio') return false;
    return Boolean(item?.videoId || item?.media?.hasVideo);
  }

  function isVideoPaneRemoved() {
    const ws = getWorkspace();
    const mobile = isMobileViewport();
    const layoutRemoved = mobile
      ? state.mobileLayout === 'mini'
      : state.desktopLayout === 'reader-only' || state.desktopLayout === 'minimal';
    const hiddenFlag = Boolean(window.studioState?.videoHidden) || ws?.getAttribute('data-video-hidden') === '1';
    return layoutRemoved || hiddenFlag;
  }

  function isFloatingVideoActive() {
    return Boolean(state.floatingVideo && isVideoPaneRemoved());
  }

  function resolveSizeLabel(width) {
    if (width <= 390) return 'S';
    if (width >= 510) return 'L';
    return 'M';
  }

  function clampFloatRect(rawRect = state.floatRect) {
    const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement.clientHeight || 800;
    const minW = Math.min(320, Math.max(240, vw - 24));
    const maxW = Math.max(minW, Math.min(680, vw - 24));
    const defaultW = vw <= 640 ? Math.min(296, maxW) : Math.min(448, maxW);
    const width = Math.round(
      Math.max(minW, Math.min(maxW, Number.isFinite(Number(rawRect?.width)) && Number(rawRect.width) > 0 ? Number(rawRect.width) : defaultW)),
    );
    const consoleEl = document.getElementById('studio-media-console');
    const cardEl = document.querySelector('.player-frame-card');
    const measuredConsoleH =
      consoleEl && cardEl && consoleEl.parentElement === cardEl
        ? consoleEl.getBoundingClientRect().height
        : 0;
    const consoleEstH = measuredConsoleH > 20 ? Math.round(measuredConsoleH) : state.consoleCollapsed ? 42 : 112;
    const estHeight = Math.round((width * 9) / 16) + 34 + consoleEstH;

    const minX = 12;
    const maxX = Math.max(minX, vw - width - 12);
    const minY = 56;
    const maxY = Math.max(minY, vh - estHeight - 12);

    const defaultX = Math.max(minX, vw - width - 20);
    const defaultY = Math.min(maxY, minY + 10);

    const x = Math.round(
      Math.max(minX, Math.min(maxX, Number.isFinite(Number(rawRect?.x)) && rawRect.x !== null ? Number(rawRect.x) : defaultX)),
    );
    const y = Math.round(
      Math.max(minY, Math.min(maxY, Number.isFinite(Number(rawRect?.y)) && rawRect.y !== null ? Number(rawRect.y) : defaultY)),
    );

    return {
      x,
      y,
      width,
      ghost: Boolean(rawRect?.ghost),
    };
  }

  function applyFloatRectToDom(rect = state.floatRect) {
    const card = document.querySelector('.player-frame-card');
    if (!card) return;
    const hasCustomPos = Number.isFinite(Number(rect?.x)) && rect?.x !== null && Number.isFinite(Number(rect?.y)) && rect?.y !== null;
    const clamped = clampFloatRect(rect);
    state.floatRect = hasCustomPos
      ? clamped
      : { ...clamped, x: null, y: null };
    card.style.setProperty('--float-x', `${clamped.x}px`);
    card.style.setProperty('--float-y', `${clamped.y}px`);
    card.style.setProperty('--float-w', `${clamped.width}px`);
    card.classList.toggle('is-float-ghost', Boolean(clamped.ghost));

    const sizeBtn = document.getElementById('float-video-size-btn');
    if (sizeBtn) sizeBtn.textContent = resolveSizeLabel(clamped.width);

    const ghostBtn = document.getElementById('float-video-ghost-btn');
    if (ghostBtn) {
      ghostBtn.classList.toggle('is-active', Boolean(clamped.ghost));
      ghostBtn.setAttribute('aria-pressed', clamped.ghost ? 'true' : 'false');
    }
  }

  function syncFloatingVideoUi() {
    const ws = getWorkspace();
    const hasVideo = hasVideoMedia();
    const mobile = isMobileViewport();
    const canFloat = Boolean(
      hasVideo &&
        (mobile
          ? MOBILE_IDS.has(state.mobileLayout)
          : state.desktopLayout === 'reader-only' || DESKTOP_IDS.has(state.desktopLayout)),
    );
    const active = Boolean(state.floatingVideo && canFloat && isVideoPaneRemoved());

    if (ws) {
      ws.setAttribute('data-has-video', hasVideo ? '1' : '0');
      ws.setAttribute('data-video-float', active ? '1' : '0');
    }

    const audioStage = document.getElementById('studio-audio-stage');
    if (audioStage) {
      const isAudioOnly = Boolean(document.querySelector('.player-frame-card.is-audio-only-media'));
      audioStage.hidden = active || !(isAudioOnly || window.studioState?.videoHidden);
    }

    const zoomHud = document.getElementById('video-zoom-hud');
    if (zoomHud && hasVideoMedia()) {
      const videoHidden = Boolean(window.studioState?.videoHidden);
      zoomHud.hidden = active ? false : videoHidden;
    }

    if (active && hasVideoMedia()) {
      const zoomViewport = document.getElementById('video-zoom-viewport');
      const zoomStage = document.getElementById('video-zoom-stage');
      if (zoomViewport) zoomViewport.hidden = false;
      if (zoomStage) zoomStage.hidden = false;
      if (window.studioState?.item?.videoId) {
        const ytEl = document.getElementById('studio-youtube-player');
        if (ytEl) {
          ytEl.hidden = false;
          if (ytEl.style.display === 'none') ytEl.style.display = '';
        }
      }
    }

    const scbFloatBtn = document.getElementById('scb-float-video-btn');
    if (scbFloatBtn) {
      scbFloatBtn.hidden = !canFloat;
      scbFloatBtn.classList.toggle('active', active);
      scbFloatBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    const floatFab = document.getElementById('studio-float-video-fab');
    if (floatFab) {
      floatFab.hidden = !canFloat;
      floatFab.classList.toggle('is-active', active);
      floatFab.setAttribute('aria-pressed', active ? 'true' : 'false');
      floatFab.setAttribute('aria-label', active ? 'Floating Video (P)' : 'Float Video (P)');
      document.body.classList.toggle('has-float-video-fab', canFloat);
      const fabLabel = document.getElementById('sfv-fab-tooltip-label');
      if (fabLabel) {
        fabLabel.textContent = state.uiLang === 'ar' ? 'فيديو عائم' : active ? 'Floating' : 'Float Video';
      }
      if (canFloat) {
        requestAnimationFrame(syncFloatingVideoFabPosition);
      }
    }

    mountMediaConsoleInPip(active);
    applyFloatingConsoleState();

    if (active) {
      applyFloatRectToDom(state.floatRect);
    }
  }

  function setFloatingVideo(enabled, { persist = true, animate = true } = {}) {
    const ws = getWorkspace();
    const next = Boolean(enabled);
    if (next && !hasVideoMedia()) {
      return false;
    }

    state.floatingVideo = next;
    if (ws) {
      ws.setAttribute('data-video-float', next ? '1' : '0');
    }

    const card = document.querySelector('.player-frame-card');
    if (card && animate && next) {
      card.classList.remove('is-float-entering');
      void card.offsetWidth;
      card.classList.add('is-float-entering');
      setTimeout(() => card.classList.remove('is-float-entering'), 260);
    }

    if (next) {
      applyFloatRectToDom(state.floatRect);
    }

    if (persist) {
      try {
        localStorage.setItem(STORAGE_FLOAT_VIDEO_KEY, next ? '1' : '0');
      } catch {}
    }

    syncFloatingVideoUi();
    return next;
  }

  function toggleFloatingVideo() {
    if (!hasVideoMedia()) return false;
    if (isVideoPaneRemoved()) {
      return setFloatingVideo(!state.floatingVideo, { persist: true, animate: true });
    }
    // Floating uses the internal full-canvas state (or Mini on mobile) without
    // persisting it as a selectable desktop layout.
    if (isMobileViewport()) {
      setLayout('mini', { scope: 'mobile', animate: false, persist: true });
    } else {
      setLayout('reader-only', { scope: 'desktop', animate: false, persist: false, internal: true });
    }
    return setFloatingVideo(true, { persist: true, animate: true });
  }

  function dockFloatingVideoBack() {
    setFloatingVideo(false, { persist: true, animate: false });
    if (window.studioState?.videoHidden && typeof window.toggleStudioVideoVisibility === 'function') {
      window.toggleStudioVideoVisibility(false, { persist: true });
    }
    if (isMobileViewport()) {
      if (state.mobileLayout === 'mini') {
        setLayout('docked', { scope: 'mobile', animate: true, persist: true });
      }
    } else if (state.desktopLayout === 'reader-only' || state.desktopLayout === 'minimal') {
      const target =
        state.lastDockedDesktopLayout &&
        state.lastDockedDesktopLayout !== 'minimal' &&
        DESKTOP_IDS.has(state.lastDockedDesktopLayout)
          ? state.lastDockedDesktopLayout
          : 'theater';
      setLayout(target, { scope: 'desktop', animate: true, persist: true });
    }
  }

  const LAYOUT_ICONS = {
    theater: 'layout-theater', 'split-right': 'layout-mirror', focus: 'layout-focus', minimal: 'layout-minimal', cinema: 'layout-cinema',
  };

  const getTriggerIconSvg = (id, isMobile) => window.FlaptapIcon(isMobile ? 'phone' : LAYOUT_ICONS[id]);

  function buildLinesHtml(variant) {
    const trackClass = variant === 'glide' ? 'slp-m-list slp-m-scroll-track' : 'slp-m-list';
    return `
      <div class="${trackClass}">
        <div class="slp-m-line slp-m-line--a ${variant === 'zen' ? '' : 'is-lit'}">
          <span class="slp-m-barline"></span>
          <span class="slp-m-barline is-short"></span>
        </div>
        <div class="slp-m-line slp-m-line--b ${variant === 'zen' ? 'is-lit' : ''}">
          <span class="slp-m-barline"></span>
          <span class="slp-m-barline is-short"></span>
        </div>
        <div class="slp-m-line slp-m-line--c">
          <span class="slp-m-barline"></span>
        </div>
      </div>
    `;
  }

  function buildVideoBoxHtml() {
    return `
      <div class="slp-m-video">
        <span class="slp-m-ring" aria-hidden="true"></span>
        <span class="slp-m-play" aria-hidden="true"></span>
        <span class="slp-m-scrub"><span class="slp-m-scrub-fill"></span></span>
      </div>
    `;
  }

  function buildBarHtml() {
    return `
      <div class="slp-m-bar">
        <span class="slp-m-dot"></span>
        <span class="slp-m-dot is-primary"></span>
        <span class="slp-m-dot"></span>
        <span class="slp-m-pill"></span>
      </div>
    `;
  }

  function buildPreviewStageHtml(id, isMobile) {
    if (isMobile) {
      if (id === 'mini') {
        return `
          <div class="slp-stage slp-stage--phone" aria-hidden="true">
            <div class="slp-phone-bezel slp-phone-bezel--mini">
              ${buildBarHtml()}
              ${buildLinesHtml('step')}
            </div>
          </div>
        `;
      }
      if (id === 'scroll-dock') {
        return `
          <div class="slp-stage slp-stage--phone" aria-hidden="true">
            <div class="slp-phone-bezel slp-phone-bezel--scroll-dock">
              ${buildLinesHtml('glide')}
              ${buildBarHtml()}
            </div>
          </div>
        `;
      }
      if (id === 'zen') {
        return `
          <div class="slp-stage slp-stage--phone" aria-hidden="true">
            <div class="slp-phone-bezel slp-phone-bezel--zen">
              ${buildVideoBoxHtml()}
              ${buildLinesHtml('zen')}
              ${buildBarHtml()}
            </div>
          </div>
        `;
      }
      return `
        <div class="slp-stage slp-stage--phone" aria-hidden="true">
          <div class="slp-phone-bezel slp-phone-bezel--docked">
            ${buildVideoBoxHtml()}
            ${buildBarHtml()}
            ${buildLinesHtml('step')}
          </div>
        </div>
      `;
    }

    switch (id) {
      case 'split-right':
        return `
          <div class="slp-stage slp-stage--split-right" aria-hidden="true">
            ${buildLinesHtml('step')}
            <div class="slp-m-col">
              ${buildVideoBoxHtml()}
              ${buildBarHtml()}
            </div>
          </div>
        `;
      case 'focus':
        return `
          <div class="slp-stage slp-stage--focus" aria-hidden="true">
            ${buildVideoBoxHtml()}
            <span class="slp-m-barline"></span>
            <span class="slp-m-barline is-short"></span>
          </div>
        `;
      case 'minimal':
        return `
          <div class="slp-stage slp-stage--minimal" aria-hidden="true">
            <div class="slp-m-prose">
              <span class="slp-m-barline"></span>
              <span class="slp-m-barline"></span>
              <span class="slp-m-barline is-short"></span>
              <span class="slp-m-barline"></span>
              <span class="slp-m-barline is-short"></span>
            </div>
          </div>
        `;
      case 'cinema':
        return `
          <div class="slp-stage slp-stage--cinema" aria-hidden="true">
            ${buildVideoBoxHtml()}
            <span class="slp-m-barline"></span>
          </div>
        `;
      case 'theater':
      default:
        return `
          <div class="slp-stage slp-stage--theater" aria-hidden="true">
            <div class="slp-m-col">
              ${buildVideoBoxHtml()}
              ${buildBarHtml()}
            </div>
            ${buildLinesHtml('step')}
          </div>
        `;
    }
  }

  function getActiveMeta() {
    const mobile = isMobileViewport();
    const list = mobile ? MOBILE_LAYOUTS : DESKTOP_LAYOUTS;
    const currentId = mobile ? state.mobileLayout : state.desktopLayout;
    const id = !mobile && currentId === 'reader-only' ? state.lastDockedDesktopLayout : currentId;
    const entry = list.find((l) => l.id === id) || list[0];
    const loc = state.uiLang === 'ar' ? entry.ar : entry.en;
    return { id: entry.id, isMobile: mobile, name: loc.name, desc: loc.desc, tag: entry.tag };
  }

  function syncTriggerPill({ popAnimation = false } = {}) {
    const btn = document.getElementById('studio-layout-btn');
    const iconEl = document.getElementById('studio-layout-trigger-icon');
    const labelEl = document.getElementById('studio-layout-trigger-label');
    const meta = getActiveMeta();
    if (iconEl) iconEl.innerHTML = getTriggerIconSvg(meta.id, meta.isMobile);
    if (labelEl) labelEl.textContent = meta.name;
    if (btn) {
      btn.setAttribute('aria-label', `Studio layout: ${meta.name}`);
      if (popAnimation) {
        btn.classList.remove('is-switched');
        void btn.offsetWidth;
        btn.classList.add('is-switched');
      }
    }
  }

  function applyCustomSplitsToWorkspace() {
    const ws = getWorkspace();
    if (!ws) return;
    const map = {
      theater: '--studio-split-theater',
      'split-right': '--studio-split-mirror',
    };
    Object.entries(map).forEach(([layoutId, cssVar]) => {
      const val = Number(state.splits[layoutId]);
      if (Number.isFinite(val) && val >= 28 && val <= 72) {
        ws.style.setProperty(cssVar, `${val}%`);
      } else {
        ws.style.removeProperty(cssVar);
      }
    });
  }

  function hasAnyCustomSplit() {
    return DESKTOP_LAYOUTS.some(({ id }) => {
      const v = Number(state.splits[id]);
      return Number.isFinite(v) && Math.abs(v - DEFAULT_SPLITS[id]) >= 0.5;
    });
  }

  function renderLayoutPopover() {
    const pop = document.getElementById('studio-layout-popover');
    if (!pop) return;

    const mobile = isMobileViewport();
    const list = mobile ? MOBILE_LAYOUTS : DESKTOP_LAYOUTS;
    const activeId = mobile
      ? state.mobileLayout
      : state.desktopLayout === 'reader-only'
        ? state.lastDockedDesktopLayout
        : state.desktopLayout;
    const isAr = state.uiLang === 'ar';

    const titleText = mobile
      ? isAr
        ? 'تخطيط الهاتف'
        : 'Mobile Layout'
      : isAr
        ? 'تخطيط الاستوديو'
        : 'Studio Layout';
    const subText = mobile
      ? isAr
        ? 'اختر أسلوب العرض والتمرير الأنسب لهاتفك'
        : 'Choose how video & controls fit your screen'
      : isAr
        ? 'تبديل فوري بدون إيقاف الفيديو أو إعادة التحميل'
        : 'Instant zero-reload switch — keeps playback alive';
    const resetLabel = isAr ? 'إعادة ضبط التقسيم' : 'Reset Split';

    const cardsHtml = list
      .map((item) => {
        const loc = isAr ? item.ar : item.en;
        const isActive = item.id === activeId;
        return `
          <button
            type="button"
            class="slp-card${isActive ? ' is-active' : ''}"
            data-studio-layout-option="${item.id}"
            data-layout-scope="${mobile ? 'mobile' : 'desktop'}"
            aria-pressed="${isActive ? 'true' : 'false'}"
          >
            ${buildPreviewStageHtml(item.id, mobile)}
            <div class="slp-card-meta">
              <div class="slp-card-top">
                <span class="slp-card-name">${loc.name}</span>
                <span class="slp-card-tag ltr-num">${item.tag}</span>
              </div>
              <span class="slp-card-desc">${loc.desc}</span>
            </div>
          </button>
        `;
      })
      .join('');

    pop.innerHTML = `
      <span class="slp-grabber" aria-hidden="true"></span>
      <div class="slp-header">
        <div class="slp-header-copy">
          <span class="slp-title">${titleText}</span>
          <span class="slp-subtitle">${subText}</span>
        </div>
        <div class="slp-header-meta">
          <span class="slp-kbd-hint"><kbd class="kbd-chip">Y</kbd> / <kbd class="kbd-chip">⇧Y</kbd></span>
          <button type="button" class="slp-close-btn" id="slp-close-btn" aria-label="Close layout picker">
            ${window.FlaptapIcon('x')}
          </button>
        </div>
      </div>
      <div class="slp-grid${mobile ? ' slp-grid--mobile' : ''}" role="group" aria-label="${titleText}">
        ${cardsHtml}
      </div>
      ${!mobile && hasAnyCustomSplit() ? `<div class="slp-footer"><button type="button" class="slp-footer-reset" id="slp-reset-split-btn">${resetLabel}</button></div>` : ''}
    `;

    bindPopoverInnerEvents(pop);
  }

  function bindPopoverInnerEvents(pop) {
    pop.querySelector('#slp-close-btn')?.addEventListener('click', () => {
      if (typeof state.onClosePopoverCallback === 'function') {
        state.onClosePopoverCallback();
      } else {
        pop.hidden = true;
        onPopoverStateChange(false);
      }
      document.getElementById('studio-layout-btn')?.focus();
    });

    pop.querySelectorAll('[data-studio-layout-option]').forEach((card) => {
      card.addEventListener('click', () => {
        const nextId = card.getAttribute('data-studio-layout-option');
        const scope = card.getAttribute('data-layout-scope') || 'desktop';
        setLayout(nextId, { scope, animate: true, persist: true });
        if (typeof state.onClosePopoverCallback === 'function') {
          state.onClosePopoverCallback();
        } else {
          pop.hidden = true;
          onPopoverStateChange(false);
        }
      });
    });

    pop.querySelector('#slp-reset-split-btn')?.addEventListener('click', () => {
      resetSplitWidths();
    });

    pop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (typeof state.onClosePopoverCallback === 'function') {
          state.onClosePopoverCallback();
        } else {
          pop.hidden = true;
          onPopoverStateChange(false);
        }
        document.getElementById('studio-layout-btn')?.focus();
        return;
      }
      const cards = Array.from(pop.querySelectorAll('[data-studio-layout-option]'));
      const currentIdx = cards.indexOf(document.activeElement);
      if (currentIdx === -1) return;
      const cols = 2;
      let nextIdx = -1;
      if (e.key === 'ArrowRight') nextIdx = (currentIdx + 1) % cards.length;
      else if (e.key === 'ArrowLeft') nextIdx = (currentIdx - 1 + cards.length) % cards.length;
      else if (e.key === 'ArrowDown') nextIdx = Math.min(cards.length - 1, currentIdx + cols);
      else if (e.key === 'ArrowUp') nextIdx = Math.max(0, currentIdx - cols);
      if (nextIdx >= 0) {
        e.preventDefault();
        cards[nextIdx]?.focus();
      }
    });
  }

  function syncActiveCardsInPopover() {
    const pop = document.getElementById('studio-layout-popover');
    if (!pop) return;
    const mobile = isMobileViewport();
    const activeId = mobile
      ? state.mobileLayout
      : state.desktopLayout === 'reader-only'
        ? state.lastDockedDesktopLayout
        : state.desktopLayout;
    pop.querySelectorAll('[data-studio-layout-option]').forEach((card) => {
      const active = card.getAttribute('data-studio-layout-option') === activeId;
      card.classList.toggle('is-active', active);
      card.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function runFlipMorph(mutateDomFn) {
    const ws = getWorkspace();
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!ws || reduced) {
      mutateDomFn();
      return;
    }

    const targets = [
      ws.querySelector('.player-frame-card'),
      ws.querySelector('.studio-media-console'),
      ws.querySelector('.studio-canvas'),
    ].filter(Boolean);

    if (state.morphTimer) {
      clearTimeout(state.morphTimer);
      state.morphTimer = null;
    }
    targets.forEach((el) => {
      el.style.transition = '';
      el.style.transform = '';
      el.style.opacity = '';
    });

    const beforeRects = targets.map((el) => {
      const r = el.getBoundingClientRect();
      return { el, rect: r, visible: r.width > 0 && r.height > 0 };
    });

    mutateDomFn();

    ws.classList.add('is-layout-morphing');

    const animations = [];
    beforeRects.forEach(({ el, rect: before, visible }) => {
      if (!visible) return;
      const after = el.getBoundingClientRect();
      if (after.width === 0 || after.height === 0) return;
      const dx = before.left - after.left;
      const dy = before.top - after.top;
      const isPlayer = el.classList.contains('player-frame-card');
      const sx = isPlayer ? Math.max(0.65, Math.min(1.45, before.width / after.width)) : 1;
      const sy = isPlayer ? Math.max(0.65, Math.min(1.45, before.height / after.height)) : 1;

      if (Math.abs(dx) < 2 && Math.abs(dy) < 2 && Math.abs(sx - 1) < 0.03) return;

      el.style.transition = 'none';
      el.style.transformOrigin = 'top left';
      el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
      if (!isPlayer) {
        el.style.opacity = '0.88';
      }
      animations.push(el);
    });

    if (!animations.length) {
      ws.classList.remove('is-layout-morphing');
      return;
    }

    void ws.offsetHeight;

    requestAnimationFrame(() => {
      animations.forEach((el) => {
        el.style.transition = 'transform 0.34s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.24s ease';
        el.style.transform = 'translate3d(0, 0, 0) scale(1, 1)';
        el.style.opacity = '1';
      });
    });

    state.morphTimer = setTimeout(() => {
      animations.forEach((el) => {
        el.style.transition = '';
        el.style.transform = '';
        el.style.transformOrigin = '';
        el.style.opacity = '';
      });
      ws.classList.remove('is-layout-morphing');
      state.morphTimer = null;
    }, 370);
  }

  function syncMiniVideoChip() {
    const chip = document.getElementById('studio-mini-expand-video-btn');
    if (!chip) return;
    const show = isMobileViewport() && state.mobileLayout === 'mini';
    chip.hidden = !show;
  }

  function updateSplitResizerGeometry() {
    const resizer = document.getElementById('studio-split-resizer');
    const ws = getWorkspace();
    if (!resizer || !ws) return;

    const w = window.innerWidth || 1024;
    const h = window.innerHeight || 768;
    const splitSupported =
      w > 900 &&
      h >= 551 &&
      !Boolean(window.studioState?.videoHidden) &&
      (state.desktopLayout === 'theater' || state.desktopLayout === 'split-right');

    if (!splitSupported) {
      resizer.hidden = true;
      return;
    }

    const deck = ws.querySelector('.studio-deck');
    const canvas = ws.querySelector('.studio-canvas');
    if (!deck || !canvas) {
      resizer.hidden = true;
      return;
    }

    const wsRect = ws.getBoundingClientRect();
    const deckRect = deck.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    if (wsRect.width <= 0 || deckRect.width <= 0 || canvasRect.width <= 0) {
      resizer.hidden = true;
      return;
    }

    const leftRect = deckRect.left < canvasRect.left ? deckRect : canvasRect;
    const rightRect = deckRect.left < canvasRect.left ? canvasRect : deckRect;
    const gapMidX = (leftRect.right + rightRect.left) / 2 - wsRect.left;

    resizer.hidden = false;
    ws.style.setProperty('--studio-resizer-x', `${Math.round(gapMidX)}px`);
  }

  function resetSplitWidths() {
    state.splits = {};
    saveSplits();
    applyCustomSplitsToWorkspace();
    renderLayoutPopover();
    requestAnimationFrame(updateSplitResizerGeometry);
  }

  /**
   * A manually hidden video pane ("Hide Video" / audio focus) forces every
   * layout into the same single-column canvas, so choosing a video layout
   * looked like a no-op while the label changed. Restore the pane whenever a
   * layout that owns a video stage is picked; `reader-only` and mobile `mini`
   * keep it hidden on purpose.
   */
  function restoreVideoPaneForLayout(ws) {
    const manuallyHidden =
      Boolean(window.studioState?.videoHidden) || ws?.getAttribute('data-video-hidden') === '1';
    if (!manuallyHidden) return;
    if (typeof window.toggleStudioVideoVisibility === 'function') {
      window.toggleStudioVideoVisibility(false, { persist: true });
      return;
    }
    if (window.studioState) window.studioState.videoHidden = false;
    ws?.setAttribute('data-video-hidden', '0');
    document.querySelector('.player-frame-card')?.classList.remove('is-video-hidden');
  }

  function setLayout(rawId, { scope, animate = true, persist = true, internal = false } = {}) {
    const ws = getWorkspace();
    if (!ws) return getActiveMeta();

    const targetScope = scope || (isMobileViewport() ? 'mobile' : 'desktop');
    const applyFn = () => {
      if (targetScope === 'mobile') {
        const nextMobile = normalizeMobileLayout(rawId);
        state.mobileLayout = nextMobile;
        ws.setAttribute('data-mobile-layout', nextMobile);
        document.documentElement.setAttribute('data-studio-mobile-layout', nextMobile);
        if (nextMobile !== 'mini') {
          restoreVideoPaneForLayout(ws);
        }
        if (persist) {
          try {
            localStorage.setItem(STORAGE_MOBILE_KEY, nextMobile);
          } catch {}
        }
      } else {
        const internalReaderOnly = internal && String(rawId || '').trim().toLowerCase() === 'reader-only';
        const nextDesktop = internalReaderOnly ? 'reader-only' : normalizeDesktopLayout(rawId);
        if (nextDesktop !== 'reader-only' && nextDesktop !== 'minimal') {
          state.lastDockedDesktopLayout = nextDesktop;
          restoreVideoPaneForLayout(ws);
        }
        state.desktopLayout = nextDesktop;
        ws.setAttribute('data-layout', nextDesktop);
        document.documentElement.setAttribute('data-studio-minimal', nextDesktop === 'minimal' ? '1' : '0');
        if (window.studioState) {
          window.studioState.layout = nextDesktop;
        }
        if (persist) {
          try {
            localStorage.setItem(STORAGE_DESKTOP_KEY, nextDesktop);
          } catch {}
        }
      }

      // Sync floating video state across layout changes
      if (!isVideoPaneRemoved()) {
        state.floatingVideo = false;
      } else if (hasVideoMedia()) {
        try {
          state.floatingVideo = localStorage.getItem(STORAGE_FLOAT_VIDEO_KEY) === '1';
        } catch {}
      }

      syncTriggerPill({ popAnimation: animate });
      syncActiveCardsInPopover();
      syncMiniVideoChip();
      syncFloatingVideoUi();
      requestAnimationFrame(updateSplitResizerGeometry);
    };

    // Cinema lifts the player out of the grid, which a grid morph cannot follow.
    const crossesCinema = targetScope === 'desktop' && [rawId, state.desktopLayout].includes('cinema');
    if (animate && !crossesCinema) {
      runFlipMorph(applyFn);
    } else {
      applyFn();
    }

    const meta = getActiveMeta();
    if (typeof state.onChangeCallback === 'function') {
      state.onChangeCallback(meta);
    }
    return meta;
  }

  function cycleLayout() {
    const mobile = isMobileViewport();
    const list = mobile ? MOBILE_LAYOUTS : DESKTOP_LAYOUTS;
    const currentId = mobile
      ? state.mobileLayout
      : state.desktopLayout === 'reader-only'
        ? state.lastDockedDesktopLayout
        : state.desktopLayout;
    const idx = list.findIndex((l) => l.id === currentId);
    const next = list[(idx + 1) % list.length];
    return setLayout(next.id, {
      scope: mobile ? 'mobile' : 'desktop',
      animate: true,
      persist: true,
    });
  }

  function onPopoverStateChange(isOpen) {
    const backdrop = document.getElementById('studio-layout-backdrop');
    const isNarrowMobile = (window.innerWidth || 1024) <= 640;
    if (backdrop) {
      backdrop.hidden = !(isOpen && isNarrowMobile);
    }
    if (isOpen) {
      syncActiveCardsInPopover();
    }
  }

  function onUiLanguageChange(lang) {
    state.uiLang = lang === 'ar' ? 'ar' : 'en';
    syncTriggerPill({ popAnimation: false });
    renderLayoutPopover();
  }

  function initFloatingVideoInteractions() {
    if (state.floatBound) return;
    state.floatBound = true;

    const dragHandle = document.getElementById('float-video-drag-handle');
    const resizeHandle = document.getElementById('float-video-resize-handle');
    const card = document.querySelector('.player-frame-card');

    const toggleFloatAction = () => toggleFloatingVideo();
    document.getElementById('studio-float-video-fab')?.addEventListener('click', toggleFloatAction);
    document.getElementById('scb-float-video-btn')?.addEventListener('click', toggleFloatAction);

    // Keep #studio-float-video-fab aligned seamlessly beside dynamically mounted #ft-ai-fab
    if (typeof MutationObserver === 'function' && !state.aiFabObserver) {
      const attachAiFabWatcher = (aiFab) => {
        if (!aiFab || aiFab.__sfvObserved) return;
        aiFab.__sfvObserved = true;
        if (typeof ResizeObserver === 'function') {
          new ResizeObserver(syncFloatingVideoFabPosition).observe(aiFab);
        }
        new MutationObserver(syncFloatingVideoFabPosition).observe(aiFab, {
          attributes: true,
          attributeFilter: ['hidden', 'class', 'style'],
        });
        syncFloatingVideoFabPosition();
      };
      const existingAiFab = document.getElementById('ft-ai-fab');
      if (existingAiFab) attachAiFabWatcher(existingAiFab);
      state.aiFabObserver = new MutationObserver(() => {
        const aiFab = document.getElementById('ft-ai-fab');
        if (aiFab) {
          attachAiFabWatcher(aiFab);
        }
      });
      state.aiFabObserver.observe(document.body, { childList: true });
      new MutationObserver(syncFloatingVideoFabPosition).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-ai-chat-mode'],
      });
    }

    // Floating media console collapse & drag handlers
    const consoleEl = document.getElementById('studio-media-console');
    const consoleGrip = document.getElementById('float-console-drag-handle');
    document.getElementById('float-console-collapse-btn')?.addEventListener('click', () => {
      state.consoleCollapsed = !state.consoleCollapsed;
      try {
        localStorage.setItem(STORAGE_CONSOLE_COLLAPSED_KEY, state.consoleCollapsed ? '1' : '0');
      } catch {}
      applyFloatingConsoleState();
      if (isFloatingVideoActive()) {
        applyFloatRectToDom(state.floatRect);
      }
    });
    document.getElementById('float-console-mini-play-btn')?.addEventListener('click', () => {
      document.getElementById('deck-play-active-btn')?.click();
    });
    if (consoleGrip && consoleEl) {
      let cDragging = false;
      let startCX = 0;
      let startCY = 0;
      let origLeft = 0;
      let origBottom = 16;
      let cRaf = 0;
      let pendLeft = 0;
      let pendBottom = 16;

      const commitConsoleDrag = () => {
        cRaf = 0;
        state.consolePos = { x: pendLeft, bottom: pendBottom };
        applyFloatingConsoleState();
      };
      const onConsoleMove = (e) => {
        if (!cDragging) return;
        pendLeft = origLeft + (e.clientX - startCX);
        pendBottom = origBottom - (e.clientY - startCY);
        if (!cRaf) cRaf = requestAnimationFrame(commitConsoleDrag);
      };
      const endConsoleDrag = () => {
        if (!cDragging) return;
        cDragging = false;
        if (cRaf) {
          cancelAnimationFrame(cRaf);
          commitConsoleDrag();
        }
        document.body.classList.remove('is-float-video-dragging');
        saveConsolePos();
        window.removeEventListener('pointermove', onConsoleMove);
        window.removeEventListener('pointerup', endConsoleDrag);
        window.removeEventListener('pointercancel', endConsoleDrag);
      };
      consoleGrip.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !isConsoleFloatingMode()) return;
        e.preventDefault();
        const r = consoleEl.getBoundingClientRect();
        cDragging = true;
        startCX = e.clientX;
        startCY = e.clientY;
        origLeft = r.left;
        origBottom = Math.max(12, (window.innerHeight || 800) - r.bottom);
        document.body.classList.add('is-float-video-dragging');
        window.addEventListener('pointermove', onConsoleMove);
        window.addEventListener('pointerup', endConsoleDrag);
        window.addEventListener('pointercancel', endConsoleDrag);
      });
      consoleGrip.addEventListener('dblclick', () => {
        if (!isConsoleFloatingMode()) return;
        state.consolePos = null;
        saveConsolePos();
        applyFloatingConsoleState();
      });
    }

    document.getElementById('float-video-play-btn')?.addEventListener('click', () => {
      document.getElementById('deck-play-active-btn')?.click();
    });

    document.getElementById('float-video-mouth-btn')?.addEventListener('click', () => {
      document.getElementById('video-zoom-mouth-quick-btn')?.click();
    });

    document.getElementById('float-video-size-btn')?.addEventListener('click', (e) => {
      window.FlaptapPopup.choose({
        anchor: e.currentTarget,
        title: 'Video size',
        options: FLOAT_SIZE_PRESETS.map(({ id, label }) => ({ id, badge: id, label })),
        value: resolveSizeLabel(state.floatRect.width || 380),
        onPick: (id) => {
          state.floatRect.width = FLOAT_SIZE_PRESETS.find((preset) => preset.id === id).width;
          applyFloatRectToDom(state.floatRect);
          saveFloatRect();
        },
      });
    });

    document.getElementById('float-video-ghost-btn')?.addEventListener('click', () => {
      state.floatRect.ghost = !state.floatRect.ghost;
      applyFloatRectToDom(state.floatRect);
      saveFloatRect();
    });

    document.getElementById('float-video-dock-btn')?.addEventListener('click', () => {
      dockFloatingVideoBack();
    });

    document.getElementById('float-video-close-btn')?.addEventListener('click', () => {
      setFloatingVideo(false, { persist: true, animate: false });
    });

    if (dragHandle && card) {
      let dragging = false;
      let startClientX = 0;
      let startClientY = 0;
      let originX = 0;
      let originY = 0;
      let rafId = 0;
      let pendingX = 0;
      let pendingY = 0;

      const commitDrag = () => {
        rafId = 0;
        const clamped = clampFloatRect({ ...state.floatRect, x: pendingX, y: pendingY });
        state.floatRect = clamped;
        card.style.setProperty('--float-x', `${clamped.x}px`);
        card.style.setProperty('--float-y', `${clamped.y}px`);
      };

      const onMove = (e) => {
        if (!dragging) return;
        pendingX = originX + (e.clientX - startClientX);
        pendingY = originY + (e.clientY - startClientY);
        if (!rafId) rafId = requestAnimationFrame(commitDrag);
      };

      const endDrag = () => {
        if (!dragging) return;
        dragging = false;
        if (rafId) {
          cancelAnimationFrame(rafId);
          commitDrag();
        }
        document.body.classList.remove('is-float-video-dragging');
        saveFloatRect();
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', endDrag);
        window.removeEventListener('pointercancel', endDrag);
      };

      dragHandle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !isFloatingVideoActive()) return;
        if (e.target.closest('button')) return;
        e.preventDefault();
        const rect = card.getBoundingClientRect();
        dragging = true;
        startClientX = e.clientX;
        startClientY = e.clientY;
        originX = rect.left;
        originY = rect.top;
        document.body.classList.add('is-float-video-dragging');
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', endDrag);
        window.addEventListener('pointercancel', endDrag);
      });

      dragHandle.addEventListener('dblclick', () => {
        if (!isFloatingVideoActive()) return;
        state.floatRect = { ...state.floatRect, x: null, y: null };
        applyFloatRectToDom(state.floatRect);
        saveFloatRect();
      });
    }

    if (resizeHandle && card) {
      let resizing = false;
      let startX = 0;
      let startW = 380;
      let rafId = 0;
      let pendingW = 380;

      const commitResize = () => {
        rafId = 0;
        const clamped = clampFloatRect({ ...state.floatRect, width: pendingW });
        state.floatRect = clamped;
        applyFloatRectToDom(clamped);
      };

      const onMove = (e) => {
        if (!resizing) return;
        pendingW = startW + (e.clientX - startX);
        if (!rafId) rafId = requestAnimationFrame(commitResize);
      };

      const endResize = () => {
        if (!resizing) return;
        resizing = false;
        if (rafId) {
          cancelAnimationFrame(rafId);
          commitResize();
        }
        document.body.classList.remove('is-float-video-dragging', 'is-float-video-resizing');
        saveFloatRect();
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', endResize);
        window.removeEventListener('pointercancel', endResize);
      };

      resizeHandle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !isFloatingVideoActive()) return;
        e.preventDefault();
        e.stopPropagation();
        resizing = true;
        startX = e.clientX;
        startW = card.getBoundingClientRect().width || state.floatRect.width || 380;
        document.body.classList.add('is-float-video-dragging', 'is-float-video-resizing');
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', endResize);
        window.addEventListener('pointercancel', endResize);
      });
    }
  }

  function initSplitResizer() {
    if (state.resizerBound) return;
    const resizer = document.getElementById('studio-split-resizer');
    const badge = document.getElementById('studio-split-badge');
    const ws = getWorkspace();
    if (!resizer || !ws) return;

    state.resizerBound = true;
    let dragging = false;

    const getColumn1Pct = (clientX) => {
      const wsRect = ws.getBoundingClientRect();
      if (wsRect.width <= 0) return 50;
      const isRtl = document.documentElement.getAttribute('dir') === 'rtl';
      let pct = ((clientX - wsRect.left) / wsRect.width) * 100;
      if (isRtl) pct = 100 - pct;
      return Math.max(30, Math.min(70, Math.round(pct * 10) / 10));
    };

    const onMove = (e) => {
      if (!dragging) return;
      const pct = getColumn1Pct(e.clientX);
      const layoutId = state.desktopLayout;
      if (DESKTOP_IDS.has(layoutId)) {
        state.splits[layoutId] = pct;
        applyCustomSplitsToWorkspace();
        updateSplitResizerGeometry();
        if (badge) {
          const videoPct = layoutId === 'split-right' ? 100 - pct : pct;
          badge.hidden = false;
          // Keep the badge ordered as video / transcript in both visual modes.
          badge.textContent = `${Math.round(videoPct)}% / ${Math.round(100 - videoPct)}%`;
        }
      }
    };

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      document.body.classList.remove('is-studio-resizing');
      resizer.classList.remove('is-dragging');
      if (badge) badge.hidden = true;
      saveSplits();
      renderLayoutPopover();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
    };

    resizer.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      dragging = true;
      document.body.classList.add('is-studio-resizing');
      resizer.classList.add('is-dragging');
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', endDrag);
      window.addEventListener('pointercancel', endDrag);
    });

    resizer.addEventListener('dblclick', () => {
      resetSplitWidths();
    });

    resizer.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const layoutId = state.desktopLayout;
      if (!DESKTOP_IDS.has(layoutId)) return;
      e.preventDefault();
      const isRtl = document.documentElement.getAttribute('dir') === 'rtl';
      const step = (e.key === 'ArrowRight' ? 2 : -2) * (isRtl ? -1 : 1);
      const curr = Number(state.splits[layoutId]) || DEFAULT_SPLITS[layoutId];
      state.splits[layoutId] = Math.max(30, Math.min(70, curr + step));
      saveSplits();
      applyCustomSplitsToWorkspace();
      updateSplitResizerGeometry();
    });
  }

  function initMobileHelpers() {
    const searchToggle = document.getElementById('studio-mobile-search-toggle');
    const toolsBar = document.getElementById('studio-transcript-tools');
    const searchInput = document.getElementById('studio-search-input');
    if (searchToggle && toolsBar) {
      searchToggle.addEventListener('click', () => {
        const nextOpen = !toolsBar.classList.contains('is-mobile-search-open');
        toolsBar.classList.toggle('is-mobile-search-open', nextOpen);
        searchToggle.classList.toggle('active', nextOpen);
        searchToggle.setAttribute('aria-pressed', nextOpen ? 'true' : 'false');
        if (nextOpen && searchInput) {
          requestAnimationFrame(() => searchInput.focus());
        }
      });
    }

    const miniExpandBtn = document.getElementById('studio-mini-expand-video-btn');
    if (miniExpandBtn) {
      miniExpandBtn.addEventListener('click', () => {
        setFloatingVideo(false, { persist: true, animate: false });
        setLayout('docked', { scope: 'mobile', animate: true, persist: true });
      });
    }

    const backdrop = document.getElementById('studio-layout-backdrop');
    if (backdrop) {
      backdrop.addEventListener('click', () => {
        if (typeof state.onClosePopoverCallback === 'function') {
          state.onClosePopoverCallback();
        }
      });
    }
  }

  function init({ uiLang = 'en', onChange, onClosePopover } = {}) {
    state.uiLang = uiLang === 'ar' ? 'ar' : 'en';
    state.onChangeCallback = onChange || null;
    state.onClosePopoverCallback = onClosePopover || null;

    try {
      const savedDesktop = localStorage.getItem(STORAGE_DESKTOP_KEY) || 'theater';
      state.floatingVideo = localStorage.getItem(STORAGE_FLOAT_VIDEO_KEY) === '1';
      const restoreInternalReader =
        String(savedDesktop).trim().toLowerCase() === 'reader-only' && state.floatingVideo;
      state.desktopLayout = restoreInternalReader ? 'reader-only' : normalizeDesktopLayout(savedDesktop);
      state.lastDockedDesktopLayout =
        state.desktopLayout === 'reader-only' || state.desktopLayout === 'minimal'
          ? 'theater'
          : state.desktopLayout;
      state.mobileLayout = normalizeMobileLayout(localStorage.getItem(STORAGE_MOBILE_KEY) || 'docked');
    } catch {}

    const ws = getWorkspace();
    if (ws) {
      ws.setAttribute('data-layout', state.desktopLayout);
      ws.setAttribute('data-mobile-layout', state.mobileLayout);
    }
    document.documentElement.setAttribute('data-studio-mobile-layout', state.mobileLayout);
    document.documentElement.setAttribute('data-studio-minimal', state.desktopLayout === 'minimal' ? '1' : '0');

    applyCustomSplitsToWorkspace();
    state.lastViewportIsMobile = isMobileViewport();

    syncTriggerPill({ popAnimation: false });
    renderLayoutPopover();
    initSplitResizer();
    initMobileHelpers();
    initFloatingVideoInteractions();
    syncMiniVideoChip();
    syncFloatingVideoUi();
    requestAnimationFrame(updateSplitResizerGeometry);

    if (ws && typeof ResizeObserver === 'function' && !state.resizeObserver) {
      state.resizeObserver = new ResizeObserver(() => {
        updateSplitResizerGeometry();
      });
      state.resizeObserver.observe(ws);
    }

    window.addEventListener(
      'resize',
      () => {
        const nowMobile = isMobileViewport();
        if (nowMobile !== state.lastViewportIsMobile) {
          state.lastViewportIsMobile = nowMobile;
          syncTriggerPill({ popAnimation: false });
          renderLayoutPopover();
          onPopoverStateChange(!document.getElementById('studio-layout-popover')?.hidden);
        }
        syncMiniVideoChip();
        syncFloatingVideoUi();
        if (isFloatingVideoActive()) {
          applyFloatRectToDom(state.floatRect);
        }
        applyFloatingConsoleState();
        updateSplitResizerGeometry();
      },
      { passive: true },
    );

    return getActiveMeta();
  }

  window.FlaptapStudioLayouts = {
    canHideVideo,
    init,
    setLayout,
    cycleLayout,
    resetSplitWidths,
    setFloatingVideo,
    toggleFloatingVideo,
    dockFloatingVideoBack,
    syncFloatingVideoUi,
    isFloatingVideoActive,
    getActiveMeta,
    isMobileViewport,
    onPopoverStateChange,
    onUiLanguageChange,
    updateSplitResizerGeometry,
    DESKTOP_LAYOUTS,
    MOBILE_LAYOUTS,
  };
})();
