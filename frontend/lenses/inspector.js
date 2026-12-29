/* ==========================================================================
   FLAPTAP LENSES — INSPECTOR
   The card behind a coloured phrase. Text on top, every button in the action
   row at the bottom: nothing to press sits inside what there is to read.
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
  /** Stays on the same view from word to word. */
  let view = 'meaning';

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
    looping = false;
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

  function playPhrase({ loop = false } = {}) {
    looping = loop;
    bridge().playRange((current.startMs - LEAD_MS) / 1000, (current.endMs + TAIL_MS) / 1000, {
      rangeKey: `lens-${current.id}`, label: current.quote, loop,
    });
    syncActions();
  }

  function stopLoop() {
    looping = false;
    bridge().pausePlayback();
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

  function setView(next) {
    view = next;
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
    setView(next.dataset.lensView);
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
    loop: () => (looping ? stopLoop() : playPhrase({ loop: true })),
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
    if (viewTab) return setView(viewTab.dataset.lensView);
    const act = e.target.closest('[data-lens-act]')?.dataset.lensAct;
    if (act && current) run(act, current);
  }

  /* ---- Drawing ---- */

  function render() {
    const card = store.getCard(current);
    shownCard = card;
    root.style.setProperty('--lens', store.getLens(current.lensId).color);
    root.classList.toggle('is-fresh', Boolean(card) && entered !== current.termKey);
    if (card) entered = current.termKey;
    root.innerHTML = `
      ${renderHead()}
      <div class="li-term" dir="ltr">
        <strong>${escapeHtml(current.quote)}</strong>
        ${card?.ipa ? `<span>${escapeHtml(card.ipa)}</span>` : ''}
      </div>
      ${card ? renderCard(card) : failure ? renderFailure() : renderSkeleton()}
      <div class="li-actions" role="group" aria-label="Actions">
        ${actionButton('play', 'volume-2', 'Listen')}
        ${actionButton('loop', 'repeat', 'Repeat')}
        ${actionButton('save', 'bookmark', 'Save')}
        ${actionButton('known', 'check', 'I know it')}
        ${actionButton('ask', 'message-square', 'Ask AI')}
      </div>`;
    syncActions();
    if (card) setView(views(card).some((v) => v.id === view) ? view : 'meaning');
  }

  function renderHead() {
    const all = occurrences();
    const lensLabel = (f) => `<i class="lens-dot"></i>${escapeHtml(store.getLens(f.lensId).name)}`;
    const lenses = siblings.length > 1
      ? `<div class="li-lenses" role="tablist" aria-label="Lens">${siblings.map((f, i) => `
          <button type="button" role="tab" data-lens-tab="${i}" aria-selected="${f === current}" style="--lens:${store.getLens(f.lensId).color}">${lensLabel(f)}</button>`).join('')}</div>`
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

  const actionButton = (act, glyph, label) => `
    <button type="button" class="li-action" data-lens-act="${act}"><i aria-hidden="true">${icon(glyph)}</i><span>${label}</span></button>`;

  /** Pressed states change in place, so the button you pressed keeps focus and can animate. */
  function syncActions() {
    if (!root || !current) return;
    const mark = (act, on, label) => {
      const button = root.querySelector(`[data-lens-act="${act}"]`);
      if (!button) return null;
      button.setAttribute('aria-pressed', String(on));
      button.querySelector('span').textContent = label;
      return button;
    };
    const saved = bridge().isTermSaved(current.quote);
    const known = store.state.known.has(current.termKey);
    mark('loop', looping, 'Repeat');
    mark('known', known, known ? 'Known' : 'I know it');
    const save = mark('save', saved, saved ? 'Saved' : 'Save');
    if (save) save.disabled = saved;
  }

  /** The three things to know about a word. One is on screen at a time. */
  function views(card) {
    // One direction for everything written in the reader's language, so its edge never moves.
    const dir = RTL.test(`${card.gloss || ''}${card.explanation || ''}`) ? 'rtl' : 'ltr';
    const text = (tag, cls, value, d = dir) => (value ? `<${tag} class="${cls}" dir="${d}">${escapeHtml(value)}</${tag}>` : '');
    return [
      { id: 'meaning', label: 'Meaning', html: text('p', 'li-lead', card.gloss || card.meaning, card.gloss ? dir : 'ltr') + text('p', 'li-text', card.explanation) },
      {
        id: 'example',
        label: 'Example',
        html: card.example
          ? text('p', 'li-lead is-sentence', card.example, 'ltr') + text('p', 'li-text', card.exampleGloss)
            + (card.alternatives?.length ? `<p class="li-similar" dir="ltr"><span>Similar</span>${card.alternatives.map((a) => `<b>${escapeHtml(a)}</b>`).join('')}</p>` : '')
          : '',
      },
      { id: 'sound', label: 'Pronunciation', html: text('p', 'li-lead', card.spokenForm, 'ltr') + text('p', 'li-text', card.soundTip) },
    ].filter((v) => v.html);
  }

  function renderCard(card) {
    const list = views(card);
    return `
      ${list.length > 1
        ? `<div class="lc-seg li-views" role="tablist" aria-label="About this phrase" style="--of:${list.length}">${list.map((v) => `
            <button type="button" role="tab" id="li-tab-${v.id}" aria-controls="li-panel-${v.id}" data-lens-view="${v.id}">${v.label}</button>`).join('')}</div>`
        : ''}
      <div class="li-body">${list.map((v) => `
        <section class="li-panel" role="tabpanel" id="li-panel-${v.id}" aria-label="${v.label}">${v.html}</section>`).join('')}</div>`;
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

  window.FlaptapLensInspector = { open, close, isOpen: () => Boolean(root && !root.hidden), contains: (el) => Boolean(root?.contains(el)) };
})();
