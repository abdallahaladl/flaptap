/* ==========================================================================
   SETTINGS
   Preferences, what is stored, and the learner's data. Three views, one page:
   /settings, /settings/storage and /settings/data.
   ========================================================================== */
(function (global) {
  'use strict';

  const Shell = global.FlaptapShell;
  const Lessons = global.FlaptapLessons;
  const Prefs = global.FlaptapTranslationPrefs;
  const { t, icon, apiFetch, showToast } = Shell;
  const { escapeHtml, formatBytes, formatShortDate, downloadBlob } = global.FlaptapUtils;
  const { choose, emptyState } = global.FlaptapWidgets;
  const root = document.getElementById('settings-root');

  const GOALS = [5, 10, 15, 30, 45, 60];
  const LANGUAGE_NAMES = { en: 'English', ar: 'العربية', es: 'Español', fr: 'Français', de: 'Deutsch', tr: 'Türkçe' };
  const ENGLISH_KEY = 'flaptap_english_today';
  const PAGE_SIZE = 30;

  let view = '';
  let usage = null;
  let summary = null;
  let events = [];
  let shown = PAGE_SIZE;
  const list = { query: '', sort: 'recent', selected: new Set() };

  const isOpen = () => Shell.state.section === 'settings';
  const post = (url, body) => apiFetch(url, { method: 'POST', body: JSON.stringify(body || {}) });

  const row = (title, hint, control) => `
    <div class="setting-row">
      <div class="setting-text"><h2>${escapeHtml(title)}</h2>${hint ? `<p>${escapeHtml(hint)}</p>` : ''}</div>
      <div class="setting-control">${control}</div>
    </div>`;

  const segments = (name, options, current) => `
    <div class="segmented segmented--sm" role="radiogroup" data-choice="${name}">
      ${options.map(([value, label]) => `<button type="button" class="segmented-item${String(value) === String(current) ? ' active' : ''}" role="radio" aria-checked="${String(value) === String(current)}" data-value="${escapeHtml(value)}">${escapeHtml(label)}</button>`).join('')}
    </div>`;

  /** Asks first, does it, says what happened, and shows the new numbers. */
  const ask = ({ done, run, ...dialog }) =>
    global.FlaptapConfirm.confirmAction({
      confirmLabel: t('delete'),
      tone: 'danger',
      ...dialog,
      onConfirm: async (options) => {
        await run(options || {});
        void Shell.refreshStats();
        showToast(done);
        await load();
      },
      onError: (error) => showToast(error?.message || 'That did not work. Try again.'),
    });

  /* ---------- Preferences ------------------------------------------------- */

  function preferencesHtml() {
    const goal = Shell.state.user.dailyGoalMinutes;
    const goals = GOALS.includes(goal) ? GOALS : [...GOALS, goal].sort((a, b) => a - b);
    const isOn = localStorage.getItem(ENGLISH_KEY) !== 'off';
    return `
      <div class="panel setting-list">
        ${row(t('goalHeading'), t('goalHint'), segments('goal', goals.map((n) => [n, t('minUnit', { n })]), goal))}
        ${row(
          t('nativeLangLabel'),
          t('translationHint'),
          `<div class="tp-dual-row"><select id="settings-lang" class="ui-lang-select" aria-label="${escapeHtml(t('nativeLangLabel'))}"></select><select id="settings-dialect" class="ui-lang-select tp-dialect-select" aria-label="Dialect"></select></div>`,
        )}
        ${row(
          t('interfaceLanguage'),
          '',
          `<select id="settings-ui-lang" class="ui-lang-select" aria-label="${escapeHtml(t('interfaceLanguage'))}">${global.FlaptapI18n.LANGUAGES.map((code) => `<option value="${code}"${code === global.FlaptapI18n.language() ? ' selected' : ''}>${LANGUAGE_NAMES[code]}</option>`).join('')}</select>`,
        )}
        ${row(t('appearance'), '', segments('theme', [['light', t('themeLight')], ['dark', t('themeDark')]], Shell.state.theme))}
        ${row(t('englishHeading'), t('englishHint'), `<label class="switch"><input type="checkbox" id="settings-english" role="switch" aria-label="${escapeHtml(t('englishHeading'))}" ${isOn ? 'checked' : ''} /><span aria-hidden="true"></span></label>`)}
        ${row(t('navAiEngines'), t('enginesHint'), `<a class="btn-secondary" href="/ai-engines" data-route-section="ai-engines">${escapeHtml(t('open'))}</a>`)}
      </div>`;
  }

  async function savePreference(change) {
    try {
      const { user, stats } = await apiFetch('/api/auth/preferences', { method: 'PATCH', body: JSON.stringify(change) });
      Shell.setUser(user, stats);
    } catch (error) {
      showToast(error.message);
    }
  }

  function bindPreferences() {
    Prefs.bindDualSelects({
      langSelect: root.querySelector('#settings-lang'),
      dialectSelect: root.querySelector('#settings-dialect'),
      isGlobal: true,
      onChange: ({ tag }) => void savePreference({ nativeLanguage: tag }),
    });
  }

  /* ---------- Storage ----------------------------------------------------- */

  const bytesOf = (lesson) => (Number(lesson.payloadBytes) || 0) + (Number(lesson.cacheInfo?.transcriptBytes) || 0);

  const SORTS = {
    recent: (a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')),
    practiced: (a, b) => Lessons.doneOf(b).done - Lessons.doneOf(a).done,
    largest: (a, b) => bytesOf(b) - bytesOf(a),
  };

  function visibleLessons() {
    const query = list.query.trim().toLowerCase();
    return Lessons.all()
      .filter((lesson) => !query || `${lesson.title} ${lesson.creator}`.toLowerCase().includes(query))
      .sort(SORTS[list.sort]);
  }

  function lessonRowHtml(lesson) {
    const { done, total } = Lessons.doneOf(lesson);
    const facts = [
      Lessons.sourceName(lesson),
      lesson.isCompleted ? t('completedLabel') : total ? t('doneOfTotal', { done, total }) : '',
      formatBytes(bytesOf(lesson)),
      formatShortDate(lesson.updatedAt || lesson.createdAt),
    ].filter(Boolean);
    return `
      <li data-lesson="${escapeHtml(lesson.id)}">
        <label class="tap-check"><input type="checkbox" data-select-lesson ${list.selected.has(lesson.id) ? 'checked' : ''} aria-label="${escapeHtml(lesson.title)}" /></label>
        <div class="storage-text"><a href="${Lessons.studioUrl(lesson)}" dir="auto">${escapeHtml(lesson.title)}</a><span>${escapeHtml(facts.join(' · '))}</span></div>
        <button type="button" class="icon-action icon-action--sm" data-delete-lesson="${escapeHtml(lesson.id)}" aria-label="${escapeHtml(t('delete'))}: ${escapeHtml(lesson.title)}" title="${escapeHtml(t('delete'))}">${icon('trash')}</button>
      </li>`;
  }

  function listHtml() {
    const lessons = visibleLessons();
    if (!Lessons.all().length) return emptyState('emptyLibraryTitle', 'emptyLibraryDesc');
    if (!lessons.length) return `<p class="list-note">${escapeHtml(t('noMatches'))}</p>`;
    return `
      <div class="bulk-bar">
        <label class="bulk-select-label"><input type="checkbox" data-select-all ${lessons.every((l) => list.selected.has(l.id)) ? 'checked' : ''} /><span>${escapeHtml(list.selected.size ? t('selectedCount', { n: list.selected.size }) : t('selectAllLabel'))}</span></label>
        ${
          list.selected.size
            ? `<div class="bulk-actions">
                <button type="button" class="btn-secondary btn-xs" data-bulk="clear_cache">${escapeHtml(t('clearCopies'))}</button>
                <button type="button" class="btn-secondary btn-xs" data-bulk="reset_progress">${escapeHtml(t('resetProgress'))}</button>
                <button type="button" class="btn-danger-ghost btn-xs" data-bulk="delete">${escapeHtml(t('delete'))}</button>
              </div>`
            : ''
        }
      </div>
      <ul class="storage-list">${lessons.slice(0, shown).map(lessonRowHtml).join('')}</ul>
      ${lessons.length > shown ? `<div class="list-more"><button type="button" class="btn-secondary" data-more>${escapeHtml(t('showMore'))}</button></div>` : ''}`;
  }

  function storageHtml() {
    const cache = usage.cacheOverview;
    const copies = [
      ['transcripts', t('cacheTranscripts'), cache.transcriptCacheCount, formatBytes(cache.transcriptCacheBytes)],
      ['coach', t('cacheCoach'), cache.aiCoachCachedCount],
      ['translations', t('cacheTranslations'), cache.totalCachedLanguagesCount],
    ];
    return `
      <section class="panel">
        <div class="section-head"><h2>${escapeHtml(t('cacheHeading'))}</h2><button type="button" class="btn-secondary btn-xs" data-clear-cache="all">${escapeHtml(t('clearAll'))}</button></div>
        <p class="list-note">${escapeHtml(t('cacheHint'))}</p>
        <ul class="amount-list">
          ${copies.map(([scope, name, count, size]) => `<li><span>${escapeHtml(name)}</span><span class="ltr-num">${Number(count) || 0}${size ? ` · ${escapeHtml(size)}` : ''}</span><button type="button" class="btn-secondary btn-xs" data-clear-cache="${scope}" aria-label="${escapeHtml(`${t('clear')}: ${name}`)}" ${Number(count) ? '' : 'disabled'}>${escapeHtml(t('clear'))}</button></li>`).join('')}
        </ul>
      </section>
      <section>
        <div class="section-head">
          <h2>${escapeHtml(t('lessonsHeading'))} <span class="section-count ltr-num">${Lessons.all().length}</span></h2>
          <div class="list-toolbar-end">
            <select class="ui-lang-select" data-sort aria-label="Sort">
              ${[['recent', 'sortRecent'], ['practiced', 'sortMostPracticed'], ['largest', 'sortLargest']].map(([value, key]) => `<option value="${value}"${value === list.sort ? ' selected' : ''}>${escapeHtml(t(key))}</option>`).join('')}
            </select>
            <label class="search-box">${icon('search')}<input type="search" data-search placeholder="${escapeHtml(t('searchPlaceholder'))}" value="${escapeHtml(list.query)}" /></label>
          </div>
        </div>
        <div data-slot="lessons">${listHtml()}</div>
      </section>`;
  }

  function renderLessons() {
    const slot = root.querySelector('[data-slot="lessons"]');
    if (slot) slot.innerHTML = listHtml();
  }

  const clearCopies = (scope) =>
    ask({
      title: `${t('clear')}: ${scope === 'all' ? t('cacheHeading') : t({ transcripts: 'cacheTranscripts', coach: 'cacheCoach', translations: 'cacheTranslations' }[scope])}`,
      message: t('cacheHint'),
      confirmLabel: t('clear'),
      done: 'Copies cleared',
      run: async () => {
        await post('/api/history/cache/clear', { scope });
        Shell.purgeClientData({ feature: 'media_hub', scope: 'cache' });
      },
    });

  const BULK = {
    clear_cache: { title: 'Clear the copies of these lessons?', message: 'Transcripts, analyses and translations are read again when you open them.', label: 'clearCopies', done: 'Copies cleared' },
    reset_progress: { title: 'Reset the progress of these lessons?', message: 'Every finished sentence of these lessons counts as new again.', label: 'resetProgress', done: 'Progress reset' },
    delete: { title: 'Delete these lessons?', message: 'Deletes the lessons with their transcripts, notes and progress. This cannot be undone.', label: 'delete', done: 'Lessons deleted' },
  };

  function runBulk(action) {
    const ids = [...list.selected];
    const { title, message, label, done } = BULK[action];
    return ask({
      title,
      message,
      detail: t('selectedCount', { n: ids.length }),
      confirmLabel: t(label),
      done,
      run: async () => {
        await post('/api/history/bulk', { ids, action });
        list.selected.clear();
        Shell.purgeClientData({ feature: 'lessons', scope: action === 'clear_cache' ? 'cache' : 'bulk', ids: action === 'delete' ? ids : [] });
      },
    });
  }

  /* ---------- Your data --------------------------------------------------- */

  function storedThings() {
    const { counts, storage } = summary;
    return [
      ['media_hub', t('navMediaHub'), counts.mediaHub],
      ['content_plus', t('navContentPlus'), counts.contentSources],
      ['street_talk', t('navDialogue'), counts.street_talk],
      ['phonetics', t('navPronunciation'), counts.phonetics],
      ['think_aloud', t('navThinkAloud'), counts.thinkAloudSessions + counts.thinkAloudCustomSpines],
      ['american_extractor', t('navExtractor'), counts.americanExtractorNotes],
      ['learning_library', t('navLearningLibrary'), counts.learningLibraryItems],
      ['vocabulary', t('navVocabulary'), counts.vocabulary],
      ['practice_logs', t('practiceData'), counts.practiceLogs],
      ['shared_sources', t('sourcesData'), counts.sharedSources + storage.mediaFilesCount, storage.mediaBytes ? formatBytes(storage.mediaBytes) : ''],
    ];
  }

  function dataHtml() {
    return `
      <div class="panel setting-list">
        ${row(t('exportHeading'), t('exportHint'), `<button type="button" class="btn-secondary" data-export>${icon('download')}<span>${escapeHtml(t('download'))}</span></button>`)}
      </div>
      <section class="panel">
        <div class="section-head"><h2>${escapeHtml(t('contentHeading'))}</h2><span class="section-count ltr-num">${escapeHtml(formatBytes(summary.storage.totalBytes))}</span></div>
        <ul class="amount-list">
          ${storedThings()
            .map(
              ([feature, name, count, size]) => `
            <li><span>${escapeHtml(name)}</span><span class="ltr-num">${Number(count) || 0}${size ? ` · ${escapeHtml(size)}` : ''}</span><button type="button" class="btn-danger-ghost btn-xs" data-purge="${feature}" data-name="${escapeHtml(name)}" aria-label="${escapeHtml(`${t('delete')}: ${name}`)}" ${Number(count) ? '' : 'disabled'}>${escapeHtml(t('delete'))}</button></li>`,
            )
            .join('')}
        </ul>
      </section>
      <section class="panel">
        <div class="section-head"><h2>${escapeHtml(t('auditHeading'))}</h2>${events.length ? `<button type="button" class="btn-secondary btn-xs" data-clear-log>${escapeHtml(t('clear'))}</button>` : ''}</div>
        ${
          events.length
            ? `<ul class="log-list">${events.map((event) => `<li><span dir="auto">${escapeHtml(event.summary || event.targetLabel)}</span><span>${escapeHtml(formatShortDate(event.createdAt))}</span></li>`).join('')}</ul>`
            : `<p class="list-note">${escapeHtml(t('emptyAuditTitle'))}</p>`
        }
      </section>
      <div class="panel setting-list is-danger">
        ${row(t('resetHeading'), t('resetHint'), `<button type="button" class="btn-danger-ghost" data-reset>${escapeHtml(t('resetBtn'))}</button>`)}
      </div>`;
  }

  const purge = (feature, name) =>
    ask({
      title: `${t('delete')}: ${name}`,
      message: 'Deletes everything saved here. This cannot be undone.',
      requirePhrase: feature === 'content_plus' || feature === 'practice_logs' ? 'DELETE' : undefined,
      done: `${name}: deleted`,
      run: async () => {
        await post('/api/lifecycle/purge/feature', { feature });
        Shell.purgeClientData({ feature, scope: 'feature' });
      },
    });

  const resetWorkspace = () =>
    ask({
      title: t('resetHeading'),
      message: t('resetHint'),
      detail: Shell.state.user.email,
      requirePhrase: 'RESET',
      checkboxes: [
        { id: 'resetPreferences', label: 'Also reset your goal, languages and studio preferences', checked: false },
        { id: 'includeAiKeys', label: 'Also remove saved AI keys', checked: false },
        { id: 'includeAuditLog', label: 'Also clear the deletion log', checked: false },
      ],
      confirmLabel: t('resetBtn'),
      done: 'Your workspace is empty again',
      run: async ({ resetPreferences, includeAiKeys, includeAuditLog }) => {
        await post('/api/lifecycle/workspace-reset', {
          confirmPhrase: 'RESET',
          resetPreferences: Boolean(resetPreferences),
          includeAiKeys: Boolean(includeAiKeys),
          includeAuditLog: Boolean(includeAuditLog),
        });
        Shell.purgeClientData({ resetAll: true, resetPreferences: Boolean(resetPreferences) });
        if (resetPreferences) Shell.setLanguage('en');
      },
    });

  async function exportData() {
    if (!Shell.requireAuth({ type: 'export_backup' })) return;
    try {
      const data = await apiFetch('/api/history/export', { method: 'GET' });
      downloadBlob(JSON.stringify(data, null, 2), `flaptap-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
    } catch (error) {
      showToast(error.message);
    }
  }

  /* ---------- Page -------------------------------------------------------- */

  function render() {
    const isGuest = !Shell.state.user;
    document.getElementById('settings-gate').hidden = !isGuest;
    choose(document.querySelectorAll('[data-settings-tab]'), (tab) => tab.dataset.settingsTab === view, 'aria-current');
    if (isGuest) root.innerHTML = '';
    else if (view === 'storage') root.innerHTML = usage ? storageHtml() : '';
    else if (view === 'data') root.innerHTML = summary ? dataHtml() : '';
    else {
      root.innerHTML = preferencesHtml();
      bindPreferences();
    }
  }

  async function load() {
    if (!Shell.state.user) return render();
    try {
      if (view === 'storage') {
        [usage] = await Promise.all([apiFetch('/api/history/usage', { method: 'GET' }), Lessons.load()]);
      } else if (view === 'data') {
        const [found, log] = await Promise.all([
          apiFetch('/api/lifecycle/summary', { method: 'GET' }),
          apiFetch('/api/lifecycle/audit?limit=50', { method: 'GET' }),
        ]);
        summary = found;
        events = log.events || [];
      }
      if (isOpen()) render();
    } catch (error) {
      if (error.status !== 401) showToast(error.message);
    }
  }

  root.addEventListener('change', (event) => {
    const { target } = event;
    if (target.id === 'settings-ui-lang') {
      Shell.setLanguage(target.value);
      void savePreference({ uiLanguage: target.value });
    } else if (target.id === 'settings-english') {
      localStorage.setItem(ENGLISH_KEY, target.checked ? 'on' : 'off');
    } else if ('sort' in target.dataset) {
      list.sort = target.value;
      renderLessons();
    } else if ('selectAll' in target.dataset) {
      visibleLessons().forEach((lesson) => (target.checked ? list.selected.add(lesson.id) : list.selected.delete(lesson.id)));
      renderLessons();
    } else if ('selectLesson' in target.dataset) {
      const { lesson } = target.closest('[data-lesson]').dataset;
      if (target.checked) list.selected.add(lesson);
      else list.selected.delete(lesson);
      renderLessons();
    }
  });

  root.addEventListener('input', (event) => {
    if (!('search' in event.target.dataset)) return;
    list.query = event.target.value;
    shown = PAGE_SIZE;
    renderLessons();
  });

  root.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const { dataset } = button;
    const choice = button.closest('[data-choice]')?.dataset.choice;
    if (choice === 'goal') {
      choose(button.parentElement.children, (b) => b === button, 'aria-checked');
      void savePreference({ dailyGoalMinutes: Number(dataset.value) });
    } else if (choice === 'theme') {
      Shell.setTheme(dataset.value);
      choose(button.parentElement.children, (b) => b === button, 'aria-checked');
    } else if (dataset.clearCache) void clearCopies(dataset.clearCache);
    else if (dataset.bulk) void runBulk(dataset.bulk);
    else if (dataset.purge) void purge(dataset.purge, dataset.name);
    else if ('more' in dataset) {
      shown += PAGE_SIZE;
      renderLessons();
    } else if ('export' in dataset) void exportData();
    else if ('reset' in dataset) void resetWorkspace();
    else if ('clearLog' in dataset) {
      void ask({
        title: `${t('clear')}: ${t('auditHeading')}`,
        message: 'Removes the list of past deletions. Your lessons and words are not touched.',
        confirmLabel: t('clear'),
        done: 'Log cleared',
        run: () => post('/api/lifecycle/audit/clear'),
      });
    }
  });

  global.addEventListener('flaptap:auth-changed', () => {
    usage = null;
    summary = null;
    list.selected.clear();
    if (isOpen()) void load();
  });
  global.addEventListener('flaptap:lessons-changed', () => {
    const ids = new Set(Lessons.all().map((lesson) => lesson.id));
    [...list.selected].filter((id) => !ids.has(id)).forEach((id) => list.selected.delete(id));
    if (isOpen() && view === 'storage') renderLessons();
  });
  ['flaptap:ui-lang-changed', 'flaptap:theme-changed', 'flaptap:languages-loaded'].forEach((name) =>
    global.addEventListener(name, () => isOpen() && render()),
  );

  Shell.feature('settings', {
    open(route) {
      view = ['storage', 'data'].includes(route.subview) ? route.subview : '';
      render();
      return load();
    },
    resume: () => exportData(),
  });
})(window);
