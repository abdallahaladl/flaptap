/* ==========================================================================
   CONTENT PLUS — ONE SOURCE
   A channel, playlist, course or list: how far you are, and its videos in
   study order. New videos arrive while the page is open.
   ========================================================================== */
(function (global) {
  'use strict';

  const P = global.FlaptapContentPlusParts;
  const api = global.FlaptapContentPlusApi;
  const { esc, text, icon, number, plural } = P;

  const PAGE_SIZE = 30;
  const REFRESH_MS = 1200;
  /** Height of the top bar; anything above it is out of sight. */
  const TOP_EDGE = 72;

  const COPY = {
    back: 'Content Plus',
    by: (kind, name) => `${kind} by ${name}`,
    checking: 'Checking now',
    checkedNow: 'Checked just now',
    checked: (time) => `Checked ${time} ago`,
    days: (n) => plural(n, 'day'),
    done: ({ done, videos, secondsLeft }) =>
      videos && done === videos
        ? `All ${plural(videos, 'video')} done`
        : [`${number(done)} of ${number(videos)} done`, P.timeLeft(secondsLeft)].filter(Boolean).join(', '),
    fresh: 'New',
    freshCount: (n) => `${number(n)} new`,
    next: 'Up next',
    stopped: (time) => `Stopped at ${time}`,
    tabs: { videos: 'Videos', collections: 'Playlists and courses' },
    search: 'Search videos',
    filter: 'Show',
    sort: 'Sort',
    filters: [
      { id: 'all', icon: 'layers', label: 'All' },
      { id: 'progress', icon: 'circle-dashed', label: 'In progress' },
      { id: 'new', icon: 'circle', label: 'Not started' },
      { id: 'done', icon: 'circle-check', label: 'Done' },
      { id: 'fresh', icon: 'sparkle', label: 'New videos' },
    ],
    sorts: [
      { id: 'queue', icon: 'list', label: 'Study order' },
      { id: 'newest', icon: 'arrow-up', label: 'Newest' },
      { id: 'oldest', icon: 'arrow-down', label: 'Oldest' },
      { id: 'longest', icon: 'maximize', label: 'Longest' },
      { id: 'shortest', icon: 'minimize', label: 'Shortest' },
    ],
    markDone: 'Mark as done',
    markNotDone: 'Mark as not done',
    removed: (title) => `Removed ${title}`,
    remove: 'Remove from this list',
    openOriginal: 'Open the original',
    add: 'Add videos',
    addLabel: 'Paste video links, or a copied list',
    addAction: 'Add',
    added: (n) => (n ? `${plural(n, 'video')} added` : 'Those videos are already here'),
    noneTitle: 'No videos here',
    noneBody: 'No video matches this.',
    showAll: 'Show all videos',
    emptyTitle: 'No videos yet',
    emptyBody: 'New videos appear here by themselves.',
    emptyList: 'Add videos with the button above.',
    readingBody: 'The first videos appear in a few seconds. You can leave this page, reading goes on.',
    pausedTitle: 'YouTube asked for a short break',
    pausedBody: 'Checking starts again by itself. You can study everything that is already here.',
    errorBody: 'The videos already here still work.',
    retry: 'Try again',
    goneTitle: 'You do not follow this any more',
    goneBody: 'It was unfollowed, or the link is not yours.',
    goHome: 'Back to Content Plus',
    failedTitle: 'This did not load',
    offline: 'You are offline. It loads when you are connected again.',
    follow: 'Follow',
    followed: (title) => `Following ${title}`,
    noCollectionsTitle: 'No playlists or courses',
    noCollectionsBody: 'This channel has not published any yet.',
    collectionsFailedTitle: 'The playlists did not load',
    collectionsFailedBody: 'Your videos are not affected.',
    more: 'Show more',
  };

  function ago(iso) {
    const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
    if (!(minutes >= 1)) return COPY.checkedNow;
    return COPY.checked(minutes >= 48 * 60 ? COPY.days(Math.floor(minutes / 1440)) : P.span(minutes * 60));
  }

  /** @param {{ navigate: (id: string) => void, home: object }} shell */
  function create({ navigate, home }) {
    let root = null;
    let id = '';
    let source = null;
    let videos = [];
    let pagination = null;
    let collections = null;
    let problem = null;
    let bar = null;
    let live = false;
    let loading = 0;
    let refreshTimer = 0;
    let searchTimer = 0;
    let view = {};

    const at = (part) => root?.querySelector(`[data-part="${part}"]`);
    const videoById = (rowId) => videos.find((video) => video.id === rowId);
    const hasCollections = () => source.kind === 'channel' && /youtube/i.test(source.platform);
    const isNarrowed = () => view.status !== 'all' || Boolean(view.q);

    /* ---- Loading ---- */

    function enter(into, sourceId) {
      root = into;
      id = sourceId;
      source = home.known(id) || null;
      videos = [];
      pagination = null;
      collections = null;
      problem = null;
      view = { tab: 'videos', status: 'all', sort: 'queue', q: '', page: 0, adding: false };
      root.innerHTML = `
        <div class="cp-page">
          <a class="cp-back" href="/plus" data-act="back">${icon('chevron-left')}${text(COPY.back)}</a>
          <header class="cp-source-head" data-part="head"></header>
          <div data-part="notice"></div>
          <div class="cp-section-head">
            <div data-part="tabs"></div>
            <div class="cp-tools" data-part="tools" hidden>
              <label class="search-box">${icon('search')}<input type="search" placeholder="${COPY.search}" aria-label="${COPY.search}"></label>
              <button type="button" class="btn-secondary" data-act="filter" aria-haspopup="menu" aria-expanded="false"></button>
              <button type="button" class="btn-secondary" data-act="sort" aria-haspopup="menu" aria-expanded="false"></button>
              <button type="button" class="btn-secondary" data-act="add" aria-expanded="false" hidden>${icon('plus')}${text(COPY.add)}</button>
            </div>
          </div>
          <form class="command-form cp-add-videos" data-part="add" novalidate hidden>
            <div class="command-input-wrap">${icon('link')}<input class="command-input" autocomplete="off" spellcheck="false" placeholder="${COPY.addLabel}" aria-label="${COPY.addLabel}"></div>
            <button type="submit" class="btn-vox apple-cta-pill">${text(COPY.addAction)}</button>
          </form>
          <div data-part="state">${P.skeleton(8)}</div>
          <ul class="cp-card cp-videos" data-part="list" hidden></ul>
          <nav data-part="pages" hidden></nav>
          <div data-part="rest"></div>
        </div>`;
      bar = global.FlaptapPagination.createBar({
        barEl: at('pages'),
        ariaLabel: COPY.tabs.videos,
        onPageChange: (page) => {
          view.page = page;
          void load().then(() => global.FlaptapPagination.scrollToTop(at('list'), { force: true }));
        },
      });
      at('tools').addEventListener('input', onSearch);
      at('add').addEventListener('submit', onAdd);
      at('add').addEventListener('paste', onPasteList);
      draw();
      void load({ first: true });
    }

    function request({ first }) {
      const params = { status: view.status, sort: view.sort, q: view.q, limit: PAGE_SIZE };
      if (!first) return api.getSource(id, { ...params, page: view.page || 1 });
      return api.getSource(id, { ...params, around: source?.upNext?.id });
    }

    /** `first` opens the page that holds the next video, so nobody scrolls past what is already done. */
    async function load({ first = false, quiet = false } = {}) {
      const mine = (loading += 1);
      try {
        const knewNext = Boolean(source?.upNext);
        let body = await request({ first });
        const next = body.source.upNext;
        if (first && !knewNext && next && !body.videos.some((video) => video.id === next.id)) {
          source = body.source;
          body = await request({ first });
        }
        if (mine !== loading) return;
        problem = null;
        source = body.source;
        videos = body.videos;
        pagination = body.pagination;
        view.page = pagination.page;
        home.patch(source);
      } catch (error) {
        if (mine !== loading || (quiet && error.status !== 404)) return;
        problem = error;
      }
      draw({ quiet });
    }

    function refreshSoon() {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => root && void load({ quiet: true }), REFRESH_MS);
    }

    function show(change) {
      Object.assign(view, { page: 0 }, change);
      draw();
      void load();
    }

    /* ---- Drawing ---- */

    function draw({ quiet = false } = {}) {
      if (!root) return;
      if (problem) return drawProblem();
      if (!source) return undefined;
      nameThePage();
      drawHead();
      P.swap(at('notice'), noticeHtml());
      P.swap(at('tabs'), hasCollections() ? tabsHtml() : '');
      const onVideos = view.tab === 'videos';
      at('tools').hidden = !onVideos || (!source.totals.videos && source.kind !== 'list');
      P.swap(root.querySelector('[data-act="filter"]'), `${icon('filter')}${text(labelOf(COPY.filters, view.status))}`);
      P.swap(root.querySelector('[data-act="sort"]'), `${icon('swap')}${text(labelOf(COPY.sorts, view.sort))}`);
      const addButton = root.querySelector('[data-act="add"]');
      addButton.hidden = source.kind !== 'list';
      addButton.setAttribute('aria-expanded', String(view.adding));
      at('add').hidden = !onVideos || !view.adding;
      if (onVideos) P.swap(at('rest'), '');
      if (onVideos) drawVideos(quiet);
      else drawCollections();
      return undefined;
    }

    const labelOf = (options, value) => options.find((option) => option.id === value).label;

    function drawProblem() {
      const gone = problem.status === 404;
      ['head', 'notice', 'tabs', 'rest'].forEach((part) => P.swap(at(part), ''));
      ['tools', 'add', 'list', 'pages'].forEach((part) => (at(part).hidden = true));
      P.swap(
        at('state'),
        gone
          ? P.notice({ title: COPY.goneTitle, body: COPY.goneBody, action: 'back', label: COPY.goHome })
          : P.notice({ title: COPY.failedTitle, body: navigator.onLine ? problem.message : COPY.offline, action: 'retry', label: COPY.retry }),
      );
    }

    /** The router only knows "a source"; the breadcrumb and the tab title should say which one. */
    function nameThePage() {
      const crumb = document.querySelector('#topbar-breadcrumb .crumb-parent ~ .crumb-current');
      if (crumb) crumb.textContent = source.title;
      document.title = `${source.title} — Flaptap`;
    }

    function liveHtml() {
      if (P.isReading(source)) return `<span class="cp-spin" aria-hidden="true"></span>${text(P.readingLabel(source))}`;
      if (source.sync.state === 'running') return `<span class="cp-spin" aria-hidden="true"></span>${text(COPY.checking)}`;
      const checked = source.lastCheckedAt || source.lastSyncedAt;
      if (!source.canSync || !checked) return '';
      return `${live && source.sync.state !== 'error' ? '<i class="cp-live" aria-hidden="true"></i>' : ''}${text(ago(checked))}`;
    }

    function drawHead() {
      const { totals, teacher } = source;
      const kind = P.kindLabel(source);
      const about = teacher.name && teacher.name.trim() !== source.title.trim() ? COPY.by(kind, teacher.name) : kind;
      P.swap(
        at('head'),
        `
        ${P.avatar({ ...source, square: P.isList(source) })}
        <div class="cp-text" data-id="${esc(id)}">
          <h1 class="cp-name">${text(source.title)}</h1>
          <p>${text(about)}<span class="cp-checked">${liveHtml()}</span></p>
        </div>
        <div class="cp-go">${P.continueButton(source.upNext, { className: 'btn-vox', done: source.totals.done })}</div>
        ${P.moreButton(source.title)}
        ${totals.videos ? `
        <div class="cp-progress">
          ${P.line(totals.completionPct)}
          <p>${text(COPY.done(totals))}${totals.fresh ? `<b>${text(COPY.freshCount(totals.fresh))}</b>` : ''}</p>
        </div>` : ''}`,
      );
    }

    function noticeHtml() {
      const { state, error } = source.sync;
      if (state === 'paused') return `<div class="cp-notice" role="status"><strong>${text(COPY.pausedTitle)}</strong><p>${text(error || COPY.pausedBody)}</p></div>`;
      if (state !== 'error') return '';
      return `
        <div class="cp-notice" role="status">
          <div><strong>${text(P.COPY.notChecked)}</strong><p>${text(error || COPY.errorBody)}</p></div>
          <button type="button" class="btn-secondary" data-act="check">${text(COPY.retry)}</button>
        </div>`;
    }

    const tabsHtml = () => `
      <div class="filter-pills" role="tablist">
        ${Object.entries(COPY.tabs)
          .map(([tab, label]) => `<button type="button" role="tab" class="filter-pill${view.tab === tab ? ' active' : ''}" data-act="tab" data-tab="${tab}" aria-selected="${view.tab === tab}" tabindex="${view.tab === tab ? 0 : -1}">${text(label)}</button>`)
          .join('')}
      </div>`;

    /* ---- Videos ---- */

    function videoAbout(video) {
      if (video.isFresh) return `<b>${text(COPY.fresh)}</b>`;
      if (video.status === 'progress') return text(COPY.stopped(global.FlaptapUtils.formatDuration(video.positionSeconds)));
      return video.isUpNext && video.status !== 'done' ? text(COPY.next) : '';
    }

    function videoHtml(video) {
      const done = video.status === 'done';
      return `
        <span class="cp-order">${number(video.order)}</span>
        ${P.thumb(video)}
        <a class="cp-title" href="${esc(P.studioHref(video))}" data-act="video">${text(video.title)}</a>
        <p>${videoAbout(video)}</p>
        ${global.FlaptapCheck.buttonHtml({ checked: done, attrs: 'data-act="done"', label: done ? COPY.markNotDone : COPY.markDone })}
        ${P.moreButton(video.title)}`;
    }

    function drawVideos(quiet) {
      if (!pagination) {
        at('list').hidden = true;
        return;
      }
      const list = at('list');
      const draws = () => P.drawList(list, videos, { html: videoHtml, className: (video) => `cp-video${video.status === 'done' ? ' is-done' : ''}` });
      list.classList.toggle('is-tall', videos.length > 0 && videos.every((video) => video.isShort));
      if (quiet && !list.hidden) keepingPlace(list, draws).forEach((row) => row.classList.add('is-arriving'));
      else draws();
      list.hidden = !videos.length;
      P.swap(at('state'), videos.length ? '' : emptyHtml());
      bar.render({ page: pagination.page, pageSize: pagination.limit, total: pagination.totalFiltered, totalPages: pagination.totalPages, itemsCount: videos.length });
    }

    /** Rows that arrive above what is being read push the page by exactly their height, so nothing seems to move. */
    function keepingPlace(list, change) {
      const scrolledPast = list.getBoundingClientRect().top < TOP_EDGE;
      const reading = scrolledPast && [...list.children].find((row) => row.getBoundingClientRect().bottom > TOP_EDGE);
      const before = reading ? reading.getBoundingClientRect().top : 0;
      const added = change();
      if (reading?.isConnected) global.scrollBy({ top: reading.getBoundingClientRect().top - before, behavior: 'instant' });
      return added;
    }

    function emptyHtml() {
      if (isNarrowed()) return P.notice({ title: COPY.noneTitle, body: COPY.noneBody, action: 'all', label: COPY.showAll });
      if (source.sync.state === 'running') return P.notice({ title: P.readingLabel(source), body: COPY.readingBody });
      return P.notice({ title: COPY.emptyTitle, body: source.kind === 'list' ? COPY.emptyList : COPY.emptyBody });
    }

    /* ---- Playlists and courses ---- */

    async function loadCollections(more = false) {
      const mine = id;
      const body = await P.attempt(() => api.getCollections(id, { more }));
      if (mine !== id || !root) return;
      collections = body || collections || { collections: [], hasMore: false, failed: true };
      draw();
    }

    function collectionHtml(item) {
      const about = [P.COPY.kinds[item.kind], item.count == null ? '' : plural(item.count, 'video')].filter(Boolean).join(', ');
      const followed = item.followedId && item.totals;
      return `
        <span class="cp-thumb is-small">${P.thumbImage(item.thumbnailUrl)}</span>
        <div class="cp-text">
          <h3 class="cp-name">${item.followedId ? `<a class="cp-title" href="${P.sourceHref(item.followedId)}" data-act="open">${text(item.title)}</a>` : `<span class="cp-title">${text(item.title)}</span>`}</h3>
          <p>${text(about)}</p>
        </div>
        ${followed ? P.progress(item.totals) : ''}
        ${item.followedId ? `<span class="cp-chevron is-link" aria-hidden="true">${icon('chevron-right')}</span>` : `<button type="button" class="btn-secondary" data-act="follow" aria-label="${esc(`${COPY.follow} ${item.title}`)}">${text(COPY.follow)}</button>`}`;
    }

    function drawCollections() {
      at('pages').hidden = true;
      const list = at('list');
      list.classList.remove('is-tall');
      const rows = (collections?.collections || []).map((item) => ({ ...item, id: item.listId }));
      P.drawList(list, rows, { html: collectionHtml, className: () => 'cp-row is-collection' });
      list.hidden = !rows.length;
      const empty = collections?.failed
        ? P.notice({ title: COPY.collectionsFailedTitle, body: COPY.collectionsFailedBody, action: 'retryCollections', label: COPY.retry })
        : P.notice({ title: COPY.noCollectionsTitle, body: COPY.noCollectionsBody });
      const more = collections?.hasMore ? `<button type="button" class="btn-secondary" data-act="moreCollections">${text(COPY.more)}</button>` : '';
      P.swap(at('state'), !collections ? P.skeleton(4) : rows.length ? '' : empty);
      P.swap(at('rest'), more);
    }

    async function followCollection(button) {
      const item = collections.collections.find((entry) => entry.listId === button.closest('[data-id]').dataset.id);
      button.disabled = true;
      const body = await P.attempt(() => api.follow([{ url: item.url, kind: item.kind, title: item.title }]));
      button.disabled = false;
      const [followed] = body?.sources || [];
      if (!followed) return void (body?.failed?.[0] && P.toast(body.failed[0].message));
      Object.assign(item, { followedId: followed.id, totals: followed.totals });
      P.toast(COPY.followed(item.title));
      home.refresh();
      draw();
      return undefined;
    }

    /* ---- Actions ---- */

    function applyTotals(totals) {
      source = { ...source, totals: { ...source.totals, ...totals } };
      home.patch(source);
    }

    function putVideo(video) {
      videos = videos.map((entry) => (entry.id === video.id ? { ...entry, ...video } : entry));
    }

    async function toggleDone(button) {
      const video = videoById(button.closest('[data-id]').dataset.id);
      const done = video.status !== 'done';
      const paint = (value) => global.FlaptapCheck.setState(button, value, { label: value ? COPY.markNotDone : COPY.markDone });
      paint(done);
      const body = await P.attempt(() => api.setDone(video.id, done));
      if (!body) return paint(!done);
      putVideo(body.video);
      source.upNext = body.next;
      videos = videos.map((entry) => ({ ...entry, isUpNext: entry.id === body.next?.id }));
      applyTotals(body.totals);
      draw();
      return undefined;
    }

    function openVideoMenu(button) {
      const video = videoById(button.closest('[data-id]').dataset.id);
      const open = { id: 'open', icon: 'external-link', label: COPY.openOriginal };
      const remove = { id: 'remove', icon: 'x', label: COPY.remove };
      global.FlaptapPopup.choose({
        anchor: () => at('list')?.querySelector(`[data-id="${CSS.escape(video.id)}"] [data-act="more"]`),
        title: P.COPY.more(video.title),
        options: [open, remove],
        onPick: (choice) => (choice === 'open' ? global.open(video.url, '_blank', 'noopener') : removeVideo(video)),
      });
    }

    function removeVideo(video) {
      const sourceId = id;
      const before = videos;
      void global.FlaptapConfirm.withUndo({
        message: COPY.removed(video.title),
        onApply: () => {
          videos = videos.filter((entry) => entry.id !== video.id);
          draw();
        },
        onUndo: () => {
          if (id !== sourceId) return;
          videos = before;
          draw();
        },
        onCommit: async (options) => {
          await api.removeVideo(sourceId, video.id, options);
          if (id === sourceId) refreshSoon();
        },
      });
    }

    function openMenu(button) {
      if (button.closest('[data-part="list"]')) return openVideoMenu(button);
      const mine = source;
      const untouched = videos;
      return P.openSourceMenu({
        source,
        canCheck: true,
        anchor: () => at('head')?.querySelector('[data-act="more"]'),
        titleHost: () => at('head').querySelector('.cp-name'),
        onChange(changed, what) {
          home.patch(changed);
          if (id !== mine.id) return;
          const reordered = changed.queueDirection !== source.queueDirection;
          source = changed;
          if (what === 'reset') videos = videos.map((video) => ({ ...video, status: 'new', watchedPct: 0, positionSeconds: 0 }));
          if (what === 'reset-undone') videos = untouched;
          draw();
          if (reordered) show({ page: 1 });
          else if (what === 'reset-saved') refreshSoon();
        },
        onRemove: () => {
          home.setLeaving(mine.id, true);
          navigate('');
        },
        onRestore: () => home.setLeaving(mine.id, false),
      });
    }

    const pick = (act, title, options, key) =>
      global.FlaptapPopup.choose({
        anchor: () => root.querySelector(`[data-act="${act}"]`),
        title,
        options,
        value: view[key],
        onPick: (value) => value !== view[key] && show({ [key]: value }),
      });

    function onSearch(event) {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => root && show({ q: event.target.value.trim() }), 250);
    }

    async function saveAdded(work) {
      const body = await P.attempt(work);
      if (!body) return;
      at('add').querySelector('input').value = '';
      P.toast(COPY.added(body.addedCount ?? 0));
      view.adding = false;
      source = { ...source, ...body.source };
      draw();
      root.querySelector('[data-act="add"]').focus();
      void load({ quiet: true });
    }

    function onAdd(event) {
      event.preventDefault();
      const links = at('add').querySelector('input').value.trim();
      if (links) void saveAdded(() => api.addVideos(id, links));
    }

    /** A copied page keeps its titles when it is imported; plain links are only links. */
    function onPasteList(event) {
      const list = global.FlaptapContentPlusAdd.readList({
        html: event.clipboardData.getData('text/html'),
        text: event.clipboardData.getData('text/plain'),
      });
      if (!list) return;
      event.preventDefault();
      void saveAdded(() => api.importList({ sourceId: id, listType: source.listType || 'custom', videos: list.videos }));
    }

    async function checkNow() {
      const body = await P.attempt(() => api.syncSource(id));
      if (!body) return;
      source = { ...source, sync: { ...source.sync, state: 'running', error: '' }, ...body.source };
      draw();
    }

    const actions = {
      back: () => navigate(''),
      open: (link) => navigate(decodeURIComponent(link.getAttribute('href').split('/').pop())),
      more: openMenu,
      done: (button) => void toggleDone(button),
      check: () => void checkNow(),
      retry: () => {
        problem = null;
        P.swap(at('state'), P.skeleton(8));
        void load({ first: true });
      },
      filter: () => pick('filter', COPY.filter, COPY.filters, 'status'),
      sort: () => pick('sort', COPY.sort, COPY.sorts, 'sort'),
      all: () => {
        at('tools').querySelector('input').value = '';
        show({ status: 'all', q: '' });
        root.querySelector('[data-act="filter"]').focus();
      },
      add: () => {
        view.adding = !view.adding;
        draw();
        if (view.adding) at('add').querySelector('input').focus();
      },
      tab: (button) => {
        view.tab = button.dataset.tab;
        at('list').replaceChildren();
        draw();
        at('tabs').querySelector('[aria-selected="true"]').focus();
        if (view.tab === 'collections' && !collections) void loadCollections();
      },
      follow: (button) => void followCollection(button),
      moreCollections: () => void loadCollections(true),
      retryCollections: () => {
        collections = null;
        draw();
        void loadCollections();
      },
    };

    /* ---- Live ---- */

    function onEvent(event) {
      if (!source) return;
      if (event.type === 'ping') return void drawHead();
      if (event.type === 'progress') {
        const video = videos.find((entry) => entry.videoId === event.videoId);
        if (!video) return;
        putVideo({ id: video.id, status: event.status, watchedPct: event.watchedPct });
        draw();
        refreshSoon();
        return;
      }
      if (event.type !== 'source' || event.sourceId !== id) return;
      const before = source;
      source = {
        ...source,
        totals: { ...source.totals, ...event.totals },
        sync: { ...source.sync, ...event.sync },
        lastCheckedAt: event.lastCheckedAt || source.lastCheckedAt,
      };
      home.patch(source);
      draw();
      if (event.added || before.totals.videos !== source.totals.videos || before.sync.state !== source.sync.state) refreshSoon();
    }

    return {
      enter,
      actions,
      onEvent,
      refresh: () => root && void load({ quiet: true }),
      isOpen: (sourceId) => Boolean(root) && id === sourceId,
      setLive(value) {
        live = value;
        if (source && !problem) drawHead();
      },
      leave() {
        clearTimeout(refreshTimer);
        clearTimeout(searchTimer);
        loading += 1;
        root = null;
        id = '';
      },
    };
  }

  global.FlaptapContentPlusSource = { create };
})(window);
