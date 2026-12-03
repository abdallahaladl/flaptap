/* ==========================================================================
   CHANNELS — FEATURE SHELL (channels/index.js)
   YouTube Shorts tracker + immersive vertical Shorts player.
   Paste a channel link once -> auto-fetches Shorts, auto-scrolls directly to
   Up Next (skipping completed Shorts), and lets you watch & shadow downward
   through older Shorts across desktop, tablet, and mobile.
   ========================================================================== */
(function (global) {
  'use strict';

  const U = global.FlaptapUtils;
  const api = global.FlaptapChannelsApi;
  const esc = U.escapeHtml;
  const VIEW_MODE_KEY = 'flaptap_channels_view_mode';

  const st = {
    view: 'hub',
    viewMode: localStorage.getItem(VIEW_MODE_KEY) === 'list' ? 'list' : 'grid',
    config: null,
    overview: null,
    detail: null,
    channelId: '',
    filter: 'all',
    q: '',
    page: 0,
    loadedMaxPage: 1,
    expanded: new Set(),
    sheetOpen: false,
    creating: false,
    syncing: false,
    loadingMore: false,
    lastDoneId: '',
    error: '',
    // Vertical Shorts Player
    playerOpen: false,
    playerVideoId: '',
    playerIframeId: '',
    playerDrawerOpen: false,
    pendingPlayUpNext: false,
  };

  const root = () => document.getElementById('ch-root');
  const user = () => global.FlaptapWorkspace?.getUser?.() || null;
  const toast = (m) => global.FlaptapWorkspace?.showToast?.(m);
  const nav = (id) => global.FlaptapRouter?.navigate('channels', { noteId: id || '' });

  const ICON = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5-7 7 7 7"/></svg>',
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
  };

  /* ---------- helpers ---------- */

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
    return `<img class="ch-thumb-img ${cls}" src="${esc(src)}" alt="${esc(v.title)}" loading="lazy" decoding="async" data-ytid="${esc(ytId)}" data-fb="0" onerror="window.FlaptapChannels && window.FlaptapChannels._onThumbErr(this)">`;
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
      .map((s, i) => {
        const cls = s.status === 'up_next' ? 'is-next' : `is-${s.status}`;
        return `<button type="button" class="ch-seg ${cls}" style="--seg-color:${esc(color)};--seg-delay:${i * 12}ms" data-ch-seg="${s.segmentIndex}" title="#${s.startOrder}–${s.endOrder} · ${s.completedCount}/${s.totalCount} done"><i style="height:${Math.max(10, s.fillPct)}%"></i></button>`;
      })
      .join('')}</div>`;
  }

  function statusChip(status, isUpNext) {
    if (status === 'done') return '<span class="ch-chip ch-chip-done">Done</span>';
    if (status === 'progress') return '<span class="ch-chip ch-chip-progress">In progress</span>';
    if (isUpNext) return '<span class="ch-chip ch-chip-next">Up next</span>';
    return '<span class="ch-chip ch-chip-new">New</span>';
  }

  function authGate() {
    return `<div class="ch-empty"><div class="ch-empty-orb">${ICON.play}</div>
      <h2>Watch &amp; track YouTube Shorts without scrolling</h2>
      <p>Sign in to paste any channel link, pull its Shorts automatically, track every Short you study, and jump straight to what is next.</p>
      <button class="ch-btn ch-btn-primary" data-ch-act="signin">Sign in to start</button></div>`;
  }

  /* ---------- hub ---------- */

  function renderHub() {
    const o = st.overview;
    if (!o) return `<div class="ch-loading"><span class="ch-spinner"></span></div>`;
    const spot = o.upNextSpotlight;

    const header = `<header class="ch-hero">
      <div class="ch-hero-copy">
        <span class="ch-eyebrow">Studio</span>
        <h1>Channels</h1>
        <p>Paste a YouTube channel link once. Watch Shorts right here and pick up at your exact next video.</p>
      </div>
      <div class="ch-hero-stats">
        ${ring(o.overallCompletionPct, 84)}
        <dl>
          <div><dt>Done</dt><dd>${o.completedVideos}<small>/${o.totalVideos}</small></dd></div>
          <div><dt>Remaining</dt><dd>${o.remainingVideos}</dd></div>
          <div><dt>Channels</dt><dd>${o.totalChannels}</dd></div>
        </dl>
      </div>
      <button class="ch-btn ch-btn-primary" data-ch-act="open-sheet">${ICON.plus}<span>Add channel</span></button>
    </header>`;

    const spotlight = spot
      ? `<section class="ch-spot" style="--ch-accent:${esc(spot.channelAccentColor)}">
          <div class="ch-spot-body">
            <div class="ch-spot-meta"><span class="ch-spot-badge">Up next</span><span>${esc(spot.channelTitle)} · #${spot.video.queueOrderNumber}</span></div>
            <h2>${esc(spot.video.title)}</h2>
            <p>${esc(spot.video.description || '')}</p>
            <div class="ch-spot-words">${spot.video.items
              .filter((i) => i.kind === 'word')
              .slice(0, 4)
              .map((i) => `<span>${esc(i.term)}</span>`)
              .join('')}</div>
            <div class="ch-spot-actions">
              <button class="ch-btn ch-btn-primary" data-ch-act="watch-spot" data-channel="${esc(spot.channelId)}" data-video="${esc(spot.video.id)}">${ICON.play}<span>Watch Up Next</span></button>
              <button class="ch-btn ch-btn-ghost" data-ch-act="resume" data-channel="${esc(spot.channelId)}">Open channel</button>
            </div>
          </div>
          <button type="button" class="ch-spot-thumb" data-ch-act="watch-spot" data-channel="${esc(spot.channelId)}" data-video="${esc(spot.video.id)}" aria-label="Watch ${esc(spot.video.title)}">
            ${thumbImgHtml(spot.video)}
            <span class="ch-spot-play">${ICON.play}</span>
          </button>
        </section>`
      : '';

    const cards = o.channels.length
      ? o.channels.map(channelCard).join('')
      : `<div class="ch-empty ch-empty-inline"><h2>Add your first YouTube channel</h2><p>Paste any channel link or @handle — Flaptap pulls all Shorts automatically.</p>
          <button class="ch-btn ch-btn-primary" data-ch-act="open-sheet">${ICON.plus}<span>Add channel</span></button></div>`;

    return `${header}${spotlight}<section class="ch-grid" aria-label="Your channels">${cards}</section>`;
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
        next
          ? `<div class="ch-next">
              <div class="ch-next-thumb">${thumbImgHtml(next)}</div>
              <div class="ch-next-info"><small>Up next · #${next.queueOrderNumber}</small><strong>${esc(next.title)}</strong></div>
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

  /* ---------- detail ---------- */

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

    const p = d.pagination;
    const canShowMoreDb = p.page < p.totalPages;
    const canLoadMoreYt = d.hasMoreShorts && st.filter === 'all' && !st.q;

    const footerMore =
      canShowMoreDb || canLoadMoreYt
        ? `<div class="ch-more-wrap" id="ch-more-sentinel">
            <button class="ch-btn ch-btn-ghost" data-ch-act="load-more" ${st.loadingMore ? 'disabled' : ''}>
              ${st.loadingMore ? '<span class="ch-btn-spin"></span><span>Loading older Shorts…</span>' : `${ICON.down}<span>Load older Shorts</span>`}
            </button>
          </div>`
        : '';

    const bodyHtml = !d.videos.length
      ? `<div class="ch-empty ch-empty-inline"><h2>No Shorts found here</h2><p>${
          s.totalVideos === 0
            ? 'Click Sync Latest to pull Shorts from this channel, or paste custom video links.'
            : 'Try another filter or clear your search.'
        }</p></div>`
      : st.viewMode === 'grid'
        ? `<div class="ch-shorts-grid">${d.videos.map(shortGridCard).join('')}</div>`
        : `<div class="ch-list">${d.videos.map(videoRow).join('')}</div>`;

    return `<div style="--ch-accent:${esc(d.accentColor)}">
      <button class="ch-back" data-ch-act="hub">${ICON.back}<span>Channels</span></button>
      <header class="ch-hero ch-hero-detail">
        <div class="ch-hero-channel">
          ${avatarHtml(d, 'ch-avatar ch-avatar-lg')}
          <div class="ch-hero-copy">
            <span class="ch-eyebrow">${esc(d.platform)} · ${esc(d.handle)}</span>
            <h1>${esc(d.title)}</h1>
            <p><b>${s.completedVideos}</b> of <b>${s.totalVideos}</b> Shorts done · ${s.remainingVideos} remaining · ${s.completionPct}%</p>
          </div>
        </div>
        <div class="ch-hero-stats">${ring(s.completionPct, 84, d.accentColor)}</div>
        <div class="ch-hero-tools">
          ${d.upNextVideo ? `<button class="ch-btn ch-btn-primary ch-btn-sm" data-ch-act="play-upnext">${ICON.play}<span>Watch Up Next (#${d.upNextVideo.queueOrderNumber})</span></button>` : ''}
          ${d.upNextVideo ? `<button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="jump-upnext">${ICON.down}<span>Jump to Up Next</span></button>` : ''}
          <button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="sync" ${st.syncing ? 'disabled' : ''}>${ICON.sync}<span>${st.syncing ? 'Syncing…' : 'Sync latest'}</span></button>
          <div class="ch-seg-toggle" role="group" aria-label="View layout">
            <button type="button" class="${st.viewMode === 'grid' ? 'active' : ''}" data-ch-viewmode="grid" title="Shorts grid">${ICON.grid}<span>Shorts</span></button>
            <button type="button" class="${st.viewMode === 'list' ? 'active' : ''}" data-ch-viewmode="list" title="Checklist">${ICON.list}<span>Checklist</span></button>
          </div>
          <button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="direction">${d.queueDirection === 'newest_first' ? 'Newest → Oldest' : 'Oldest → Newest'}</button>
          <button class="ch-icon-btn" data-ch-act="add-videos" title="Add video links" aria-label="Add video links">${ICON.plus}</button>
          <button class="ch-icon-btn" data-ch-act="reset" title="Reset progress" aria-label="Reset progress">${ICON.reset}</button>
          <button class="ch-icon-btn ch-danger" data-ch-act="delete-channel" title="Delete channel" aria-label="Delete channel">${ICON.trash}</button>
        </div>
      </header>
      ${queueMap(d.queueMap, d.accentColor)}
      <div class="ch-toolbar">
        <div class="ch-tabs" role="tablist">${filters}</div>
        <input class="ch-search" type="search" placeholder="Search Shorts or words" value="${esc(st.q)}" data-ch-search aria-label="Search Shorts">
      </div>
      ${bodyHtml}
      ${footerMore}
    </div>`;
  }

  function shortGridCard(v) {
    const isDone = v.status === 'done';
    return `<article class="ch-short-card is-${v.status} ${v.isUpNext ? 'is-upnext' : ''} ${st.lastDoneId === v.id ? 'just-done' : ''}" data-video="${esc(v.id)}">
      <div class="ch-short-poster" data-ch-play="${esc(v.id)}" role="button" tabindex="0" aria-label="Watch ${esc(v.title)}">
        ${thumbImgHtml(v)}
        <div class="ch-short-grad"></div>
        <div class="ch-short-top">
          <span class="ch-short-num">#${v.queueOrderNumber}</span>
          ${statusChip(v.status, v.isUpNext)}
        </div>
        <div class="ch-short-play-center">${ICON.play}</div>
        <div class="ch-short-overlay-title">
          <strong>${esc(v.title)}</strong>
          <small>${v.completedItems}/${v.totalItems} drills${v.wordsCount ? ` · ${v.wordsCount} ${v.wordsCount === 1 ? 'word' : 'words'}` : ''}</small>
        </div>
      </div>
      <div class="ch-short-foot">
        <button type="button" class="ch-short-done-btn ${isDone ? 'is-done' : ''}" data-ch-quick-done="${esc(v.id)}" aria-pressed="${isDone}">
          ${ICON.check}<span>${isDone ? 'Done' : 'Mark done'}</span>
        </button>
        <button type="button" class="ch-icon-btn ch-short-more-btn" data-ch-play="${esc(v.id)}" title="Open player &amp; notes" aria-label="Open player and notes">${ICON.notes}</button>
      </div>
    </article>`;
  }

  function videoRow(v) {
    const open = st.expanded.has(v.id);
    return `<article class="ch-video is-${v.status} ${v.isUpNext ? 'is-upnext' : ''} ${st.lastDoneId === v.id ? 'just-done' : ''}" data-video="${esc(v.id)}">
      <div class="ch-video-head-wrap">
        <button type="button" class="ch-video-play-thumb" data-ch-play="${esc(v.id)}" aria-label="Play ${esc(v.title)}">
          ${thumbImgHtml(v)}
          <span class="ch-mini-play">${ICON.play}</span>
        </button>
        <button type="button" class="ch-video-head" data-ch-expand="${esc(v.id)}" aria-expanded="${open}">
          <span class="ch-order">#${v.queueOrderNumber}</span>
          <span class="ch-video-main"><strong>${esc(v.title)}</strong>
            <small>${v.wordsCount} ${v.wordsCount === 1 ? 'word' : 'words'} · ${v.completedItems}/${v.totalItems} drills</small></span>
          ${statusChip(v.status, v.isUpNext)}
          <span class="ch-bar"><i style="width:${v.progressPct}%"></i></span>
        </button>
      </div>
      ${open ? videoBody(v) : ''}
    </article>`;
  }

  function videoBody(v) {
    return `<div class="ch-video-body">
      ${drillChecklistHtml(v)}
      <div class="ch-video-actions">
        <button class="ch-btn ch-btn-primary ch-btn-sm" data-ch-play="${esc(v.id)}">${ICON.play}<span>Watch Short</span></button>
        <button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="check-all" data-video="${esc(v.id)}">${v.status === 'done' ? 'Uncheck all' : 'Mark done'}</button>
        <button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="extract" data-video="${esc(v.id)}">${ICON.sparkle}<span>Find words with AI</span></button>
        <a class="ch-btn ch-btn-ghost ch-btn-sm" href="${esc(v.sourceUrl)}" target="_blank" rel="noopener">${ICON.ext}<span>YouTube</span></a>
        <button class="ch-icon-btn ch-danger" data-ch-act="delete-video" data-video="${esc(v.id)}" aria-label="Delete video">${ICON.trash}</button>
      </div></div>`;
  }

  function drillChecklistHtml(v) {
    const items = v.items
      .map(
        (it) => `<li class="ch-item ${it.completed ? 'is-done' : ''}">
        <button type="button" class="ch-check ${it.completed ? 'on' : ''}" data-ch-toggle="${esc(it.id)}" data-video="${esc(v.id)}" aria-pressed="${it.completed}" aria-label="Mark ${esc(it.term)} ${it.completed ? 'not done' : 'done'}">${ICON.check}</button>
        <div class="ch-item-body">
          <div class="ch-item-line"><strong>${esc(it.term)}</strong><span class="ch-ipa" dir="ltr">${esc(it.ipa)}</span>${it.kind === 'stage' ? '<em class="ch-kind">Stage</em>' : ''}</div>
          ${it.translation ? `<p class="ch-tr">${esc(it.translation)}</p>` : ''}
          ${it.contextSentence ? `<p class="ch-ctx" dir="ltr">“${esc(it.contextSentence)}”</p>` : ''}
          ${it.coachTip ? `<p class="ch-tip">${esc(it.coachTip)}</p>` : ''}
        </div></li>`,
      )
      .join('');
    return `<p class="ch-muted">${esc(v.description || '')}</p>
      <ul class="ch-items">${items}</ul>
      <form class="ch-addword" data-ch-addword="${esc(v.id)}">
        <input name="term" placeholder="Add a word you heard" required aria-label="New word">
        <input name="translation" placeholder="Translation (optional)" aria-label="Translation">
        <button class="ch-btn ch-btn-ghost ch-btn-sm" type="submit">${ICON.plus}<span>Add</span></button>
      </form>`;
  }

  /* ---------- vertical Shorts player ---------- */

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
    st.playerDrawerOpen = false;
    document.body.classList.add('ch-player-lock');
    renderPlayer();
  }

  function closePlayer() {
    if (!st.playerOpen) return;
    st.playerOpen = false;
    st.playerVideoId = '';
    st.playerIframeId = '';
    st.playerDrawerOpen = false;
    document.body.classList.remove('ch-player-lock');
    const host = document.getElementById('ch-player-host');
    if (host) host.innerHTML = '';
    renderMain();
  }

  function stepPlayer(delta) {
    const list = st.detail?.videos || [];
    const idx = currentPlayerIndex();
    if (idx < 0) return;
    const nextIdx = idx + delta;
    if (nextIdx >= 0 && nextIdx < list.length) {
      st.playerVideoId = list[nextIdx].id;
      renderPlayer();
      if (nextIdx >= list.length - 4 && !st.loadingMore) {
        loadOlderShorts({ append: true });
      }
    } else if (delta > 0 && !st.loadingMore) {
      loadOlderShorts({ append: true }).then((added) => {
        const updated = st.detail?.videos || [];
        if (added && idx + 1 < updated.length) {
          st.playerVideoId = updated[idx + 1].id;
          renderPlayer();
        } else {
          toast('You reached the end of this channel.');
        }
      });
    } else {
      toast(delta < 0 ? 'Already at the first Short.' : 'No older Shorts left.');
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
    return `<div class="ch-reel-side-head">
        <div>
          <span class="ch-eyebrow">#${v.queueOrderNumber} of ${total}</span>
          <h2>${esc(v.title)}</h2>
        </div>
        <div class="ch-reel-side-head-actions">
          ${statusChip(v.status, v.isUpNext)}
          <button type="button" class="ch-icon-btn ch-drawer-close-btn" data-ch-act="player-drawer" aria-label="Close notes drawer" title="Close">${ICON.close}</button>
        </div>
      </div>
      <div class="ch-reel-done-row">
        <button type="button" class="ch-btn ch-btn-primary" data-ch-act="player-done-next" data-video="${esc(v.id)}">
          ${ICON.check}<span>${isDone ? 'Next older Short' : 'Mark done & next'}</span>
        </button>
        <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="check-all" data-video="${esc(v.id)}">
          ${isDone ? 'Unmark' : 'Mark done'}
        </button>
      </div>
      ${drillChecklistHtml(v)}
      <div class="ch-video-actions">
        <button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="extract" data-video="${esc(v.id)}">${ICON.sparkle}<span>Find words with AI</span></button>
        <a class="ch-btn ch-btn-ghost ch-btn-sm" href="${esc(v.sourceUrl)}" target="_blank" rel="noopener">${ICON.ext}<span>Open on YouTube</span></a>
      </div>`;
  }

  function buildPlayerRailHtml(v, idx, list) {
    const isDone = v.status === 'done';
    return `<button type="button" class="ch-rail-btn" data-ch-act="player-prev" ${idx <= 0 ? 'disabled' : ''} title="Previous newer Short (Up)" aria-label="Previous Short">${ICON.up}</button>
      <button type="button" class="ch-rail-btn ${isDone ? 'is-done' : ''}" data-ch-act="check-all" data-video="${esc(v.id)}" title="Mark done / not done (D)" aria-label="Toggle done">${ICON.check}<span>${isDone ? 'Done' : 'Mark'}</span></button>
      <button type="button" class="ch-rail-btn ch-rail-next-done" data-ch-act="player-done-next" data-video="${esc(v.id)}" title="Mark done &amp; go to next older Short" aria-label="Done and next">${ICON.down}<span>Next</span></button>
      <button type="button" class="ch-rail-btn ch-rail-drawer-btn" data-ch-act="player-drawer" title="Notes &amp; words" aria-label="Notes and words">${ICON.notes}<span>${v.completedItems}/${v.totalItems}</span></button>`;
  }

  function renderPlayer() {
    const host = ensurePlayerHost();
    if (!st.playerOpen || !st.detail) {
      host.innerHTML = '';
      return;
    }
    const list = st.detail.videos || [];
    const idx = Math.max(0, currentPlayerIndex());
    const v = list[idx];
    if (!v) return closePlayer();

    const s = st.detail.stats;
    const ytId = extractYtId(v);
    const sameVideoMounted =
      st.playerIframeId === v.id && host.querySelector('#ch-player-iframe-slot');

    if (sameVideoMounted) {
      const side = host.querySelector('#ch-player-side');
      const rail = host.querySelector('#ch-player-rail');
      const topStats = host.querySelector('#ch-player-top-stats');
      const drawer = host.querySelector('#ch-player-shell');
      if (side) side.innerHTML = buildPlayerSideHtml(v, idx, s.totalVideos);
      if (rail) rail.innerHTML = buildPlayerRailHtml(v, idx, list);
      if (topStats) {
        topStats.innerHTML = `<span><b>${s.completedVideos}</b>/${s.totalVideos} done (${s.completionPct}%)</span>${statusChip(v.status, v.isUpNext)}`;
      }
      if (drawer) drawer.classList.toggle('is-drawer-open', st.playerDrawerOpen);
      return;
    }

    st.playerIframeId = v.id;
    const embedSrc = ytId
      ? `https://www.youtube.com/embed/${encodeURIComponent(ytId)}?autoplay=1&playsinline=1&rel=0&modestbranding=1&loop=1&playlist=${encodeURIComponent(ytId)}&enablejsapi=1`
      : '';

    const mediaHtml = embedSrc
      ? `<iframe id="ch-yt-iframe" src="${embedSrc}" title="${esc(v.title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`
      : `<div class="ch-reel-fallback">${thumbImgHtml(v)}<a class="ch-btn ch-btn-primary" href="${esc(v.sourceUrl)}" target="_blank" rel="noopener">${ICON.ext}<span>Open video</span></a></div>`;

    host.innerHTML = `<div id="ch-player-shell" class="ch-player-overlay ${st.playerDrawerOpen ? 'is-drawer-open' : ''}" role="dialog" aria-modal="true" aria-label="Shorts player">
      <header class="ch-player-top">
        <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="close-player">${ICON.back}<span>Back to grid</span></button>
        <div class="ch-player-title">
          <strong>${esc(st.detail.title)}</strong>
          <span>#${v.queueOrderNumber} · ${esc(v.title)}</span>
        </div>
        <div id="ch-player-top-stats" class="ch-player-top-stats">
          <span><b>${s.completedVideos}</b>/${s.totalVideos} done (${s.completionPct}%)</span>
          ${statusChip(v.status, v.isUpNext)}
        </div>
      </header>
      <div class="ch-player-body">
        <div class="ch-reel-stage">
          <div id="ch-player-iframe-slot" class="ch-reel-frame">${mediaHtml}</div>
          <div id="ch-player-rail" class="ch-reel-rail">${buildPlayerRailHtml(v, idx, list)}</div>
        </div>
        <div class="ch-drawer-backdrop" data-ch-act="player-drawer" aria-hidden="true"></div>
        <aside id="ch-player-side" class="ch-reel-side">${buildPlayerSideHtml(v, idx, s.totalVideos)}</aside>
      </div>
    </div>`;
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

    let lastWheel = 0;
    host.addEventListener(
      'wheel',
      (e) => {
        if (!st.playerOpen || e.target.closest?.('#ch-player-side')) return;
        if (Math.abs(e.deltaY) < 35) return;
        const now = Date.now();
        if (now - lastWheel < 550) return;
        lastWheel = now;
        stepPlayer(e.deltaY > 0 ? 1 : -1);
      },
      { passive: true },
    );
  }

  /* ---------- modal sheet ---------- */

  function renderSheet() {
    if (!st.sheetOpen) return '';
    if (st.sheetOpen === 'videos') {
      return `<div class="ch-sheet-wrap" data-ch-act="close-sheet"><div class="ch-sheet" role="dialog" aria-label="Add video links" data-stop>
        <h2>Add video links</h2><p class="ch-muted">Paste one link per line (for TikTok, Instagram, or individual Shorts).</p>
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
      <p class="ch-muted">Paste any YouTube channel link or @handle — Flaptap pulls all Shorts, titles, and thumbnails automatically.</p>
      <form id="ch-create-form" class="ch-form">
        <input name="sourceUrl" placeholder="https://www.youtube.com/@rachelsenglish/shorts or @handle" aria-label="Channel link or handle" required>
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
            <textarea name="batchUrlsText" rows="3" placeholder="Leave empty for automatic YouTube Shorts sync" aria-label="Video links"></textarea>
          </div>
        </details>
        <div class="ch-sheet-actions">
          <button type="button" class="ch-btn ch-btn-ghost" data-ch-act="close-sheet">Cancel</button>
          <button class="ch-btn ch-btn-primary" type="submit" ${st.creating ? 'disabled' : ''}>
            ${st.creating ? '<span class="ch-btn-spin"></span><span>Importing Shorts…</span>' : 'Add &amp; Sync Shorts'}
          </button>
        </div>
      </form>
      <h3 class="ch-sub">Or start with a built-in channel</h3>
      <div class="ch-presets">${presets}</div>
    </div></div>`;
  }

  /* ---------- render & data ---------- */

  function renderMain() {
    const el = root();
    if (!el) return;
    let html;
    if (!user()) html = authGate();
    else if (st.error) {
      html = `<div class="ch-empty"><p>${esc(st.error)}</p><button class="ch-btn ch-btn-primary" data-ch-act="retry">Try again</button></div>`;
    } else {
      html = st.view === 'detail' ? renderDetail() : renderHub();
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
    observeMoreSentinel();
  }

  function render() {
    renderMain();
    if (st.playerOpen) renderPlayer();
  }

  let moreObserver = null;
  function observeMoreSentinel() {
    if (moreObserver) {
      moreObserver.disconnect();
      moreObserver = null;
    }
    const sentinel = document.getElementById('ch-more-sentinel');
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;
    moreObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !st.loadingMore && st.view === 'detail') {
          loadOlderShorts({ append: true });
        }
      },
      { rootMargin: '240px' },
    );
    moreObserver.observe(sentinel);
  }

  function scrollToUpNext(highlight = true) {
    requestAnimationFrame(() => {
      const target = document.querySelector('.ch-short-card.is-upnext, .ch-video.is-upnext');
      if (!target) return;
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (highlight) {
        target.classList.add('is-spotlight-pulse');
        setTimeout(() => target.classList.remove('is-spotlight-pulse'), 1600);
      }
    });
  }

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

  async function loadHub() {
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
    st.view = 'detail';
    st.channelId = id;
    if (!user()) return render();
    const first = !st.detail || st.detail.id !== id;
    if (first) {
      st.detail = null;
      st.filter = 'all';
      st.q = '';
      st.page = 0;
      st.loadedMaxPage = 1;
      st.expanded = new Set();
      render();
    }

    const requestLimit = st.loadedMaxPage > 1 && !opts.pageOverride ? st.loadedMaxPage * 48 : 48;
    const res = await guarded(() =>
      api.getChannel(id, {
        status: st.filter,
        q: st.q,
        page: opts.pageOverride || (st.page > 1 && st.loadedMaxPage === 1 ? st.page : undefined),
        limit: requestLimit,
      }),
    );
    if (!res?.channel) {
      st.error = 'Channel not found.';
      return render();
    }
    st.detail = res.channel;
    st.page = res.channel.pagination.page;
    if (first || opts.expandUpNext) {
      const next = res.channel.videos.find((v) => v.isUpNext);
      if (next) st.expanded.add(next.id);
    }
    render();

    if (st.pendingPlayUpNext) {
      const targetId = typeof st.pendingPlayUpNext === 'string' ? st.pendingPlayUpNext : '';
      st.pendingPlayUpNext = false;
      openPlayer(targetId);
      return;
    }
    if (first || opts.scrollUpNext) {
      scrollToUpNext(true);
    }
  }

  async function loadOlderShorts({ append = true } = {}) {
    if (st.loadingMore || !st.detail) return 0;
    const p = st.detail.pagination;
    st.loadingMore = true;
    renderMain();

    let added = 0;
    try {
      if (p.page < p.totalPages) {
        const nextPage = p.page + 1;
        const res = await guarded(() =>
          api.getChannel(st.channelId, {
            status: st.filter,
            q: st.q,
            page: nextPage,
            limit: p.limit,
          }),
        );
        if (res?.channel?.videos?.length) {
          const existingIds = new Set(st.detail.videos.map((v) => v.id));
          const fresh = res.channel.videos.filter((v) => !existingIds.has(v.id));
          added = fresh.length;
          st.detail = {
            ...res.channel,
            videos: append ? [...st.detail.videos, ...fresh] : res.channel.videos,
          };
          st.loadedMaxPage = Math.max(st.loadedMaxPage, nextPage);
          st.page = nextPage;
        }
      } else if (st.detail.hasMoreShorts) {
        const res = await guarded(() => api.loadMoreShorts(st.channelId));
        if (res) {
          added = Number(res.addedCount) || 0;
          await loadDetail(st.channelId);
          return added;
        }
      }
    } finally {
      st.loadingMore = false;
      render();
    }
    return added;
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
    const res = await guarded(() => api.toggleItem(st.channelId, videoId, body));
    if (!res) return null;
    if (res.transitionedToDone) {
      st.lastDoneId = videoId;
      toast('Short done — next one is lined up.');
      global.FlaptapWorkspace?.refreshStats?.();
    }
    await loadDetail(st.channelId, {
      expandUpNext: res.transitionedToDone && !st.playerOpen,
      scrollUpNext: res.transitionedToDone && !st.playerOpen && opts.scroll !== false,
    });
    st.lastDoneId = '';
    return res;
  }

  /* ---------- events ---------- */

  let bound = false;
  function bind() {
    if (bound) return;
    bound = true;
    const el = root();
    el.addEventListener('click', onClick);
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
    el.addEventListener('input', (e) => {
      if (!e.target.matches?.('[data-ch-search]')) return;
      clearTimeout(searchTimer);
      const val = e.target.value;
      searchTimer = setTimeout(async () => {
        st.q = val;
        st.page = 0;
        st.loadedMaxPage = 1;
        await loadDetail(st.channelId);
        const input = document.querySelector('[data-ch-search]');
        if (input) {
          input.focus();
          input.setSelectionRange(val.length, val.length);
        }
      }, 280);
    });

    global.addEventListener('keydown', (e) => {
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
      if (document.body.dataset.activeSection === 'channels') {
        st.view === 'detail' && st.channelId ? loadDetail(st.channelId) : loadHub();
      }
    });
    global.addEventListener('flaptap:data-purged', () => {
      st.overview = null;
      st.detail = null;
      closePlayer();
    });
  }

  async function onClick(e) {
    const t = e.target;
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
          const per = d.pagination.limit || 48;
          const targetPage = Math.max(1, Math.ceil(segment.startOrder / per));
          await loadDetail(st.channelId, { pageOverride: targetPage });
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
      const vid = quickDone.dataset.chQuickDone;
      const v = st.detail?.videos?.find((x) => x.id === vid);
      return toggleItem(vid, { checkAll: v?.status !== 'done' }, { scroll: false });
    }

    const playEl = t.closest('[data-ch-play]');
    if (playEl) {
      return openPlayer(playEl.dataset.chPlay);
    }

    const open = t.closest('[data-ch-open]');
    if (open && !t.closest('button, a')) return nav(open.dataset.chOpen);

    const tab = t.closest('[data-ch-filter]');
    if (tab) {
      st.filter = tab.dataset.chFilter;
      st.page = 0;
      st.loadedMaxPage = 1;
      return loadDetail(st.channelId);
    }

    const exp = t.closest('[data-ch-expand]');
    if (exp) {
      const id = exp.dataset.chExpand;
      st.expanded.has(id) ? st.expanded.delete(id) : st.expanded.add(id);
      return renderMain();
    }
    const tog = t.closest('[data-ch-toggle]');
    if (tog) return toggleItem(tog.dataset.video, { itemId: tog.dataset.chToggle });

    if (!act) return;
    const videoId = actEl.dataset.video;
    const chId = actEl.dataset.channel;

    switch (act) {
      case 'signin':
        return global.FlaptapWorkspace?.requireAuthBeforeAction?.(
          { type: 'navigate', href: '/channels' },
          'Sign in to track your Shorts.',
        );
      case 'retry':
        return st.view === 'detail' ? loadDetail(st.channelId) : loadHub();
      case 'open-sheet':
        st.sheetOpen = true;
        return renderMain();
      case 'add-videos':
        st.sheetOpen = 'videos';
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
      case 'jump-upnext':
        return scrollToUpNext(true);
      case 'close-player':
        return closePlayer();
      case 'player-prev':
        return stepPlayer(-1);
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
      case 'sync': {
        if (st.syncing) return;
        st.syncing = true;
        renderMain();
        try {
          const res = await guarded(() => api.syncChannel(st.channelId));
          if (res?.channel) {
            st.detail = res.channel;
            toast(
              res.addedCount > 0
                ? `${res.addedCount} new Short${res.addedCount === 1 ? '' : 's'} synced`
                : 'Already up to date',
            );
          }
        } finally {
          st.syncing = false;
          render();
        }
        return;
      }
      case 'load-more':
        return loadOlderShorts({ append: true });
      case 'pin': {
        const c = st.overview?.channels.find((x) => x.id === chId);
        const res = await guarded(() => api.updateChannel(chId, { isPinned: !c?.isPinned }));
        if (res) await loadHub();
        return;
      }
      case 'direction': {
        const next = st.detail.queueDirection === 'newest_first' ? 'oldest_first' : 'newest_first';
        const res = await guarded(() => api.updateChannel(st.channelId, { queueDirection: next }));
        if (res) await loadDetail(st.channelId, { scrollUpNext: true, expandUpNext: true });
        return;
      }
      case 'reset':
        if (!global.confirm('Reset progress for every Short in this channel?')) return;
        if (await guarded(() => api.resetChannel(st.channelId))) {
          toast('Progress reset');
          await loadDetail(st.channelId, { scrollUpNext: true });
        }
        return;
      case 'delete-channel':
        if (!global.confirm('Delete this channel and all its tracking?')) return;
        if (await guarded(() => api.deleteChannel(st.channelId))) {
          st.detail = null;
          nav('');
        }
        return;
      case 'delete-video':
        if (!global.confirm('Remove this Short from the queue?')) return;
        if (await guarded(() => api.deleteVideo(st.channelId, videoId))) await refreshDetail();
        return;
      case 'check-all': {
        const v = st.detail.videos.find((x) => x.id === videoId);
        return toggleItem(videoId, { checkAll: v?.status !== 'done' });
      }
      case 'extract': {
        actEl.disabled = true;
        const span = actEl.querySelector('span');
        if (span) span.textContent = 'Thinking…';
        const res = await guarded(() => api.extractWords(st.channelId, videoId, {}));
        if (res) toast(`${res.extracted} word${res.extracted === 1 ? '' : 's'} found`);
        return refreshDetail();
      }
      case 'submit-videos': {
        const text = document.getElementById('ch-add-urls')?.value || '';
        const res = await guarded(() => api.addVideos(st.channelId, text));
        if (res) {
          st.sheetOpen = false;
          toast(`${res.addedCount} added${res.skippedDuplicatesCount ? `, ${res.skippedDuplicatesCount} duplicates skipped` : ''}`);
          await refreshDetail();
        }
        return;
      }
      default:
    }
  }

  async function onSubmit(e) {
    const form = e.target;
    if (form.id === 'ch-create-form') {
      e.preventDefault();
      if (st.creating) return;
      const f = Object.fromEntries(new FormData(form).entries());
      if (!String(f.sourceUrl || '').trim() && !String(f.title || '').trim()) {
        return toast('Paste a YouTube channel link or @handle.');
      }
      st.creating = true;
      renderMain();
      try {
        const res = await guarded(() => api.createChannel(f));
        if (res?.channel) {
          st.sheetOpen = false;
          const count = res.channel.stats?.totalVideos || 0;
          toast(`${res.channel.title} added (${count} Shorts)`);
          nav(res.channel.id);
        }
      } finally {
        st.creating = false;
        renderMain();
      }
    } else if (form.dataset.chAddword) {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(form).entries());
      const res = await guarded(() => api.addWord(st.channelId, form.dataset.chAddword, f));
      if (res) await refreshDetail();
    }
  }

  function _onThumbErr(img) {
    const ytId = img.dataset.ytid;
    const step = Number(img.dataset.fb || 0);
    if (ytId && step === 0) {
      img.dataset.fb = '1';
      img.src = `https://i.ytimg.com/vi/${ytId}/frame0.jpg`;
    } else if (ytId && step === 1) {
      img.dataset.fb = '2';
      img.src = `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
    } else {
      img.style.display = 'none';
    }
  }

  global.FlaptapChannels = {
    init,
    applyRouteState: init,
    onDeactivate: closePlayer,
    getState: () => st,
    _onThumbErr,
  };
})(window);
