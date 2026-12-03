/* ==========================================================================
   CHANNELS — FEATURE SHELL (channels/index.js)
   Hub (/channels) + Queue detail (/channels/:id). Tracks every Short per
   channel: new → progress → done (derived strictly from checked drill items),
   and always jumps straight to the video that is Up Next.
   ========================================================================== */
(function (global) {
  'use strict';

  const U = global.FlaptapUtils;
  const api = global.FlaptapChannelsApi;
  const esc = U.escapeHtml;

  const st = {
    view: 'hub',
    config: null,
    overview: null,
    detail: null,
    channelId: '',
    filter: 'all',
    q: '',
    page: 0,
    expanded: new Set(),
    loading: false,
    error: '',
    sheetOpen: false,
    lastDoneId: '',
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
    ext: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m12 17 0 5M8 3h8l-1 7 3 3H6l3-3-1-7Z"/></svg>',
    sparkle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3"/></svg>',
    reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v6h6M20 20v-6h-6"/><path d="M20 10A8 8 0 0 0 6 6.3L4 10M4 14a8 8 0 0 0 14 3.7l2-3.7"/></svg>',
  };

  /* ---------- tiny view helpers ---------- */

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
        return `<button type="button" class="ch-seg ${cls}" style="--seg-color:${esc(color)};--seg-delay:${i * 14}ms" data-ch-seg="${s.segmentIndex}" title="#${s.startOrder}–${s.endOrder} · ${s.completedCount}/${s.totalCount} done"><i style="height:${Math.max(8, s.fillPct)}%"></i></button>`;
      })
      .join('')}</div>`;
  }

  function statusChip(status) {
    const label = status === 'done' ? 'Done' : status === 'progress' ? 'In progress' : 'New';
    return `<span class="ch-chip ch-chip-${status}">${label}</span>`;
  }

  function authGate() {
    return `<div class="ch-empty"><div class="ch-empty-orb">${ICON.play}</div>
      <h2>Never lose your place in a Short again</h2>
      <p>Sign in to follow channels, track every video you shadow, and jump straight to what's next.</p>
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
        <p>Every Short you shadow, tracked. Pick up exactly where you left off.</p>
      </div>
      <div class="ch-hero-stats">
        ${ring(o.overallCompletionPct, 84)}
        <dl>
          <div><dt>Videos done</dt><dd>${o.completedVideos}<small>/${o.totalVideos}</small></dd></div>
          <div><dt>Remaining</dt><dd>${o.remainingVideos}</dd></div>
          <div><dt>Words</dt><dd>${o.totalWordsHarvested}</dd></div>
        </dl>
      </div>
      <button class="ch-btn ch-btn-primary" data-ch-act="open-sheet">${ICON.plus}<span>Add channel</span></button>
    </header>`;

    const spotlight = spot
      ? `<section class="ch-spot" style="--ch-accent:${esc(spot.channelAccentColor)}">
          <div class="ch-spot-meta"><span class="ch-spot-badge">Up next</span><span>${esc(spot.channelTitle)} · #${spot.video.queueOrderNumber}</span></div>
          <h2>${esc(spot.video.title)}</h2>
          <p>${esc(spot.video.description || '')}</p>
          <div class="ch-spot-words">${spot.video.items
            .filter((i) => i.kind === 'word')
            .slice(0, 4)
            .map((i) => `<span>${esc(i.term)}</span>`)
            .join('')}</div>
          <div class="ch-spot-actions">
            <button class="ch-btn ch-btn-primary" data-ch-act="resume" data-channel="${esc(spot.channelId)}">${ICON.play}<span>Continue</span></button>
            <a class="ch-btn ch-btn-ghost" href="${esc(spot.video.sourceUrl)}" target="_blank" rel="noopener">${ICON.ext}<span>Open video</span></a>
          </div>
        </section>`
      : '';

    const cards = o.channels.length
      ? o.channels.map(channelCard).join('')
      : `<div class="ch-empty ch-empty-inline"><h2>Add your first channel</h2><p>Start from a starter channel or paste any channel link and video URLs.</p>
          <button class="ch-btn ch-btn-primary" data-ch-act="open-sheet">${ICON.plus}<span>Add channel</span></button></div>`;

    return `${header}${spotlight}<section class="ch-grid" aria-label="Your channels">${cards}</section>`;
  }

  function channelCard(c) {
    const s = c.stats;
    const next = c.upNextVideo;
    return `<article class="ch-card" style="--ch-accent:${esc(c.accentColor)}" data-ch-open="${esc(c.id)}" tabindex="0" role="link" aria-label="Open ${esc(c.title)}">
      <div class="ch-card-top">
        <div class="ch-avatar">${esc((c.title || '?').slice(0, 1).toUpperCase())}</div>
        <div class="ch-card-title"><h3>${esc(c.title)}</h3><span>${esc(c.handle)} · ${esc(c.platform)}</span></div>
        ${ring(s.completionPct, 52, c.accentColor)}
      </div>
      ${queueMap(c.queueMap, c.accentColor)}
      <div class="ch-card-stats"><span><b>${s.completedVideos}</b>/${s.totalVideos} videos</span><span>${s.remainingVideos} left</span><span>~${s.estimatedRemainingMinutes} min</span></div>
      ${
        next
          ? `<div class="ch-next"><small>Up next · #${next.queueOrderNumber}</small><strong>${esc(next.title)}</strong></div>`
          : `<div class="ch-next ch-next-done"><strong>${s.totalVideos ? 'Channel complete' : 'No videos yet — add some'}</strong></div>`
      }
      <div class="ch-card-actions">
        <button class="ch-btn ch-btn-primary ch-btn-sm" data-ch-act="resume" data-channel="${esc(c.id)}">${next ? 'Resume' : 'Open'}</button>
        <button class="ch-icon-btn ${c.isPinned ? 'is-on' : ''}" data-ch-act="pin" data-channel="${esc(c.id)}" aria-label="Pin channel" title="Pin">${ICON.pin}</button>
      </div>
    </article>`;
  }

  /* ---------- detail ---------- */

  function renderDetail() {
    const d = st.detail;
    if (!d) return `<div class="ch-loading"><span class="ch-spinner"></span></div>`;
    const s = d.stats;
    const filters = ['all', 'new', 'progress', 'done']
      .map(
        (f) =>
          `<button class="ch-tab ${st.filter === f ? 'active' : ''}" data-ch-filter="${f}">${f === 'all' ? 'All' : f === 'new' ? 'New' : f === 'progress' ? 'In progress' : 'Done'}</button>`,
      )
      .join('');
    const p = d.pagination;
    const pager =
      p.totalPages > 1
        ? `<nav class="ch-pager"><button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-page="${p.page - 1}" ${p.page <= 1 ? 'disabled' : ''}>Previous</button>
            <span>Page ${p.page} of ${p.totalPages}</span>
            <button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-page="${p.page + 1}" ${p.page >= p.totalPages ? 'disabled' : ''}>Next</button>
            ${d.upNextVideo ? `<button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-page="${p.upNextPage}">Jump to up next</button>` : ''}</nav>`
        : '';

    return `<div style="--ch-accent:${esc(d.accentColor)}">
      <button class="ch-back" data-ch-act="hub">${ICON.back}<span>Channels</span></button>
      <header class="ch-hero ch-hero-detail">
        <div class="ch-hero-copy">
          <span class="ch-eyebrow">${esc(d.platform)} · ${esc(d.handle)}</span>
          <h1>${esc(d.title)}</h1>
          <p>${s.completedVideos} of ${s.totalVideos} videos · ${s.completedDrills}/${s.totalDrills} drills · ${s.remainingVideos} left (~${s.estimatedRemainingMinutes} min)</p>
        </div>
        <div class="ch-hero-stats">${ring(s.completionPct, 84, d.accentColor)}</div>
        <div class="ch-hero-tools">
          <button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="add-videos">${ICON.plus}<span>Add videos</span></button>
          <button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="direction">${d.queueDirection === 'newest_first' ? 'Newest first' : 'Oldest first'}</button>
          <button class="ch-icon-btn" data-ch-act="reset" title="Reset progress" aria-label="Reset progress">${ICON.reset}</button>
          <button class="ch-icon-btn ch-danger" data-ch-act="delete-channel" title="Delete channel" aria-label="Delete channel">${ICON.trash}</button>
        </div>
      </header>
      ${queueMap(d.queueMap, d.accentColor)}
      <div class="ch-toolbar"><div class="ch-tabs" role="tablist">${filters}</div>
        <input class="ch-search" type="search" placeholder="Search videos or words" value="${esc(st.q)}" data-ch-search aria-label="Search videos"></div>
      <div class="ch-list">${d.videos.length ? d.videos.map(videoRow).join('') : '<p class="ch-muted">No videos match.</p>'}</div>
      ${pager}
    </div>`;
  }

  function videoRow(v) {
    const open = st.expanded.has(v.id);
    return `<article class="ch-video is-${v.status} ${v.isUpNext ? 'is-upnext' : ''} ${st.lastDoneId === v.id ? 'just-done' : ''}" data-video="${esc(v.id)}">
      <button class="ch-video-head" data-ch-expand="${esc(v.id)}" aria-expanded="${open}">
        <span class="ch-order">#${v.queueOrderNumber}</span>
        <span class="ch-video-main"><strong>${esc(v.title)}</strong>
          <small>${v.wordsCount} ${v.wordsCount === 1 ? 'word' : 'words'} · ${v.completedItems}/${v.totalItems} drills · ${U.formatDuration(v.durationSeconds)}</small></span>
        ${v.isUpNext ? '<span class="ch-chip ch-chip-next">Up next</span>' : statusChip(v.status)}
        <span class="ch-bar"><i style="width:${v.progressPct}%"></i></span>
      </button>
      ${open ? videoBody(v) : ''}
    </article>`;
  }

  function videoBody(v) {
    const items = v.items
      .map(
        (it) => `<li class="ch-item ${it.completed ? 'is-done' : ''}">
        <button class="ch-check ${it.completed ? 'on' : ''}" data-ch-toggle="${esc(it.id)}" data-video="${esc(v.id)}" aria-pressed="${it.completed}" aria-label="Mark ${esc(it.term)} ${it.completed ? 'not done' : 'done'}">${ICON.check}</button>
        <div class="ch-item-body">
          <div class="ch-item-line"><strong>${esc(it.term)}</strong><span class="ch-ipa" dir="ltr">${esc(it.ipa)}</span>${it.kind === 'stage' ? '<em class="ch-kind">Stage</em>' : ''}</div>
          ${it.translation ? `<p class="ch-tr">${esc(it.translation)}</p>` : ''}
          ${it.contextSentence ? `<p class="ch-ctx" dir="ltr">“${esc(it.contextSentence)}”</p>` : ''}
          ${it.coachTip ? `<p class="ch-tip">${esc(it.coachTip)}</p>` : ''}
        </div></li>`,
      )
      .join('');
    return `<div class="ch-video-body">
      <p class="ch-muted">${esc(v.description || '')}</p>
      <ul class="ch-items">${items}</ul>
      <form class="ch-addword" data-ch-addword="${esc(v.id)}"><input name="term" placeholder="Add a word you heard" required aria-label="New word"><input name="translation" placeholder="Translation (optional)" aria-label="Translation"><button class="ch-btn ch-btn-ghost ch-btn-sm" type="submit">${ICON.plus}<span>Add</span></button></form>
      <div class="ch-video-actions">
        <a class="ch-btn ch-btn-primary ch-btn-sm" href="${esc(v.sourceUrl)}" target="_blank" rel="noopener">${ICON.ext}<span>Watch</span></a>
        <button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="check-all" data-video="${esc(v.id)}">${v.status === 'done' ? 'Uncheck all' : 'Mark all done'}</button>
        <button class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="extract" data-video="${esc(v.id)}">${ICON.sparkle}<span>Find words with AI</span></button>
        <button class="ch-icon-btn ch-danger" data-ch-act="delete-video" data-video="${esc(v.id)}" aria-label="Delete video">${ICON.trash}</button>
      </div></div>`;
  }

  /* ---------- sheet (add channel / add videos) ---------- */

  function renderSheet() {
    if (!st.sheetOpen) return '';
    if (st.sheetOpen === 'videos') {
      return `<div class="ch-sheet-wrap" data-ch-act="close-sheet"><div class="ch-sheet" role="dialog" aria-label="Add videos" data-stop>
        <h2>Add videos</h2><p class="ch-muted">One link per line. Optional: <code>URL | Title | word=translation; word2=translation2</code></p>
        <textarea id="ch-add-urls" rows="6" placeholder="https://www.youtube.com/shorts/…"></textarea>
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
      <h3 class="ch-sub">Starter channels</h3><div class="ch-presets">${presets}</div>
      <h3 class="ch-sub">Your own channel</h3>
      <form id="ch-create-form" class="ch-form">
        <input name="sourceUrl" placeholder="Channel link or @handle (YouTube, TikTok, Instagram…)" aria-label="Channel link or handle">
        <input name="title" placeholder="Display name (optional)" aria-label="Display name">
        <select name="category" aria-label="Category">${cats}</select>
        <textarea name="batchUrlsText" rows="4" placeholder="Paste video links, one per line (optional)" aria-label="Video links"></textarea>
        <div class="ch-sheet-actions"><button type="button" class="ch-btn ch-btn-ghost" data-ch-act="close-sheet">Cancel</button><button class="ch-btn ch-btn-primary" type="submit">Create channel</button></div>
      </form></div></div>`;
  }

  /* ---------- render & data ---------- */

  function render() {
    const el = root();
    if (!el) return;
    let html;
    if (!user()) html = authGate();
    else if (st.error) html = `<div class="ch-empty"><p>${esc(st.error)}</p><button class="ch-btn ch-btn-primary" data-ch-act="retry">Try again</button></div>`;
    else html = st.view === 'detail' ? renderDetail() : renderHub();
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
      st.expanded = new Set();
      render();
    }
    const res = await guarded(() =>
      api.getChannel(id, { status: st.filter, q: st.q, page: st.page || undefined, limit: 20 }),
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
    if (first || opts.scrollUpNext) {
      requestAnimationFrame(() =>
        document.querySelector('.ch-video.is-upnext')?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
      );
    }
  }

  async function init(routeState) {
    bind();
    const id = routeState?.subview === 'detail' ? routeState.noteId : '';
    if (id) await loadDetail(id);
    else await loadHub();
  }

  async function refreshDetail() {
    await loadDetail(st.channelId);
  }

  function replaceVideo(video) {
    if (!st.detail) return;
    st.detail.videos = st.detail.videos.map((v) => (v.id === video.id ? { ...v, ...video, isUpNext: v.isUpNext } : v));
  }

  async function toggleItem(videoId, body) {
    const res = await guarded(() => api.toggleItem(st.channelId, videoId, body));
    if (!res) return;
    if (res.transitionedToDone) {
      st.lastDoneId = videoId;
      toast('Video complete — nice work. Next one is lined up.');
      global.FlaptapWorkspace?.refreshStats?.();
    }
    await loadDetail(st.channelId, { expandUpNext: res.transitionedToDone, scrollUpNext: res.transitionedToDone });
    st.lastDoneId = '';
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
      }
    });
    el.addEventListener('submit', onSubmit);
    let t;
    el.addEventListener('input', (e) => {
      if (!e.target.matches?.('[data-ch-search]')) return;
      clearTimeout(t);
      const val = e.target.value;
      t = setTimeout(async () => {
        st.q = val;
        st.page = 0;
        await loadDetail(st.channelId);
        const input = document.querySelector('[data-ch-search]');
        if (input) {
          input.focus();
          input.setSelectionRange(val.length, val.length);
        }
      }, 280);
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
        const per = d.pagination.limit || 20;
        st.page = Math.max(1, Math.ceil(segment.startOrder / per));
        await loadDetail(st.channelId);
      }
      return;
    }

    const open = t.closest('[data-ch-open]');
    if (open && !t.closest('button, a')) return nav(open.dataset.chOpen);

    const tab = t.closest('[data-ch-filter]');
    if (tab) {
      st.filter = tab.dataset.chFilter;
      st.page = 0;
      return loadDetail(st.channelId);
    }
    const pg = t.closest('[data-ch-page]');
    if (pg && !pg.disabled) {
      st.page = Number(pg.dataset.chPage);
      return loadDetail(st.channelId);
    }
    const exp = t.closest('[data-ch-expand]');
    if (exp) {
      const id = exp.dataset.chExpand;
      st.expanded.has(id) ? st.expanded.delete(id) : st.expanded.add(id);
      return render();
    }
    const tog = t.closest('[data-ch-toggle]');
    if (tog) return toggleItem(tog.dataset.video, { itemId: tog.dataset.chToggle });

    if (!act) return;
    const videoId = actEl.dataset.video;
    const chId = actEl.dataset.channel;

    switch (act) {
      case 'signin':
        return global.FlaptapWorkspace?.requireAuthBeforeAction?.({ type: 'navigate', href: '/channels' }, 'Sign in to track your Shorts.');
      case 'retry':
        return st.view === 'detail' ? loadDetail(st.channelId) : loadHub();
      case 'open-sheet':
        st.sheetOpen = true;
        return render();
      case 'add-videos':
        st.sheetOpen = 'videos';
        return render();
      case 'hub':
        return nav('');
      case 'resume':
        return nav(chId);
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
        if (!global.confirm('Reset progress for every video in this channel?')) return;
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
        if (!global.confirm('Remove this video from the queue?')) return;
        if (await guarded(() => api.deleteVideo(st.channelId, videoId))) await refreshDetail();
        return;
      case 'check-all': {
        const v = st.detail.videos.find((x) => x.id === videoId);
        return toggleItem(videoId, { checkAll: v?.status !== 'done' });
      }
      case 'extract': {
        actEl.disabled = true;
        actEl.querySelector('span') && (actEl.querySelector('span').textContent = 'Thinking…');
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
      const f = Object.fromEntries(new FormData(form).entries());
      if (!String(f.sourceUrl || '').trim() && !String(f.title || '').trim()) {
        return toast('Enter a channel link, @handle, or name.');
      }
      const res = await guarded(() => api.createChannel(f));
      if (res?.channel) {
        st.sheetOpen = false;
        toast(`${res.channel.title} created`);
        nav(res.channel.id);
      }
    } else if (form.dataset.chAddword) {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(form).entries());
      const res = await guarded(() => api.addWord(st.channelId, form.dataset.chAddword, f));
      if (res) await refreshDetail();
    }
  }

  global.FlaptapChannels = {
    init,
    applyRouteState: init,
    getState: () => st,
  };
})(window);
