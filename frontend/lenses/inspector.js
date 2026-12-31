/* ==========================================================================
   FLAPTAP LENSES — INSPECTOR
   The card behind a coloured phrase, in the colour of its lens. From top to
   bottom: hear it, understand it, tick it off. Repeat and the open view are
   remembered, so the next phrase opens the way the last one was left.
   ========================================================================== */

(function () {
  'use strict';

  const store = window.FlaptapLensStore;
  const { escapeHtml } = window.FlaptapUtils;
  const icon = window.FlaptapIcon;
  /** Same natural lead-in and decay the studio uses for single words. */
  const LEAD_MS = 25;
  const TAIL_MS = 55;
  /** The line under the card finishes unfolding in this time (--ap-glide). */
  const GLIDE_MS = 440;
  const RTL = /[\u0590-\u08FF\uFB1D-\uFEFC]/;

  let root = null;
  let current = null;
  let siblings = [];
  let anchor = null;
  let failure = '';
  let looping = false;
  /** The explanation on screen, and the term that has already made its entrance. */
  let shownCard = null;
  let entered = null;
  const { prefs } = store.state;

  const bridge = () => window.FlaptapStudioBridge;

  function ensureRoot() {
    if (root) return root;
    root = document.createElement('div');
    root.id = 'lens-inspector';
    root.className = 'lens-inspector';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Phrase details');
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

  function open(findingIds, anchorEl, { play = true } = {}) {
    siblings = findingIds.map((id) => store.state.findings.find((f) => f.id === id)).filter(Boolean);
    if (!siblings.length) return;
    anchor = anchorEl;
    show(siblings[0], { play });
  }

  function show(finding, { play }) {
    current = finding;
    failure = '';
    ensureRoot().hidden = false;
    render();
    position();
    if (play) playPhrase();
    requestAnimationFrame(position);
    setTimeout(position, GLIDE_MS);
    if (!store.getCard(current)) loadCard();
  }

  async function loadCard() {
    const requested = current;
    failure = '';
    render();
    try {
      await store.loadCard(requested);
      if (current === requested && !store.getCard(requested)) failure = 'No explanation came back.';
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
    if (looping) bridge().pausePlayback();
    current = null;
    entered = null;
    looping = false;
    anchor = null;
    return true;
  }

  function playPhrase() {
    const { loop } = prefs;
    looping = loop;
    bridge().playRange((current.startMs - LEAD_MS) / 1000, (current.endMs + TAIL_MS) / 1000, {
      rangeKey: `lens-${current.id}`, label: current.quote, loop,
    });
    syncActions();
  }

  /** Repeat is one choice for every phrase, not for this one. */
  function toggleLoop() {
    store.setPref('loop', !prefs.loop);
    if (prefs.loop) return playPhrase();
    if (looping) bridge().pausePlayback();
    looping = false;
    syncActions();
  }

  function playLine() {
    looping = false;
    bridge().playRange(current.lineStartMs / 1000, current.lineEndMs / 1000, {
      rangeKey: `lens-line-${current.id}`, label: 'Full line',
    });
    syncActions();
  }

  function step(delta) {
    const all = occurrences();
    const next = all[(all.indexOf(current) + delta + all.length) % all.length];
    siblings = [next];
    show(next, { play: true });
    const word = [...document.querySelectorAll(`[data-lens-ids~="${next.id}"]`)].find((el) => el.offsetParent);
    if (word) {
      anchor = word;
      word.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }

  function pickView(next) {
    store.setPref('view', next);
    showView(next);
  }

  function showView(next) {
    root.querySelector('.li-views')?.style.setProperty('--at', views(shownCard).findIndex((v) => v.id === next));
    root.querySelectorAll('[data-lens-view]').forEach((tab) => {
      const on = tab.dataset.lensView === next;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
    });
    root.querySelectorAll('.li-panel').forEach((panel) => panel.classList.toggle('is-on', panel.id === `li-panel-${next}`));
  }

  function onTabKey(e) {
    const tab = e.target.closest('[data-lens-view]');
    const delta = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!tab || !delta) return;
    e.preventDefault();
    e.stopPropagation();
    const tabs = [...root.querySelectorAll('[data-lens-view]')];
    const next = tabs.at((tabs.indexOf(tab) + delta) % tabs.length);
    pickView(next.dataset.lensView);
    next.focus();
  }

  function openMore() {
    const finding = current;
    window.FlaptapPopup.choose({
      anchor: () => root.querySelector('[data-lens-act="more"]'),
      title: 'More actions',
      options: [
        { id: 'line', icon: 'play', label: 'Play full sentence' },
        { id: 'remove', icon: 'trash', label: 'Remove from list' },
      ],
      onPick: (id) => run(id, finding),
    });
  }

  const ACTIONS = {
    close,
    play: () => playPhrase(),
    loop: toggleLoop,
    line: playLine,
    next: () => step(1),
    prev: () => step(-1),
    retry: loadCard,
    more: openMore,
    known: (finding) => store.setKnown(finding.termKey, !store.state.known.has(finding.termKey)),
    async remove(finding) {
      await store.removeFinding(finding);
      close();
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

  async function run(act, finding) {
    try {
      await ACTIONS[act](finding);
    } catch (err) {
      bridge().showToast(err?.message || 'That did not work. Try again.');
    }
  }

  function onClick(e) {
    const lensTab = e.target.closest('[data-lens-tab]');
    if (lensTab) return show(siblings[Number(lensTab.dataset.lensTab)], { play: false });
    const viewTab = e.target.closest('[data-lens-view]');
    if (viewTab) return pickView(viewTab.dataset.lensView);
    const act = e.target.closest('[data-lens-act]')?.dataset.lensAct;
    if (act && current) run(act, current);
  }

  /* ---- Drawing ---- */

  function render() {
    const card = store.getCard(current);
    shownCard = card;
    root.style.cssText += `;${store.lensStyle(current.lensId)}`;
    root.classList.toggle('is-fresh', Boolean(card) && entered !== current.termKey);
    if (card) entered = current.termKey;
    root.innerHTML = `
      <div class="li-hero">
        ${renderHead()}
        <div class="li-term" dir="ltr">
          <strong>${escapeHtml(current.quote)}</strong>
          ${card?.ipa ? `<span>${escapeHtml(card.ipa)}</span>` : ''}
        </div>
        <div class="li-listen" role="group" aria-label="Listen">
          <button type="button" class="li-play" data-lens-act="play">${icon('play-solid')}<span>Hear it</span></button>
          <button type="button" class="li-loop" data-lens-act="loop" title="Repeats every phrase you open until you turn it off">${icon('repeat')}<span>Loop</span></button>
        </div>
      </div>
      ${card ? renderCard(card) : failure ? renderFailure() : renderSkeleton()}
      <footer class="li-foot">
        <button type="button" class="li-studied" data-lens-act="known"><i aria-hidden="true">${icon('check')}</i><span></span></button>
        <button type="button" class="li-round" data-lens-act="save">${icon('bookmark-plus')}</button>
        <button type="button" class="li-round" data-lens-act="ask" title="Ask AI" aria-label="Ask AI">${icon('sparkles')}</button>
        <div class="li-progress" role="progressbar" aria-label="Studied in this lens" aria-valuemin="0"><i></i><span class="ltr-num"></span></div>
      </footer>`;
    syncActions();
    if (card) showView(views(card).some((v) => v.id === prefs.view) ? prefs.view : 'meaning');
  }

  function renderHead() {
    const all = occurrences();
    const lensLabel = (f) => `${escapeHtml(store.getLens(f.lensId).name)}`;
    const lenses = siblings.length > 1
      ? `<div class="li-lenses" role="tablist" aria-label="Lens">${siblings.map((f, i) => `
          <button type="button" role="tab" data-lens-tab="${i}" aria-selected="${f === current}" style="${store.lensStyle(f.lensId)}">${lensLabel(f)}</button>`).join('')}</div>`
      : `<span class="li-lens">${lensLabel(current)}</span>`;
    return `
      <header class="li-head">
        ${lenses}
        ${current.cefr ? `<span class="li-level ltr-num" title="Level">${escapeHtml(current.cefr)}</span>` : ''}
        <span class="li-tools">
          ${all.length > 1
            ? `<button type="button" class="li-icon" data-lens-act="prev" title="Previous mention" aria-label="Previous mention">${icon('chevron-left')}</button>
               <span class="li-count ltr-num">${all.indexOf(current) + 1} of ${all.length}</span>
               <button type="button" class="li-icon" data-lens-act="next" title="Next mention" aria-label="Next mention">${icon('chevron-right')}</button>`
            : ''}
          <button type="button" class="li-icon" data-lens-act="more" title="More" aria-label="More" aria-haspopup="menu" aria-expanded="false">${icon('more-horizontal')}</button>
          <button type="button" class="li-icon" data-lens-act="close" title="Close" aria-label="Close">${icon('x')}</button>
        </span>
      </header>`;
  }

  /** Pressed states change in place, so the button you pressed keeps focus and can animate. */
  function syncActions() {
    if (!root || root.hidden || !current) return;
    const button = (act) => root.querySelector(`[data-lens-act="${act}"]`);
    const known = store.state.known.has(current.termKey);
    const saved = bridge().isTermSaved(current.quote);
    button('loop').setAttribute('aria-pressed', String(prefs.loop));
    button('known').setAttribute('aria-pressed', String(known));
    button('known').querySelector('span').textContent = known ? 'Studied' : 'Mark as studied';
    const save = button('save');
    save.disabled = saved;
    save.title = saved ? 'Saved to Vocabulary' : 'Save to Vocabulary';
    save.setAttribute('aria-label', save.title);
    save.innerHTML = icon(saved ? 'bookmark-check' : 'bookmark-plus');
    const { done, total } = store.progress(current.lensId);
    const bar = root.querySelector('.li-progress');
    bar.style.setProperty('--part', `${total ? (done / total) * 100 : 0}%`);
    bar.setAttribute('aria-valuemax', String(total));
    bar.setAttribute('aria-valuenow', String(done));
    bar.querySelector('span').textContent = `${done} of ${total} ${store.getLens(current.lensId).name}`;
  }

  /** The three things to know about a word. One is on screen at a time. */
  function views(card) {
    // One direction for everything written in the reader's language, so its edge never moves.
    const dir = RTL.test(`${card.gloss || ''}${card.explanation || ''}`) ? 'rtl' : 'ltr';
    const text = (tag, cls, value, d = dir) => (value ? `<${tag} class="${cls}" dir="${d}">${escapeHtml(value)}</${tag}>` : '');
    return [
      { id: 'meaning', label: 'Meaning', glyph: 'lightbulb', html: text('p', 'li-lead', card.gloss || card.meaning, card.gloss ? dir : 'ltr') + text('p', 'li-text', card.explanation) },
      {
        id: 'example',
        label: 'In use',
        glyph: 'quote',
        html: card.example
          ? text('p', 'li-lead is-sentence', card.example, 'ltr') + text('p', 'li-text', card.exampleGloss)
            + (card.alternatives?.length ? `<p class="li-similar" dir="ltr"><span>Similar</span>${card.alternatives.map((a) => `<b>${escapeHtml(a)}</b>`).join('')}</p>` : '')
          : '',
      },
      { id: 'sound', label: 'Say it', glyph: 'mouth', html: text('p', 'li-lead', card.spokenForm, 'ltr') + text('p', 'li-text', card.soundTip) },
    ].filter((v) => v.html);
  }

  function renderCard(card) {
    const list = views(card);
    return `
      ${list.length > 1
        ? `<div class="li-views" role="tablist" aria-label="About this phrase" style="--of:${list.length}">${list.map((v) => `
            <button type="button" role="tab" id="li-tab-${v.id}" aria-controls="li-panel-${v.id}" data-lens-view="${v.id}">${icon(v.glyph)}${v.label}</button>`).join('')}</div>`
        : ''}
      <div class="li-body">${list.map((v) => `
        <section class="li-panel" data-tone="${v.id}" role="tabpanel" id="li-panel-${v.id}" aria-label="${v.label}">${v.html}</section>`).join('')}</div>`;
  }

  const renderFailure = () => `
    <div class="li-body li-note"><p>${escapeHtml(failure)}</p>
      <button type="button" class="lens-btn" data-lens-act="retry">Try again</button></div>`;

  const renderSkeleton = () => `
    <div class="li-body li-skeleton" aria-busy="true" aria-label="Writing the explanation"><i></i><i></i><i></i><i></i></div>`;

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

  window.FlaptapLensInspector = { open, close, anchorWord: () => (root && !root.hidden && anchor?.isConnected && anchor.matches('.lens-mark') ? anchor : null), isOpen: () => Boolean(root && !root.hidden), contains: (el) => Boolean(root?.contains(el)) };
})();
