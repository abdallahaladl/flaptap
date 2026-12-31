/* ==========================================================================
   SHELL
   What every page of the workspace shares: the signed-in learner, requests,
   messages, theme, language, the sign-in gate, and opening and closing pages.
   Each page lives in its own folder and talks to the shell through
   FlaptapShell (own pages) or FlaptapWorkspace (independent features).
   ========================================================================== */
(function (global) {
  'use strict';

  const U = global.FlaptapUtils;
  const I18n = global.FlaptapI18n;
  const Features = global.FlaptapFeatures;
  const PENDING_KEY = 'flaptap_pending_action';

  const state = {
    user: null,
    stats: null,
    section: '',
    languages: [],
    theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
    guestToken: localStorage.getItem('flaptap_guest_token') || '',
  };

  const { t } = I18n;
  const byId = (id) => document.getElementById(id);
  const icon = (name, options) => global.FlaptapIcon(name, options);
  const emit = (name, detail) => global.dispatchEvent(new CustomEvent(name, { detail }));
  const showToast = (message) => U.showToast(message, 'workspace-toast', 3400);
  const apiHeaders = (extra) => U.buildAuthHeaders({ guestToken: state.guestToken, extra });
  const apiFetch = (url, options) => U.apiFetch(url, options, { direct: true, getHeaders: apiHeaders });

  async function withButtonLoading(button, label, run) {
    if (!button) return run();
    const before = button.innerHTML;
    button.disabled = true;
    button.textContent = label;
    try {
      return await run();
    } finally {
      button.disabled = false;
      button.innerHTML = before;
    }
  }

  /* ---------- Sign-in gate ------------------------------------------------ */

  function savePending(action) {
    try {
      if (action) sessionStorage.setItem(PENDING_KEY, JSON.stringify(action));
      else sessionStorage.removeItem(PENDING_KEY);
    } catch {}
  }

  function takePending() {
    try {
      const action = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null');
      savePending(null);
      return action;
    } catch {
      return null;
    }
  }

  /** True when signed in. Otherwise remembers the action and asks the visitor to sign in first. */
  function requireAuth(pendingAction, message) {
    if (state.user) return true;
    savePending(pendingAction || null);
    emit('flaptap:sign-in-needed', { message: message || t('authGateDesc') });
    return false;
  }

  /** Which page finishes an action that waited for the sign-in. */
  const RESUMED_BY = {
    dialogue: 'dialogue',
    pronunciation: 'pronunciation',
    flashcards: 'vocabulary',
    export_backup: 'settings',
    upload_lesson: 'media-hub',
    learning_library_generate: 'learning-library',
    aex_extract: 'american-extractor',
    think_aloud_prompt: 'think-aloud',
    think_aloud_evaluate: 'think-aloud',
    think_aloud_spine: 'think-aloud',
  };

  async function resumePending() {
    const action = state.user && takePending();
    if (!action) return;
    if (action.type === 'navigate' && action.href) return void global.location.assign(action.href);
    if (action.type === 'section') return void global.FlaptapRouter.navigate(action.section);
    const section = RESUMED_BY[action.type];
    if (!section) return;
    if (state.section !== section) global.FlaptapRouter.navigate(section);
    await opening;
    await Features.get(section)?.resume?.(action);
  }

  /* ---------- Account and numbers ----------------------------------------- */

  function showStats(stats) {
    state.stats = state.user ? stats : null;
    const streak = byId('header-streak-count');
    if (streak) streak.textContent = String(state.stats?.streakDays || 0);
    emit('flaptap:stats-changed', state.stats);
  }

  /** The one place that changes who is signed in. */
  function setUser(user, stats) {
    const changed = state.user?.id !== user?.id;
    state.user = user || null;
    if (user?.nativeLanguage) global.FlaptapTranslationPrefs?.setGlobalTag(user.nativeLanguage);
    showStats(stats);
    emit('flaptap:user-changed', { user: state.user });
    if (changed) emit('flaptap:auth-changed', { user: state.user });
  }

  async function refreshSession() {
    try {
      const data = await apiFetch('/api/auth/me', { method: 'GET' });
      setUser(data.authenticated ? data.user : null, data.stats);
    } catch {
      setUser(null, null);
    }
  }

  async function refreshStats() {
    if (!state.user) return;
    try {
      showStats(await apiFetch('/api/stats', { method: 'GET' }));
    } catch {}
  }

  async function loadLanguages() {
    const KEY = 'flaptap_languages_v2';
    const use = (languages) => {
      state.languages = languages;
      global.FlaptapTranslationPrefs?.setCatalog(languages);
      emit('flaptap:languages-loaded');
    };
    try {
      const cached = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (cached?.languages?.length) {
        use(cached.languages);
        if (Date.now() - cached.ts < 86_400_000) return;
      }
      const { languages } = await apiFetch('/api/languages', { method: 'GET' });
      if (!languages?.length) return;
      use(languages);
      localStorage.setItem(KEY, JSON.stringify({ ts: Date.now(), languages }));
    } catch {}
  }

  /* ---------- What this browser remembers --------------------------------- */

  const PREFERENCE_KEYS = [
    'flaptap_media_hub_pacing',
    'flaptap_shadowing_pacing',
    'flaptap_seek_step',
    'flaptap_word_click_mode',
    'flaptap_word_cushion',
    'flaptap_karaoke',
    'flaptap_aex_options',
    'flaptap_gp_prefs_v1',
    'flaptap_ll_page_size',
    'flaptap_ll_view_mode',
    'flaptap_think_aloud_prefs_v1',
    'flaptap_trans_lang',
  ];
  const LESSON_FEATURES = ['lessons', 'media_hub', 'media-hub', 'shadowing', 'street_talk', 'phonetics'];

  function forget(storage, matches) {
    try {
      Object.keys(storage).filter(matches).forEach((key) => storage.removeItem(key));
    } catch {}
  }

  /** Follows a deletion on the server with the same deletion in this browser, and tells every page. */
  function purgeClientData({
    feature = 'all',
    scope = 'item',
    ids = [],
    resetAll = false,
    resetPreferences = false,
    includeAuth = false,
  } = {}) {
    const everything = resetAll || includeAuth;
    if (everything || LESSON_FEATURES.includes(feature)) {
      const only = !everything && ids.length ? new Set(ids.map((id) => `notes_${id}`)) : null;
      forget(localStorage, (key) => (only ? only.has(key) : key.startsWith('notes_')));
    }
    if (everything) forget(sessionStorage, (key) => /^flaptap[:_].*(scroll|review_opts)/.test(key));
    if (resetPreferences || includeAuth) {
      forget(localStorage, (key) => PREFERENCE_KEYS.includes(key) || key.startsWith('flaptap_aisel_'));
    }
    global.FlaptapWordLookup?.clearCache?.();
    emit('flaptap:data-purged', { feature, scope, ids, resetAll, resetPreferences, includeAuth });
  }

  /* ---------- Theme and language ------------------------------------------ */

  function setTheme(theme) {
    state.theme = theme === 'dark' ? 'dark' : 'light';
    localStorage.setItem('flaptap_theme', state.theme);
    document.documentElement.dataset.theme = state.theme;
    const button = byId('theme-toggle-btn');
    if (button) button.innerHTML = icon(state.theme === 'dark' ? 'sun' : 'moon');
    emit('flaptap:theme-changed', { theme: state.theme });
  }

  function setLanguage(language) {
    I18n.setLanguage(language);
    const select = byId('ui-lang-select');
    if (select) select.value = I18n.language();
    emit('flaptap:ui-lang-changed', { lang: I18n.language() });
    global.FlaptapRouter.refreshChrome();
  }

  /* ---------- Opening pages ----------------------------------------------- */

  let opening = Promise.resolve();

  function showPanel(section) {
    if (state.section === section) return;
    if (state.section) {
      Features.get(state.section)?.close?.();
      global.scrollTo({ top: 0, behavior: 'instant' });
    }
    state.section = section;
    state.opened = '';
    document.body.dataset.activeSection = section;
    document.querySelectorAll('main > section[id^="section-"]').forEach((panel) => {
      panel.hidden = panel.id !== `section-${section}`;
    });
  }

  /** True once a page has been opened, not while it is still on its way. */
  const isOpen = (section) => state.opened === section;

  function openPage(route) {
    showPanel(route.section);
    opening = (async () => {
      const panel = byId(`section-${route.section}`);
      panel?.setAttribute('aria-busy', 'true');
      try {
        const feature = await Features.load(route.section);
        // A slow page must not open over the one the learner moved on to.
        if (state.section !== route.section) return;
        if (panel) I18n.apply(panel);
        state.opened = route.section;
        await feature?.open?.(route);
        global.FlaptapAiChat?.notifyContextChanged?.();
      } catch (error) {
        showToast(error.message);
      } finally {
        panel?.removeAttribute('aria-busy');
      }
    })();
    return opening;
  }

  /* ---------- Start ------------------------------------------------------- */

  /** Reads the one-time instructions other pages add to the address, then cleans it. */
  function takeStartInstructions() {
    const url = new URL(global.location.href);
    const next = url.searchParams.get('next') || '';
    const found = {
      signIn: url.searchParams.has('auth'),
      account: url.searchParams.get('account') === 'open',
      next: /^\/(?!\/)/.test(next) ? next : '',
    };
    ['auth', 'next', 'account'].forEach((name) => url.searchParams.delete(name));
    if (found.signIn || found.account) global.history.replaceState({}, '', url.pathname + url.search);
    return found;
  }

  document.addEventListener('DOMContentLoaded', async () => {
    // Older versions kept the session token here, where any script could read it.
    localStorage.removeItem('flaptap_auth_token');

    const asked = takeStartInstructions();
    const route = global.FlaptapRouter.start({ translate: (key, fallback) => (I18n.has(key) ? t(key) : fallback) });
    showPanel(route.section);
    setTheme(state.theme);
    setLanguage(I18n.language());
    byId('theme-toggle-btn')?.addEventListener('click', () => setTheme(state.theme === 'dark' ? 'light' : 'dark'));
    byId('ui-lang-select')?.addEventListener('change', (e) => setLanguage(e.target.value));
    global.FlaptapRouter.onRouteChange(openPage);
    void loadLanguages();

    await Promise.all([refreshSession(), Features.load(route.section).catch(() => {})]);
    await openPage(global.FlaptapRouter.getCurrentRoute());

    if (state.user && asked.signIn && asked.next) return void global.location.replace(asked.next);
    if (!state.user && (asked.signIn || asked.account)) {
      if (asked.next) savePending({ type: 'navigate', href: asked.next });
      emit('flaptap:sign-in-needed', { message: asked.signIn ? t('authGateDesc') : '' });
    } else if (asked.account) {
      emit('flaptap:account-open');
    }
    await resumePending();

    // The assistant is on every page but never needed for the first look at one.
    const whenIdle = global.requestIdleCallback || ((run) => setTimeout(run, 600));
    whenIdle(() => void Features.load('ai-chat').catch(() => {}));
  });

  global.FlaptapShell = {
    state,
    t,
    icon,
    emit,
    apiFetch,
    showToast,
    withButtonLoading,
    requireAuth,
    isOpen,
    resumePending,
    forgetPending: () => savePending(null),
    setUser,
    refreshStats,
    setTheme,
    setLanguage,
    purgeClientData,
    feature: Features.register,
    go: (section, options) => global.FlaptapRouter.navigate(section, options),
  };

  /** The bridge independent features use; it says nothing about how the shell is built. */
  global.FlaptapWorkspace = {
    apiFetch,
    getAuthHeaders: () => apiHeaders(),
    showToast,
    withButtonLoading,
    getUser: () => state.user,
    getUiLang: () => I18n.language(),
    getLanguages: () => state.languages,
    requireAuthBeforeAction: requireAuth,
    navigateToSection: (section, options) => global.FlaptapRouter.navigate(section, options),
    refreshVocabulary: () => {
      emit('flaptap:vocabulary-changed');
      return refreshStats();
    },
    refreshStats,
    renderSubjectProgressBar: (...args) => global.FlaptapWidgets.progressBar(...args),
    renderCheckButtonHtml: (options) => global.FlaptapWidgets.checkButton(options),
    setCheckButtonState: (...args) => global.FlaptapWidgets.setChecked(...args),
    isVocabularySaved: (term) => Boolean(global.FlaptapVocabulary?.has(term)),
    purgeClientData,
  };
})(window);
