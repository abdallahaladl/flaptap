/* ==========================================================================
   PROGRESS
   What the learner practiced. Every number is measured or counted; nothing on
   this page is an estimate.
   ========================================================================== */
(function (global) {
  'use strict';

  const Shell = global.FlaptapShell;
  const { t, icon, apiFetch, showToast } = Shell;
  const { escapeHtml, formatShortDate } = global.FlaptapUtils;
  const { duration, formatDay, emptyState } = global.FlaptapWidgets;
  const Chart = global.FlaptapPracticeChart;
  const root = document.getElementById('progress-root');

  const RANGES = [7, 30];

  let range = 7;
  let practice = null;
  let usage = null;

  const isOpen = () => Shell.state.section === 'history';

  async function load() {
    const isGuest = !Shell.state.user;
    document.getElementById('progress-gate').hidden = !isGuest;
    if (isGuest) {
      root.innerHTML = '';
      return;
    }
    try {
      [practice, usage] = await Promise.all([
        apiFetch(`/api/practice?days=${range}`, { method: 'GET' }),
        apiFetch('/api/history/usage', { method: 'GET' }),
      ]);
      render();
    } catch (error) {
      if (error.status !== 401) showToast(error.message);
    }
  }

  /* ---------- Page -------------------------------------------------------- */

  const stat = (key, value, note = '') => `
    <div class="stat">
      <span class="stat-label">${escapeHtml(t(key))}</span>
      <strong class="stat-value" dir="auto">${escapeHtml(value)}</strong>
      ${note ? `<span class="stat-note">${escapeHtml(note)}</span>` : ''}
    </div>`;

  const MODES = {
    channels: 'navContentPlus',
    think_aloud: 'navThinkAloud',
    street_talk: 'navDialogue',
    phonetics: 'navPronunciation',
  };

  function activityHtml() {
    const events = usage.recentActivity || [];
    if (!events.length) return emptyState('emptyActivityTitle', 'emptyActivityDesc');
    return `
      <ul class="activity-list">
        ${events
          .map(
            (event) => `
          <li>
            <span class="activity-mode">${escapeHtml(t(MODES[event.mode] || MODES[event.track] || 'trackVideo'))}</span>
            <span class="activity-title" dir="auto">${escapeHtml(event.lessonTitle || '')}</span>
            <span class="activity-when">${event.durationSec >= 60 && event.mode === 'think_aloud' ? `<bdi>${escapeHtml(duration(event.durationSec))}</bdi> · ` : ''}${escapeHtml(formatShortDate(event.createdAt))}</span>
            <button type="button" class="icon-action icon-action--sm" data-delete-activity="${escapeHtml(event.id)}" aria-label="${escapeHtml(t('delete'))}" title="${escapeHtml(t('delete'))}">${icon('x')}</button>
          </li>`,
          )
          .join('')}
      </ul>`;
  }

  function render() {
    if (!practice || !usage || !isOpen()) return;
    const { stats } = usage;
    const goal = Shell.state.user?.dailyGoalMinutes || 15;
    const { answers, remembered } = practice.recall;
    root.innerHTML = `
      <div class="stat-row panel">
        ${stat('statToday', duration(practice.todaySeconds), t('goalOf', { n: goal }))}
        ${stat('statStreak', t('daysUnit', { n: practice.streakDays }))}
        ${stat('statTotal', duration(practice.totalSeconds))}
        ${stat('recallHeading', answers ? `${Math.round((remembered / answers) * 100)}%` : '–', answers ? t('recallRate') : t('recallNone'))}
      </div>

      <section class="panel">
        <div class="section-head">
          <h2>${escapeHtml(t('minutesPerDay'))}</h2>
          <div class="segmented segmented--sm" role="group">
            ${RANGES.map((n) => `<button type="button" class="segmented-item${n === range ? ' active' : ''}" data-range="${n}" aria-pressed="${n === range}">${escapeHtml(t('daysUnit', { n }))}</button>`).join('')}
          </div>
        </div>
        ${Chart.html({ days: practice.days, goal })}
        <p class="list-note">${escapeHtml(practice.measuredSince ? t('measuredSince', { date: formatDay(practice.measuredSince, { dateStyle: 'long' }) }) : t('notMeasuredYet'))}</p>
      </section>

      <section class="panel">
        <h2>${escapeHtml(t('finishedHeading'))}</h2>
        <div class="stat-row">
          ${stat('videosFinished', String(stats.videosFinished ?? 0))}
          ${stat('lessonsFinished', String(stats.lessonsFinished ?? 0))}
          ${stat('sentencesFinished', String(stats.sentencesFinished ?? 0))}
          ${stat('wordsSaved', String(stats.vocabularyCount ?? 0))}
          ${stat('wordsMastered', String(stats.masteredVocabularyCount ?? 0))}
        </div>
      </section>

      <section>
        <div class="section-head"><h2>${escapeHtml(t('activityHeading'))}</h2></div>
        ${activityHtml()}
      </section>`;
  }

  Chart.bindTips(root);
  root.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (button?.dataset.range) {
      range = Number(button.dataset.range);
      await load();
      root.querySelector(`[data-range="${range}"]`)?.focus();
    } else if (button?.dataset.deleteActivity) {
      const id = button.dataset.deleteActivity;
      try {
        await apiFetch(`/api/history/activity/${encodeURIComponent(id)}`, { method: 'DELETE' });
        usage.recentActivity = usage.recentActivity.filter((item) => item.id !== id);
        render();
      } catch (error) {
        showToast(error.message);
      }
    }
  });
  ['flaptap:auth-changed', 'flaptap:data-purged', 'flaptap:practice'].forEach((name) =>
    global.addEventListener(name, () => isOpen() && void load()),
  );
  global.addEventListener('flaptap:ui-lang-changed', render);

  Shell.feature('history', { open: load });
})(window);
