/* ==========================================================================
   VOCABULARY
   Saved words and phrases, and the review that brings them back. A review asks
   for the meaning first, takes an honest answer, and lets the server decide
   when the word returns.
   ========================================================================== */
(function (global) {
  'use strict';

  const Shell = global.FlaptapShell;
  const Words = global.FlaptapVocabulary;
  const { t, icon, apiFetch, showToast } = Shell;
  const { escapeHtml } = global.FlaptapUtils;
  const { checkButton, setChecked, choose } = global.FlaptapWidgets;
  const byId = (id) => document.getElementById(id);

  const PAGE_SIZE = 30;
  const MASTERED_LEVEL = 3;
  /** Recall is counted only while the learner is really answering. */
  const IDLE_AFTER_MS = 45_000;

  const filters = { show: 'all', query: '' };
  const selected = new Set();
  let shown = PAGE_SIZE;
  let isBound = false;

  /** The running review: { queue, at, revealed, asked, remembered, again } or null. */
  let review = null;
  let lastTouch = 0;

  /* ---------- List -------------------------------------------------------- */

  const isMastered = (word) => word.isCompleted || word.masteryLevel >= MASTERED_LEVEL;

  function matches(word) {
    if (filters.show === 'due' && !Words.isDue(word)) return false;
    if (filters.show === 'mastered' && !isMastered(word)) return false;
    const query = filters.query.trim().toLowerCase();
    return !query || `${word.term} ${word.definition} ${word.translation} ${word.generalTranslation} ${word.contextSentence}`.toLowerCase().includes(query);
  }

  const contextUrl = (word) => word.lessonId && global.FlaptapPlayroom.url({ from: 'vocabulary', lessonId: word.lessonId, at: word.timestampSec || undefined });

  function wordHtml(word) {
    const dots = [0, 1, 2, 3].map((i) => `<span class="mastery-dot${i < word.masteryLevel ? ' filled' : ''}"></span>`).join('');
    const translations = [...new Set([word.translation, word.generalTranslation].filter(Boolean))];
    const url = contextUrl(word);
    return `
      <article class="word-card${word.isCompleted ? ' is-done' : ''}" data-word="${escapeHtml(word.id)}">
        <div class="word-card-head">
          <label class="tap-check"><input type="checkbox" data-select-word ${selected.has(word.id) ? 'checked' : ''} aria-label="${escapeHtml(word.term)}" /></label>
          <h3 class="word-card-term" dir="ltr">${escapeHtml(word.term)}</h3>
          ${checkButton({ checked: word.isCompleted, attrs: 'data-word-done' })}
        </div>
        ${word.ipa || word.partOfSpeech ? `<p class="word-card-sound">${word.ipa ? `<span class="ltr-num">${escapeHtml(word.ipa)}</span>` : ''}${word.partOfSpeech ? `<span>${escapeHtml(word.partOfSpeech)}</span>` : ''}</p>` : ''}
        <p class="word-card-meaning" dir="auto">${escapeHtml(word.definition)}</p>
        ${translations.map((text) => `<p class="word-card-translation" dir="auto">${escapeHtml(text)}</p>`).join('')}
        ${word.contextSentence ? `<blockquote class="word-card-context" dir="ltr">${escapeHtml(word.contextSentence)}</blockquote>` : ''}
        <div class="word-card-foot">
          <span class="mastery-dots" role="img" aria-label="${word.masteryLevel} / 4">${dots}</span>
          ${url ? `<a class="text-link" href="${url}">${escapeHtml(t('openInContext'))}</a>` : ''}
          <span class="word-card-actions">
            <button type="button" class="icon-action icon-action--sm" data-word-speak aria-label="Listen" title="Listen">${icon('volume-2')}</button>
            <button type="button" class="icon-action icon-action--sm" data-word-ask aria-label="${escapeHtml(t('navAiChat'))}" title="${escapeHtml(t('navAiChat'))}">${icon('sparkle')}</button>
            <button type="button" class="icon-action icon-action--sm is-danger" data-word-delete aria-label="${escapeHtml(t('delete'))}" title="${escapeHtml(t('delete'))}">${icon('trash')}</button>
          </span>
        </div>
      </article>`;
  }

  function render() {
    const isGuest = !Shell.state.user;
    const all = Words.all();
    const found = all.filter(matches);
    const due = Words.due().length;
    const isReviewing = Boolean(review);

    byId('vocab-auth-gate-card').hidden = !isGuest;
    byId('vocab-empty-state').hidden = isGuest || !Words.isLoaded() || all.length > 0;
    byId('vocab-toolbar').hidden = !all.length || isReviewing;
    byId('vocab-grid').hidden = isReviewing;
    byId('vocab-pagination').hidden = isReviewing || found.length <= shown;
    byId('vocab-grid').innerHTML =
      all.length && !found.length
        ? `<p class="list-note">${escapeHtml(t('noMatches'))}</p>`
        : found.slice(0, shown).map(wordHtml).join('');
    byId('vocab-pagination').innerHTML = `<button type="button" class="btn-secondary">${escapeHtml(t('showMore'))}</button>`;

    const start = byId('vocab-review-btn');
    start.hidden = !all.length || isReviewing;
    start.textContent = due ? t('reviewDue', { n: due }) : t('reviewAll');

    const ids = new Set(all.map((word) => word.id));
    [...selected].filter((id) => !ids.has(id)).forEach((id) => selected.delete(id));
    byId('vocab-bulk-bar').hidden = !selected.size || isReviewing;
    byId('vocab-selected-count').textContent = selected.size ? String(selected.size) : '';
    byId('vocab-select-all').checked = found.length > 0 && found.every((word) => selected.has(word.id));
    byId('vocab-bulk-delete-btn').disabled = !selected.size;
    choose(byId('vocab-filter').children, (pill) => pill.dataset.vocabFilter === filters.show);
  }

  async function toggleDone(word, button) {
    const completed = !word.isCompleted;
    setChecked(button, completed, { animate: true });
    try {
      Words.replace(await apiFetch(`/api/vocabulary/${encodeURIComponent(word.id)}/complete`, { method: 'PATCH', body: JSON.stringify({ completed }) }));
    } catch (error) {
      setChecked(button, !completed);
      showToast(error.message);
    }
  }

  function askToDelete(words) {
    return global.FlaptapConfirm.confirmAction({
      title: words.length === 1 ? 'Delete this word?' : `Delete ${words.length} words?`,
      message: 'Deletes the saved word with its review history. This cannot be undone.',
      detail: words.length === 1 ? words[0].term : '',
      confirmLabel: t('delete'),
      tone: 'danger',
      onConfirm: async () => {
        const ids = words.map((word) => word.id);
        await apiFetch('/api/vocabulary/bulk-delete', { method: 'POST', body: JSON.stringify({ ids }) });
        selected.clear();
        Shell.purgeClientData({ feature: 'vocabulary', scope: 'bulk', ids });
        void Shell.refreshStats();
      },
      onError: (error) => showToast(error?.message || 'The words could not be deleted.'),
    });
  }

  function askAi(word) {
    global.FlaptapAiChat?.openWithContext?.({
      type: 'vocabulary',
      id: word.id,
      label: word.term,
      subtitle: t('navVocabulary'),
      payload: {
        term: word.term,
        ipa: word.ipa,
        definition: word.definition,
        translation: word.translation,
        contextSentence: word.contextSentence,
      },
    });
  }

  /* ---------- Review ------------------------------------------------------ */

  function startReview() {
    const due = Words.due();
    const queue = due.length ? due : Words.all().filter((word) => !word.isCompleted);
    if (!queue.length) return showToast(t(Words.all().length ? 'reviewDoneTitle' : 'emptyVocabTitle'));
    review = { queue: [...queue], at: 0, revealed: false, asked: queue.length, remembered: 0, again: new Set() };
    touch();
    showReview();
  }

  function endReview() {
    review = null;
    byId('review-stage').hidden = true;
    byId('review-stage').innerHTML = '';
    global.FlaptapRouter.updateSubroute('vocabulary', { filter: filters.show });
    render();
  }

  const touch = () => (lastTouch = Date.now());

  function showReview() {
    const stage = byId('review-stage');
    render();
    stage.hidden = false;
    const word = review.queue[review.at];
    if (!word) {
      stage.innerHTML = `
        <div class="review-card is-finished">
          <h2 tabindex="-1">${escapeHtml(t('reviewDoneTitle'))}</h2>
          <p>${escapeHtml(t('reviewDoneDesc', { good: review.remembered, n: review.asked }))}</p>
          <div class="empty-state-actions"><button type="button" class="btn-vox" data-review="close">${escapeHtml(t('done'))}</button></div>
        </div>`;
      stage.querySelector('h2').focus();
      return;
    }
    const url = contextUrl(word);
    const translations = [...new Set([word.translation, word.generalTranslation].filter(Boolean))];
    stage.innerHTML = `
      <div class="review-card">
        <div class="review-top">
          <span class="review-count ltr-num">${review.at + 1} / ${review.queue.length}</span>
          <span class="review-bar" aria-hidden="true"><span style="inline-size:${Math.round((review.at / review.queue.length) * 100)}%"></span></span>
          <button type="button" class="icon-action icon-action--sm" data-review="close" aria-label="Close" title="Close">${icon('x')}</button>
        </div>
        <div class="review-question" aria-live="polite">
          <h2 class="review-term" dir="ltr">${escapeHtml(word.term)}</h2>
          <button type="button" class="review-sound" data-review="speak" aria-label="Listen">${icon('volume-2')}<span class="ltr-num">${escapeHtml(word.ipa || word.term)}</span></button>
          ${word.contextSentence ? `<p class="review-context" dir="ltr">${escapeHtml(word.contextSentence)}</p>` : ''}
        </div>
        ${
          review.revealed
            ? `<div class="review-answer">
                 <p dir="auto">${escapeHtml(word.definition)}</p>
                 ${translations.map((text) => `<p class="review-translation" dir="auto">${escapeHtml(text)}</p>`).join('')}
                 ${url ? `<a class="text-link" href="${url}">${escapeHtml(t('openInContext'))}</a>` : ''}
               </div>
               <div class="review-ratings">
                 <button type="button" class="btn-secondary" data-review="again">${escapeHtml(t('srsAgain'))}<kbd>1</kbd></button>
                 <button type="button" class="btn-vox" data-review="good">${escapeHtml(t('srsGood'))}<kbd>2</kbd></button>
                 <button type="button" class="btn-secondary" data-review="easy">${escapeHtml(t('srsEasy'))}<kbd>3</kbd></button>
               </div>`
            : `<div class="review-ratings"><button type="button" class="btn-vox" data-review="reveal">${escapeHtml(t('clickToReveal'))}<kbd>Space</kbd></button></div>`
        }
      </div>`;
    stage.querySelector(review.revealed ? '[data-review="good"]' : '[data-review="reveal"]').focus({ preventScroll: true });
  }

  async function answer(rating) {
    const word = review.queue[review.at];
    const isFirstTry = !review.again.has(word.id);
    if (rating === 'again' && isFirstTry) {
      // A forgotten word comes back once more before the review ends.
      review.again.add(word.id);
      review.queue.push(word);
    } else if (rating !== 'again' && isFirstTry) {
      review.remembered += 1;
    }
    review.at += 1;
    review.revealed = false;
    showReview();
    // The second look is for the memory only; the first answer decided when the word returns.
    if (!isFirstTry) return;
    try {
      Words.replace(await apiFetch(`/api/vocabulary/${encodeURIComponent(word.id)}/review`, { method: 'PATCH', body: JSON.stringify({ rating }) }));
      if (review && review.at >= review.queue.length) void Shell.refreshStats();
    } catch (error) {
      showToast(error.message);
    }
  }

  function act(name) {
    touch();
    if (name === 'close') return endReview();
    const word = review?.queue[review.at];
    if (!word) return;
    if (name === 'speak') return global.FlaptapWordLookup.speakText(word.term);
    if (name === 'reveal') {
      review.revealed = true;
      return showReview();
    }
    if (review.revealed) return void answer(name);
  }

  const KEYS = { 1: 'again', 2: 'good', 3: 'easy' };

  function onKey(event) {
    if (!review || Shell.state.section !== 'vocabulary' || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target.closest('input, textarea, select, [role="dialog"]')) return;
    if (event.key === 'Escape') act('close');
    else if (event.key === ' ' && !review.revealed) act('reveal');
    else if (KEYS[event.key]) act(KEYS[event.key]);
    else return;
    event.preventDefault();
  }

  /* ---------- Page -------------------------------------------------------- */

  function bind() {
    isBound = true;
    byId('vocab-review-btn').addEventListener('click', () => Shell.go('vocabulary', { subview: 'review' }));
    byId('review-stage').addEventListener('click', (event) => {
      const button = event.target.closest('[data-review]');
      if (button) act(button.dataset.review);
    });
    document.addEventListener('keydown', onKey);
    byId('vocab-filter').addEventListener('click', (event) => {
      const pill = event.target.closest('[data-vocab-filter]');
      if (!pill) return;
      filters.show = pill.dataset.vocabFilter;
      shown = PAGE_SIZE;
      global.FlaptapRouter.updateSubroute('vocabulary', { filter: filters.show });
      render();
    });
    byId('vocab-search-input').addEventListener('input', (event) => {
      filters.query = event.target.value;
      shown = PAGE_SIZE;
      render();
    });
    byId('vocab-pagination').addEventListener('click', () => {
      shown += PAGE_SIZE;
      render();
    });
    byId('vocab-select-all').addEventListener('change', (event) => {
      Words.all().filter(matches).forEach((word) => (event.target.checked ? selected.add(word.id) : selected.delete(word.id)));
      render();
    });
    byId('vocab-bulk-delete-btn').addEventListener('click', () => void askToDelete(Words.all().filter((word) => selected.has(word.id))));
    byId('vocab-grid').addEventListener('click', (event) => {
      const word = Words.all().find((item) => item.id === event.target.closest('[data-word]')?.dataset.word);
      const button = event.target.closest('button, input');
      if (!word || !button) return;
      const { dataset } = button;
      if ('selectWord' in dataset) {
        if (button.checked) selected.add(word.id);
        else selected.delete(word.id);
        render();
      } else if ('wordDone' in dataset) void toggleDone(word, button);
      else if ('wordSpeak' in dataset) global.FlaptapWordLookup.speakText(word.term);
      else if ('wordAsk' in dataset) askAi(word);
      else if ('wordDelete' in dataset) void askToDelete([word]);
    });
    global.addEventListener('flaptap:words-changed', () => {
      if (!Shell.state.user && review) endReview();
      else render();
    });
    global.addEventListener('flaptap:ui-lang-changed', () => (review ? showReview() : render()));
    global.FlaptapPracticeClock.track(
      'recall',
      () =>
        Boolean(review?.queue[review.at]) &&
        Shell.isOpen('vocabulary') &&
        !document.hidden &&
        Date.now() - lastTouch < IDLE_AFTER_MS,
    );
  }

  Shell.feature('vocabulary', {
    async open(route) {
      if (!isBound) bind();
      const show = route.searchParams.get('filter');
      filters.show = ['due', 'mastered'].includes(show) ? show : 'all';
      // "flashcards" is the older name of the review.
      const wantsReview = ['review', 'flashcards'].includes(route.subview);
      if (!wantsReview) review = null;
      byId('review-stage').hidden = !review;
      render();
      await Words.load();
      if (!wantsReview) return;
      if (Shell.requireAuth({ type: 'flashcards' })) startReview();
    },
    resume: () => Shell.go('vocabulary', { subview: 'review' }),
    close() {
      review = null;
    },
  });
})(window);
