/* ==========================================================================
   HOME
   Where the learner stands today and what to do next. Everything comes from
   their own records; the three headlines under "English today" come straight
   from their publishers. Opening Home never calls an AI.
   ========================================================================== */
(function (global) {
  'use strict';

  const Shell = global.FlaptapShell;
  const Chart = global.FlaptapPracticeChart;
  const { t, icon, apiFetch, showToast } = Shell;
  const { escapeHtml, formatDuration } = global.FlaptapUtils;
  const { formatDay } = global.FlaptapWidgets;
  const root = document.getElementById('home-root');
  const ENGLISH_KEY = 'flaptap_english_today';

  let data = null;
  let english = [];

  const isOpen = () => Shell.state.section === 'home';
  const isEnglishOn = () => localStorage.getItem(ENGLISH_KEY) !== 'off';
  const picture = (item) => item.thumbnailUrl || (item.videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(item.videoId)}/hqdefault.jpg` : '');

  function videoUrl(video) {
    const source = video.lessonId ? `id=${encodeURIComponent(video.lessonId)}` : `url=${encodeURIComponent(video.url)}`;
    return `/studio?${source}&plus=${encodeURIComponent(video.id)}`;
  }

  /** Where a card leads: the studio by address, or a page of the workspace. */
  function linkTo(card) {
    if (card.kind === 'guide') {
      const href = global.FlaptapRouter.buildUrl('american-extractor', { subview: 'detail', noteId: card.id });
      return `href="${escapeHtml(href)}" data-route-section="american-extractor" data-route-subview="detail" data-route-id="${escapeHtml(card.id)}"`;
    }
    return `href="${escapeHtml(card.kind === 'lesson' ? `/studio?id=${encodeURIComponent(card.id)}` : videoUrl(card))}"`;
  }

  const whatIsLeft = (card) =>
    card.kind === 'video'
      ? card.secondsLeft
        ? t('minutesLeft', { n: Math.max(1, Math.round(card.secondsLeft / 60)) })
        : `${card.pct}%`
      : t('doneOfTotal', { done: card.done, total: card.total });

  /* ---------- Parts ------------------------------------------------------- */

  function greeting() {
    const hour = new Date().getHours();
    const key = hour < 5 || hour >= 18 ? 'greetEvening' : hour < 12 ? 'greetMorning' : 'greetAfternoon';
    return t(key, { name: Shell.state.user.name.trim().split(/\s+/)[0] });
  }

  function nextStep() {
    const { next } = data;
    const go = (section, subview = '') =>
      `href="${escapeHtml(global.FlaptapRouter.buildUrl(section, { subview }))}" data-route-section="${section}" data-route-subview="${subview}"`;
    if (next.kind === 'review')
      return { title: t('nextReview'), why: t('nextReviewWhy', { n: next.count }), link: go('vocabulary', 'review') };
    if (next.kind === 'speak')
      return { title: t('nextSpeak'), why: t('nextSpeakWhy', { n: next.listenedMinutes }), link: go('think-aloud') };
    if (next.kind === 'continue') {
      const { card } = next;
      const why =
        card.kind === 'video'
          ? card.secondsLeft
            ? t('nextVideoWhy', { n: Math.max(1, Math.round(card.secondsLeft / 60)) })
            : `${card.pct}%`
          : t('doneOfTotal', { done: card.done, total: card.total });
      return { title: t('nextContinue', { title: card.title }), why, link: linkTo(card) };
    }
    if (next.kind === 'watch')
      return {
        title: t('nextWatch', { title: next.video.title }),
        why: t('nextWatchWhy', { name: next.video.creator }),
        link: `href="${escapeHtml(videoUrl(next.video))}"`,
      };
    return { title: t('nextStart'), why: t('nextStartWhy'), link: go('media-hub') };
  }

  function todayHtml() {
    const { practice, goalMinutes: goal } = data;
    const minutes = Math.floor(practice.todaySeconds / 60);
    const next = nextStep();
    const isReached = minutes >= goal;
    return `
      <section class="home-today">
        <div class="panel home-goal">
          <h2>${escapeHtml(isReached ? t('goalReached', { n: minutes }) : t('minutesToday', { n: minutes, goal }))}</h2>
          <div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="${goal}" aria-valuenow="${Math.min(goal, minutes)}" aria-label="${escapeHtml(t('goalHeading'))}"><span style="inline-size:${Math.min(100, (practice.todaySeconds / 60 / goal) * 100)}%"></span></div>
          <ul class="home-week">
            ${practice.days
              .map((day, i) => {
                const isDone = day.seconds > 0 || day.items > 0;
                const name = formatDay(day.day, { weekday: 'long' });
                return `<li class="${isDone ? 'is-done' : ''}${i === practice.days.length - 1 ? ' is-today' : ''}"><span class="home-day-mark" role="img" aria-label="${escapeHtml(`${name}: ${global.FlaptapWidgets.duration(day.seconds)}`)}">${isDone ? icon('check') : ''}</span><span aria-hidden="true">${escapeHtml(formatDay(day.day, { weekday: 'short' }))}</span></li>`;
              })
              .join('')}
          </ul>
          <p class="home-streak">${icon('flame')}<span>${escapeHtml(practice.streakDays ? t('streakDays', { n: practice.streakDays }) : t('streakNone'))}</span></p>
        </div>
        <div class="panel home-next">
          <span class="home-next-label">${escapeHtml(t('nextStep'))}</span>
          <h2 dir="auto">${escapeHtml(next.title)}</h2>
          <p dir="auto">${escapeHtml(next.why)}</p>
          <a class="btn-vox" ${next.link}>${escapeHtml(t('startBtn'))}</a>
        </div>
      </section>`;
  }

  const cardHtml = (card, link, meta, badge = '') => `
    <article class="lesson-card">
      <div class="lesson-card-media">
        ${picture(card) ? `<img src="${escapeHtml(picture(card))}" alt="" loading="lazy" decoding="async" />` : `<span class="lesson-card-cover">${icon(card.kind === 'guide' ? 'quote' : 'audio-lines')}</span>`}
        ${badge ? `<span class="lesson-card-time ltr-num">${escapeHtml(badge)}</span>` : ''}
        ${card.pct ? `<span class="lesson-card-bar"><span style="inline-size:${card.pct}%"></span></span>` : ''}
      </div>
      <div class="lesson-card-body">
        <h3 class="lesson-card-title"><a ${link} dir="auto">${escapeHtml(card.title)}</a></h3>
        <p class="lesson-card-meta">${meta}</p>
      </div>
    </article>`;

  const headHtml = (key, section, subview = '') => `
    <div class="section-head">
      <h2>${escapeHtml(t(key))}</h2>
      ${section ? `<a class="text-link" href="${escapeHtml(global.FlaptapRouter.buildUrl(section, { subview }))}" data-route-section="${section}" data-route-subview="${subview}">${escapeHtml(t('seeAll'))}</a>` : ''}
    </div>`;

  const continueHtml = () =>
    data.continue.length
      ? `<section>${headHtml('continueHeading', data.continue[0].kind === 'video' ? 'content-plus' : 'media-hub')}
          <div class="card-grid home-cards">${data.continue
            .map((card) =>
              cardHtml(
                card,
                linkTo(card),
                `<span dir="auto">${escapeHtml(card.creator)}</span><span class="lesson-card-progress">${escapeHtml(whatIsLeft(card))}</span>`,
              ),
            )
            .join('')}</div></section>`
      : '';

  const weekHtml = () => `
    <section class="panel home-chart">
      ${headHtml('weekHeading', 'history')}
      ${Chart.html({ days: data.practice.days, goal: data.goalMinutes })}
      ${data.practice.measuredSince ? '' : `<p class="list-note">${escapeHtml(t('notMeasuredYet'))}</p>`}
    </section>`;

  const newHtml = () => `
    <section>${headHtml('freshHeading', 'content-plus')}
      ${
        data.newVideos.length
          ? `<div class="card-grid home-cards">${data.newVideos
              .map((video) =>
                cardHtml(
                  video,
                  `href="${escapeHtml(videoUrl(video))}"`,
                  `<span dir="auto">${escapeHtml(video.creator)}</span>${video.publishedAt ? `<span>${escapeHtml(new Date(video.publishedAt).toLocaleDateString(global.FlaptapI18n.language(), { month: 'short', day: 'numeric' }))}</span>` : ''}`,
                  video.durationSeconds ? formatDuration(video.durationSeconds) : '',
                ),
              )
              .join('')}</div>`
          : `<p class="list-note">${escapeHtml(t('freshEmpty'))}</p>`
      }
    </section>`;

  const KINDS = { word: ['englishWord', 'book-open'], listen: ['englishListen', 'headphones'], read: ['englishRead', 'file-text'] };

  const englishHtml = () =>
    english.length
      ? `<section>${headHtml('englishHeading')}
          <ul class="panel home-english">${english
            .map(
              (item) => `
              <li>
                ${icon(KINDS[item.kind][1])}
                <div>
                  <span class="home-english-kind">${escapeHtml(t(KINDS[item.kind][0]))}</span>
                  <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer" dir="ltr">${escapeHtml(item.title)}</a>
                  <span class="home-english-source"><bdi>${escapeHtml(item.source)}</bdi> · ${escapeHtml(new Date(item.publishedAt).toLocaleDateString(global.FlaptapI18n.language(), { month: 'long', day: 'numeric' }))}</span>
                </div>
              </li>`,
            )
            .join('')}</ul></section>`
      : '';

  const introHtml = () => `
    <section class="home-intro">
      <h1>${escapeHtml(t('introTitle'))}</h1>
      <p>${escapeHtml(t('introDesc'))}</p>
      <form class="command-form" id="home-link-form" novalidate>
        <div class="command-input-wrap">${icon('link')}<input type="url" class="command-input" aria-label="${escapeHtml(t('sourceLink'))}" placeholder="${escapeHtml(t('urlPlaceholder'))}" autocomplete="off" spellcheck="false" required /></div>
        <button type="submit" class="btn-vox">${escapeHtml(t('startLessonBtn'))}</button>
      </form>
      <p class="list-note">${escapeHtml(t('worksWith'))}</p>
    </section>`;

  /* ---------- Page -------------------------------------------------------- */

  function render() {
    if (!Shell.state.user) {
      root.innerHTML = introHtml();
      return;
    }
    if (!data) return;
    root.innerHTML = `
      <header class="page-head"><div><h1 dir="auto">${escapeHtml(greeting())}</h1></div></header>
      ${todayHtml()}
      ${continueHtml()}
      ${newHtml()}
      <div class="home-columns">${weekHtml()}<div data-slot="english">${englishHtml()}</div></div>`;
  }

  async function loadEnglish() {
    if (!isEnglishOn()) {
      english = [];
      return;
    }
    try {
      ({ items: english } = await apiFetch('/api/home/discoveries', { method: 'GET' }));
      const slot = root.querySelector('[data-slot="english"]');
      if (slot) slot.innerHTML = englishHtml();
    } catch {
      // Home is complete without it.
    }
  }

  async function load() {
    if (!Shell.state.user) {
      data = null;
      english = [];
      return render();
    }
    try {
      data = await apiFetch('/api/home', { method: 'GET' });
      render();
    } catch (error) {
      if (error.status !== 401) showToast(error.message);
    }
  }

  Chart.bindTips(root);
  root.addEventListener('submit', (event) => {
    event.preventDefault();
    const input = event.target.querySelector('input');
    const url = input.value.trim();
    if (!url) return input.focus();
    const href = `/studio?${new URLSearchParams({ url, pacing: 'short' })}`;
    if (Shell.requireAuth({ type: 'navigate', href })) global.location.assign(href);
  });
  ['flaptap:auth-changed', 'flaptap:data-purged'].forEach((name) => global.addEventListener(name, () => isOpen() && void load()));
  global.addEventListener('flaptap:ui-lang-changed', render);

  Shell.feature('home', {
    async open() {
      if (!isEnglishOn()) english = [];
      if (data || !Shell.state.user) render();
      await load();
      void loadEnglish();
    },
  });
})(window);
