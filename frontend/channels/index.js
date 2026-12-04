/* ==========================================================================
   CHANNELS — FEATURE SHELL (channels/index.js)
   YouTube Shorts unlimited queue tracker, animated completion controls,
   YT.Player vertical Shorts player, and Idiom Library integration.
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
    notes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
    audio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h3l5 4V5L7 9H4Z"/><path d="M16 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/></svg>',
    shelf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h4v16H5zM12 4h3v16h-3z"/><path d="m16.5 5 3.5 1-3 14-3.5-1"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8Z"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
  };

  const st = {
    view: 'hub',
    surface: 'channels',
    viewMode: localStorage.getItem(VIEW_MODE_KEY) === 'list' ? 'list' : 'grid',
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

  const playerYt = global.FlaptapChannelsYt?.createController?.() || null;
  let playerAiSelector = null;

  function syncActiveClipDom(clipId) {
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

  playerYt?.setClipStateListener?.(({ playing, clipId }) => {
    syncActiveClipDom(playing ? clipId : '');
  });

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
    let base = {};
    if (playerAiSelector && typeof playerAiSelector.getSelection === 'function') {
      const sel = playerAiSelector.getSelection();
      base = { keyId: sel.keyId, model: sel.model, variant: sel.variant };
    } else {
      try {
        const raw = localStorage.getItem('flaptap_aisel_channels');
        if (raw) {
          const parsed = JSON.parse(raw);
          base = {
            keyId: parsed.keyId || undefined,
            model: parsed.model || undefined,
            variant: parsed.variant || undefined,
          };
        }
      } catch {}
    }
    return {
      ...base,
      targetLanguage: getTranslationPref().tag,
    };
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
    },
    onVaultSaved: (itemId) => {
      if (itemId) st.vaultedIds.add(itemId);
    },
    onRenderMain: () => renderMain(),
    getAiSelection,
  });

  /* ---------- Helpers ---------- */

  function cleanShortTitle(title) {
    const cleaned = String(title || '')
      .replace(/#[^\s#]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[.\s·-]+|[.\s·-]+$/g, '')
      .trim();
    return cleaned || String(title || 'Short').trim();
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
    return ytId ? `https://i.ytimg.com/vi/${ytId}/oar2.jpg` : '';
  }

  function thumbImgHtml(v, cls = '') {
    const src = thumbUrlFor(v);
    const ytId = extractYtId(v);
    if (!src) return `<div class="ch-thumb-placeholder ${cls}">${ICON.play}</div>`;
    return `<img class="ch-thumb-img ${cls}" src="${esc(src)}" alt="${esc(cleanShortTitle(v.title))}" loading="lazy" decoding="async" data-ytid="${esc(ytId)}" data-fb="0" onerror="window.FlaptapChannels && window.FlaptapChannels._onThumbErr(this)">`;
  }

  function avatarHtml(c, cls = 'ch-avatar') {
    const letter = esc((c.title || '?').slice(0, 1).toUpperCase());
    if (c.avatarUrl && /^https?:\/\//i.test(c.avatarUrl)) {
      return `<div class="${cls}"><img src="${esc(c.avatarUrl)}" alt="${esc(c.title)}" loading="lazy" onerror="this.remove()"><span>${letter}</span></div>`;
    }
    return `<div class="${cls}"><span>${letter}</span></div>`;
  }

  function ring(pct, size = 64, color = 'var(--ap-blue)') {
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

  function fmtTime(sec) {
    return global.FlaptapChannelsReview.fmtTime(sec);
  }

  function fmtClipRange(startSec, endSec) {
    return global.FlaptapChannelsReview.fmtClipRange(startSec, endSec);
  }

  function fmtExactTime(sec) {
    return global.FlaptapChannelsReview.fmtExactTime(sec);
  }

  function kindLabel(kind) {
    return global.FlaptapChannelsReview.kindLabel(kind);
  }

  function syncBreadcrumb() {
    if (document.documentElement.getAttribute('data-active-section') !== 'channels') return;
    const crumbEl = document.getElementById('topbar-breadcrumb');
    if (!crumbEl) return;
    const currentLabel =
      st.surface === 'review'
        ? 'Idiom Library'
        : st.view === 'detail' && st.detail
          ? st.detail.title
          : '';

    const nodes = crumbEl.querySelectorAll('.crumb-current, .crumb-parent-btn');
    if (st.surface === 'review') {
      const last = crumbEl.querySelector('.crumb-current');
      if (last) last.textContent = 'Idiom Library';
    } else if (st.view === 'detail' && st.detail) {
      const last = crumbEl.querySelector('.crumb-current');
      if (last) last.textContent = st.detail.title;
    } else if (nodes.length > 0 && !currentLabel) {
      const last = crumbEl.querySelector('.crumb-current');
      if (last) last.textContent = 'Channels';
    }
  }

  function surfaceTabs() {
    if (!user()) return '';
    const count = reviewCtrl.state.summary?.totalItems ?? st.overview?.reviewItemsCount ?? 0;
    const due = reviewCtrl.state.summary?.dueCount ?? 0;
    return `<div class="ch-top-nav">
      <nav class="ch-surface-tabs" aria-label="Channels and Idiom Library">
        <button type="button" class="${st.surface === 'channels' ? 'active' : ''}" data-ch-surface="channels">${ICON.grid}<span>Channels</span></button>
        <button type="button" class="${st.surface === 'review' ? 'active' : ''}" data-ch-surface="review">${ICON.shelf}<span>Idiom Library</span>${count ? `<b>${count}</b>` : ''}</button>
      </nav>
      ${
        count > 0 && st.surface === 'channels'
          ? `<button type="button" class="ch-btn ch-btn-ghost ch-btn-sm ch-rapid-quick-btn" data-ch-act="hub-rapid">
              ${ICON.bolt}<span>Rapid Review${due > 0 ? ` (${due} due)` : ''}</span>
            </button>`
          : ''
      }
    </div>`;
  }

  function syncLabel(sync) {
    if (!sync || sync.state === 'idle') return '';
    if (sync.state === 'running') return 'Syncing full YouTube Shorts catalog…';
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
          <span>More older Shorts may exist on YouTube.</span>
          <span class="ch-sync-count">${totalVideos} loaded</span>
          <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="sync">Pull all Shorts</button>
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
    return `<div class="ch-empty"><div class="ch-empty-orb">${ICON.play}</div>
      <h2>Study YouTube Shorts &amp; master everyday idioms</h2>
      <p>Sign in to import any YouTube channel's full Shorts catalog, track your queue, and drill every extracted idiom with audio and movie clips.</p>
      <button class="ch-btn ch-btn-primary" data-ch-act="signin">Sign in to start</button></div>`;
  }

  /* ---------- Hub ---------- */

  function renderHub() {
    const o = st.overview;
    if (!o) return `<div class="ch-loading"><span class="ch-spinner"></span></div>`;
    const spot = o.upNextSpotlight;

    const header = `<header class="ch-hero">
      <div class="ch-hero-copy">
        <span class="ch-eyebrow">Studio</span>
        <h1>Channels</h1>
        <p>Paste a YouTube channel once — Flaptap pulls every Short, resumes at Up Next, and builds your personal Idiom Library.</p>
      </div>
      <div class="ch-hero-stats">
        ${ring(o.overallCompletionPct, 82)}
        <dl>
          <div><dt>Done</dt><dd>${o.completedVideos}<small>/${o.totalVideos}</small></dd></div>
          <div><dt>Remaining</dt><dd>${o.remainingVideos}</dd></div>
          <div><dt>Idioms</dt><dd>${o.reviewItemsCount || 0}</dd></div>
        </dl>
      </div>
      <button class="ch-btn ch-btn-primary" data-ch-act="open-sheet">${ICON.plus}<span>Add channel</span></button>
    </header>`;

    const spotlight = spot
      ? `<section class="ch-spot" style="--ch-accent:${esc(spot.channelAccentColor)}">
          <div class="ch-spot-body">
            <div class="ch-spot-meta"><span class="ch-spot-badge">Up next</span><span>${esc(spot.channelTitle)} · #${spot.video.queueOrderNumber} of ${spot.channelTotalVideos}</span></div>
            <h2 dir="auto" style="text-align:start">${esc(cleanShortTitle(spot.video.title))}</h2>
            <p>${esc(spot.video.description || 'Ready to watch and shadow.')}</p>
            <div class="ch-spot-actions">
              <button class="ch-btn ch-btn-primary" data-ch-act="watch-spot" data-channel="${esc(spot.channelId)}" data-video="${esc(spot.video.id)}">${ICON.play}<span>Watch Up Next</span></button>
              <button class="ch-btn ch-btn-ghost" data-ch-act="resume" data-channel="${esc(spot.channelId)}">Open channel</button>
            </div>
          </div>
          <button type="button" class="ch-spot-thumb" data-ch-act="watch-spot" data-channel="${esc(spot.channelId)}" data-video="${esc(spot.video.id)}" aria-label="Watch ${esc(cleanShortTitle(spot.video.title))}">
            ${thumbImgHtml(spot.video)}
            <span class="ch-spot-play">${ICON.play}</span>
          </button>
        </section>`
      : '';

    const pulling = o.channels.filter((c) => c.sync?.state === 'running').length;
    const pullNote = pulling
      ? `<div class="ch-hub-sync-note" id="ch-hub-sync-note"><span class="ch-btn-spin"></span><span>Syncing Shorts catalog for ${pulling} channel${pulling === 1 ? '' : 's'}…</span></div>`
      : '';

    const cards = o.channels.length
      ? o.channels.map(channelCard).join('')
      : `<div class="ch-empty ch-empty-inline"><h2>Add your first YouTube channel</h2><p>Paste any channel link or @handle — Flaptap pulls all Shorts automatically.</p>
          <button class="ch-btn ch-btn-primary" data-ch-act="open-sheet">${ICON.plus}<span>Add channel</span></button></div>`;

    return `${header}${pullNote}${spotlight}<section class="ch-grid" aria-label="Your channels">${cards}</section>`;
  }

  function channelCard(c) {
    const s = c.stats;
    const next = c.upNextVideo;
    return `<article class="ch-card" style="--ch-accent:${esc(c.accentColor)}" data-ch-open="${esc(c.id)}" tabindex="0" role="link" aria-label="Open ${esc(c.title)}">
      <div class="ch-card-top">
        ${avatarHtml(c)}
        <div class="ch-card-title"><h3>${esc(c.title)}</h3><span>${esc(c.handle)} · ${esc(c.platform)}</span></div>
        ${ring(s.completionPct, 52, c.accentColor)}
      </div>
      ${queueMap(c.queueMap, c.accentColor)}
      <div class="ch-card-stats"><span><b>${s.completedVideos}</b>/${s.totalVideos} done</span><span>${s.remainingVideos} remaining</span><span>${s.completionPct}%</span></div>
      ${
        c.sync && c.sync.state === 'running'
          ? `<div class="ch-card-sync"><span class="ch-btn-spin"></span><span>Syncing Shorts · ${c.stats.totalVideos} loaded</span></div>`
          : ''
      }
      ${
        next
          ? `<div class="ch-next">
              <div class="ch-next-thumb">${thumbImgHtml(next)}</div>
              <div class="ch-next-info"><small>Up next · #${next.queueOrderNumber}</small><strong dir="auto">${esc(cleanShortTitle(next.title))}</strong></div>
            </div>`
          : `<div class="ch-next ch-next-done"><div class="ch-next-info"><strong>${s.totalVideos ? 'All Shorts completed' : 'No Shorts synced yet — open to sync'}</strong></div></div>`
      }
      <div class="ch-card-actions">
        <div class="ch-card-btns">
          <button class="ch-btn ch-btn-primary ch-btn-sm" data-ch-act="resume" data-channel="${esc(c.id)}">${next ? 'Continue' : 'Open'}</button>
          ${next ? `<button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="watch-spot" data-channel="${esc(c.id)}" data-video="${esc(next.id)}">${ICON.play}<span>Watch</span></button>` : ''}
        </div>
        <button class="ch-icon-btn ${c.isPinned ? 'is-on' : ''}" data-ch-act="pin" data-channel="${esc(c.id)}" aria-label="Pin channel" title="Pin">${ICON.pin}</button>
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
      if (prev && n - prev > 1) {
        pageBtns.push('<span class="ch-page-ellipsis">…</span>');
      }
      pageBtns.push(
        `<button type="button" class="ch-page-btn ${n === cur ? 'active' : ''}" data-ch-page="${n}">${n}</button>`,
      );
      prev = n;
    }

    return `<nav class="ch-pagination" aria-label="Shorts pages">
      <span class="ch-page-info">Showing <b>${startNum}–${endNum}</b> of <b>${p.totalFiltered}</b> Shorts</span>
      <div class="ch-page-controls">
        <button type="button" class="ch-page-btn" data-ch-page="${cur - 1}" ${cur <= 1 ? 'disabled' : ''}>Prev</button>
        ${pageBtns.join('')}
        <button type="button" class="ch-page-btn" data-ch-page="${cur + 1}" ${cur >= total ? 'disabled' : ''}>Next</button>
        ${
          p.upNextPage && p.upNextPage !== cur && upNextQueueNumber
            ? `<button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-page="${p.upNextPage}">Go to Up Next (#${upNextQueueNumber})</button>`
            : ''
        }
      </div>
    </nav>`;
  }

  /* ---------- Channel Detail ---------- */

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
      .map(
        (f) =>
          `<button class="ch-tab ${st.filter === f.id ? 'active' : ''}" data-ch-filter="${f.id}">${esc(f.label)}</button>`,
      )
      .join('');

    const bodyHtml = !d.videos.length
      ? `<div class="ch-empty ch-empty-inline"><h2>No Shorts found here</h2><p>${
          s.totalVideos === 0
            ? 'Click Sync Shorts to pull Shorts from this channel, or add links manually.'
            : 'Try another filter or clear your search.'
        }</p></div>`
      : st.viewMode === 'grid'
        ? `<div class="ch-shorts-grid">${d.videos.map(shortGridCard).join('')}</div>`
        : `<div class="ch-list">${d.videos.map(videoRow).join('')}</div>`;

    const isRunning = st.syncing || d.sync?.state === 'running';

    return `<div style="--ch-accent:${esc(d.accentColor)}">
      <button class="ch-back" data-ch-act="hub">${ICON.back}<span>All channels</span></button>
      <header class="ch-hero ch-hero-detail">
        <div class="ch-hero-channel">
          ${avatarHtml(d, 'ch-avatar ch-avatar-lg')}
          <div class="ch-hero-copy">
            <span class="ch-eyebrow">${esc(d.platform)} · ${esc(d.handle)}</span>
            <h1>${esc(d.title)}</h1>
            <p><b>${s.completedVideos}</b> of <b>${s.totalVideos}</b> Shorts complete · ${s.remainingVideos} remaining · ${s.completionPct}%</p>
          </div>
        </div>
        <div class="ch-hero-stats">${ring(s.completionPct, 82, d.accentColor)}</div>
        <div class="ch-hero-tools">
          ${d.upNextVideo ? `<button class="ch-btn ch-btn-primary ch-btn-sm" data-ch-act="play-upnext">${ICON.play}<span>Watch Up Next (#${d.upNextVideo.queueOrderNumber})</span></button>` : ''}
          ${d.reviewItemCount > 0 ? `<button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="open-shelf" data-channel="${esc(d.id)}">${ICON.shelf}<span>Idioms (${d.reviewItemCount})</span></button>` : ''}
          ${d.reviewItemCount > 0 ? `<button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="channel-rapid" data-channel="${esc(d.id)}">${ICON.bolt}<span>Rapid Review</span></button>` : ''}
          <button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="sync" ${isRunning ? 'disabled' : ''}>
            ${isRunning ? '<span class="ch-btn-spin"></span><span>Syncing…</span>' : `${ICON.sync}<span>Sync Shorts</span>`}
          </button>
          <div class="ch-seg-toggle" role="group" aria-label="View layout">
            <button type="button" class="${st.viewMode === 'grid' ? 'active' : ''}" data-ch-viewmode="grid" title="Shorts grid">${ICON.grid}<span>Shorts</span></button>
            <button type="button" class="${st.viewMode === 'list' ? 'active' : ''}" data-ch-viewmode="list" title="Checklist">${ICON.list}<span>Checklist</span></button>
          </div>
          <button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="direction">${d.queueDirection === 'newest_first' ? 'Newest → Oldest' : 'Oldest → Newest'}</button>
          <div class="ch-menu-wrap">
            <button type="button" class="ch-icon-btn" data-ch-act="toggle-menu" aria-expanded="${st.menuOpen}" aria-label="More channel options" title="More options">${ICON.more}</button>
            ${
              st.menuOpen
                ? `<div class="ch-menu-pop" role="menu">
                    <button type="button" role="menuitem" data-ch-act="add-videos">${ICON.plus}<span>Add video links</span></button>
                    <button type="button" role="menuitem" data-ch-act="reset">${ICON.reset}<span>Reset progress</span></button>
                    <button type="button" role="menuitem" class="is-danger" data-ch-act="delete-channel">${ICON.trash}<span>Delete channel</span></button>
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
        <input class="ch-search" type="search" placeholder="Search Shorts or idioms" value="${esc(st.q)}" data-ch-search aria-label="Search Shorts">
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

    return `<article class="ch-short-card is-${v.status} ${v.isUpNext ? 'is-upnext' : ''} ${justDone ? 'just-done' : ''}" data-video="${esc(v.id)}">
      <div class="ch-short-poster" data-ch-play="${esc(v.id)}" role="button" tabindex="0" aria-label="Watch ${esc(titleText)}">
        ${thumbImgHtml(v)}
        <div class="ch-short-grad"></div>
        <div class="ch-short-top">
          <div class="ch-short-top-left">
            <span class="ch-short-num">#${v.queueOrderNumber}</span>
            ${v.isUpNext ? '<span class="ch-chip ch-chip-next">Up next</span>' : ''}
          </div>
          <button type="button" class="ch-orb-done ${isDone ? 'is-done' : ''} ${justDone ? 'is-burst' : ''}" data-ch-quick-done="${esc(v.id)}" aria-pressed="${isDone}" title="${isDone ? 'Completed (tap to undo)' : 'Mark Short complete'}" aria-label="${isDone ? 'Completed' : 'Mark complete'}">
            ${ICON.check}
          </button>
        </div>
        <div class="ch-short-play-center">${ICON.play}</div>
        <div class="ch-short-overlay-title">
          ${
            preview.length
              ? `<div class="ch-short-idiom-pills">${preview.slice(0, 2).map((p) => `<span dir="ltr">${esc(p)}</span>`).join('')}</div>`
              : ''
          }
          <strong dir="auto">${esc(titleText)}</strong>
          <small>${
            isDone
              ? v.reviewCount
                ? `${v.reviewCount} idiom${v.reviewCount === 1 ? '' : 's'} saved`
                : v.reviewStatus === 'running' || v.reviewStatus === 'pending'
                  ? 'Extracting idioms…'
                  : 'Done'
              : v.isUpNext
                ? 'Ready to study'
                : 'Tap to watch'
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
        <button type="button" class="ch-orb-done ch-orb-done-row ${isDone ? 'is-done' : ''}" data-ch-quick-done="${esc(v.id)}" aria-pressed="${isDone}" title="${isDone ? 'Completed' : 'Mark complete'}" aria-label="${isDone ? 'Completed' : 'Mark complete'}">
          ${ICON.check}
        </button>
        <button type="button" class="ch-video-play-thumb" data-ch-play="${esc(v.id)}" aria-label="Play ${esc(titleText)}">
          ${thumbImgHtml(v)}
          <span class="ch-mini-play">${ICON.play}</span>
        </button>
        <button type="button" class="ch-video-head" data-ch-expand="${esc(v.id)}" aria-expanded="${open}">
          <span class="ch-order">#${v.queueOrderNumber}</span>
          <span class="ch-video-main">
            <strong dir="auto">${esc(titleText)}</strong>
            <small>${
              preview.length
                ? preview.join(' · ')
                : isDone
                  ? 'Done'
                  : 'Tap to expand or watch'
            }</small>
          </span>
          ${statusChip(v.status, v.isUpNext)}
        </button>
      </div>
      ${open ? videoBody(v) : ''}
    </article>`;
  }

  function videoBody(v) {
    return `<div class="ch-video-body">
      <div class="ch-video-actions">
        <button class="ch-btn ch-btn-primary ch-btn-sm" data-ch-play="${esc(v.id)}">${ICON.play}<span>Watch &amp; Study</span></button>
        <button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="review-extract" data-video="${esc(v.id)}" data-force="1">${ICON.sparkle}<span>Extract Idioms with AI</span></button>
        <a class="ch-btn ch-btn-ghost ch-btn-sm" href="${esc(v.sourceUrl)}" target="_blank" rel="noopener">${ICON.ext}<span>YouTube</span></a>
        <button class="ch-icon-btn ch-danger" data-ch-act="delete-video" data-video="${esc(v.id)}" aria-label="Delete video">${ICON.trash}</button>
      </div>
    </div>`;
  }

  /* ---------- Vertical Shorts Player ---------- */

  function currentPlayerIndex() {
    if (!st.detail?.videos?.length) return -1;
    return st.detail.videos.findIndex((v) => v.id === st.playerVideoId);
  }

  function openPlayer(videoId) {
    const list = st.detail?.videos || [];
    const target = list.find((v) => v.id === videoId) || st.detail?.upNextVideo || list[0];
    if (!target) return toast('No Shorts to play yet.');
    st.playerOpen = true;
    st.playerVideoId = target.id;
    st.playerError = false;
    st.playerDrawerOpen = false;
    st.activeClipId = '';
    document.body.classList.add('ch-player-lock');
    renderPlayer();
    void loadVideoReview(target.id);
  }

  function closePlayer() {
    if (!st.playerOpen) return;
    st.playerOpen = false;
    st.playerVideoId = '';
    st.playerIframeId = '';
    st.playerError = false;
    st.playerDrawerOpen = false;
    st.activeClipId = '';
    if (st.videoReview.timer) clearTimeout(st.videoReview.timer);
    st.videoReview = { videoId: '', status: '', items: [], error: '', loading: false, timer: null };
    playerYt?.destroy();
    speech?.stop();
    document.body.classList.remove('ch-player-lock');
    const host = document.getElementById('ch-player-host');
    if (host) host.innerHTML = '';
    renderMain();
  }

  function mountPlayerVideo(v, seekOpts = {}) {
    const slot = document.getElementById('ch-player-iframe-slot');
    if (!slot) return;
    const ytId = extractYtId(v);
    if (!ytId || st.playerError) {
      slot.innerHTML = `<div class="ch-reel-fallback">
        ${thumbImgHtml(v)}
        <div class="ch-reel-fallback-card">
          <p>${st.playerError ? 'YouTube restricted inline playback for this Short.' : 'External Short link'}</p>
          <a class="ch-btn ch-btn-primary" href="${esc(v.sourceUrl)}" target="_blank" rel="noopener">${ICON.ext}<span>Watch on YouTube</span></a>
        </div>
      </div>`;
      return;
    }
    if (playerYt) {
      void playerYt.mount(slot, ytId, {
        startSec: Number(seekOpts.startSec) || 0,
        endSec: Number(seekOpts.endSec) || 0,
        clipId: seekOpts.clipId || null,
        autoplay: true,
        rate: st.playerRate,
        onError: () => {
          st.playerError = true;
          mountPlayerVideo(v);
        },
      });
    }
  }

  function seekPlayerTo(startSec, endSec = 0, clipId = '') {
    const v = st.detail?.videos?.find((x) => x.id === st.playerVideoId);
    if (!v) return;
    if (playerYt && playerYt.seekAndPlay(startSec, endSec, { clipId })) return;
    mountPlayerVideo(v, { startSec, endSec, clipId });
  }

  function mountPlayerAiSelectorIfNeeded() {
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
    if (!slot || !global.FlaptapAiSelector) return;
    if (!slot.dataset.mounted) {
      slot.dataset.mounted = '1';
      playerAiSelector = global.FlaptapAiSelector.create({
        container: slot,
        persistenceKey: 'channels',
        compact: true,
        showRunButton: false,
        hideMetaChips: true,
        title: 'Extraction AI Model',
      });
      void playerAiSelector.init();
    }
  }

  function refreshPlayerSide() {
    if (!st.playerOpen || !st.detail) return;
    const host = document.getElementById('ch-player-host');
    if (!host) return;
    const list = st.detail.videos || [];
    const idx = Math.max(0, currentPlayerIndex());
    const v = list[idx];
    if (!v) return;
    const side = host.querySelector('#ch-player-side');
    const rail = host.querySelector('#ch-player-rail');
    if (side) {
      const prevScroll = side.scrollTop;
      side.innerHTML = buildPlayerSideHtml(v, idx, st.detail.stats.totalVideos);
      side.scrollTop = prevScroll;
      mountPlayerAiSelectorIfNeeded();
      syncActiveClipDom(st.activeClipId);
    }
    if (rail) rail.innerHTML = buildPlayerRailHtml(v, idx, list);
  }

  function refreshPlayerRailOnly() {
    if (!st.playerOpen || !st.detail) return;
    const host = document.getElementById('ch-player-host');
    if (!host) return;
    const list = st.detail.videos || [];
    const idx = Math.max(0, currentPlayerIndex());
    const v = list[idx];
    if (!v) return;
    const rail = host.querySelector('#ch-player-rail');
    if (rail) rail.innerHTML = buildPlayerRailHtml(v, idx, list);
  }

  function reviewSignature(status, error, items) {
    const ids = (items || []).map((x) => `${x.id}:${x.startSec}:${x.endSec}:${x.translation || ''}`).join('|');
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
      refreshPlayerSide();
    }

    const res = await guarded(() => api.getVideoReview(st.channelId, videoId));
    if (st.videoReview.videoId !== videoId) return;
    if (!res) {
      if (st.videoReview.loading) {
        st.videoReview.loading = false;
        refreshPlayerSide();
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
      toast(`${res.items.length} idiom${res.items.length === 1 ? '' : 's'} extracted.`);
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
      refreshPlayerSide();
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

  function stepPlayer(delta) {
    const list = st.detail?.videos || [];
    const idx = currentPlayerIndex();
    if (idx < 0) return;
    const nextIdx = idx + delta;
    if (nextIdx >= 0 && nextIdx < list.length) {
      st.playerVideoId = list[nextIdx].id;
      st.playerError = false;
      st.activeClipId = '';
      renderPlayer();
      void loadVideoReview(st.playerVideoId);
      return;
    }

    const p = st.detail?.pagination;
    if (delta > 0 && p && p.page < p.totalPages) {
      void loadDetail(st.channelId, { pageOverride: p.page + 1 }).then(() => {
        const updated = st.detail?.videos || [];
        if (updated.length > 0) {
          st.playerVideoId = updated[0].id;
          st.playerError = false;
          st.activeClipId = '';
          renderPlayer();
          void loadVideoReview(st.playerVideoId);
        }
      });
    } else if (delta < 0 && p && p.page > 1) {
      void loadDetail(st.channelId, { pageOverride: p.page - 1 }).then(() => {
        const updated = st.detail?.videos || [];
        if (updated.length > 0) {
          st.playerVideoId = updated[updated.length - 1].id;
          st.playerError = false;
          st.activeClipId = '';
          renderPlayer();
          void loadVideoReview(st.playerVideoId);
        }
      });
    } else {
      toast(delta < 0 ? 'Already at the first Short.' : 'You reached the end of this channel.');
    }
  }

  function ensurePlayerHost() {
    let host = document.getElementById('ch-player-host');
    if (!host) {
      host = document.createElement('div');
      host.id = 'ch-player-host';
      host.className = 'ch-host';
      host.addEventListener('click', onClick);
      host.addEventListener('submit', onSubmit);
      bindPlayerGestures(host);
      document.body.appendChild(host);
    }
    return host;
  }

  function buildPlayerSideHtml(v, idx, total) {
    const isDone = v.status === 'done';
    const review = st.videoReview.videoId === v.id ? st.videoReview : null;
    const items = review?.items || [];
    const status = review?.status || v.reviewStatus || '';
    const extracting = status === 'pending' || status === 'running';
    const langPref = getTranslationPref();

    return `<div class="ch-reel-side-head">
        <div>
          <span class="ch-eyebrow">#${v.queueOrderNumber} of ${total} · ${isDone ? 'Completed' : v.isUpNext ? 'Up next' : 'Studying'}</span>
          <h2 dir="auto">${esc(cleanShortTitle(v.title))}</h2>
        </div>
        <div class="ch-reel-side-head-actions">
          <button type="button" id="ch-player-lang-pill" class="ch-lang-badge" data-ch-act="toggle-player-ai" title="Translation language & AI model">${esc(langPref.shortLabel)}</button>
          <button type="button" class="ch-icon-btn ch-icon-btn-sm ${st.playerAiOpen ? 'is-on' : ''}" data-ch-act="toggle-player-ai" title="AI Model &amp; Translation Language" aria-label="AI Model &amp; Translation Language">${ICON.sparkle}</button>
          <button type="button" class="ch-icon-btn ch-drawer-close-btn" data-ch-act="player-drawer" aria-label="Close drawer" title="Close">${ICON.close}</button>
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
                  <select id="ch-player-lang-select" class="ch-select-sm" aria-label="Translation language"></select>
                  <select id="ch-player-dialect-select" class="ch-select-sm tp-dialect-select" aria-label="Translation dialect"></select>
                </div>
              </div>
              <div id="ch-player-ai-slot"></div>
            </div>`
          : ''
      }

      <div class="ch-reel-shelf">
        <div class="ch-reel-shelf-head">
          <span>${ICON.shelf}<b>Extracted Idioms (${items.length})</b></span>
          <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="review-extract" data-video="${esc(v.id)}" data-force="1" ${extracting ? 'disabled' : ''}>
            ${extracting ? '<span class="ch-btn-spin"></span><span>Extracting…</span>' : `${ICON.sparkle}<span>${items.length ? 'Refresh AI' : 'Extract AI'}</span>`}
          </button>
        </div>
        ${playerReviewHtml(v, review)}
      </div>

      <details class="ch-addword-details ch-reel-addword">
        <summary>+ Add idiom manually</summary>
        <form class="ch-addword-manual" data-ch-add-manual="${esc(v.id)}">
          <input name="text" placeholder="Idiom or expression (e.g. Bite the bullet)" required aria-label="English idiom">
          <input name="translation" placeholder="${esc(langPref.displayLabel)} translation" aria-label="Translation">
          <input name="exampleEn" placeholder="Example sentence (optional)" aria-label="Example sentence">
          <button class="ch-btn ch-btn-primary ch-btn-sm" type="submit">${ICON.plus}<span>Save to Idiom Library</span></button>
        </form>
      </details>`;
  }

  function renderSkeletonCards() {
    return `<div class="ch-skeleton-list" aria-hidden="true">
      <div class="ch-skeleton-card"><span class="ch-sk-line is-short"></span><span class="ch-sk-line is-title"></span><span class="ch-sk-line is-body"></span><span class="ch-sk-line is-sub"></span></div>
      <div class="ch-skeleton-card"><span class="ch-sk-line is-short"></span><span class="ch-sk-line is-title"></span><span class="ch-sk-line is-body"></span><span class="ch-sk-line is-sub"></span></div>
      <div class="ch-skeleton-card"><span class="ch-sk-line is-short"></span><span class="ch-sk-line is-title"></span><span class="ch-sk-line is-body"></span><span class="ch-sk-line is-sub"></span></div>
    </div>`;
  }

  function playerReviewHtml(v, review) {
    const status = review?.status || v.reviewStatus || '';
    const items = review?.items || [];
    const extracting = status === 'pending' || status === 'running';
    const langPref = getTranslationPref();

    if (items.length) {
      const freshCls = st.freshAnimateVideoId === v.id ? 'is-fresh' : '';
      const refreshBanner = extracting
        ? `<div class="ch-reel-refresh-bar"><span class="ch-btn-spin"></span><span>Re-analyzing &amp; translating into ${esc(langPref.displayLabel)}…</span></div>`
        : '';

      return `${refreshBanner}<div class="ch-reel-lines ${extracting ? 'is-refreshing' : ''}">${items
        .map((item, idx) => {
          const examples = Array.isArray(item.examples) ? item.examples : [];
          const isPlaying = Boolean(st.activeClipId && st.activeClipId === item.id);
          const isSaved = st.vaultedIds.has(item.id);
          const rangeLabel = fmtClipRange(item.startSec, item.endSec);
          const exactTitle =
            item.endSec > item.startSec
              ? `Play clip (${fmtExactTime(item.startSec)} – ${fmtExactTime(item.endSec)})`
              : 'Jump to movie clip';

          return `<article class="ch-reel-line ${freshCls} ${isPlaying ? 'is-playing' : ''}" data-review-id="${esc(item.id)}" style="--ch-stagger:${Math.min(idx, 8)}">
            <div class="ch-reel-line-top">
              <div class="ch-review-badges">
                <span class="ch-kind-chip is-${esc(item.kind)}">${esc(kindLabel(item.kind))}</span>
                ${item.register ? `<span class="ch-reg-chip">${esc(item.register)}</span>` : ''}
              </div>
              <div class="ch-reel-line-btns">
                <button type="button" class="ch-speak-pill" data-ch-speak-text="${esc(item.text)}" title="Pronounce idiom">${ICON.audio}<span>Speak</span></button>
                <button type="button" class="ch-audio-btn ${isPlaying ? 'is-playing' : ''}" data-ch-hear="${esc(item.id)}" title="${esc(exactTitle)}">${ICON.play}<span>${esc(rangeLabel)}</span></button>
                <button type="button" class="ch-icon-btn ch-icon-btn-xs ${isSaved ? 'is-saved' : ''}" data-ch-review-vault="${esc(item.id)}" title="${isSaved ? 'Saved to Vocabulary' : 'Save to Vocabulary'}" aria-label="Save to Vocabulary">${isSaved ? ICON.check : ICON.plus}</button>
              </div>
            </div>
            <strong dir="ltr">${esc(item.text)}</strong>
            ${item.ipa ? `<span class="ch-review-ipa" dir="ltr">${esc(item.ipa)}</span>` : ''}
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
                ? `<div class="ch-reel-examples">
                    ${examples
                      .map(
                        (ex) => `<div class="ch-example-row is-compact">
                          <button type="button" class="ch-example-speak" data-ch-speak-text="${esc(ex.en)}" title="Pronounce example">${ICON.audio}</button>
                          <div class="ch-example-copy">
                            <span class="ch-example-en" dir="ltr">${esc(ex.en)}</span>
                            ${ex.tr ? `<span class="ch-example-tr" dir="auto">${esc(ex.tr)}</span>` : ''}
                          </div>
                        </div>`,
                      )
                      .join('')}
                  </div>`
                : ''
            }
            ${item.focusTip ? `<p class="ch-review-focus" dir="auto">${ICON.sparkle}<span>${esc(item.focusTip)}</span></p>` : ''}
          </article>`;
        })
        .join('')}</div>`;
    }
    if (review?.loading || extracting) {
      return `<div class="ch-reel-shelf-loading"><span class="ch-btn-spin"></span><span>Analyzing this video &amp; translating into ${esc(langPref.displayLabel)}…</span></div>${renderSkeletonCards()}`;
    }
    if (status === 'failed') {
      return `<div class="ch-reel-shelf-empty is-error"><p>${esc(review?.error || 'Could not extract idioms from this Short.')}</p><button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="review-extract" data-video="${esc(v.id)}" data-force="1">Retry with AI</button></div>`;
    }
    return `<div class="ch-reel-shelf-empty"><p>Press <b>D</b>, tap <b>Complete</b>, or click <b>Extract AI</b> to extract idioms in ${esc(langPref.displayLabel)}.</p></div>`;
  }

  function buildPlayerRailHtml(v, idx) {
    const isDone = v.status === 'done';
    const justDone = st.lastDoneId === v.id;
    const review = st.videoReview.videoId === v.id ? st.videoReview : null;
    const status = review?.status || v.reviewStatus || '';
    const extracting = status === 'pending' || status === 'running';
    const itemsCount = review?.items?.length || v.reviewCount || 0;

    return `<button type="button" class="ch-rail-btn" data-ch-act="player-prev" ${idx <= 0 && (st.detail?.pagination?.page || 1) <= 1 ? 'disabled' : ''} title="Previous Short (Up / K)" aria-label="Previous Short">${ICON.up}</button>
      <button type="button" class="ch-rail-orb ${isDone ? 'is-done' : ''} ${justDone ? 'is-burst' : ''} ${extracting ? 'is-extracting' : ''}" data-ch-act="check-all" data-video="${esc(v.id)}" aria-pressed="${isDone}" title="${isDone ? 'Completed — click to undo (D)' : 'Mark Short complete & extract idioms (D)'}" aria-label="${isDone ? 'Completed' : 'Mark complete'}">
        <span class="ch-rail-orb-ring"></span>
        ${ICON.check}
      </button>
      <span class="ch-rail-orb-label">${extracting ? 'AI…' : isDone ? 'Done' : 'Complete'}</span>
      <button type="button" class="ch-rail-btn ch-rail-next-done" data-ch-act="player-done-next" data-video="${esc(v.id)}" title="Complete &amp; jump to next Short" aria-label="Done and next">${ICON.down}<span>Next</span></button>
      <button type="button" class="ch-rail-btn ${st.playerRate < 1 ? 'is-active' : ''}" data-ch-act="player-rate" title="Toggle playback speed (0.75x / 1x)"><span>${st.playerRate < 1 ? '0.75×' : '1.0×'}</span></button>
      <button type="button" class="ch-rail-btn ch-rail-drawer-btn" data-ch-act="player-drawer" title="Idioms &amp; examples" aria-label="Idioms">${ICON.shelf}<span>${itemsCount}</span></button>
      <a class="ch-rail-btn" href="${esc(v.sourceUrl)}" target="_blank" rel="noopener" title="Open on YouTube" aria-label="Open on YouTube">${ICON.ext}</a>`;
  }

  function renderPlayer() {
    const host = ensurePlayerHost();
    if (!st.playerOpen || !st.detail) {
      playerYt?.destroy();
      host.innerHTML = '';
      return;
    }
    const list = st.detail.videos || [];
    const idx = Math.max(0, currentPlayerIndex());
    const v = list[idx];
    if (!v) return closePlayer();

    const s = st.detail.stats;
    const sameVideoMounted =
      st.playerIframeId === v.id && host.querySelector('#ch-player-iframe-slot');

    if (sameVideoMounted) {
      const side = host.querySelector('#ch-player-side');
      const rail = host.querySelector('#ch-player-rail');
      const topStats = host.querySelector('#ch-player-top-stats');
      const drawer = host.querySelector('#ch-player-shell');
      if (side) {
        side.innerHTML = buildPlayerSideHtml(v, idx, s.totalVideos);
        mountPlayerAiSelectorIfNeeded();
      }
      if (rail) rail.innerHTML = buildPlayerRailHtml(v, idx);
      if (topStats) {
        topStats.innerHTML = `<span><b>${s.completedVideos}</b>/${s.totalVideos} done (${s.completionPct}%)</span>${statusChip(v.status, v.isUpNext)}`;
      }
      if (drawer) drawer.classList.toggle('is-drawer-open', st.playerDrawerOpen);
      return;
    }

    st.playerIframeId = v.id;
    host.innerHTML = `<div id="ch-player-shell" class="ch-player-overlay ${st.playerDrawerOpen ? 'is-drawer-open' : ''}" role="dialog" aria-modal="true" aria-label="Shorts player">
      <header class="ch-player-top">
        <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="close-player">${ICON.back}<span>Back to grid</span></button>
        <div class="ch-player-title">
          <strong>${esc(st.detail.title)}</strong>
          <span>#${v.queueOrderNumber} · <bdi dir="auto">${esc(cleanShortTitle(v.title))}</bdi></span>
        </div>
        <div id="ch-player-top-stats" class="ch-player-top-stats">
          <span><b>${s.completedVideos}</b>/${s.totalVideos} done (${s.completionPct}%)</span>
          ${statusChip(v.status, v.isUpNext)}
        </div>
      </header>
      <div class="ch-player-body">
        <div class="ch-reel-stage">
          <div id="ch-player-iframe-slot" class="ch-reel-frame"></div>
          <div id="ch-player-rail" class="ch-reel-rail">${buildPlayerRailHtml(v, idx)}</div>
        </div>
        <div class="ch-drawer-backdrop" data-ch-act="player-drawer" aria-hidden="true"></div>
        <aside id="ch-player-side" class="ch-reel-side">${buildPlayerSideHtml(v, idx, s.totalVideos)}</aside>
      </div>
    </div>`;

    mountPlayerVideo(v);
    mountPlayerAiSelectorIfNeeded();
  }

  function bindPlayerGestures(host) {
    let touchY = 0;
    let touchInSide = false;
    host.addEventListener(
      'touchstart',
      (e) => {
        if (!st.playerOpen || e.touches.length !== 1) return;
        touchY = e.touches[0].clientY;
        touchInSide = Boolean(e.target.closest?.('#ch-player-side'));
      },
      { passive: true },
    );
    host.addEventListener(
      'touchend',
      (e) => {
        if (!st.playerOpen || touchInSide || !e.changedTouches?.length) return;
        const dy = e.changedTouches[0].clientY - touchY;
        if (dy < -60) stepPlayer(1);
        else if (dy > 60) stepPlayer(-1);
      },
      { passive: true },
    );
  }

  /* ---------- Modal Sheets ---------- */

  function renderSheet() {
    if (!st.sheetOpen) return '';
    if (st.sheetOpen === 'videos') {
      return `<div class="ch-sheet-wrap" data-ch-act="close-sheet"><div class="ch-sheet" role="dialog" aria-label="Add video links" data-stop>
        <h2>Add video links</h2><p class="ch-muted">Paste one link per line (YouTube Shorts, TikTok, or Instagram Reels).</p>
        <textarea id="ch-add-urls" rows="5" placeholder="https://www.youtube.com/shorts/…"></textarea>
        <div class="ch-sheet-actions"><button class="ch-btn ch-btn-ghost" data-ch-act="close-sheet">Cancel</button><button class="ch-btn ch-btn-primary" data-ch-act="submit-videos">Add videos</button></div></div></div>`;
    }
    const presets = (st.config?.presets || [])
      .map(
        (p) => `<button class="ch-preset" style="--ch-accent:${esc(p.accentColor)}" data-ch-preset="${esc(p.id)}">
          <strong>${esc(p.title)}</strong><small>${esc(p.platform)} · ${esc(p.badge)}</small><span>${esc(p.description)}</span></button>`,
      )
      .join('');
    const cats = (st.config?.categories || [])
      .map((c) => `<option value="${esc(c.id)}">${esc(c.label || c.id)}</option>`)
      .join('');
    return `<div class="ch-sheet-wrap" data-ch-act="close-sheet"><div class="ch-sheet ch-sheet-wide" role="dialog" aria-label="Add channel" data-stop>
      <h2>Add channel</h2>
      <p class="ch-muted">Paste any YouTube channel link or @handle — Flaptap syncs its entire Shorts catalog automatically.</p>
      <form id="ch-create-form" class="ch-form">
        <input name="sourceUrl" placeholder="https://www.youtube.com/@Mohammed_Ebrahim78/shorts or @handle" aria-label="Channel link or handle" required>
        <div class="ch-form-row">
          <select name="category" aria-label="Category">${cats}</select>
          <select name="queueDirection" aria-label="Order">
            <option value="newest_first" selected>Newest → Oldest (default)</option>
            <option value="oldest_first">Oldest → Newest</option>
          </select>
        </div>
        <details class="ch-advanced">
          <summary>Optional: custom title or manual links</summary>
          <div class="ch-advanced-body">
            <input name="title" placeholder="Custom display name (optional)" aria-label="Display name">
            <textarea name="batchUrlsText" rows="3" placeholder="Leave empty for automatic full YouTube Shorts sync" aria-label="Video links"></textarea>
          </div>
        </details>
        <div class="ch-sheet-actions">
          <button type="button" class="ch-btn ch-btn-ghost" data-ch-act="close-sheet">Cancel</button>
          <button class="ch-btn ch-btn-primary" type="submit" ${st.creating ? 'disabled' : ''}>
            ${st.creating ? '<span class="ch-btn-spin"></span><span>Importing Shorts…</span>' : 'Add &amp; Sync All Shorts'}
          </button>
        </div>
      </form>
      <h3 class="ch-sub">Or start with a built-in channel</h3>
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
      html = `${surfaceTabs()}${body}`;
    }
    el.innerHTML = html;

    let host = document.getElementById('ch-sheet-host');
    if (!host) {
      host = document.createElement('div');
      host.id = 'ch-sheet-host';
      host.className = 'ch-host';
      host.addEventListener('click', onClick);
      host.addEventListener('submit', onSubmit);
      document.body.appendChild(host);
    }
    host.innerHTML = renderSheet();
    syncBreadcrumb();
    reviewCtrl.observeSentinel();
    reviewCtrl.mountAiSelectorIfNeeded();
  }

  function render() {
    renderMain();
    if (st.playerOpen) renderPlayer();
  }

  function scrollToUpNext(highlight = true, force = false) {
    requestAnimationFrame(() => {
      const target = document.querySelector('.ch-short-card.is-upnext, .ch-video.is-upnext');
      if (!target) return;
      const rect = target.getBoundingClientRect();
      const inView = rect.top >= 60 && rect.bottom <= window.innerHeight - 20;
      if (!inView || force) {
        target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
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
        if (banner) {
          const countEl = banner.querySelector('.ch-sync-count');
          if (countEl) {
            countEl.textContent = `${res.totalVideos} loaded${res.sync.pagesFetched ? ` · ${res.sync.pagesFetched} pages` : ''}`;
          }
        }
        scheduleSyncPoll();
      }
    }, 3000);
  }

  async function loadHub() {
    stopSyncPolling();
    st.surface = 'channels';
    st.view = 'hub';
    closePlayer();
    if (!user()) return render();
    if (!st.config) {
      const cfg = await guarded(() => api.getConfig());
      if (cfg) st.config = cfg;
    }
    const res = await guarded(() => api.getOverview());
    if (res?.overview) st.overview = res.overview;
    else if (!st.overview) st.error = 'Could not load your channels.';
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
      st.error = 'Channel not found.';
      return render();
    }
    st.detail = res.channel;
    st.page = res.channel.pagination.page;
    render();

    if (res.channel.sync?.state === 'running') {
      scheduleSyncPoll();
    } else {
      stopSyncPolling();
    }

    if (st.pendingPlayUpNext) {
      const targetId = typeof st.pendingPlayUpNext === 'string' ? st.pendingPlayUpNext : '';
      st.pendingPlayUpNext = false;
      openPlayer(targetId);
      return;
    }
    if (!opts.noScroll && (first || opts.scrollUpNext)) {
      scrollToUpNext(true, Boolean(opts.scrollUpNext));
    }
  }

  async function init(routeState) {
    bind();
    const id = routeState?.subview === 'detail' ? routeState.noteId : '';
    if (id) await loadDetail(id);
    else await loadHub();
  }

  async function refreshDetail(opts = {}) {
    await loadDetail(st.channelId, opts);
  }

  async function toggleItem(videoId, body, opts = {}) {
    const aiSel = getAiSelection();
    const res = await guarded(() =>
      api.toggleItem(st.channelId, videoId, {
        ...body,
        ...aiSel,
      }),
    );
    if (!res) return null;
    if (res.transitionedToDone) {
      st.lastDoneId = videoId;
      reviewCtrl.state.pendingRequested = false;
      toast('Short completed — AI is extracting its idioms.');
      global.FlaptapWorkspace?.refreshStats?.();
    }
    await loadDetail(st.channelId, {
      pageOverride: st.page || undefined,
      noScroll: !res.transitionedToDone || st.playerOpen || opts.scroll === false,
      scrollUpNext: res.transitionedToDone && !st.playerOpen && opts.scroll !== false,
    });
    if (st.playerOpen && st.playerVideoId === videoId) {
      void loadVideoReview(videoId, { polls: res.transitionedToDone ? 1 : 0, silent: !res.transitionedToDone });
    }
    setTimeout(() => {
      if (st.lastDoneId === videoId) {
        st.lastDoneId = '';
      }
    }, 900);
    return res;
  }

  /* ---------- Events ---------- */

  let bound = false;
  function bind() {
    if (bound) return;
    bound = true;
    const el = root();
    el.addEventListener('click', onClick);
    el.addEventListener('change', (e) => {
      if (e.target.matches?.('[data-ch-review-mastery]')) {
        reviewCtrl.state.mastery = e.target.value || 'all';
        void reviewCtrl.load({ reset: true });
      }
    });
    el.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-ch-open]')) {
        e.preventDefault();
        nav(e.target.dataset.chOpen);
      } else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-ch-play]')) {
        e.preventDefault();
        openPlayer(e.target.dataset.chPlay);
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
        closePlayer();
      } else if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        stepPlayer(1);
      } else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        stepPlayer(-1);
      } else if (e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        const v = st.detail?.videos?.find((x) => x.id === st.playerVideoId);
        if (v) toggleItem(v.id, { checkAll: v.status !== 'done' });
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
      closePlayer();
    });
    global.addEventListener('flaptap:translation-prefs-changed', () => {
      const pill = document.getElementById('ch-player-lang-pill');
      if (pill) pill.textContent = getTranslationPref().shortLabel;
      if (st.playerOpen && st.playerAiOpen) {
        const langSel = document.getElementById('ch-player-lang-select');
        const dialectSel = document.getElementById('ch-player-dialect-select');
        const resetBtn = document.getElementById('ch-player-lang-reset');
        const scopeBadge = document.getElementById('ch-player-lang-scope');
        if (langSel && global.FlaptapTranslationPrefs) {
          global.FlaptapTranslationPrefs.populateDualSelects({
            langSelect: langSel,
            dialectSelect: dialectSel,
            resetBtn,
            scopeBadge,
            featureId: 'channels',
          });
        }
      }
      if (st.surface === 'review' && document.documentElement.getAttribute('data-active-section') === 'channels') {
        renderMain();
      }
    });
    void global.FlaptapTranslationPrefs?.ensureCatalog?.();
  }

  async function onClick(e) {
    const t = e.target;

    // Close open overflow menu if clicking outside it
    if (st.menuOpen && !t.closest('.ch-menu-wrap')) {
      st.menuOpen = false;
      renderMain();
    }

    const actEl = t.closest('[data-ch-act]');
    const act = actEl?.dataset.chAct;

    if (actEl && actEl.classList.contains('ch-sheet-wrap') && t.closest('[data-stop]')) return;
    if (act === 'close-sheet') {
      if (actEl.classList.contains('ch-sheet-wrap') && t.closest('[data-stop]')) return;
      st.sheetOpen = false;
      return render();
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
        st.surface = 'review';
        renderMain();
        if (!reviewCtrl.state.loaded) void reviewCtrl.load({ reset: true });
      } else {
        st.surface = 'channels';
        renderMain();
        if (st.view === 'detail' && !st.detail && st.channelId) void loadDetail(st.channelId);
        else if (st.view === 'hub' && !st.overview) void loadHub();
      }
      return;
    }

    const hearEl = t.closest('[data-ch-hear]');
    if (hearEl) {
      const id = hearEl.dataset.chHear;
      const item =
        st.videoReview.items.find((i) => i.id === id) ||
        reviewCtrl.findItem(id);
      if (!item) return;
      if (st.playerOpen && item.videoId === st.playerVideoId) {
        if (playerYt?.isPlayingClip?.(item.id)) {
          playerYt.pause();
        } else {
          seekPlayerTo(item.startSec || 0, item.endSec || 0, item.id);
        }
      } else {
        reviewCtrl.openMiniPlayer(item);
      }
      return;
    }

    if (await reviewCtrl.handleClick(e)) return;

    const playEl = t.closest('[data-ch-play]');
    if (playEl) {
      return openPlayer(playEl.dataset.chPlay);
    }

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
          { type: 'navigate', href: '/channels' },
          'Sign in to track your Shorts and idioms.',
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
        return openPlayer(st.detail?.upNextVideo?.id || '');
      case 'close-player':
        return closePlayer();
      case 'player-prev':
        return stepPlayer(-1);
      case 'player-rate':
        st.playerRate = st.playerRate < 1 ? 1.0 : 0.75;
        playerYt?.setRate(st.playerRate);
        return refreshPlayerRailOnly();
      case 'toggle-player-ai':
        st.playerAiOpen = !st.playerAiOpen;
        return refreshPlayerSide();
      case 'player-drawer':
        st.playerDrawerOpen = !st.playerDrawerOpen;
        return renderPlayer();
      case 'player-done-next': {
        const v = st.detail?.videos?.find((x) => x.id === videoId);
        if (v && v.status !== 'done') {
          await toggleItem(videoId, { checkAll: true }, { scroll: false });
        }
        return stepPlayer(1);
      }
      case 'open-shelf':
        st.surface = 'review';
        reviewCtrl.state.channelId = chId || '';
        reviewCtrl.state.kind = 'all';
        reviewCtrl.state.q = '';
        reviewCtrl.state.pendingRequested = false;
        renderMain();
        return reviewCtrl.load({ reset: true });
      case 'hub-rapid':
        return reviewCtrl.startRapidReview({ dueOnly: true });
      case 'channel-rapid':
        return reviewCtrl.startRapidReview({ channelId: chId, dueOnly: true });
      case 'review-extract': {
        const force = actEl.dataset.force === '1';
        const res = await guarded(() =>
          api.extractVideoReview(st.channelId, videoId, force, getAiSelection()),
        );
        if (res?.queued) {
          toast('Extracting idioms with AI…');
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
        if (await guarded(() => api.updateChannel(st.channelId, { queueDirection: next }))) {
          return refreshDetail();
        }
        return;
      }
      case 'sync': {
        st.syncing = true;
        renderMain();
        const r = await guarded(() => api.syncChannel(st.channelId));
        st.syncing = false;
        if (r) {
          toast(r.addedCount ? `Added ${r.addedCount} new Shorts.` : 'Syncing full Shorts catalog…');
          await refreshDetail({ noScroll: true });
        } else {
          renderMain();
        }
        return;
      }
      case 'reset':
        st.menuOpen = false;
        if (confirm('Reset progress for all Shorts in this channel?')) {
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
            toast('Channel removed.');
            return nav('');
          }
        }
        return renderMain();
      case 'delete-video':
        if (confirm('Remove this Short?')) {
          if (await guarded(() => api.deleteVideo(st.channelId, videoId))) return refreshDetail({ noScroll: true });
        }
        return;
      case 'submit-videos': {
        const txt = document.getElementById('ch-add-urls')?.value || '';
        const r = await guarded(() => api.addVideos(st.channelId, txt));
        if (r) {
          st.sheetOpen = false;
          toast(`Added ${r.addedCount} video(s).`);
          return refreshDetail({ noScroll: true });
        }
        return;
      }
    }
  }

  async function onSubmit(e) {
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
          category: fd.get('category'),
          queueDirection: fd.get('queueDirection'),
          batchUrlsText: fd.get('batchUrlsText'),
          targetLanguage: getTranslationPref().tag,
        }),
      );
      st.creating = false;
      if (res?.channel) {
        st.sheetOpen = false;
        toast(`${res.channel.title} added — syncing all Shorts.`);
        return nav(res.channel.id);
      }
      return renderMain();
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
          kind: 'idiom',
        }),
      );
      if (res?.item) {
        toast(`Saved "${text}" to your Idiom Library.`);
        manualForm.reset();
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
    closePlayer();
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
