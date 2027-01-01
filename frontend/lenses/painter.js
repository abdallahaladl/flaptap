/* ==========================================================================
   FLAPTAP LENSES — PAINTER
   Colours findings onto every timed word on screen, and onto the timeline.
   Works by time overlap, so it does not care which layout drew the words.
   ========================================================================== */

(function () {
  'use strict';

  const store = window.FlaptapLensStore;
  const WORDS = '.studio-word[data-start-ms], .cine-word[data-start-ms]';
  const MARK_CLASSES = ['lens-mark', 'is-lens-start', 'is-lens-end', 'has-more-lenses', 'is-lens-live', 'is-lens-known', 'is-lens-hot'];
  /** Word times are rounded in the DOM. */
  const ROUNDING_MS = 2;

  let painted = new Set();
  let liveIds = '';

  function unpaint(word) {
    word.classList.remove(...MARK_CLASSES);
    word.style.removeProperty('--lens');
    word.style.removeProperty('--lens-2');
    word.style.removeProperty('--lens-ink');
    word.querySelector('.lens-tab')?.remove();
    word.removeAttribute('data-lens-ids');
    word.removeAttribute('data-gap');
  }

  function paint(root = document) {
    const findings = store.getVisible();
    const words = root.querySelectorAll(WORDS);
    if (root === document) {
      document.querySelectorAll('.has-lens-marks').forEach((line) => line.classList.remove('has-lens-marks'));
      painted.forEach((word) => unpaint(word));
      painted = new Set();
    } else {
      // The captions replace their words with every line.
      painted.forEach((word) => word.isConnected || painted.delete(word));
    }
    if (!findings.length) return;

    // Findings are sorted by start; the longest one bounds how far back a word must look.
    const longest = findings.reduce((max, f) => Math.max(max, f.endMs - f.startMs), 0);
    words.forEach((word) => {
      const startMs = Number(word.dataset.startMs);
      const endMs = Number(word.dataset.endMs);
      const hits = [];
      for (let i = firstIndexFrom(findings, startMs - longest - ROUNDING_MS); i < findings.length; i++) {
        const f = findings[i];
        if (f.startMs > startMs + ROUNDING_MS) break;
        if (endMs <= f.endMs + ROUNDING_MS) hits.push(f);
      }
      if (!hits.length) return;
      paintWord(word, hits);
      painted.add(word);
    });
    markEnds(words);
  }

  /** A phrase starts and ends where its neighbours stop sharing it. Word times can fall short of the finding's. */
  function markEnds(words) {
    const phrase = (word) => word?.dataset.lensIds?.split(' ')[0];
    words.forEach((word, i) => {
      const own = phrase(word);
      if (!own) return;
      const isStart = phrase(words[i - 1]) !== own;
      word.classList.toggle('is-lens-start', isStart);
      const isEnd = phrase(words[i + 1]) !== own;
      word.classList.toggle('is-lens-end', isEnd);
      // Inside a phrase the box reaches over the space after the word, so it has to show what stands there.
      const gap = isEnd ? '' : word.nextSibling?.nodeType === Node.TEXT_NODE && word.nextSibling.data.trim();
      if (gap) word.dataset.gap = gap;
      else word.removeAttribute('data-gap');
      if (!isStart) return;
      addTab(word);
      // Lines with boxes stand further apart, so a tab never touches the line above.
      block(word).classList.add('has-lens-marks');
    });
  }

  /**
   * The paragraph around a word, so all of its lines keep the same distance. Found by its tag:
   * asking for a computed style between two changes restyles the page once per phrase.
   */
  const block = (word) => word.closest('p, div, li') || word.parentElement;

  /** The handle that opens the whole phrase. The words under it keep their own click. */
  function addTab(word) {
    if (word.querySelector('.lens-tab')) return;
    const finding = store.state.findings.find((f) => f.id === word.dataset.lensIds.split(' ')[0]);
    const known = store.state.known.has(finding.termKey);
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'lens-tab';
    tab.title = `Open “${finding.quote}”`;
    tab.setAttribute('aria-label', `${store.getLens(finding.lensId).name}: ${finding.quote}${known ? `, ${window.FlaptapLensText.t('learned')}` : ''}`);
    tab.innerHTML = window.FlaptapIcon(known ? 'check' : 'plus');
    word.append(tab);
  }

  /** All words of the phrase this word belongs to, on the same surface. */
  function phraseWords(word) {
    const all = [...(word.closest('.sentence-driller-card, .ll-line, .shadow-surface') || word.parentElement).querySelectorAll('.lens-mark')];
    const own = word.dataset.lensIds.split(' ')[0];
    const same = (el) => el?.dataset.lensIds?.split(' ')[0] === own;
    let from = all.indexOf(word);
    let to = from;
    while (same(all[from - 1])) from -= 1;
    while (same(all[to + 1])) to += 1;
    return all.slice(from, to + 1);
  }

  /** Lights a phrase as one piece. Without a word, nothing stays lit. */
  function setHot(word) {
    const next = word ? phraseWords(word) : [];
    document.querySelectorAll('.is-lens-hot').forEach((el) => !next.includes(el) && el.classList.remove('is-lens-hot'));
    next.forEach((el) => el.classList.add('is-lens-hot'));
  }

  function firstIndexFrom(findings, startMs) {
    let low = 0;
    let high = findings.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (findings[mid].startMs < startMs) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  function paintWord(word, hits) {
    const [first, second] = hits;
    word.classList.add('lens-mark');
    word.classList.toggle('has-more-lenses', Boolean(second));
    word.classList.toggle('is-lens-known', store.state.known.has(first.termKey));
    const { color } = store.getLens(first.lensId);
    word.style.setProperty('--lens', color);
    word.style.setProperty('--lens-ink', store.inkOn(color));
    if (second) word.style.setProperty('--lens-2', store.getLens(second.lensId).color);
    word.dataset.lensIds = hits.map((f) => f.id).join(' ');
  }

  /** Lifts the finding that is being spoken right now. */
  function markLive(nowMs) {
    const active = store.getVisible().filter((f) => nowMs >= f.startMs && nowMs < f.endMs);
    const ids = active.map((f) => f.id).join(' ');
    if (ids === liveIds) return;
    liveIds = ids;
    const activeIds = new Set(active.map((f) => f.id));
    painted.forEach((word) => {
      word.classList.toggle('is-lens-live', word.dataset.lensIds?.split(' ').some((id) => activeIds.has(id)) || false);
    });
  }

  /** Finished ranges as a soft band, findings as ticks in their lens colour. */
  function paintTimeline(canvas, durationMs) {
    const { width, height } = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx || !durationMs || !width) return;
    ctx.scale(ratio, ratio);
    const x = (ms) => (ms / durationMs) * width;

    const visible = store.getVisible();
    ctx.globalAlpha = 0.9;
    visible.forEach((f) => {
      ctx.fillStyle = store.getLens(f.lensId).color;
      ctx.fillRect(x(f.startMs), 0, Math.max(1.25, x(f.endMs) - x(f.startMs)), height);
    });
  }

  window.FlaptapLensPainter = { paint, markLive, paintTimeline, phraseWords, setHot };
})();
