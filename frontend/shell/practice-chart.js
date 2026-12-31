/* ==========================================================================
   PRACTICE CHART
   Minutes per day split by skill, shared by Home and Progress.
   ========================================================================== */
(function (global) {
  'use strict';

  const { t } = global.FlaptapI18n;
  const { escapeHtml } = global.FlaptapUtils;
  const { duration, formatDay } = global.FlaptapWidgets;

  const SKILLS = [
    ['listening', 'skillListening'],
    ['speaking', 'skillSpeaking'],
    ['recall', 'skillRecall'],
  ];
  /** A round top line, at least the daily goal, so an empty week still has a scale. */
  function ceilingOf(days, goal) {
    const most = Math.max(goal, ...days.map((day) => day.seconds / 60));
    const step = [5, 10, 15, 30, 60, 120, 240].find((size) => size * 4 >= most) || Math.ceil(most / 240) * 60;
    return Math.ceil(most / step) * step;
  }

  /**
   * One bar per day, split by skill, with the daily goal as a line.
   * @param {{ days: object[], goal: number }} options
   */
  function chartHtml({ days, goal }) {
    const top = ceilingOf(days, goal);
    const labelEvery = days.length <= 7 ? 1 : days.length <= 31 ? 7 : 14;
    const today = days[days.length - 1]?.day;
    const describe = (day) =>
      SKILLS.filter(([skill]) => day[skill] > 0)
        .map(([skill, key]) => `${t(key)}: ${duration(day[skill])}`)
        .join('\n') || duration(0);
    return `
      <div class="practice-chart" style="--days:${days.length}">
        <div class="practice-plot">
          <span class="practice-goal" style="inset-block-end:${(goal / top) * 100}%"><span>${escapeHtml(t('goalOf', { n: goal }))}</span></span>
          ${days
            .map((day, i) => {
              const parts = SKILLS.filter(([skill]) => day[skill] > 0)
                .map(([skill]) => `<span class="practice-part is-${skill}" style="flex-grow:${day[skill]}"></span>`)
                .join('');
              const isLabelled = (days.length - 1 - i) % labelEvery === 0;
              const label = days.length <= 7 ? formatDay(day.day, { weekday: 'short' }) : formatDay(day.day, { month: 'short', day: 'numeric' });
              return `
                <div role="img" class="practice-day${day.day === today ? ' is-today' : ''}" data-tip-title="${escapeHtml(formatDay(day.day, { weekday: 'long', month: 'long', day: 'numeric' }))}" data-tip="${escapeHtml(describe(day))}" aria-label="${escapeHtml(`${formatDay(day.day, { month: 'long', day: 'numeric' })}: ${duration(day.seconds)}`)}">
                  <span class="practice-bar" style="block-size:${Math.min(100, (day.seconds / 60 / top) * 100)}%">${parts}</span>
                  <span class="practice-day-label${isLabelled ? '' : ' is-quiet'}" aria-hidden="true">${escapeHtml(label)}</span>
                </div>`;
            })
            .join('')}
        </div>
      </div>`;
  }

  const legendHtml = (days) => `
    <ul class="practice-legend">
      ${SKILLS.map(([skill, key]) => `<li><span class="practice-key is-${skill}"></span>${escapeHtml(t(key))} <strong>${escapeHtml(duration(days.reduce((sum, day) => sum + day[skill], 0)))}</strong></li>`).join('')}
    </ul>`;

  /** Shows a day's numbers beside its bar, for a pointer or a finger. */
  function bindTips(scope) {
    const show = (event) => {
      const day = event.target.closest?.('.practice-day');
      const chart = day?.closest('.practice-chart');
      if (!chart) return;
      let tip = chart.querySelector('.practice-tip');
      if (!tip) {
        tip = document.createElement('div');
        tip.className = 'practice-tip';
        tip.setAttribute('role', 'status');
        chart.append(tip);
      }
      const title = document.createElement('strong');
      title.textContent = day.dataset.tipTitle;
      const text = document.createElement('span');
      text.textContent = day.dataset.tip;
      tip.replaceChildren(title, text);
      const center = day.offsetLeft + day.offsetWidth / 2;
      const half = tip.offsetWidth / 2;
      tip.style.left = `${Math.max(half, Math.min(chart.clientWidth - half, center))}px`;
    };
    const hide = (event) => event.target.closest?.('.practice-chart')?.querySelector('.practice-tip')?.remove();
    scope.addEventListener('pointerover', show);
    scope.addEventListener('pointerout', (event) => {
      if (!event.relatedTarget?.closest?.('.practice-day')) hide(event);
    });
  }

  global.FlaptapPracticeChart = { html: (options) => chartHtml(options) + legendHtml(options.days), bindTips };
})(window);
