/* ==========================================================================
   FLAPTAP LENSES — PAINTER
   Colours findings onto every timed word on screen, and onto the timeline.
   Works by time overlap, so it does not care which layout drew the words.
   ========================================================================== */

(function () {
  'use strict';

  const store = window.FlaptapLensStore;
  const WORDS = '.studio-word[data-start-ms], .cine-word[data-start-ms]';
  const MARK_CLASSES = ['lens-mark', 'is-lens-start', 'is-lens-end', 'has-more-lenses', 'is-lens-live', 'is-lens-known'];
  /** Word times are rounded in the DOM. */
  const ROUNDING_MS = 2;

  let painted = new Set();
  let liveIds = '';

  function unpaint(word) {
    word.classList.remove(...MARK_CLASSES);
    word.style.removeProperty('--lens');
    word.style.removeProperty('--lens-2');
    word.removeAttribute('data-lens-ids');
  }

  function paint(root = document) {
    const findings = store.getVisible();
    const words = root.querySelectorAll(WORDS);
    if (root === document) {
      painted.forEach((word) => unpaint(word));
      painted = new Set();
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
      word.classList.toggle('is-lens-start', phrase(words[i - 1]) !== own);
      word.classList.toggle('is-lens-end', phrase(words[i + 1]) !== own);
    });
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
    word.style.setProperty('--lens', store.getLens(first.lensId).color);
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

  window.FlaptapLensPainter = { paint, markLive, paintTimeline };
})();
