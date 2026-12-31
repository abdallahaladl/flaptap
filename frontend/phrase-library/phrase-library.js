/* ==========================================================================
   PHRASE LIBRARY
   Every phrase from Phrase Miner and Phrase Builder in one list, with one way
   to bring any of them into the review.
   ========================================================================== */
(function (global) {
  'use strict';

  const Shell = global.FlaptapShell;
  const Words = global.FlaptapVocabulary;
  const { t, icon, apiFetch, showToast } = Shell;
  const { escapeHtml } = global.FlaptapUtils;
  const { emptyState } = global.FlaptapWidgets;
  const root = document.getElementById('phrase-library-root');

  const PAGE_SIZE = 40;
  const ORIGINS = { all: 'filterAll', miner: 'fromMiner', builder: 'fromBuilder' };

  const filters = { origin: 'all', q: '' };
  let items = [];
  let total = 0;
  /** Everything saved, whatever the filter says; null until the first answer. */
  let everything = null;
  let request = 0;

  async function load({ more = false } = {}) {
    const isGuest = !Shell.state.user;
    document.getElementById('phrase-library-gate').hidden = !isGuest;
    if (isGuest) {
      items = [];
      everything = null;
      root.innerHTML = '';
      return;
    }
    const mine = ++request;
    const query = new URLSearchParams({ limit: PAGE_SIZE, offset: more ? items.length : 0 });
    if (filters.origin !== 'all') query.set('origin', filters.origin);
    if (filters.q.trim()) query.set('q', filters.q.trim());
    try {
      const [found] = await Promise.all([apiFetch(`/api/phrases?${query}`, { method: 'GET' }), Words.load()]);
      if (mine !== request) return;
      items = more ? [...items, ...found.items] : found.items;
      total = found.total;
      if (!query.has('q') && !query.has('origin')) everything = total;
      render();
    } catch (error) {
      if (error.status !== 401) showToast(error.message);
    }
  }

  function phraseHtml(phrase, index) {
    const inReview = Words.has(phrase.term);
    const [section, view] = phrase.origin === 'miner' ? ['american-extractor', 'detail'] : ['learning-library', 'browse'];
    const href = global.FlaptapRouter.buildUrl(section, { subview: view, noteId: phrase.parentId });
    return `
      <article class="word-card">
        <div class="word-card-head"><h3 class="word-card-term" dir="ltr">${escapeHtml(phrase.term)}</h3></div>
        ${phrase.ipa ? `<p class="word-card-sound"><span class="ltr-num">${escapeHtml(phrase.ipa)}</span></p>` : ''}
        <p class="word-card-meaning" dir="auto">${escapeHtml(phrase.meaning)}</p>
        ${phrase.translation ? `<p class="word-card-translation" dir="auto">${escapeHtml(phrase.translation)}</p>` : ''}
        ${phrase.example ? `<blockquote class="word-card-context" dir="ltr">${escapeHtml(phrase.example)}</blockquote>` : ''}
        <div class="word-card-foot">
          <a class="text-link" href="${escapeHtml(href)}" data-route-section="${section}" data-route-subview="${view}" data-route-id="${escapeHtml(phrase.parentId)}" dir="auto">${escapeHtml(phrase.parentTitle || t('openSource'))}</a>
          <button type="button" class="btn-secondary btn-xs" data-add-phrase="${index}" ${inReview ? 'disabled' : ''}>${icon(inReview ? 'check' : 'bookmark-plus')}<span>${escapeHtml(t(inReview ? 'inReview' : 'addToReview'))}</span></button>
        </div>
      </article>`;
  }

  function render() {
    if (everything === 0) {
      root.innerHTML = emptyState(
        'emptyPhrasesTitle',
        'emptyPhrasesDesc',
        `<a class="btn-vox" href="/extractor" data-route-section="american-extractor">${escapeHtml(t('navExtractor'))}</a>
         <a class="btn-secondary" href="/library" data-route-section="learning-library">${escapeHtml(t('navLearningLibrary'))}</a>`,
      );
      return;
    }
    if (!root.querySelector('.list-toolbar')) {
      root.innerHTML = `
        <div class="list-toolbar">
          <div class="filter-pills"></div>
          <label class="search-box">${icon('search')}<input type="search" placeholder="${escapeHtml(t('searchPlaceholder'))}" /></label>
        </div>
        <div class="card-grid" data-slot="list"></div>
        <div class="list-more"><button type="button" class="btn-secondary" data-more>${escapeHtml(t('showMore'))}</button></div>`;
    }
    root.querySelector('.filter-pills').innerHTML = Object.entries(ORIGINS)
      .map(([origin, key]) => `<button type="button" class="filter-pill${origin === filters.origin ? ' active' : ''}" data-origin="${origin}" aria-pressed="${origin === filters.origin}">${escapeHtml(t(key))}</button>`)
      .join('');
    root.querySelector('[data-slot="list"]').innerHTML = items.length
      ? items.map(phraseHtml).join('')
      : `<p class="list-note">${escapeHtml(t('noMatches'))}</p>`;
    root.querySelector('.list-more').hidden = items.length >= total;
  }

  let typing = 0;
  root.addEventListener('input', (event) => {
    filters.q = event.target.value;
    clearTimeout(typing);
    typing = setTimeout(() => void load(), 220);
  });

  root.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.origin) {
      filters.origin = button.dataset.origin;
      void load();
    } else if ('more' in button.dataset) {
      void load({ more: true });
    } else if (button.dataset.addPhrase) {
      const phrase = items[Number(button.dataset.addPhrase)];
      button.disabled = true;
      try {
        await Words.save({
          term: phrase.term,
          ipa: phrase.ipa,
          partOfSpeech: phrase.partOfSpeech,
          definition: phrase.meaning || phrase.translation || phrase.term,
          translation: phrase.translation,
          contextSentence: phrase.example,
        });
      } catch (error) {
        button.disabled = false;
        showToast(error.message);
      }
    }
  });

  const refresh = () => Shell.state.section === 'phrase-library' && void load();
  global.addEventListener('flaptap:auth-changed', refresh);
  global.addEventListener('flaptap:data-purged', refresh);
  global.addEventListener('flaptap:words-changed', () => everything && render());
  global.addEventListener('flaptap:ui-lang-changed', () => {
    root.innerHTML = '';
    if (everything !== null) render();
  });

  Shell.feature('phrase-library', { open: () => load() });
})(window);
