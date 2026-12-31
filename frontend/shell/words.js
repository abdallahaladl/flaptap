/* ==========================================================================
   WORDS
   The learner's saved words and phrases, kept once for every page: Vocabulary,
   Phrases, Home, and the word card that marks a word as saved.
   ========================================================================== */
(function (global) {
  'use strict';

  const { normalizeTermKey } = global.FlaptapUtils;
  const shell = () => global.FlaptapShell;

  let items = [];
  let keys = new Set();
  let loading = null;
  let isLoaded = false;

  function use(found) {
    items = found;
    keys = new Set(found.map((item) => normalizeTermKey(item.term)));
    shell().emit('flaptap:words-changed');
    return items;
  }

  function load({ refresh = false } = {}) {
    if (!shell().state.user) {
      isLoaded = false;
      return Promise.resolve(items.length ? use([]) : items);
    }
    if (isLoaded && !refresh) return Promise.resolve(items);
    loading ||= shell()
      .apiFetch('/api/vocabulary', { method: 'GET' })
      .then((found) => {
        isLoaded = true;
        return use(Array.isArray(found) ? found : []);
      })
      .finally(() => {
        loading = null;
      });
    return loading;
  }

  /** Puts a word or phrase into the review queue. Saving one twice keeps its level. */
  async function save(entry) {
    const saved = await shell().apiFetch('/api/vocabulary', { method: 'POST', body: JSON.stringify(entry) });
    await load({ refresh: true });
    void shell().refreshStats();
    return saved;
  }

  function replace(changed) {
    use(items.map((item) => (item.id === changed.id ? changed : item)));
  }

  const isDue = (item, now = new Date().toISOString()) => !item.isCompleted && item.nextReviewAt <= now;

  global.addEventListener('flaptap:auth-changed', () => {
    isLoaded = false;
    use([]);
    void load().catch(() => {});
  });
  global.addEventListener('flaptap:vocabulary-changed', () => void load({ refresh: true }).catch(() => {}));
  global.addEventListener('flaptap:data-purged', ({ detail }) => {
    if (shell().state.user && (detail.resetAll || detail.feature === 'vocabulary')) void load({ refresh: true }).catch(() => {});
  });

  global.FlaptapVocabulary = {
    load,
    save,
    replace,
    isDue,
    all: () => items,
    due: () => items.filter((item) => isDue(item)).sort((a, b) => a.nextReviewAt.localeCompare(b.nextReviewAt)),
    has: (term) => keys.has(normalizeTermKey(term)),
    isLoaded: () => isLoaded,
  };
})(window);
