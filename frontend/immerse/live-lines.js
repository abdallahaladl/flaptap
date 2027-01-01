/* ==========================================================================
   FLAPTAP LIVE LINES
   The sentence being spoken, word by word, in time with the video.
   Immerse shows it over or under the picture; the split layouts show it in the
   free space below the player.
   ========================================================================== */

(function () {
  'use strict';

  const { escapeHtml } = window.FlaptapUtils;
  /** Longer sentences are shown in parts, so a caption never fills the picture. */
  const MAX_WORDS = 16;
  const PAUSE_MS = 280;

  let root = null;
  let cues = [];
  let cueIndex = -1;
  let words = [];
  let spokenCount = -1;
  let options = { mode: 'line', translation: false };

  const bridge = () => window.FlaptapStudioBridge;

  /** Breaks after punctuation or a pause near the middle, so parts read naturally. */
  function splitWords(list) {
    if (list.length <= MAX_WORDS) return [list];
    const middle = list.length / 2;
    let best = Math.round(middle);
    let bestScore = -Infinity;
    for (let i = 3; i < list.length - 3; i++) {
      const pause = list[i].startMs - list[i - 1].endMs;
      const score = (/[,;:.?!]$/.test(list[i - 1].word) ? 6 : 0) + (pause > PAUSE_MS ? 4 : 0) - Math.abs(i - middle);
      if (score > bestScore) [best, bestScore] = [i, score];
    }
    return [...splitWords(list.slice(0, best)), ...splitWords(list.slice(best))];
  }

  function buildCues(item) {
    return (item?.sentences || []).flatMap((s) => {
      const timed = s.words?.length ? s.words : [{ word: s.text, startMs: s.startSec * 1000, endMs: s.endSec * 1000 }];
      return splitWords(timed).map((part) => ({
        sentence: s.index, words: part, startMs: part[0].startMs, endMs: part.at(-1).endMs,
      }));
    });
  }

  function cueAt(nowMs) {
    let low = 0;
    let high = cues.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (cues[mid].startMs <= nowMs) low = mid;
      else high = mid - 1;
    }
    return low;
  }

  function renderCue(cue, isCurrent) {
    if (!cue) return '';
    const body = isCurrent
      ? cue.words.map((w) => `<span class="cine-word" data-start-ms="${Math.round(w.startMs)}" data-end-ms="${Math.round(w.endMs)}">${escapeHtml(w.word)}</span>`).join(' ')
      : escapeHtml(cue.words.map((w) => w.word).join(' '));
    return `<p class="ll-line${isCurrent ? ' is-current' : ''}" dir="ltr" data-live-sentence="${cue.sentence}"><span class="ll-text">${body}</span></p>`;
  }

  function render() {
    if (!root) return;
    root.dataset.mode = options.mode;
    const cue = cues[cueIndex];
    if (!cue || options.mode === 'off') {
      root.innerHTML = '';
      words = [];
      return;
    }
    const around = options.mode === 'stack' ? [cueIndex - 1, cueIndex, cueIndex + 1, cueIndex + 2] : [cueIndex];
    const translation = options.translation ? bridge().getSentenceTranslation(cue.sentence) : '';
    root.innerHTML =
      around.map((i) => renderCue(cues[i], i === cueIndex)).join('') +
      (translation ? `<div class="ll-translation" dir="auto">${translation}</div>` : '');
    words = [...root.querySelectorAll('.cine-word')];
    spokenCount = -1;
    window.FlaptapLensPainter.paint(root);
  }

  function update(nowMs) {
    if (!cues.length) return;
    const next = cueAt(nowMs);
    if (next !== cueIndex) {
      cueIndex = next;
      render();
    }
    let count = 0;
    while (count < words.length && Number(words[count].dataset.startMs) <= nowMs) count += 1;
    if (count === spokenCount) return;
    spokenCount = count;
    words.forEach((word, i) => {
      word.classList.toggle('is-spoken', i < count);
      word.classList.toggle('is-now', i === count - 1);
    });
  }

  function reload() {
    const state = bridge()?.getPlaybackState();
    if (!state) return;
    cues = buildCues(bridge().getItem());
    const active = window.studioState?.activeSentence;
    cueIndex = -1;
    update(state.currentTime > 0.5 ? state.currentTime * 1000 : (active?.startSec || 0) * 1000);
  }

  function configure(next) {
    options = { ...options, ...next };
    render();
  }

  document.addEventListener('DOMContentLoaded', () => {
    root = document.getElementById('live-lines');
    root.addEventListener('click', (e) => {
      const line = e.target.closest('[data-live-sentence]');
      if (line) bridge().playSentence(Number(line.dataset.liveSentence));
    });
    document.addEventListener('flaptap:transcript-rendered', reload);
    document.addEventListener('flaptap:playback-frame', (e) => update(e.detail.nowMs));
    window.FlaptapLensStore.subscribe((reason) => {
      if (reason === 'findings' || reason === 'view' || reason === 'library') render();
    });
  });

  window.FlaptapLiveLines = { configure };
})();
