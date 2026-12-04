/* ==========================================================================
   CREATOR RADAR — TACTILE UNLIMITED REVIEW CHECK COUNTER (check-counter.js)
   Apple-HIG Botanical Emerald check-counter button inspired by FlaptapCheck:
   - Starts at 1× when extracted/added and increments infinitely (1× -> 2× -> 3×...)
   - Plays Flaptap spring bounce + SVG stroke draw + halo ripple + floating +1 pop
   ========================================================================== */
(function (global) {
  'use strict';

  const U = global.FlaptapUtils;
  const esc = (v) => (U?.escapeHtml ? U.escapeHtml(v) : String(v ?? ''));

  const TICK_SVG =
    '<svg class="ft-check-svg ch-rev-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">' +
    '<path class="ft-check-tick ch-rev-tick" d="M5.2 12.75 L9.55 17.1 Q10.1 17.65 10.65 17.05 L18.9 7.35" pathLength="1" stroke="currentColor" stroke-width="3.1" stroke-linecap="round" stroke-linejoin="round"></path>' +
    '</svg>';

  function tierForCount(count) {
    const n = Math.max(1, Number(count) || 1);
    if (n >= 8) return 'veteran';
    if (n >= 4) return 'solid';
    if (n >= 2) return 'building';
    return 'fresh';
  }

  function buttonHtml({ id, count = 1, size = 'md', reviewedInSession = false, label = '' } = {}) {
    const n = Math.max(1, Number(count) || 1);
    const tier = tierForCount(n);
    const titleText = label || `Reviewed ${n}× — tap to log another review (+1)`;
    const sizeCls = size === 'sm' ? 'is-sm' : size === 'lg' ? 'is-lg' : '';
    const sessionCls = reviewedInSession ? 'is-session-reviewed' : '';

    return `<button type="button" class="ch-rev-btn ${sizeCls} ${sessionCls}" data-ch-log-review="${esc(id)}" data-rev-tier="${tier}" data-rev-count="${n}" aria-label="${esc(titleText)}" title="${esc(titleText)}">${TICK_SVG}<span class="ch-rev-count ltr-num">${n}×</span><span class="ch-rev-pop" aria-hidden="true">+1</span></button>`;
  }

  function animateIncrement(btn, nextCount) {
    if (!btn || !(btn instanceof Element)) return;
    const n = Math.max(1, Number(nextCount) || 1);
    btn.dataset.revCount = String(n);
    btn.dataset.revTier = tierForCount(n);
    btn.classList.add('is-session-reviewed');

    const countEl = btn.querySelector('.ch-rev-count');
    if (countEl) countEl.textContent = `${n}×`;

    const titleText = `Reviewed ${n}× — tap to log another review (+1)`;
    btn.title = titleText;
    btn.setAttribute('aria-label', titleText);

    clearTimeout(btn.__chRevAnimTimer);
    btn.classList.remove('is-just-incremented');
    void btn.offsetWidth;
    btn.classList.add('is-just-incremented');
    btn.__chRevAnimTimer = setTimeout(() => {
      btn.classList.remove('is-just-incremented');
    }, 560);
  }

  global.FlaptapReviewCounter = {
    TICK_SVG,
    tierForCount,
    buttonHtml,
    animateIncrement,
  };
})(window);
