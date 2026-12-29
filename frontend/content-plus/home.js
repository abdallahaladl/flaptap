/* ==========================================================================
   CONTENT PLUS — HOME
   Where you stopped, how far you are, and everything you follow by teacher.
   ========================================================================== */
(function (global) {
  'use strict';

  const P = global.FlaptapContentPlusParts;
  const api = global.FlaptapContentPlusApi;
  const { esc, text, icon, number, plural } = P;

  const OPEN_KEY = 'flaptap_plus_open_teachers';
  /** Below this, everything fits in one look and a search field is only noise. */
  const SEARCH_FROM = 7;
  const QUIET_VIDEOS = 3;
  const REFRESH_MS = 1500;

  const COPY = {
    title: 'Content Plus',
    intro: 'Add any channel, playlist, course, video or podcast feed, and keep your place in it.',
    continue: 'Continue',
    startWith: 'Start with',
    following: 'Following',
    totals: ({ done, videos, secondsLeft, fresh }) =>
      `${[`${number(done)} of ${plural(videos, 'video')} done`, P.timeLeft(secondsLeft), fresh ? `${number(fresh)} new` : ''].filter(Boolean).join(', ')}.`,
    fresh: (n) => `${number(n)} new`,
    pinned: 'Pinned',
    search: 'Search what you follow',
    filter: 'Show',
    noneTitle: 'Nothing here',
    noneBody: 'Nothing you follow matches this.',
    showAll: 'Show all',
    signedOutTitle: 'Every teacher you follow, in one place',
    signedOutBody: 'Sign in to follow channels, playlists and courses, and to see what is done and what is left.',
    signIn: 'Sign in',
    createAccount: 'Create account',
    offlineTitle: 'You are offline',
    offlineBody: 'Your list comes back when you are connected again.',
    errorTitle: 'Your list did not load',
    retry: 'Try again',
    kindsPlural: { channel: 'Channels', playlist: 'Playlists', course: 'Courses', podcast: 'Podcasts', list: 'My lists', feed: 'Feeds' },
    filters: [
      { id: 'all', icon: 'layers', label: 'All' },
      { id: 'progress', icon: 'circle-dashed', label: 'In progress' },
      { id: 'new', icon: 'circle', label: 'Not started' },
      { id: 'done', icon: 'circle-check', label: 'Finished' },
      { id: 'fresh', icon: 'sparkle', label: 'New videos' },
    ],
  };
  const KIND_ICONS = { channel: 'user', playlist: 'list', course: 'graduation-cap', podcast: 'headphones', list: 'bookmark', feed: 'globe' };

  /** @param {{ navigate: (id: string) => void }} shell */
  function create({ navigate }) {
    let root = null;
    let overview = null;
    let problem = '';
    let loading = 0;
    let refreshTimer = 0;
    const view = { filter: 'all', query: '' };
    /** Unfollowed, but still inside the undo time. */
    const leaving = new Set();
    const openTeachers = new Set(JSON.parse(localStorage.getItem(OPEN_KEY) || '[]'));

    const at = (part) => root?.querySelector(`[data-part="${part}"]`);
    const user = () => global.FlaptapWorkspace.getUser();
    const sources = () => overview.sources.filter((source) => !leaving.has(source.id));
    const sourceById = (id) => overview?.sources.find((source) => source.id === id);

    const add = global.FlaptapContentPlusAdd.create({
      onFollowed(followed) {
        if (!overview) return void load();
        const ids = new Set(followed.map((source) => source.id));
        overview.sources = [...followed, ...overview.sources.filter((source) => !ids.has(source.id))];
        showEverything();
        refreshSoon();
        return undefined;
      },
    });

    /* ---- Loading ---- */

    function enter(into) {
      root = into;
      root.innerHTML = `
        <div class="cp-page">
          <section class="editorial-desk apple-centered-hero cp-desk">
            <h1 class="desk-headline">${text(COPY.title)}</h1>
            <p class="desk-subcopy" data-part="intro">${text(COPY.intro)}</p>
            <div data-part="add"></div>
          </section>
          <div class="cp-home" data-part="body">
            <section data-part="continue" hidden></section>
            <section data-part="following" aria-labelledby="cp-following" hidden>
              <header class="cp-section-head">
                <div><h2 class="section-heading" id="cp-following">${text(COPY.following)}</h2><p data-part="totals"></p></div>
                <div class="cp-tools">
                  <label class="search-box" data-part="search">${icon('search')}<input type="search" placeholder="${COPY.search}" aria-label="${COPY.search}" value="${esc(view.query)}"></label>
                  <button type="button" class="btn-secondary" data-act="filter" data-part="filter" aria-haspopup="menu" aria-expanded="false"></button>
                </div>
              </header>
              <ul class="cp-card" data-part="list"></ul>
              <div data-part="none"></div>
            </section>
            <div data-part="state"></div>
          </div>
        </div>`;
      add.mount(at('add'));
      at('search').addEventListener('input', (e) => {
        view.query = e.target.value;
        draw();
      });
      draw();
      if (!user()) return;
      add.resume();
      void load();
    }

    async function load() {
      const mine = (loading += 1);
      try {
        const body = await api.getOverview();
        if (mine !== loading) return;
        overview = body.overview;
        problem = '';
      } catch (error) {
        if (mine !== loading) return;
        problem = navigator.onLine ? error.message : 'offline';
      }
      draw();
    }

    function refreshSoon() {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => root && void load(), REFRESH_MS);
    }

    /* ---- Drawing ---- */

    function draw() {
      if (!root) return;
      if (!user()) overview = null;
      const hasSources = Boolean(overview && sources().length);
      at('intro').hidden = hasSources || (Boolean(user()) && !overview);
      at('following').hidden = !hasSources;
      P.swap(at('state'), hasSources ? '' : stateHtml());
      const next = hasSources ? continueHtml() : '';
      P.swap(at('continue'), next);
      at('continue').hidden = !next;
      at('body').classList.toggle('has-continue', Boolean(next));
      if (!hasSources) return;
      P.swap(at('totals'), text(COPY.totals(overview.totals)));
      at('search').hidden = sources().length < SEARCH_FROM && !view.query;
      const chosen = filterOptions().find((option) => option.id === view.filter) || COPY.filters[0];
      P.swap(at('filter'), `${icon('filter')}${text(chosen.label)}`);
      drawTeachers();
    }

    function showEverything() {
      Object.assign(view, { filter: 'all', query: '' });
      at('search').querySelector('input').value = '';
      draw();
    }

    function stateHtml() {
      if (!user()) {
        return `
          <div class="signed-out-gate-card">
            <h3>${text(COPY.signedOutTitle)}</h3>
            <p>${text(COPY.signedOutBody)}</p>
            <div class="gate-card-actions cp-actions">
              <button type="button" class="btn-vox" data-open-auth="login">${text(COPY.signIn)}</button>
              <button type="button" class="btn-secondary" data-open-auth="register">${text(COPY.createAccount)}</button>
            </div>
          </div>`;
      }
      if (overview) return '';
      if (!problem) return P.skeleton(5);
      return problem === 'offline'
        ? P.notice({ title: COPY.offlineTitle, body: COPY.offlineBody, action: 'retry', label: COPY.retry })
        : P.notice({ title: COPY.errorTitle, body: problem, action: 'retry', label: COPY.retry });
    }

    /* ---- Continue ---- */

    function continueHtml() {
      const [first, ...rest] = overview.continue.filter((video) => !leaving.has(video.sourceId));
      if (!first) return '';
      return `
        <h2 class="section-heading">${text(first.status === 'progress' || overview.totals.done ? COPY.continue : COPY.startWith)}</h2>
        <div class="cp-card cp-continue">
          <article class="cp-first">
            ${P.thumb(first)}
            <div class="cp-text">
              <h3>${text(first.title)}</h3>
              <p>${aboutVideo(first)}</p>
              ${P.continueButton(first, { className: 'btn-vox', done: overview.totals.done })}
            </div>
          </article>
          ${rest.length ? `<ul class="cp-quiet-videos">${rest.slice(0, QUIET_VIDEOS).map(quietHtml).join('')}</ul>` : ''}
        </div>`;
    }

    const aboutVideo = (video) => P.facts(sourceById(video.sourceId)?.teacher.name, P.videoTimeLeft(video));

    const quietHtml = (video) => `
      <li data-id="${esc(video.id)}">
        ${P.thumb(video)}
        <div class="cp-text"><a class="cp-title" href="${esc(P.studioHref(video))}">${text(video.title)}</a><p>${aboutVideo(video)}</p></div>
      </li>`;

    /* ---- Following ---- */

    function filterOptions() {
      const kinds = [...new Set(sources().map((source) => source.kind))];
      if (kinds.length < 2) return COPY.filters;
      return [...COPY.filters, ...kinds.map((kind) => ({ id: `kind:${kind}`, icon: KIND_ICONS[kind], label: COPY.kindsPlural[kind] }))];
    }

    function matches(source) {
      const { filter, query } = view;
      const words = query.trim().toLowerCase();
      if (words && !`${source.title} ${source.teacher.name} ${source.handle}`.toLowerCase().includes(words)) return false;
      if (filter === 'all') return true;
      if (filter === 'fresh') return source.totals.fresh > 0;
      return filter.startsWith('kind:') ? source.kind === filter.slice(5) : source.status === filter;
    }

    function teachers() {
      const groups = new Map();
      sources().filter(matches).forEach((source) => {
        const { key } = source.teacher;
        if (!groups.has(key)) groups.set(key, { id: `teacher:${key}`, teacher: source.teacher, sources: [] });
        groups.get(key).sources.push(source);
      });
      return [...groups.values()];
    }

    function drawTeachers() {
      const groups = teachers();
      P.drawList(at('list'), groups, { html: teacherHtml });
      at('list').hidden = !groups.length;
      P.swap(at('none'), groups.length ? '' : P.notice({ title: COPY.noneTitle, body: COPY.noneBody, action: 'all', label: COPY.showAll }));
    }

    function addTotals(list) {
      const sum = (key) => list.reduce((total, source) => total + source.totals[key], 0);
      const videos = sum('videos');
      const done = sum('done');
      return { videos, done, fresh: sum('fresh'), secondsLeft: sum('secondsLeft'), completionPct: videos ? (done / videos) * 100 : 0 };
    }

    const nextOf = (list) =>
      (list.find((source) => source.status === 'progress' && source.upNext) || list.find((source) => source.upNext))?.upNext;

    const rowHtml = ({ id, picture, name, about, isWarning = false, totals, next, trailing }) => `
      <div class="cp-row" data-id="${esc(id)}">
        ${picture}
        <div class="cp-text">
          <h3 class="cp-name">${name}</h3>
          <p><span${isWarning ? ' class="cp-warn"' : ''}>${text(about)}</span>${totals.fresh ? `<b>${text(COPY.fresh(totals.fresh))}</b>` : ''}</p>
        </div>
        ${P.progress(totals)}
        <div class="cp-go">${P.continueButton(next, { done: totals.done })}</div>
        ${trailing}
      </div>`;

    function aboutSource(source) {
      if (P.isReading(source)) return P.readingLabel(source);
      if (source.sync.state === 'error') return P.COPY.notChecked;
      if (!source.totals.videos) return P.COPY.noVideos;
      return `${P.kindLabel(source)}, ${P.countLabel(source)}`;
    }

    function sourceHtml(source, { nested = false } = {}) {
      const title = nested && source.title.trim() === source.teacher.name.trim() ? P.partLabel(source) : source.title;
      const isWarning = source.sync.state === 'error';
      const pin = `<span class="cp-pin" title="${COPY.pinned}">${icon('pin')}<span class="visually-hidden">${COPY.pinned}</span></span>`;
      return rowHtml({
        id: source.id,
        picture: P.avatar({ ...source, square: P.isList(source) }),
        name: `<a class="cp-title" href="${P.sourceHref(source.id)}" data-act="open">${text(title)}</a>${source.isPinned ? pin : ''}`,
        about: aboutSource(source),
        isWarning,
        totals: source.totals,
        next: source.upNext,
        trailing: P.moreButton(source.title),
      });
    }

    function teacherHtml({ id, teacher, sources: list }) {
      if (list.length === 1) return sourceHtml(list[0]);
      const open = view.filter !== 'all' || Boolean(view.query.trim()) || openTeachers.has(teacher.key);
      const totals = addTotals(list);
      const kinds = [...new Set(list.map((source) => source.kind))].map((kind) =>
        plural(list.filter((source) => source.kind === kind).length, P.COPY.kinds[kind].toLowerCase()),
      );
      const row = rowHtml({
        id,
        picture: P.avatar({ title: teacher.name, avatarUrl: teacher.avatarUrl }),
        name: `<button type="button" class="cp-title" data-act="toggle" aria-expanded="${open}">${text(teacher.name)}</button>`,
        about: [...kinds, plural(totals.videos, 'video')].join(', '),
        totals,
        next: nextOf(list),
        trailing: `<span class="cp-chevron" aria-hidden="true">${icon('chevron-down')}</span>`,
      });
      const rows = open ? `<ul class="cp-nested">${list.map((source) => `<li>${sourceHtml(source, { nested: true })}</li>`).join('')}</ul>` : '';
      return row + rows;
    }

    /* ---- Actions ---- */

    function patch(source) {
      const index = overview?.sources.findIndex((entry) => entry.id === source.id) ?? -1;
      if (index < 0) return;
      overview.sources[index] = { ...overview.sources[index], ...source };
      draw();
    }

    function setLeaving(id, gone) {
      if (gone) leaving.add(id);
      else leaving.delete(id);
      draw();
    }

    function openMenu(button) {
      const { id } = button.closest('[data-id]').dataset;
      const row = () => at('list')?.querySelector(`.cp-row[data-id="${CSS.escape(id)}"]`);
      P.openSourceMenu({
        source: sourceById(id),
        anchor: () => row()?.querySelector('[data-act="more"]'),
        titleHost: () => row().querySelector('.cp-name'),
        onChange(source, what) {
          patch(source);
          if (what !== 'reset') refreshSoon();
        },
        onRemove: () => setLeaving(id, true),
        onRestore: () => setLeaving(id, false),
      });
    }

    function toggleTeacher(button) {
      const key = button.closest('[data-id]').dataset.id.slice('teacher:'.length);
      if (!openTeachers.delete(key)) openTeachers.add(key);
      localStorage.setItem(OPEN_KEY, JSON.stringify([...openTeachers]));
      drawTeachers();
    }

    const actions = {
      ...add.actions,
      open: (link) => navigate(decodeURIComponent(link.getAttribute('href').split('/').pop())),
      toggle: toggleTeacher,
      more: openMenu,
      filter: () =>
        global.FlaptapPopup.choose({
          anchor: () => at('filter'),
          title: COPY.filter,
          options: filterOptions(),
          value: view.filter,
          onPick: (filter) => {
            view.filter = filter;
            draw();
          },
        }),
      all: () => {
        showEverything();
        at('filter').focus();
      },
      retry: () => {
        problem = '';
        draw();
        void load();
      },
    };

    function onEvent(event) {
      if (event.type === 'progress') return refreshSoon();
      const source = event.type === 'source' && sourceById(event.sourceId);
      if (!source) return undefined;
      const finishedReading = source.sync.state === 'running' && event.sync && event.sync.state !== 'running';
      const moved = event.totals && event.totals.done !== source.totals.done;
      patch({
        id: source.id,
        totals: { ...source.totals, ...event.totals },
        sync: { ...source.sync, ...event.sync },
        lastCheckedAt: event.lastCheckedAt || source.lastCheckedAt,
      });
      if (event.added || moved || finishedReading) refreshSoon();
      return undefined;
    }

    return {
      enter,
      actions,
      onEvent,
      patch,
      setLeaving,
      refresh: () => user() && void load(),
      /** What the source page can show at once while it loads the rest. */
      known: sourceById,
      leave() {
        clearTimeout(refreshTimer);
        loading += 1;
        root = null;
      },
    };
  }

  global.FlaptapContentPlusHome = { create };
})(window);
