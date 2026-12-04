/* ==========================================================================
   CREATOR RADAR — 25% / 75% RESIZABLE MEDIA STUDY PLAYER (channels/player.js)
   - Default 25% media / 75% study workspace with ALWAYS-VISIBLE drag resizer
   - Adaptive multi-platform embeds (YouTube, TikTok, Instagram, Vimeo, Podcast)
   - Expressions (with unlimited Review Check +1), Notes, Paste Transcript -> AI
   - Clip A/B looping, speed control (0.75x / 1x / 1.25x), Open in Media Hub
   ========================================================================== */
(function (global) {
  'use strict';

  const U = global.FlaptapUtils;
  const esc = U.escapeHtml;
  const api = global.FlaptapChannelsApi;
  const speech = global.FlaptapChannelsSpeech;
  const WIDTH_STORAGE_KEY = 'flaptap_radar_media_width';
  const DEFAULT_SPLIT_PCT = 25;
  const MIN_SPLIT_PCT = 18;
  const MAX_SPLIT_PCT = 65;

  function loadSavedWidth() {
    try {
      const v = Number(localStorage.getItem(WIDTH_STORAGE_KEY));
      if (Number.isFinite(v) && v >= MIN_SPLIT_PCT && v <= MAX_SPLIT_PCT) return v;
    } catch {}
    return DEFAULT_SPLIT_PCT;
  }

  function saveWidth(pct) {
    try {
      localStorage.setItem(WIDTH_STORAGE_KEY, String(pct));
    } catch {}
  }

  function detectExternalEmbed(v) {
    const url = String(v?.sourceUrl || '').trim();
    if (!url) return null;
    try {
      const u = new URL(url);
      const host = u.hostname.toLowerCase();
      if (host.includes('tiktok.com')) {
        const m = /\/video\/(\d+)/.exec(u.pathname);
        if (m) return { type: 'iframe', isPortrait: true, src: `https://www.tiktok.com/embed/v2/${m[1]}` };
      }
      if (host.includes('instagram.com') || host.includes('instagr.am')) {
        const m = /\/(reel|reels|p)\/([A-Za-z0-9_-]+)/.exec(u.pathname);
        if (m) return { type: 'iframe', isPortrait: true, src: `https://www.instagram.com/${m[1] === 'p' ? 'p' : 'reel'}/${m[2]}/embed/` };
      }
      if (host.includes('vimeo.com')) {
        const m = /\/(\d+)/.exec(u.pathname);
        if (m) return { type: 'iframe', isPortrait: false, src: `https://player.vimeo.com/video/${m[1]}` };
      }
      if (/\.(mp3|m4a|wav|ogg|opus|aac|flac)(?:$|\?)/i.test(url)) {
        return { type: 'html_audio', isPortrait: false, src: url };
      }
      if (/\.(mp4|webm|mov|mkv)(?:$|\?)/i.test(url)) {
        return { type: 'html_video', isPortrait: Boolean(v?.isShort), src: url };
      }
    } catch {}
    return null;
  }

  function createController(deps) {
    const ICON = deps.ICON;
    const toast = deps.toast;
    const guarded = deps.guarded;
    const getDetail = deps.getDetail;
    const getState = deps.getState;
    const getTranslationPref = deps.getTranslationPref;
    const getAiSelection = deps.getAiSelection;
    const extractYtId = deps.extractYtId;
    const cleanShortTitle = deps.cleanShortTitle;
    const thumbImgHtml = deps.thumbImgHtml;
    const statusChip = deps.statusChip;
    const onAfterClose = deps.onAfterClose;
    const onStepPage = deps.onStepPage;
    const onToggleDone = deps.onToggleDone;
    const onReviewLogged = deps.onReviewLogged || (() => {});
    const onVaultSaved = deps.onVaultSaved || (() => {});

    const playerYt = global.FlaptapChannelsYt?.createController?.() || null;
    const htmlMedia = global.FlaptapChannelsYt?.createHtmlMediaController?.() || null;

    let resizerBound = false;
    let notesTimer = null;
    let notesSavedStatus = '';

    function syncActiveClipDom(clipId) {
      const st = getState();
      st.activeClipId = clipId || '';
      const host = document.getElementById('ch-player-host');
      if (!host) return;
      host.querySelectorAll('.ch-reel-line[data-review-id]').forEach((card) => {
        card.classList.toggle('is-playing', Boolean(st.activeClipId && card.dataset.reviewId === st.activeClipId));
      });
      host.querySelectorAll('.ch-audio-btn[data-ch-hear]').forEach((btn) => {
        btn.classList.toggle('is-playing', Boolean(st.activeClipId && btn.dataset.chHear === st.activeClipId));
      });
    }

    playerYt?.setClipStateListener?.(({ playing, clipId }) => syncActiveClipDom(playing ? clipId : ''));
    htmlMedia?.setClipStateListener?.(({ playing, clipId }) => syncActiveClipDom(playing ? clipId : ''));

    function currentVideo() {
      const detail = getDetail();
      const st = getState();
      return detail?.videos?.find((x) => x.id === st.playerVideoId) || null;
    }

    function currentIndex() {
      const detail = getDetail();
      const st = getState();
      if (!detail?.videos?.length) return -1;
      return detail.videos.findIndex((v) => v.id === st.playerVideoId);
    }

    function applySplitWidth(pct, persist = false) {
      const clamped = Math.max(MIN_SPLIT_PCT, Math.min(MAX_SPLIT_PCT, Math.round(pct * 10) / 10));
      const st = getState();
      st.playerMediaPct = clamped;
      const shell = document.getElementById('ch-player-shell');
      if (shell) {
        shell.style.setProperty('--ch-media-width', `${clamped}%`);
      }
      document.querySelectorAll('[data-ch-split-preset]').forEach((btn) => {
        btn.classList.toggle('active', Math.abs(Number(btn.dataset.chSplitPreset) - clamped) < 1.5);
      });
      if (persist) saveWidth(clamped);
      return clamped;
    }

    function initResizer() {
      const resizer = document.getElementById('ch-split-resizer');
      const body = document.getElementById('ch-player-body');
      const badge = document.getElementById('ch-split-badge');
      if (!resizer || !body) return;
      if (resizer.dataset.bound === '1') return;
      resizer.dataset.bound = '1';

      let dragging = false;

      const pctFromClientX = (clientX) => {
        const rect = body.getBoundingClientRect();
        if (rect.width <= 0) return DEFAULT_SPLIT_PCT;
        const isRtl = document.documentElement.getAttribute('dir') === 'rtl';
        let pct = ((clientX - rect.left) / rect.width) * 100;
        if (isRtl) pct = 100 - pct;
        return Math.max(MIN_SPLIT_PCT, Math.min(MAX_SPLIT_PCT, Math.round(pct * 10) / 10));
      };

      const onMove = (e) => {
        if (!dragging) return;
        const next = applySplitWidth(pctFromClientX(e.clientX), false);
        if (badge) {
          badge.hidden = false;
          badge.textContent = `${Math.round(next)}% / ${Math.round(100 - next)}%`;
        }
      };

      const endDrag = () => {
        if (!dragging) return;
        dragging = false;
        document.body.classList.remove('is-ch-resizing');
        resizer.classList.remove('is-dragging');
        if (badge) badge.hidden = true;
        saveWidth(getState().playerMediaPct || DEFAULT_SPLIT_PCT);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', endDrag);
        window.removeEventListener('pointercancel', endDrag);
      };

      resizer.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        dragging = true;
        document.body.classList.add('is-ch-resizing');
        resizer.classList.add('is-dragging');
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', endDrag);
        window.addEventListener('pointercancel', endDrag);
      });

      resizer.addEventListener('dblclick', () => {
        applySplitWidth(DEFAULT_SPLIT_PCT, true);
      });

      resizer.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const isRtl = document.documentElement.getAttribute('dir') === 'rtl';
        const delta = (e.key === 'ArrowRight' ? 2 : -2) * (isRtl ? -1 : 1);
        applySplitWidth((getState().playerMediaPct || DEFAULT_SPLIT_PCT) + delta, true);
      });
    }

    function ensurePlayerHost() {
      let host = document.getElementById('ch-player-host');
      if (!host) {
        host = document.createElement('div');
        host.id = 'ch-player-host';
        host.className = 'ch-host';
        host.addEventListener('click', deps.onClick);
        host.addEventListener('submit', deps.onSubmit);
        host.addEventListener('input', onHostInput);
        bindGestures(host);
        document.body.appendChild(host);
      }
      return host;
    }

    function onHostInput(e) {
      if (e.target.id === 'ch-player-notes-input') {
        const val = e.target.value;
        const vid = e.target.dataset.videoId;
        const chId = getState().channelId;
        const v = currentVideo();
        if (v) v.notes = val;
        notesSavedStatus = 'Saving…';
        const statusEl = document.getElementById('ch-notes-status');
        if (statusEl) statusEl.textContent = notesSavedStatus;
        clearTimeout(notesTimer);
        notesTimer = setTimeout(async () => {
          const res = await guarded(() => api.saveVideoNotes(chId, vid, val));
          notesSavedStatus = res?.video ? 'Saved' : 'Could not save';
          const el = document.getElementById('ch-notes-status');
          if (el) el.textContent = notesSavedStatus;
        }, 550);
      }
    }

    function bindGestures(host) {
      let touchY = 0;
      let touchInSide = false;
      host.addEventListener(
        'touchstart',
        (e) => {
          if (!getState().playerOpen || e.touches.length !== 1) return;
          touchY = e.touches[0].clientY;
          touchInSide = Boolean(e.target.closest?.('#ch-player-side'));
        },
        { passive: true },
      );
      host.addEventListener(
        'touchend',
        (e) => {
          if (!getState().playerOpen || touchInSide || !e.changedTouches?.length) return;
          const dy = e.changedTouches[0].clientY - touchY;
          if (dy < -60) step(1);
          else if (dy > 60) step(-1);
        },
        { passive: true },
      );
    }

    function mountMedia(v, seekOpts = {}) {
      const slot = document.getElementById('ch-player-iframe-slot');
      if (!slot) return;
      const st = getState();
      const ytId = extractYtId(v);
      htmlMedia?.destroy();

      if (ytId && !st.playerError) {
        playerYt?.setLoop?.(Boolean(st.playerLoop));
        void playerYt?.mount(slot, ytId, {
          startSec: Number(seekOpts.startSec) || 0,
          endSec: Number(seekOpts.endSec) || 0,
          clipId: seekOpts.clipId || null,
          autoplay: true,
          rate: st.playerRate,
          onError: () => {
            st.playerError = true;
            mountMedia(v);
          },
        });
        return;
      }

      playerYt?.destroy();
      const ext = detectExternalEmbed(v);
      if (ext && !st.playerError) {
        if (ext.type === 'iframe') {
          slot.innerHTML = `<iframe class="ch-yt-fallback-iframe" src="${esc(ext.src)}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen loading="lazy"></iframe>`;
          return;
        }
        if (ext.type === 'html_audio' || ext.type === 'html_video') {
          htmlMedia?.setLoop?.(Boolean(st.playerLoop));
          htmlMedia?.mount(slot, ext.src, {
            isAudio: ext.type === 'html_audio',
            rate: st.playerRate,
            startSec: seekOpts.startSec,
            endSec: seekOpts.endSec,
            clipId: seekOpts.clipId,
            onError: () => {
              st.playerError = true;
              mountMedia(v);
            },
          });
          return;
        }
      }

      slot.innerHTML = `<div class="ch-reel-fallback">
        ${thumbImgHtml(v)}
        <div class="ch-reel-fallback-card">
          <p>${st.playerError ? 'Inline playback restricted by platform.' : 'External Creator Post'}</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;">
            <a class="ch-btn ch-btn-primary ch-btn-sm" href="${esc(v.sourceUrl)}" target="_blank" rel="noopener">${ICON.ext}<span>Open Source</span></a>
            <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="open-in-studio" data-video="${esc(v.id)}">${ICON.sparkle}<span>Open in Studio</span></button>
          </div>
        </div>
      </div>`;
    }

    function seekTo(startSec, endSec = 0, clipId = '') {
      const v = currentVideo();
      if (!v) return;
      if (extractYtId(v) && !getState().playerError) {
        if (playerYt && playerYt.seekAndPlay(startSec, endSec, { clipId })) return;
        mountMedia(v, { startSec, endSec, clipId });
        return;
      }
      if (htmlMedia && htmlMedia.seekAndPlay(startSec, endSec, { clipId })) return;
      mountMedia(v, { startSec, endSec, clipId });
    }

    function isPlayingClip(clipId) {
      return Boolean(playerYt?.isPlayingClip?.(clipId) || htmlMedia?.isPlayingClip?.(clipId));
    }

    function pauseMedia() {
      playerYt?.pause?.();
      htmlMedia?.pause?.();
    }

    function getCurrentPlaybackTime() {
      return playerYt?.getCurrentTime?.() || htmlMedia?.getCurrentTime?.() || 0;
    }

    function cycleRate() {
      const st = getState();
      const rates = [1.0, 0.75, 1.25];
      const idx = rates.findIndex((r) => Math.abs(r - st.playerRate) < 0.05);
      st.playerRate = rates[(idx + 1) % rates.length];
      playerYt?.setRate?.(st.playerRate);
      htmlMedia?.setRate?.(st.playerRate);
      refreshRailOnly();
    }

    function toggleLoop() {
      const st = getState();
      st.playerLoop = !st.playerLoop;
      playerYt?.setLoop?.(st.playerLoop);
      htmlMedia?.setLoop?.(st.playerLoop);
      refreshRailOnly();
    }

    function mountAiSelectorIfNeeded() {
      const st = getState();
      if (!st.playerAiOpen) return;
      const langSel = document.getElementById('ch-player-lang-select');
      const dialectSel = document.getElementById('ch-player-dialect-select');
      const resetBtn = document.getElementById('ch-player-lang-reset');
      const scopeBadge = document.getElementById('ch-player-lang-scope');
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
            const pill = document.getElementById('ch-player-lang-pill');
            if (pill) pill.textContent = getTranslationPref().shortLabel;
          },
        });
      }
      const slot = document.getElementById('ch-player-ai-slot');
      if (slot && global.FlaptapAntigravityLink && !slot.dataset.mounted) {
        slot.dataset.mounted = '1';
        global.FlaptapAntigravityLink.mount(slot, { compact: true });
      }
    }

    function buildDockHtml(v, idx) {
      const st = getState();
      const isDone = v.status === 'done';
      const justDone = st.lastDoneId === v.id;
      const review = st.videoReview.videoId === v.id ? st.videoReview : null;
      const itemsCount = review?.items?.length || v.reviewCount || 0;

      return `<div class="ch-dock-group">
          <button type="button" class="ch-dock-btn" data-ch-act="player-prev" ${idx <= 0 && (getDetail()?.pagination?.page || 1) <= 1 ? 'disabled' : ''} title="Previous (Up / K)">${ICON.up}</button>
          <button type="button" class="ch-dock-orb ${isDone ? 'is-done' : ''} ${justDone ? 'is-burst' : ''}" data-ch-act="check-all" data-video="${esc(v.id)}" aria-pressed="${isDone}" title="${isDone ? 'Completed (D)' : 'Mark complete (D)'}">${ICON.check}</button>
          <button type="button" class="ch-dock-btn ch-dock-next" data-ch-act="player-done-next" data-video="${esc(v.id)}" title="Complete &amp; Next">${ICON.down}<span>Next</span></button>
        </div>
        <div class="ch-dock-group">
          <button type="button" class="ch-dock-btn ${st.playerRate !== 1 ? 'is-active' : ''}" data-ch-act="player-rate" title="Cycle speed">${st.playerRate}×</button>
          <button type="button" class="ch-dock-btn ${st.playerLoop ? 'is-active' : ''}" data-ch-act="player-loop" title="Loop active clip">${ICON.reset}<span>Loop</span></button>
          <button type="button" class="ch-dock-btn ch-rail-drawer-btn" data-ch-act="player-drawer" title="Study panel">${ICON.shelf}<span>${itemsCount}</span></button>
          <button type="button" class="ch-dock-btn" data-ch-act="open-in-studio" data-video="${esc(v.id)}" title="Open in Media Hub Studio">${ICON.sparkle}<span>Studio</span></button>
          <a class="ch-dock-btn" href="${esc(v.sourceUrl)}" target="_blank" rel="noopener" title="Open original">${ICON.ext}</a>
        </div>`;
    }

    function renderExpressionsTab(v, review) {
      const st = getState();
      const status = review?.status || v.reviewStatus || '';
      const items = review?.items || [];
      const extracting = status === 'pending' || status === 'running';
      const langPref = getTranslationPref();

      const headerBar = `<div class="ch-reel-shelf-head">
        <span>${ICON.shelf}<b>Extracted Expressions (${items.length})</b></span>
        <div style="display:flex;gap:6px;align-items:center;">
          <button type="button" class="ch-btn ch-btn-primary ch-btn-sm" data-ch-act="review-extract" data-video="${esc(v.id)}" data-force="1" ${extracting ? 'disabled' : ''}>
            ${extracting ? '<span class="ch-btn-spin"></span><span>Extracting…</span>' : `${ICON.sparkle}<span>${items.length ? 'Re-extract' : 'Extract with AI'}</span>`}
          </button>
        </div>
      </div>`;

      let cardsHtml = '';
      if (items.length) {
        const freshCls = st.freshAnimateVideoId === v.id ? 'is-fresh' : '';
        const refreshBanner = extracting
          ? `<div class="ch-reel-refresh-bar"><span class="ch-btn-spin"></span><span>Re-analyzing into ${esc(langPref.displayLabel)}…</span></div>`
          : '';

        cardsHtml = `${refreshBanner}<div class="ch-reel-lines ${extracting ? 'is-refreshing' : ''}">${items
          .map((item, idx) => {
            const examples = Array.isArray(item.examples) ? item.examples : [];
            const playing = Boolean(st.activeClipId && st.activeClipId === item.id);
            const isSaved = st.vaultedIds.has(item.id);
            const rangeLabel = global.FlaptapChannelsReview.fmtClipRange(item.startSec, item.endSec);
            const revBtn = global.FlaptapReviewCounter?.buttonHtml
              ? global.FlaptapReviewCounter.buttonHtml({
                  id: item.id,
                  count: Math.max(1, Number(item.reviewCount) || 1),
                  size: 'sm',
                })
              : `<button type="button" class="ch-rev-btn is-sm" data-ch-log-review="${esc(item.id)}">${item.reviewCount || 1}×</button>`;

            return `<article class="ch-reel-line ${freshCls} ${playing ? 'is-playing' : ''}" data-review-id="${esc(item.id)}" style="--ch-stagger:${Math.min(idx, 8)}">
              <div class="ch-reel-line-top">
                <div class="ch-review-badges">
                  <span class="ch-kind-chip is-${esc(item.kind)}">${esc(global.FlaptapChannelsReview.kindLabel(item.kind))}</span>
                </div>
                <div class="ch-reel-line-btns">
                  ${revBtn}
                  <button type="button" class="ch-speak-pill" data-ch-speak-text="${esc(item.text)}" title="Pronounce">${ICON.audio}</button>
                  <button type="button" class="ch-audio-btn ${playing ? 'is-playing' : ''}" data-ch-hear="${esc(item.id)}" title="Play clip">${ICON.play}<span>${esc(rangeLabel)}</span></button>
                  <button type="button" class="ch-icon-btn ch-icon-btn-xs ${isSaved ? 'is-saved' : ''}" data-ch-review-vault="${esc(item.id)}" title="Save to Vocabulary">${isSaved ? ICON.check : ICON.plus}</button>
                </div>
              </div>
              <div class="ch-reel-line-title">
                <strong dir="ltr">${esc(item.text)}</strong>
                ${item.ipa ? `<span class="ch-review-ipa" dir="ltr">${esc(item.ipa)}</span>` : ''}
              </div>
              ${
                item.translation || item.meaning
                  ? `<div class="ch-reel-meaning-box">
                      ${item.translation ? `<p class="ch-tr" dir="auto">${esc(item.translation)}</p>` : ''}
                      ${item.meaning ? `<p class="ch-meaning" dir="auto">${esc(item.meaning)}</p>` : ''}
                    </div>`
                  : ''
              }
              ${
                examples.length
                  ? `<div class="ch-reel-examples">${examples
                      .slice(0, 2)
                      .map(
                        (ex) => `<div class="ch-example-row is-compact">
                          <button type="button" class="ch-example-speak" data-ch-speak-text="${esc(ex.en)}" title="Pronounce example">${ICON.audio}</button>
                          <div class="ch-example-copy">
                            <span class="ch-example-en" dir="ltr">${esc(ex.en)}</span>
                            ${ex.tr ? `<span class="ch-example-tr" dir="auto">${esc(ex.tr)}</span>` : ''}
                          </div>
                        </div>`,
                      )
                      .join('')}</div>`
                  : ''
              }
              ${item.focusTip ? `<p class="ch-review-focus" dir="auto">${ICON.sparkle}<span>${esc(item.focusTip)}</span></p>` : ''}
            </article>`;
          })
          .join('')}</div>`;
      } else if (review?.loading || extracting) {
        cardsHtml = `<div class="ch-reel-shelf-loading"><span class="ch-btn-spin"></span><span>Analyzing &amp; translating into ${esc(langPref.displayLabel)}…</span></div>`;
      } else if (status === 'failed') {
        cardsHtml = `<div class="ch-reel-shelf-empty is-error"><p>${esc(review?.error || 'Could not extract expressions.')} Use <b>Paste Transcript</b> tab or add manually below.</p></div>`;
      } else {
        cardsHtml = `<div class="ch-reel-shelf-empty"><p>Press <b>Extract with AI</b> to pull grounded idioms, phrasal verbs, IPA, and clips in ${esc(langPref.displayLabel)}.</p></div>`;
      }

      const manualForm = `<details class="ch-addword-details ch-reel-addword">
        <summary>+ Add expression manually</summary>
        <form class="ch-addword-manual" data-ch-add-manual="${esc(v.id)}">
          <input name="text" placeholder="Expression (e.g. Bite the bullet)" required aria-label="Expression">
          <input name="translation" placeholder="${esc(langPref.displayLabel)} translation" aria-label="Translation">
          <input name="exampleEn" placeholder="Example sentence (optional)" aria-label="Example">
          <div style="display:flex;gap:8px;align-items:center;">
            <input name="startSec" id="ch-manual-start-sec" type="number" step="0.1" min="0" placeholder="Timestamp (sec)" style="max-width:140px;" aria-label="Start second">
            <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="grab-time">Use video time</button>
            <button class="ch-btn ch-btn-primary ch-btn-sm" type="submit" style="margin-inline-start:auto;">${ICON.plus}<span>Save (1×)</span></button>
          </div>
        </form>
      </details>`;

      return `${headerBar}${cardsHtml}${manualForm}`;
    }

    function renderNotesTab(v) {
      return `<div class="ch-player-notes-pane">
        <div class="ch-player-notes-head">
          <span>Personal study notes for this item</span>
          <span id="ch-notes-status" class="ch-notes-status">${esc(notesSavedStatus || 'Auto-saved')}</span>
        </div>
        <textarea id="ch-player-notes-input" class="ch-player-notes-area" data-video-id="${esc(v.id)}" placeholder="Write pronunciation reminders, timestamps, or situations where you'll use these idioms…">${esc(v.notes || '')}</textarea>
      </div>`;
    }

    function renderTranscriptTab(v, review) {
      const extracting = review?.status === 'pending' || review?.status === 'running';
      return `<div class="ch-player-transcript-pane">
        <p class="ch-muted">For TikTok, Instagram, X, or captionless videos — paste spoken text or captions below and Antigravity AI will extract grounded idioms, IPA, and examples.</p>
        <form class="ch-form" data-ch-manual-transcript="${esc(v.id)}">
          <textarea name="manualTranscript" rows="8" placeholder="Paste the video transcript, captions, or spoken lines here..." required></textarea>
          <div class="ch-sheet-actions">
            <button type="submit" class="ch-btn ch-btn-primary" ${extracting ? 'disabled' : ''}>
              ${extracting ? '<span class="ch-btn-spin"></span><span>Extracting…</span>' : `${ICON.sparkle}<span>Extract Idioms from Transcript</span>`}
            </button>
          </div>
        </form>
      </div>`;
    }

    function buildSideHtml(v, total) {
      const st = getState();
      const review = st.videoReview.videoId === v.id ? st.videoReview : null;
      const itemsCount = review?.items?.length || 0;
      const langPref = getTranslationPref();
      const activeTab = st.playerSideTab || 'expressions';

      return `<div class="ch-reel-side-head">
          <div>
            <span class="ch-eyebrow">${esc(v.platform || 'Media')} · #${v.queueOrderNumber} of ${total}</span>
            <h2 dir="auto">${esc(cleanShortTitle(v.title))}</h2>
          </div>
          <div class="ch-reel-side-head-actions">
            <button type="button" id="ch-player-lang-pill" class="ch-lang-badge" data-ch-act="toggle-player-ai">${esc(langPref.shortLabel)}</button>
            <button type="button" class="ch-icon-btn ch-icon-btn-sm ${st.playerAiOpen ? 'is-on' : ''}" data-ch-act="toggle-player-ai" title="AI &amp; Translation">${ICON.sparkle}</button>
            <button type="button" class="ch-icon-btn ch-drawer-close-btn" data-ch-act="player-drawer" aria-label="Close drawer">${ICON.close}</button>
          </div>
        </div>

        ${
          st.playerAiOpen
            ? `<div class="ch-ai-drawer ch-settings-panel">
                <div class="ch-lang-drawer">
                  <div class="ch-lang-drawer-head">
                    <span>Translation language &amp; dialect</span>
                    <span id="ch-player-lang-scope" class="ch-lang-scope"></span>
                    <button type="button" id="ch-player-lang-reset" class="tp-reset-btn tp-reset-btn--inline" hidden>Use Global</button>
                  </div>
                  <div class="tp-dual-row">
                    <select id="ch-player-lang-select" class="ch-select-sm"></select>
                    <select id="ch-player-dialect-select" class="ch-select-sm tp-dialect-select"></select>
                  </div>
                </div>
                <div id="ch-player-ai-slot"></div>
              </div>`
            : ''
        }

        <div class="ch-seg-toggle ch-player-side-tabs" role="tablist">
          <button type="button" class="${activeTab === 'expressions' ? 'active' : ''}" data-ch-player-tab="expressions">Expressions (${itemsCount})</button>
          <button type="button" class="${activeTab === 'notes' ? 'active' : ''}" data-ch-player-tab="notes">Notes</button>
          <button type="button" class="${activeTab === 'transcript' ? 'active' : ''}" data-ch-player-tab="transcript">Paste Transcript</button>
        </div>

        <div class="ch-reel-shelf">
          ${
            activeTab === 'notes'
              ? renderNotesTab(v)
              : activeTab === 'transcript'
                ? renderTranscriptTab(v, review)
                : renderExpressionsTab(v, review)
          }
        </div>`;
    }

    function refreshSide() {
      const st = getState();
      const detail = getDetail();
      if (!st.playerOpen || !detail) return;
      const host = document.getElementById('ch-player-host');
      const v = currentVideo();
      if (!host || !v) return;
      const side = host.querySelector('#ch-player-side');
      if (side) {
        const prevScroll = side.scrollTop;
        side.innerHTML = buildSideHtml(v, detail.stats.totalVideos);
        side.scrollTop = prevScroll;
        mountAiSelectorIfNeeded();
        syncActiveClipDom(st.activeClipId);
      }
      refreshRailOnly();
    }

    function refreshRailOnly() {
      const st = getState();
      const detail = getDetail();
      if (!st.playerOpen || !detail) return;
      const idx = Math.max(0, currentIndex());
      const v = detail.videos?.[idx];
      const dock = document.getElementById('ch-player-rail');
      if (dock && v) dock.innerHTML = buildDockHtml(v, idx);
    }

    function render() {
      const host = ensurePlayerHost();
      const st = getState();
      const detail = getDetail();
      if (!st.playerOpen || !detail) {
        playerYt?.destroy();
        htmlMedia?.destroy();
        host.innerHTML = '';
        return;
      }

      const list = detail.videos || [];
      const idx = Math.max(0, currentIndex());
      const v = list[idx];
      if (!v) return close();

      if (!st.playerMediaPct) st.playerMediaPct = loadSavedWidth();
      const s = detail.stats;
      const sameVideoMounted = st.playerIframeId === v.id && host.querySelector('#ch-player-iframe-slot');

      if (sameVideoMounted) {
        refreshSide();
        const topStats = host.querySelector('#ch-player-top-stats');
        if (topStats) {
          topStats.innerHTML = `<span><b>${s.completedVideos}</b>/${s.totalVideos} (${s.completionPct}%)</span>${statusChip(v.status, v.isUpNext)}`;
        }
        host.querySelector('#ch-player-shell')?.classList.toggle('is-drawer-open', st.playerDrawerOpen);
        return;
      }

      st.playerIframeId = v.id;
      const isPortrait = v.isShort !== false && !/youtube$/i.test(v.platform || '');
      const aspectCls = isPortrait ? 'is-portrait' : 'is-landscape';
      const curPct = st.playerMediaPct || DEFAULT_SPLIT_PCT;

      host.innerHTML = `<div id="ch-player-shell" class="ch-player-overlay ${st.playerDrawerOpen ? 'is-drawer-open' : ''}" style="--ch-media-width:${curPct}%" role="dialog" aria-modal="true" aria-label="Creator Radar Studio Player">
        <header class="ch-player-top">
          <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-ch-act="close-player">${ICON.back}<span>Back</span></button>
          <div class="ch-player-title">
            <strong>${esc(detail.title)}</strong>
            <span>#${v.queueOrderNumber} · <bdi dir="auto">${esc(cleanShortTitle(v.title))}</bdi></span>
          </div>
          <div class="ch-split-presets" role="group" aria-label="Media pane width">
            <button type="button" class="${Math.abs(curPct - 25) < 2 ? 'active' : ''}" data-ch-split-preset="25">25%</button>
            <button type="button" class="${Math.abs(curPct - 40) < 2 ? 'active' : ''}" data-ch-split-preset="40">40%</button>
            <button type="button" class="${Math.abs(curPct - 55) < 2 ? 'active' : ''}" data-ch-split-preset="55">55%</button>
          </div>
          <div id="ch-player-top-stats" class="ch-player-top-stats">
            <span><b>${s.completedVideos}</b>/${s.totalVideos} (${s.completionPct}%)</span>
            ${statusChip(v.status, v.isUpNext)}
          </div>
        </header>
        <div id="ch-player-body" class="ch-player-body">
          <div class="ch-reel-stage">
            <div id="ch-player-iframe-slot" class="ch-reel-frame ${aspectCls}"></div>
            <div id="ch-player-rail" class="ch-reel-dock">${buildDockHtml(v, idx)}</div>
          </div>
          <div id="ch-split-resizer" class="ch-split-resizer" role="separator" aria-orientation="vertical" aria-label="Resize video and study workspace" tabindex="0" title="Drag to resize · Double-click to reset to 25%">
            <span class="ch-split-grip" aria-hidden="true"></span>
            <span id="ch-split-badge" class="ch-split-badge" hidden>25% / 75%</span>
          </div>
          <div class="ch-drawer-backdrop" data-ch-act="player-drawer" aria-hidden="true"></div>
          <aside id="ch-player-side" class="ch-reel-side">${buildSideHtml(v, s.totalVideos)}</aside>
        </div>
      </div>`;

      initResizer();
      mountMedia(v);
      mountAiSelectorIfNeeded();
    }

    function open(videoId) {
      const detail = getDetail();
      const st = getState();
      const list = detail?.videos || [];
      const target = list.find((v) => v.id === videoId) || detail?.upNextVideo || list[0];
      if (!target) return toast('No items to play yet.');
      st.playerOpen = true;
      st.playerVideoId = target.id;
      st.playerError = false;
      st.playerDrawerOpen = false;
      st.playerSideTab = st.playerSideTab || 'expressions';
      st.activeClipId = '';
      document.body.classList.add('ch-player-lock');
      render();
      void deps.loadVideoReview(target.id);
    }

    function close() {
      const st = getState();
      if (!st.playerOpen) return;
      st.playerOpen = false;
      st.playerVideoId = '';
      st.playerIframeId = '';
      st.playerError = false;
      st.playerDrawerOpen = false;
      st.activeClipId = '';
      if (st.videoReview.timer) clearTimeout(st.videoReview.timer);
      st.videoReview = { videoId: '', status: '', items: [], error: '', loading: false, timer: null };
      playerYt?.destroy();
      htmlMedia?.destroy();
      speech?.stop();
      document.body.classList.remove('ch-player-lock', 'is-ch-resizing');
      const host = document.getElementById('ch-player-host');
      if (host) host.innerHTML = '';
      onAfterClose();
    }

    function step(delta) {
      const st = getState();
      const detail = getDetail();
      const list = detail?.videos || [];
      const idx = currentIndex();
      if (idx < 0) return;
      const nextIdx = idx + delta;
      if (nextIdx >= 0 && nextIdx < list.length) {
        st.playerVideoId = list[nextIdx].id;
        st.playerError = false;
        st.activeClipId = '';
        render();
        void deps.loadVideoReview(st.playerVideoId);
        return;
      }

      const p = detail?.pagination;
      if (delta > 0 && p && p.page < p.totalPages) {
        void onStepPage(p.page + 1, 'first');
      } else if (delta < 0 && p && p.page > 1) {
        void onStepPage(p.page - 1, 'last');
      } else {
        toast(delta < 0 ? 'Already at the first item.' : 'You reached the end of this feed.');
      }
    }

    function handleClick(e) {
      const t = e.target;
      const presetBtn = t.closest('[data-ch-split-preset]');
      if (presetBtn) {
        applySplitWidth(Number(presetBtn.dataset.chSplitPreset), true);
        return true;
      }
      const tabBtn = t.closest('[data-ch-player-tab]');
      if (tabBtn) {
        getState().playerSideTab = tabBtn.dataset.chPlayerTab || 'expressions';
        refreshSide();
        return true;
      }
      const actEl = t.closest('[data-ch-act]');
      const act = actEl?.dataset.chAct;
      if (act === 'player-loop') { toggleLoop(); return true; }
      if (act === 'player-rate') { cycleRate(); return true; }
      if (act === 'grab-time') {
        const inp = document.getElementById('ch-manual-start-sec');
        if (inp) inp.value = String(Math.round(getCurrentPlaybackTime() * 10) / 10);
        return true;
      }
      if (act === 'open-in-studio') {
        const v = currentVideo();
        if (v?.sourceUrl) {
          close();
          global.FlaptapRouter?.navigate?.('media-hub');
          setTimeout(() => {
            const inp = document.getElementById('youtube-url-input');
            if (inp) {
              inp.value = v.sourceUrl;
              inp.dispatchEvent(new Event('input', { bubbles: true }));
              inp.focus();
            }
          }, 80);
        }
        return true;
      }
      return false;
    }

    return {
      open,
      close,
      step,
      render,
      refreshSide,
      refreshRailOnly,
      seekTo,
      isPlayingClip,
      pauseMedia,
      applySplitWidth,
      handleClick,
      handleReviewLogged: onReviewLogged,
      handleVaultSaved: onVaultSaved,
    };
  }

  global.FlaptapChannelsPlayer = {
    createController,
  };
})(window);
