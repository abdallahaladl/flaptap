/* ==========================================================================
   FLAPTAP LENSES — STUDY CARD
   Opens from a coloured phrase. Top to bottom: the phrase, one row to hear it,
   three sections beside their own menu, and one row to finish it and go on.
   It always opens silent, on the meaning. Only Loop is remembered.
   ========================================================================== */

(function () {
  'use strict';

  const store = window.FlaptapLensStore;
  const { t } = window.FlaptapLensText;
  const { escapeHtml } = window.FlaptapUtils;
  const icon = window.FlaptapIcon;
  /** Same natural lead-in and decay the studio uses for single words. */
  const LEAD_MS = 25;
  const TAIL_MS = 55;
  /** The line under the card finishes unfolding in this time (--ap-glide). */
  const GLIDE_MS = 440;
  const RANGE_KEY = 'lens-card';
  const RTL = /[\u0590-\u08FF\uFB1D-\uFEFC]/;

  let root = null;
  let current = null;
  let siblings = [];
  let anchor = null;
  let failure = '';
  let view = 'meaning';
  /** What Play says: the phrase, or the whole sentence around it. */
  let scope = 'phrase';
  let playing = false;
  /** The explanation on screen, and the term that has already made its entrance. */
  let shownCard = null;
  let entered = null;
  const { prefs } = store.state;

  const bridge = () => window.FlaptapStudioBridge;
  const button = (act) => root.querySelector(`[data-lens-act="${act}"]`);

  function ensureRoot() {
    if (root) return root;
    root = document.createElement('div');
    root.id = 'lens-inspector';
    root.className = 'lens-inspector';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-labelledby', 'li-term');
    root.hidden = true;
    document.body.append(root);
    root.addEventListener('click', onClick);
    root.addEventListener('keydown', onTabKey);
    return root;
  }

  /** Every place this term appears in the lesson, within its lens. */
  function occurrences() {
    return store.state.findings.filter((f) => f.lensId === current.lensId && f.termKey === current.termKey);
  }

  /* ---- Opening ---- */

  function open(findingIds, anchorEl) {
    siblings = findingIds.map((id) => store.state.findings.find((f) => f.id === id)).filter(Boolean);
    if (!siblings.length) return;
    anchor = anchorEl;
    show(siblings[0]);
  }

  /** Every item starts the same way: silent, on its meaning, set to the phrase. */
  function show(finding) {
    if (bridge().getPlaybackState().isPlaying) bridge().pausePlayback();
    current = finding;
    failure = '';
    view = 'meaning';
    scope = 'phrase';
    ensureRoot().hidden = false;
    render();
    position();
    requestAnimationFrame(position);
    setTimeout(position, GLIDE_MS);
    if (!store.getCard(current)) loadCard();
  }

  /** Shows a finding that is somewhere else in the transcript, and brings its words into view. */
  function goTo(finding) {
    siblings = [finding];
    const word = [...document.querySelectorAll(`[data-lens-ids~="${finding.id}"]`)].find((el) => el.offsetParent);
    if (word) {
      anchor = word;
      word.scrollIntoView({ block: 'center', behavior: 'smooth' });
      window.FlaptapLensPainter.setHot(word);
    }
    show(finding);
  }

  async function loadCard() {
    const requested = current;
    failure = '';
    render();
    try {
      await store.loadCard(requested);
      if (current === requested && !store.getCard(requested)) failure = t('noCard');
    } catch (err) {
      if (current === requested) failure = store.friendlyError(err?.message);
    }
    // The store has already drawn the explanation if it arrived.
    if (current === requested && failure) {
      render();
      position();
    }
  }

  function close() {
    if (!root || root.hidden) return false;
    root.hidden = true;
    if (playing) bridge().pausePlayback();
    current = null;
    entered = null;
    anchor = null;
    return true;
  }

  /* ---- Listening ---- */

  function play() {
    const [from, to] = scope === 'phrase' ? [current.startMs - LEAD_MS, current.endMs + TAIL_MS] : [current.lineStartMs, current.lineEndMs];
    bridge().playRange(from / 1000, to / 1000, { rangeKey: RANGE_KEY, label: current.quote, loop: prefs.loop });
  }

  /** A change of scope or Loop reaches what is playing now, but never starts the sound. */
  const replayIfPlaying = () => playing && play();

  function onPlaybackState({ detail }) {
    playing = detail.isPlaying && detail.rangeKey === RANGE_KEY;
    if (!current) return;
    syncActions();
    if (!playing) root.style.setProperty('--heard', '0%');
  }

  /** The phrase fills with colour while it is being said. */
  function onPlaybackFrame({ detail }) {
    if (!playing || !current) return;
    const part = (detail.nowMs - current.startMs) / Math.max(1, current.endMs - current.startMs);
    root.style.setProperty('--heard', `${Math.round(Math.min(1, Math.max(0, part)) * 100)}%`);
  }

  /* ---- Moving on ---- */

  function mention(delta) {
    const all = occurrences();
    goTo(all[(all.indexOf(current) + delta + all.length) % all.length]);
  }

  /** The next item in the video that is not learned yet, starting over at the end. */
  function nextItem() {
    const items = store.groupItems(store.getVisible()).map(([first]) => first);
    const at = items.findIndex((f) => f.lensId === current.lensId && f.termKey === current.termKey);
    return [...items.slice(at + 1), ...items.slice(0, Math.max(0, at))].find((f) => !store.state.known.has(f.termKey)) || null;
  }

  function showView(next) {
    view = next;
    root.querySelector('.li-nav')?.style.setProperty('--at', views(shownCard).findIndex((v) => v.id === next));
    root.querySelectorAll('[data-lens-view]').forEach((tab) => {
      const on = tab.dataset.lensView === next;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
    });
    root.querySelectorAll('.li-panel').forEach((panel) => panel.classList.toggle('is-on', panel.id === `li-panel-${next}`));
  }

  function onTabKey(e) {
    const tab = e.target.closest('[data-lens-view]');
    const delta = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!tab || !delta) return;
    e.preventDefault();
    e.stopPropagation();
    const tabs = [...root.querySelectorAll('[data-lens-view]')];
    const next = tabs.at((tabs.indexOf(tab) + delta) % tabs.length);
    showView(next.dataset.lensView);
    next.focus();
  }

  function openMore() {
    const finding = current;
    window.FlaptapPopup.choose({
      anchor: () => button('more'),
      title: t('moreActions'),
      options: [
        { id: 'copy', icon: 'copy', label: t('copyPhrase') },
        { id: 'remove', icon: 'trash', label: t('removeItem') },
      ],
      onPick: (id) => run(id, finding),
    });
  }

  const ACTIONS = {
    close,
    play: () => (playing ? bridge().pausePlayback() : play()),
    loop() {
      store.setPref('loop', !prefs.loop);
      syncActions();
      replayIfPlaying();
    },
    phrase: () => setScope('phrase'),
    sentence: () => setScope('sentence'),
    next: () => mention(1),
    prev: () => mention(-1),
    retry: loadCard,
    more: openMore,
    forward() {
      const next = nextItem();
      if (next) goTo(next);
    },
    async known(finding) {
      const learned = !store.state.known.has(finding.termKey);
      window.FlaptapCheck.animate(button('known'), learned);
      await store.setKnown(finding.termKey, learned);
    },
    async remove(finding) {
      await store.removeFinding(finding);
      close();
    },
    async copy(finding) {
      await navigator.clipboard.writeText(finding.quote);
      bridge().showToast(t('copied'));
    },
    async save(finding) {
      const card = store.getCard(finding);
      await bridge().saveVocabulary({
        term: finding.quote,
        ipa: card?.ipa,
        partOfSpeech: finding.kind,
        definition: card?.meaning,
        translation: card?.gloss,
        contextSentence: finding.lineText,
        timestampSec: finding.startMs / 1000,
      });
      if (current) syncActions();
    },
    ask(finding) {
      close();
      bridge().openAskAi(`Explain "${finding.quote}" as used here: "${finding.lineText}"`);
    },
  };

  function setScope(next) {
    scope = next;
    syncActions();
    replayIfPlaying();
  }

  async function run(act, finding) {
    try {
      await ACTIONS[act](finding);
    } catch (err) {
      bridge().showToast(err?.message || t('failed'));
    }
  }

  function onClick(e) {
    const lensTab = e.target.closest('[data-lens-tab]');
    if (lensTab) return show(siblings[Number(lensTab.dataset.lensTab)]);
    const viewTab = e.target.closest('[data-lens-view]');
    if (viewTab) return showView(viewTab.dataset.lensView);
    const act = e.target.closest('[data-lens-act]')?.dataset.lensAct;
    if (act && current) run(act, current);
  }

  /* ---- Drawing ---- */

  /** Long wording gets smaller type, so the card keeps its height. */
  const termSize = (text) => (text.length <= 26 ? 'l' : text.length <= 60 ? 'm' : 's');

  function render() {
    const card = store.getCard(current);
    shownCard = card;
    root.style.cssText += `;${store.lensStyle(current.lensId)};--heard:0%`;
    root.classList.toggle('is-fresh', Boolean(card) && entered !== current.termKey);
    if (card) entered = current.termKey;
    root.innerHTML = `
      ${renderTop()}
      <div class="li-term" id="li-term" dir="ltr" data-size="${termSize(current.quote)}">
        <strong>${escapeHtml(current.quote)}</strong>
        ${card?.ipa ? `<span>${escapeHtml(card.ipa)}</span>` : ''}
      </div>
      <div class="li-player" role="group" aria-label="${t('listen')}">
        <button type="button" class="li-play" data-lens-act="play"><i>${icon('play-solid')}${icon('pause-solid')}</i><span></span></button>
        <div class="li-scope" role="radiogroup" aria-label="${t('whatToPlay')}">
          <button type="button" role="radio" data-lens-act="phrase">${t('phrase')}</button>
          <button type="button" role="radio" data-lens-act="sentence">${t('sentence')}</button>
        </div>
        <button type="button" class="li-loop" data-lens-act="loop" aria-label="${t('loop')}" title="${t('loopHint')}">${icon('repeat')}<span>${t('loop')}</span></button>
      </div>
      ${card ? renderCard(card) : failure ? renderFailure() : renderSkeleton()}
      <footer class="li-foot">
        <button type="button" class="li-known" role="checkbox" data-lens-act="known">
          <i class="lens-tick" aria-hidden="true">${window.FlaptapCheck.ICON_SVG}</i>
          <span><b></b><small class="lens-words"></small></span>
        </button>
        <button type="button" class="li-side" data-lens-act="save"></button>
        <button type="button" class="li-side" data-lens-act="ask" title="${t('askAi')}" aria-label="${t('askAi')}">${icon('message-square')}</button>
        <button type="button" class="li-next" data-lens-act="forward" title="${t('nextHint')}" aria-label="${t('next')}"><span>${t('next')}</span>${icon('arrow-right')}</button>
      </footer>`;
    syncActions();
    if (card) showView(view);
  }

  function renderTop() {
    const all = occurrences();
    const name = (f) => escapeHtml(store.getLens(f.lensId).name);
    const lenses = siblings.length > 1
      ? `<div class="li-lenses" role="tablist" aria-label="${t('foundHere')}">${siblings.map((f, i) => `
          <button type="button" role="tab" data-lens-tab="${i}" aria-selected="${f === current}" title="${escapeHtml(f.quote)}" style="${store.lensStyle(f.lensId)}"><i class="lens-dot"></i>${name(f)}</button>`).join('')}</div>`
      : `<span class="li-lens"><i class="lens-dot"></i>${name(current)}</span>`;
    return `
      <header class="li-top">
        ${lenses}
        ${current.cefr ? `<span class="li-level ltr-num" title="${t('level')}">${escapeHtml(current.cefr)}</span>` : ''}
        <span class="li-tools">
          ${all.length > 1
            ? `<button type="button" class="li-icon" data-lens-act="prev" title="${t('previousTime')}" aria-label="${t('previousTime')}">${icon('chevron-left')}</button>
               <span class="li-count ltr-num" title="${t('saidInVideo', { n: all.length })}">${all.indexOf(current) + 1}/${all.length}</span>
               <button type="button" class="li-icon" data-lens-act="next" title="${t('nextTime')}" aria-label="${t('nextTime')}">${icon('chevron-right')}</button>`
            : ''}
          <button type="button" class="li-icon" data-lens-act="more" title="${t('more')}" aria-label="${t('more')}" aria-haspopup="menu" aria-expanded="false">${icon('more-horizontal')}</button>
          <button type="button" class="li-icon" data-lens-act="close" title="${t('close')}" aria-label="${t('close')}">${icon('x')}</button>
        </span>
      </header>`;
  }

  /** Pressed states change in place, so the button you pressed keeps focus and can animate. */
  function syncActions() {
    if (!root || root.hidden || !current) return;
    const play = button('play');
    play.classList.toggle('is-playing', playing);
    play.querySelector('span').textContent = t(playing ? 'pause' : 'play');
    button('loop').setAttribute('aria-pressed', String(prefs.loop));
    for (const name of ['phrase', 'sentence']) button(name).setAttribute('aria-checked', String(scope === name));

    const known = store.state.known.has(current.termKey);
    const { done, total } = store.progress(current.lensId);
    const check = button('known');
    check.setAttribute('aria-checked', String(known));
    check.style.setProperty('--learned', total ? done / total : 0);
    check.querySelector('b').textContent = t(known ? 'learned' : 'markLearned');
    check.querySelector('small').textContent = t('doneOf', { done, total, lens: store.getLens(current.lensId).name });

    const save = button('save');
    const saved = bridge().isTermSaved(current.quote);
    save.disabled = saved;
    save.title = t(saved ? 'savedWord' : 'saveWord');
    save.setAttribute('aria-label', save.title);
    save.innerHTML = icon(saved ? 'bookmark-check' : 'bookmark-plus');
    const forward = button('forward');
    forward.disabled = !nextItem();
    forward.classList.toggle('is-ready', known);
  }

  /** The three things to know about a phrase. One is on screen at a time. */
  function views(card) {
    // One direction for everything written in the reader's language, so its edge never moves.
    const dir = RTL.test(`${card.gloss || ''}${card.explanation || ''}`) ? 'rtl' : 'ltr';
    const text = (tag, cls, value, d = dir) => (value ? `<${tag} class="${cls}" dir="${d}">${escapeHtml(value)}</${tag}>` : '');
    return [
      { id: 'meaning', label: t('meaning'), glyph: 'lightbulb', html: text('p', 'li-lead', card.gloss || card.meaning, card.gloss ? dir : 'ltr') + text('p', 'li-text', card.explanation) },
      {
        id: 'example',
        label: t('example'),
        glyph: 'quote',
        html: card.example
          ? text('p', 'li-lead is-sentence', card.example, 'ltr') + text('p', 'li-text', card.exampleGloss)
            + (card.alternatives?.length ? `<p class="li-similar" dir="ltr"><span>${t('orSay')}</span>${card.alternatives.map((a) => `<b>${escapeHtml(a)}</b>`).join('')}</p>` : '')
          : '',
      },
      { id: 'sound', label: t('sound'), glyph: 'audio-lines', html: text('p', 'li-lead is-sentence', card.spokenForm, 'ltr') + text('p', 'li-text', card.soundTip) },
    ].filter((v) => v.html);
  }

  function renderCard(card) {
    const list = views(card);
    return `
      <div class="li-main" style="--of:${list.length}">
        ${list.length > 1
          ? `<div class="li-nav" role="tablist" aria-orientation="vertical" aria-label="${t('aboutPhrase')}">${list.map((v) => `
              <button type="button" role="tab" id="li-tab-${v.id}" aria-controls="li-panel-${v.id}" data-lens-view="${v.id}">${icon(v.glyph)}<span>${v.label}</span></button>`).join('')}</div>`
          : ''}
        <div class="li-body">${list.map((v) => `
          <section class="li-panel" role="tabpanel" id="li-panel-${v.id}" aria-label="${v.label}">${v.html}</section>`).join('')}</div>
      </div>`;
  }

  const renderFailure = () => `
    <div class="li-main"><div class="li-body li-note"><p>${escapeHtml(failure)}</p>
      <button type="button" class="lens-btn" data-lens-act="retry">${t('tryAgain')}</button><ai-used for="lenses"></ai-used></div></div>`;

  const renderSkeleton = () => `
    <div class="li-main"><div class="li-body li-skeleton" aria-busy="true" aria-label="${t('writingCard')}"><i></i><i></i><i></i><ai-used for="lenses"></ai-used></div></div>`;

  /** Next to the phrase where there is room; CSS turns it into a bottom sheet on phones. */
  function position() {
    if (!root || root.hidden || window.innerWidth <= 768) return;
    // Layout size: the opening animation scales the drawn box.
    const box = { width: root.offsetWidth, height: root.offsetHeight };
    const word = anchor?.isConnected && anchor.offsetParent ? anchor.getBoundingClientRect() : null;
    // Opens below the whole line, so the sentence and its controls stay in view.
    const line = word && (anchor.closest('.sentence-driller-card')?.getBoundingClientRect() || word);
    const target = word && { left: word.left, top: line.top, bottom: line.bottom };
    const margin = 12;
    const maxTop = Math.max(margin, window.innerHeight - box.height - margin);
    let left = (window.innerWidth - box.width) / 2;
    let top = maxTop / 2;
    if (target) {
      left = Math.min(Math.max(margin, target.left - 24), window.innerWidth - box.width - margin);
      top = target.bottom + 10;
      if (top > maxTop) top = target.top - box.height - 10 >= margin ? target.top - box.height - 10 : maxTop;
    }
    // It grows out of the phrase that opened it.
    const above = target && top < target.top;
    if (word) root.style.transformOrigin = `${Math.round(word.left + word.width / 2 - left)}px ${above ? '100%' : '0'}`;
    root.style.setProperty('--li-from', above ? '10px' : '-10px');
    root.style.left = `${Math.round(left)}px`;
    root.style.top = `${Math.round(top)}px`;
  }

  store.subscribe((reason) => {
    if (reason === 'prefs') return void syncActions();
    if (!current || root.hidden || reason === 'run') return;
    if (!store.state.findings.includes(current)) {
      const same = store.state.findings.find((f) => f.id === current.id);
      if (!same) return void close();
      siblings = siblings.map((s) => (s === current ? same : s));
      current = same;
    }
    if (store.getCard(current) === shownCard) return void syncActions();
    render();
    position();
  });

  window.addEventListener('resize', position);
  document.addEventListener('flaptap:playback-state', onPlaybackState);
  document.addEventListener('flaptap:playback-frame', onPlaybackFrame);

  function redraw() {
    if (!current || root.hidden) return;
    render();
    position();
  }

  window.FlaptapLensInspector = { open, close, redraw, anchorWord: () => (root && !root.hidden && anchor?.isConnected && anchor.matches('.lens-mark') ? anchor : null), isOpen: () => Boolean(root && !root.hidden), contains: (el) => Boolean(root?.contains(el)) };
})();
