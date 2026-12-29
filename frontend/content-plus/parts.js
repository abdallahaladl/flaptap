/* ==========================================================================
   CONTENT PLUS — SHARED PARTS
   What the home page, the add panel and the source page all draw: the progress
   line, thumbnails, avatars, wording of time and counts, keyed lists that keep
   focus, and the menu of a source.
   ========================================================================== */
(function (global) {
  'use strict';

  const { escapeHtml: esc, formatDuration } = global.FlaptapUtils;
  const icon = (name) => global.FlaptapIcon(name);
  const api = global.FlaptapContentPlusApi;

  const COPY = {
    kinds: { channel: 'Channel', playlist: 'Playlist', course: 'Course', podcast: 'Podcast', list: 'My list', feed: 'Feed' },
    scopes: { shorts: 'Shorts', videos: 'Videos', live: 'Live' },
    reading: (what, count) => (count ? `Reading ${what}, ${count} so far` : `Reading ${what}`),
    leftHours: (time) => `${time} left`,
    noVideos: 'No videos yet',
    notChecked: 'Could not check for new videos',
    continue: 'Continue',
    start: 'Start',
    failed: 'Something went wrong. Try again.',
    pin: 'Pin to the top',
    unpin: 'Unpin',
    openOriginal: 'Open the original',
    order: 'Study order',
    rename: 'Rename',
    renameLabel: 'New name',
    reset: 'Start over',
    resetDone: (title) => `Progress cleared in ${title}`,
    unfollow: 'Unfollow',
    unfollowed: (title) => `Unfollowed ${title}. Your progress is kept.`,
    check: 'Check for new videos',
    more: (title) => `More for ${title}`,
    orders: {
      feed: [
        { id: 'oldest_first', icon: 'arrow-down', label: 'Oldest first', help: 'Start from the first video' },
        { id: 'newest_first', icon: 'arrow-up', label: 'Newest first', help: 'Start from the latest video' },
      ],
      list: [
        { id: 'oldest_first', icon: 'arrow-down', label: 'List order', help: 'First video to last' },
        { id: 'newest_first', icon: 'arrow-up', label: 'Last to first', help: 'Start from the end' },
      ],
    },
  };

  /* ---- Words ---- */

  const number = (n) => Number(n || 0).toLocaleString('en-US');
  const plural = (n, one, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
  /** Isolated, so an Arabic title and an English sentence never reorder each other. */
  const text = (value) => `<bdi>${esc(value)}</bdi>`;
  /** A name and a number in one line, each isolated for the same reason. */
  const facts = (...values) => values.filter(Boolean).map(text).join(', ');

  function span(seconds) {
    const minutes = Math.round(seconds / 60);
    if (minutes < 1) return 'less than 1 min';
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours >= 10 || minutes % 60 === 0) return `${number(Math.round(minutes / 60))} h`;
    return `${hours} h ${minutes % 60} min`;
  }

  const timeLeft = (seconds) => (seconds > 0 ? COPY.leftHours(span(seconds)) : '');
  const videoTimeLeft = (video) => timeLeft(video.durationSeconds - video.positionSeconds);
  const kindLabel = (source) => COPY.kinds[source.kind] || COPY.kinds.feed;
  const partLabel = (source) => (source.kind === 'channel' && COPY.scopes[source.contentScope]) || kindLabel(source);
  const isShorts = (source) => source.contentScope === 'shorts';
  function countLabel(source) {
    if (isShorts(source)) return plural(source.totals.videos, 'Short');
    return plural(source.totals.videos, source.kind === 'podcast' ? 'episode' : 'video');
  }
  const isReading = (source) => source.sync?.state === 'running' && !source.lastSyncedAt;
  const readingLabel = (source) =>
    COPY.reading(isShorts(source) ? COPY.scopes.shorts : kindLabel(source).toLowerCase(), source.totals.videos ? countLabel(source) : '');

  /* ---- Links ---- */

  const sourceHref = (id) => `/plus/${encodeURIComponent(id)}`;
  function studioHref(video) {
    const lesson = video.lessonId ? `id=${encodeURIComponent(video.lessonId)}` : `url=${encodeURIComponent(video.url)}`;
    return `/studio?${lesson}&plus=${encodeURIComponent(video.id)}`;
  }

  /* ---- Pieces ---- */

  /** The signature element. The words next to it carry the numbers, so it stays silent for screen readers. */
  const line = (percent) => `<i class="cp-line" style="--done:${Math.min(100, Math.max(0, percent || 0))}%" aria-hidden="true"></i>`;

  const progress = (totals) =>
    totals.videos
      ? `<div class="cp-progress">
          ${line(totals.completionPct)}
          <p>${text(`${number(totals.done)} of ${number(totals.videos)}`)}${text(timeLeft(totals.secondsLeft))}</p>
        </div>`
      : '<div class="cp-progress"></div>';

  const isList = (source) => source.kind !== 'channel' && source.kind !== 'feed';

  function avatar({ title, avatarUrl, square = false }) {
    const picture = /^https?:\/\//i.test(avatarUrl || '') ? `<img src="${esc(avatarUrl)}" alt="" loading="lazy" decoding="async">` : '';
    return `<span class="cp-avatar${square ? ' is-square' : ''}" aria-hidden="true">${esc(Array.from(String(title || '?').trim())[0]?.toUpperCase() || '?')}${picture}</span>`;
  }

  const thumbImage = (url, videoId = '') => {
    const fallback = videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg` : '';
    const src = url || fallback;
    return src ? `<img src="${esc(src)}" data-fallback="${esc(fallback)}" alt="" loading="lazy" decoding="async">` : '';
  };

  /** A picture of the video. The title beside it is the real link, so this one stays out of the tab order. */
  function thumb(video) {
    return `
      <a class="cp-thumb${video.isShort ? ' is-tall' : ''}" href="${esc(studioHref(video))}" tabindex="-1" aria-hidden="true">
        ${thumbImage(video.thumbnailUrl, video.videoId)}
        ${video.durationSeconds ? `<span class="card-duration-stamp">${formatDuration(video.durationSeconds)}</span>` : ''}
        ${video.status === 'progress' ? line(video.watchedPct) : ''}
      </a>`;
  }

  function continueButton(video, { className = 'btn-secondary', done = 0 } = {}) {
    if (!video) return '';
    const label = done || video.status === 'progress' || video.order > 1 ? COPY.continue : COPY.start;
    return `<a class="${className}" data-act="continue" href="${esc(studioHref(video))}" aria-label="${esc(`${label}: ${video.title}`)}">${text(label)}</a>`;
  }

  const moreButton = (title) => `
    <button type="button" class="icon-action icon-action--ghost" data-act="more" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(COPY.more(title))}">${icon('more-horizontal')}</button>`;

  const skeleton = (rows) =>
    `<ul class="cp-card cp-skeleton" aria-hidden="true">${'<li class="cp-row"><span class="cp-avatar"></span><span class="cp-text"><i></i><i></i></span></li>'.repeat(rows)}</ul>`;

  function notice({ title, body = '', action = '', label = '' }) {
    return `
      <div class="empty-ledger cp-empty">
        <h3>${text(title)}</h3>
        ${body ? `<p>${text(body)}</p>` : ''}
        ${action ? `<button type="button" class="btn-secondary" data-act="${action}">${text(label)}</button>` : ''}
      </div>`;
  }

  /* ---- Drawing without losing the reader's place ---- */

  const drawn = new WeakMap();

  /** Replaces what is inside `host` only when it changed, and gives focus back to the same control. */
  function swap(host, html) {
    if (!host || drawn.get(host) === html || host.querySelector('[data-editing]')) return;
    const active = host.contains(document.activeElement) ? document.activeElement : null;
    const id = active?.closest('[data-id]')?.dataset.id;
    drawn.set(host, html);
    host.innerHTML = html;
    if (!active || active === host) return;
    const row = !id || host.dataset.id === id ? host : host.querySelector(`[data-id="${CSS.escape(id)}"]`);
    const same = active.dataset.act && row?.querySelector(`[data-act="${CSS.escape(active.dataset.act)}"]`);
    (same || row?.querySelector('a[href]:not([tabindex]), button'))?.focus({ preventScroll: true });
  }

  /** Keeps one <li> per item, so pictures do not reload and focus stays. Returns the rows that are new. */
  function drawList(list, items, { html, className = () => '' }) {
    const old = new Map([...list.children].map((row) => [row.dataset.id, row]));
    const active = list.contains(document.activeElement) ? document.activeElement : null;
    const place = active ? [...list.children].findIndex((row) => row.contains(active)) : -1;
    const added = [];
    items.forEach((item, index) => {
      let row = old.get(item.id);
      if (!row) {
        row = document.createElement('li');
        row.dataset.id = item.id;
        added.push(row);
      }
      old.delete(item.id);
      row.className = className(item);
      swap(row, html(item));
      if (list.children[index] !== row) list.insertBefore(row, list.children[index] || null);
    });
    old.forEach((row) => row.remove());
    if (active && !list.contains(document.activeElement)) {
      const next = active.isConnected ? active : list.children[Math.min(place, list.children.length - 1)]?.querySelector('a[href]:not([tabindex]), button');
      next?.focus({ preventScroll: true });
    }
    return added;
  }

  const toast = (message) => global.FlaptapWorkspace.showToast(message);

  /** Runs a request; a failure becomes a message and `null`. */
  async function attempt(work) {
    try {
      return await work();
    } catch (error) {
      toast(error?.message || COPY.failed);
      return null;
    }
  }

  /* ---- Rename in place ---- */

  function rename(host, source, onSave) {
    const form = document.createElement('form');
    form.className = 'cp-rename';
    form.dataset.editing = '1';
    form.innerHTML = `<input class="command-input" name="title" maxlength="160" autocomplete="off" aria-label="${COPY.renameLabel}" value="${esc(source.title)}">`;
    const before = [...host.childNodes];
    host.replaceChildren(form);
    const input = form.elements.title;
    input.focus();
    input.select();
    let open = true;
    const finish = (save) => {
      if (!open) return;
      open = false;
      const title = input.value.trim();
      host.replaceChildren(...before);
      host.closest('[data-id]')?.querySelector('[data-act="more"]')?.focus({ preventScroll: true });
      if (save && title && title !== source.title) onSave(title);
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      finish(true);
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      finish(false);
    });
  }

  /* ---- Menu of a source ---- */

  /** What the totals look like once every video in the source is unwatched. */
  function cleared(source) {
    const { totals } = source;
    const blank = { ...totals, done: 0, inProgress: 0, remaining: totals.videos, secondsWatched: 0, secondsLeft: totals.secondsTotal, completionPct: 0 };
    return { ...source, status: 'new', totals: blank };
  }

  /**
   * @param {{ source, anchor: () => Element, titleHost: () => Element, canCheck?: boolean,
   *   onChange: (source, what: string) => void, onRemove: () => void, onRestore: () => void }} config
   *   `onChange` gets the whole new source; `what` is 'patch', 'reset', 'reset-undone' or 'reset-saved'.
   */
  function openSourceMenu({ source, anchor, titleHost, canCheck = false, onChange, onRemove, onRestore }) {
    const save = async (patch) => {
      const saved = await attempt(() => api.updateSource(source.id, patch));
      if (saved) onChange({ ...source, ...patch, ...saved.source }, 'patch');
    };
    const run = {
      check: async () => {
        const saved = await attempt(() => api.syncSource(source.id));
        if (saved) onChange({ ...source, sync: { ...source.sync, state: 'running' }, ...saved.source }, 'patch');
      },
      pin: () => save({ isPinned: !source.isPinned }),
      open: () => global.open(source.sourceUrl, '_blank', 'noopener'),
      order: () =>
        global.FlaptapPopup.choose({
          anchor,
          title: COPY.order,
          options: COPY.orders[isList(source) ? 'list' : 'feed'],
          value: source.queueDirection,
          onPick: (queueDirection) => queueDirection !== source.queueDirection && save({ queueDirection }),
        }),
      rename: () => rename(titleHost(), source, (title) => save({ title })),
      reset: () =>
        global.FlaptapConfirm.withUndo({
          message: COPY.resetDone(source.title),
          onApply: () => onChange(cleared(source), 'reset'),
          onUndo: () => onChange(source, 'reset-undone'),
          onCommit: async (options) => {
            await api.resetSource(source.id, options);
            onChange(cleared(source), 'reset-saved');
          },
        }),
      unfollow: () =>
        global.FlaptapConfirm.withUndo({
          message: COPY.unfollowed(source.title),
          onApply: onRemove,
          onUndo: onRestore,
          onCommit: (options) => api.unfollow(source.id, options),
        }),
    };
    const options = [
      canCheck && source.canSync && { id: 'check', icon: 'refresh', label: COPY.check },
      { id: 'pin', icon: 'pin', label: source.isPinned ? COPY.unpin : COPY.pin },
      source.sourceUrl && { id: 'open', icon: 'external-link', label: COPY.openOriginal },
      { id: 'order', icon: 'list', label: COPY.order },
      { id: 'rename', icon: 'pencil', label: COPY.rename },
      source.totals.done + source.totals.inProgress > 0 && { id: 'reset', icon: 'rotate-ccw', label: COPY.reset },
      { id: 'unfollow', icon: 'x', label: COPY.unfollow },
    ].filter(Boolean);
    global.FlaptapPopup.choose({ anchor, title: COPY.more(source.title), options, onPick: (id) => void run[id]() });
  }

  global.FlaptapContentPlusParts = {
    COPY, esc, icon, number, plural, text, facts, span, timeLeft, videoTimeLeft,
    kindLabel, partLabel, countLabel, isReading, readingLabel, isList, sourceHref, studioHref,
    line, progress, avatar, thumb, thumbImage, continueButton, moreButton, skeleton, notice,
    swap, drawList, toast, attempt, openSourceMenu,
  };
})(window);
