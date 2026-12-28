/* ==========================================================================
   FLAPTAP LENSES — INSPECTOR
   The card behind a coloured phrase: plays it in the video and explains it.
   ========================================================================== */

(function () {
  'use strict';

  const store = window.FlaptapLensStore;
  const { escapeHtml } = window.FlaptapUtils;
  const icon = (name) => `<svg class="ft-icon" aria-hidden="true" focusable="false"><use href="/icons.svg#${name}"></use></svg>`;
  /** Same natural lead-in and decay the studio uses for single words. */
  const LEAD_MS = 25;
  const TAIL_MS = 55;

  let root = null;
  let current = null;
  let siblings = [];
  let anchor = null;
  let failure = '';
  let looping = false;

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
    if (current === requested) {
      render();
      position();
    }
  }

  function close() {
    if (!root || root.hidden) return false;
    root.hidden = true;
    if (looping) bridge().pausePlayback();
    current = null;
    looping = false;
    anchor = null;
    return true;
  }

  function playPhrase({ loop = false } = {}) {
    looping = loop;
    bridge().playRange((current.startMs - LEAD_MS) / 1000, (current.endMs + TAIL_MS) / 1000, {
      rangeKey: `lens-${current.id}`, label: current.quote, loop,
    });
    root?.querySelector('[data-lens-act="loop"]')?.setAttribute('aria-pressed', String(loop));
  }

  function playLine() {
    looping = false;
    bridge().playRange(current.lineStartMs / 1000, current.lineEndMs / 1000, {
      rangeKey: `lens-line-${current.id}`, label: 'Full line',
    });
    render();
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

  async function onClick(e) {
    const tab = e.target.closest('[data-lens-tab]');
    if (tab) return show(siblings[Number(tab.dataset.lensTab)], { play: false });
    const act = e.target.closest('[data-lens-act]')?.dataset.lensAct;
    if (!act) return;
    const finding = current;
    const card = store.getCard(finding);
    try {
      if (act === 'close') close();
      else if (act === 'play') playPhrase();
      else if (act === 'loop') looping ? (bridge().pausePlayback(), (looping = false), render()) : playPhrase({ loop: true });
      else if (act === 'line') playLine();
      else if (act === 'next') step(1);
      else if (act === 'prev') step(-1);
      else if (act === 'retry') loadCard();
      else if (act === 'known') {
        await store.setKnown(finding.termKey, !store.state.known.has(finding.termKey));
        render();
      } else if (act === 'remove') {
        await store.removeFinding(finding);
        close();
      } else if (act === 'save') {
        await bridge().saveVocabulary({
          term: finding.quote,
          ipa: card?.ipa,
          partOfSpeech: finding.kind,
          definition: card?.meaning,
          translation: card?.gloss,
          contextSentence: finding.lineText,
          timestampSec: finding.startMs / 1000,
        });
        render();
      } else if (act === 'ask') {
        close();
        bridge().openAskAi(`Explain "${finding.quote}" as used here: "${finding.lineText}"`);
      }
    } catch (err) {
      bridge().showToast(err?.message || 'That did not work. Try again.');
    }
  }

  function render() {
    const lens = store.getLens(current.lensId);
    const card = store.getCard(current);
    const all = occurrences();
    const known = store.state.known.has(current.termKey);
    const saved = bridge().isTermSaved(current.quote);
    root.style.setProperty('--lens', lens.color);
    root.innerHTML = `
      <header class="li-head">
        ${
          siblings.length > 1
            ? `<div class="li-tabs" role="tablist">${siblings.map((f, i) => {
                const l = store.getLens(f.lensId);
                return `<button type="button" role="tab" data-lens-tab="${i}" aria-selected="${f === current}" style="--lens:${l.color}"><i class="lens-dot"></i>${escapeHtml(l.name)}</button>`;
              }).join('')}</div>`
            : `<span class="li-lens"><i class="lens-dot"></i>${escapeHtml(lens.name)}</span>`
        }
        <span class="li-tags">
          ${current.kind ? `<span>${escapeHtml(current.kind)}</span>` : ''}
          ${current.cefr ? `<span class="ltr-num">${escapeHtml(current.cefr)}</span>` : ''}
          <span>${escapeHtml(current.register)}</span>
        </span>
        <button type="button" class="li-icon" data-lens-act="close" aria-label="Close">${icon('x')}</button>
      </header>
      <div class="li-term">
        <strong dir="ltr">${escapeHtml(current.quote)}</strong>
        ${card?.ipa ? `<span class="li-ipa" dir="ltr">${escapeHtml(card.ipa)}</span>` : ''}
      </div>
      <div class="li-transport" role="group" aria-label="Play in the video">
        <button type="button" class="li-play" data-lens-act="play">${icon('play')}<span>Phrase</span></button>
        <button type="button" data-lens-act="loop" aria-pressed="${looping}">${icon('repeat')}<span>Loop</span></button>
        <button type="button" data-lens-act="line">${icon('volume-2')}<span>Line</span></button>
        ${
          all.length > 1
            ? `<span class="li-steps"><button type="button" class="li-icon" data-lens-act="prev" aria-label="Previous time it is said">${icon('chevron-left')}</button>
               <span class="ltr-num">${all.indexOf(current) + 1}/${all.length}</span>
               <button type="button" class="li-icon" data-lens-act="next" aria-label="Next time it is said">${icon('chevron-right')}</button></span>`
            : ''
        }
      </div>
      ${card ? renderCard(card) : failure ? renderFailure() : renderSkeleton()}
      <footer class="li-foot">
        <button type="button" data-lens-act="save" ${saved ? 'disabled' : ''}>${icon('bookmark')}<span>${saved ? 'Saved' : 'Save'}</span></button>
        <button type="button" data-lens-act="known" aria-pressed="${known}">${icon('check')}<span>${known ? 'Known' : 'I know this'}</span></button>
        <button type="button" data-lens-act="ask">${icon('message-square')}<span>Ask AI</span></button>
        <button type="button" class="li-icon li-remove" data-lens-act="remove" title="Not useful: remove it" aria-label="Remove this item">${icon('trash')}</button>
      </footer>`;
  }

  function renderCard(card) {
    const row = (label, html) => (html ? `<div class="li-row"><dt>${label}</dt><dd>${html}</dd></div>` : '');
    const auto = (text) => `<span dir="auto">${escapeHtml(text)}</span>`;
    return `
      <div class="li-body">
        ${card.gloss ? `<p class="li-gloss" dir="auto">${escapeHtml(card.gloss)}</p>` : ''}
        <p class="li-meaning" dir="ltr">${escapeHtml(card.meaning)}</p>
        <dl>
          ${row('Here', card.explanation && auto(card.explanation))}
          ${row('Say it', [card.spokenForm && `<b dir="ltr">${escapeHtml(card.spokenForm)}</b>`, card.soundTip && auto(card.soundTip)].filter(Boolean).join('<br>'))}
          ${row('Example', card.example && [`<span dir="ltr">${escapeHtml(card.example)}</span>`, card.exampleGloss && `<small dir="auto">${escapeHtml(card.exampleGloss)}</small>`].filter(Boolean).join(''))}
          ${row('Or say', card.alternatives.map((a) => `<span class="li-alt" dir="ltr">${escapeHtml(a)}</span>`).join(''))}
        </dl>
      </div>`;
  }

  const renderFailure = () => `
    <div class="li-body li-note"><p>${escapeHtml(failure)}</p>
      <button type="button" class="lens-btn" data-lens-act="retry">Try again</button></div>`;

  const renderSkeleton = () => `
    <div class="li-body li-skeleton" aria-busy="true" aria-label="Writing the explanation"><i></i><i></i><i></i><i></i></div>`;

  /** Next to the phrase where there is room; CSS turns it into a bottom sheet on phones. */
  function position() {
    if (!root || root.hidden || window.innerWidth <= 768) return;
    const box = root.getBoundingClientRect();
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
    root.style.left = `${Math.round(left)}px`;
    root.style.top = `${Math.round(top)}px`;
  }

  store.subscribe((reason) => {
    if (!current || root.hidden || reason === 'run') return;
    if (reason === 'cards' && !root.querySelector('.li-skeleton')) return;
    if (!store.state.findings.includes(current)) {
      const same = store.state.findings.find((f) => f.id === current.id);
      if (!same) return void close();
      siblings = siblings.map((s) => (s === current ? same : s));
      current = same;
    }
    render();
    position();
  });

  window.addEventListener('resize', position);

  window.FlaptapLensInspector = { open, close, isOpen: () => Boolean(root && !root.hidden), contains: (el) => Boolean(root?.contains(el)) };
})();
