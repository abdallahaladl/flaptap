/* ==========================================================================
   CREATOR RADAR — STUDY BANK & ACTIVE RECALL ENGINE (channels/review.js)
   Unlimited Review Counter (1x -> inf), Least-Reviewed-First Balancing,
   5 View Modes (Cards, List, Table, Deck, Sprint), Blur Recall Mask,
   Slide-Over Edit/Study Sheet, Quick Add, Export, and Fullscreen Rapid Mode.
   ========================================================================== */
(function (global) {
  'use strict';

  const U = global.FlaptapUtils;
  const esc = U.escapeHtml;
  const api = global.FlaptapChannelsApi;
  const speech = global.FlaptapChannelsSpeech;
  const VIEW_STORAGE_KEY = 'flaptap_radar_bank_view';

  const KIND_LABELS = {
    idiom: 'Idiom',
    phrasal_verb: 'Phrasal verb',
    expression: 'Expression',
    slang: 'Slang',
    word: 'Word',
    sentence: 'Shadow line',
  };

  const VALID_VIEWS = new Set(['cards', 'list', 'table', 'deck', 'sprint']);

  function kindLabel(kind) {
    return KIND_LABELS[kind] || 'Expression';
  }

  function cleanTitle(title) {
    return String(title || '')
      .replace(/#[^\s#]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Item';
  }

  function fmtTime(sec) {
    const value = Math.max(0, Math.floor(Number(sec) || 0));
    return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
  }

  function fmtClipRange(startSec, endSec) {
    const s = Math.max(0, Number(startSec) || 0);
    const e = Math.max(0, Number(endSec) || 0);
    if (e > s + 0.05) {
      return `${fmtTime(s)}–${fmtTime(Math.ceil(e))}`;
    }
    if (s > 0) return fmtTime(s);
    return 'Clip';
  }

  function fmtExactTime(sec) {
    const val = Math.max(0, Number(sec) || 0);
    const mins = Math.floor(val / 60);
    const secs = (val % 60).toFixed(2).padStart(5, '0');
    return `${mins}:${secs}`;
  }

  function getTranslationPref() {
    const tp = global.FlaptapTranslationPrefs;
    if (tp && typeof tp.resolve === 'function') {
      return tp.resolve('channels');
    }
    return {
      code: 'ar',
      dialect: 'eg',
      tag: 'ar-eg',
      name: 'Arabic',
      displayLabel: 'Arabic · Egyptian',
      shortLabel: 'AR · Egyptian',
      rtl: true,
    };
  }

  function reviewItemYtId(item) {
    if (item?.youtubeVideoId && /^[A-Za-z0-9_-]{11}$/.test(item.youtubeVideoId)) {
      return item.youtubeVideoId;
    }
    const m = /(?:youtu\.be\/|youtube\.com\/(?:shorts\/|watch\?v=|embed\/))([A-Za-z0-9_-]{11})/.exec(
      String(item?.videoSourceUrl || ''),
    );
    return m ? m[1] : '';
  }

  function renderRevBtn(item, opts = {}) {
    if (global.FlaptapReviewCounter?.buttonHtml) {
      return global.FlaptapReviewCounter.buttonHtml({
        id: item.id,
        count: Math.max(1, Number(item.reviewCount) || 1),
        size: opts.size || 'md',
        reviewedInSession: Boolean(opts.reviewedInSession),
      });
    }
    const n = Math.max(1, Number(item.reviewCount) || 1);
    return `<button type="button" class="ch-rev-btn" data-ch-log-review="${esc(item.id)}">${n}×</button>`;
  }

  function createController(deps) {
    const ICON = deps.ICON;
    const toast = deps.toast;
    const guarded = deps.guarded;
    const onSummaryChanged = deps.onSummaryChanged || (() => {});
    const onRenderMain = deps.onRenderMain || (() => {});

    let savedView = 'cards';
    try {
      const v = localStorage.getItem(VIEW_STORAGE_KEY);
      if (VALID_VIEWS.has(v)) savedView = v;
    } catch {}

    const r = {
      loaded: false,
      loading: false,
      items: [],
      summary: null,
      pagination: null,
      viewMode: savedView,
      sort: 'least_reviewed',
      tier: 'all',
      kind: 'all',
      platform: 'all',
      channelId: '',
      favoriteOnly: false,
      blurMask: false,
      revealedIds: new Set(),
      expandedIds: new Set(),
      sessionReviewedIds: new Set(),
      selectedIds: new Set(),
      needsRebalance: false,
      q: '',
      pendingRequested: false,
      timer: null,
      aiDrawerOpen: false,
      moreMenuOpen: false,
      openCardMenuId: '',
      detailItemId: '',
      quickAddOpen: false,
      exportMenuOpen: false,
      lastUndoItem: null,
    };

    const deck = {
      idx: 0,
      flipped: false,
      reverse: false,
      autoSpeak: true,
      lowestOnly: false,
      clipOpen: false,
      clipError: false,
      items: [],
      doneCount: 0,
    };

    const sprint = {
      active: false,
      questions: [],
      idx: 0,
      score: 0,
      combo: 0,
      bestCombo: 0,
      answered: false,
      selectedOption: -1,
      revealedAudio: false,
      finished: false,
    };

    const rapid = {
      open: false,
      items: [],
      idx: 0,
      revealed: false,
      autoSpeak: true,
      activeRecall: true,
      rate: 1.0,
      clipOpen: false,
      clipError: false,
      reviewed: 0,
      done: false,
    };

    const mini = {
      open: false,
      item: null,
      error: false,
    };

    const miniYt = global.FlaptapChannelsYt?.createController?.() || null;
    const deckYt = global.FlaptapChannelsYt?.createController?.() || null;
    const rapidYt = global.FlaptapChannelsYt?.createController?.() || null;
    let observer = null;

    function reset() {
      if (r.timer) clearTimeout(r.timer);
      r.loaded = false;
      r.loading = false;
      r.items = [];
      r.summary = null;
      r.pagination = null;
      r.pendingRequested = false;
      r.selectedIds.clear();
      r.sessionReviewedIds.clear();
      r.needsRebalance = false;
      r.detailItemId = '';
      r.quickAddOpen = false;
      closeMiniPlayer();
      closeRapid();
    }

    function findItem(id) {
      return (
        r.items.find((i) => i.id === id) ||
        deck.items.find((i) => i.id === id) ||
        rapid.items.find((i) => i.id === id) ||
        (mini.item && mini.item.id === id ? mini.item : null)
      );
    }

    function applyUpdatedItem(updated, summary) {
      if (!updated) return;
      [r.items, deck.items, rapid.items].forEach((arr) => {
        const idx = arr.findIndex((x) => x.id === updated.id);
        if (idx >= 0) Object.assign(arr[idx], updated);
      });
      if (mini.item && mini.item.id === updated.id) Object.assign(mini.item, updated);
      if (summary) {
        r.summary = summary;
        onSummaryChanged(summary);
      }
    }

    /* ---------- AI & Language Selector Mount ---------- */

    function mountAiSelectorIfNeeded() {
      if (!r.aiDrawerOpen) return;
      const langSel = document.getElementById('ch-review-lang-select');
      const dialectSel = document.getElementById('ch-review-dialect-select');
      const resetBtn = document.getElementById('ch-review-lang-reset');
      const scopeBadge = document.getElementById('ch-review-lang-scope');
      if (langSel && global.FlaptapTranslationPrefs && langSel.dataset.chBound !== '1') {
        langSel.dataset.chBound = '1';
        void global.FlaptapTranslationPrefs.ensureCatalog?.().then(() => {
          global.FlaptapTranslationPrefs.populateDualSelects({
            langSelect: langSel,
            dialectSelect: dialectSel,
            resetBtn,
            scopeBadge,
            featureId: 'channels',
          });
        });
        global.FlaptapTranslationPrefs.bindDualSelects({
          langSelect: langSel,
          dialectSelect: dialectSel,
          resetBtn,
          scopeBadge,
          featureId: 'channels',
          onChange: () => {
            if (deps.isReviewSurface()) onRenderMain();
          },
        });
      }
      const slot = document.getElementById('ch-review-ai-slot');
      if (slot && global.FlaptapAntigravityLink && !slot.dataset.mounted) {
        slot.dataset.mounted = '1';
        global.FlaptapAntigravityLink.mount(slot, { compact: true });
      }
    }

    function getCurrentAiOpts() {
      return { targetLanguage: getTranslationPref().tag };
    }

    /* ---------- Data Loading ---------- */

    function schedulePoll() {
      if (r.timer) clearTimeout(r.timer);
      r.timer = setTimeout(() => {
        if (!deps.isReviewSurface()) return;
        load({ reset: false, silent: true });
      }, 3800);
    }

    async function load({ reset: doReset = false, silent = false } = {}) {
      if (!deps.getUser()) return;
      if (r.loading) return;
      if (doReset) {
        r.items = [];
        r.pagination = null;
        r.loaded = false;
        r.needsRebalance = false;
      }
      r.loading = true;
      if (!silent) onRenderMain();

      const page = doReset ? 1 : (r.pagination?.page || 0) + 1;
      const desiredLimit = r.viewMode === 'deck' || r.viewMode === 'sprint' ? 80 : 40;
      const res = await guarded(() =>
        api.getReview({
          channelId: r.channelId,
          platform: r.platform,
          kind: r.kind,
          tier: r.tier,
          favorite: r.favoriteOnly,
          sort: r.sort,
          q: r.q,
          page,
          limit: desiredLimit,
        }),
      );
      r.loading = false;
      if (!res) {
        if (!silent) onRenderMain();
        return;
      }

      r.summary = res.summary || r.summary;
      r.items = doReset ? res.items || [] : [...r.items, ...(res.items || [])];
      r.pagination = res.pagination || null;
      r.loaded = true;
      onSummaryChanged(r.summary);

      if (r.viewMode === 'deck') syncDeckPool();
      if (r.viewMode === 'sprint' && !sprint.active) startSprintRound(false);

      if (r.summary?.pendingVideos > 0) schedulePoll();
      onRenderMain();
    }

    async function loadMore() {
      if (r.loading) return;
      if (!r.pagination || r.pagination.page >= r.pagination.totalPages) return;
      await load({ reset: false, silent: true });
    }

    function observeSentinel() {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (r.viewMode === 'deck' || r.viewMode === 'sprint') return;
      const sentinel = document.getElementById('ch-review-sentinel');
      if (!sentinel || typeof IntersectionObserver === 'undefined') return;
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting) && deps.isReviewSurface() && !r.loading) {
            void loadMore();
          }
        },
        { rootMargin: '360px' },
      );
      observer.observe(sentinel);
    }

    /* ---------- Review Logging (+1 Infinite & Undo) ---------- */

    async function logReview(itemId, opts = {}) {
      const item = findItem(itemId);
      if (!item) return null;

      const btn = document.querySelector(`[data-ch-log-review="${CSS.escape(itemId)}"]`);
      const optimisticNext = Math.max(1, Number(item.reviewCount) || 1) + 1;
      item.reviewCount = optimisticNext;
      r.sessionReviewedIds.add(itemId);
      r.needsRebalance = r.sort === 'least_reviewed';

      if (btn && global.FlaptapReviewCounter) {
        global.FlaptapReviewCounter.animateIncrement(btn, optimisticNext);
      }

      const res = await guarded(() => api.logReview(itemId, opts));
      if (!res?.item) {
        item.reviewCount = Math.max(1, optimisticNext - 1);
        if (btn && global.FlaptapReviewCounter) {
          global.FlaptapReviewCounter.animateIncrement(btn, item.reviewCount);
        }
        return null;
      }

      applyUpdatedItem(res.item, res.summary);
      r.lastUndoItem = { id: itemId, text: res.item.text };

      if (res.tierLeveledUp && global.FlaptapCelebrate) {
        global.FlaptapCelebrate.trigger({
          title: `Every idiom reached ${res.summary.minReviewCount}×`,
          subtitle: 'Your whole Study Bank is balanced at the next review tier.',
          originEl: btn || undefined,
          durationMs: 3600,
        });
      } else if (!opts.silentToast) {
        showUndoToast(`Reviewed "${res.item.text}" (${res.item.reviewCount}×)`, itemId);
      }

      updateBalanceStripDom();
      return res;
    }

    async function undoReview(itemId) {
      const res = await guarded(() => api.undoReview(itemId));
      if (!res?.item) return;
      applyUpdatedItem(res.item, res.summary);
      r.sessionReviewedIds.delete(itemId);
      toast(`Restored "${res.item.text}" to ${res.item.reviewCount}×`);
      onRenderMain();
    }

    function showUndoToast(message, itemId) {
      const toastEl = document.getElementById('workspace-toast');
      if (!toastEl) return toast(message);
      toastEl.innerHTML = `<span>${esc(message)}</span><button type="button" class="ch-toast-undo" data-ch-toast-undo="${esc(itemId)}">Undo</button>`;
      toastEl.classList.remove('is-error');
      toastEl.classList.add('visible');
      clearTimeout(toastEl.__chUndoTimer);
      toastEl.__chUndoTimer = setTimeout(() => {
        toastEl.classList.remove('visible');
      }, 3600);
      const undoBtn = toastEl.querySelector('[data-ch-toast-undo]');
      if (undoBtn) {
        undoBtn.addEventListener(
          'click',
          () => {
            toastEl.classList.remove('visible');
            void undoReview(itemId);
          },
          { once: true },
        );
      }
    }

    function updateBalanceStripDom() {
      const strip = document.getElementById('ch-bank-balance-strip');
      if (!strip || !r.summary) return;
      strip.outerHTML = renderBalanceStrip(r.summary);
      const rebalanceBtn = document.getElementById('ch-rebalance-pill');
      if (rebalanceBtn) rebalanceBtn.hidden = !r.needsRebalance;
    }

    /* ---------- Deck (3D Flip Flashcards) ---------- */

    function syncDeckPool() {
      let pool = r.items.slice();
      if (deck.lowestOnly && r.summary?.minReviewCount) {
        const minRc = r.summary.minReviewCount;
        const filtered = pool.filter((x) => (x.reviewCount || 1) <= minRc);
        if (filtered.length > 0) pool = filtered;
      }
      deck.items = pool;
      if (deck.idx >= deck.items.length) deck.idx = 0;
    }

    function shuffleDeck() {
      const arr = deck.items.slice();
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      deck.items = arr;
      deck.idx = 0;
      deck.flipped = false;
      deck.clipOpen = false;
      deckYt?.destroy();
      onRenderMain();
    }

    function stepDeck(delta) {
      if (!deck.items.length) return;
      deckYt?.destroy();
      deck.clipOpen = false;
      deck.clipError = false;
      deck.flipped = false;
      deck.idx = (deck.idx + delta + deck.items.length) % deck.items.length;
      onRenderMain();
      const item = deck.items[deck.idx];
      if (item && deck.autoSpeak && !deck.reverse) {
        setTimeout(() => speech?.speak(item.text), 110);
      }
    }

    /* ---------- Sprint (Gamified Active Recall) ---------- */

    function buildSprintQuestions() {
      const pool = r.items.slice();
      if (pool.length === 0) return [];
      const sorted = pool.slice().sort((a, b) => (a.reviewCount || 1) - (b.reviewCount || 1));
      const picked = sorted.slice(0, Math.min(10, sorted.length));
      const distractorPool = pool.filter((x) => Boolean(x.translation || x.meaning));

      return picked.map((item, idx) => {
        const exWithTarget = (item.examples || []).find(
          (ex) => ex.en && ex.en.toLowerCase().includes(item.text.toLowerCase().replace(/[.!?]+$/, '')),
        );
        const canChoice = distractorPool.length >= 3 && Boolean(item.translation || item.meaning);
        let mode = 'recall';
        if (idx % 3 === 0 && canChoice) mode = 'choice';
        else if (idx % 3 === 1 && exWithTarget) mode = 'cloze';
        else if (idx % 3 === 2) mode = 'audio';
        else if (canChoice) mode = 'choice';

        let options = [];
        let correctIdx = 0;
        if (mode === 'choice') {
          const correctLabel = item.translation || item.meaning;
          const others = distractorPool
            .filter((d) => d.id !== item.id && (d.translation || d.meaning) !== correctLabel)
            .sort(() => Math.random() - 0.5)
            .slice(0, 3)
            .map((d) => ({ id: d.id, label: d.translation || d.meaning, isCorrect: false }));
          const all = [{ id: item.id, label: correctLabel, isCorrect: true }, ...others].sort(
            () => Math.random() - 0.5,
          );
          options = all;
          correctIdx = all.findIndex((o) => o.isCorrect);
        }

        let clozeSentence = '';
        if (mode === 'cloze' && exWithTarget) {
          const cleanTerm = item.text.replace(/[.!?]+$/, '');
          const rx = new RegExp(cleanTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig');
          clozeSentence = exWithTarget.en.replace(rx, '________');
        }

        return {
          item,
          mode,
          options,
          correctIdx,
          clozeSentence,
          clozeTr: exWithTarget?.tr || item.translation || '',
        };
      });
    }

    function startSprintRound(renderNow = true) {
      sprint.questions = buildSprintQuestions();
      sprint.active = sprint.questions.length > 0;
      sprint.idx = 0;
      sprint.score = 0;
      sprint.combo = 0;
      sprint.bestCombo = 0;
      sprint.answered = false;
      sprint.selectedOption = -1;
      sprint.revealedAudio = false;
      sprint.finished = false;
      if (renderNow) onRenderMain();
      const first = sprint.questions[0];
      if (first && first.mode === 'audio') {
        setTimeout(() => speech?.speak(first.item.text), 140);
      }
    }

    async function answerSprintChoice(optIdx) {
      if (sprint.answered) return;
      const q = sprint.questions[sprint.idx];
      if (!q) return;
      sprint.answered = true;
      sprint.selectedOption = optIdx;
      const isRight = optIdx === q.correctIdx;
      if (isRight) {
        sprint.score += 1;
        sprint.combo += 1;
        sprint.bestCombo = Math.max(sprint.bestCombo, sprint.combo);
        void logReview(q.item.id, { silentToast: true });
      } else {
        sprint.combo = 0;
      }
      onRenderMain();
    }

    async function resolveSprintRecall(knewIt) {
      if (sprint.answered) return;
      const q = sprint.questions[sprint.idx];
      if (!q) return;
      sprint.answered = true;
      sprint.revealedAudio = true;
      if (knewIt) {
        sprint.score += 1;
        sprint.combo += 1;
        sprint.bestCombo = Math.max(sprint.bestCombo, sprint.combo);
        void logReview(q.item.id, { silentToast: true });
      } else {
        sprint.combo = 0;
      }
      onRenderMain();
    }

    function nextSprintQuestion() {
      if (sprint.idx + 1 >= sprint.questions.length) {
        sprint.finished = true;
        onRenderMain();
        if (global.FlaptapCelebrate && sprint.score >= Math.ceil(sprint.questions.length * 0.6)) {
          global.FlaptapCelebrate.trigger({
            title: `Sprint Complete · ${sprint.score}/${sprint.questions.length}`,
            subtitle: sprint.bestCombo > 1 ? `Best streak: ${sprint.bestCombo} in a row` : 'Review counts updated.',
            durationMs: 3600,
          });
        }
        return;
      }
      sprint.idx += 1;
      sprint.answered = false;
      sprint.selectedOption = -1;
      sprint.revealedAudio = false;
      onRenderMain();
      const q = sprint.questions[sprint.idx];
      if (q && q.mode === 'audio') {
        setTimeout(() => speech?.speak(q.item.text), 120);
      }
    }

    /* ---------- Export Helper ---------- */

    function downloadTextFile(filename, content, mime = 'text/plain;charset=utf-8') {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function exportBank(format) {
      const items = r.items;
      if (!items.length) return toast('No items to export in current filter.');
      const dateStamp = new Date().toISOString().slice(0, 10);

      if (format === 'json') {
        downloadTextFile(`creator-radar-bank-${dateStamp}.json`, JSON.stringify(items, null, 2), 'application/json');
      } else if (format === 'tsv') {
        const lines = items.map((it) => {
          const front = `${it.text}${it.ipa ? ` [${it.ipa}]` : ''}`.replace(/\t|\r?\n/g, ' ');
          const ex = it.examples?.[0]?.en ? `<br><small>${it.examples[0].en}</small>` : '';
          const back = `${it.translation || it.meaning}${it.meaning && it.translation ? ` — ${it.meaning}` : ''}${ex}`.replace(/\t|\r?\n/g, ' ');
          return `${front}\t${back}\t${it.kind}`;
        });
        downloadTextFile(`creator-radar-anki-${dateStamp}.tsv`, lines.join('\n'));
      } else if (format === 'csv') {
        const q = (s) => `"${String(s || '').replace(/"/g, '""')}"`;
        const header = 'Expression,IPA,Kind,Translation,Meaning,Reviews,Creator,Platform,Example';
        const rows = items.map((it) =>
          [
            q(it.text),
            q(it.ipa),
            q(it.kind),
            q(it.translation),
            q(it.meaning),
            it.reviewCount || 1,
            q(it.channelTitle),
            q(it.channelPlatform),
            q(it.examples?.[0]?.en || ''),
          ].join(','),
        );
        downloadTextFile(`creator-radar-bank-${dateStamp}.csv`, [header, ...rows].join('\n'), 'text/csv;charset=utf-8');
      } else if (format === 'md') {
        const lines = [
          `# Creator Radar — Study Bank (${dateStamp})`,
          '',
          ...items.map(
            (it) =>
              `- **${it.text}** ${it.ipa ? `\`${it.ipa}\`` : ''} · *${it.reviewCount || 1}×* — ${it.translation || it.meaning}${it.examples?.[0]?.en ? `\n  - "${it.examples[0].en}"` : ''}`,
          ),
        ];
        downloadTextFile(`creator-radar-bank-${dateStamp}.md`, lines.join('\n'), 'text/markdown;charset=utf-8');
      }
      r.exportMenuOpen = false;
      toast(`Exported ${items.length} items (${format.toUpperCase()}).`);
      onRenderMain();
    }

    /* ---------- HTML Renderers ---------- */

    function renderBalanceStrip(summary) {
      const s = summary || {
        totalItems: 0,
        minReviewCount: 0,
        maxReviewCount: 0,
        avgReviewCount: 0,
        lowestTierCount: 0,
        totalReviews: 0,
        reviewedTodayCount: 0,
      };
      const minRc = s.minReviewCount || 0;
      const total = s.totalItems || 0;
      const aboveLowest = total > 0 ? Math.max(0, total - (s.lowestTierCount || 0)) : 0;
      const tierPct = total > 0 ? Math.round((aboveLowest / total) * 100) : 0;

      return `<div class="ch-balance-strip" id="ch-bank-balance-strip">
        <div class="ch-balance-metrics">
          <div class="ch-bal-stat"><b>${total}</b><span>Expressions</span></div>
          <div class="ch-bal-stat is-accent"><b>${minRc > 0 ? `${minRc}×` : '—'}</b><span>Lowest tier (${s.lowestTierCount || 0} left)</span></div>
          <div class="ch-bal-stat"><b>${s.totalReviews || 0}</b><span>Total reviews</span></div>
          <div class="ch-bal-stat is-green"><b>${s.reviewedTodayCount || 0}</b><span>Today</span></div>
        </div>
        ${
          total > 0
            ? `<div class="ch-balance-progress">
                <div class="ch-balance-progress-head">
                  <span>Tier ${minRc}× → ${minRc + 1}× progress</span>
                  <b class="ltr-num">${aboveLowest}/${total} (${tierPct}%)</b>
                </div>
                <div class="ch-balance-bar"><i style="width:${Math.max(4, tierPct)}%"></i></div>
              </div>`
            : ''
        }
        <div class="ch-balance-cta">
          <button type="button" class="ch-btn ch-btn-primary ch-btn-sm" data-ch-act="drill-lowest" ${total ? '' : 'disabled'}>
            ${ICON.bolt}<span>Drill Lowest (${minRc || 1}×)</span>
          </button>
        </div>
      </div>`;
    }

    function renderToolbar(summary) {
      const views = [
        { id: 'cards', label: 'Cards' },
        { id: 'list', label: 'List' },
        { id: 'table', label: 'Table' },
        { id: 'deck', label: 'Deck' },
        { id: 'sprint', label: 'Sprint' },
      ];
      const viewSegs = views
        .map(
          (v) =>
            `<button type="button" class="${r.viewMode === v.id ? 'active' : ''}" data-ch-bank-view="${v.id}">${esc(v.label)}</button>`,
        )
        .join('');

      const channels = summary?.channels || [];
      const platforms = summary?.platforms || [];

      return `<div class="ch-bank-toolbar">
        <div class="ch-bank-toolbar-row">
          <div class="ch-seg-toggle ch-bank-view-seg" role="tablist" aria-label="Study Bank view mode">${viewSegs}</div>
          <div class="ch-bank-toolbar-actions">
            <button type="button" id="ch-rebalance-pill" class="ch-btn ch-btn-ghost ch-btn-sm ch-rebalance-pill" data-ch-act="rebalance" ${r.needsRebalance ? '' : 'hidden'}>
              ${ICON.sync}<span>Rebalance order</span>
            </button>
            <button type="button" class="ch-pill-toggle ${r.blurMask ? 'active' : ''}" data-ch-act="toggle-blur" aria-pressed="${r.blurMask}" title="Hide translations to test your recall">
              ${ICON.eye}<span>Blur Recall</span>
            </button>
            <button type="button" class="ch-pill-toggle ${r.favoriteOnly ? 'active' : ''}" data-ch-act="toggle-fav-filter" aria-pressed="${r.favoriteOnly}" title="Show starred items only">
              ${ICON.star}<span>Starred</span>
            </button>
            <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="open-quick-add">${ICON.plus}<span>Add</span></button>
            <div class="ch-menu-wrap">
              <button type="button" class="ch-icon-btn ch-icon-btn-sm" data-ch-act="toggle-bank-menu" aria-expanded="${r.moreMenuOpen}" title="More Study Bank options">${ICON.more}</button>
              ${
                r.moreMenuOpen
                  ? `<div class="ch-menu-pop" role="menu">
                      <button type="button" role="menuitem" data-ch-act="start-rapid">${ICON.bolt}<span>Fullscreen Rapid Mode</span></button>
                      <button type="button" role="menuitem" data-ch-act="toggle-review-ai">${ICON.sparkle}<span>AI &amp; Language (${esc(getTranslationPref().shortLabel)})</span></button>
                      <button type="button" role="menuitem" data-ch-export="tsv">${ICON.down}<span>Export Anki (.tsv)</span></button>
                      <button type="button" role="menuitem" data-ch-export="csv">${ICON.down}<span>Export CSV</span></button>
                      <button type="button" role="menuitem" data-ch-export="md">${ICON.down}<span>Export Markdown</span></button>
                      <button type="button" role="menuitem" data-ch-export="json">${ICON.down}<span>Export JSON</span></button>
                    </div>`
                  : ''
              }
            </div>
          </div>
        </div>

        <div class="ch-bank-filters-row">
          <select class="ch-select-sm" data-ch-bank-filter="sort" aria-label="Sort order">
            <option value="least_reviewed" ${r.sort === 'least_reviewed' ? 'selected' : ''}>Least reviewed first</option>
            <option value="most_reviewed" ${r.sort === 'most_reviewed' ? 'selected' : ''}>Most reviewed first</option>
            <option value="recent" ${r.sort === 'recent' ? 'selected' : ''}>Recently added</option>
            <option value="oldest_reviewed" ${r.sort === 'oldest_reviewed' ? 'selected' : ''}>Longest since review</option>
            <option value="alpha" ${r.sort === 'alpha' ? 'selected' : ''}>Alphabetical (A–Z)</option>
          </select>
          <select class="ch-select-sm" data-ch-bank-filter="tier" aria-label="Filter by review tier">
            <option value="all" ${r.tier === 'all' ? 'selected' : ''}>All review counts</option>
            <option value="lowest" ${r.tier === 'lowest' ? 'selected' : ''}>Lowest tier (${summary?.minReviewCount || 1}×)</option>
            <option value="1" ${r.tier === '1' ? 'selected' : ''}>1× Fresh</option>
            <option value="2_3" ${r.tier === '2_3' ? 'selected' : ''}>2× – 3× Building</option>
            <option value="4_plus" ${r.tier === '4_plus' ? 'selected' : ''}>4×+ Veteran</option>
          </select>
          <select class="ch-select-sm" data-ch-bank-filter="kind" aria-label="Filter by type">
            <option value="all" ${r.kind === 'all' ? 'selected' : ''}>All types</option>
            <option value="idiom" ${r.kind === 'idiom' ? 'selected' : ''}>Idioms (${summary?.byKind?.idiom || 0})</option>
            <option value="phrasal_verb" ${r.kind === 'phrasal_verb' ? 'selected' : ''}>Phrasal verbs (${summary?.byKind?.phrasal_verb || 0})</option>
            <option value="expression" ${r.kind === 'expression' ? 'selected' : ''}>Expressions (${summary?.byKind?.expression || 0})</option>
            <option value="slang" ${r.kind === 'slang' ? 'selected' : ''}>Slang (${summary?.byKind?.slang || 0})</option>
            <option value="word" ${r.kind === 'word' ? 'selected' : ''}>Words (${summary?.byKind?.word || 0})</option>
          </select>
          ${
            platforms.length > 1
              ? `<select class="ch-select-sm" data-ch-bank-filter="platform" aria-label="Filter by platform">
                  <option value="all" ${r.platform === 'all' ? 'selected' : ''}>All platforms</option>
                  ${platforms.map((p) => `<option value="${esc(p.platform)}" ${r.platform.toLowerCase() === p.platform.toLowerCase() ? 'selected' : ''}>${esc(p.platform)} (${p.itemCount})</option>`).join('')}
                </select>`
              : ''
          }
          ${
            channels.length > 0
              ? `<select class="ch-select-sm" data-ch-bank-filter="channel" aria-label="Filter by creator">
                  <option value="" ${!r.channelId ? 'selected' : ''}>All creators</option>
                  ${channels.map((c) => `<option value="${esc(c.id)}" ${r.channelId === c.id ? 'selected' : ''}>${esc(c.title)} (${c.itemCount})</option>`).join('')}
                </select>`
              : ''
          }
          <input class="ch-search ch-bank-search" type="search" placeholder="Search expressions, translations, notes…" value="${esc(r.q)}" data-ch-review-search aria-label="Search Study Bank">
        </div>
      </div>`;
    }

    function renderMaskedBlock(item, innerHtml) {
      const isMasked = r.blurMask && !r.revealedIds.has(item.id);
      if (!isMasked) return innerHtml;
      return `<div class="ch-recall-blur" data-ch-unblur="${esc(item.id)}" role="button" tabindex="0" title="Click to reveal">${innerHtml}<span class="ch-recall-blur-hint">Tap to reveal</span></div>`;
    }

    function renderCardItem(item) {
      const hasClip = Boolean(reviewItemYtId(item));
      const expanded = r.expandedIds.has(item.id);
      const menuOpen = r.openCardMenuId === item.id;
      const examples = Array.isArray(item.examples) ? item.examples : [];
      const reviewedNow = r.sessionReviewedIds.has(item.id);

      const meaningHtml = `${item.translation ? `<p class="ch-bank-tr" dir="auto">${esc(item.translation)}</p>` : ''}
        ${item.meaning ? `<p class="ch-bank-meaning" dir="auto">${esc(item.meaning)}</p>` : ''}`;

      return `<article class="ch-bank-card ${reviewedNow ? 'is-reviewed-now' : ''}" data-review-card="${esc(item.id)}">
        <div class="ch-bank-card-head">
          <div class="ch-bank-card-title-wrap">
            <div class="ch-bank-title-row">
              <h3 class="ch-bank-term" dir="ltr">${esc(item.text)}</h3>
              <button type="button" class="ch-star-btn ${item.isFavorite ? 'is-on' : ''}" data-ch-toggle-star="${esc(item.id)}" title="${item.isFavorite ? 'Starred' : 'Star expression'}" aria-label="Toggle star">${ICON.star}</button>
            </div>
            <div class="ch-bank-submeta">
              ${item.ipa ? `<span class="ch-review-ipa" dir="ltr">${esc(item.ipa)}</span>` : ''}
              <span class="ch-bank-kind-dot">${esc(kindLabel(item.kind))}</span>
            </div>
          </div>
          ${renderRevBtn(item, { reviewedInSession: reviewedNow })}
        </div>

        <div class="ch-bank-card-body">
          ${renderMaskedBlock(item, meaningHtml)}
          ${item.userNote ? `<p class="ch-bank-user-note" dir="auto">${esc(item.userNote)}</p>` : ''}
        </div>

        ${
          expanded
            ? `<div class="ch-bank-card-details">
                ${
                  examples.length
                    ? examples
                        .slice(0, 2)
                        .map(
                          (ex) => `<div class="ch-bank-ex-line">
                            <button type="button" class="ch-example-speak" data-ch-speak-text="${esc(ex.en)}" title="Pronounce example">${ICON.audio}</button>
                            <div class="ch-example-copy">
                              <span class="ch-example-en" dir="ltr">${esc(ex.en)}</span>
                              ${ex.tr ? `<span class="ch-example-tr" dir="auto">${esc(ex.tr)}</span>` : ''}
                            </div>
                          </div>`,
                        )
                        .join('')
                    : ''
                }
                ${item.focusTip ? `<p class="ch-review-focus" dir="auto">${ICON.sparkle}<span>${esc(item.focusTip)}</span></p>` : ''}
              </div>`
            : ''
        }

        <footer class="ch-bank-card-foot">
          <span class="ch-bank-origin" title="${esc(item.channelTitle)} · ${esc(cleanTitle(item.videoTitle))}">
            ${esc(item.channelTitle)}${item.videoOrderNumber ? ` · #${item.videoOrderNumber}` : ''}
          </span>
          <div class="ch-bank-foot-tools">
            <button type="button" class="ch-mini-pill" data-ch-speak-text="${esc(item.text)}" title="Pronounce">${ICON.audio}</button>
            ${
              hasClip
                ? `<button type="button" class="ch-mini-pill is-clip" data-ch-hear="${esc(item.id)}" title="Watch clip (${esc(fmtExactTime(item.startSec))})">${ICON.play}<span>${esc(fmtClipRange(item.startSec, item.endSec))}</span></button>`
                : ''
            }
            ${
              examples.length || item.focusTip
                ? `<button type="button" class="ch-mini-pill ${expanded ? 'is-on' : ''}" data-ch-expand-card="${esc(item.id)}">${expanded ? 'Less' : 'Examples'}</button>`
                : ''
            }
            <div class="ch-menu-wrap">
              <button type="button" class="ch-mini-pill" data-ch-card-menu="${esc(item.id)}" aria-expanded="${menuOpen}" title="Item actions">${ICON.more}</button>
              ${
                menuOpen
                  ? `<div class="ch-menu-pop is-card-pop" role="menu">
                      <button type="button" role="menuitem" data-ch-open-detail="${esc(item.id)}">Edit &amp; Details</button>
                      <button type="button" role="menuitem" data-ch-ask-ai="${esc(item.id)}">${ICON.sparkle}<span>Ask AI Coach</span></button>
                      <button type="button" role="menuitem" data-ch-review-vault="${esc(item.id)}">${ICON.plus}<span>Save to Vocabulary</span></button>
                      ${(item.reviewCount || 1) > 1 ? `<button type="button" role="menuitem" data-ch-undo-review="${esc(item.id)}">Undo last review (-1)</button>` : ''}
                      <button type="button" role="menuitem" class="is-danger" data-ch-review-del="${esc(item.id)}">${ICON.trash}<span>Remove</span></button>
                    </div>`
                  : ''
              }
            </div>
          </div>
        </footer>
      </article>`;
    }

    function renderListView() {
      return `<div class="ch-bank-list">${r.items
        .map((item) => {
          const expanded = r.expandedIds.has(item.id);
          const hasClip = Boolean(reviewItemYtId(item));
          const reviewedNow = r.sessionReviewedIds.has(item.id);
          const examples = Array.isArray(item.examples) ? item.examples : [];
          const trCopy = `<span class="ch-bank-list-tr" dir="auto">${esc(item.translation || item.meaning || '')}</span>`;

          return `<article class="ch-bank-list-row ${reviewedNow ? 'is-reviewed-now' : ''}" data-review-card="${esc(item.id)}">
            <div class="ch-bank-list-main">
              ${renderRevBtn(item, { size: 'sm', reviewedInSession: reviewedNow })}
              <button type="button" class="ch-bank-list-copy" data-ch-expand-card="${esc(item.id)}" aria-expanded="${expanded}">
                <div class="ch-bank-list-expr">
                  <strong dir="ltr">${esc(item.text)}</strong>
                  ${item.ipa ? `<span class="ch-review-ipa" dir="ltr">${esc(item.ipa)}</span>` : ''}
                </div>
                ${renderMaskedBlock(item, trCopy)}
              </button>
              <div class="ch-bank-list-tools">
                <button type="button" class="ch-star-btn ${item.isFavorite ? 'is-on' : ''}" data-ch-toggle-star="${esc(item.id)}" title="Star">${ICON.star}</button>
                <button type="button" class="ch-mini-pill" data-ch-speak-text="${esc(item.text)}" title="Speak">${ICON.audio}</button>
                ${hasClip ? `<button type="button" class="ch-mini-pill is-clip" data-ch-hear="${esc(item.id)}" title="Watch clip">${ICON.play}</button>` : ''}
                <button type="button" class="ch-mini-pill" data-ch-open-detail="${esc(item.id)}" title="Edit & details">${ICON.more}</button>
              </div>
            </div>
            ${
              expanded
                ? `<div class="ch-bank-list-drawer">
                    ${item.meaning ? `<p class="ch-bank-meaning" dir="auto">${esc(item.meaning)}</p>` : ''}
                    ${item.usageNote ? `<p class="ch-muted" dir="auto">${esc(item.usageNote)}</p>` : ''}
                    ${examples
                      .slice(0, 2)
                      .map(
                        (ex) => `<div class="ch-bank-ex-line">
                          <button type="button" class="ch-example-speak" data-ch-speak-text="${esc(ex.en)}">${ICON.audio}</button>
                          <div class="ch-example-copy"><span class="ch-example-en" dir="ltr">${esc(ex.en)}</span>${ex.tr ? `<span class="ch-example-tr" dir="auto">${esc(ex.tr)}</span>` : ''}</div>
                        </div>`,
                      )
                      .join('')}
                    ${item.focusTip ? `<p class="ch-review-focus" dir="auto">${ICON.sparkle}<span>${esc(item.focusTip)}</span></p>` : ''}
                    <div class="ch-bank-list-drawer-meta">
                      <span>${esc(item.channelTitle)} · ${esc(cleanTitle(item.videoTitle))}</span>
                      <button type="button" class="ch-mini-pill" data-ch-ask-ai="${esc(item.id)}">${ICON.sparkle}<span>Ask AI</span></button>
                      <button type="button" class="ch-mini-pill" data-ch-review-vault="${esc(item.id)}">${ICON.plus}<span>Vocabulary</span></button>
                      <button type="button" class="ch-mini-pill is-danger" data-ch-review-del="${esc(item.id)}">${ICON.trash}</button>
                    </div>
                  </div>`
                : ''
            }
          </article>`;
        })
        .join('')}</div>`;
    }

    function renderTableView() {
      const selectedCount = r.selectedIds.size;
      const allSelected = r.items.length > 0 && r.items.every((it) => r.selectedIds.has(it.id));

      return `${
        selectedCount > 0
          ? `<div class="ch-bulk-bar">
              <span><b>${selectedCount}</b> selected</span>
              <div class="ch-bulk-actions">
                <button type="button" class="ch-btn ch-btn-primary ch-btn-sm" data-ch-bulk="log_review">+1 Reviewed</button>
                <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-bulk="favorite">Star</button>
                <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-bulk="delete">Delete</button>
                <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-bulk="clear">Clear</button>
              </div>
            </div>`
          : ''
      }
      <div class="ch-table-wrap">
        <table class="ch-table">
          <thead>
            <tr>
              <th class="ch-th-chk"><input type="checkbox" data-ch-select-all ${allSelected ? 'checked' : ''} aria-label="Select all"></th>
              <th>Reviews</th>
              <th>Expression</th>
              <th>Meaning / Translation</th>
              <th>Source</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${r.items
              .map((item) => {
                const hasClip = Boolean(reviewItemYtId(item));
                const checked = r.selectedIds.has(item.id);
                const trText = `<span class="ch-bank-tr" dir="auto">${esc(item.translation || item.meaning || '—')}</span>`;
                return `<tr class="${checked ? 'is-selected' : ''}" data-review-card="${esc(item.id)}">
                  <td><input type="checkbox" data-ch-select-row="${esc(item.id)}" ${checked ? 'checked' : ''} aria-label="Select ${esc(item.text)}"></td>
                  <td>${renderRevBtn(item, { size: 'sm', reviewedInSession: r.sessionReviewedIds.has(item.id) })}</td>
                  <td>
                    <div class="ch-table-expr">
                      <strong dir="ltr">${esc(item.text)}</strong>
                      ${item.ipa ? `<small class="ch-review-ipa" dir="ltr">${esc(item.ipa)}</small>` : ''}
                    </div>
                  </td>
                  <td>${renderMaskedBlock(item, trText)}</td>
                  <td><span class="ch-table-src">${esc(item.channelTitle)}${item.videoOrderNumber ? ` #${item.videoOrderNumber}` : ''}</span></td>
                  <td>
                    <div class="ch-table-tools">
                      <button type="button" class="ch-mini-pill" data-ch-speak-text="${esc(item.text)}" title="Speak">${ICON.audio}</button>
                      ${hasClip ? `<button type="button" class="ch-mini-pill is-clip" data-ch-hear="${esc(item.id)}" title="Clip">${ICON.play}</button>` : ''}
                      <button type="button" class="ch-mini-pill" data-ch-open-detail="${esc(item.id)}" title="Details">${ICON.more}</button>
                    </div>
                  </td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>`;
    }

    function renderDeckView() {
      syncDeckPool();
      if (!deck.items.length) {
        return `<div class="ch-empty ch-empty-inline"><h2>No expressions for Deck</h2><p>Adjust your filters or extract idioms from a video first.</p></div>`;
      }
      const item = deck.items[deck.idx] || deck.items[0];
      const ytId = reviewItemYtId(item);
      const examples = Array.isArray(item.examples) ? item.examples : [];
      const promptMain = deck.reverse
        ? `<div class="ch-deck-prompt" dir="auto">${esc(item.translation || item.meaning || item.text)}</div>`
        : `<div class="ch-deck-prompt" dir="ltr">${esc(item.text)}</div>${item.ipa ? `<div class="ch-review-ipa" dir="ltr">${esc(item.ipa)}</div>` : ''}`;

      const backHtml = `<div class="ch-deck-back-body">
        ${deck.reverse ? `<div class="ch-deck-answer-en" dir="ltr"><strong>${esc(item.text)}</strong>${item.ipa ? ` <span class="ch-review-ipa">${esc(item.ipa)}</span>` : ''}</div>` : ''}
        ${!deck.reverse && item.translation ? `<p class="ch-deck-tr" dir="auto">${esc(item.translation)}</p>` : ''}
        ${item.meaning ? `<p class="ch-deck-meaning" dir="auto">${esc(item.meaning)}</p>` : ''}
        ${
          examples.length
            ? `<div class="ch-deck-examples">${examples
                .slice(0, 2)
                .map(
                  (ex) => `<div class="ch-bank-ex-line">
                    <button type="button" class="ch-example-speak" data-ch-speak-text="${esc(ex.en)}">${ICON.audio}</button>
                    <div class="ch-example-copy"><span class="ch-example-en" dir="ltr">${esc(ex.en)}</span>${ex.tr ? `<span class="ch-example-tr" dir="auto">${esc(ex.tr)}</span>` : ''}</div>
                  </div>`,
                )
                .join('')}</div>`
            : ''
        }
        ${item.focusTip ? `<p class="ch-review-focus" dir="auto">${ICON.sparkle}<span>${esc(item.focusTip)}</span></p>` : ''}
      </div>`;

      return `<div class="ch-deck-stage">
        <div class="ch-deck-controls">
          <span class="ch-deck-counter ltr-num"><b>${deck.idx + 1}</b> / ${deck.items.length} · Reviewed ${deck.doneCount} this session</span>
          <div class="ch-deck-pills">
            <button type="button" class="ch-pill-toggle ${deck.lowestOnly ? 'active' : ''}" data-ch-deck="toggle-lowest">Lowest tier (${r.summary?.minReviewCount || 1}×)</button>
            <button type="button" class="ch-pill-toggle ${deck.reverse ? 'active' : ''}" data-ch-deck="toggle-reverse">Reverse</button>
            <button type="button" class="ch-pill-toggle ${deck.autoSpeak ? 'active' : ''}" data-ch-deck="toggle-autospeak">${ICON.audio}<span>Auto</span></button>
            <button type="button" class="ch-pill-toggle" data-ch-deck="shuffle">Shuffle</button>
          </div>
        </div>

        <article class="ch-deck-card ${deck.flipped ? 'is-flipped' : ''}">
          <div class="ch-deck-card-top">
            <span class="ch-bank-kind-dot">${esc(kindLabel(item.kind))} · ${esc(item.channelTitle)}</span>
            ${renderRevBtn(item, { reviewedInSession: r.sessionReviewedIds.has(item.id) })}
          </div>
          <div class="ch-deck-front" data-ch-deck="flip">
            ${promptMain}
            <div class="ch-deck-audio-row" data-stop-flip>
              <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-speak-text="${esc(item.text)}">${ICON.audio}<span>Speak</span></button>
              <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-deck="speak-slow">0.75×</button>
              ${ytId ? `<button type="button" class="ch-btn ch-btn-ghost ch-btn-sm ${deck.clipOpen ? 'is-active' : ''}" data-ch-deck="toggle-clip">${ICON.play}<span>${deck.clipOpen ? 'Hide Clip' : 'Video Clip'}</span></button>` : ''}
            </div>
          </div>

          ${
            deck.clipOpen && ytId
              ? `<div class="ch-deck-clip-wrap"><div class="ch-rapid-clip-frame" id="ch-deck-yt-slot">${deck.clipError ? `<div class="ch-mini-fallback"><a class="ch-btn ch-btn-primary ch-btn-sm" href="${esc(item.videoSourceUrl)}" target="_blank" rel="noopener">Watch on YouTube</a></div>` : ''}</div></div>`
              : ''
          }

          ${
            deck.flipped
              ? backHtml
              : `<button type="button" class="ch-deck-reveal-btn" data-ch-deck="flip">Reveal Answer <kbd>Space</kbd></button>`
          }
        </article>

        <div class="ch-deck-nav">
          <button type="button" class="ch-btn ch-btn-ghost" data-ch-deck="prev">${ICON.back}<span>Prev</span></button>
          <button type="button" class="ch-btn ch-btn-primary" data-ch-deck="log-next">${ICON.check}<span>Reviewed (+1) &amp; Next</span></button>
          <button type="button" class="ch-btn ch-btn-ghost" data-ch-deck="next"><span>Skip</span></button>
        </div>
      </div>`;
    }

    function renderSprintView() {
      if (!sprint.active || !sprint.questions.length) startSprintRound(false);
      if (!sprint.questions.length) {
        return `<div class="ch-empty ch-empty-inline"><h2>Need at least 1 expression for Sprint</h2><p>Extract or add expressions first to start an active-recall Sprint.</p></div>`;
      }

      if (sprint.finished) {
        const total = sprint.questions.length;
        const pct = Math.round((sprint.score / total) * 100);
        return `<div class="ch-sprint-done">
          <div class="ch-rapid-done-icon">${ICON.check}</div>
          <span class="ch-eyebrow">Sprint Complete</span>
          <h2>${sprint.score} / ${total} Recalled (${pct}%)</h2>
          <p>${sprint.bestCombo > 1 ? `Best combo streak: ${sprint.bestCombo} in a row. ` : ''}Every correct expression gained +1 review count.</p>
          <button type="button" class="ch-btn ch-btn-primary" data-ch-sprint="restart">${ICON.bolt}<span>New Sprint Round</span></button>
        </div>`;
      }

      const q = sprint.questions[sprint.idx];
      const item = q.item;
      const total = sprint.questions.length;
      const pct = Math.round(((sprint.idx + 1) / total) * 100);

      let promptHtml = '';
      if (q.mode === 'choice') {
        promptHtml = `<span class="ch-eyebrow">Meaning Match</span>
          <h2 class="ch-sprint-term" dir="ltr">${esc(item.text)}</h2>
          <div class="ch-sprint-audio-line">
            ${item.ipa ? `<span class="ch-review-ipa">${esc(item.ipa)}</span>` : ''}
            <button type="button" class="ch-mini-pill" data-ch-speak-text="${esc(item.text)}">${ICON.audio}<span>Speak</span></button>
          </div>
          <div class="ch-sprint-options">
            ${q.options
              .map((opt, i) => {
                let cls = 'ch-sprint-opt';
                if (sprint.answered) {
                  if (i === q.correctIdx) cls += ' is-correct';
                  else if (i === sprint.selectedOption) cls += ' is-wrong';
                }
                return `<button type="button" class="${cls}" data-ch-sprint-opt="${i}" ${sprint.answered ? 'disabled' : ''}>
                  <kbd>${i + 1}</kbd><span dir="auto">${esc(opt.label)}</span>
                </button>`;
              })
              .join('')}
          </div>`;
      } else if (q.mode === 'cloze') {
        promptHtml = `<span class="ch-eyebrow">Context Cloze</span>
          <p class="ch-sprint-cloze" dir="ltr">“${esc(q.clozeSentence)}”</p>
          ${q.clozeTr ? `<p class="ch-muted" dir="auto">${esc(q.clozeTr)}</p>` : ''}
          ${
            sprint.answered
              ? `<div class="ch-sprint-reveal-box"><strong dir="ltr">${esc(item.text)}</strong><p dir="auto">${esc(item.translation || item.meaning)}</p></div>`
              : `<div class="ch-sprint-recall-actions">
                  <button type="button" class="ch-btn ch-btn-primary" data-ch-sprint="know">I Know It (+1)</button>
                  <button type="button" class="ch-btn ch-btn-ghost" data-ch-sprint="dont-know">Show Answer</button>
                </div>`
          }`;
      } else {
        promptHtml = `<span class="ch-eyebrow">Audio Recall</span>
          <div class="ch-sprint-audio-hero">
            <button type="button" class="ch-btn ch-btn-primary" data-ch-speak-text="${esc(item.text)}">${ICON.audio}<span>Play Pronunciation</span></button>
          </div>
          ${
            sprint.answered
              ? `<div class="ch-sprint-reveal-box"><strong dir="ltr">${esc(item.text)}</strong><p dir="auto">${esc(item.translation || item.meaning)}</p></div>`
              : `<div class="ch-sprint-recall-actions">
                  <button type="button" class="ch-btn ch-btn-primary" data-ch-sprint="know">Recalled It (+1)</button>
                  <button type="button" class="ch-btn ch-btn-ghost" data-ch-sprint="dont-know">Reveal Expression</button>
                </div>`
          }`;
      }

      return `<div class="ch-sprint-stage">
        <div class="ch-sprint-head">
          <span class="ltr-num"><b>${sprint.idx + 1}</b> / ${total}</span>
          <div class="ch-rapid-bar"><i style="width:${pct}%"></i></div>
          <span class="ch-sprint-combo ${sprint.combo >= 2 ? 'is-hot' : ''}">${ICON.bolt}<span>${sprint.combo} streak</span></span>
        </div>
        <article class="ch-sprint-card">
          ${promptHtml}
          ${
            sprint.answered
              ? `<div class="ch-sprint-next-row"><button type="button" class="ch-btn ch-btn-primary" data-ch-sprint="next"><span>${sprint.idx + 1 >= total ? 'Finish Sprint' : 'Next Question'}</span></button></div>`
              : ''
          }
        </article>
      </div>`;
    }

    function renderDetailSheet() {
      if (!r.detailItemId) return '';
      const item = findItem(r.detailItemId);
      if (!item) return '';
      const ytId = reviewItemYtId(item);
      return `<div class="ch-drawer-sheet-wrap" data-ch-act="close-detail-sheet">
        <aside class="ch-detail-sheet" role="dialog" aria-label="Edit and study expression" data-stop>
          <header class="ch-detail-sheet-head">
            <div>
              <span class="ch-eyebrow">${esc(item.channelTitle)} · ${esc(kindLabel(item.kind))}</span>
              <h2 dir="ltr">${esc(item.text)}</h2>
            </div>
            <button type="button" class="ch-icon-btn" data-ch-act="close-detail-sheet" aria-label="Close">${ICON.close}</button>
          </header>

          <div class="ch-detail-sheet-bar">
            ${renderRevBtn(item, { size: 'lg', reviewedInSession: r.sessionReviewedIds.has(item.id) })}
            <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-speak-text="${esc(item.text)}">${ICON.audio}<span>Speak</span></button>
            ${ytId ? `<button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-hear="${esc(item.id)}">${ICON.play}<span>Clip</span></button>` : ''}
            <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-ask-ai="${esc(item.id)}">${ICON.sparkle}<span>Ask AI</span></button>
            <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-review-vault="${esc(item.id)}">${ICON.plus}<span>Vocabulary</span></button>
          </div>

          <form class="ch-form ch-edit-item-form" data-ch-edit-item="${esc(item.id)}">
            <label class="ch-field"><span>Expression</span><input name="text" value="${esc(item.text)}" required></label>
            <div class="ch-form-row">
              <label class="ch-field"><span>IPA</span><input name="ipa" value="${esc(item.ipa)}"></label>
              <label class="ch-field"><span>Review Count</span><input type="number" min="1" name="reviewCount" value="${Math.max(1, Number(item.reviewCount) || 1)}"></label>
            </div>
            <label class="ch-field"><span>Translation</span><input name="translation" value="${esc(item.translation)}" dir="auto"></label>
            <label class="ch-field"><span>Meaning / Nuance</span><textarea name="meaning" rows="2" dir="auto">${esc(item.meaning)}</textarea></label>
            <label class="ch-field"><span>Pronunciation Tip</span><textarea name="focusTip" rows="2" dir="auto">${esc(item.focusTip)}</textarea></label>
            <label class="ch-field"><span>Personal Memory Note</span><textarea name="userNote" rows="2" placeholder="Write a personal cue or reminder..." dir="auto">${esc(item.userNote)}</textarea></label>
            <div class="ch-sheet-actions">
              <button type="button" class="ch-btn ch-btn-ghost is-danger" data-ch-review-del="${esc(item.id)}">Delete</button>
              <button type="submit" class="ch-btn ch-btn-primary">Save Changes</button>
            </div>
          </form>
        </aside>
      </div>`;
    }

    function renderQuickAddModal() {
      if (!r.quickAddOpen) return '';
      return `<div class="ch-sheet-wrap" data-ch-act="close-quick-add">
        <div class="ch-sheet" role="dialog" aria-label="Add expression to Study Bank" data-stop>
          <h2>Add to Study Bank</h2>
          <p class="ch-muted">Starts at 1× reviewed and enters your least-reviewed-first rotation immediately.</p>
          <form class="ch-form" id="ch-quick-add-form">
            <input name="text" placeholder="Expression or idiom (e.g. Play it by ear)" required aria-label="Expression">
            <div class="ch-form-row">
              <select name="kind" aria-label="Type">
                <option value="idiom">Idiom</option>
                <option value="phrasal_verb">Phrasal verb</option>
                <option value="expression">Expression</option>
                <option value="slang">Slang</option>
                <option value="word">Word</option>
              </select>
              <input name="ipa" placeholder="IPA (optional)" aria-label="IPA">
            </div>
            <input name="translation" placeholder="${esc(getTranslationPref().displayLabel)} translation" dir="auto" aria-label="Translation">
            <textarea name="meaning" rows="2" placeholder="Meaning / nuance (optional)" dir="auto" aria-label="Meaning"></textarea>
            <input name="exampleEn" placeholder="Example sentence (optional)" aria-label="Example sentence">
            <input name="userNote" placeholder="Personal memory note (optional)" aria-label="Personal note">
            <div class="ch-sheet-actions">
              <button type="button" class="ch-btn ch-btn-ghost" data-ch-act="close-quick-add">Cancel</button>
              <button type="submit" class="ch-btn ch-btn-primary">${ICON.plus}<span>Save (1×)</span></button>
            </div>
          </form>
        </div>
      </div>`;
    }

    function render() {
      const summary = r.summary;
      if (!summary && r.loading) return `<div class="ch-loading"><span class="ch-spinner"></span></div>`;

      const aiDrawer = r.aiDrawerOpen
        ? `<div class="ch-ai-drawer ch-settings-panel">
            <div class="ch-lang-drawer">
              <div class="ch-lang-drawer-head">
                <span>Translation language &amp; dialect</span>
                <span id="ch-review-lang-scope" class="ch-lang-scope"></span>
                <button type="button" id="ch-review-lang-reset" class="tp-reset-btn tp-reset-btn--inline" hidden>Use Global</button>
              </div>
              <div class="tp-dual-row">
                <select id="ch-review-lang-select" class="ch-select-sm" aria-label="Translation language"></select>
                <select id="ch-review-dialect-select" class="ch-select-sm tp-dialect-select" aria-label="Translation dialect"></select>
              </div>
            </div>
            <div id="ch-review-ai-slot"></div>
          </div>`
        : '';

      const pendingNote =
        summary && summary.pendingVideos > 0
          ? `<div class="ch-review-pending">
              <span class="ch-btn-spin"></span>
              <span>AI is extracting expressions from ${summary.pendingVideos} item${summary.pendingVideos === 1 ? '' : 's'}…</span>
              <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="extract-pending-now">${ICON.sparkle}<span>Retry now</span></button>
            </div>`
          : '';

      let body = '';
      if (r.loading && !r.items.length) {
        body = `<div class="ch-loading"><span class="ch-spinner"></span></div>`;
      } else if (!r.items.length) {
        body = `<div class="ch-empty ch-empty-inline">
          <div class="ch-empty-orb">${ICON.shelf}</div>
          <h2>${summary && summary.totalItems > 0 ? 'No expressions matched this filter' : 'Build your Study Bank'}</h2>
          <p>${
            summary && summary.totalItems > 0
              ? 'Try clearing filters or switching tiers.'
              : 'Extract expressions from any video in Creator Radar or add your own directly.'
          }</p>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
            <button type="button" class="ch-btn ch-btn-primary" data-ch-act="open-quick-add">${ICON.plus}<span>Add Expression</span></button>
            <button type="button" class="ch-btn ch-btn-ghost" data-ch-surface="channels">${ICON.grid}<span>Browse Creators</span></button>
          </div>
        </div>`;
      } else if (r.viewMode === 'list') {
        body = renderListView();
      } else if (r.viewMode === 'table') {
        body = renderTableView();
      } else if (r.viewMode === 'deck') {
        body = renderDeckView();
      } else if (r.viewMode === 'sprint') {
        body = renderSprintView();
      } else {
        body = `<div class="ch-bank-grid">${r.items.map(renderCardItem).join('')}</div>`;
      }

      const hasMore =
        r.viewMode !== 'deck' &&
        r.viewMode !== 'sprint' &&
        r.pagination &&
        r.pagination.page < r.pagination.totalPages;

      return `<section class="ch-review">
        ${renderBalanceStrip(summary)}
        ${aiDrawer}
        ${renderToolbar(summary)}
        ${pendingNote}
        ${body}
        ${hasMore ? `<div class="ch-more-wrap" id="ch-review-sentinel"><button type="button" class="ch-btn ch-btn-ghost" data-ch-act="review-more" ${r.loading ? 'disabled' : ''}>${r.loading ? '<span class="ch-btn-spin"></span><span>Loading…</span>' : `${ICON.down}<span>Load more</span>`}</button></div>` : ''}
        ${renderDetailSheet()}
        ${renderQuickAddModal()}
      </section>`;
    }

    function mountDeckClipIfOpen() {
      if (r.viewMode !== 'deck' || !deck.clipOpen || deck.clipError) return;
      const item = deck.items[deck.idx];
      const ytId = reviewItemYtId(item);
      const slot = document.getElementById('ch-deck-yt-slot');
      if (!slot || !ytId || !deckYt) return;
      void deckYt.mount(slot, ytId, {
        startSec: Number(item.startSec) || 0,
        endSec: Number(item.endSec) || 0,
        clipId: item.id,
        autoplay: true,
        onError: () => {
          deck.clipError = true;
          onRenderMain();
        },
      });
    }

    /* ---------- Floating Movie-Clip Mini-Player ---------- */

    function ensureMiniHost() {
      let host = document.getElementById('ch-mini-host');
      if (!host) {
        host = document.createElement('div');
        host.id = 'ch-mini-host';
        host.className = 'ch-host ch-mini-host';
        host.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-ch-mini-act],[data-ch-speak-text]');
          if (!btn) return;
          if (btn.dataset.chSpeakText) {
            speech?.speak(btn.dataset.chSpeakText, { buttonEl: btn });
            return;
          }
          const act = btn.dataset.chMiniAct;
          if (act === 'close') closeMiniPlayer();
          else if (act === 'replay' && mini.item) {
            miniYt?.seekAndPlay(mini.item.startSec || 0, mini.item.endSec || 0, { clipId: mini.item.id });
          }
        });
        document.body.appendChild(host);
      }
      return host;
    }

    function renderMiniPlayer() {
      const host = ensureMiniHost();
      if (!mini.open || !mini.item) {
        miniYt?.destroy();
        host.innerHTML = '';
        return;
      }
      const item = mini.item;
      const ytId = reviewItemYtId(item);
      const start = Number(item.startSec) || 0;
      const end = Number(item.endSec) || 0;

      host.innerHTML = `<aside class="ch-mini" role="dialog" aria-label="Clip player" style="--ch-accent:${esc(item.channelAccentColor || 'var(--ap-blue)')}">
        <header class="ch-mini-head">
          <span class="ch-mini-live">${ICON.play}<b>Clip${end > start || start > 0 ? ` · ${esc(fmtClipRange(start, end))}` : ''}</b></span>
          <div class="ch-mini-head-btns">
            <button type="button" class="ch-icon-btn ch-icon-btn-sm" data-ch-mini-act="replay" title="Replay clip">${ICON.reset}</button>
            <button type="button" class="ch-icon-btn ch-icon-btn-sm" data-ch-mini-act="close" title="Close">${ICON.close}</button>
          </div>
        </header>
        <div class="ch-mini-frame" id="ch-mini-yt-slot">
          ${
            !ytId || mini.error
              ? `<div class="ch-mini-fallback"><p>Inline embed unavailable.</p><a class="ch-btn ch-btn-primary ch-btn-sm" href="${esc(item.videoSourceUrl)}${start > 0 ? `?t=${Math.floor(start)}` : ''}" target="_blank" rel="noopener">${ICON.ext}<span>Open Source</span></a></div>`
              : ''
          }
        </div>
        <footer class="ch-mini-foot">
          <div class="ch-mini-foot-top">
            <span class="ch-kind-chip is-${esc(item.kind)}">${esc(kindLabel(item.kind))}</span>
            <button type="button" class="ch-speak-pill" data-ch-speak-text="${esc(item.text)}">${ICON.audio}<span>Speak</span></button>
          </div>
          <strong dir="ltr">${esc(item.text)}</strong>
          ${item.translation ? `<span class="ch-mini-tr" dir="auto">${esc(item.translation)}</span>` : ''}
          <small>${esc(item.channelTitle)} · #${item.videoOrderNumber || 1}</small>
        </footer>
      </aside>`;

      if (ytId && !mini.error && miniYt) {
        const slot = document.getElementById('ch-mini-yt-slot');
        void miniYt.mount(slot, ytId, {
          startSec: start,
          endSec: end,
          clipId: item.id,
          autoplay: true,
          onError: () => {
            mini.error = true;
            renderMiniPlayer();
          },
        });
      }
    }

    function openMiniPlayer(item) {
      if (!item) return;
      mini.open = true;
      mini.item = item;
      mini.error = false;
      renderMiniPlayer();
    }

    function closeMiniPlayer() {
      mini.open = false;
      mini.item = null;
      mini.error = false;
      miniYt?.destroy();
      const host = document.getElementById('ch-mini-host');
      if (host) host.innerHTML = '';
    }

    /* ---------- Fullscreen Rapid Review Mode ---------- */

    function ensureRapidHost() {
      let host = document.getElementById('ch-rapid-host');
      if (!host) {
        host = document.createElement('div');
        host.id = 'ch-rapid-host';
        host.className = 'ch-host';
        host.addEventListener('click', onRapidClick);
        document.body.appendChild(host);
      }
      return host;
    }

    async function startRapidReview(opts = {}) {
      if (!deps.getUser()) return;
      closeMiniPlayer();
      const res = await guarded(() =>
        api.getReview({
          channelId: opts.channelId !== undefined ? opts.channelId : r.channelId,
          kind: opts.kind || (r.kind === 'all' ? undefined : r.kind),
          tier: opts.lowestOnly ? 'lowest' : undefined,
          sort: 'least_reviewed',
          limit: 80,
        }),
      );
      let items = res?.items || [];
      if (!items.length) {
        toast('Extract or add expressions first to start Rapid Review.');
        return;
      }

      rapid.open = true;
      rapid.items = items;
      rapid.idx = 0;
      rapid.revealed = !rapid.activeRecall;
      rapid.clipOpen = false;
      rapid.clipError = false;
      rapid.reviewed = 0;
      rapid.done = false;
      document.body.classList.add('ch-player-lock');
      renderRapid();
      if (rapid.autoSpeak) setTimeout(() => speakCurrentRapid(), 120);
    }

    function closeRapid() {
      if (!rapid.open) return;
      rapid.open = false;
      rapid.clipOpen = false;
      rapidYt?.destroy();
      speech?.stop();
      document.body.classList.remove('ch-player-lock');
      const host = document.getElementById('ch-rapid-host');
      if (host) host.innerHTML = '';
      if (deps.isReviewSurface()) void load({ reset: true, silent: true });
    }

    function speakCurrentRapid(rateOverride) {
      const item = rapid.items[rapid.idx];
      if (!item) return;
      const btn = document.querySelector('#ch-rapid-speak-main');
      speech?.speak(item.text, { rate: rateOverride || rapid.rate, buttonEl: btn });
    }

    function mountRapidClipIfOpen() {
      if (!rapid.open || !rapid.clipOpen || rapid.clipError) return;
      const item = rapid.items[rapid.idx];
      const ytId = reviewItemYtId(item);
      const slot = document.getElementById('ch-rapid-yt-slot');
      if (!slot || !ytId || !rapidYt) return;
      void rapidYt.mount(slot, ytId, {
        startSec: Number(item.startSec) || 0,
        endSec: Number(item.endSec) || 0,
        clipId: item.id,
        autoplay: true,
        rate: rapid.rate,
        onError: () => {
          rapid.clipError = true;
          renderRapid();
        },
      });
    }

    function stepRapid(delta) {
      rapidYt?.destroy();
      rapid.clipOpen = false;
      rapid.clipError = false;
      const next = rapid.idx + delta;
      if (next >= rapid.items.length) {
        rapid.done = true;
        renderRapid();
        if (global.FlaptapCelebrate && rapid.reviewed > 0) {
          global.FlaptapCelebrate.trigger({
            title: `${rapid.reviewed} Expressions Reviewed`,
            subtitle: 'Study Bank counts incremented and balanced.',
            durationMs: 3600,
          });
        }
        return;
      }
      if (next < 0) return;
      rapid.idx = next;
      rapid.revealed = !rapid.activeRecall;
      renderRapid();
      if (rapid.autoSpeak) setTimeout(() => speakCurrentRapid(), 110);
    }

    async function completeRapidCurrent() {
      const item = rapid.items[rapid.idx];
      if (!item) return;
      rapid.reviewed += 1;
      void logReview(item.id, { silentToast: true });
      stepRapid(1);
    }

    function renderRapid() {
      const host = ensureRapidHost();
      if (!rapid.open) {
        rapidYt?.destroy();
        host.innerHTML = '';
        return;
      }
      if (rapid.done) {
        host.innerHTML = `<div class="ch-rapid-overlay" role="dialog" aria-modal="true" aria-label="Rapid Review complete">
          <div class="ch-rapid-done">
            <div class="ch-rapid-done-icon">${ICON.check}</div>
            <span class="ch-eyebrow">Session Complete</span>
            <h2>${rapid.reviewed} expression${rapid.reviewed === 1 ? '' : 's'} reviewed</h2>
            <p>Your least-reviewed queue is updated and balanced.</p>
            <div class="ch-rapid-done-actions">
              <button type="button" class="ch-btn ch-btn-primary" data-ch-rapid="restart">${ICON.bolt}<span>Review Again</span></button>
              <button type="button" class="ch-btn ch-btn-ghost" data-ch-rapid="close">Back to Study Bank</button>
            </div>
          </div>
        </div>`;
        return;
      }

      const item = rapid.items[rapid.idx];
      const total = rapid.items.length;
      const pct = Math.round(((rapid.idx + 1) / total) * 100);
      const ytId = reviewItemYtId(item);
      const examples = Array.isArray(item.examples) ? item.examples : [];

      host.innerHTML = `<div class="ch-rapid-overlay" role="dialog" aria-modal="true" aria-label="Rapid Review">
        <header class="ch-rapid-top">
          <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-rapid="close">${ICON.close}<span>Exit</span></button>
          <div class="ch-rapid-progress">
            <span><b>${rapid.idx + 1}</b> / ${total}</span>
            <div class="ch-rapid-bar"><i style="width:${pct}%"></i></div>
          </div>
          <div class="ch-rapid-toggles">
            <button type="button" class="ch-pill-toggle ${rapid.rate < 1 ? 'active' : ''}" data-ch-rapid="toggle-rate">${rapid.rate < 1 ? '0.75×' : '1.0×'}</button>
            <button type="button" class="ch-pill-toggle ${rapid.autoSpeak ? 'active' : ''}" data-ch-rapid="toggle-autospeak">${ICON.audio}<span>Auto</span></button>
            <button type="button" class="ch-pill-toggle ${rapid.activeRecall ? 'active' : ''}" data-ch-rapid="toggle-recall">Recall</button>
          </div>
        </header>

        <main class="ch-rapid-stage">
          <article class="ch-rapid-card" key="${esc(item.id)}">
            <div class="ch-rapid-card-head">
              <span class="ch-rapid-origin">${esc(kindLabel(item.kind))} · ${esc(item.channelTitle)} · #${item.videoOrderNumber || 1}</span>
              ${renderRevBtn(item, { reviewedInSession: r.sessionReviewedIds.has(item.id) })}
            </div>
            <div class="ch-rapid-front">
              <h2 class="ch-rapid-term" dir="ltr">${esc(item.text)}</h2>
              ${item.ipa ? `<div class="ch-rapid-ipa" dir="ltr">${esc(item.ipa)}</div>` : ''}
              <div class="ch-rapid-audio-row">
                <button type="button" id="ch-rapid-speak-main" class="ch-btn ch-btn-primary" data-ch-rapid="speak-main">${ICON.audio}<span>Speak</span></button>
                <button type="button" class="ch-btn ch-btn-ghost" data-ch-rapid="speak-slow">0.75× Slow</button>
                ${ytId ? `<button type="button" class="ch-btn ch-btn-ghost ${rapid.clipOpen ? 'is-active' : ''}" data-ch-rapid="toggle-clip">${ICON.play}<span>${rapid.clipOpen ? 'Hide Clip' : `Clip (${esc(fmtClipRange(item.startSec, item.endSec))})`}</span></button>` : ''}
              </div>
            </div>
            ${
              rapid.clipOpen && ytId
                ? `<div class="ch-rapid-clip-wrap"><div class="ch-rapid-clip-frame" id="ch-rapid-yt-slot">${rapid.clipError ? `<div class="ch-mini-fallback"><a class="ch-btn ch-btn-primary ch-btn-sm" href="${esc(item.videoSourceUrl)}" target="_blank" rel="noopener">Open Source</a></div>` : ''}</div></div>`
                : ''
            }
            ${
              rapid.revealed
                ? `<div class="ch-rapid-back">
                    ${item.translation ? `<p class="ch-rapid-tr" dir="auto">${esc(item.translation)}</p>` : ''}
                    ${item.meaning ? `<p class="ch-rapid-meaning" dir="auto">${esc(item.meaning)}</p>` : ''}
                    ${examples.length ? `<div class="ch-rapid-examples">${examples.map((ex) => `<div class="ch-example-row"><button type="button" class="ch-example-speak" data-ch-speak-text="${esc(ex.en)}">${ICON.audio}</button><div class="ch-example-copy"><span class="ch-example-en" dir="ltr">${esc(ex.en)}</span>${ex.tr ? `<span class="ch-example-tr" dir="auto">${esc(ex.tr)}</span>` : ''}</div></div>`).join('')}</div>` : ''}
                    ${item.focusTip ? `<p class="ch-review-focus">${ICON.sparkle}<span>${esc(item.focusTip)}</span></p>` : ''}
                  </div>`
                : `<button type="button" class="ch-rapid-reveal-btn" data-ch-rapid="reveal"><span>Show Meaning &amp; Examples</span><kbd>Space</kbd></button>`
            }
          </article>
        </main>

        <footer class="ch-rapid-foot">
          <div class="ch-rapid-nav-row">
            <button type="button" class="ch-icon-btn" data-ch-rapid="prev" ${rapid.idx <= 0 ? 'disabled' : ''} title="Previous">${ICON.back}</button>
            <button type="button" class="ch-btn ch-btn-primary" data-ch-rapid="log-next">${ICON.check}<span>Reviewed (+1) &amp; Next</span></button>
            <button type="button" class="ch-btn ch-btn-ghost" data-ch-rapid="next"><span>Skip</span></button>
          </div>
          <div class="ch-rapid-hints">
            <span><kbd>Space</kbd> Reveal</span>
            <span><kbd>Enter</kbd> +1 &amp; Next</span>
            <span><kbd>A</kbd> Speak</span>
            <span><kbd>V</kbd> Video Clip</span>
          </div>
        </footer>
      </div>`;
      mountRapidClipIfOpen();
    }

    function onRapidClick(e) {
      const speakBtn = e.target.closest('[data-ch-speak-text]');
      if (speakBtn) {
        speech?.speak(speakBtn.dataset.chSpeakText, { rate: rapid.rate, buttonEl: speakBtn });
        return;
      }
      const logBtn = e.target.closest('[data-ch-log-review]');
      if (logBtn) {
        void logReview(logBtn.dataset.chLogReview, { silentToast: true });
        return;
      }
      const actEl = e.target.closest('[data-ch-rapid]');
      if (!actEl) return;
      switch (actEl.dataset.chRapid) {
        case 'close': return closeRapid();
        case 'restart':
          rapid.idx = 0; rapid.done = false; rapid.revealed = !rapid.activeRecall; rapid.reviewed = 0;
          renderRapid();
          if (rapid.autoSpeak) setTimeout(() => speakCurrentRapid(), 100);
          return;
        case 'reveal': rapid.revealed = true; return renderRapid();
        case 'speak-main': return speakCurrentRapid();
        case 'speak-slow': return speakCurrentRapid(0.72);
        case 'toggle-clip':
          rapid.clipOpen = !rapid.clipOpen; rapid.clipError = false;
          if (!rapid.clipOpen) rapidYt?.destroy();
          return renderRapid();
        case 'toggle-rate':
          rapid.rate = rapid.rate < 1 ? 1.0 : 0.75; rapidYt?.setRate(rapid.rate); return renderRapid();
        case 'toggle-autospeak': rapid.autoSpeak = !rapid.autoSpeak; return renderRapid();
        case 'toggle-recall':
          rapid.activeRecall = !rapid.activeRecall; if (!rapid.activeRecall) rapid.revealed = true; return renderRapid();
        case 'prev': return stepRapid(-1);
        case 'next': return stepRapid(1);
        case 'log-next': return void completeRapidCurrent();
      }
    }

    function handleKeydown(e) {
      if (rapid.open) {
        if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return false;
        if (e.key === 'Escape') { e.preventDefault(); closeRapid(); return true; }
        if (rapid.done) return true;
        if (e.key === ' ') {
          e.preventDefault();
          if (!rapid.revealed) { rapid.revealed = true; renderRapid(); }
          else speakCurrentRapid();
          return true;
        }
        if (e.key === 'Enter') { e.preventDefault(); void completeRapidCurrent(); return true; }
        if (e.key === 'a' || e.key === 'A') { e.preventDefault(); speakCurrentRapid(); return true; }
        if (e.key === 'v' || e.key === 'V') {
          e.preventDefault();
          rapid.clipOpen = !rapid.clipOpen; rapid.clipError = false;
          if (!rapid.clipOpen) rapidYt?.destroy();
          renderRapid();
          return true;
        }
        if (e.key === 'ArrowRight') { e.preventDefault(); stepRapid(1); return true; }
        if (e.key === 'ArrowLeft') { e.preventDefault(); stepRapid(-1); return true; }
        return false;
      }

      if (!deps.isReviewSurface()) return false;
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return false;

      if (e.key === 'Escape' && (r.detailItemId || r.quickAddOpen)) {
        e.preventDefault();
        r.detailItemId = '';
        r.quickAddOpen = false;
        onRenderMain();
        return true;
      }

      if (r.viewMode === 'deck' && deck.items.length > 0 && !r.detailItemId && !r.quickAddOpen) {
        const cur = deck.items[deck.idx];
        if (e.key === ' ') { e.preventDefault(); deck.flipped = !deck.flipped; onRenderMain(); return true; }
        if (e.key === 'Enter' || e.key === 'c' || e.key === 'C') {
          e.preventDefault();
          if (cur) { deck.doneCount += 1; void logReview(cur.id, { silentToast: true }); }
          stepDeck(1);
          return true;
        }
        if (e.key === 'a' || e.key === 'A') { e.preventDefault(); if (cur) speech?.speak(cur.text); return true; }
        if (e.key === 's' || e.key === 'S') { e.preventDefault(); if (cur) speech?.speak(cur.text, { rate: 0.72 }); return true; }
        if (e.key === 'v' || e.key === 'V') {
          e.preventDefault();
          deck.clipOpen = !deck.clipOpen; deck.clipError = false;
          if (!deck.clipOpen) deckYt?.destroy();
          onRenderMain();
          return true;
        }
        if (e.key === 'ArrowRight') { e.preventDefault(); stepDeck(1); return true; }
        if (e.key === 'ArrowLeft') { e.preventDefault(); stepDeck(-1); return true; }
      }

      if (r.viewMode === 'sprint' && sprint.active && !sprint.finished && !r.detailItemId) {
        const q = sprint.questions[sprint.idx];
        if (!q) return false;
        if (q.mode === 'choice' && !sprint.answered && ['1', '2', '3', '4'].includes(e.key)) {
          const idx = Number(e.key) - 1;
          if (idx < q.options.length) { e.preventDefault(); void answerSprintChoice(idx); return true; }
        }
        if (e.key === 'Enter' && sprint.answered) {
          e.preventDefault();
          nextSprintQuestion();
          return true;
        }
      }
      return false;
    }

    async function handleClick(e) {
      const t = e.target;

      if (r.moreMenuOpen && !t.closest('.ch-menu-wrap')) {
        r.moreMenuOpen = false;
        onRenderMain();
      }
      if (r.openCardMenuId && !t.closest('.ch-menu-wrap')) {
        r.openCardMenuId = '';
        onRenderMain();
      }

      const logBtn = t.closest('[data-ch-log-review]');
      if (logBtn) {
        e.stopPropagation();
        await logReview(logBtn.dataset.chLogReview);
        return true;
      }

      const undoBtn = t.closest('[data-ch-undo-review]');
      if (undoBtn) {
        r.openCardMenuId = '';
        await undoReview(undoBtn.dataset.chUndoReview);
        return true;
      }

      const speakBtn = t.closest('[data-ch-speak-text]');
      if (speakBtn) {
        speech?.speak(speakBtn.dataset.chSpeakText, { buttonEl: speakBtn });
        return true;
      }

      const starBtn = t.closest('[data-ch-toggle-star]');
      if (starBtn) {
        const id = starBtn.dataset.chToggleStar;
        const item = findItem(id);
        if (item) {
          const nextFav = !item.isFavorite;
          item.isFavorite = nextFav;
          onRenderMain();
          const res = await guarded(() => api.updateReviewItem(id, { isFavorite: nextFav }));
          if (res?.item) applyUpdatedItem(res.item, res.summary);
        }
        return true;
      }

      const unblur = t.closest('[data-ch-unblur]');
      if (unblur) {
        r.revealedIds.add(unblur.dataset.chUnblur);
        onRenderMain();
        return true;
      }

      const expBtn = t.closest('[data-ch-expand-card]');
      if (expBtn) {
        const id = expBtn.dataset.chExpandCard;
        r.expandedIds.has(id) ? r.expandedIds.delete(id) : r.expandedIds.add(id);
        onRenderMain();
        return true;
      }

      const cardMenuBtn = t.closest('[data-ch-card-menu]');
      if (cardMenuBtn) {
        const id = cardMenuBtn.dataset.chCardMenu;
        r.openCardMenuId = r.openCardMenuId === id ? '' : id;
        onRenderMain();
        return true;
      }

      const openDetail = t.closest('[data-ch-open-detail]');
      if (openDetail) {
        r.openCardMenuId = '';
        r.detailItemId = openDetail.dataset.chOpenDetail;
        onRenderMain();
        return true;
      }

      const askAiBtn = t.closest('[data-ch-ask-ai]');
      if (askAiBtn) {
        const item = findItem(askAiBtn.dataset.chAskAi);
        if (item) {
          r.openCardMenuId = '';
          global.FlaptapAiChat?.openWithContext?.(
            { type: 'creator_radar', id: item.id, label: item.text, subtitle: item.channelTitle },
            { quote: { text: item.text, sourceLabel: item.channelTitle }, prefill: `Coach me on "${item.text}" in real American English: ` },
          );
        }
        return true;
      }

      const viewBtn = t.closest('[data-ch-bank-view]');
      if (viewBtn) {
        const nextView = viewBtn.dataset.chBankView;
        if (VALID_VIEWS.has(nextView)) {
          deckYt?.destroy();
          deck.clipOpen = false;
          r.viewMode = nextView;
          try { localStorage.setItem(VIEW_STORAGE_KEY, nextView); } catch {}
          if (nextView === 'deck') syncDeckPool();
          if (nextView === 'sprint') startSprintRound(false);
          onRenderMain();
          if ((nextView === 'deck' || nextView === 'sprint') && r.items.length < 40 && r.pagination?.totalPages > 1) {
            void load({ reset: true });
          }
        }
        return true;
      }

      const exportBtn = t.closest('[data-ch-export]');
      if (exportBtn) {
        exportBank(exportBtn.dataset.chExport);
        return true;
      }

      const bulkBtn = t.closest('[data-ch-bulk]');
      if (bulkBtn) {
        const action = bulkBtn.dataset.chBulk;
        if (action === 'clear') {
          r.selectedIds.clear();
          onRenderMain();
          return true;
        }
        const ids = Array.from(r.selectedIds);
        if (!ids.length) return true;
        if (action === 'delete' && !confirm(`Delete ${ids.length} selected expressions?`)) return true;
        const res = await guarded(() => api.bulkReviewAction(ids, action));
        if (res) {
          r.selectedIds.clear();
          toast(`Updated ${res.affected} items.`);
          await load({ reset: true });
        }
        return true;
      }

      const deckBtn = t.closest('[data-ch-deck]');
      if (deckBtn && !t.closest('[data-stop-flip]')) {
        const act = deckBtn.dataset.chDeck;
        const cur = deck.items[deck.idx];
        if (act === 'flip') { deck.flipped = !deck.flipped; onRenderMain(); }
        else if (act === 'prev') stepDeck(-1);
        else if (act === 'next') stepDeck(1);
        else if (act === 'shuffle') shuffleDeck();
        else if (act === 'toggle-reverse') { deck.reverse = !deck.reverse; deck.flipped = false; onRenderMain(); }
        else if (act === 'toggle-autospeak') { deck.autoSpeak = !deck.autoSpeak; onRenderMain(); }
        else if (act === 'toggle-lowest') { deck.lowestOnly = !deck.lowestOnly; deck.idx = 0; onRenderMain(); }
        else if (act === 'speak-slow' && cur) speech?.speak(cur.text, { rate: 0.72 });
        else if (act === 'toggle-clip') {
          deck.clipOpen = !deck.clipOpen; deck.clipError = false;
          if (!deck.clipOpen) deckYt?.destroy();
          onRenderMain();
        } else if (act === 'log-next' && cur) {
          deck.doneCount += 1;
          void logReview(cur.id, { silentToast: true });
          stepDeck(1);
        }
        return true;
      }

      const sprintOpt = t.closest('[data-ch-sprint-opt]');
      if (sprintOpt) {
        await answerSprintChoice(Number(sprintOpt.dataset.chSprintOpt));
        return true;
      }

      const sprintBtn = t.closest('[data-ch-sprint]');
      if (sprintBtn) {
        const act = sprintBtn.dataset.chSprint;
        if (act === 'know') await resolveSprintRecall(true);
        else if (act === 'dont-know') await resolveSprintRecall(false);
        else if (act === 'next') nextSprintQuestion();
        else if (act === 'restart') startSprintRound(true);
        return true;
      }

      const vaultBtn = t.closest('[data-ch-review-vault]');
      if (vaultBtn) {
        const itemId = vaultBtn.dataset.chReviewVault;
        const res = await guarded(() => api.saveReviewItemToVault(itemId));
        if (res?.saved) {
          deps.onVaultSaved?.(itemId);
          toast('Saved to Vocabulary.');
        }
        return true;
      }

      const delBtn = t.closest('[data-ch-review-del]');
      if (delBtn) {
        const id = delBtn.dataset.chReviewDel;
        const res = await guarded(() => api.deleteReviewItem(id));
        if (res?.deleted) {
          r.items = r.items.filter((x) => x.id !== id);
          if (r.detailItemId === id) r.detailItemId = '';
          r.openCardMenuId = '';
          if (res.summary) {
            r.summary = res.summary;
            onSummaryChanged(r.summary);
          }
          onRenderMain();
          toast('Removed from Study Bank.');
        }
        return true;
      }

      const actEl = t.closest('[data-ch-act]');
      const act = actEl?.dataset.chAct;
      if (act === 'close-detail-sheet') {
        if (actEl.classList.contains('ch-drawer-sheet-wrap') && t.closest('[data-stop]')) return true;
        r.detailItemId = '';
        onRenderMain();
        return true;
      }
      if (act === 'close-quick-add') {
        if (actEl.classList.contains('ch-sheet-wrap') && t.closest('[data-stop]')) return true;
        r.quickAddOpen = false;
        onRenderMain();
        return true;
      }
      if (act === 'open-quick-add') {
        r.moreMenuOpen = false;
        r.quickAddOpen = true;
        onRenderMain();
        return true;
      }
      if (act === 'toggle-bank-menu') {
        r.moreMenuOpen = !r.moreMenuOpen;
        onRenderMain();
        return true;
      }
      if (act === 'toggle-blur') {
        r.blurMask = !r.blurMask;
        r.revealedIds.clear();
        onRenderMain();
        return true;
      }
      if (act === 'toggle-fav-filter') {
        r.favoriteOnly = !r.favoriteOnly;
        await load({ reset: true });
        return true;
      }
      if (act === 'rebalance') {
        r.needsRebalance = false;
        await load({ reset: true });
        return true;
      }
      if (act === 'drill-lowest') {
        r.tier = 'lowest';
        r.viewMode = 'deck';
        try { localStorage.setItem(VIEW_STORAGE_KEY, 'deck'); } catch {}
        await load({ reset: true });
        return true;
      }
      if (act === 'start-rapid') {
        r.moreMenuOpen = false;
        await startRapidReview({ lowestOnly: true });
        return true;
      }
      if (act === 'toggle-review-ai') {
        r.moreMenuOpen = false;
        r.aiDrawerOpen = !r.aiDrawerOpen;
        onRenderMain();
        mountAiSelectorIfNeeded();
        return true;
      }
      if (act === 'extract-pending-now') {
        r.pendingRequested = true;
        await guarded(() => api.extractPendingReviews(r.channelId, getCurrentAiOpts()));
        schedulePoll();
        toast('Queued AI extraction for pending items.');
        return true;
      }
      if (act === 'review-more') {
        await loadMore();
        return true;
      }

      return false;
    }

    async function handleChange(e) {
      const filterEl = e.target.closest?.('[data-ch-bank-filter]');
      if (filterEl) {
        const key = filterEl.dataset.chBankFilter;
        const val = filterEl.value;
        if (key === 'sort') r.sort = val || 'least_reviewed';
        else if (key === 'tier') r.tier = val || 'all';
        else if (key === 'kind') r.kind = val || 'all';
        else if (key === 'platform') r.platform = val || 'all';
        else if (key === 'channel') r.channelId = val || '';
        await load({ reset: true });
        return true;
      }
      if (e.target.matches?.('[data-ch-select-all]')) {
        const checked = e.target.checked;
        r.items.forEach((it) => (checked ? r.selectedIds.add(it.id) : r.selectedIds.delete(it.id)));
        onRenderMain();
        return true;
      }
      if (e.target.matches?.('[data-ch-select-row]')) {
        const id = e.target.dataset.chSelectRow;
        e.target.checked ? r.selectedIds.add(id) : r.selectedIds.delete(id);
        onRenderMain();
        return true;
      }
      return false;
    }

    async function handleSubmit(e) {
      const editForm = e.target.closest?.('[data-ch-edit-item]');
      if (editForm) {
        e.preventDefault();
        const itemId = editForm.dataset.chEditItem;
        const fd = new FormData(editForm);
        const res = await guarded(() =>
          api.updateReviewItem(itemId, {
            text: String(fd.get('text') || '').trim(),
            ipa: String(fd.get('ipa') || '').trim(),
            reviewCount: Number(fd.get('reviewCount')) || 1,
            translation: String(fd.get('translation') || '').trim(),
            meaning: String(fd.get('meaning') || '').trim(),
            focusTip: String(fd.get('focusTip') || '').trim(),
            userNote: String(fd.get('userNote') || '').trim(),
          }),
        );
        if (res?.item) {
          applyUpdatedItem(res.item, res.summary);
          r.detailItemId = '';
          toast('Expression updated.');
          onRenderMain();
        }
        return true;
      }

      if (e.target.id === 'ch-quick-add-form') {
        e.preventDefault();
        const fd = new FormData(e.target);
        const text = String(fd.get('text') || '').trim();
        if (!text) return true;
        const res = await guarded(() =>
          api.quickAddReviewItem({
            channelId: r.channelId || undefined,
            text,
            kind: String(fd.get('kind') || 'idiom'),
            ipa: String(fd.get('ipa') || '').trim(),
            translation: String(fd.get('translation') || '').trim(),
            meaning: String(fd.get('meaning') || '').trim(),
            exampleEn: String(fd.get('exampleEn') || '').trim(),
            userNote: String(fd.get('userNote') || '').trim(),
          }),
        );
        if (res?.item) {
          r.quickAddOpen = false;
          toast(`Added "${text}" (1×) to Study Bank.`);
          await load({ reset: true });
        }
        return true;
      }

      return false;
    }

    return {
      state: r,
      reset,
      load,
      render,
      observeSentinel,
      mountAiSelectorIfNeeded,
      mountDeckClipIfOpen,
      getCurrentAiOpts,
      findItem,
      logReview,
      openMiniPlayer,
      closeMiniPlayer,
      startRapidReview,
      closeRapid,
      handleClick,
      handleChange,
      handleSubmit,
      handleKeydown,
    };
  }

  global.FlaptapChannelsReview = {
    createController,
    kindLabel,
    cleanTitle,
    fmtTime,
    fmtClipRange,
    fmtExactTime,
    getTranslationPref,
    reviewItemYtId,
  };
})(window);
