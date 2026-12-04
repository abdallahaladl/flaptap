/* ==========================================================================
   CREATOR RADAR — FEATURE SHELL (channels/index.js)
   Multi-platform creator queue tracker, unified header, Follow Creator sheet,
   25/75 resizable media study player, and Study Bank integration.
   ========================================================================== */
(function (global) {
  'use strict';

  const U = global.FlaptapUtils;
  const api = global.FlaptapChannelsApi;
  const speech = global.FlaptapChannelsSpeech;
  const esc = U.escapeHtml;
  const VIEW_MODE_KEY = 'flaptap_channels_view_mode';
  const PAGE_SIZE = 36;

  const ICON = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>',
    check: '<svg class="ch-check-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path class="ch-check-path" d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5-7 7 7 7"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
    ext: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m12 17 0 5M8 3h8l-1 7 3 3H6l3-3-1-7Z"/></svg>',
    sparkle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3"/></svg>',
    reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v6h6M20 20v-6h-6"/><path d="M20 10A8 8 0 0 0 6 6.3L4 10M4 14a8 8 0 0 0 14 3.7l2-3.7"/></svg>',
    sync: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>',
    grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="9" rx="1.5"/><rect x="3" y="15" width="7" height="6" rx="1.5"/><rect x="14" y="15" width="7" height="6" rx="1.5"/></svg>',
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
    audio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h3l5 4V5L7 9H4Z"/><path d="M16 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/></svg>',
    shelf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h4v16H5zM12 4h3v16h-3z"/><path d="m16.5 5 3.5 1-3 14-3.5-1"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8Z"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
    radar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12 18.2 5.8"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>',
  };

  const st = {
    view: 'hub',
    surface: 'channels',
    viewMode: localStorage.getItem(VIEW_MODE_KEY) === 'list' ? 'list' : 'grid',
    hubPlatformFilter: 'all',
    config: null,
    overview: null,
    detail: null,
    channelId: '',
    filter: 'all',
    q: '',
    page: 0,
    expanded: new Set(),
    menuOpen: false,
    sheetOpen: false,
    sheetPlatform: 'Auto',
    sheetScope: 'shorts',
    creating: false,
    syncing: false,
    syncPollTimer: null,
    lastDoneId: '',
    error: '',
    videoReview: {
      videoId: '',
      status: '',
      items: [],
      error: '',
      loading: false,
      timer: null,
    },
    playerOpen: false,
    playerVideoId: '',
    playerIframeId: '',
    playerError: false,
    playerRate: 1.0,
    playerLoop: false,
    playerMediaPct: 0,
    playerSideTab: 'expressions',
    playerAiOpen: false,
    playerDrawerOpen: false,
    pendingPlayUpNext: false,
    activeClipId: '',
    vaultedIds: new Set(),
    freshAnimateVideoId: '',
  };

  const root = () => document.getElementById('ch-root');
  const user = () => global.FlaptapWorkspace?.getUser?.() || null;
  const toast = (m) => global.FlaptapWorkspace?.showToast?.(m);
  const nav = (id) => global.FlaptapRouter?.navigate('channels', { noteId: id || '' });

  async function guarded(fn) {
    try {
      st.error = '';
      return await fn();
    } catch (err) {
      if (err?.status === 401) return null;
      toast(err?.message || 'Something went wrong.');
      return null;
    }
  }

  function getTranslationPref() {
    return global.FlaptapChannelsReview.getTranslationPref();
  }

  function getAiSelection() {
    return { targetLanguage: getTranslationPref().tag };
  }

  const reviewCtrl = global.FlaptapChannelsReview.createController({
    ICON,
    toast,
    guarded,
    getUser: user,
    isReviewSurface: () => st.surface === 'review',
    onSummaryChanged: (summary) => {
      if (st.overview && summary) {
        st.overview.reviewItemsCount = summary.totalItems;
        st.overview.reviewPendingVideos = summary.pendingVideos;
      }
      const badge = document.getElementById('ch-nav-bank-count');
      if (badge && summary) {
        badge.textContent = String(summary.totalItems || 0);
        badge.hidden = !summary.totalItems;
      }
    },
    onVaultSaved: (itemId) => {
      if (itemId) st.vaultedIds.add(itemId);
    },
    onRenderMain: () => renderMain(),
    getAiSelection,
  });

  const playerCtrl = global.FlaptapChannelsPlayer.createController({
    ICON,
    toast,
    guarded,
    getDetail: () => st.detail,
    getState: () => st,
    getTranslationPref,
    getAiSelection,
    extractYtId,
    cleanShortTitle,
    thumbImgHtml,
    statusChip,
    loadVideoReview: (vid, opts) => loadVideoReview(vid, opts),
    onAfterClose: () => renderMain(),
    onStepPage: async (targetPage, pick) => {
      await loadDetail(st.channelId, { pageOverride: targetPage, noScroll: true });
      const updated = st.detail?.videos || [];
      if (updated.length > 0) {
        const picked = pick === 'last' ? updated[updated.length - 1] : updated[0];
        st.playerVideoId = picked.id;
        st.playerError = false;
        st.activeClipId = '';
        playerCtrl.render();
        void loadVideoReview(st.playerVideoId);
      }
    },
    onClick: (e) => onClick(e),
    onSubmit: (e) => onSubmit(e),
  });

  /* ---------- Helpers ---------- */

  function cleanShortTitle(title) {
    const cleaned = String(title || '')
      .replace(/#[^\s#]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[.\s·-]+|[.\s·-]+$/g, '')
      .trim();
    return cleaned || String(title || 'Video').trim();
  }

  function extractYtId(v) {
    if (v?.videoId && /^[A-Za-z0-9_-]{11}$/.test(v.videoId)) return v.videoId;
    const m = /(?:youtu\.be\/|youtube\.com\/(?:shorts\/|watch\?v=|embed\/))([A-Za-z0-9_-]{11})/.exec(
      String(v?.sourceUrl || ''),
    );
    return m ? m[1] : '';
  }

  function thumbUrlFor(v) {
    if (v?.thumbnailUrl && /^https?:\/\//i.test(v.thumbnailUrl)) return v.thumbnailUrl;
    const ytId = extractYtId(v);
    if (!ytId) return '';
    return v?.isShort === false
      ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`
      : `https://i.ytimg.com/vi/${ytId}/oar2.jpg`;
  }

  function thumbImgHtml(v, cls = '') {
    const src = thumbUrlFor(v);
    const ytId = extractYtId(v);
    if (!src) return `<div class="ch-thumb-placeholder ${cls}">${ICON.play}</div>`;
    return `<img class="ch-thumb-img ${cls}" src="${esc(src)}" alt="${esc(cleanShortTitle(v.title))}" loading="lazy" decoding="async" data-ytid="${esc(ytId)}" data-fb="0" onerror="window.FlaptapChannels && window.FlaptapChannels._onThumbErr(this)">`;
  }

  function platformIcon(platform, size = 14) {
    const sp = global.FlaptapSourceProviders;
    if (!sp) return '';
    const p = String(platform || '').toLowerCase();
    let key = 'web';
    if (p.includes('youtube')) key = 'youtube';
    else if (p.includes('tiktok')) key = 'tiktok';
    else if (p.includes('instagram')) key = 'instagram';
    else if (p === 'x' || p.includes('twitter')) key = 'x';
    else if (p.includes('podcast') || p.includes('rss')) key = 'podcast';
    else if (p.includes('vimeo')) key = 'vimeo';
    else if (p.includes('ted')) key = 'ted';
    else if (p.includes('soundcloud')) key = 'soundcloud';
    else if (p.includes('substack')) key = 'substack';
    else if (p.includes('custom')) key = 'media';
    return sp.iconSvg(key, size);
  }

  function mediaUnitLabel(channel, plural = true) {
    const p = String(channel?.platform || '').toLowerCase();
    if (p.includes('podcast') || p.includes('rss')) return plural ? 'episodes' : 'episode';
    if (p.includes('tiktok') || p.includes('instagram') || p.includes('shorts')) return plural ? 'clips' : 'clip';
    return plural ? 'videos' : 'video';
  }

  function avatarHtml(c, cls = 'ch-avatar') {
    const letter = esc((c.title || '?').slice(0, 1).toUpperCase());
    if (c.avatarUrl && /^https?:\/\//i.test(c.avatarUrl)) {
      return `<div class="${cls}"><img src="${esc(c.avatarUrl)}" alt="${esc(c.title)}" loading="lazy" onerror="this.remove()"><span>${letter}</span></div>`;
    }
    return `<div class="${cls}"><span>${letter}</span></div>`;
  }

  function ring(pct, size = 56, color = 'var(--ap-blue)') {
    const r = (size - 8) / 2;
    const c = 2 * Math.PI * r;
    const off = c * (1 - Math.min(100, Math.max(0, pct)) / 100);
    return `<div class="ch-ring" style="width:${size}px;height:${size}px">
      <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">
        <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ch-ring-track"/>
        <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ch-ring-fill" style="stroke:${color};stroke-dasharray:${c.toFixed(1)};stroke-dashoffset:${off.toFixed(1)}"/>
      </svg><span class="ch-ring-label">${Math.round(pct)}<small>%</small></span></div>`;
  }

  function queueMap(segs, color) {
    if (!Array.isArray(segs) || !segs.length) return '';
    return `<div class="ch-map" role="img" aria-label="Queue progress map">${segs
      .map((s) => {
        const cls = s.status === 'up_next' ? 'is-next' : `is-${s.status}`;
        return `<button type="button" class="ch-seg ${cls}" style="--seg-color:${esc(color)}" data-ch-seg="${s.segmentIndex}" title="#${s.startOrder}–${s.endOrder} · ${s.completedCount}/${s.totalCount} done"><i style="height:${Math.max(10, s.fillPct)}%"></i></button>`;
      })
      .join('')}</div>`;
  }

  function statusChip(status, isUpNext) {
    if (status === 'done') return '<span class="ch-chip ch-chip-done">Done</span>';
    if (status === 'progress') return '<span class="ch-chip ch-chip-progress">In progress</span>';
    if (isUpNext) return '<span class="ch-chip ch-chip-next">Up next</span>';
    return '<span class="ch-chip ch-chip-new">New</span>';
  }

  function syncBreadcrumb() {
    if (document.documentElement.getAttribute('data-active-section') !== 'channels') return;
    const crumbEl = document.getElementById('topbar-breadcrumb');
    if (!crumbEl) return;
    const last = crumbEl.querySelector('.crumb-current');
    if (!last) return;
    if (st.surface === 'review') {
      last.textContent = 'Study Bank';
    } else if (st.view === 'detail' && st.detail) {
      last.textContent = st.detail.title;
    } else {
      last.textContent = 'Creator Radar';
    }
  }

  /* ---------- Unified Top Workspace Header ---------- */

  function renderUnifiedHeader() {
    if (!user()) return '';
    const count = reviewCtrl.state.summary?.totalItems ?? st.overview?.reviewItemsCount ?? 0;

    return `<header class="ch-unified-header">
      <div class="ch-unified-left">
        <div class="ch-brand-title">
          <span class="ch-brand-mark" aria-hidden="true">${ICON.radar}</span>
          <div>
            <h1>Creator Radar</h1>
          </div>
        </div>
        <nav class="ch-surface-tabs" aria-label="Creator Radar views">
          <button type="button" class="${st.surface === 'channels' ? 'active' : ''}" data-ch-surface="channels">
            ${ICON.grid}<span>Creators</span>
          </button>
          <button type="button" class="${st.surface === 'review' ? 'active' : ''}" data-ch-surface="review">
            ${ICON.shelf}<span>Study Bank</span>
            <b id="ch-nav-bank-count" ${count ? '' : 'hidden'}>${count || 0}</b>
          </button>
        </nav>
      </div>
      <div class="ch-unified-right">
        <span id="ch-antigravity-link"></span>
        ${
          st.surface === 'channels'
            ? `<button type="button" class="ch-btn ch-btn-primary ch-btn-sm" data-ch-act="open-sheet">${ICON.plus}<span>Follow Creator</span></button>`
            : `<button type="button" class="ch-btn ch-btn-primary ch-btn-sm" data-ch-act="quick-sprint" ${count ? '' : 'disabled'}>${ICON.bolt}<span>Sprint</span></button>`
        }
      </div>
    </header>`;
  }

  function syncLabel(sync) {
    if (!sync || sync.state === 'idle') return '';
    if (sync.state === 'running') return 'Syncing full creator catalog…';
    if (sync.state === 'done') return 'Full catalog synced';
    if (sync.state === 'paused') return sync.error || 'Sync paused — resumes automatically';
    if (sync.state === 'error') return sync.error || 'Sync needs a retry';
    return '';
  }

  function syncBanner(sync, totalVideos, fullSyncCompleted) {
    const label = syncLabel(sync);
    if (!label) {
      if (!fullSyncCompleted && totalVideos > 0) {
        return `<div class="ch-sync-banner" id="ch-sync-banner" role="status">
          ${ICON.sync}
          <span>More items may exist on this creator's feed.</span>
          <span class="ch-sync-count">${totalVideos} loaded</span>
          <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="sync">Sync Feed</button>
        </div>`;
      }
      return '';
    }
    const running = sync.state === 'running';
    const tone = sync.state === 'error' ? 'is-error' : sync.state === 'done' ? 'is-done' : '';
    return `<div class="ch-sync-banner ${tone}" id="ch-sync-banner" role="status">
      ${running ? '<span class="ch-btn-spin"></span>' : ICON.sync}
      <span>${esc(label)}</span>
      <span class="ch-sync-count">${totalVideos || sync.totalVideos || 0} loaded${sync.pagesFetched ? ` · ${sync.pagesFetched} pages` : ''}</span>
      ${running ? '' : `<button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="sync">Sync again</button>`}
    </div>`;
  }

  function authGate() {
    return `<div class="ch-empty"><div class="ch-empty-orb">${ICON.radar}</div>
      <h2>Follow any creator — master every expression</h2>
      <p>Sign in to follow creators on YouTube, TikTok, Instagram, X, and Podcasts, track your watch queue, and drill every extracted idiom in your Study Bank.</p>
      <button class="ch-btn ch-btn-primary" data-ch-act="signin">Sign in to start</button></div>`;
  }

  /* ---------- Hub ---------- */

  function renderHub() {
    const o = st.overview;
    if (!o) return `<div class="ch-loading"><span class="ch-spinner"></span></div>`;
    const spot = o.upNextSpotlight;

    const overviewStrip = `<div class="ch-hub-strip">
      <div class="ch-hub-strip-stats">
        ${ring(o.overallCompletionPct, 58)}
        <dl>
          <div><dt>Completed</dt><dd>${o.completedVideos}<small>/${o.totalVideos}</small></dd></div>
          <div><dt>Remaining</dt><dd>${o.remainingVideos}</dd></div>
          <div><dt>Study Bank</dt><dd>${o.reviewItemsCount || 0}</dd></div>
        </dl>
      </div>
      ${
        spot
          ? `<div class="ch-hub-upnext" style="--ch-accent:${esc(spot.channelAccentColor)}">
              <button type="button" class="ch-hub-upnext-thumb" data-ch-act="watch-spot" data-channel="${esc(spot.channelId)}" data-video="${esc(spot.video.id)}">
                ${thumbImgHtml(spot.video)}
                <span class="ch-spot-play">${ICON.play}</span>
              </button>
              <div class="ch-hub-upnext-copy">
                <span class="ch-spot-badge-inline">Up next · ${esc(spot.channelTitle)} #${spot.video.queueOrderNumber}</span>
                <strong dir="auto">${esc(cleanShortTitle(spot.video.title))}</strong>
              </div>
              <button type="button" class="ch-btn ch-btn-primary ch-btn-sm" data-ch-act="watch-spot" data-channel="${esc(spot.channelId)}" data-video="${esc(spot.video.id)}">${ICON.play}<span>Watch</span></button>
            </div>`
          : ''
      }
    </div>`;

    const platforms = Array.from(new Set((o.channels || []).map((c) => c.platform).filter(Boolean)));
    const platformFilterBar =
      platforms.length > 1
        ? `<div class="ch-platform-pills">
            <button type="button" class="ch-pill-toggle ${st.hubPlatformFilter === 'all' ? 'active' : ''}" data-ch-hub-platform="all">All (${o.channels.length})</button>
            ${platforms
              .map(
                (p) =>
                  `<button type="button" class="ch-pill-toggle ${st.hubPlatformFilter === p ? 'active' : ''}" data-ch-hub-platform="${esc(p)}">${platformIcon(p, 13)}<span>${esc(p)}</span></button>`,
              )
              .join('')}
          </div>`
        : '';

    const pulling = o.channels.filter((c) => c.sync?.state === 'running').length;
    const pullNote = pulling
      ? `<div class="ch-hub-sync-note" id="ch-hub-sync-note"><span class="ch-btn-spin"></span><span>Syncing feed for ${pulling} creator${pulling === 1 ? '' : 's'}…</span></div>`
      : '';

    const filteredChannels =
      st.hubPlatformFilter === 'all'
        ? o.channels
        : o.channels.filter((c) => c.platform === st.hubPlatformFilter);

    const cards = filteredChannels.length
      ? filteredChannels.map(channelCard).join('')
      : `<div class="ch-empty ch-empty-inline"><h2>Follow your first creator</h2><p>Paste a YouTube, TikTok, Instagram, X, or Podcast RSS link — Creator Radar organizes the feed and Study Bank automatically.</p>
          <button class="ch-btn ch-btn-primary" data-ch-act="open-sheet">${ICON.plus}<span>Follow Creator</span></button></div>`;

    return `${overviewStrip}${platformFilterBar}${pullNote}<section class="ch-grid" aria-label="Followed creators">${cards}</section>`;
  }

  function channelCard(c) {
    const s = c.stats;
    const next = c.upNextVideo;
    return `<article class="ch-card" style="--ch-accent:${esc(c.accentColor)}" data-ch-open="${esc(c.id)}" tabindex="0" role="link" aria-label="Open ${esc(c.title)}">
      <div class="ch-card-top">
        ${avatarHtml(c)}
        <div class="ch-card-title">
          <h3>${esc(c.title)}</h3>
          <span class="ch-card-plat">${platformIcon(c.platform, 12)}<span>${esc(c.handle)} · ${esc(c.platform)}</span></span>
        </div>
        ${ring(s.completionPct, 50, c.accentColor)}
      </div>
      ${queueMap(c.queueMap, c.accentColor)}
      <div class="ch-card-stats"><span><b>${s.completedVideos}</b>/${s.totalVideos} done</span><span>${s.remainingVideos} left</span><span>${s.completionPct}%</span></div>
      ${
        c.sync && c.sync.state === 'running'
          ? `<div class="ch-card-sync"><span class="ch-btn-spin"></span><span>Syncing · ${c.stats.totalVideos} loaded</span></div>`
          : ''
      }
      ${
        next
          ? `<div class="ch-next">
              <div class="ch-next-thumb ${next.isShort === false ? 'is-land' : ''}">${thumbImgHtml(next)}</div>
              <div class="ch-next-info"><small>Up next · #${next.queueOrderNumber}</small><strong dir="auto">${esc(cleanShortTitle(next.title))}</strong></div>
            </div>`
          : `<div class="ch-next ch-next-done"><div class="ch-next-info"><strong>${s.totalVideos ? `All ${mediaUnitLabel(c)} completed` : 'No items synced yet — open to sync'}</strong></div></div>`
      }
      <div class="ch-card-actions">
        <div class="ch-card-btns">
          <button class="ch-btn ch-btn-primary ch-btn-sm" data-ch-act="resume" data-channel="${esc(c.id)}">${next ? 'Continue' : 'Open'}</button>
          ${next ? `<button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="watch-spot" data-channel="${esc(c.id)}" data-video="${esc(next.id)}">${ICON.play}<span>Watch</span></button>` : ''}
        </div>
        <button class="ch-icon-btn ${c.isPinned ? 'is-on' : ''}" data-ch-act="pin" data-channel="${esc(c.id)}" aria-label="Pin creator" title="Pin">${ICON.pin}</button>
      </div>
    </article>`;
  }

  /* ---------- Pagination Bar ---------- */

  function renderPagination(p, upNextQueueNumber) {
    if (!p || p.totalPages <= 1) return '';
    const cur = p.page;
    const total = p.totalPages;
    const startNum = (cur - 1) * p.limit + 1;
    const endNum = Math.min(p.totalFiltered, cur * p.limit);

    const pages = [];
    const addPage = (n) => {
      if (n >= 1 && n <= total && !pages.includes(n)) pages.push(n);
    };
    addPage(1);
    for (let i = cur - 2; i <= cur + 2; i++) addPage(i);
    addPage(total);
    pages.sort((a, b) => a - b);

    const pageBtns = [];
    let prev = 0;
    for (const n of pages) {
      if (prev && n - prev > 1) pageBtns.push('<span class="ch-page-ellipsis">…</span>');
      pageBtns.push(`<button type="button" class="ch-page-btn ${n === cur ? 'active' : ''}" data-ch-page="${n}">${n}</button>`);
      prev = n;
    }

    return `<nav class="ch-pagination" aria-label="Creator feed pages">
      <span class="ch-page-info">Showing <b>${startNum}–${endNum}</b> of <b>${p.totalFiltered}</b></span>
      <div class="ch-page-controls">
        <button type="button" class="ch-page-btn" data-ch-page="${cur - 1}" ${cur <= 1 ? 'disabled' : ''}>Prev</button>
        ${pageBtns.join('')}
        <button type="button" class="ch-page-btn" data-ch-page="${cur + 1}" ${cur >= total ? 'disabled' : ''}>Next</button>
        ${
          p.upNextPage && p.upNextPage !== cur && upNextQueueNumber
            ? `<button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-page="${p.upNextPage}">Up Next (#${upNextQueueNumber})</button>`
            : ''
        }
      </div>
    </nav>`;
  }

  /* ---------- Creator Detail ---------- */

  function renderDetail() {
    const d = st.detail;
    if (!d) return `<div class="ch-loading"><span class="ch-spinner"></span></div>`;
    const s = d.stats;
    const filters = [
      { id: 'all', label: `All (${s.totalVideos})` },
      { id: 'remaining', label: `Remaining (${s.remainingVideos})` },
      { id: 'progress', label: `In progress (${s.inProgressVideos})` },
      { id: 'done', label: `Done (${s.completedVideos})` },
    ]
      .map((f) => `<button class="ch-tab ${st.filter === f.id ? 'active' : ''}" data-ch-filter="${f.id}">${esc(f.label)}</button>`)
      .join('');

    const hasLandscape = d.videos.some((v) => v.isShort === false);
    const bodyHtml = !d.videos.length
      ? `<div class="ch-empty ch-empty-inline"><h2>No ${mediaUnitLabel(d)} found here</h2><p>${
          s.totalVideos === 0
            ? 'Click Sync Feed to pull items from this creator, or add links manually.'
            : 'Try another filter or clear your search.'
        }</p></div>`
      : st.viewMode === 'grid'
        ? `<div class="ch-shorts-grid ${hasLandscape ? 'has-landscape' : ''}">${d.videos.map(shortGridCard).join('')}</div>`
        : `<div class="ch-list">${d.videos.map(videoRow).join('')}</div>`;

    const isRunning = st.syncing || d.sync?.state === 'running';

    return `<div style="--ch-accent:${esc(d.accentColor)}">
      <button class="ch-back" data-ch-act="hub">${ICON.back}<span>All creators</span></button>
      <header class="ch-hero ch-hero-detail">
        <div class="ch-hero-channel">
          ${avatarHtml(d, 'ch-avatar ch-avatar-lg')}
          <div class="ch-hero-copy">
            <span class="ch-eyebrow">${platformIcon(d.platform, 12)} ${esc(d.platform)} · ${esc(d.handle)}</span>
            <h1>${esc(d.title)}</h1>
            <p><b>${s.completedVideos}</b> of <b>${s.totalVideos}</b> ${mediaUnitLabel(d)} complete · ${s.remainingVideos} remaining · ${s.completionPct}%</p>
          </div>
        </div>
        <div class="ch-hero-stats">${ring(s.completionPct, 74, d.accentColor)}</div>
        <div class="ch-hero-tools">
          ${d.upNextVideo ? `<button class="ch-btn ch-btn-primary ch-btn-sm" data-ch-act="play-upnext">${ICON.play}<span>Watch Up Next (#${d.upNextVideo.queueOrderNumber})</span></button>` : ''}
          ${d.reviewItemCount > 0 ? `<button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="open-shelf" data-channel="${esc(d.id)}">${ICON.shelf}<span>Study Bank (${d.reviewItemCount})</span></button>` : ''}
          <button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="sync" ${isRunning ? 'disabled' : ''}>
            ${isRunning ? '<span class="ch-btn-spin"></span><span>Syncing…</span>' : `${ICON.sync}<span>Sync Feed</span>`}
          </button>
          <div class="ch-seg-toggle" role="group" aria-label="View layout">
            <button type="button" class="${st.viewMode === 'grid' ? 'active' : ''}" data-ch-viewmode="grid">${ICON.grid}<span>Cards</span></button>
            <button type="button" class="${st.viewMode === 'list' ? 'active' : ''}" data-ch-viewmode="list">${ICON.list}<span>List</span></button>
          </div>
          <button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="direction">${d.queueDirection === 'newest_first' ? 'Newest → Oldest' : 'Oldest → Newest'}</button>
          <div class="ch-menu-wrap">
            <button type="button" class="ch-icon-btn" data-ch-act="toggle-menu" aria-expanded="${st.menuOpen}" aria-label="More options">${ICON.more}</button>
            ${
              st.menuOpen
                ? `<div class="ch-menu-pop" role="menu">
                    <button type="button" role="menuitem" data-ch-act="add-videos">${ICON.plus}<span>Add links</span></button>
                    <button type="button" role="menuitem" data-ch-act="reset">${ICON.reset}<span>Reset progress</span></button>
                    <button type="button" role="menuitem" class="is-danger" data-ch-act="delete-channel">${ICON.trash}<span>Delete creator</span></button>
                  </div>`
                : ''
            }
          </div>
        </div>
      </header>
      ${syncBanner(d.sync, s.totalVideos, d.fullSyncCompleted)}
      ${queueMap(d.queueMap, d.accentColor)}
      <div class="ch-toolbar">
        <div class="ch-tabs" role="tablist">${filters}</div>
        <input class="ch-search" type="search" placeholder="Search titles or idioms" value="${esc(st.q)}" data-ch-search aria-label="Search creator items">
      </div>
      ${bodyHtml}
      ${renderPagination(d.pagination, d.upNextVideo?.queueOrderNumber)}
    </div>`;
  }

  function shortGridCard(v) {
    const isDone = v.status === 'done';
    const justDone = st.lastDoneId === v.id;
    const preview = Array.isArray(v.reviewPreview) ? v.reviewPreview : [];
    const titleText = cleanShortTitle(v.title);
    const landscapeCls = v.isShort === false ? 'is-landscape' : '';

    return `<article class="ch-short-card ${landscapeCls} is-${v.status} ${v.isUpNext ? 'is-upnext' : ''} ${justDone ? 'just-done' : ''}" data-video="${esc(v.id)}">
      <div class="ch-short-poster" data-ch-play="${esc(v.id)}" role="button" tabindex="0" aria-label="Watch ${esc(titleText)}">
        ${thumbImgHtml(v)}
        <div class="ch-short-grad"></div>
        <div class="ch-short-top">
          <div class="ch-short-top-left">
            <span class="ch-short-num">#${v.queueOrderNumber}</span>
            ${v.isUpNext ? '<span class="ch-chip ch-chip-next">Up next</span>' : ''}
          </div>
          <button type="button" class="ch-orb-done ${isDone ? 'is-done' : ''} ${justDone ? 'is-burst' : ''}" data-ch-quick-done="${esc(v.id)}" aria-pressed="${isDone}" title="${isDone ? 'Completed' : 'Mark complete'}">
            ${ICON.check}
          </button>
        </div>
        <div class="ch-short-play-center">${ICON.play}</div>
        <div class="ch-short-overlay-title">
          ${preview.length ? `<div class="ch-short-idiom-pills">${preview.slice(0, 2).map((p) => `<span dir="ltr">${esc(p)}</span>`).join('')}</div>` : ''}
          <strong dir="auto">${esc(titleText)}</strong>
          <small>${
            v.reviewCount
              ? `${v.reviewCount} expression${v.reviewCount === 1 ? '' : 's'}`
              : v.reviewStatus === 'running' || v.reviewStatus === 'pending'
                ? 'Extracting…'
                : isDone
                  ? 'Done'
                  : v.isUpNext
                    ? 'Ready to study'
                    : 'Tap to open'
          }</small>
        </div>
      </div>
    </article>`;
  }

  function videoRow(v) {
    const open = st.expanded.has(v.id);
    const isDone = v.status === 'done';
    const preview = Array.isArray(v.reviewPreview) ? v.reviewPreview : [];
    const titleText = cleanShortTitle(v.title);

    return `<article class="ch-video is-${v.status} ${v.isUpNext ? 'is-upnext' : ''} ${st.lastDoneId === v.id ? 'just-done' : ''}" data-video="${esc(v.id)}">
      <div class="ch-video-head-wrap">
        <button type="button" class="ch-orb-done ch-orb-done-row ${isDone ? 'is-done' : ''}" data-ch-quick-done="${esc(v.id)}" aria-pressed="${isDone}" title="${isDone ? 'Completed' : 'Mark complete'}">${ICON.check}</button>
        <button type="button" class="ch-video-play-thumb" data-ch-play="${esc(v.id)}" aria-label="Play ${esc(titleText)}">
          ${thumbImgHtml(v)}
          <span class="ch-mini-play">${ICON.play}</span>
        </button>
        <button type="button" class="ch-video-head" data-ch-expand="${esc(v.id)}" aria-expanded="${open}">
          <span class="ch-order">#${v.queueOrderNumber}</span>
          <span class="ch-video-main">
            <strong dir="auto">${esc(titleText)}</strong>
            <small>${preview.length ? preview.join(' · ') : isDone ? 'Done' : 'Tap to expand or watch'}</small>
          </span>
          ${statusChip(v.status, v.isUpNext)}
        </button>
      </div>
      ${
        open
          ? `<div class="ch-video-body"><div class="ch-video-actions">
              <button class="ch-btn ch-btn-primary ch-btn-sm" data-ch-play="${esc(v.id)}">${ICON.play}<span>Study Player</span></button>
              <a class="ch-btn ch-btn-ghost ch-btn-sm" href="${esc(v.sourceUrl)}" target="_blank" rel="noopener">${ICON.ext}<span>Open Original</span></a>
              <button class="ch-icon-btn ch-danger" data-ch-act="delete-video" data-video="${esc(v.id)}" aria-label="Delete">${ICON.trash}</button>
            </div></div>`
          : ''
      }
    </article>`;
  }

  /* ---------- Modal Sheets ---------- */

  function detectUrlBadge(raw) {
    const val = String(raw || '').trim().toLowerCase();
    if (!val) return st.sheetPlatform === 'Auto' ? 'Auto-detects YouTube, TikTok, Instagram, Podcast RSS, X, Vimeo & more' : `Selected: ${st.sheetPlatform}`;
    if (val.includes('tiktok.com')) return 'Detected: TikTok Creator / Video';
    if (val.includes('instagram.com') || val.includes('instagr.am')) return 'Detected: Instagram Reels / Profile';
    if (val.includes('youtube.com/shorts') || (val.startsWith('@') && st.sheetPlatform === 'Auto')) return 'Detected: YouTube Shorts';
    if (val.includes('list=')) return 'Detected: YouTube Playlist';
    if (val.includes('youtube.com/videos')) return 'Detected: YouTube Channel Videos';
    if (val.includes('youtube.com') || val.includes('youtu.be')) return 'Detected: YouTube Channel';
    if (val.includes('x.com') || val.includes('twitter.com')) return 'Detected: X / Video Thread';
    if (val.includes('vimeo.com')) return 'Detected: Vimeo Creator';
    if (val.includes('twitch.tv')) return 'Detected: Twitch Channel';
    if (/\.(rss|xml)|\/feed|substack\.com|transistor\.fm|buzzsprout\.com|podcasts\.apple\.com/.test(val)) return 'Detected: Podcast RSS / Audio Feed';
    return 'Detected: Web Creator / Custom Collection';
  }

  function renderSheet() {
    if (!st.sheetOpen) return '';
    if (st.sheetOpen === 'videos') {
      return `<div class="ch-sheet-wrap" data-ch-act="close-sheet"><div class="ch-sheet" role="dialog" aria-label="Add links" data-stop>
        <h2>Add links to queue</h2><p class="ch-muted">Paste one link per line (YouTube, TikTok, Instagram Reels, X, Vimeo, or direct media).</p>
        <textarea id="ch-add-urls" rows="5" placeholder="https://www.youtube.com/shorts/…"></textarea>
        <div class="ch-sheet-actions"><button class="ch-btn ch-btn-ghost" data-ch-act="close-sheet">Cancel</button><button class="ch-btn ch-btn-primary" data-ch-act="submit-videos">Add items</button></div></div></div>`;
    }

    const presets = (st.config?.presets || [])
      .map(
        (p) => `<button class="ch-preset" style="--ch-accent:${esc(p.accentColor)}" data-ch-preset="${esc(p.id)}">
          <strong>${esc(p.title)}</strong><small>${platformIcon(p.platform, 11)} ${esc(p.platform)} · ${esc(p.badge)}</small><span>${esc(p.description)}</span></button>`,
      )
      .join('');
    const cats = (st.config?.categories || [])
      .map((c) => `<option value="${esc(c.id)}">${esc(c.label || c.id)}</option>`)
      .join('');
    const platChoices = ['Auto', 'YouTube Shorts', 'YouTube', 'TikTok', 'Instagram', 'Podcast RSS', 'X', 'Vimeo', 'Custom'];

    return `<div class="ch-sheet-wrap" data-ch-act="close-sheet"><div class="ch-sheet ch-sheet-wide" role="dialog" aria-label="Follow Creator" data-stop>
      <h2>Follow a Creator</h2>
      <p class="ch-muted">Works with YouTube Shorts &amp; Videos, Playlists, TikTok, Instagram Reels, X, Vimeo, Twitch, and Podcast RSS feeds.</p>
      <div class="ch-plat-choices">
        ${platChoices
          .map(
            (p) =>
              `<button type="button" class="ch-pill-toggle ${st.sheetPlatform === p ? 'active' : ''}" data-ch-sheet-plat="${esc(p)}">${p === 'Auto' ? '' : platformIcon(p, 12)}<span>${esc(p)}</span></button>`,
          )
          .join('')}
      </div>
      <form id="ch-create-form" class="ch-form">
        <input name="sourceUrl" id="ch-create-url-input" placeholder="Paste creator URL, @handle, playlist, or Podcast RSS link…" aria-label="Creator URL or handle" required>
        <div id="ch-create-detect-badge" class="ch-detect-badge">${esc(detectUrlBadge(''))}</div>
        <div class="ch-form-row">
          <select name="category" aria-label="Category">${cats}</select>
          <select name="queueDirection" aria-label="Order">
            <option value="newest_first" selected>Newest → Oldest</option>
            <option value="oldest_first">Oldest → Newest</option>
          </select>
        </div>
        ${
          st.sheetPlatform === 'Auto' || st.sheetPlatform.includes('YouTube')
            ? `<div class="ch-scope-row">
                <span>YouTube scope:</span>
                <div class="ch-seg-toggle">
                  ${[
                    { id: 'shorts', label: 'Shorts' },
                    { id: 'videos', label: 'Full Videos' },
                    { id: 'all', label: 'Both' },
                  ]
                    .map(
                      (sc) =>
                        `<button type="button" class="${st.sheetScope === sc.id ? 'active' : ''}" data-ch-sheet-scope="${sc.id}">${sc.label}</button>`,
                    )
                    .join('')}
                </div>
              </div>`
            : ''
        }
        <details class="ch-advanced">
          <summary>Optional: custom title or manual links</summary>
          <div class="ch-advanced-body">
            <input name="title" placeholder="Custom display name (optional)" aria-label="Display name">
            <textarea name="batchUrlsText" rows="3" placeholder="Paste specific video/episode links one per line (optional)" aria-label="Manual links"></textarea>
          </div>
        </details>
        <div class="ch-sheet-actions">
          <button type="button" class="ch-btn ch-btn-ghost" data-ch-act="close-sheet">Cancel</button>
          <button class="ch-btn ch-btn-primary" type="submit" ${st.creating ? 'disabled' : ''}>
            ${st.creating ? '<span class="ch-btn-spin"></span><span>Importing Feed…</span>' : 'Follow &amp; Sync'}
          </button>
        </div>
      </form>
      <h3 class="ch-sub">Starter Creator Feeds</h3>
      <div class="ch-presets">${presets}</div>
    </div></div>`;
  }

  /* ---------- Render & Data ---------- */

  function renderMain() {
    const el = root();
    if (!el) return;
    let html;
    if (!user()) html = authGate();
    else if (st.error) {
      html = `<div class="ch-empty"><p>${esc(st.error)}</p><button class="ch-btn ch-btn-primary" data-ch-act="retry">Try again</button></div>`;
    } else {
      const body =
        st.surface === 'review'
          ? reviewCtrl.render()
          : st.view === 'detail'
            ? renderDetail()
            : renderHub();
      html = `${renderUnifiedHeader()}${body}`;
    }
    el.innerHTML = html;

    let host = document.getElementById('ch-sheet-host');
    if (!host) {
      host = document.createElement('div');
      host.id = 'ch-sheet-host';
      host.className = 'ch-host';
      host.addEventListener('click', onClick);
      host.addEventListener('submit', onSubmit);
      host.addEventListener('input', (e) => {
        if (e.target.id === 'ch-create-url-input') {
          const badge = document.getElementById('ch-create-detect-badge');
          if (badge) badge.textContent = detectUrlBadge(e.target.value);
        }
      });
      document.body.appendChild(host);
    }
    host.innerHTML = renderSheet();
    syncBreadcrumb();
    reviewCtrl.observeSentinel();
    reviewCtrl.mountAiSelectorIfNeeded();
    reviewCtrl.mountDeckClipIfOpen();
    const chAgSlot = document.getElementById('ch-antigravity-link');
    if (chAgSlot && global.FlaptapAntigravityLink) {
      global.FlaptapAntigravityLink.mount(chAgSlot, { compact: true });
    }
  }

  function render() {
    renderMain();
    if (st.playerOpen) playerCtrl.render();
  }

  function scrollToUpNext(highlight = true, force = false) {
    requestAnimationFrame(() => {
      const target = document.querySelector('.ch-short-card.is-upnext, .ch-video.is-upnext');
      if (!target) return;
      const rect = target.getBoundingClientRect();
      const inView = rect.top >= 60 && rect.bottom <= window.innerHeight - 20;
      if (!inView || force) target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (highlight) {
        target.classList.add('is-spotlight-pulse');
        setTimeout(() => target.classList.remove('is-spotlight-pulse'), 1400);
      }
    });
  }

  function stopSyncPolling() {
    if (st.syncPollTimer) {
      clearTimeout(st.syncPollTimer);
      st.syncPollTimer = null;
    }
  }

  function scheduleSyncPoll() {
    stopSyncPolling();
    if (st.view !== 'detail' || !st.channelId || st.detail?.sync?.state !== 'running') return;
    st.syncPollTimer = setTimeout(async () => {
      if (st.view !== 'detail' || !st.channelId) return;
      const res = await guarded(() => api.getSyncStatus(st.channelId));
      if (!res?.sync) return;
      const prevTotal = st.detail?.stats?.totalVideos || 0;
      if (res.totalVideos > prevTotal || res.sync.state !== 'running') {
        await loadDetail(st.channelId, { pageOverride: st.page || undefined, noScroll: true });
      } else {
        st.detail.sync = res.sync;
        const banner = document.getElementById('ch-sync-banner');
        const countEl = banner?.querySelector('.ch-sync-count');
        if (countEl) countEl.textContent = `${res.totalVideos} loaded${res.sync.pagesFetched ? ` · ${res.sync.pagesFetched} pages` : ''}`;
        scheduleSyncPoll();
      }
    }, 3000);
  }

  async function loadHub() {
    stopSyncPolling();
    st.surface = 'channels';
    st.view = 'hub';
    playerCtrl.close();
    if (!user()) return render();
    if (!st.config) {
      const cfg = await guarded(() => api.getConfig());
      if (cfg) st.config = cfg;
    }
    const res = await guarded(() => api.getOverview());
    if (res?.overview) st.overview = res.overview;
    else if (!st.overview) st.error = 'Could not load your creators.';
    render();
  }

  async function loadDetail(id, opts = {}) {
    st.surface = 'channels';
    st.view = 'detail';
    st.channelId = id;
    st.menuOpen = false;
    if (!user()) return render();
    const first = !st.detail || st.detail.id !== id;
    if (first) {
      st.detail = null;
      st.filter = 'all';
      st.q = '';
      st.page = 0;
      st.expanded = new Set();
      render();
    }

    const res = await guarded(() =>
      api.getChannel(id, {
        status: st.filter,
        q: st.q,
        page: opts.pageOverride || (st.page > 0 && !first ? st.page : undefined),
        limit: PAGE_SIZE,
      }),
    );
    if (!res?.channel) {
      st.error = 'Creator feed not found.';
      return render();
    }
    st.detail = res.channel;
    st.page = res.channel.pagination.page;
    render();

    if (res.channel.sync?.state === 'running') scheduleSyncPoll();
    else stopSyncPolling();

    if (st.pendingPlayUpNext) {
      const targetId = typeof st.pendingPlayUpNext === 'string' ? st.pendingPlayUpNext : '';
      st.pendingPlayUpNext = false;
      playerCtrl.open(targetId);
      return;
    }
    if (!opts.noScroll && (first || opts.scrollUpNext)) scrollToUpNext(true, Boolean(opts.scrollUpNext));
  }

  async function loadBank() {
    stopSyncPolling();
    st.surface = 'review';
    playerCtrl.close();
    renderMain();
    if (user() && !reviewCtrl.state.loaded) {
      await reviewCtrl.load({ reset: true });
    }
  }

  async function init(routeState) {
    bind();
    if (routeState?.subview === 'bank') {
      await loadBank();
      return;
    }
    const id = routeState?.subview === 'detail' ? routeState.noteId : '';
    if (id) await loadDetail(id);
    else await loadHub();
  }

  async function refreshDetail(opts = {}) {
    await loadDetail(st.channelId, opts);
  }

  async function toggleItem(videoId, body, opts = {}) {
    const res = await guarded(() => api.toggleItem(st.channelId, videoId, body));
    if (!res) return null;
    if (res.transitionedToDone) {
      st.lastDoneId = videoId;
      toast('Marked complete.');
      global.FlaptapWorkspace?.refreshStats?.();
    }
    await loadDetail(st.channelId, {
      pageOverride: st.page || undefined,
      noScroll: !res.transitionedToDone || st.playerOpen || opts.scroll === false,
      scrollUpNext: res.transitionedToDone && !st.playerOpen && opts.scroll !== false,
    });
    setTimeout(() => {
      if (st.lastDoneId === videoId) st.lastDoneId = '';
    }, 900);
    return res;
  }

  function reviewSignature(status, error, items) {
    const ids = (items || []).map((x) => `${x.id}:${x.startSec}:${x.endSec}:${x.reviewCount || 1}:${x.translation || ''}`).join('|');
    return `${status || ''}::${error || ''}::${ids}`;
  }

  async function loadVideoReview(videoId, opts = {}) {
    if (!st.channelId || !videoId) return;
    if (st.videoReview.timer) clearTimeout(st.videoReview.timer);
    const polls = Number(opts.polls) || 0;
    const silent = Boolean(opts.silent);

    if (!silent) {
      st.videoReview = {
        videoId,
        status: st.videoReview.videoId === videoId ? st.videoReview.status : 'loading',
        items: st.videoReview.videoId === videoId ? st.videoReview.items : [],
        error: '',
        loading: true,
        timer: null,
      };
      playerCtrl.refreshSide();
    }

    const res = await guarded(() => api.getVideoReview(st.channelId, videoId));
    if (st.videoReview.videoId !== videoId) return;
    if (!res) {
      if (st.videoReview.loading) {
        st.videoReview.loading = false;
        playerCtrl.refreshSide();
      }
      return;
    }

    const prevSig = reviewSignature(st.videoReview.status, st.videoReview.error, st.videoReview.items);
    const nextSig = reviewSignature(res.status, res.error, res.items);
    const hadReadyItemsBefore = st.videoReview.items.length > 0 && st.videoReview.status === 'ready';

    st.videoReview = {
      videoId,
      status: res.status || '',
      items: res.items || [],
      error: res.error || '',
      loading: false,
      timer: null,
    };

    if (res.status === 'ready' && res.items?.length && polls > 0 && !hadReadyItemsBefore) {
      st.freshAnimateVideoId = videoId;
      toast(`${res.items.length} expression${res.items.length === 1 ? '' : 's'} extracted (1×).`);
      reviewCtrl.state.loaded = false;
      if (st.detail) {
        const vid = st.detail.videos.find((x) => x.id === videoId);
        if (vid) {
          vid.reviewStatus = 'ready';
          vid.reviewCount = res.items.length;
          vid.reviewPreview = res.items.slice(0, 3).map((x) => x.text);
        }
      }
    }

    if (!silent || prevSig !== nextSig) {
      playerCtrl.refreshSide();
      if (st.freshAnimateVideoId === videoId) {
        setTimeout(() => {
          if (st.freshAnimateVideoId === videoId) st.freshAnimateVideoId = '';
        }, 700);
      }
    }

    if ((res.status === 'pending' || res.status === 'running' || res.status === 'loading') && polls < 45) {
      st.videoReview.timer = setTimeout(() => loadVideoReview(videoId, { polls: polls + 1, silent: true }), 2400);
    }
  }

  /* ---------- Events ---------- */

  let bound = false;
  function bind() {
    if (bound) return;
    bound = true;
    const el = root();
    el.addEventListener('click', onClick);
    el.addEventListener('change', async (e) => {
      if (await reviewCtrl.handleChange(e)) return;
    });
    el.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-ch-open]')) {
        e.preventDefault();
        nav(e.target.dataset.chOpen);
      } else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-ch-play]')) {
        e.preventDefault();
        playerCtrl.open(e.target.dataset.chPlay);
      }
    });
    el.addEventListener('submit', onSubmit);

    let searchTimer;
    let reviewSearchTimer;
    el.addEventListener('input', (e) => {
      if (e.target.matches?.('[data-ch-search]')) {
        clearTimeout(searchTimer);
        const val = e.target.value;
        searchTimer = setTimeout(async () => {
          st.q = val;
          st.page = 1;
          await loadDetail(st.channelId, { pageOverride: 1, noScroll: true });
          const input = document.querySelector('[data-ch-search]');
          if (input) {
            input.focus();
            input.setSelectionRange(val.length, val.length);
          }
        }, 280);
      } else if (e.target.matches?.('[data-ch-review-search]')) {
        clearTimeout(reviewSearchTimer);
        const val = e.target.value;
        reviewSearchTimer = setTimeout(async () => {
          reviewCtrl.state.q = val;
          await reviewCtrl.load({ reset: true });
          const input = document.querySelector('[data-ch-review-search]');
          if (input) {
            input.focus();
            input.setSelectionRange(val.length, val.length);
          }
        }, 280);
      }
    });

    global.addEventListener('keydown', (e) => {
      if (reviewCtrl.handleKeydown(e)) return;
      if (!st.playerOpen) return;
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        playerCtrl.close();
      } else if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        playerCtrl.step(1);
      } else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        playerCtrl.step(-1);
      } else if (e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        const v = st.detail?.videos?.find((x) => x.id === st.playerVideoId);
        if (v) toggleItem(v.id, { checkAll: v.status !== 'done' });
      } else if (e.key === '[') {
        e.preventDefault();
        playerCtrl.applySplitWidth((st.playerMediaPct || 25) - 3, true);
      } else if (e.key === ']') {
        e.preventDefault();
        playerCtrl.applySplitWidth((st.playerMediaPct || 25) + 3, true);
      }
    });

    global.addEventListener('flaptap:auth-changed', () => {
      st.overview = null;
      st.detail = null;
      reviewCtrl.reset();
      if (document.documentElement.getAttribute('data-active-section') === 'channels') {
        if (st.surface === 'review') void reviewCtrl.load({ reset: true });
        else st.view === 'detail' && st.channelId ? loadDetail(st.channelId) : loadHub();
      }
    });
    global.addEventListener('flaptap:data-purged', () => {
      st.overview = null;
      st.detail = null;
      reviewCtrl.reset();
      playerCtrl.close();
    });
    global.addEventListener('flaptap:translation-prefs-changed', () => {
      const pill = document.getElementById('ch-player-lang-pill');
      if (pill) pill.textContent = getTranslationPref().shortLabel;
      if (st.surface === 'review' && document.documentElement.getAttribute('data-active-section') === 'channels') {
        renderMain();
      }
    });
    void global.FlaptapTranslationPrefs?.ensureCatalog?.();
  }

  async function onClick(e) {
    const t = e.target;

    if (st.menuOpen && !t.closest('.ch-menu-wrap')) {
      st.menuOpen = false;
      renderMain();
    }

    if (playerCtrl.handleClick(e)) return;

    const actEl = t.closest('[data-ch-act]');
    const act = actEl?.dataset.chAct;

    if (actEl && actEl.classList.contains('ch-sheet-wrap') && t.closest('[data-stop]')) return;
    if (act === 'close-sheet') {
      if (actEl.classList.contains('ch-sheet-wrap') && t.closest('[data-stop]')) return;
      st.sheetOpen = false;
      return render();
    }

    const sheetPlat = t.closest('[data-ch-sheet-plat]');
    if (sheetPlat) {
      st.sheetPlatform = sheetPlat.dataset.chSheetPlat || 'Auto';
      return renderMain();
    }

    const sheetScope = t.closest('[data-ch-sheet-scope]');
    if (sheetScope) {
      st.sheetScope = sheetScope.dataset.chSheetScope || 'shorts';
      return renderMain();
    }

    const hubPlat = t.closest('[data-ch-hub-platform]');
    if (hubPlat) {
      st.hubPlatformFilter = hubPlat.dataset.chHubPlatform || 'all';
      return renderMain();
    }

    const preset = t.closest('[data-ch-preset]');
    if (preset) {
      const res = await guarded(() => api.addPreset(preset.dataset.chPreset));
      if (res?.channel) {
        st.sheetOpen = false;
        toast(`${res.channel.title} added`);
        return nav(res.channel.id);
      }
      return;
    }

    const pageBtn = t.closest('[data-ch-page]');
    if (pageBtn && st.view === 'detail') {
      const targetPage = Number(pageBtn.dataset.chPage);
      if (Number.isFinite(targetPage) && targetPage >= 1) {
        await loadDetail(st.channelId, { pageOverride: targetPage, noScroll: true });
        document.querySelector('.ch-toolbar')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
      return;
    }

    const seg = t.closest('[data-ch-seg]');
    if (seg && st.view === 'detail') {
      const d = st.detail;
      const idx = Number(seg.dataset.chSeg);
      const segment = d.queueMap.find((s) => s.segmentIndex === idx);
      if (segment) {
        const targetId = segment.representativeVideoId;
        const domCard = targetId && document.querySelector(`[data-video="${CSS.escape(targetId)}"]`);
        if (domCard) {
          domCard.scrollIntoView({ block: 'center', behavior: 'smooth' });
        } else {
          const per = d.pagination.limit || PAGE_SIZE;
          const targetPage = Math.max(1, Math.ceil(segment.startOrder / per));
          await loadDetail(st.channelId, { pageOverride: targetPage, noScroll: true });
          document.querySelector(`[data-video="${CSS.escape(targetId)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }
      return;
    }

    const vm = t.closest('[data-ch-viewmode]');
    if (vm) {
      st.viewMode = vm.dataset.chViewmode === 'list' ? 'list' : 'grid';
      localStorage.setItem(VIEW_MODE_KEY, st.viewMode);
      return renderMain();
    }

    const quickDone = t.closest('[data-ch-quick-done]');
    if (quickDone) {
      e.stopPropagation();
      const vid = quickDone.dataset.chQuickDone;
      const v = st.detail?.videos?.find((x) => x.id === vid);
      return toggleItem(vid, { checkAll: v?.status !== 'done' }, { scroll: false });
    }

    const surfaceEl = t.closest('[data-ch-surface]');
    if (surfaceEl) {
      const nextSurface = surfaceEl.dataset.chSurface === 'review' ? 'review' : 'channels';
      if (nextSurface === 'review') {
        global.FlaptapRouter?.navigate?.('channels', { subview: 'bank' });
      } else {
        global.FlaptapRouter?.navigate?.('channels', { noteId: '' });
      }
      return;
    }

    const hearEl = t.closest('[data-ch-hear]');
    if (hearEl) {
      const id = hearEl.dataset.chHear;
      const item = st.videoReview.items.find((i) => i.id === id) || reviewCtrl.findItem(id);
      if (!item) return;
      if (st.playerOpen && item.videoId === st.playerVideoId) {
        if (playerCtrl.isPlayingClip(item.id)) playerCtrl.pauseMedia();
        else playerCtrl.seekTo(item.startSec || 0, item.endSec || 0, item.id);
      } else {
        reviewCtrl.openMiniPlayer(item);
      }
      return;
    }

    // Intercept review check inside player too so st.videoReview.items stays synced
    const logBtn = t.closest('[data-ch-log-review]');
    if (logBtn && st.playerOpen) {
      e.stopPropagation();
      const id = logBtn.dataset.chLogReview;
      const inPlayer = st.videoReview.items.find((i) => i.id === id);
      if (inPlayer) {
        const nextCount = Math.max(1, Number(inPlayer.reviewCount) || 1) + 1;
        inPlayer.reviewCount = nextCount;
        global.FlaptapReviewCounter?.animateIncrement?.(logBtn, nextCount);
        const res = await guarded(() => api.logReview(id, {}));
        if (res?.item) {
          Object.assign(inPlayer, res.item);
          reviewCtrl.state.loaded = false;
        }
        return;
      }
    }

    if (await reviewCtrl.handleClick(e)) return;

    const playEl = t.closest('[data-ch-play]');
    if (playEl) return playerCtrl.open(playEl.dataset.chPlay);

    const open = t.closest('[data-ch-open]');
    if (open && !t.closest('button, a')) return nav(open.dataset.chOpen);

    const tab = t.closest('[data-ch-filter]');
    if (tab) {
      st.filter = tab.dataset.chFilter;
      st.page = 1;
      return loadDetail(st.channelId, { pageOverride: 1, noScroll: true });
    }

    const exp = t.closest('[data-ch-expand]');
    if (exp) {
      const id = exp.dataset.chExpand;
      st.expanded.has(id) ? st.expanded.delete(id) : st.expanded.add(id);
      return renderMain();
    }

    if (!act) return;
    const videoId = actEl.dataset.video;
    const chId = actEl.dataset.channel;

    switch (act) {
      case 'signin':
        return global.FlaptapWorkspace?.requireAuthBeforeAction?.(
          { type: 'navigate', href: '/radar' },
          'Sign in to open Creator Radar.',
        );
      case 'retry':
        return st.view === 'detail' ? loadDetail(st.channelId) : loadHub();
      case 'open-sheet':
        st.sheetOpen = true;
        return renderMain();
      case 'add-videos':
        st.menuOpen = false;
        st.sheetOpen = 'videos';
        return renderMain();
      case 'toggle-menu':
        st.menuOpen = !st.menuOpen;
        return renderMain();
      case 'hub':
        return nav('');
      case 'resume':
        return nav(chId);
      case 'watch-spot':
        st.pendingPlayUpNext = videoId || true;
        return nav(chId);
      case 'play-upnext':
        return playerCtrl.open(st.detail?.upNextVideo?.id || '');
      case 'close-player':
        return playerCtrl.close();
      case 'player-prev':
        return playerCtrl.step(-1);
      case 'toggle-player-ai':
        st.playerAiOpen = !st.playerAiOpen;
        return playerCtrl.refreshSide();
      case 'player-drawer':
        st.playerDrawerOpen = !st.playerDrawerOpen;
        return playerCtrl.render();
      case 'player-done-next': {
        const v = st.detail?.videos?.find((x) => x.id === videoId);
        if (v && v.status !== 'done') await toggleItem(videoId, { checkAll: true }, { scroll: false });
        return playerCtrl.step(1);
      }
      case 'open-shelf':
        reviewCtrl.state.channelId = chId || '';
        reviewCtrl.state.kind = 'all';
        reviewCtrl.state.q = '';
        reviewCtrl.state.loaded = false;
        global.FlaptapRouter?.navigate?.('channels', { subview: 'bank' });
        return;
      case 'quick-sprint':
        reviewCtrl.state.viewMode = 'sprint';
        renderMain();
        return;
      case 'review-extract': {
        const force = actEl.dataset.force === '1';
        const res = await guarded(() => api.extractVideoReview(st.channelId, videoId, force, getAiSelection()));
        if (res?.queued) {
          toast('Extracting expressions with AI…');
          void loadVideoReview(videoId, { polls: 1 });
        } else {
          void loadVideoReview(videoId, { polls: 0 });
        }
        return;
      }
      case 'check-all': {
        const v = st.detail?.videos?.find((x) => x.id === videoId);
        return toggleItem(videoId, { checkAll: v?.status !== 'done' });
      }
      case 'pin': {
        const c = st.overview?.channels.find((x) => x.id === chId);
        if (c && (await guarded(() => api.updateChannel(chId, { isPinned: !c.isPinned })))) return loadHub();
        return;
      }
      case 'direction': {
        const next = st.detail.queueDirection === 'newest_first' ? 'oldest_first' : 'newest_first';
        if (await guarded(() => api.updateChannel(st.channelId, { queueDirection: next }))) return refreshDetail();
        return;
      }
      case 'sync': {
        st.syncing = true;
        renderMain();
        const r = await guarded(() => api.syncChannel(st.channelId));
        st.syncing = false;
        if (r) {
          toast(r.addedCount ? `Added ${r.addedCount} new items.` : 'Syncing creator feed…');
          await refreshDetail({ noScroll: true });
        } else {
          renderMain();
        }
        return;
      }
      case 'reset':
        st.menuOpen = false;
        if (confirm('Reset progress for all items in this creator feed?')) {
          if (await guarded(() => api.resetChannel(st.channelId))) {
            toast('Progress reset.');
            return refreshDetail();
          }
        }
        return renderMain();
      case 'delete-channel':
        st.menuOpen = false;
        if (confirm(`Delete "${st.detail.title}"?`)) {
          if (await guarded(() => api.deleteChannel(st.channelId))) {
            toast('Creator removed.');
            return nav('');
          }
        }
        return renderMain();
      case 'delete-video':
        if (confirm('Remove this item?')) {
          if (await guarded(() => api.deleteVideo(st.channelId, videoId))) return refreshDetail({ noScroll: true });
        }
        return;
      case 'submit-videos': {
        const txt = document.getElementById('ch-add-urls')?.value || '';
        const r = await guarded(() => api.addVideos(st.channelId, txt));
        if (r) {
          st.sheetOpen = false;
          toast(`Added ${r.addedCount} item(s).`);
          return refreshDetail({ noScroll: true });
        }
        return;
      }
    }
  }

  async function onSubmit(e) {
    if (await reviewCtrl.handleSubmit(e)) return;

    if (e.target.id === 'ch-create-form') {
      e.preventDefault();
      if (st.creating) return;
      const fd = new FormData(e.target);
      st.creating = true;
      renderMain();
      const res = await guarded(() =>
        api.createChannel({
          sourceUrl: fd.get('sourceUrl'),
          title: fd.get('title'),
          platform: st.sheetPlatform && st.sheetPlatform !== 'Auto' ? st.sheetPlatform : undefined,
          contentScope: st.sheetScope || 'shorts',
          category: fd.get('category'),
          queueDirection: fd.get('queueDirection'),
          batchUrlsText: fd.get('batchUrlsText'),
          targetLanguage: getTranslationPref().tag,
        }),
      );
      st.creating = false;
      if (res?.channel) {
        st.sheetOpen = false;
        toast(`${res.channel.title} added to Creator Radar.`);
        return nav(res.channel.id);
      }
      return renderMain();
    }

    const transcriptForm = e.target.closest('[data-ch-manual-transcript]');
    if (transcriptForm) {
      e.preventDefault();
      const videoId = transcriptForm.dataset.chManualTranscript;
      const fd = new FormData(transcriptForm);
      const manualTranscript = String(fd.get('manualTranscript') || '').trim();
      if (!manualTranscript) return;
      const res = await guarded(() =>
        api.extractVideoReview(st.channelId, videoId, true, {
          ...getAiSelection(),
          manualTranscript,
        }),
      );
      if (res?.queued) {
        st.playerSideTab = 'expressions';
        toast('Extracting idioms from pasted transcript…');
        void loadVideoReview(videoId, { polls: 1 });
      }
      return;
    }

    const manualForm = e.target.closest('[data-ch-add-manual]');
    if (manualForm) {
      e.preventDefault();
      const videoId = manualForm.dataset.chAddManual;
      const fd = new FormData(manualForm);
      const text = String(fd.get('text') || '').trim();
      if (!text) return;
      const res = await guarded(() =>
        api.addManualVideoReview(st.channelId, videoId, {
          text,
          translation: String(fd.get('translation') || '').trim(),
          exampleEn: String(fd.get('exampleEn') || '').trim(),
          startSec: Number(fd.get('startSec')) || 0,
          kind: 'idiom',
        }),
      );
      if (res?.item) {
        toast(`Saved "${text}" (1×) to Study Bank.`);
        manualForm.reset();
        reviewCtrl.state.loaded = false;
        await loadVideoReview(videoId, { polls: 0 });
      }
    }
  }

  const THUMB_FALLBACKS = ['hqdefault.jpg', 'sddefault.jpg', 'mqdefault.jpg', '0.jpg'];

  function onThumbError(img) {
    const ytId = img?.dataset?.ytid;
    const step = Number(img?.dataset?.fb || 0);
    if (ytId && step < THUMB_FALLBACKS.length) {
      img.dataset.fb = String(step + 1);
      img.src = `https://i.ytimg.com/vi/${ytId}/${THUMB_FALLBACKS[step]}`;
      return;
    }
    const ph = document.createElement('div');
    ph.className = 'ch-thumb-placeholder';
    ph.innerHTML = ICON.play;
    img.replaceWith(ph);
  }

  function deactivate() {
    stopSyncPolling();
    playerCtrl.close();
    reviewCtrl.closeMiniPlayer();
    reviewCtrl.closeRapid();
  }

  global.FlaptapChannels = {
    init: (routeState) => init(routeState),
    onDeactivate: deactivate,
    onSectionEnter: (routeState) => init(routeState),
    onRouteChange: (routeState) => {
      if (routeState.section === 'channels') init(routeState);
      else deactivate();
    },
    _onThumbErr: onThumbError,
  };
})(window);
