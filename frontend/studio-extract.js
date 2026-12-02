/* ==========================================================================
   FLAPTAP STUDIO — LEXICON WORKBENCH (studio-extract.js)
   Focused, Apple-grade paragraph-first study + All Phrases view.
   Mounted inside the Shadow workspace's lexicon drawer. The workbench never
   runs an AI extraction on open; only the explicit Analyze button starts one.
   Relies on `FlaptapStudioInsightsEngine` (studio-insights-engine.js).
   ========================================================================== */

(function (global) {
  'use strict';

  const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  const CEFR_RANK = { A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6 };
  const CEFR_PRESETS = [
    { id: 'all', label: 'All', minRank: 0 },
    { id: 'a2_plus', label: 'A2+', minRank: 2 },
    { id: 'b1_plus', label: 'B1+', minRank: 3 },
    { id: 'b2_plus', label: 'B2+', minRank: 4 },
    { id: 'c1_plus', label: 'C1+', minRank: 5 },
    { id: 'c2', label: 'C2', exact: 'C2' },
  ];

  const MACRO_GROUPS = [
    {
      id: 'all',
      label: 'All',
      categories: null,
    },
    {
      id: 'words',
      label: 'Words',
      categories: new Set(['vocabulary', 'phrasal_verb', 'collocation']),
    },
    {
      id: 'idioms',
      label: 'Idioms',
      categories: new Set([
        'idiom',
        'slang',
        'conversational_expression',
        'native_response',
        'filler',
        'interjection',
        'metaphor_figurative',
      ]),
    },
    {
      id: 'structures',
      label: 'Structures',
      categories: new Set(['pattern', 'grammar_structure', 'discourse_marker', 'key_sentence']),
    },
    {
      id: 'spoken',
      label: 'Spoken',
      categories: new Set([
        'connected_speech',
        'contraction_reduction',
        'pronunciation_phonetics',
        'word_sentence_stress',
        'linking_sound_changes',
      ]),
    },
    {
      id: 'culture',
      label: 'Culture',
      categories: new Set(['cultural_reference', 'pragmatics_context']),
    },
  ];

  const CATEGORY_LABELS = {
    pattern: 'Sentence Pattern',
    vocabulary: 'Vocabulary',
    idiom: 'Idiom',
    phrasal_verb: 'Phrasal Verb',
    collocation: 'Collocation',
    slang: 'Slang',
    conversational_expression: 'Conversational',
    grammar_structure: 'Grammar Structure',
    discourse_marker: 'Discourse Marker',
    filler: 'Filler',
    interjection: 'Interjection',
    contraction_reduction: 'Reduction',
    metaphor_figurative: 'Figurative',
    cultural_reference: 'Cultural Context',
    pragmatics_context: 'Pragmatics',
    native_response: 'Native Reaction',
    connected_speech: 'Connected Speech',
    pronunciation_phonetics: 'Pronunciation',
    word_sentence_stress: 'Stress & Rhythm',
    linking_sound_changes: 'Linking',
    key_sentence: 'Key Sentence',
  };

  const DEPTH_OPTIONS = [
    { id: 'exhaustive', label: 'Complete (All A1–C2 insights)' },
    { id: 'comprehensive', label: 'Detailed (Deep coverage)' },
    { id: 'adaptive', label: 'Balanced (Recommended)' },
    { id: 'focused', label: 'Focused (10–15 key insights)' },
    { id: 'essentials', label: 'Essentials (Top 5–8)' },
  ];

  const FOCUS_OPTIONS = [
    { id: 'balanced', label: 'Balanced (All areas)' },
    { id: 'everyday', label: 'Everyday conversation' },
    { id: 'creator', label: 'Podcasts & talks' },
    { id: 'professional', label: 'Work & technical' },
    { id: 'media', label: 'Movies & storytelling' },
  ];

  const FREQUENCY_RANK = { essential: 4, common: 3, moderate: 2, rare: 1 };

  const LEVEL_PREF_KEY = 'flaptap_extract_level_pref';
  const LANG_PREF_KEY = 'flaptap_trans_lang';
  const DEPTH_PREF_KEY = 'flaptap_extract_depth_pref';
  const VIEW_MODE_PREF_KEY = 'flaptap_insights_view_mode';
  const PARA_TRANS_PREF_KEY = 'flaptap_lexicon_para_trans';
  const EXTRACTION_PAGE_SIZE = 40;
  const PARAGRAPH_PAGE_SIZE = 16;

  const ICONS = {
    layers:
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 12 12 17 22 12"></polyline><polyline points="2 17 12 22 22 17"></polyline></svg>',
    play:
      '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>',
    pause:
      '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"></rect><rect x="14" y="4" width="4" height="16" rx="1"></rect></svg>',
    loop:
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="17 2 21 6 17 10"></polyline><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><polyline points="7 22 3 18 7 14"></polyline><path d="M21 13v2a4 4 0 0 1-4 4H3"></path></svg>',
    speaker:
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>',
    bookmark:
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"></path></svg>',
    spark:
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v4"></path><path d="M12 17v4"></path><path d="M3 12h4"></path><path d="M17 12h4"></path><path d="m6.3 6.3 2.8 2.8"></path><path d="m14.9 14.9 2.8 2.8"></path><path d="m17.7 6.3-2.8 2.8"></path><path d="m9.1 14.9-2.8 2.8"></path></svg>',
    sliders:
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line><line x1="1" y1="14" x2="7" y2="14"></line><line x1="9" y1="8" x2="15" y2="8"></line><line x1="17" y1="16" x2="23" y2="16"></line></svg>',
    translate:
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 8 6 6"></path><path d="m4 14 6-6 2-3"></path><path d="M2 5h12"></path><path d="M7 2h1"></path><path d="m22 22-5-10-5 10"></path><path d="M14 18h6"></path></svg>',
    more:
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.75"></circle><circle cx="12" cy="12" r="1.75"></circle><circle cx="19" cy="12" r="1.75"></circle></svg>',
    recall:
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.2 12s3.4-6.2 9.8-6.2S21.8 12 21.8 12s-3.4 6.2-9.8 6.2S2.2 12 2.2 12Z"></path><circle cx="12" cy="12" r="2.6"></circle></svg>',
    recallOff:
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 3 18 18"></path><path d="M10.7 6.1A11 11 0 0 1 12 6c6.4 0 9.8 6 9.8 6a17.6 17.6 0 0 1-3.3 3.7"></path><path d="M6.3 6.6A17.4 17.4 0 0 0 2.2 12s3.4 6 9.8 6a10.6 10.6 0 0 0 4.2-.85"></path><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"></path></svg>',
    chevDown:
      '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>',
    search:
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>',
    close:
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"></path></svg>',
    check:
      '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>',
    chevLeft:
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"></polyline></svg>',
    chevRight:
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline></svg>',
    eq: '<span class="stx-eq" aria-hidden="true"><span></span><span></span><span></span></span>',
  };

  function bridge() {
    return global.FlaptapStudioBridge || null;
  }

  function engine() {
    return global.FlaptapStudioInsightsEngine || null;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatTs(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hrs > 0) {
      return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${mins}:${String(secs).padStart(2, '0')}`;
  }

  function loadStoredLevelPref() {
    try {
      const raw = localStorage.getItem(LEVEL_PREF_KEY);
      if (!raw) return { preset: 'all', customLevels: [] };
      const parsed = JSON.parse(raw);
      return {
        preset: typeof parsed.preset === 'string' ? parsed.preset : 'all',
        customLevels: Array.isArray(parsed.customLevels) ? parsed.customLevels : [],
      };
    } catch {
      return { preset: 'all', customLevels: [] };
    }
  }

  function saveStoredLevelPref(preset, customLevels) {
    try {
      localStorage.setItem(LEVEL_PREF_KEY, JSON.stringify({ preset, customLevels }));
    } catch {}
  }

  function loadStoredLang() {
    if (global.FlaptapTranslationPrefs) {
      return global.FlaptapTranslationPrefs.resolve('studio_insights').tag;
    }
    try {
      const val = localStorage.getItem(LANG_PREF_KEY);
      return val && val !== 'none' ? val : 'ar-eg';
    } catch {
      return 'ar-eg';
    }
  }

  function loadStoredDepth() {
    try {
      return localStorage.getItem(DEPTH_PREF_KEY) || 'exhaustive';
    } catch {
      return 'exhaustive';
    }
  }

  function loadStoredViewMode() {
    try {
      const val = localStorage.getItem(VIEW_MODE_PREF_KEY);
      return val === 'extraction' ? 'extraction' : 'paragraph';
    } catch {
      return 'paragraph';
    }
  }

  function saveStoredViewMode(mode) {
    try {
      localStorage.setItem(VIEW_MODE_PREF_KEY, mode === 'extraction' ? 'extraction' : 'paragraph');
    } catch {}
  }

  function loadStoredParaTrans() {
    try {
      const val = localStorage.getItem(PARA_TRANS_PREF_KEY);
      // Paragraph translation is an opt-in AI layer. It must never fire on open.
      return val === '1';
    } catch {
      return false;
    }
  }

  function saveStoredParaTrans(enabled) {
    try {
      localStorage.setItem(PARA_TRANS_PREF_KEY, enabled ? '1' : '0');
    } catch {}
  }

  const state = {
    lessonId: '',
    loadedLessonId: '',
    loading: false,
    note: null,
    guides: [],
    streaming: false,
    streamStage: '',
    streamError: '',
    streamPreview: [],
    abortController: null,
    settingsOpen: false,
    filtersOpen: false,
    moreMenuOpen: false,
    langMenuOpen: false,
    prosodyTipsOpen: false,
    prosodyLoading: false,
    prosodyError: '',
    effectiveNote: null,
    languages: null,
    aiSelector: null,
    // Options for analysis
    configLanguage: loadStoredLang(),
    configDepth: loadStoredDepth(),
    configFocus: 'balanced',
    configForce: false,
    // View mode ('paragraph' | 'extraction')
    viewMode: loadStoredViewMode(),
    // Filters
    levelPreset: loadStoredLevelPref().preset,
    customLevels: loadStoredLevelPref().customLevels,
    macroGroup: 'all',
    category: 'all',
    posFilter: 'all',
    registerFilter: 'all',
    statusFilter: 'all',
    sortBy: 'appearance',
    search: '',
    page: 1,
    pendingFocusIndex: null,
    // Paragraph view state
    activeItemByPara: new Map(),
    lastParagraphs: [],
    syncActiveParaId: null,
    syncActiveSentIdx: null,
    // Paragraph contextual translations
    showParaTranslations: loadStoredParaTrans(),
    hiddenParaTransIds: new Set(),
    shownParaTransIds: new Set(),
    revealedParaTransIds: new Set(),
    translatingParaIds: new Set(),
    autoTransAttempted: new Set(),
    // Study helpers
    recallMode: false,
    revealedIndices: new Set(),
    autoSync: true,
    activeLoopKey: '',
    unsubscribeTick: null,
    outsideClickBound: false,
    prefsListenerBound: false,
  };

  function getContainer() {
    return document.getElementById('mode-panel-extract');
  }

  function isRtlLanguage(code) {
    if (global.FlaptapTranslationPrefs) {
      return global.FlaptapTranslationPrefs.parseTag(code).rtl;
    }
    const c = String(code || '').toLowerCase().split(/[-_:]/)[0];
    if (Array.isArray(state.languages)) {
      const found = state.languages.find((l) => l.code === c);
      if (found) return Boolean(found.rtl);
    }
    return c === 'ar' || c === 'he' || c === 'fa' || c === 'ur';
  }

  function resolveTranslationMeta(note) {
    const tp = global.FlaptapTranslationPrefs;
    if (tp) {
      const resolved = tp.resolve('studio_insights');
      if (resolved.code !== 'none') return resolved;
      return { ...tp.parseTag(tp.getGlobalTag()), isLocal: false };
    }
    const noteLang = String(note?.targetLanguage || '').trim().toLowerCase();
    const raw =
      (noteLang && noteLang !== 'none' && noteLang !== 'en' && noteLang) ||
      String(bridge()?.getTranslationLanguage?.('studio_insights') || '').trim().toLowerCase() ||
      String(state.configLanguage || '').trim().toLowerCase() ||
      'ar-eg';
    return {
      tag: raw,
      code: raw.split(/[-_:]/)[0],
      shortLabel: raw.toUpperCase(),
      rtl: isRtlLanguage(raw),
      isLocal: false,
    };
  }

  function resolveTranslationLang(note) {
    return resolveTranslationMeta(note).tag;
  }

  function getEffectiveNote(lesson = bridge()?.getItem?.()) {
    const coach = bridge()?.getCoachAnalysis?.() || null;
    const baseNote = state.note;
    const baseItems = Array.isArray(baseNote?.items) ? baseNote.items : [];
    const eng = engine();
    const mergedItems = eng?.mergeProsodyIntoInsightsItems
      ? eng.mergeProsodyIntoInsightsItems(baseItems, coach, lesson)
      : baseItems;

    if (!baseNote && mergedItems.length === 0) {
      return null;
    }

    return {
      ...(baseNote || {}),
      id: baseNote?.id || '',
      title: baseNote?.title || lesson?.title || 'Lesson Lexicon',
      targetLanguage: baseNote?.targetLanguage || state.configLanguage || 'ar',
      items: mergedItems,
      completionProgress: baseNote?.completionProgress || { items: [] },
      _isCoachFallback: !baseNote,
    };
  }

  function completedSetForNote(note) {
    const raw = note?.completionProgress?.items;
    const doneSet = new Set(Array.isArray(raw) ? raw.map((n) => Number(n)) : []);
    const b = bridge();
    const items = Array.isArray(note?.items) ? note.items : [];
    const bySubj = new Map();
    for (const it of items) {
      if (it._coachSubject && typeof it._coachIndex === 'number') {
        if (!bySubj.has(it._coachSubject)) {
          bySubj.set(
            it._coachSubject,
            new Set(b?.getCoachCompletedSet?.(it._coachSubject) || []),
          );
        }
        if (bySubj.get(it._coachSubject).has(it._coachIndex)) {
          doneSet.add(Number(it.index));
        }
      }
    }
    return doneSet;
  }

  function highlightVerbatimTerm(sentence, term, surface) {
    const clean = String(sentence || '');
    if (!clean) return '';
    const candidates = [surface, term]
      .map((v) => String(v || '').trim())
      .filter((v) => v.length >= 2);
    for (const target of candidates) {
      const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(${escaped})`, 'i');
      if (re.test(clean)) {
        const parts = clean.split(re);
        return parts
          .map((part, i) => (i % 2 === 1 ? `<mark>${escapeHtml(part)}</mark>` : escapeHtml(part)))
          .join('');
      }
    }
    return escapeHtml(clean);
  }

  function itemMatchesCefr(item, presetId = state.levelPreset, customLevels = state.customLevels) {
    const cefr = String(item?.cefr || '').trim().toUpperCase();
    if (Array.isArray(customLevels) && customLevels.length > 0) {
      return customLevels.includes(cefr);
    }
    if (!presetId || presetId === 'all') return true;
    const preset = CEFR_PRESETS.find((p) => p.id === presetId);
    if (!preset) return true;
    if (preset.exact) return cefr === preset.exact;
    if (preset.minRank > 0) {
      const r = CEFR_RANK[cefr];
      return r ? r >= preset.minRank : true;
    }
    return true;
  }

  function getFilteredItems(ignoreCefr = false) {
    const note = state.effectiveNote || state.note;
    const items = Array.isArray(note?.items) ? note.items : [];
    const doneSet = completedSetForNote(note);
    const query = state.search.trim().toLowerCase();
    const macro = MACRO_GROUPS.find((g) => g.id === state.macroGroup);

    const filtered = items.filter((item) => {
      if (!ignoreCefr && !itemMatchesCefr(item)) return false;
      if (macro?.categories && !macro.categories.has(item.category)) return false;
      if (state.category !== 'all' && item.category !== state.category) return false;
      if (state.posFilter !== 'all' && String(item.partOfSpeech || '').toLowerCase() !== state.posFilter) {
        return false;
      }
      if (state.registerFilter !== 'all' && String(item.register || '').toLowerCase() !== state.registerFilter) {
        return false;
      }
      if (state.statusFilter === 'remaining' && doneSet.has(Number(item.index))) return false;
      if (state.statusFilter === 'studied' && !doneSet.has(Number(item.index))) return false;
      if (query) {
        const haystack = [
          item.term,
          item.surface,
          item.meaning,
          item.localizedMeaning,
          item.contextSentence,
          item.contextTranslation,
          item.usageNote,
          item.spokenNote,
          item.example,
          item.partOfSpeech,
        ]
          .filter(Boolean)
          .join('\n')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });

    const sorted = filtered.slice();
    if (state.sortBy === 'hardest') {
      sorted.sort((a, b) => (CEFR_RANK[b.cefr] || 0) - (CEFR_RANK[a.cefr] || 0) || a.index - b.index);
    } else if (state.sortBy === 'easiest') {
      sorted.sort((a, b) => (CEFR_RANK[a.cefr] || 99) - (CEFR_RANK[b.cefr] || 99) || a.index - b.index);
    } else if (state.sortBy === 'importance') {
      sorted.sort(
        (a, b) =>
          (FREQUENCY_RANK[String(b.frequency || '').toLowerCase()] || 0) -
            (FREQUENCY_RANK[String(a.frequency || '').toLowerCase()] || 0) ||
          (CEFR_RANK[b.cefr] || 0) - (CEFR_RANK[a.cefr] || 0) ||
          a.index - b.index,
      );
    } else {
      sorted.sort((a, b) => Number(a.index) - Number(b.index));
    }
    return sorted;
  }

  function hasAnyActiveFilters() {
    return (
      state.levelPreset !== 'all' ||
      state.customLevels.length > 0 ||
      state.macroGroup !== 'all' ||
      state.category !== 'all' ||
      state.posFilter !== 'all' ||
      state.registerFilter !== 'all' ||
      state.statusFilter !== 'all' ||
      state.search.trim().length > 0
    );
  }

  async function ensureLanguages() {
    if (global.FlaptapTranslationPrefs) {
      state.languages = await global.FlaptapTranslationPrefs.ensureCatalog((url, opts) =>
        bridge()?.apiFetch?.(url, opts),
      );
      return state.languages;
    }
    if (Array.isArray(state.languages)) return state.languages;
    try {
      const res = await bridge()?.apiFetch?.('/api/languages', { method: 'GET' });
      if (Array.isArray(res?.languages) && res.languages.length > 0) {
        state.languages = res.languages;
        return state.languages;
      }
    } catch {}
    state.languages = [
      { code: 'ar', name: 'Arabic', native: 'العربية', rtl: true },
      { code: 'en', name: 'English', native: 'English', rtl: false },
      { code: 'es', name: 'Spanish', native: 'Español', rtl: false },
      { code: 'fr', name: 'French', native: 'Français', rtl: false },
      { code: 'de', name: 'German', native: 'Deutsch', rtl: false },
      { code: 'tr', name: 'Turkish', native: 'Türkçe', rtl: false },
    ];
    return state.languages;
  }

  function mountAiSelector() {
    const mount = document.getElementById('stx-ai-selector-mount');
    if (!mount || !global.FlaptapAiSelector) return;
    if (state.aiSelector && mount.children.length > 0) return;
    state.aiSelector = global.FlaptapAiSelector.create({
      container: mount,
      idPrefix: 'stx-aisel',
      persistenceKey: 'media_hub_studio',
      title: 'AI Model',
      compact: true,
      showRunButton: false,
      hideMetaChips: true,
      preferredModels: ['gemini-4-argon', 'gpt-5.6-luna', 'gpt-6-luna'],
      preferredVariants: ['high', 'medium'],
      recommendedModel: 'gemini-4-argon',
      fetcher: (url, opts) => bridge()?.apiFetch?.(url, opts),
    });
    state.aiSelector.init();
  }

  function resolveSelectedAiOptions() {
    const sel = state.aiSelector?.getSelection?.();
    if (sel && (sel.keyId || sel.model)) {
      return {
        keyId: sel.keyId || undefined,
        model: sel.model || undefined,
        variant: sel.variant || undefined,
      };
    }
    try {
      const raw =
        localStorage.getItem('flaptap_aisel_media_hub_studio') ||
        localStorage.getItem('flaptap_aisel_media_hub_extract');
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          keyId: parsed.keyId || undefined,
          model: parsed.model || undefined,
          variant: parsed.variant || undefined,
        };
      }
    } catch {}
    return {};
  }

  async function fetchExtractionForLesson(lessonId, { forceRender = false } = {}) {
    if (!lessonId || state.loading) return;
    state.loading = true;
    state.streamError = '';
    if (forceRender) render();

    try {
      const [res] = await Promise.all([
        bridge()?.apiFetch?.(`/api/tracks/media-hub/${encodeURIComponent(lessonId)}/extraction`, {
          method: 'GET',
        }),
        ensureLanguages(),
        bridge()?.loadSavedVocabularyTerms?.(),
      ]);
      if (state.lessonId !== lessonId) return;
      state.loadedLessonId = lessonId;
      state.note = res?.data || null;
      state.guides = Array.isArray(res?.guides) ? res.guides : [];
      state.settingsOpen = false;
      state.activeItemByPara.clear();
      const eff = getEffectiveNote(bridge()?.getItem?.());
      bridge()?.setExtractBadge?.(getEffectiveNote(bridge()?.getItem?.())?.items?.length || 0);
    } catch (err) {
      state.streamError = err?.message || 'Could not load study insights.';
    } finally {
      state.loading = false;
      render();
      bridge()?.onExtractionItemsChanged?.();
    }
  }

  async function loadSpecificGuide(noteId) {
    if (!noteId) return;
    try {
      const res = await bridge()?.apiFetch?.(
        `/api/american-extractor/notes/${encodeURIComponent(noteId)}`,
        { method: 'GET' },
      );
      if (res?.data) {
        state.note = res.data;
        state.page = 1;
        state.revealedIndices.clear();
        state.activeItemByPara.clear();
        bridge()?.setExtractBadge?.(getEffectiveNote(bridge()?.getItem?.())?.items?.length || 0);
        render();
      }
    } catch (err) {
      bridge()?.showToast?.(err?.message || 'Could not open selected guide.');
    }
  }

  async function startExtractionStream({ force = false } = {}) {
    const lesson = bridge()?.getItem?.();
    if (!lesson?.id || state.streaming) return;
    if (!Array.isArray(lesson.sentences) || lesson.sentences.length === 0) {
      bridge()?.showToast?.('Load a transcript first before analyzing insights.');
      return;
    }

    state.abortController?.abort();
    const ac = new AbortController();
    state.abortController = ac;
    state.streaming = true;
    state.streamError = '';
    state.streamStage = 'Preparing transcript for analysis...';
    state.streamPreview = [];
    render();

    const aiOpts = resolveSelectedAiOptions();
    const effectiveLang = resolveTranslationLang(state.note);
    const body = {
      language: effectiveLang || state.configLanguage || 'ar-eg',
      depth: state.configDepth || 'exhaustive',
      level: 'all',
      focus: state.configFocus || 'balanced',
      studyGoal: 'full',
      order: 'appearance',
      categories: ['all'],
      force: Boolean(force || state.configForce),
      ...aiOpts,
    };

    try {
      const response = await fetch(
        `/api/tracks/media-hub/${encodeURIComponent(lesson.id)}/extract/stream`,
        {
          method: 'POST',
          headers: bridge()?.apiHeaders?.({ 'Content-Type': 'application/json' }) || {
            'Content-Type': 'application/json',
          },
          credentials: 'same-origin',
          body: JSON.stringify(body),
          signal: ac.signal,
        },
      );

      if (!response.ok) {
        const errPayload = await response.json().catch(() => ({}));
        throw new Error(errPayload.message || `Could not complete analysis (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const chunk of events) {
          let eventName = 'message';
          let dataLine = '';
          for (const line of chunk.split('\n')) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
          }
          if (!dataLine) continue;
          let payload;
          try {
            payload = JSON.parse(dataLine);
          } catch {
            continue;
          }

          if (eventName === 'stage') {
            state.streamStage = payload.message || payload.stage || 'Analyzing...';
            updateStreamDom();
          } else if (eventName === 'item_preview') {
            if (payload.item && state.streamPreview.length < 40) {
              state.streamPreview.push(payload.item);
              updateStreamDom();
            }
          } else if (eventName === 'complete') {
            state.note = payload.data || state.note;
            state.settingsOpen = false;
            state.page = 1;
            state.revealedIndices.clear();
            state.activeItemByPara.clear();
            bridge()?.setExtractBadge?.(getEffectiveNote(bridge()?.getItem?.())?.items?.length || 0);
            if (state.note?.id && !state.guides.some((g) => g.id === state.note.id)) {
              state.guides.unshift({
                id: state.note.id,
                title: state.note.title,
                itemCount: state.note.items?.length || 0,
                depth: state.note.depth,
                targetLanguage: state.note.targetLanguage,
              });
            }
            bridge()?.showToast?.(`Ready — ${state.note?.items?.length || 0} insights prepared`);
          } else if (eventName === 'error') {
            throw new Error(payload.message || 'Analysis interrupted.');
          }
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError') {
        state.streamStage = 'Analysis cancelled.';
        bridge()?.showToast?.('Analysis cancelled');
      } else {
        state.streamError = err?.message || 'Could not complete analysis.';
        bridge()?.showToast?.(state.streamError);
      }
    } finally {
      state.streaming = false;
      state.abortController = null;
      render();
      bridge()?.onExtractionItemsChanged?.();
    }
  }

  function updateStreamDom() {
    const stageEl = document.getElementById('stx-stream-stage');
    if (stageEl) stageEl.textContent = state.streamStage;
    const strip = document.getElementById('stx-stream-preview');
    if (strip) {
      strip.innerHTML = state.streamPreview
        .slice(-14)
        .map(
          (item) => `<span class="stx-preview-chip">
            <strong>${escapeHtml(item.term || '')}</strong>
            ${item.cefr ? `<span class="stx-badge stx-badge--cefr-${escapeHtml(item.cefr)}">${escapeHtml(item.cefr)}</span>` : ''}
          </span>`,
        )
        .join('');
    }
  }

  /* --- Contextual Paragraph Translation Helpers --------------------------- */

  function getParagraphTranslationData(para, langCode) {
    const baseLang = String(langCode || '').toLowerCase().split(/[-_:]/)[0];
    if (!para || !langCode || baseLang === 'en' || baseLang === 'none') {
      return { hasContent: false, html: '', text: '', complete: false, rtl: false };
    }
    const rtl = isRtlLanguage(langCode);
    const sIndices = Array.isArray(para.sentenceIndices)
      ? para.sentenceIndices.map(Number).filter((n) => Number.isFinite(n) && n > 0)
      : [];

    if (sIndices.length > 0 && bridge()?.getSentenceTranslation) {
      const parts = [];
      for (const sIdx of sIndices) {
        const html = bridge().getSentenceTranslation(sIdx, langCode);
        if (html && String(html).trim()) {
          parts.push(String(html).trim());
        }
      }
      if (parts.length > 0) {
        return {
          hasContent: true,
          html: parts.join(' '),
          text: '',
          complete: parts.length >= sIndices.length,
          rtl,
        };
      }
    }

    const noteLangTag = global.FlaptapTranslationPrefs
      ? global.FlaptapTranslationPrefs.parseTag(state.note?.targetLanguage || '').tag
      : String(state.note?.targetLanguage || '').toLowerCase();
    const reqLangTag = global.FlaptapTranslationPrefs
      ? global.FlaptapTranslationPrefs.parseTag(langCode).tag
      : String(langCode || '').toLowerCase();
    const canUseNoteFallback = !noteLangTag || noteLangTag === reqLangTag;

    if (canUseNoteFallback) {
      const seen = new Set();
      const fallbackLines = [];
      for (const it of para.items || []) {
        const tr = String(it.contextTranslation || '').trim();
        if (tr && !seen.has(tr)) {
          seen.add(tr);
          fallbackLines.push(tr);
        }
      }
      if (fallbackLines.length > 0) {
        return {
          hasContent: true,
          html: '',
          text: fallbackLines.join(' '),
          complete: sIndices.length <= 1,
          rtl,
        };
      }
    }

    return { hasContent: false, html: '', text: '', complete: false, rtl };
  }

  function isParaTranslationVisible(para, data) {
    if (!para) return false;
    if (state.hiddenParaTransIds.has(para.id)) return false;
    const isRequested = state.showParaTranslations || state.shownParaTransIds.has(para.id);
    if (!isRequested) return false;
    return state.translatingParaIds.has(para.id) || Boolean(data?.hasContent);
  }

  function renderParagraphTranslationHtml(para, langCode) {
    if (!para || !langCode || langCode === 'en' || langCode === 'none') return '';
    const isTranslating = state.translatingParaIds.has(para.id);
    const data = getParagraphTranslationData(para, langCode);

    if (state.hiddenParaTransIds.has(para.id)) return '';
    if (!state.showParaTranslations && !state.shownParaTransIds.has(para.id)) return '';

    if (isTranslating && !data.hasContent) {
      return '<div class="stx-thought-translation is-loading">Translating paragraph...</div>';
    }

    if (!data.hasContent) return '';

    const isMasked = state.recallMode && !state.revealedParaTransIds.has(para.id);
    const innerHtml = data.html ? data.html : escapeHtml(data.text);

    return `<div class="stx-thought-translation${isMasked ? ' is-masked' : ''}" dir="${
      data.rtl ? 'rtl' : 'ltr'
    }" data-stx-reveal-para="${escapeHtml(para.id)}">${innerHtml}</div>`;
  }

  function refreshParagraphTranslationDom(para, langCode) {
    const thoughtEl = document.querySelector(
      `#mode-panel-extract .stx-thought[data-stx-para-id="${CSS.escape(para.id)}"]`,
    );
    if (!thoughtEl) return;

    const slot = thoughtEl.querySelector(`[data-stx-trans-slot="${CSS.escape(para.id)}"]`);
    if (slot) {
      slot.innerHTML = renderParagraphTranslationHtml(para, langCode);
      slot.querySelectorAll('[data-stx-reveal-para]').forEach((el) => {
        el.addEventListener('click', () => {
          if (!el.classList.contains('is-masked')) return;
          state.revealedParaTransIds.add(el.getAttribute('data-stx-reveal-para'));
          el.classList.remove('is-masked');
        });
      });
    }

    const btn = thoughtEl.querySelector(`[data-stx-trans-para="${CSS.escape(para.id)}"]`);
    if (btn) {
      const data = getParagraphTranslationData(para, langCode);
      const vis = isParaTranslationVisible(para, data);
      btn.classList.toggle('is-active', vis);
      btn.setAttribute('aria-pressed', vis ? 'true' : 'false');
      btn.title = vis ? 'Hide paragraph translation' : 'Translate paragraph';
    }
  }

  async function translateParagraphOnDemand(para) {
    if (!para) return;
    const note = state.effectiveNote || state.note;
    const langCode = resolveTranslationLang(note);
    if (!langCode || langCode === 'en' || langCode === 'none') return;

    const data = getParagraphTranslationData(para, langCode);
    const currentlyVisible = isParaTranslationVisible(para, data);

    if (currentlyVisible && data.hasContent) {
      state.hiddenParaTransIds.add(para.id);
      state.shownParaTransIds.delete(para.id);
      refreshParagraphTranslationDom(para, langCode);
      return;
    }

    state.hiddenParaTransIds.delete(para.id);
    state.shownParaTransIds.add(para.id);

    if (data.hasContent && data.complete) {
      refreshParagraphTranslationDom(para, langCode);
      return;
    }

    if (!para.sentenceIndices?.length || !bridge()?.translateSentenceIndices) {
      refreshParagraphTranslationDom(para, langCode);
      return;
    }

    state.translatingParaIds.add(para.id);
    refreshParagraphTranslationDom(para, langCode);

    try {
      await bridge().translateSentenceIndices(para.sentenceIndices, langCode);
    } catch (err) {
      bridge()?.showToast?.(err?.message || 'Could not translate this paragraph.');
    } finally {
      state.translatingParaIds.delete(para.id);
      refreshParagraphTranslationDom(para, langCode);
    }
  }

  async function ensureVisibleParagraphTranslations(pageParagraphs, note) {
    if (!state.showParaTranslations || !Array.isArray(pageParagraphs) || pageParagraphs.length === 0) return;
    const lessonId = bridge()?.getItem?.()?.id || state.lessonId;
    if (!lessonId || !bridge()?.translateSentenceIndices) return;
    const langCode = resolveTranslationLang(note);
    if (!langCode || langCode === 'en' || langCode === 'none') return;

    const targets = [];
    const missingSet = new Set();

    for (const para of pageParagraphs) {
      if (state.hiddenParaTransIds.has(para.id)) continue;
      if (!Array.isArray(para.sentenceIndices) || para.sentenceIndices.length === 0) continue;
      const data = getParagraphTranslationData(para, langCode);
      if (data.complete) continue;
      const attemptKey = `${lessonId}:${langCode}:${para.id}`;
      if (state.autoTransAttempted.has(attemptKey)) continue;

      let paraNeedsAny = false;
      for (const sIdx of para.sentenceIndices) {
        if (!bridge()?.getSentenceTranslation?.(sIdx, langCode)) {
          if (missingSet.size < 40) {
            missingSet.add(sIdx);
            paraNeedsAny = true;
          }
        }
      }
      if (paraNeedsAny) {
        state.autoTransAttempted.add(attemptKey);
        state.translatingParaIds.add(para.id);
        targets.push(para);
        refreshParagraphTranslationDom(para, langCode);
      }
    }

    if (missingSet.size === 0) return;

    try {
      await bridge().translateSentenceIndices(Array.from(missingSet), langCode);
    } catch {
      // Quietly degrade in background mode; explicit click surfaces errors
    } finally {
      for (const para of targets) {
        state.translatingParaIds.delete(para.id);
        refreshParagraphTranslationDom(para, langCode);
      }
    }
  }

  /* --- Playback Controls -------------------------------------------------- */

  function stopLoopOrPlayback() {
    state.activeLoopKey = '';
    bridge()?.pausePlayback?.();
    syncPlaybackDomState();
  }

  function playItemClip(item, { exact = false, loop = false } = {}) {
    const b = bridge();
    if (!b || !item) return;
    const lesson = b.getItem?.();
    const sentIdx = Number(item.sentenceIndex) || null;
    const fallbackSent = sentIdx
      ? (lesson?.sentences || []).find((s) => Number(s.index) === sentIdx)
      : null;

    const s =
      exact && typeof item.phraseStartSec === 'number'
        ? item.phraseStartSec
        : typeof item.startSec === 'number'
          ? item.startSec
          : fallbackSent?.startSec;
    const e =
      exact && typeof item.phraseEndSec === 'number'
        ? item.phraseEndSec
        : typeof item.endSec === 'number'
          ? item.endSec
          : fallbackSent?.endSec;

    const rangeKey = `stx-${exact ? 'exact' : loop ? 'loop' : 'clip'}-${item.index}`;
    const currentPlayback = b.getPlaybackState?.();

    if (currentPlayback?.isPlaying && currentPlayback?.activeRange?.rangeKey === rangeKey) {
      stopLoopOrPlayback();
      return;
    }

    if (typeof s === 'number' && typeof e === 'number' && e > s && currentPlayback?.hasMedia) {
      state.activeLoopKey = loop ? rangeKey : '';
      b.playRange(s, e, {
        label: item.term,
        rangeKey,
        sentIndex: sentIdx || undefined,
        loop,
      });
      syncPlaybackDomState();
      return;
    }

    if (sentIdx && currentPlayback?.hasMedia) {
      state.activeLoopKey = '';
      b.playSentence(sentIdx, { forceMode: 'once' });
      syncPlaybackDomState();
      return;
    }

    speakEnglishText(item.surface || item.term || item.contextSentence || '');
  }

  function playThoughtClip(para) {
    const b = bridge();
    if (!b || !para) return;
    const currentPlayback = b.getPlaybackState?.();
    const rangeKey = `stx-para-${para.id}`;

    if (currentPlayback?.isPlaying && currentPlayback?.activeRange?.rangeKey === rangeKey) {
      stopLoopOrPlayback();
      return;
    }

    if (
      typeof para.startSec === 'number' &&
      typeof para.endSec === 'number' &&
      para.endSec > para.startSec &&
      currentPlayback?.hasMedia
    ) {
      state.activeLoopKey = '';
      b.playRange(para.startSec, para.endSec, {
        label: `Paragraph ${para.index}`,
        rangeKey,
        sentIndex: para.sentenceIndices?.[0] || undefined,
        loop: false,
      });
      syncPlaybackDomState();
      return;
    }

    if (para.sentenceIndices?.[0] && currentPlayback?.hasMedia) {
      b.playSentence(para.sentenceIndices[0], { forceMode: 'once' });
      syncPlaybackDomState();
      return;
    }

    speakEnglishText(para.text || '');
  }

  function speakEnglishText(text) {
    const clean = String(text || '').trim();
    if (!clean || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = 'en-US';
      utter.rate = 0.94;
      window.speechSynthesis.speak(utter);
    } catch {}
  }

  function syncPlaybackDomState() {
    const pb = bridge()?.getPlaybackState?.();
    const playingKey = pb?.isPlaying ? pb?.activeRange?.rangeKey || '' : '';

    document.querySelectorAll('#mode-panel-extract [data-stx-idx]').forEach((container) => {
      const idx = container.getAttribute('data-stx-idx');
      if (!idx) return;
      const playKey = `stx-clip-${idx}`;
      const exactKey = `stx-exact-${idx}`;
      const loopKey = `stx-loop-${idx}`;
      if (container.classList.contains('stx-card')) {
        container.classList.toggle('is-looping', Boolean(playingKey && playingKey === loopKey));
      }

      const playBtn = container.querySelector('[data-stx-action="play"]');
      if (playBtn) {
        const act = playingKey === playKey || playingKey === exactKey;
        playBtn.classList.toggle('is-active', act);
        playBtn.setAttribute('aria-pressed', act ? 'true' : 'false');
      }
      const loopBtn = container.querySelector('[data-stx-action="loop"]');
      if (loopBtn) {
        const act = playingKey === loopKey;
        loopBtn.classList.toggle('is-active', act);
        loopBtn.setAttribute('aria-pressed', act ? 'true' : 'false');
      }
    });

    document.querySelectorAll('#mode-panel-extract [data-stx-play-para]').forEach((btn) => {
      const paraId = btn.getAttribute('data-stx-play-para');
      const act = Boolean(playingKey && playingKey === `stx-para-${paraId}`);
      btn.classList.toggle('is-playing', act);
      btn.setAttribute('aria-pressed', act ? 'true' : 'false');
      const iconHost = btn.querySelector('[data-stx-play-icon]');
      if (iconHost) {
        iconHost.innerHTML = act ? ICONS.pause : ICONS.play;
      }
      const thoughtEl = btn.closest('.stx-thought');
      if (thoughtEl) thoughtEl.classList.toggle('is-playing-thought', act);
    });
  }

  function clearLivePlaybackSync(panel) {
    if (state.syncActiveParaId === null && state.syncActiveSentIdx === null) return;
    state.syncActiveParaId = null;
    state.syncActiveSentIdx = null;
    if (!panel) return;
    panel.querySelectorAll('.stx-thought').forEach((el) => {
      el.classList.remove('is-sync-active', 'has-playing-sent');
    });
    panel.querySelectorAll('.stx-sent.is-playing-sent').forEach((el) => {
      el.classList.remove('is-playing-sent');
    });
    panel.querySelectorAll('.stx-card.is-sync-active').forEach((el) => {
      el.classList.remove('is-sync-active');
    });
  }

  function handlePlaybackTick(tick) {
    syncPlaybackDomState();
    const panel = getContainer();
    if (!panel || panel.style.display === 'none') return;

    if (!state.autoSync || !state.note || !tick?.isPlaying) {
      clearLivePlaybackSync(panel);
      return;
    }

    const cur = Number(tick.currentTime || 0);

    if (state.viewMode === 'paragraph') {
      const paraMatch = (state.lastParagraphs || []).find(
        (p) =>
          typeof p.startSec === 'number' &&
          typeof p.endSec === 'number' &&
          cur >= p.startSec - 0.15 &&
          cur <= p.endSec + 0.25,
      );
      const nextParaId = paraMatch ? paraMatch.id : null;
      const sentMatch =
        paraMatch && Array.isArray(paraMatch.sentences)
          ? paraMatch.sentences.find(
              (s) =>
                typeof s.startSec === 'number' &&
                typeof s.endSec === 'number' &&
                cur >= s.startSec - 0.12 &&
                cur <= s.endSec + 0.18,
            )
          : null;
      const nextSentIdx = sentMatch ? Number(sentMatch.index) : null;

      if (nextParaId !== state.syncActiveParaId || nextSentIdx !== state.syncActiveSentIdx) {
        state.syncActiveParaId = nextParaId;
        state.syncActiveSentIdx = nextSentIdx;
        panel.querySelectorAll('.stx-thought').forEach((el) => {
          const isMatch = nextParaId !== null && el.getAttribute('data-stx-para-id') === nextParaId;
          el.classList.toggle('is-sync-active', isMatch);
          el.classList.toggle('has-playing-sent', isMatch && nextSentIdx !== null);
        });
        panel.querySelectorAll('.stx-sent').forEach((sentEl) => {
          const sentIdx = Number(sentEl.getAttribute('data-stx-sent'));
          const inActivePara =
            nextParaId !== null &&
            sentEl.closest('.stx-thought')?.getAttribute('data-stx-para-id') === nextParaId;
          sentEl.classList.toggle(
            'is-playing-sent',
            Boolean(inActivePara && nextSentIdx !== null && sentIdx === nextSentIdx),
          );
        });
      }
      return;
    }

    const activeNote = state.effectiveNote || state.note;
    const items = Array.isArray(activeNote?.items) ? activeNote.items : [];
    const match =
      items.find(
        (it) =>
          typeof it.phraseStartSec === 'number' &&
          typeof it.phraseEndSec === 'number' &&
          cur >= it.phraseStartSec - 0.1 &&
          cur <= it.phraseEndSec + 0.15,
      ) ||
      items.find(
        (it) =>
          typeof it.startSec === 'number' &&
          typeof it.endSec === 'number' &&
          cur >= it.startSec &&
          cur <= it.endSec,
      );

    const nextIdx = match ? Number(match.index) : null;
    if (nextIdx === state.syncActiveSentIdx) return;
    state.syncActiveSentIdx = nextIdx;
    panel.querySelectorAll('.stx-card').forEach((card) => {
      const isMatch = nextIdx !== null && Number(card.getAttribute('data-stx-idx')) === nextIdx;
      card.classList.toggle('is-sync-active', isMatch);
    });
  }

  /* --- Study Progress & Vault --------------------------------------------- */

  /**
   * The workbench re-renders on every completion toggle, which replaces the
   * check node. Replay the tactile tick + a single green wash on the freshly
   * rendered card so the interaction still feels physical.
   */
  function animateCompletionFeedback(idx, completed) {
    const panel = document.getElementById('mode-panel-extract');
    if (!panel) return;
    requestAnimationFrame(() => {
      const btn = panel.querySelector(`[data-stx-check="${idx}"]`);
      if (btn) global.FlaptapCheck?.animate?.(btn, completed);
      const host = btn?.closest('.stx-card') || btn?.closest('.stx-thought');
      if (host) {
        const flashClass = completed ? 'is-flash-complete' : 'is-flash-unchecked';
        host.classList.remove('is-flash-complete', 'is-flash-unchecked');
        void host.offsetWidth;
        host.classList.add(flashClass);
        setTimeout(() => host.classList.remove(flashClass), 640);
        const count = host.querySelector('.stx-thought-count');
        if (count) {
          count.classList.remove('is-bumped');
          void count.offsetWidth;
          count.classList.add('is-bumped');
          setTimeout(() => count.classList.remove('is-bumped'), 520);
        }
      }
      const progress = panel.querySelector('.stx-progress-wrap');
      if (progress) {
        progress.classList.remove('is-bumped');
        void progress.offsetWidth;
        progress.classList.add('is-bumped');
        setTimeout(() => progress.classList.remove('is-bumped'), 540);
      }
    });
  }

  async function toggleItemStudied(itemIndex) {
    const idx = Number(itemIndex);
    const activeNote = state.effectiveNote || state.note;
    const matchedItem = (activeNote?.items || []).find((it) => Number(it.index) === idx);
    if (matchedItem && matchedItem._coachSubject && typeof matchedItem._coachIndex === 'number') {
      bridge()?.toggleCoachCompletion?.(matchedItem._coachSubject, matchedItem._coachIndex);
      render();
      return;
    }

    const note = state.note;
    if (!note?.id) return;
    const doneSet = completedSetForNote(note);
    const nextCompleted = !doneSet.has(idx);
    if (nextCompleted) doneSet.add(idx);
    else doneSet.delete(idx);

    const nextItems = Array.from(doneSet).sort((a, b) => a - b);
    const prevItems = Array.isArray(note.completionProgress?.items)
      ? note.completionProgress.items.slice()
      : [];
    note.completionProgress = { items: nextItems };
    render();
    animateCompletionFeedback(idx, nextCompleted);

    try {
      const res = await bridge()?.apiFetch?.(
        `/api/american-extractor/notes/${encodeURIComponent(note.id)}/items/${idx}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ completed: nextCompleted }),
        },
      );
      if (res?.completionProgress) {
        note.completionProgress = res.completionProgress;
        const serverItems = Array.isArray(res.completionProgress.items)
          ? res.completionProgress.items.map(Number).sort((a, b) => a - b)
          : nextItems;
        const differs =
          serverItems.length !== nextItems.length ||
          serverItems.some((value, i) => value !== nextItems[i]);
        if (differs) render();
      }
    } catch (err) {
      note.completionProgress = { items: prevItems };
      bridge()?.showToast?.(err?.message || 'Could not update study progress.');
      render();
    }
  }

  async function saveExtractItemToVocab(item) {
    if (!item || !bridge()?.saveVocabulary) return;
    await bridge().saveVocabulary({
      term: item.term,
      ipa: item.ipa || '',
      partOfSpeech: item.partOfSpeech || item.register || '',
      definition: item.meaning || '',
      generalTranslation: item.generalMeaning || '',
      translation: item.localizedMeaning || '',
      contextSentence: item.contextSentence || '',
      sentenceIndex: item.sentenceIndex || undefined,
      timestampSec: item.phraseStartSec ?? item.startSec ?? 0,
    });
    render();
  }

  function exportFilteredItems(format) {
    const note = state.effectiveNote || state.note;
    if (!note) return;
    const items = getFilteredItems();
    const baseName =
      String(note.title || 'media-hub-insights')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'media-hub-insights';

    let content = '';
    let mime = 'text/plain;charset=utf-8';
    if (format === 'json') {
      content = JSON.stringify({ title: note.title, exportedAt: new Date().toISOString(), items }, null, 2);
      mime = 'application/json;charset=utf-8';
    } else if (format === 'csv') {
      const escCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const header = ['Index', 'Term', 'CEFR', 'Category', 'IPA', 'Meaning', 'Translation', 'Timestamp', 'Context', 'Example'];
      const rows = items.map((it) => [
        it.index,
        it.term,
        it.cefr || '',
        CATEGORY_LABELS[it.category] || it.category || '',
        it.ipa || '',
        it.meaning || '',
        it.localizedMeaning || '',
        typeof it.startSec === 'number' ? formatTs(it.startSec) : '',
        it.contextSentence || '',
        it.example || '',
      ]);
      content = [header, ...rows].map((r) => r.map(escCsv).join(',')).join('\n');
      mime = 'text/csv;charset=utf-8';
    } else {
      content = [
        `# ${note.title || 'Lesson Lexicon'}`,
        note.summary ? `\n${note.summary}\n` : '',
        `Exported ${items.length} filtered insights.\n`,
        ...items.map((it) => {
          const ts = typeof it.startSec === 'number' ? ` [${formatTs(it.startSec)}]` : '';
          const meta = [it.cefr, CATEGORY_LABELS[it.category] || it.category].filter(Boolean).join(' · ');
          return [
            `### ${it.index}. ${it.term}${ts}`,
            meta ? `*${meta}*${it.ipa ? ` · ${it.ipa}` : ''}` : '',
            it.localizedMeaning ? `- **Translation:** ${it.localizedMeaning}` : '',
            it.meaning ? `- **Meaning:** ${it.meaning}` : '',
            it.contextSentence ? `- **In context:** "${it.contextSentence}"` : '',
            it.usageNote ? `- **Usage:** ${it.usageNote}` : '',
            it.example ? `- **Example:** ${it.example}` : '',
            '',
          ]
            .filter(Boolean)
            .join('\n');
        }),
      ].join('\n');
      mime = 'text/markdown;charset=utf-8';
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${baseName}.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    state.moreMenuOpen = false;
    render();
    bridge()?.showToast?.(`Exported ${items.length} insights`);
  }

  /* --- Renderers ---------------------------------------------------------- */

  function renderLaunchpadHtml(lesson) {
    const sentenceCount = lesson?.sentences?.length || 0;
    const hasNote = Boolean(state.note);
    const langOptions = (state.languages || [])
      .map(
        (l) =>
          `<option value="${escapeHtml(l.code)}"${l.code === state.configLanguage ? ' selected' : ''}>${escapeHtml(
            l.name,
          )}${l.native && l.native !== l.name ? ` (${escapeHtml(l.native)})` : ''}</option>`,
      )
      .join('');
    const depthOptions = DEPTH_OPTIONS.map(
      (d) => `<option value="${d.id}"${d.id === state.configDepth ? ' selected' : ''}>${escapeHtml(d.label)}</option>`,
    ).join('');
    const focusOptions = FOCUS_OPTIONS.map(
      (f) => `<option value="${f.id}"${f.id === state.configFocus ? ' selected' : ''}>${escapeHtml(f.label)}</option>`,
    ).join('');

    return `
      <section class="stx-card-shell">
        <div class="stx-launch-head">
          <div>
            <span class="stx-launch-kicker">${ICONS.layers} Lexicon</span>
            <h3 class="stx-launch-title">${
              hasNote ? 'Update Lexicon' : 'Unlock the Lesson Lexicon'
            }</h3>
            <p class="stx-launch-desc">
              Explore each paragraph with inline highlights for idioms, phrasal verbs, sentence structures,
              spoken reductions, and vocabulary across A1–C2 (${sentenceCount} sentences ready).
            </p>
          </div>
        </div>

        <div class="stx-launch-actions">
          <button type="button" class="stx-btn-primary" id="stx-run-exhaustive-btn" ${
            sentenceCount === 0 || state.streaming ? 'disabled' : ''
          }>
            ${ICONS.layers}
            <span>${hasNote ? 'Refresh Lexicon' : 'Analyze Full Lesson'}</span>
          </button>
          <button type="button" class="stx-btn-secondary" id="stx-toggle-settings-btn" aria-expanded="${
            state.settingsOpen ? 'true' : 'false'
          }">
            ${ICONS.sliders}
            <span>${hasNote ? 'Hide Options' : 'Options'}</span>
          </button>
        </div>

        ${state.streamError ? `<p class="stx-error-note">${escapeHtml(state.streamError)}</p>` : ''}

        <div class="stx-settings-drawer" id="stx-settings-drawer"${state.settingsOpen ? '' : ' hidden'}>
          <div class="stx-settings-grid">
            <div class="stx-field">
              <label for="stx-lang-select">Translation Language</label>
              <div class="tp-dual-row">
                <select class="stx-select" id="stx-lang-select">${langOptions}</select>
                <select class="stx-select tp-dialect-select" id="stx-dialect-select" aria-label="Dialect"></select>
              </div>
            </div>
            <div class="stx-field">
              <label for="stx-depth-select">Coverage</label>
              <select class="stx-select" id="stx-depth-select">${depthOptions}</select>
            </div>
            <div class="stx-field">
              <label for="stx-focus-select">Focus</label>
              <select class="stx-select" id="stx-focus-select">${focusOptions}</select>
            </div>
          </div>
          <div class="stx-ai-mount-wrap">
            <div id="stx-ai-selector-mount"></div>
          </div>
          <label class="stx-checkbox-row">
            <input type="checkbox" id="stx-force-check"${state.configForce ? ' checked' : ''} />
            <span>Generate a fresh analysis from scratch</span>
          </label>
        </div>
      </section>
    `;
  }

  function renderStreamingHtml() {
    return `
      <section class="stx-card-shell stx-stream-box">
        <div class="stx-stream-head">
          <div class="stx-stream-status">
            <span class="stx-spinner" aria-hidden="true"></span>
            <span id="stx-stream-stage">${escapeHtml(state.streamStage || 'Analyzing lesson insights...')}</span>
          </div>
          <button type="button" class="stx-btn-secondary" id="stx-cancel-stream-btn">Cancel</button>
        </div>
        <div class="stx-preview-strip" id="stx-stream-preview"></div>
      </section>
    `;
  }

  function renderInspectorHtml(para, item, doneSet, rtl, hasMedia) {
    if (!para || !item) return '';

    const idx = Number(item.index);
    const completed = doneSet.has(idx);
    const saved = Boolean(bridge()?.isTermSaved?.(item.term));
    const isMasked = state.recallMode && !state.revealedIndices.has(idx);
    const cefr = String(item.cefr || '').trim().toUpperCase();
    const eng = engine();
    const groupId = eng ? eng.getMacroGroupId(item.category) : 'words';
    const catLabel = CATEGORY_LABELS[item.category] || item.category || 'Phrase';

    const posInPara = para.items.findIndex((it) => Number(it.index) === idx);
    const totalInPara = para.items.length;

    const hasExactWindow =
      hasMedia &&
      typeof item.phraseStartSec === 'number' &&
      typeof item.phraseEndSec === 'number' &&
      item.phraseEndSec > item.phraseStartSec;
    const hasSentenceWindow =
      hasMedia &&
      ((typeof item.startSec === 'number' && typeof item.endSec === 'number' && item.endSec > item.startSec) ||
        Boolean(item.sentenceIndex));

    const checkBtn = global.FlaptapCheck?.buttonHtml
      ? global.FlaptapCheck.buttonHtml({
          checked: completed,
          className: 'stx-check-btn',
          attrs: `data-stx-check="${idx}"`,
          label: completed ? 'Studied' : 'Mark studied',
        })
      : `<button type="button" class="item-check-btn${completed ? ' is-checked' : ''}" data-stx-check="${idx}" aria-pressed="${
          completed ? 'true' : 'false'
        }">${completed ? 'Done' : 'Study'}</button>`;

    const detailBlocks = [];
    if (item.usageNote) {
      detailBlocks.push(
        `<div class="stx-ins-detail"><span class="stx-ins-detail-label">How Natives Use It</span><p>${escapeHtml(
          item.usageNote,
        )}</p></div>`,
      );
    }
    if (item.spokenNote) {
      detailBlocks.push(
        `<div class="stx-ins-detail"><span class="stx-ins-detail-label">Pronunciation</span><p>${escapeHtml(
          item.spokenNote,
        )}</p></div>`,
      );
    }
    if (item.example) {
      detailBlocks.push(
        `<div class="stx-ins-detail"><span class="stx-ins-detail-label">Example</span><p class="stx-ins-example-en">${escapeHtml(
          item.example,
        )}</p>${
          item.exampleTranslation
            ? `<p class="stx-ins-example-tr${isMasked ? ' is-masked-inline' : ''}" data-stx-reveal="${idx}"><bdi dir="${
                rtl ? 'rtl' : 'auto'
              }">${escapeHtml(item.exampleTranslation)}</bdi></p>`
            : ''
        }</div>`,
      );
    }

    return `
      <div class="stx-inspector is-entering" data-group="${escapeHtml(groupId)}" data-stx-idx="${idx}">
        <div class="stx-inspector-head">
          <div class="stx-inspector-title-wrap">
            ${checkBtn}
            <div class="stx-term-stack">
              <div class="stx-inspector-term-row">
                <h4 class="stx-inspector-term">${escapeHtml(item.term)}</h4>
                ${
                  item.surface && item.surface.toLowerCase() !== String(item.term || '').toLowerCase()
                    ? `<span class="stx-surface">as “${escapeHtml(item.surface)}”</span>`
                    : ''
                }
                ${item.ipa ? `<span class="stx-ipa">${escapeHtml(item.ipa)}</span>` : ''}
              </div>
              ${
                item.localizedMeaning
                  ? `<div class="stx-term-translation${isMasked ? ' is-masked-inline' : ''}" data-stx-reveal="${idx}"><bdi dir="${
                      rtl ? 'rtl' : 'auto'
                    }">${escapeHtml(item.localizedMeaning)}</bdi></div>`
                  : ''
              }
              ${
                item.meaning
                  ? `<div class="stx-meaning-inline${isMasked ? ' is-masked-inline' : ''}" data-stx-reveal="${idx}">${escapeHtml(
                      item.meaning,
                    )}</div>`
                  : ''
              }
            </div>
          </div>

          <div class="stx-inspector-meta">
            ${cefr ? `<span class="stx-badge stx-badge--cefr-${escapeHtml(cefr)}">${escapeHtml(cefr)}</span>` : ''}
            <span class="stx-badge stx-badge--cat"><span class="stx-dot stx-dot--${escapeHtml(
              groupId,
            )}" aria-hidden="true"></span><span>${escapeHtml(catLabel)}</span></span>
            <button type="button" class="stx-inspector-close" data-stx-close-inspector="${escapeHtml(
              para.id,
            )}" aria-label="Close phrase details" title="Close">${ICONS.close}</button>
          </div>
        </div>

        ${
          detailBlocks.length > 0
            ? `<div class="stx-ins-details-grid" data-cols="${detailBlocks.length}">${detailBlocks.join('')}</div>`
            : ''
        }

        <div class="stx-inspector-foot">
          <div class="stx-actions">
            ${
              hasExactWindow
                ? `<button type="button" class="stx-act-btn stx-act-btn--play" data-stx-action="exact" data-stx-idx="${idx}" title="Play exact phrase audio">${ICONS.play}<span>Play</span></button>`
                : hasSentenceWindow
                  ? `<button type="button" class="stx-act-btn stx-act-btn--play" data-stx-action="play" data-stx-idx="${idx}" title="Play containing sentence">${ICONS.play}<span>Play</span></button>`
                  : ''
            }
            ${
              hasSentenceWindow
                ? `<button type="button" class="stx-act-btn stx-act-btn--loop" data-stx-action="loop" data-stx-idx="${idx}" title="Loop for practice">${ICONS.loop}<span>Loop</span></button>`
                : ''
            }
            <button type="button" class="stx-act-btn" data-stx-action="speak" data-stx-idx="${idx}" title="Hear clear pronunciation">${ICONS.speaker}<span>Speak</span></button>
            <button type="button" class="stx-act-btn stx-act-btn--saved${saved ? ' is-active' : ''}" data-stx-action="save" data-stx-idx="${idx}" title="Save to Vocabulary">${ICONS.bookmark}<span>${
              saved ? 'Saved' : 'Save'
            }</span></button>
            <button type="button" class="stx-act-btn" data-stx-action="ask" data-stx-idx="${idx}" title="Ask AI about this phrase">${ICONS.spark}<span>Ask AI</span></button>
          </div>

          ${
            totalInPara > 1
              ? `<div class="stx-stepper" role="group" aria-label="Step through paragraph phrases">
                  <button type="button" class="stx-step-btn" data-stx-step-para="${escapeHtml(
                    para.id,
                  )}" data-stx-step-dir="-1" aria-label="Previous phrase" title="Previous">${ICONS.chevLeft}</button>
                  <span class="stx-step-count ltr-num">${posInPara + 1} / ${totalInPara}</span>
                  <button type="button" class="stx-step-btn" data-stx-step-para="${escapeHtml(
                    para.id,
                  )}" data-stx-step-dir="1" aria-label="Next phrase" title="Next">${ICONS.chevRight}</button>
                </div>`
              : ''
          }
        </div>
      </div>
    `;
  }

  function renderSegmentsHtml(segments, para, activeIdx, doneSet) {
    const tokenize = global.FlaptapWordLookup?.tokenizeClickableWords;
    const sentIdx = para?.sentenceIndices?.[0] || undefined;

    return segments
      .map((seg) => {
        if (seg.type !== 'highlight' || !seg.item) {
          const escaped = escapeHtml(seg.text);
          return tokenize
            ? tokenize(escaped, { contextSentence: para?.text || '', sentenceIndex: sentIdx })
            : escaped;
        }
        const item = seg.item;
        const idx = Number(item.index);
        const isActive = activeIdx !== null && Number(activeIdx) === idx;
        const isDone = doneSet.has(idx);
        const cefr = String(item.cefr || '').trim().toUpperCase();
        const catLabel = CATEGORY_LABELS[item.category] || item.category || 'Phrase';
        const tip = [catLabel, cefr, item.localizedMeaning || ''].filter(Boolean).join(' · ');

        return `<button type="button" class="stx-hl stx-hl--${escapeHtml(seg.groupId)}${
          isActive ? ' is-active' : ''
        }${isDone ? ' is-studied' : ''}" data-stx-para="${escapeHtml(
          para.id,
        )}" data-stx-hl="${idx}" aria-pressed="${isActive ? 'true' : 'false'}" title="${escapeHtml(
          tip,
        )}">${escapeHtml(seg.text)}</button>`;
      })
      .join('');
  }

  function renderParagraphProseHtml(para, activeIdx, doneSet) {
    const segments = para?.highlights?.segments || [];
    const eng = engine();

    if (segments.length === 0) {
      const tokenize = global.FlaptapWordLookup?.tokenizeClickableWords;
      const sentIdx = para?.sentenceIndices?.[0] || undefined;
      const escaped = escapeHtml(para?.text || '');
      return tokenize ? tokenize(escaped, { contextSentence: para?.text || '', sentenceIndex: sentIdx }) : escaped;
    }

    const groups = eng?.groupSegmentsBySentence
      ? eng.groupSegmentsBySentence(para.text, segments, para.sentences)
      : [{ sentenceIndex: para.sentenceIndices?.[0] ?? null, segments }];

    return groups
      .map((grp) => {
        const inner = renderSegmentsHtml(grp.segments, para, activeIdx, doneSet);
        if (grp.sentenceIndex !== null && grp.sentenceIndex !== undefined) {
          const isPlayingSent =
            state.syncActiveParaId === para.id &&
            state.syncActiveSentIdx !== null &&
            Number(grp.sentenceIndex) === Number(state.syncActiveSentIdx);
          return `<span class="stx-sent${isPlayingSent ? ' is-playing-sent' : ''}" data-stx-sent="${escapeHtml(
            grp.sentenceIndex,
          )}">${inner}</span>`;
        }
        return inner;
      })
      .join('');
  }

  function renderThoughtBlockHtml(para, doneSet, rtl, hasMedia, langCode) {
    const eng = engine();
    const stats = eng ? eng.computeParagraphStats(para, doneSet) : null;

    const activeIdx = state.activeItemByPara.has(para.id) ? state.activeItemByPara.get(para.id) : null;
    const activeItem =
      activeIdx !== null ? para.items.find((it) => Number(it.index) === Number(activeIdx)) || null : null;

    const hasRange =
      hasMedia &&
      ((typeof para.startSec === 'number' && typeof para.endSec === 'number' && para.endSec > para.startSec) ||
        (para.sentenceIndices && para.sentenceIndices.length > 0));

    const timeText = typeof para.startSec === 'number' ? formatTs(para.startSec) : '';

    const extraItems = para.highlights?.extraItems || [];
    const extraHtml =
      extraItems.length > 0
        ? `<div class="stx-extra-pills">
            ${extraItems
              .map((it) => {
                const idx = Number(it.index);
                const gid = eng ? eng.getMacroGroupId(it.category) : 'words';
                const isAct = activeIdx !== null && Number(activeIdx) === idx;
                const isDone = doneSet.has(idx);
                return `<button type="button" class="stx-hl-chip stx-hl-chip--${escapeHtml(gid)}${
                  isAct ? ' is-active' : ''
                }${isDone ? ' is-studied' : ''}" data-stx-para="${escapeHtml(
                  para.id,
                )}" data-stx-hl="${idx}" aria-pressed="${isAct ? 'true' : 'false'}">
                  <span class="stx-dot stx-dot--${escapeHtml(gid)}" aria-hidden="true"></span>
                  <span>${escapeHtml(it.surface || it.term)}</span>
                </button>`;
              })
              .join('')}
          </div>`
        : '';

    const isSyncActive = state.syncActiveParaId === para.id;
    const hasPlayingSent = isSyncActive && state.syncActiveSentIdx !== null;
    const doneTier = stats?.isComplete ? 'is-complete' : Number(stats?.studiedInsights) > 0 ? 'is-partial' : '';
    const transData = getParagraphTranslationData(para, langCode);
    const transVisible = isParaTranslationVisible(para, transData);
    const canTranslatePara =
      Boolean(langCode && langCode !== 'en' && langCode !== 'none') &&
      ((para.sentenceIndices && para.sentenceIndices.length > 0) || transData.hasContent);

    return `
      <article class="stx-thought${doneTier ? ` ${doneTier}` : ''}${
        isSyncActive ? ' is-sync-active' : ''
      }${hasPlayingSent ? ' has-playing-sent' : ''}" data-stx-para-id="${escapeHtml(para.id)}">
        <header class="stx-thought-head">
          <div class="stx-thought-id-row">
            ${
              hasRange || timeText
                ? `<button type="button" class="stx-thought-play-btn" data-stx-play-para="${escapeHtml(
                    para.id,
                  )}" aria-pressed="false" title="Play paragraph">
                    <span data-stx-play-icon>${ICONS.play}</span>
                    ${ICONS.eq}
                    <span>${timeText || 'Play'}</span>
                  </button>`
                : ''
            }
            ${para.speaker ? `<span class="stx-speaker-tag">${escapeHtml(para.speaker)}</span>` : ''}
          </div>

          <div class="stx-thought-head-right">
            ${
              canTranslatePara
                ? `<button type="button" class="stx-para-trans-btn${
                    transVisible ? ' is-active' : ''
                  }" data-stx-trans-para="${escapeHtml(para.id)}" aria-pressed="${
                    transVisible ? 'true' : 'false'
                  }" title="${transVisible ? 'Hide paragraph translation' : 'Translate paragraph'}">
                    ${ICONS.translate}
                  </button>`
                : ''
            }
            ${
              stats
                ? `<span class="stx-thought-count${doneTier ? ` ${doneTier}` : ''} ltr-num" title="${stats.studiedInsights} of ${
                    stats.totalInsights
                  } studied">${stats.isComplete ? ICONS.check : ''}<span>${stats.studiedInsights}/${
                    stats.totalInsights
                  }</span></span>`
                : ''
            }
          </div>
        </header>

        <div class="stx-thought-prose" dir="ltr">
          ${renderParagraphProseHtml(para, activeIdx, doneSet)}
        </div>

        <div class="stx-thought-translation-slot" data-stx-trans-slot="${escapeHtml(para.id)}">
          ${renderParagraphTranslationHtml(para, langCode)}
        </div>

        ${extraHtml}

        <div class="stx-inspector-slot" data-stx-inspector-slot="${escapeHtml(para.id)}">
          ${renderInspectorHtml(para, activeItem, doneSet, rtl, hasMedia)}
        </div>
      </article>
    `;
  }

  function renderWorkbenchHtml(note, lesson) {
    const items = Array.isArray(note.items) ? note.items : [];
    const doneSet = completedSetForNote(note);
    const totalCount = items.length;
    const studiedCount = items.filter((it) => doneSet.has(Number(it.index))).length;
    const pct = totalCount > 0 ? Math.round((studiedCount / totalCount) * 100) : 0;

    const presetCounts = new Map(
      CEFR_PRESETS.map((p) => [p.id, items.filter((it) => itemMatchesCefr(it, p.id, [])).length]),
    );
    const exactCounts = new Map(
      CEFR_LEVELS.map((lv) => [lv, items.filter((it) => String(it.cefr || '').toUpperCase() === lv).length]),
    );

    const cefrFiltered = items.filter((it) => itemMatchesCefr(it));
    const macroCounts = new Map(
      MACRO_GROUPS.map((g) => [
        g.id,
        g.categories ? cefrFiltered.filter((it) => g.categories.has(it.category)).length : cefrFiltered.length,
      ]),
    );

    const activeMacro = MACRO_GROUPS.find((g) => g.id === state.macroGroup);
    const macroItems = activeMacro?.categories
      ? cefrFiltered.filter((it) => activeMacro.categories.has(it.category))
      : cefrFiltered;
    const catCounts = new Map();
    for (const it of macroItems) {
      catCounts.set(it.category, (catCounts.get(it.category) || 0) + 1);
    }

    const posValues = Array.from(
      new Set(items.map((it) => String(it.partOfSpeech || '').trim().toLowerCase()).filter(Boolean)),
    ).sort();
    const regValues = Array.from(
      new Set(items.map((it) => String(it.register || '').trim().toLowerCase()).filter(Boolean)),
    ).sort();

    const filtered = getFilteredItems();
    const eng = engine();
    const allParagraphs = eng ? eng.buildThoughtParagraphs(lesson, filtered, items) : [];
    state.lastParagraphs = allParagraphs;

    const isParagraphMode = state.viewMode === 'paragraph';
    const pageSize = isParagraphMode ? PARAGRAPH_PAGE_SIZE : EXTRACTION_PAGE_SIZE;
    const activeTotal = isParagraphMode ? allParagraphs.length : filtered.length;
    const totalPages = Math.max(1, Math.ceil(activeTotal / pageSize));
    if (state.page > totalPages) state.page = totalPages;
    const startIdx = (state.page - 1) * pageSize;

    const pageParagraphs = isParagraphMode ? allParagraphs.slice(startIdx, startIdx + pageSize) : [];
    const pageItems = !isParagraphMode ? filtered.slice(startIdx, startIdx + pageSize) : [];

    // Select first phrase of first visible paragraph on initial render
    if (isParagraphMode && pageParagraphs.length > 0) {
      const hasAnyVisibleSelection = pageParagraphs.some((p) => state.activeItemByPara.has(p.id));
      if (!hasAnyVisibleSelection && pageParagraphs[0].items.length > 0) {
        state.activeItemByPara.set(pageParagraphs[0].id, Number(pageParagraphs[0].items[0].index));
      }
    }

    const pb = bridge()?.getPlaybackState?.();
    const hasMedia = Boolean(pb?.hasMedia);
    const transMeta = resolveTranslationMeta(note);
    const langCode = transMeta.tag;
    const rtl = Boolean(transMeta.rtl);

    const guideSelectHtml =
      state.guides.length > 1
        ? `<select class="stx-select" id="stx-guide-select" aria-label="Saved study guide">
            ${state.guides
              .map((g) => {
                const langLabel = g.targetLanguage ? String(g.targetLanguage).toUpperCase() : 'Guide';
                return `<option value="${escapeHtml(g.id)}"${g.id === note.id ? ' selected' : ''}>${escapeHtml(
                  `${langLabel} · ${g.itemCount || 0} insights`,
                )}</option>`;
              })
              .join('')}
          </select>`
        : '';

    const coach = bridge()?.getCoachAnalysis?.();
    const focusTips = Array.isArray(coach?.overview?.focusTips) ? coach.overview.focusTips.filter(Boolean) : [];
    const prosodyBannerHtml = coach
      ? `<div class="stx-prosody-strip">
          <div class="stx-prosody-head">
            <div class="stx-prosody-main">
              <span class="stx-prosody-pill">${escapeHtml(coach.overview?.cefrLevel || 'B2')} · ${escapeHtml(
                coach.overview?.speakerStyle || 'Speaking Style',
              )}</span>
              <span class="stx-prosody-text">${escapeHtml(coach.overview?.summary || '')}</span>
            </div>
            <div class="stx-prosody-actions">
              ${
                focusTips.length > 0
                  ? `<button type="button" class="stx-mini-btn${state.prosodyTipsOpen ? ' is-active' : ''}" id="stx-prosody-tips-btn" aria-expanded="${
                      state.prosodyTipsOpen ? 'true' : 'false'
                    }">Tips (${focusTips.length})</button>`
                  : ''
              }
              <button type="button" class="stx-mini-btn" id="stx-refresh-prosody-btn" ${
                state.prosodyLoading ? 'disabled' : ''
              }>${state.prosodyLoading ? 'Analyzing...' : 'Refresh'}</button>
            </div>
          </div>
          ${
            focusTips.length > 0 && state.prosodyTipsOpen
              ? `<ul class="stx-prosody-tips">${focusTips.map((tip) => `<li>${escapeHtml(tip)}</li>`).join('')}</ul>`
              : ''
          }
          ${state.prosodyError ? `<p class="stx-error-note" style="margin:0;">${escapeHtml(state.prosodyError)}</p>` : ''}
        </div>`
      : '';

    const coachFallbackBarHtml = note._isCoachFallback
      ? `<div class="stx-fallback-bar">
          <span>Showing key speaking highlights. Analyze the full lesson for complete paragraph coverage.</span>
          <button type="button" class="stx-btn-primary" id="stx-run-fallback-extract-btn" style="height:30px;font-size:0.76rem;padding:0 12px;">
            ${ICONS.layers}<span>Analyze Full Lesson</span>
          </button>
        </div>`
      : '';

    const secondaryFilterCount =
      (state.levelPreset !== 'all' ? 1 : 0) +
      (state.customLevels.length > 0 ? 1 : 0) +
      (catCounts.size > 1 && state.category !== 'all' ? 1 : 0) +
      (state.posFilter !== 'all' ? 1 : 0) +
      (state.registerFilter !== 'all' ? 1 : 0) +
      (state.statusFilter !== 'all' ? 1 : 0) +
      (state.sortBy !== 'appearance' ? 1 : 0);
    const hasNonSearchFilters =
      state.levelPreset !== 'all' ||
      state.customLevels.length > 0 ||
      state.macroGroup !== 'all' ||
      state.category !== 'all' ||
      state.posFilter !== 'all' ||
      state.registerFilter !== 'all' ||
      state.statusFilter !== 'all';

    const bodyHtml = isParagraphMode
      ? pageParagraphs.length === 0
        ? renderZeroMatchHtml()
        : `<div class="stx-thoughts-list">${pageParagraphs
            .map((para) => renderThoughtBlockHtml(para, doneSet, rtl, hasMedia, langCode))
            .join('')}</div>`
      : pageItems.length === 0
        ? renderZeroMatchHtml()
        : `<div class="stx-items-list">${pageItems
            .map((it) => renderItemCardHtml(it, note, doneSet, rtl, hasMedia))
            .join('')}</div>`;

    return `
      ${coachFallbackBarHtml}
      ${prosodyBannerHtml}
      <div class="stx-dock" role="region" aria-label="Lexicon controls">
        <div class="stx-dock-top">
          <div class="stx-dock-lead">
            <div class="stx-view-switch" role="tablist" aria-label="Lexicon view">
              <button type="button" class="stx-view-tab${isParagraphMode ? ' is-active' : ''}" data-stx-view="paragraph" role="tab" aria-selected="${
                isParagraphMode ? 'true' : 'false'
              }" title="Paragraphs — complete thoughts">
                <span class="stx-view-label">Paragraphs</span>
                <span class="stx-view-count ltr-num">${allParagraphs.length}</span>
              </button>
              <button type="button" class="stx-view-tab${!isParagraphMode ? ' is-active' : ''}" data-stx-view="extraction" role="tab" aria-selected="${
                !isParagraphMode ? 'true' : 'false'
              }" title="All Phrases — every insight">
                <span class="stx-view-label">All Phrases</span>
                <span class="stx-view-count ltr-num">${filtered.length}</span>
              </button>
            </div>

            <div class="stx-progress-wrap" title="Study progress: ${studiedCount} of ${totalCount} studied">
              <span class="stx-progress-track" aria-hidden="true">
                <span class="stx-progress-fill" style="width:${pct}%"></span>
              </span>
              <span class="stx-progress-label ltr-num">${studiedCount}/${totalCount}</span>
            </div>
          </div>

          <div class="stx-dock-actions">
            <div class="stx-tool-cluster" role="group" aria-label="Lexicon tools">
              ${
                !coach
                  ? `<button type="button" class="stx-mini-btn" id="stx-load-prosody-btn" ${
                      state.prosodyLoading ? 'disabled' : ''
                    } aria-label="Analyze speaking style" title="Analyze speaking style">
                      ${state.prosodyLoading ? '<span class="stx-spinner"></span>' : `${ICONS.spark}<span class="stx-btn-label">Style</span>`}
                    </button>`
                  : ''
              }
              <div class="stx-more-wrap" id="stx-lang-wrap">
                <button type="button" class="stx-mini-btn stx-lang-chip${
                  transMeta.isLocal ? ' is-local' : ''
                }${state.langMenuOpen ? ' is-active' : ''}" id="stx-lang-toggle-btn" aria-expanded="${
                  state.langMenuOpen ? 'true' : 'false'
                }" aria-label="Translations, language and dialect" title="Translations, language and dialect">
                  ${transMeta.isLocal ? '<span class="stx-local-dot" aria-hidden="true"></span>' : ''}
                  ${ICONS.translate}
                  <span class="stx-btn-label ltr-num">${escapeHtml(
                    String(transMeta.code || langCode || 'en').toUpperCase(),
                  )}</span>
                  ${ICONS.chevDown}
                </button>
                <div class="stx-export-menu stx-lang-popover" id="stx-lang-popover"${
                  state.langMenuOpen ? '' : ' hidden'
                }>
                  <div class="stx-lang-pop-head">
                    <span class="stx-group-label">Language &amp; Display</span>
                    <button type="button" class="tp-reset-btn tp-reset-btn--inline" id="stx-ins-lang-reset-btn" ${
                      transMeta.isLocal ? '' : 'hidden'
                    } title="Revert to global translation language">Global</button>
                  </div>
                  ${
                    isParagraphMode && transMeta.code !== 'en' && transMeta.code !== 'none'
                      ? `<button type="button" class="stx-export-item stx-menu-toggle" id="stx-para-trans-toggle" aria-pressed="${
                          state.showParaTranslations ? 'true' : 'false'
                        }">
                          <span>Show Translations</span>
                          <span class="stx-menu-state">${state.showParaTranslations ? 'On' : 'Off'}</span>
                        </button>
                        <div class="stx-menu-divider" aria-hidden="true"></div>`
                      : ''
                  }
                  <div class="stx-lang-pop-fields">
                    <select class="stx-select" id="stx-ins-lang-select" aria-label="Lexicon translation language"></select>
                    <select class="stx-select" id="stx-ins-dialect-select" aria-label="Lexicon translation dialect"></select>
                  </div>
                </div>
              </div>
              <span class="stx-tool-sep" aria-hidden="true"></span>
              <button type="button" class="stx-mini-btn${state.recallMode ? ' is-active' : ''}" id="stx-recall-btn" aria-pressed="${
                state.recallMode ? 'true' : 'false'
              }" aria-label="Recall mode" title="Recall mode — hide translations until tapped">${
                state.recallMode ? ICONS.recallOff : ICONS.recall
              }<span class="stx-btn-label">Recall</span></button>
              <button type="button" class="stx-mini-btn${state.filtersOpen || secondaryFilterCount > 0 ? ' is-active' : ''}" id="stx-filters-toggle-btn" aria-expanded="${
                state.filtersOpen ? 'true' : 'false'
              }" aria-label="Filters and sorting" title="Filters and sorting">
                ${ICONS.sliders}
                <span class="stx-btn-label">Filters</span>
                ${
                  secondaryFilterCount > 0
                    ? `<span class="stx-btn-badge ltr-num">${secondaryFilterCount}</span>`
                    : ''
                }
              </button>
              <span class="stx-tool-sep" aria-hidden="true"></span>
              <div class="stx-more-wrap" id="stx-more-wrap">
                <button type="button" class="stx-mini-btn stx-mini-btn--icon${
                  state.moreMenuOpen ? ' is-active' : ''
                }" id="stx-more-toggle-btn" aria-expanded="${
                  state.moreMenuOpen ? 'true' : 'false'
                }" aria-label="More options" title="More options">${ICONS.more}</button>
                <div class="stx-export-menu" id="stx-more-menu"${state.moreMenuOpen ? '' : ' hidden'}>
                  ${
                    hasMedia
                      ? `<button type="button" class="stx-export-item stx-menu-toggle" id="stx-autosync-btn" aria-pressed="${
                          state.autoSync ? 'true' : 'false'
                        }">
                          <span>Follow Playback</span>
                          <span class="stx-menu-state">${state.autoSync ? 'On' : 'Off'}</span>
                        </button>`
                      : ''
                  }
                  <button type="button" class="stx-export-item" id="stx-workbench-config-btn">Update Analysis</button>
                  <div class="stx-menu-divider" aria-hidden="true"></div>
                  <button type="button" class="stx-export-item" data-stx-export="md">Export Study Notes (.md)</button>
                  <button type="button" class="stx-export-item" data-stx-export="csv">Export Flashcards (.csv)</button>
                  <button type="button" class="stx-export-item" data-stx-export="json">Export Backup (.json)</button>
                  ${
                    note.id
                      ? `<div class="stx-menu-divider" aria-hidden="true"></div>
                         <a class="stx-export-item stx-export-link" href="/extractor/note/${encodeURIComponent(
                           note.id,
                         )}">Open in Phrase Miner ↗</a>`
                      : ''
                  }
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="stx-controls-row">
          <div class="stx-search-box">
            ${ICONS.search}
            <input type="search" class="stx-search-input" id="stx-search-input" placeholder="Search phrases…" aria-label="Search phrases or meaning" value="${escapeHtml(
              state.search,
            )}" />
            <button type="button" class="stx-search-clear" id="stx-search-clear-btn" aria-label="Clear search" title="Clear search"${
              state.search ? '' : ' hidden'
            }>${ICONS.close}</button>
          </div>

          <div class="stx-rail" role="tablist" aria-label="Phrase categories">
            ${MACRO_GROUPS.map((g) => {
              const cnt = macroCounts.get(g.id) || 0;
              if (g.id !== 'all' && cnt === 0 && state.macroGroup !== g.id) return '';
              const isAct = state.macroGroup === g.id;
              const dotHtml =
                g.id !== 'all' ? `<span class="stx-dot stx-dot--${g.id}" aria-hidden="true"></span>` : '';
              return `<button type="button" class="stx-pill stx-pill--legend${isAct ? ' is-active' : ''}" data-stx-macro="${g.id}" role="tab" aria-selected="${
                isAct ? 'true' : 'false'
              }">${dotHtml}<span>${escapeHtml(g.label)}</span> <span class="stx-pill-count">${cnt}</span></button>`;
            }).join('')}
          </div>

          ${
            hasNonSearchFilters
              ? `<button type="button" class="stx-reset-btn" id="stx-reset-filters-btn" aria-label="Clear all filters" title="Clear all filters">${ICONS.close}</button>`
              : ''
          }
        </div>

        <div class="stx-secondary-filters" id="stx-secondary-filters"${state.filtersOpen ? '' : ' hidden'}>
          <div class="stx-filter-band" role="group" aria-label="Difficulty level">
            <span class="stx-group-label">Level</span>
            ${CEFR_PRESETS.map((p) => {
              const cnt = presetCounts.get(p.id) || 0;
              const isAct = state.customLevels.length === 0 && state.levelPreset === p.id;
              return `<button type="button" class="stx-pill stx-pill--cefr${isAct ? ' is-active' : ''}" data-stx-preset="${p.id}" aria-pressed="${
                isAct ? 'true' : 'false'
              }">${escapeHtml(p.label)} <span class="stx-pill-count">${cnt}</span></button>`;
            }).join('')}
            <span class="stx-filter-sep" aria-hidden="true"></span>
            ${CEFR_LEVELS.map((lv) => {
              const cnt = exactCounts.get(lv) || 0;
              if (cnt === 0) return '';
              const isAct = state.customLevels.includes(lv);
              return `<button type="button" class="stx-pill stx-pill--exact${isAct ? ' is-active' : ''}" data-stx-exact-cefr="${lv}" aria-pressed="${
                isAct ? 'true' : 'false'
              }">${lv} <span class="stx-pill-count">${cnt}</span></button>`;
            }).join('')}
          </div>
          ${
            catCounts.size > 1
              ? `<select class="stx-select" id="stx-cat-select" aria-label="Specific type">
                  <option value="all"${state.category === 'all' ? ' selected' : ''}>All Types (${macroItems.length})</option>
                  ${Array.from(catCounts.entries())
                    .map(
                      ([catId, cnt]) =>
                        `<option value="${escapeHtml(catId)}"${state.category === catId ? ' selected' : ''}>${escapeHtml(
                          CATEGORY_LABELS[catId] || catId,
                        )} (${cnt})</option>`,
                    )
                    .join('')}
                </select>`
              : ''
          }
          ${
            posValues.length > 0
              ? `<select class="stx-select" id="stx-pos-select" aria-label="Word type">
                  <option value="all">All Word Types</option>
                  ${posValues
                    .map(
                      (p) =>
                        `<option value="${escapeHtml(p)}"${p === state.posFilter ? ' selected' : ''}>${escapeHtml(p)}</option>`,
                    )
                    .join('')}
                </select>`
              : ''
          }
          ${
            regValues.length > 1
              ? `<select class="stx-select" id="stx-reg-select" aria-label="Tone">
                  <option value="all">All Tones</option>
                  ${regValues
                    .map(
                      (r) =>
                        `<option value="${escapeHtml(r)}"${r === state.registerFilter ? ' selected' : ''}>${escapeHtml(r)}</option>`,
                    )
                    .join('')}
                </select>`
              : ''
          }
          <select class="stx-select" id="stx-status-select" aria-label="Study status">
            <option value="all"${state.statusFilter === 'all' ? ' selected' : ''}>All Status</option>
            <option value="remaining"${state.statusFilter === 'remaining' ? ' selected' : ''}>Remaining</option>
            <option value="studied"${state.statusFilter === 'studied' ? ' selected' : ''}>Studied</option>
          </select>
          <select class="stx-select" id="stx-sort-select" aria-label="Order">
            <option value="appearance"${state.sortBy === 'appearance' ? ' selected' : ''}>In Order</option>
            <option value="hardest"${state.sortBy === 'hardest' ? ' selected' : ''}>Most Advanced First</option>
            <option value="easiest"${state.sortBy === 'easiest' ? ' selected' : ''}>Easiest First</option>
            <option value="importance"${state.sortBy === 'importance' ? ' selected' : ''}>Most Useful</option>
          </select>
          ${guideSelectHtml}
        </div>
      </div>

      ${state.settingsOpen ? renderLaunchpadHtml(lesson) : ''}
      ${bodyHtml}
      ${
        totalPages > 1
          ? `<div class="stx-pagination">
              <button type="button" class="stx-btn-secondary" id="stx-prev-page" ${state.page <= 1 ? 'disabled' : ''}>Previous</button>
              <span class="stx-progress-label ltr-num">Page ${state.page} of ${totalPages}</span>
              <button type="button" class="stx-btn-secondary" id="stx-next-page" ${state.page >= totalPages ? 'disabled' : ''}>Next</button>
            </div>`
          : ''
      }
    `;
  }

  function renderZeroMatchHtml() {
    const allLevelsCount = getFilteredItems(true).length;
    const isLevelFiltered = state.levelPreset !== 'all' || state.customLevels.length > 0;
    return `
      <div class="stx-empty-box">
        <h4>No matching phrases</h4>
        <p>${
          isLevelFiltered && allLevelsCount > 0
            ? `${allLevelsCount} matching phrases are available at other levels.`
            : 'Try broadening your level, category, or search.'
        }</p>
        <div class="stx-empty-actions">
          ${
            isLevelFiltered
              ? '<button type="button" class="stx-btn-primary" id="stx-show-all-levels-btn">Show All Levels</button>'
              : ''
          }
          <button type="button" class="stx-btn-secondary" id="stx-empty-reset-btn">Clear Filters</button>
        </div>
      </div>
    `;
  }

  function renderItemCardHtml(item, note, doneSet, rtl, hasMedia) {
    const idx = Number(item.index);
    const completed = doneSet.has(idx);
    const saved = Boolean(bridge()?.isTermSaved?.(item.term));
    const isMasked = state.recallMode && !state.revealedIndices.has(idx);
    const cefr = String(item.cefr || '').trim().toUpperCase();
    const eng = engine();
    const groupId = eng ? eng.getMacroGroupId(item.category) : 'words';
    const catLabel = CATEGORY_LABELS[item.category] || item.category || 'Phrase';
    const hasExactWindow =
      hasMedia &&
      typeof item.phraseStartSec === 'number' &&
      typeof item.phraseEndSec === 'number' &&
      item.phraseEndSec > item.phraseStartSec;
    const hasSentenceWindow =
      hasMedia &&
      ((typeof item.startSec === 'number' && typeof item.endSec === 'number' && item.endSec > item.startSec) ||
        Boolean(item.sentenceIndex));

    const highlightedQuote = highlightVerbatimTerm(item.contextSentence || '', item.term, item.surface);
    const clickableQuote = global.FlaptapWordLookup?.tokenizeClickableWords
      ? global.FlaptapWordLookup.tokenizeClickableWords(highlightedQuote, {
          contextSentence: item.contextSentence || '',
          sentenceIndex: item.sentenceIndex || undefined,
        })
      : highlightedQuote;

    const checkBtn = global.FlaptapCheck?.buttonHtml
      ? global.FlaptapCheck.buttonHtml({
          checked: completed,
          className: 'stx-check-btn',
          attrs: `data-stx-check="${idx}"`,
          label: completed ? 'Studied' : 'Mark studied',
        })
      : `<button type="button" class="item-check-btn${completed ? ' is-checked' : ''}" data-stx-check="${idx}" aria-pressed="${
          completed ? 'true' : 'false'
        }">${completed ? 'Done' : 'Study'}</button>`;

    return `
      <article class="stx-card stx-card--${escapeHtml(groupId)}${completed ? ' is-completed' : ''}${
        state.syncActiveSentIdx === idx ? ' is-sync-active' : ''
      }" data-stx-idx="${idx}">
        <div class="stx-card-rail">
          ${checkBtn}
        </div>

        <div class="stx-card-main">
          <div class="stx-card-head">
            <div class="stx-term-stack">
              <div class="stx-term-block">
                <span class="stx-dot stx-dot--${escapeHtml(groupId)}" aria-hidden="true"></span>
                <h4 class="stx-term">${escapeHtml(item.term)}</h4>
                ${
                  item.surface && item.surface.toLowerCase() !== String(item.term || '').toLowerCase()
                    ? `<span class="stx-surface">(${escapeHtml(item.surface)})</span>`
                    : ''
                }
                ${item.ipa ? `<span class="stx-ipa">${escapeHtml(item.ipa)}</span>` : ''}
              </div>
              ${
                item.localizedMeaning
                  ? `<div class="stx-term-translation${isMasked ? ' is-masked-inline' : ''}" data-stx-reveal="${idx}"><bdi dir="${
                      rtl ? 'rtl' : 'auto'
                    }">${escapeHtml(item.localizedMeaning)}</bdi></div>`
                  : ''
              }
            </div>

            <div class="stx-badges">
              ${cefr ? `<span class="stx-badge stx-badge--cefr-${escapeHtml(cefr)}">${escapeHtml(cefr)}</span>` : ''}
              <span class="stx-badge stx-badge--cat">${escapeHtml(catLabel)}</span>
            </div>
          </div>

          ${
            item.meaning
              ? `<div class="stx-meaning-inline${isMasked ? ' is-masked-inline' : ''}" data-stx-reveal="${idx}">${escapeHtml(
                  item.meaning,
                )}</div>`
              : ''
          }

          ${
            item.contextSentence || item.usageNote || item.spokenNote || item.example
              ? `<div class="stx-card-body-grid" data-has-both="${
                  item.contextSentence && (item.usageNote || item.spokenNote || item.example) ? '1' : '0'
                }">
                  ${
                    item.contextSentence
                      ? `<div class="stx-quote-line">${clickableQuote}</div>`
                      : ''
                  }
                  ${
                    item.usageNote || item.spokenNote || item.example
                      ? `<div class="stx-notes-grid">
                          ${
                            item.usageNote
                              ? `<div class="stx-note-line"><strong>Usage:</strong> ${escapeHtml(item.usageNote)}</div>`
                              : ''
                          }
                          ${
                            item.spokenNote
                              ? `<div class="stx-note-line"><strong>Pronunciation:</strong> ${escapeHtml(item.spokenNote)}</div>`
                              : ''
                          }
                          ${
                            item.example
                              ? `<div class="stx-note-line">
                                  <div><strong>Example:</strong> ${escapeHtml(item.example)}</div>
                                  ${
                                    item.exampleTranslation
                                      ? `<div class="stx-ins-example-tr${isMasked ? ' is-masked-inline' : ''}" data-stx-reveal="${idx}"><bdi dir="${
                                          rtl ? 'rtl' : 'auto'
                                        }">${escapeHtml(item.exampleTranslation)}</bdi></div>`
                                      : ''
                                  }
                                </div>`
                              : ''
                          }
                        </div>`
                      : ''
                  }
                </div>`
              : ''
          }

          <div class="stx-actions">
            ${
              hasExactWindow
                ? `<button type="button" class="stx-act-btn stx-act-btn--play" data-stx-action="exact" data-stx-idx="${idx}" title="Play exact phrase audio">${ICONS.play}<span>Play</span></button>`
                : hasSentenceWindow
                  ? `<button type="button" class="stx-act-btn stx-act-btn--play" data-stx-action="play" data-stx-idx="${idx}" title="Play containing sentence">${ICONS.play}<span>Play</span></button>`
                  : ''
            }
            ${
              hasSentenceWindow
                ? `<button type="button" class="stx-act-btn stx-act-btn--loop" data-stx-action="loop" data-stx-idx="${idx}" title="Loop for practice">${ICONS.loop}<span>Loop</span></button>`
                : ''
            }
            <button type="button" class="stx-act-btn" data-stx-action="speak" data-stx-idx="${idx}" title="Hear clear pronunciation">${ICONS.speaker}<span>Speak</span></button>
            <button type="button" class="stx-act-btn stx-act-btn--saved${saved ? ' is-active' : ''}" data-stx-action="save" data-stx-idx="${idx}" title="Save to Vocabulary">${ICONS.bookmark}<span>${
              saved ? 'Saved' : 'Save'
            }</span></button>
            <button type="button" class="stx-act-btn" data-stx-action="ask" data-stx-idx="${idx}" title="Ask AI about this phrase">${ICONS.spark}<span>Ask AI</span></button>
          </div>
        </div>
      </article>
    `;
  }

  /* --- Event Binding ------------------------------------------------------ */

  function bindItemActionEvents(scopeRoot) {
    if (!scopeRoot) return;
    scopeRoot.querySelectorAll('[data-stx-check]').forEach((btn) => {
      btn.addEventListener('click', () => toggleItemStudied(btn.getAttribute('data-stx-check')));
    });

    scopeRoot.querySelectorAll('[data-stx-reveal]').forEach((box) => {
      box.addEventListener('click', () => {
        if (!box.classList.contains('is-masked') && !box.classList.contains('is-masked-inline')) return;
        const idx = Number(box.getAttribute('data-stx-reveal'));
        state.revealedIndices.add(idx);
        scopeRoot.querySelectorAll(`[data-stx-reveal="${idx}"]`).forEach((el) => {
          el.classList.remove('is-masked', 'is-masked-inline');
        });
      });
    });

    scopeRoot.querySelectorAll('[data-stx-reveal-para]').forEach((box) => {
      box.addEventListener('click', () => {
        if (!box.classList.contains('is-masked')) return;
        state.revealedParaTransIds.add(box.getAttribute('data-stx-reveal-para'));
        box.classList.remove('is-masked');
      });
    });

    const itemByIndex = new Map(((state.effectiveNote || state.note)?.items || []).map((it) => [Number(it.index), it]));
    scopeRoot.querySelectorAll('[data-stx-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.getAttribute('data-stx-action');
        const idx = Number(btn.getAttribute('data-stx-idx'));
        const item = itemByIndex.get(idx);
        if (!item) return;

        if (action === 'play') playItemClip(item, { exact: false, loop: false });
        else if (action === 'exact') playItemClip(item, { exact: true, loop: false });
        else if (action === 'loop') playItemClip(item, { exact: Boolean(item.phraseStartSec), loop: true });
        else if (action === 'speak') speakEnglishText(item.surface || item.term);
        else if (action === 'save') saveExtractItemToVocab(item);
        else if (action === 'ask') {
          bridge()?.openAskAi?.(
            `Explain "${item.term}"${item.cefr ? ` (${item.cefr})` : ''} as used in: "${item.contextSentence || ''}"`,
            item.contextSentence
              ? {
                  text: item.term,
                  sentenceIndex: item.sentenceIndex || undefined,
                  startMs: typeof item.startSec === 'number' ? Math.round(item.startSec * 1000) : undefined,
                }
              : undefined,
          );
        }
      });
    });
  }

  function bindInspectorSlotEvents(slot, paraId) {
    if (!slot) return;
    bindItemActionEvents(slot);

    slot.querySelectorAll('[data-stx-close-inspector]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activateParagraphItem(paraId, null, { toggleIfSame: false });
      });
    });

    slot.querySelectorAll('[data-stx-step-para]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dir = Number(btn.getAttribute('data-stx-step-dir')) || 1;
        stepParagraphInsight(paraId, dir);
      });
    });

    slot.querySelectorAll('[data-stx-para][data-stx-hl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const itemIdx = Number(btn.getAttribute('data-stx-hl'));
        activateParagraphItem(paraId, itemIdx, { toggleIfSame: false });
      });
    });
  }

  function activateParagraphItem(paraId, itemIndex, { toggleIfSame = true } = {}) {
    const para = (state.lastParagraphs || []).find((p) => p.id === paraId);
    if (!para) return;

    const current = state.activeItemByPara.get(paraId);
    let nextIdx = itemIndex === null || itemIndex === undefined ? null : Number(itemIndex);
    if (toggleIfSame && nextIdx !== null && current === nextIdx) {
      nextIdx = null;
    }

    state.activeItemByPara.set(paraId, nextIdx);

    const thoughtEl = document.querySelector(`#mode-panel-extract .stx-thought[data-stx-para-id="${CSS.escape(paraId)}"]`);
    if (!thoughtEl) return;

    thoughtEl.querySelectorAll('[data-stx-para][data-stx-hl]').forEach((el) => {
      const idx = Number(el.getAttribute('data-stx-hl'));
      const isAct = nextIdx !== null && idx === nextIdx;
      el.classList.toggle('is-active', isAct);
      el.setAttribute('aria-pressed', isAct ? 'true' : 'false');
    });

    const slot = thoughtEl.querySelector(`[data-stx-inspector-slot="${CSS.escape(paraId)}"]`);
    if (!slot) return;

    const note = state.effectiveNote || state.note;
    const doneSet = completedSetForNote(note);
    const rtl = isRtlLanguage(resolveTranslationLang(note));
    const hasMedia = Boolean(bridge()?.getPlaybackState?.()?.hasMedia);
    const activeItem = nextIdx !== null ? para.items.find((it) => Number(it.index) === nextIdx) || null : null;

    slot.innerHTML = renderInspectorHtml(para, activeItem, doneSet, rtl, hasMedia);
    bindInspectorSlotEvents(slot, paraId);
    syncPlaybackDomState();
  }

  function stepParagraphInsight(paraId, delta) {
    const para = (state.lastParagraphs || []).find((p) => p.id === paraId);
    if (!para || !para.items.length) return;
    const cur = state.activeItemByPara.get(paraId);
    let pos = para.items.findIndex((it) => Number(it.index) === Number(cur));
    if (pos < 0) pos = 0;
    else pos = (pos + delta + para.items.length) % para.items.length;
    activateParagraphItem(paraId, Number(para.items[pos].index), { toggleIfSame: false });
  }

  function applyPendingFocus(lesson, note) {
    const rawIndex = state.pendingFocusIndex;
    if (rawIndex === null || rawIndex === undefined) return;
    const idx = Number(rawIndex);
    state.pendingFocusIndex = null;
    const items = Array.isArray(note?.items) ? note.items : [];
    const target = items.find((item) => Number(item.index) === idx);
    if (!target) return;

    const eng = engine();
    const paragraphs = eng ? eng.buildThoughtParagraphs(lesson, items, items) : [];
    const para = paragraphs.find((p) => (p.items || []).some((item) => Number(item.index) === idx));
    if (!para) return;

    state.viewMode = 'paragraph';
    const pos = paragraphs.indexOf(para);
    state.page = Math.max(1, Math.floor(pos / PARAGRAPH_PAGE_SIZE) + 1);
    state.activeItemByPara.set(para.id, idx);
    state.focusParaId = para.id;

    requestAnimationFrame(() => {
      const root = getContainer();
      const block = root?.querySelector(`.stx-thought[data-stx-para-id="${CSS.escape(para.id)}"]`);
      block?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  }

  function focusItem(itemIndex) {
    const idx = Number(itemIndex);
    if (!Number.isFinite(idx)) return;
    state.pendingFocusIndex = idx;
    const lesson = bridge()?.getItem?.();
    const note = getEffectiveNote(lesson);
    if (note && !state.loading) {
      applyPendingFocus(lesson, note);
      render();
    }
  }

  function getItems() {
    const lesson = bridge()?.getItem?.();
    const note = getEffectiveNote(lesson);
    return Array.isArray(note?.items) ? note.items : [];
  }

  function render() {
    const panel = getContainer();
    if (!panel) return;
    const lesson = bridge()?.getItem?.();

    if (state.streaming) {
      panel.innerHTML = renderStreamingHtml();
      document.getElementById('stx-cancel-stream-btn')?.addEventListener('click', () => {
        state.abortController?.abort();
      });
      updateStreamDom();
      return;
    }

    if (state.loading && !state.note) {
      panel.innerHTML = `
        <section class="stx-card-shell">
          <div class="stx-stream-status">
            <span class="stx-spinner" aria-hidden="true"></span>
            <span>Loading lexicon...</span>
          </div>
        </section>
      `;
      return;
    }

    const effectiveNote = getEffectiveNote(lesson);
    state.effectiveNote = effectiveNote;
    bridge()?.setExtractBadge?.(effectiveNote?.items?.length || 0);
    if (effectiveNote) applyPendingFocus(lesson, effectiveNote);

    if (!effectiveNote) {
      panel.innerHTML = renderLaunchpadHtml(lesson);
    } else {
      panel.innerHTML = renderWorkbenchHtml(effectiveNote, lesson);
    }

    bindPanelEvents(panel);
    if (state.settingsOpen) {
      mountAiSelector();
    }
    syncPlaybackDomState();

    if (effectiveNote && state.viewMode === 'paragraph' && state.showParaTranslations) {
      const startIdx = (state.page - 1) * PARAGRAPH_PAGE_SIZE;
      const pageParagraphs = (state.lastParagraphs || []).slice(startIdx, startIdx + PARAGRAPH_PAGE_SIZE);
      queueMicrotask(() => {
        ensureVisibleParagraphTranslations(pageParagraphs, effectiveNote);
      });
    }
  }

  function bindPanelEvents(panel) {
    if (!state.outsideClickBound) {
      state.outsideClickBound = true;
      document.addEventListener('click', (e) => {
        if (state.moreMenuOpen) {
          const wrap = document.getElementById('stx-more-wrap');
          if (wrap && !wrap.contains(e.target)) {
            state.moreMenuOpen = false;
            const menu = document.getElementById('stx-more-menu');
            const btn = document.getElementById('stx-more-toggle-btn');
            if (menu) menu.hidden = true;
            if (btn) {
              btn.classList.remove('is-active');
              btn.setAttribute('aria-expanded', 'false');
            }
          }
        }
        if (state.langMenuOpen) {
          const lWrap = document.getElementById('stx-lang-wrap');
          if (lWrap && !lWrap.contains(e.target)) {
            state.langMenuOpen = false;
            const lPop = document.getElementById('stx-lang-popover');
            const lBtn = document.getElementById('stx-lang-toggle-btn');
            if (lPop) lPop.hidden = true;
            if (lBtn) {
              lBtn.classList.remove('is-active');
              lBtn.setAttribute('aria-expanded', 'false');
            }
          }
        }
      });
    }

    if (!state.prefsListenerBound) {
      state.prefsListenerBound = true;
      global.addEventListener('flaptap:translation-prefs-changed', (e) => {
        if (e.detail?.featureId === 'global' || e.detail?.featureId === 'studio_insights') {
          state.configLanguage = resolveTranslationLang(state.note);
          if (getContainer() && !(document.getElementById('shadow-lexicon-drawer')?.hidden ?? true)) {
            render();
          }
        }
      });
    }

    const tp = global.FlaptapTranslationPrefs;
    if (tp) {
      const insLangSel = document.getElementById('stx-ins-lang-select');
      const insDialSel = document.getElementById('stx-ins-dialect-select');
      const insResetBtn = document.getElementById('stx-ins-lang-reset-btn');
      if (insLangSel) {
        tp.bindDualSelects({
          langSelect: insLangSel,
          dialectSelect: insDialSel,
          resetBtn: insResetBtn,
          featureId: 'studio_insights',
          onChange: (resolved) => {
            state.configLanguage = resolved.tag;
            render();
          },
        });
      }

      const cfgLangSel = document.getElementById('stx-lang-select');
      const cfgDialSel = document.getElementById('stx-dialect-select');
      if (cfgLangSel) {
        tp.bindDualSelects({
          langSelect: cfgLangSel,
          dialectSelect: cfgDialSel,
          featureId: 'studio_insights',
          onChange: (resolved) => {
            state.configLanguage = resolved.tag;
          },
        });
      }
    }

    document.getElementById('stx-run-exhaustive-btn')?.addEventListener('click', () => {
      startExtractionStream({ force: Boolean(state.note || state.configForce) });
    });

    document.getElementById('stx-toggle-settings-btn')?.addEventListener('click', () => {
      state.settingsOpen = !state.settingsOpen;
      render();
    });

    document.getElementById('stx-workbench-config-btn')?.addEventListener('click', () => {
      state.moreMenuOpen = false;
      state.settingsOpen = !state.settingsOpen;
      render();
    });

    panel.querySelectorAll('[data-stx-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextView = btn.getAttribute('data-stx-view') === 'extraction' ? 'extraction' : 'paragraph';
        if (state.viewMode === nextView) return;
        state.viewMode = nextView;
        state.page = 1;
        saveStoredViewMode(nextView);
        render();
      });
    });

    if (!global.FlaptapTranslationPrefs) {
      document.getElementById('stx-lang-select')?.addEventListener('change', (e) => {
        state.configLanguage = e.target.value || 'ar-eg';
        try {
          localStorage.setItem(LANG_PREF_KEY, state.configLanguage);
        } catch {}
      });
    }

    document.getElementById('stx-lang-toggle-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      state.langMenuOpen = !state.langMenuOpen;
      if (state.langMenuOpen) state.moreMenuOpen = false;
      const pop = document.getElementById('stx-lang-popover');
      const btn = document.getElementById('stx-lang-toggle-btn');
      const moreMenu = document.getElementById('stx-more-menu');
      const moreBtn = document.getElementById('stx-more-toggle-btn');
      if (pop) pop.hidden = !state.langMenuOpen;
      if (btn) {
        btn.classList.toggle('is-active', state.langMenuOpen);
        btn.setAttribute('aria-expanded', state.langMenuOpen ? 'true' : 'false');
      }
      if (moreMenu) moreMenu.hidden = true;
      if (moreBtn) {
        moreBtn.classList.remove('is-active');
        moreBtn.setAttribute('aria-expanded', 'false');
      }
    });

    document.getElementById('stx-depth-select')?.addEventListener('change', (e) => {
      state.configDepth = e.target.value || 'exhaustive';
      try {
        localStorage.setItem(DEPTH_PREF_KEY, state.configDepth);
      } catch {}
    });

    document.getElementById('stx-focus-select')?.addEventListener('change', (e) => {
      state.configFocus = e.target.value || 'balanced';
    });

    document.getElementById('stx-force-check')?.addEventListener('change', (e) => {
      state.configForce = Boolean(e.target.checked);
    });

    document.getElementById('stx-guide-select')?.addEventListener('change', (e) => {
      loadSpecificGuide(e.target.value);
    });

    const toggleParaTranslations = (event) => {
      event?.stopPropagation();
      state.showParaTranslations = !state.showParaTranslations;
      state.hiddenParaTransIds.clear();
      if (!state.showParaTranslations) {
        state.shownParaTransIds.clear();
      }
      saveStoredParaTrans(state.showParaTranslations);
      render();
    };
    document.getElementById('stx-para-trans-btn')?.addEventListener('click', toggleParaTranslations);
    document.getElementById('stx-para-trans-toggle')?.addEventListener('click', toggleParaTranslations);

    document.getElementById('stx-search-clear-btn')?.addEventListener('click', () => {
      state.search = '';
      state.page = 1;
      state.activeItemByPara.clear();
      render();
      document.getElementById('stx-search-input')?.focus();
    });

    document.getElementById('stx-recall-btn')?.addEventListener('click', () => {
      state.recallMode = !state.recallMode;
      state.revealedIndices.clear();
      state.revealedParaTransIds.clear();
      render();
    });

    document.getElementById('stx-autosync-btn')?.addEventListener('click', () => {
      state.autoSync = !state.autoSync;
      if (!state.autoSync) {
        clearLivePlaybackSync(panel);
      }
      render();
    });

    document.getElementById('stx-more-toggle-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      state.moreMenuOpen = !state.moreMenuOpen;
      if (state.moreMenuOpen) state.langMenuOpen = false;
      const menu = document.getElementById('stx-more-menu');
      const btn = document.getElementById('stx-more-toggle-btn');
      const lPop = document.getElementById('stx-lang-popover');
      const lBtn = document.getElementById('stx-lang-toggle-btn');
      if (menu) menu.hidden = !state.moreMenuOpen;
      if (btn) {
        btn.classList.toggle('is-active', state.moreMenuOpen);
        btn.setAttribute('aria-expanded', state.moreMenuOpen ? 'true' : 'false');
      }
      if (lPop) lPop.hidden = true;
      if (lBtn) {
        lBtn.classList.remove('is-active');
        lBtn.setAttribute('aria-expanded', 'false');
      }
    });

    panel.querySelectorAll('[data-stx-export]').forEach((btn) => {
      btn.addEventListener('click', () => exportFilteredItems(btn.getAttribute('data-stx-export')));
    });

    panel.querySelectorAll('[data-stx-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.levelPreset = btn.getAttribute('data-stx-preset') || 'all';
        state.customLevels = [];
        state.page = 1;
        state.activeItemByPara.clear();
        saveStoredLevelPref(state.levelPreset, state.customLevels);
        render();
      });
    });

    panel.querySelectorAll('[data-stx-exact-cefr]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lv = btn.getAttribute('data-stx-exact-cefr');
        const next = new Set(state.customLevels);
        if (next.has(lv)) next.delete(lv);
        else next.add(lv);
        state.customLevels = Array.from(next);
        state.page = 1;
        state.activeItemByPara.clear();
        saveStoredLevelPref(state.levelPreset, state.customLevels);
        render();
      });
    });

    panel.querySelectorAll('[data-stx-macro]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.macroGroup = btn.getAttribute('data-stx-macro') || 'all';
        state.category = 'all';
        state.page = 1;
        state.activeItemByPara.clear();
        render();
      });
    });

    document.getElementById('stx-cat-select')?.addEventListener('change', (e) => {
      state.category = e.target.value || 'all';
      state.page = 1;
      state.activeItemByPara.clear();
      render();
    });

    document.getElementById('stx-prosody-tips-btn')?.addEventListener('click', () => {
      state.prosodyTipsOpen = !state.prosodyTipsOpen;
      render();
    });

    document.getElementById('stx-load-prosody-btn')?.addEventListener('click', () => {
      bridge()?.triggerProsodyAnalysis?.(false);
    });

    document.getElementById('stx-refresh-prosody-btn')?.addEventListener('click', () => {
      bridge()?.triggerProsodyAnalysis?.(true);
    });

    document.getElementById('stx-run-fallback-extract-btn')?.addEventListener('click', () => {
      startExtractionStream({ force: Boolean(state.configForce) });
    });

    document.getElementById('stx-filters-toggle-btn')?.addEventListener('click', () => {
      state.filtersOpen = !state.filtersOpen;
      const box = document.getElementById('stx-secondary-filters');
      const btn = document.getElementById('stx-filters-toggle-btn');
      if (box) box.hidden = !state.filtersOpen;
      if (btn) btn.setAttribute('aria-expanded', state.filtersOpen ? 'true' : 'false');
    });

    const searchInp = document.getElementById('stx-search-input');
    searchInp?.addEventListener('input', (e) => {
      const selStart = e.target.selectionStart;
      state.search = e.target.value;
      state.page = 1;
      state.activeItemByPara.clear();
      render();
      const refreshed = document.getElementById('stx-search-input');
      if (refreshed) {
        refreshed.focus();
        try {
          refreshed.setSelectionRange(selStart, selStart);
        } catch {}
      }
    });

    document.getElementById('stx-pos-select')?.addEventListener('change', (e) => {
      state.posFilter = e.target.value || 'all';
      state.page = 1;
      state.activeItemByPara.clear();
      render();
    });

    document.getElementById('stx-reg-select')?.addEventListener('change', (e) => {
      state.registerFilter = e.target.value || 'all';
      state.page = 1;
      state.activeItemByPara.clear();
      render();
    });

    document.getElementById('stx-status-select')?.addEventListener('change', (e) => {
      state.statusFilter = e.target.value || 'all';
      state.page = 1;
      state.activeItemByPara.clear();
      render();
    });

    document.getElementById('stx-sort-select')?.addEventListener('change', (e) => {
      state.sortBy = e.target.value || 'appearance';
      state.page = 1;
      render();
    });

    const resetFilters = () => {
      state.levelPreset = 'all';
      state.customLevels = [];
      state.macroGroup = 'all';
      state.category = 'all';
      state.posFilter = 'all';
      state.registerFilter = 'all';
      state.statusFilter = 'all';
      state.search = '';
      state.page = 1;
      state.activeItemByPara.clear();
      saveStoredLevelPref('all', []);
      render();
    };

    document.getElementById('stx-reset-filters-btn')?.addEventListener('click', resetFilters);
    document.getElementById('stx-empty-reset-btn')?.addEventListener('click', resetFilters);
    document.getElementById('stx-show-all-levels-btn')?.addEventListener('click', () => {
      state.levelPreset = 'all';
      state.customLevels = [];
      state.page = 1;
      state.activeItemByPara.clear();
      saveStoredLevelPref('all', []);
      render();
    });

    document.getElementById('stx-prev-page')?.addEventListener('click', () => {
      if (state.page > 1) {
        state.page -= 1;
        render();
      }
    });
    document.getElementById('stx-next-page')?.addEventListener('click', () => {
      state.page += 1;
      render();
    });

    // Paragraph-view highlight, translation & play bindings
    panel.querySelectorAll('[data-stx-play-para]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const paraId = btn.getAttribute('data-stx-play-para');
        const para = (state.lastParagraphs || []).find((p) => p.id === paraId);
        if (para) playThoughtClip(para);
      });
    });

    panel.querySelectorAll('[data-stx-trans-para]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const paraId = btn.getAttribute('data-stx-trans-para');
        const para = (state.lastParagraphs || []).find((p) => p.id === paraId);
        if (para) translateParagraphOnDemand(para);
      });
    });

    panel.querySelectorAll('[data-stx-para][data-stx-hl]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const paraId = el.getAttribute('data-stx-para');
        const itemIdx = Number(el.getAttribute('data-stx-hl'));
        activateParagraphItem(paraId, itemIdx, { toggleIfSame: true });
      });
    });

    panel.querySelectorAll('[data-stx-close-inspector]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const paraId = btn.getAttribute('data-stx-close-inspector');
        activateParagraphItem(paraId, null, { toggleIfSame: false });
      });
    });

    panel.querySelectorAll('[data-stx-step-para]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const paraId = btn.getAttribute('data-stx-step-para');
        const dir = Number(btn.getAttribute('data-stx-step-dir')) || 1;
        stepParagraphInsight(paraId, dir);
      });
    });

    bindItemActionEvents(panel);
  }

  function ensureTickSubscription() {
    if (state.unsubscribeTick || !bridge()?.onPlaybackTick) return;
    state.unsubscribeTick = bridge().onPlaybackTick(handlePlaybackTick);
  }

  function onLessonLoaded(item) {
    const nextId = item?.id || '';
    if (!nextId) return;
    if (state.lessonId !== nextId) {
      state.lessonId = nextId;
      state.loadedLessonId = '';
      state.note = null;
      state.guides = [];
      state.page = 1;
      state.revealedIndices.clear();
      state.revealedParaTransIds.clear();
      state.hiddenParaTransIds.clear();
      state.shownParaTransIds.clear();
      state.translatingParaIds.clear();
      state.autoTransAttempted.clear();
      state.activeItemByPara.clear();
      state.lastParagraphs = [];
      state.syncActiveParaId = null;
      state.syncActiveSentIdx = null;
      state.activeLoopKey = '';
      bridge()?.setExtractBadge?.(0);
    }
    ensureTickSubscription();
  }

  function onActivate() {
    ensureTickSubscription();
    const lesson = bridge()?.getItem?.();
    if (lesson?.id && state.loadedLessonId !== lesson.id && !state.loading) {
      state.lessonId = lesson.id;
      fetchExtractionForLesson(lesson.id, { forceRender: true });
      return;
    }
    render();
  }

  function onCoachAnalysisUpdated() {
    if (getContainer()) {
      render();
    }
  }

  function setProsodyState({ loading, error } = {}) {
    if (typeof loading === 'boolean') state.prosodyLoading = loading;
    if (typeof error === 'string') state.prosodyError = error;
    if (getContainer() && !(document.getElementById('shadow-lexicon-drawer')?.hidden ?? true)) {
      render();
    }
  }

  global.FlaptapStudioExtract = {
    onLessonLoaded,
    onActivate,
    onCoachAnalysisUpdated,
    setProsodyState,
    getItems,
    focusItem,
    isLoading: () => Boolean(state.loading || state.streaming),
    render,
  };
})(window);
