/* ==========================================================================
   WIDGETS
   Small parts several pages draw the same way.
   ========================================================================== */
(function (global) {
  'use strict';

  const { t } = global.FlaptapI18n;
  const { escapeHtml } = global.FlaptapUtils;
  const icon = (name) => global.FlaptapIcon(name);
  const checkLabel = (checked) => t(checked ? 'completedLabel' : 'markComplete');

  const checkButton = (options = {}) =>
    global.FlaptapCheck.buttonHtml({
      ...options,
      label: options.label || options.text || options.pillLabel || checkLabel(options.checked),
    });

  const setChecked = (button, checked, options = {}) =>
    button && global.FlaptapCheck.setState(button, checked, { ...options, label: options.label || checkLabel(checked) });

  /** How much of a set is finished, with one jump mark per item. */
  function progressBar(target, { total = 0, completed = 0, state: chip, ...labels } = {}) {
    const el = typeof target === 'string' ? document.getElementById(target) : target;
    if (!el) return;
    const all = Math.max(0, Number(total) || 0);
    const done = Math.max(0, Math.min(all, Number(completed) || 0));
    const finished = all > 0 && (done === all || chip?.tone === 'done');
    el.hidden = all === 0;
    el.classList.toggle('is-all-done', finished);
    el.dataset.guideState = finished ? 'done' : done > 0 ? 'progress' : 'new';
    el.innerHTML = all ? global.FlaptapStudyDock.renderProgressDeckHtml({ singular: 'item', plural: 'items', ...labels, total: all, done }) : '';
  }

  /** Full minutes below an hour, hours and minutes above it. Never rounded up: a streak day needs a full minute. */
  function duration(seconds) {
    const minutes = Math.floor((Number(seconds) || 0) / 60);
    if (seconds > 0 && !minutes) return `< ${t('minUnit', { n: 1 })}`;
    return minutes < 60 ? t('minUnit', { n: minutes }) : t('hourUnit', { h: Math.floor(minutes / 60), m: minutes % 60 });
  }

  const formatDay = (day, options) =>
    new Date(`${day}T12:00:00`).toLocaleDateString(global.FlaptapI18n.language(), options);

  const emptyState = (titleKey, descKey, actions = '') => `
    <div class="empty-state">
      <h2>${escapeHtml(t(titleKey))}</h2>
      <p>${escapeHtml(t(descKey))}</p>
      ${actions ? `<div class="empty-state-actions">${actions}</div>` : ''}
    </div>`;

  /** Marks one button of a group as the chosen one. */
  function choose(buttons, isChosen, attribute = 'aria-pressed') {
    [...buttons].forEach((button) => {
      const chosen = isChosen(button);
      button.classList.toggle('active', chosen);
      button.setAttribute(attribute, String(chosen));
    });
  }

  global.FlaptapWidgets = { checkButton, setChecked, progressBar, duration, formatDay, emptyState, choose, icon };
})(window);
