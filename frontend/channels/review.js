/* ==========================================================================
   CHANNELS — IDIOM LIBRARY & RAPID REVIEW DECK (channels/review.js)
   Browse all extracted idioms across completed Shorts, listen to instant
   American English TTS for every idiom & example sentence, replay exact
   movie clips via YT.Player, and drill rapidly in Flashcard Recall mode.
   ========================================================================== */
(function (global) {
  'use strict';

  const U = global.FlaptapUtils;
  const esc = U.escapeHtml;
  const api = global.FlaptapChannelsApi;
  const speech = global.FlaptapChannelsSpeech;

  const KIND_LABELS = {
    idiom: 'Idiom',
    phrasal_verb: 'Phrasal verb',
    expression: 'Expression',
    slang: 'Slang',
    word: 'Word',
    sentence: 'Shadow line',
  };

  const MASTERY_LABELS = ['New', 'Learning', 'Familiar', 'Mastered'];

  function kindLabel(kind) {
    return KIND_LABELS[kind] || 'Expression';
  }

  function cleanTitle(title) {
    return String(title || '')
      .replace(/#[^\s#]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Short';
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

  function createController(deps) {
    const ICON = deps.ICON;
    const toast = deps.toast;
    const guarded = deps.guarded;
    const onSummaryChanged = deps.onSummaryChanged || (() => {});
    const onRenderMain = deps.onRenderMain || (() => {});
    const getAiSelection = deps.getAiSelection || (() => ({}));

    const r = {
      loaded: false,
      loading: false,
      items: [],
      summary: null,
      pagination: null,
      kind: 'all',
      mastery: 'all',
      channelId: '',
      q: '',
      pendingRequested: false,
      timer: null,
      aiDrawerOpen: false,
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
      mastered: 0,
      done: false,
    };

    const mini = {
      open: false,
      item: null,
      error: false,
    };

    const miniYt = global.FlaptapChannelsYt?.createController?.() || null;
    const rapidYt = global.FlaptapChannelsYt?.createController?.() || null;
    let observer = null;
    let aiSelectorInstance = null;

    function reset() {
      if (r.timer) clearTimeout(r.timer);
      r.loaded = false;
      r.loading = false;
      r.items = [];
      r.summary = null;
      r.pagination = null;
      r.pendingRequested = false;
      closeMiniPlayer();
      closeRapid();
    }

    function findItem(id) {
      return (
        r.items.find((i) => i.id === id) ||
        rapid.items.find((i) => i.id === id) ||
        (mini.item && mini.item.id === id ? mini.item : null)
      );
    }

    /* ---------- AI & Language Selector Mount in Library ---------- */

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
      if (!slot || !global.FlaptapAiSelector) return;
      if (!slot.dataset.mounted) {
        slot.dataset.mounted = '1';
        aiSelectorInstance = global.FlaptapAiSelector.create({
          container: slot,
          persistenceKey: 'channels',
          compact: true,
          showRunButton: false,
          hideMetaChips: true,
          title: 'Extraction AI Model',
        });
        void aiSelectorInstance.init();
      }
    }

    function getCurrentAiOpts() {
      const base =
        aiSelectorInstance && typeof aiSelectorInstance.getSelection === 'function'
          ? (() => {
              const sel = aiSelectorInstance.getSelection();
              return { keyId: sel.keyId, model: sel.model, variant: sel.variant };
            })()
          : getAiSelection() || {};
      return {
        ...base,
        targetLanguage: getTranslationPref().tag,
      };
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
      }
      r.loading = true;
      if (!silent) onRenderMain();

      const page = doReset ? 1 : (r.pagination?.page || 0) + 1;
      const res = await guarded(() =>
        api.getReview({
          channelId: r.channelId,
          kind: r.kind,
          mastery: r.mastery,
          q: r.q,
          sort: r.kind === 'due' ? 'due' : 'recent',
          page,
          limit: 36,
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

      if (r.summary?.pendingVideos > 0 && !r.pendingRequested) {
        r.pendingRequested = true;
        void guarded(() => api.extractPendingReviews(r.channelId, getCurrentAiOpts())).then(() => {
          if (deps.isReviewSurface()) schedulePoll();
        });
      } else if (r.summary?.pendingVideos > 0) {
        schedulePoll();
      }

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

    /* ---------- Library HTML ---------- */

    function renderHero(summary) {
      const s = summary || {
        totalItems: 0,
        dueCount: 0,
        masteredCount: 0,
        byKind: {},
        completedVideos: 0,
        preparedVideos: 0,
        pendingVideos: 0,
        channels: [],
      };
      const dueOrTotal = s.dueCount > 0 ? s.dueCount : s.totalItems;
      const reviewCtaLabel =
        s.dueCount > 0
          ? `Rapid Review (${s.dueCount} due)`
          : `Rapid Review (${s.totalItems})`;

      return `<header class="ch-review-hero">
        <div class="ch-review-hero-copy">
          <span class="ch-eyebrow">Idiom Library</span>
          <h1>Your spoken idioms, ready for rapid recall.</h1>
          <p>Every idiom, phrasal verb, and expression you completed — with instant American English pronunciation, real-life examples, and exact movie clips.</p>
          <div class="ch-review-hero-actions">
            <button type="button" class="ch-btn ch-btn-primary" data-ch-act="start-rapid" ${s.totalItems ? '' : 'disabled'}>
              ${ICON.bolt}<span>${esc(reviewCtaLabel)}</span>
            </button>
            <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="toggle-review-ai" aria-expanded="${r.aiDrawerOpen}">
              ${ICON.sparkle}<span>AI &amp; Language (${esc(getTranslationPref().shortLabel)})</span>
            </button>
          </div>
        </div>
        <div class="ch-review-stats">
          <div><b>${s.totalItems}</b><span>Total idioms</span></div>
          <div class="is-due"><b>${s.dueCount || 0}</b><span>Due now</span></div>
          <div class="is-mastered"><b>${s.masteredCount || 0}</b><span>Mastered</span></div>
          <div><b>${s.completedVideos}</b><span>Shorts done</span></div>
        </div>
      </header>
      ${
        r.aiDrawerOpen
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
          : ''
      }`;
    }

    function renderCard(item) {
      const channelColor = item.channelAccentColor || 'var(--ap-blue)';
      const mastery = Number(item.masteryLevel) || 0;
      const masteryLabel = MASTERY_LABELS[Math.min(3, Math.max(0, mastery))];
      const examples = Array.isArray(item.examples) ? item.examples : [];
      const hasClip = Boolean(reviewItemYtId(item));

      return `<article class="ch-review-card is-${esc(item.kind)}" data-review-card="${esc(item.id)}" style="--ch-accent:${esc(channelColor)}">
        <div class="ch-review-card-top">
          <div class="ch-review-badges">
            <span class="ch-kind-chip is-${esc(item.kind)}">${esc(kindLabel(item.kind))}</span>
            ${item.register ? `<span class="ch-reg-chip">${esc(item.register)}</span>` : ''}
            <span class="ch-mastery-pill is-m${mastery}">${esc(masteryLabel)}</span>
          </div>
          <div class="ch-review-card-tools">
            <button type="button" class="ch-speak-pill" data-ch-speak="${esc(item.id)}" data-ch-speak-text="${esc(item.text)}" title="Pronounce in American English">
              ${ICON.audio}<span>Speak</span>
            </button>
            ${
              hasClip
                ? `<button type="button" class="ch-audio-btn" data-ch-hear="${esc(item.id)}" title="Watch clip (${esc(fmtExactTime(item.startSec))}–${esc(fmtExactTime(item.endSec || item.startSec))})">
                    ${ICON.play}<span>${esc(fmtClipRange(item.startSec, item.endSec))}</span>
                  </button>`
                : ''
            }
          </div>
        </div>

        <h3 class="ch-review-text" dir="ltr">${esc(item.text)}</h3>
        ${item.ipa ? `<div class="ch-review-ipa" dir="ltr">${esc(item.ipa)}</div>` : ''}
        ${item.translation ? `<p class="ch-review-translation" dir="auto">${esc(item.translation)}</p>` : ''}
        ${item.meaning ? `<p class="ch-review-meaning" dir="auto">${esc(item.meaning)}</p>` : ''}

        ${
          examples.length
            ? `<div class="ch-review-examples">
                ${examples
                  .map(
                    (ex) => `<div class="ch-example-row">
                      <button type="button" class="ch-example-speak" data-ch-speak-text="${esc(ex.en)}" title="Pronounce example sentence" aria-label="Pronounce example">
                        ${ICON.audio}
                      </button>
                      <div class="ch-example-copy">
                        <span class="ch-example-en" dir="ltr">${esc(ex.en)}</span>
                        ${ex.tr ? `<span class="ch-example-tr" dir="auto">${esc(ex.tr)}</span>` : ''}
                      </div>
                    </div>`,
                  )
                  .join('')}
              </div>`
            : ''
        }

        ${
          item.contextSentence && item.contextSentence.toLowerCase() !== item.text.toLowerCase()
            ? `<p class="ch-review-context" dir="ltr">“${esc(item.contextSentence)}”</p>`
            : ''
        }
        ${item.focusTip ? `<p class="ch-review-focus">${ICON.sparkle}<span>${esc(item.focusTip)}</span></p>` : ''}

        <footer class="ch-review-source">
          <span class="ch-review-source-meta">
            <b>${esc(item.channelTitle)}</b> · #${item.videoOrderNumber || 1}
          </span>
          <span class="ch-review-video-title" dir="auto">${esc(cleanTitle(item.videoTitle))}</span>
          <button type="button" class="ch-mini-action" data-ch-review-vault="${esc(item.id)}" title="Save to Vocabulary">${ICON.plus}<span>Vault</span></button>
          <button type="button" class="ch-icon-btn ch-icon-btn-sm ch-danger" data-ch-review-del="${esc(item.id)}" title="Remove from library" aria-label="Remove">${ICON.trash}</button>
        </footer>
      </article>`;
    }

    function render() {
      const summary = r.summary;
      if (!summary && r.loading) return `<div class="ch-loading"><span class="ch-spinner"></span></div>`;

      const byKind = summary?.byKind || {};
      const kinds = [
        { id: 'all', label: 'All', count: summary?.totalItems || 0 },
        { id: 'due', label: 'Due', count: summary?.dueCount || 0 },
        { id: 'idiom', label: 'Idioms', count: byKind.idiom || 0 },
        { id: 'phrasal_verb', label: 'Phrasal verbs', count: byKind.phrasal_verb || 0 },
        { id: 'expression', label: 'Expressions', count: byKind.expression || 0 },
        { id: 'slang', label: 'Slang', count: byKind.slang || 0 },
        { id: 'word', label: 'Words', count: byKind.word || 0 },
      ];

      const kindTabs = kinds
        .map(
          (k) => `<button type="button" class="ch-tab ${r.kind === k.id ? 'active' : ''}" data-ch-review-kind="${k.id}">
            ${esc(k.label)} <span class="ch-tab-count">${k.count}</span></button>`,
        )
        .join('');

      const channelChips = [
        `<button type="button" class="ch-review-channel ${!r.channelId ? 'active' : ''}" data-ch-review-channel="">All channels</button>`,
        ...(summary?.channels || []).map(
          (c) => `<button type="button" class="ch-review-channel ${r.channelId === c.id ? 'active' : ''}" data-ch-review-channel="${esc(c.id)}" style="--ch-accent:${esc(c.accentColor)}">
            <i></i>${esc(c.title)}<b>${c.itemCount}</b></button>`,
        ),
      ].join('');

      const pendingNote =
        summary && summary.pendingVideos > 0
          ? `<div class="ch-review-pending">
              <span class="ch-btn-spin"></span>
              <span>AI is extracting idioms from ${summary.pendingVideos} completed Short${summary.pendingVideos === 1 ? '' : 's'}…</span>
              <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="extract-pending-now">${ICON.sparkle}<span>Retry now</span></button>
            </div>`
          : '';

      let body;
      if (r.loading && !r.items.length) {
        body = `<div class="ch-loading"><span class="ch-spinner"></span></div>`;
      } else if (!r.items.length) {
        body = `<div class="ch-empty ch-empty-inline">
          <div class="ch-empty-orb">${ICON.shelf}</div>
          <h2>${summary && summary.completedVideos > 0 ? 'No idioms matched this filter' : 'Complete a Short to build your Idiom Library'}</h2>
          <p>${
            summary && summary.completedVideos > 0
              ? 'Try switching filters, or open a completed Short to extract or add its idioms.'
              : `Mark any Short complete in Channels and Flaptap extracts its idioms, ${esc(getTranslationPref().displayLabel)} meanings, movie clips, and speakable examples automatically.`
          }</p>
          <button type="button" class="ch-btn ch-btn-primary" data-ch-surface="channels">${ICON.grid}<span>Go to Channels</span></button>
        </div>`;
      } else {
        body = `<div class="ch-review-grid">${r.items.map(renderCard).join('')}</div>`;
      }

      const hasMore = r.pagination && r.pagination.page < r.pagination.totalPages;
      return `<section class="ch-review">
        ${renderHero(summary)}
        <div class="ch-toolbar">
          <div class="ch-tabs" role="tablist">${kindTabs}</div>
          <div class="ch-toolbar-right">
            <select class="ch-select-sm" data-ch-review-mastery aria-label="Filter by mastery">
              <option value="all" ${r.mastery === 'all' ? 'selected' : ''}>All levels</option>
              <option value="learning" ${r.mastery === 'learning' ? 'selected' : ''}>Still learning</option>
              <option value="mastered" ${r.mastery === 'mastered' ? 'selected' : ''}>Mastered</option>
            </select>
            <input class="ch-search" type="search" placeholder="Search idioms, translations, examples" value="${esc(r.q)}" data-ch-review-search aria-label="Search idiom library">
          </div>
        </div>
        <div class="ch-review-channels">${channelChips}</div>
        ${pendingNote}
        ${body}
        ${hasMore ? `<div class="ch-more-wrap" id="ch-review-sentinel"><button type="button" class="ch-btn ch-btn-ghost" data-ch-act="review-more" ${r.loading ? 'disabled' : ''}>${r.loading ? '<span class="ch-btn-spin"></span><span>Loading…</span>' : `${ICON.down}<span>Load more</span>`}</button></div>` : ''}
      </section>`;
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

      host.innerHTML = `<aside class="ch-mini" role="dialog" aria-label="Movie clip player" style="--ch-accent:${esc(item.channelAccentColor || 'var(--ap-blue)')}">
        <header class="ch-mini-head">
          <span class="ch-mini-live">${ICON.play}<b>Movie Clip${end > start || start > 0 ? ` · ${esc(fmtClipRange(start, end))}` : ''}</b></span>
          <div class="ch-mini-head-btns">
            <button type="button" class="ch-icon-btn ch-icon-btn-sm" data-ch-mini-act="replay" title="Replay clip" aria-label="Replay clip">${ICON.reset}</button>
            <button type="button" class="ch-icon-btn ch-icon-btn-sm" data-ch-mini-act="close" title="Close" aria-label="Close player">${ICON.close}</button>
          </div>
        </header>
        <div class="ch-mini-frame" id="ch-mini-yt-slot">
          ${
            !ytId || mini.error
              ? `<div class="ch-mini-fallback">
                  <p>YouTube blocked inline embed for this Short.</p>
                  <a class="ch-btn ch-btn-primary ch-btn-sm" href="${esc(item.videoSourceUrl)}${start > 0 ? `?t=${Math.floor(start)}` : ''}" target="_blank" rel="noopener">${ICON.ext}<span>Watch on YouTube</span></a>
                </div>`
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

    /* ---------- ⚡ Rapid Sequential Review Mode ---------- */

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
      const filterOpts = {
        channelId: opts.channelId !== undefined ? opts.channelId : r.channelId,
        kind: opts.kind || (r.kind === 'all' ? undefined : r.kind),
        due: opts.dueOnly ? '1' : undefined,
        sort: 'due',
        limit: 80,
      };
      let res = await guarded(() => api.getReview(filterOpts));
      let items = res?.items || [];
      if (!items.length && opts.dueOnly) {
        res = await guarded(() => api.getReview({ channelId: filterOpts.channelId, limit: 80 }));
        items = res?.items || [];
      }
      if (!items.length) {
        toast('Complete a Short first so AI can build your Idiom Library.');
        return;
      }

      rapid.open = true;
      rapid.items = items;
      rapid.idx = 0;
      rapid.revealed = !rapid.activeRecall;
      rapid.clipOpen = false;
      rapid.clipError = false;
      rapid.reviewed = 0;
      rapid.mastered = 0;
      rapid.done = false;
      document.body.classList.add('ch-player-lock');
      renderRapid();
      if (rapid.autoSpeak) {
        setTimeout(() => speakCurrentRapid(), 120);
      }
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
      if (deps.isReviewSurface()) {
        void load({ reset: true, silent: true });
      }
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
        return;
      }
      if (next < 0) return;
      rapid.idx = next;
      rapid.revealed = !rapid.activeRecall;
      renderRapid();
      if (rapid.autoSpeak) {
        setTimeout(() => speakCurrentRapid(), 110);
      }
    }

    async function gradeRapid(rating) {
      const item = rapid.items[rapid.idx];
      if (!item) return;
      rapid.reviewed += 1;
      if (rating === 'easy' || (rating === 'good' && item.masteryLevel >= 2)) {
        rapid.mastered += 1;
      }
      stepRapid(1);
      const res = await guarded(() => api.rateReviewItem(item.id, rating));
      if (res?.summary) {
        r.summary = res.summary;
        onSummaryChanged(r.summary);
      }
      if (res?.item) {
        const match = r.items.find((x) => x.id === item.id);
        if (match) Object.assign(match, res.item);
      }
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
            <h2>${rapid.reviewed} idiom${rapid.reviewed === 1 ? '' : 's'} drilled</h2>
            <p>${rapid.mastered > 0 ? `${rapid.mastered} marked mastered. ` : ''}Your spaced-repetition queue is updated for next time.</p>
            <div class="ch-rapid-done-actions">
              <button type="button" class="ch-btn ch-btn-primary" data-ch-rapid="restart">${ICON.bolt}<span>Review Again</span></button>
              <button type="button" class="ch-btn ch-btn-ghost" data-ch-rapid="close">Back to Library</button>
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
      const mastery = Number(item.masteryLevel) || 0;

      host.innerHTML = `<div class="ch-rapid-overlay" role="dialog" aria-modal="true" aria-label="Rapid Idiom Review">
        <header class="ch-rapid-top">
          <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-rapid="close">${ICON.close}<span>Exit</span></button>
          <div class="ch-rapid-progress">
            <span><b>${rapid.idx + 1}</b> / ${total}</span>
            <div class="ch-rapid-bar"><i style="width:${pct}%"></i></div>
          </div>
          <div class="ch-rapid-toggles">
            <button type="button" class="ch-pill-toggle ${rapid.rate < 1 ? 'active' : ''}" data-ch-rapid="toggle-rate" title="Toggle 0.75x slow pronunciation">${rapid.rate < 1 ? '0.75×' : '1.0×'}</button>
            <button type="button" class="ch-pill-toggle ${rapid.autoSpeak ? 'active' : ''}" data-ch-rapid="toggle-autospeak" title="Auto-pronounce each card">${ICON.audio}<span>Auto</span></button>
            <button type="button" class="ch-pill-toggle ${rapid.activeRecall ? 'active' : ''}" data-ch-rapid="toggle-recall" title="Hide meaning until you reveal it">Recall</button>
          </div>
        </header>

        <main class="ch-rapid-stage">
          <article class="ch-rapid-card" key="${esc(item.id)}">
            <div class="ch-rapid-card-head">
              <div class="ch-review-badges">
                <span class="ch-kind-chip is-${esc(item.kind)}">${esc(kindLabel(item.kind))}</span>
                ${item.register ? `<span class="ch-reg-chip">${esc(item.register)}</span>` : ''}
                <span class="ch-mastery-pill is-m${mastery}">${esc(MASTERY_LABELS[Math.min(3, mastery)])}</span>
              </div>
              <span class="ch-rapid-origin">${esc(item.channelTitle)} · #${item.videoOrderNumber || 1}</span>
            </div>

            <div class="ch-rapid-front">
              <h2 class="ch-rapid-term" dir="ltr">${esc(item.text)}</h2>
              ${item.ipa ? `<div class="ch-rapid-ipa" dir="ltr">${esc(item.ipa)}</div>` : ''}
              <div class="ch-rapid-audio-row">
                <button type="button" id="ch-rapid-speak-main" class="ch-btn ch-btn-primary" data-ch-rapid="speak-main">
                  ${ICON.audio}<span>Speak</span>
                </button>
                <button type="button" class="ch-btn ch-btn-ghost" data-ch-rapid="speak-slow">
                  <span>0.75× Slow</span>
                </button>
                ${
                  ytId
                    ? `<button type="button" class="ch-btn ch-btn-ghost ${rapid.clipOpen ? 'is-active' : ''}" data-ch-rapid="toggle-clip">
                        ${ICON.play}<span>${rapid.clipOpen ? 'Hide Clip' : `Movie Clip (${esc(fmtClipRange(item.startSec, item.endSec))})`}</span>
                      </button>`
                    : ''
                }
              </div>
            </div>

            ${
              rapid.clipOpen && ytId
                ? `<div class="ch-rapid-clip-wrap">
                    <div class="ch-rapid-clip-frame" id="ch-rapid-yt-slot">
                      ${
                        rapid.clipError
                          ? `<div class="ch-mini-fallback"><p>Embed blocked by video owner.</p><a class="ch-btn ch-btn-primary ch-btn-sm" href="${esc(item.videoSourceUrl)}${item.startSec > 0 ? `?t=${Math.floor(item.startSec)}` : ''}" target="_blank" rel="noopener">${ICON.ext}<span>Watch on YouTube</span></a></div>`
                          : ''
                      }
                    </div>
                  </div>`
                : ''
            }

            ${
              rapid.revealed
                ? `<div class="ch-rapid-back">
                    ${item.translation ? `<p class="ch-rapid-tr" dir="auto">${esc(item.translation)}</p>` : ''}
                    ${item.meaning ? `<p class="ch-rapid-meaning" dir="auto">${esc(item.meaning)}</p>` : ''}
                    ${item.usageNote ? `<p class="ch-rapid-usage" dir="auto">${esc(item.usageNote)}</p>` : ''}
                    ${
                      examples.length
                        ? `<div class="ch-rapid-examples">
                            <span class="ch-rapid-sub">Real-life examples (tap to hear)</span>
                            ${examples
                              .map(
                                (ex) => `<div class="ch-example-row">
                                  <button type="button" class="ch-example-speak" data-ch-speak-text="${esc(ex.en)}" title="Pronounce example">${ICON.audio}</button>
                                  <div class="ch-example-copy">
                                    <span class="ch-example-en" dir="ltr">${esc(ex.en)}</span>
                                    ${ex.tr ? `<span class="ch-example-tr" dir="auto">${esc(ex.tr)}</span>` : ''}
                                  </div>
                                </div>`,
                              )
                              .join('')}
                          </div>`
                        : ''
                    }
                    ${item.contextSentence ? `<p class="ch-review-context" dir="ltr">Movie line: “${esc(item.contextSentence)}”</p>` : ''}
                    ${item.focusTip ? `<p class="ch-review-focus">${ICON.sparkle}<span>${esc(item.focusTip)}</span></p>` : ''}
                  </div>`
                : `<button type="button" class="ch-rapid-reveal-btn" data-ch-rapid="reveal">
                    <span>Show Meaning, Examples &amp; Pronunciation Tip</span>
                    <kbd>Space</kbd>
                  </button>`
            }
          </article>
        </main>

        <footer class="ch-rapid-foot">
          <div class="ch-rapid-nav-row">
            <button type="button" class="ch-icon-btn" data-ch-rapid="prev" ${rapid.idx <= 0 ? 'disabled' : ''} title="Previous (Left Arrow)" aria-label="Previous">${ICON.back}</button>
            <div class="ch-rapid-grades">
              <button type="button" class="ch-grade-btn is-again" data-ch-grade="again"><b>Again</b><small>Now · 1</small></button>
              <button type="button" class="ch-grade-btn is-hard" data-ch-grade="hard"><b>Hard</b><small>12h · 2</small></button>
              <button type="button" class="ch-grade-btn is-good" data-ch-grade="good"><b>Good</b><small>3d · 3</small></button>
              <button type="button" class="ch-grade-btn is-easy" data-ch-grade="easy"><b>Mastered</b><small>10d · 4</small></button>
            </div>
            <button type="button" class="ch-icon-btn" data-ch-rapid="next" title="Skip (Right Arrow)" aria-label="Next"><span style="display:inline-flex;transform:rotate(180deg)">${ICON.back}</span></button>
          </div>
          <div class="ch-rapid-hints">
            <span><kbd>Space</kbd> Reveal</span>
            <span><kbd>A</kbd> Speak</span>
            <span><kbd>V</kbd> Movie Clip</span>
            <span><kbd>1–4</kbd> Rate &amp; Advance</span>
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
      const gradeEl = e.target.closest('[data-ch-grade]');
      if (gradeEl) {
        void gradeRapid(gradeEl.dataset.chGrade);
        return;
      }
      const actEl = e.target.closest('[data-ch-rapid]');
      if (!actEl) return;
      switch (actEl.dataset.chRapid) {
        case 'close':
          return closeRapid();
        case 'restart':
          rapid.idx = 0;
          rapid.done = false;
          rapid.revealed = !rapid.activeRecall;
          rapid.reviewed = 0;
          rapid.mastered = 0;
          renderRapid();
          if (rapid.autoSpeak) setTimeout(() => speakCurrentRapid(), 100);
          return;
        case 'reveal':
          rapid.revealed = true;
          return renderRapid();
        case 'speak-main':
          return speakCurrentRapid();
        case 'speak-slow':
          return speakCurrentRapid(0.72);
        case 'toggle-clip':
          rapid.clipOpen = !rapid.clipOpen;
          rapid.clipError = false;
          if (!rapid.clipOpen) rapidYt?.destroy();
          return renderRapid();
        case 'toggle-rate':
          rapid.rate = rapid.rate < 1 ? 1.0 : 0.75;
          rapidYt?.setRate(rapid.rate);
          return renderRapid();
        case 'toggle-autospeak':
          rapid.autoSpeak = !rapid.autoSpeak;
          return renderRapid();
        case 'toggle-recall':
          rapid.activeRecall = !rapid.activeRecall;
          if (!rapid.activeRecall) rapid.revealed = true;
          return renderRapid();
        case 'prev':
          return stepRapid(-1);
        case 'next':
          return stepRapid(1);
      }
    }

    function handleKeydown(e) {
      if (!rapid.open) return false;
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return false;
      if (e.key === 'Escape') {
        e.preventDefault();
        closeRapid();
        return true;
      }
      if (rapid.done) return true;
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (!rapid.revealed) {
          rapid.revealed = true;
          renderRapid();
        } else {
          speakCurrentRapid();
        }
        return true;
      }
      if (e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        speakCurrentRapid();
        return true;
      }
      if (e.key === 'v' || e.key === 'V') {
        e.preventDefault();
        rapid.clipOpen = !rapid.clipOpen;
        rapid.clipError = false;
        if (!rapid.clipOpen) rapidYt?.destroy();
        renderRapid();
        return true;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepRapid(1);
        return true;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepRapid(-1);
        return true;
      }
      if (e.key === '1') { e.preventDefault(); void gradeRapid('again'); return true; }
      if (e.key === '2') { e.preventDefault(); void gradeRapid('hard'); return true; }
      if (e.key === '3') { e.preventDefault(); void gradeRapid('good'); return true; }
      if (e.key === '4') { e.preventDefault(); void gradeRapid('easy'); return true; }
      return false;
    }

    async function handleClick(e) {
      const t = e.target;

      const speakBtn = t.closest('[data-ch-speak-text]');
      if (speakBtn) {
        speech?.speak(speakBtn.dataset.chSpeakText, { buttonEl: speakBtn });
        return true;
      }

      const rKind = t.closest('[data-ch-review-kind]');
      if (rKind) {
        r.kind = rKind.dataset.chReviewKind || 'all';
        await load({ reset: true });
        return true;
      }

      const rChan = t.closest('[data-ch-review-channel]');
      if (rChan) {
        r.channelId = rChan.dataset.chReviewChannel || '';
        await load({ reset: true });
        return true;
      }

      const vaultBtn = t.closest('[data-ch-review-vault]');
      if (vaultBtn) {
        const itemId = vaultBtn.dataset.chReviewVault;
        const res = await guarded(() => api.saveReviewItemToVault(itemId));
        if (res?.saved) {
          vaultBtn.classList.add('is-saved');
          vaultBtn.setAttribute('title', 'Saved to Vocabulary');
          const span = vaultBtn.querySelector('span');
          if (span) span.textContent = 'Saved';
          const svg = vaultBtn.querySelector('svg');
          if (svg) svg.outerHTML = ICON.check;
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
          if (res.summary) {
            r.summary = res.summary;
            onSummaryChanged(r.summary);
          }
          onRenderMain();
          toast('Removed from Idiom Library.');
        }
        return true;
      }

      const actEl = t.closest('[data-ch-act]');
      const act = actEl?.dataset.chAct;
      if (act === 'start-rapid') {
        await startRapidReview({ dueOnly: true });
        return true;
      }
      if (act === 'toggle-review-ai') {
        r.aiDrawerOpen = !r.aiDrawerOpen;
        onRenderMain();
        mountAiSelectorIfNeeded();
        return true;
      }
      if (act === 'extract-pending-now') {
        r.pendingRequested = true;
        await guarded(() => api.extractPendingReviews(r.channelId, getCurrentAiOpts()));
        schedulePoll();
        toast('Queued AI extraction for pending Shorts.');
        return true;
      }
      if (act === 'review-more') {
        await loadMore();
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
      getCurrentAiOpts,
      findItem,
      openMiniPlayer,
      closeMiniPlayer,
      startRapidReview,
      closeRapid,
      handleClick,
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
