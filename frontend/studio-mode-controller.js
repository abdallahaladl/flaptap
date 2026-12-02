/* ==========================================================================
   FLAPTAP SHADOWING STUDIO — UNIFIED MODE CAPABILITIES & TRANSITION ENGINE
   Single source of truth for the two Studio primary modes (Shadow, Test),
   the three Shadow presentation surfaces (Drill/Lines, Flow, Minimal),
   per-surface outline state, isolated filters & search, and transitions.
   ========================================================================== */

(function (global) {
  'use strict';

  const VALID_MODES = ['shadow', 'test'];
  const VALID_SURFACES = ['drill', 'flow', 'minimal'];
  const VALID_OUTLINES = ['paragraphs', 'ideas', 'speakers', 'raw'];
  const VALID_FILTERS = ['all', 'remaining', 'completed'];

  const LEGACY_MODE_ALIASES = {
    listen: { mode: 'test' },
    dictation: { mode: 'test' },
    notes: { mode: 'shadow', openNotes: true },
    sentences: { mode: 'shadow', surface: 'drill' },
    transcript: { mode: 'shadow', surface: 'drill' },
    chunks: { mode: 'shadow', surface: 'flow', outline: 'paragraphs' },
    paragraphs: { mode: 'shadow', surface: 'flow', outline: 'paragraphs' },
    ideas: { mode: 'shadow', surface: 'flow', outline: 'ideas' },
    speakers: { mode: 'shadow', surface: 'flow', outline: 'speakers' },
    raw: { mode: 'shadow', surface: 'flow', outline: 'raw' },
    read: { mode: 'shadow', surface: 'flow', outline: 'paragraphs' },
    minimal: { mode: 'shadow', surface: 'minimal' },
    insights: { mode: 'shadow', surface: 'drill', openGuide: true },
    extract: { mode: 'shadow', surface: 'drill', openGuide: true },
    coach: { mode: 'shadow', surface: 'drill', openGuide: true },
    guide: { mode: 'shadow', surface: 'drill', openGuide: true },
  };

  function normalizeSurface(surface) {
    return VALID_SURFACES.includes(surface) ? surface : 'drill';
  }

  function normalizeOutline(view) {
    return VALID_OUTLINES.includes(view) ? view : 'paragraphs';
  }

  function resolveMode(modeName, opts = {}) {
    const raw = String(modeName || '').trim().toLowerCase();
    const legacy = LEGACY_MODE_ALIASES[raw];
    const base = legacy ? legacy.mode : raw;
    const mode = VALID_MODES.includes(base) ? base : 'shadow';
    return {
      mode,
      surface: normalizeSurface(opts.surface || legacy?.surface),
      outline: normalizeOutline(opts.outline || opts.readView || legacy?.outline),
      openGuide: Boolean(legacy?.openGuide),
      openNotes: Boolean(legacy?.openNotes),
      openLexicon: Boolean(legacy?.openGuide),
      isLegacy: Boolean(legacy),
    };
  }

  function normalizeMode(mode) {
    return resolveMode(mode).mode;
  }

  function createModeState() {
    return {
      completionFilterByMode: {
        'shadow:drill': 'all',
        'shadow:flow': 'all',
        'shadow:minimal': 'all',
        test: 'all',
      },
      searchQueryByMode: { shadow: '', test: '' },
      dirtyViews: {
        'shadow:drill': true,
        'shadow:minimal': true,
        'shadow:flow:paragraphs': true,
        'shadow:flow:ideas': true,
        'shadow:flow:speakers': true,
        'shadow:flow:raw': true,
      },
    };
  }

  function getViewKey(mode, surfaceOrOutline, maybeOutline) {
    const m = normalizeMode(mode);
    if (m !== 'shadow') return m;
    if (VALID_OUTLINES.includes(surfaceOrOutline)) {
      return `shadow:flow:${normalizeOutline(surfaceOrOutline)}`;
    }
    const surface = normalizeSurface(surfaceOrOutline);
    if (surface === 'drill') return 'shadow:drill';
    if (surface === 'minimal') return 'shadow:minimal';
    return `shadow:flow:${normalizeOutline(maybeOutline || 'paragraphs')}`;
  }

  function markAllViewsDirty(modeState) {
    if (!modeState || !modeState.dirtyViews) return;
    Object.keys(modeState.dirtyViews).forEach((key) => {
      modeState.dirtyViews[key] = true;
    });
  }

  function markViewClean(modeState, key) {
    if (!modeState || !modeState.dirtyViews || !key) return;
    if (key in modeState.dirtyViews) {
      modeState.dirtyViews[key] = false;
    }
  }

  function isViewDirty(modeState, key) {
    if (!modeState || !modeState.dirtyViews || !key) return true;
    return modeState.dirtyViews[key] !== false;
  }

  function getCompletionFilterKey(mode, surface) {
    const m = normalizeMode(mode);
    return m === 'shadow' ? `shadow:${normalizeSurface(surface)}` : m;
  }

  function getCompletionFilter(modeState, mode, surface) {
    const key = getCompletionFilterKey(mode, surface);
    if (!modeState?.completionFilterByMode || !(key in modeState.completionFilterByMode)) {
      return 'all';
    }
    const val = modeState.completionFilterByMode[key];
    return VALID_FILTERS.includes(val) ? val : 'all';
  }

  function setCompletionFilter(modeState, mode, value, surface) {
    const key = getCompletionFilterKey(mode, surface);
    const next = VALID_FILTERS.includes(value) ? value : 'all';
    if (modeState?.completionFilterByMode && key in modeState.completionFilterByMode) {
      modeState.completionFilterByMode[key] = next;
    }
    return next;
  }

  function getSearchQuery(modeState, mode) {
    const m = normalizeMode(mode);
    if (!modeState?.searchQueryByMode || !(m in modeState.searchQueryByMode)) {
      return '';
    }
    return String(modeState.searchQueryByMode[m] || '');
  }

  function setSearchQuery(modeState, mode, query) {
    const m = normalizeMode(mode);
    const clean = String(query ?? '');
    if (modeState?.searchQueryByMode && m in modeState.searchQueryByMode) {
      modeState.searchQueryByMode[m] = clean;
    }
    return clean;
  }

  function resolveCapabilities(ctx = {}) {
    const mode = normalizeMode(ctx.mode);
    const surface = normalizeSurface(ctx.surface);
    const outline = normalizeOutline(ctx.outline || ctx.readView);
    const item = ctx.item || null;
    const isShadowingTrack = Boolean(item && (item.track === 'media_hub' || item.track === 'shadowing'));
    const hasTranscriptData = Boolean(isShadowingTrack && item.transcriptData);
    const hasCoachContent = Boolean(item && item.aiAnalysis);
    const isShadow = mode === 'shadow';
    const isFlow = isShadow && surface === 'flow';
    const isMinimal = isShadow && surface === 'minimal';
    const isFlowParagraphs = isFlow && outline === 'paragraphs';
    const isFlowRaw = isFlow && outline === 'raw';

    return {
      mode,
      surface,
      surfaceOrOutline: surface,
      outline,
      readView: outline,
      isShadowingTrack,
      hasTranscriptData,
      hasCoachContent,
      isMinimal,
      isReadParagraphs: isFlowParagraphs,
      isReadRaw: isFlowRaw,
      showWorkspaceBar: isShadow && !isMinimal,
      showToolsBar: isShadow && !isMinimal,
      showReadSubbar: false,
      showSearch: isShadow && !isMinimal,
      searchPlaceholder: surface === 'drill' ? 'Search lines...' : 'Search transcript...',
      showPacing: isShadow && surface === 'drill' && isShadowingTrack,
      showKaraokeToggle: isShadow && Boolean(ctx.hasTimedMedia),
      showRepairsToggle: isShadow && !isFlowRaw && Number(ctx.repairCount) > 0,
      showToolsMenu: isShadow && !isMinimal,
      showSpeakerBar:
        isShadow && !isMinimal && !isFlowRaw && (Number(ctx.speakerCount) > 1 || Boolean(ctx.speakerEditorOpen)),
      showProgressDock: isShadow && (surface === 'drill' || isFlowParagraphs),
      showCompletionFilter: isShadow && (surface === 'drill' || isFlowParagraphs),
      showActiveJump: isShadow && !isMinimal,
      showTranslationTrigger: isShadow,
      maskDeckSubtitle: mode === 'test',
      showBookmarkPill: (isFlowParagraphs || isFlowRaw || isMinimal) && Boolean(ctx.hasBookmark),
      showVideoToggle: Boolean(ctx.hasVideo),
    };
  }

  function applyChrome(caps, els = {}) {
    if (!caps) return;
    if (els.workspaceBar) els.workspaceBar.hidden = !caps.showWorkspaceBar;
    if (els.toolsBar) els.toolsBar.hidden = !caps.showToolsBar;
    if (els.searchWrap) els.searchWrap.hidden = !caps.showSearch;
    if (els.mobileSearchToggle) els.mobileSearchToggle.hidden = !caps.showSearch;
    if (els.searchInput && els.searchInput.placeholder !== caps.searchPlaceholder) {
      els.searchInput.placeholder = caps.searchPlaceholder;
      els.searchInput.setAttribute('aria-label', caps.searchPlaceholder);
    }
    if (els.pacingGroup) els.pacingGroup.hidden = !caps.showPacing;
    if (els.karaokeBtn) els.karaokeBtn.hidden = !caps.showKaraokeToggle;
    if (els.repairsBtn) els.repairsBtn.hidden = !caps.showRepairsToggle;
    if (els.toolsMenuBtn) els.toolsMenuBtn.hidden = !caps.showToolsMenu;
    if (els.speakerBar && !caps.showSpeakerBar) {
      els.speakerBar.hidden = true;
    }
    if (els.progressDock) els.progressDock.hidden = !caps.showProgressDock;
    if (els.compFilter) els.compFilter.hidden = !caps.showCompletionFilter;
    if (els.activeJumpBtn) els.activeJumpBtn.hidden = !caps.showActiveJump;
    if (els.transTrigger) els.transTrigger.hidden = !caps.showTranslationTrigger;
    if (els.transDeck) {
      if (!caps.showTranslationTrigger) {
        els.transDeck.hidden = true;
      }
      if (els.transDeck.style.display === 'none') {
        els.transDeck.style.display = '';
      }
    }
    if (els.bookmarkPill) els.bookmarkPill.hidden = !caps.showBookmarkPill;
    if (els.videoToggleBtn) els.videoToggleBtn.hidden = !caps.showVideoToggle;
    if (els.viewSwitch) els.viewSwitch.hidden = caps.mode !== 'shadow';
    if (els.outlineWrap) els.outlineWrap.hidden = !(caps.mode === 'shadow' && caps.surface === 'flow');
  }

  function resolveEffectiveFlow(mode, userFlow, surface) {
    const m = normalizeMode(mode);
    const flow = userFlow || 'loop';
    if (m === 'shadow') {
      const s = normalizeSurface(surface);
      if (s === 'flow' || s === 'minimal') {
        return flow === 'loop' || flow === 'shadow' || flow === 'word' ? 'continue' : flow;
      }
      return flow;
    }
    if (m === 'test') return 'pause';
    return flow;
  }

  function computeTransitionPlan(prevMode, nextMode, ctx = {}) {
    const prev = normalizeMode(prevMode);
    const next = normalizeMode(nextMode);
    const sameMode = prev === next;
    const nextSurface = normalizeSurface(ctx.nextSurface);
    const plan = {
      cancelShadowPause: prev === 'shadow' && next !== 'shadow',
      syncDictationToActive: false,
      pauseIfPlayingMismatch: false,
      resetUserScrolledAway: false,
      scrollActiveIfAutoFollow: false,
    };

    if (next === 'test') {
      const activeIdx = Number(ctx.activeSentence?.index);
      const dictIdx = Number(ctx.dictationIndex) || 1;
      plan.syncDictationToActive = Number.isFinite(activeIdx) && activeIdx >= 1;
      if (ctx.isPlaying && (ctx.activeRange || (plan.syncDictationToActive && activeIdx !== dictIdx) || !sameMode)) {
        plan.pauseIfPlayingMismatch = true;
      }
      return plan;
    }

    if (!sameMode && next === 'shadow') {
      plan.resetUserScrolledAway = true;
      plan.scrollActiveIfAutoFollow = true;
    } else if (sameMode && next === 'shadow' && prev === 'shadow' && nextSurface === 'drill') {
      plan.scrollActiveIfAutoFollow = true;
    }

    return plan;
  }

  global.FlaptapStudioModeController = {
    getCompletionFilterKey,
    LEGACY_MODE_ALIASES,
    VALID_MODES,
    VALID_SURFACES,
    VALID_OUTLINES,
    VALID_READ_VIEWS: VALID_OUTLINES,
    VALID_FILTERS,
    resolveMode,
    createModeState,
    getViewKey,
    markAllViewsDirty,
    markViewClean,
    isViewDirty,
    getCompletionFilter,
    setCompletionFilter,
    getSearchQuery,
    setSearchQuery,
    resolveCapabilities,
    applyChrome,
    resolveEffectiveFlow,
    computeTransitionPlan,
  };
})(window);
