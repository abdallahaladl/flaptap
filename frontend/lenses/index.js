/* ==========================================================================
   FLAPTAP LENSES — STUDIO INTEGRATION
   The lens rail above the transcript, the item list, filters, timeline ticks,
   and the wiring between the studio and the other lens modules.
   ========================================================================== */

(function () {
  'use strict';

  const store = window.FlaptapLensStore;
  const { t } = window.FlaptapLensText;
  const painter = window.FlaptapLensPainter;
  const inspector = window.FlaptapLensInspector;
  const composer = window.FlaptapLensComposer;
  const { escapeHtml } = window.FlaptapUtils;
  const icon = window.FlaptapIcon;

  const LIST_LIMIT = 300;
  const STYLES = { slang: 'styleSlang', casual: 'styleCasual', neutral: 'styleNeutral', professional: 'styleProfessional', academic: 'styleAcademic' };
  let listOpen = false;
  let framePending = false;

  const el = (id) => document.getElementById(id);
  const bridge = () => window.FlaptapStudioBridge;

  /* ---- Rail ---- */

  function renderRail() {
    const rail = el('lens-rail');
    const counts = store.countsByLens();
    const { view, activeRun, lenses } = store.state;
    const extract = el('studio-extract-btn');
    extract.toggleAttribute('data-busy', Boolean(activeRun));
    if (activeRun) extract.style.setProperty('--done', String(activeRun.progress || 0));
    bridge()?.syncActionNotes();
    const withResults = lenses.filter((l) => counts.has(l.id));
    const filters = view.levels.size + view.registers.size + (view.hideKnown ? 1 : 0);
    rail.hidden = !store.state.ready;
    if (rail.hidden) return;

    const chips = withResults
      .map((l) => {
        const { done, total } = store.progress(l.id);
        const on = !view.hiddenLenses.has(l.id);
        return `<button type="button" class="lens-chip" data-rail-lens="${escapeHtml(l.id)}" aria-pressed="${on}" style="--lens:${l.color};--part:${part(done, total)}" title="${escapeHtml(t(on ? 'hideLens' : 'showLens', { name: l.name, done, total }))}"><i class="lens-ring${done === total ? ' is-full' : ''}"></i>${escapeHtml(l.name)}<span class="ltr-num">${done}/${total}</span></button>`;
      })
      .join('');
    const scrollLeft = rail.querySelector('.lens-chips')?.scrollLeft || 0;
    rail.innerHTML = `
      ${activeRun ? renderProgress(activeRun) : ''}
      ${withResults.length ? renderStudied() : ''}
      <div class="lens-chips">${chips}</div>
      ${
        withResults.length
          ? `<button type="button" class="lens-tool" data-rail="filter" aria-expanded="${!el('lens-filter').hidden}" aria-controls="lens-filter" title="${t('filterHint')}">${icon('filter')}<span>${t('filter')}</span>${filters ? `<b class="ltr-num">${filters}</b>` : ''}</button>
             <button type="button" class="lens-tool" data-rail="list" aria-pressed="${listOpen}" title="${t('listHint')}">${icon('list')}<span>${t('list')}</span></button>`
          : ''
      }`;
    rail.querySelector('.lens-chips').scrollLeft = scrollLeft;
  }

  const part = (done, total) => `${total ? Math.round((done / total) * 100) : 0}%`;

  /** How much of everything found in this video has been learned. */
  function renderStudied() {
    const { done, total } = store.progress();
    return `
      <div class="lens-studied" role="progressbar" aria-label="${t('learnedItems')}" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" title="${t('learnedInVideo', { done, total })}" style="--part:${part(done, total)}">
        ${icon(done === total ? 'trophy' : 'circle-check')}<b class="ltr-num">${done}/${total}</b><i></i>
      </div>`;
  }

  function renderProgress(run) {
    const percent = Math.round((run.progress || 0) * 100);
    return `
      <div class="lens-progress" role="status" style="--done:${percent}%">
        <span class="lens-spinner" aria-hidden="true"></span>
        <span class="lens-words">${run.itemCount ? `${t('items', { n: run.itemCount })} · ${percent}%` : t('reading')}</span>
        <button type="button" class="li-icon" data-rail="cancel" title="${t('stopHint')}" aria-label="${t('stop')}">${icon('square')}</button>
      </div>`;
  }

  /* ---- Filter ---- */

  function renderFilter() {
    const panel = el('lens-filter');
    if (panel.hidden) return;
    const { view } = store.state;
    const pills = (setName, key, values) =>
      values
        .map((v) => {
          const count = store.countOption(setName, key, v);
          return `<button type="button" data-filter-set="${setName}" data-filter-value="${v}" aria-pressed="${view[setName].has(v)}" ${count ? '' : 'data-empty'}>${STYLES[v] ? t(STYLES[v]) : v}<span class="ltr-num">${count}</span></button>`;
        })
        .join('');
    panel.innerHTML = `
      <div class="lf-group"><h4>${t('level')}</h4><div class="lf-pills">${pills('levels', 'cefr', store.LEVELS)}</div></div>
      <div class="lf-group"><h4>${t('style')}</h4><div class="lf-pills">${pills('registers', 'register', store.REGISTERS)}</div></div>
      <div class="lf-foot">
        <label class="lc-switch"><input type="checkbox" data-filter-known ${view.hideKnown ? 'checked' : ''} /><span>${t('hideLearned')}</span></label>
        <button type="button" class="lc-link" data-filter-reset>${t('showAll')}</button>
      </div>`;
  }

  function toggleFilter(open = el('lens-filter').hidden) {
    el('lens-filter').hidden = !open;
    renderFilter();
    renderRail();
  }

  /* ---- Item list ---- */

  function toggleList(open = !listOpen) {
    listOpen = open;
    el('mode-panel-shadow').toggleAttribute('data-lens-list', open);
    renderRail();
    renderList();
  }

  function renderList() {
    const list = el('lens-list');
    list.hidden = !listOpen;
    if (!listOpen) return;
    const { sort } = store.state.prefs;
    const visible = store.getVisible();
    const rows = store.groupItems(visible);
    if (sort === 'often') rows.sort((a, b) => b.length - a.length);
    if (sort === 'level') rows.sort((a, b) => b[0].cefr.localeCompare(a[0].cefr));

    list.innerHTML = `
      <div class="ll-head">
        <span class="lens-words">${t('items', { n: rows.length })}${visible.length > rows.length ? ` · ${t('saidTimes', { n: visible.length })}` : ''}</span>
        <div class="lc-seg" role="group" aria-label="${t('sort')}">
          ${[['time', t('sortTime')], ['often', t('sortOften')], ['level', t('sortLevel')]].map(([id, label]) => `<button type="button" data-list-sort="${id}" aria-selected="${sort === id}">${label}</button>`).join('')}
        </div>
      </div>
      ${rows.length ? '' : `<p class="lc-empty">${t('noMatch')}</p>`}
      <ul>${rows.slice(0, LIST_LIMIT).map(renderRow).join('')}</ul>
      ${rows.length > LIST_LIMIT ? `<p class="lc-empty">${t('firstShown', { n: LIST_LIMIT })}</p>` : ''}`;
  }

  function renderRow(group) {
    const [first] = group;
    const card = store.getCard(first);
    const known = store.state.known.has(first.termKey);
    return `
      <li class="${known ? 'is-studied' : ''}" style="${store.lensStyle(first.lensId)}">
        <button type="button" class="ll-check" role="checkbox" aria-checked="${known}" data-list-check="${escapeHtml(first.termKey)}" aria-label="${t('learned')}: ${escapeHtml(first.quote)}" title="${t(known ? 'learned' : 'markLearned')}"><i class="lens-tick">${window.FlaptapCheck.ICON_SVG}</i></button>
        <button type="button" class="ll-open" data-list-item="${first.id}">
        <span class="ll-main"><strong dir="ltr">${escapeHtml(first.quote)}</strong>${card ? `<span dir="auto">${escapeHtml(card.gloss || card.meaning)}</span>` : ''}</span>
        <span class="ll-side ltr-num">${group.length > 1 ? `<b>×${group.length}</b>` : ''}${first.cefr ? `<em>${first.cefr}</em>` : ''}${composer.formatClock(first.startMs)}</span>
      </button></li>`;
  }

  /* ---- Drawing ---- */

  function paintTimeline() {
    const canvas = el('lens-timeline');
    const item = bridge()?.getItem();
    if (canvas && item) painter.paintTimeline(canvas, Number(item.durationSeconds || item.sentences?.at(-1)?.endSec || 0) * 1000);
  }

  /** Several changes in one tick cost a single repaint. */
  function schedulePaint() {
    if (framePending) return;
    framePending = true;
    requestAnimationFrame(() => {
      framePending = false;
      painter.paint();
      painter.setHot(inspector.anchorWord());
      paintTimeline();
    });
  }

  function onStoreChange(reason) {
    if (reason === 'prefs') return renderList();
    renderRail();
    if (reason === 'run') return;
    renderFilter();
    renderList();
    if (reason !== 'cards') schedulePaint();
  }

  /* ---- Wiring ---- */

  function onRailClick(e) {
    const chip = e.target.closest('[data-rail-lens]');
    if (chip) return store.toggleView('hiddenLenses', chip.dataset.railLens);
    const action = e.target.closest('[data-rail]')?.dataset.rail;
    if (action === 'filter') toggleFilter();
    if (action === 'list') toggleList();
    if (action === 'cancel') store.cancelRun().catch(() => {});
  }

  function onFilterClick(e) {
    const pill = e.target.closest('[data-filter-set]');
    if (pill) store.toggleView(pill.dataset.filterSet, pill.dataset.filterValue);
    if (e.target.closest('[data-filter-reset]')) {
      store.updateView((view) => {
        view.levels.clear();
        view.registers.clear();
        view.hideKnown = false;
      });
    }
  }

  function onListClick(e) {
    const sorter = e.target.closest('[data-list-sort]');
    if (sorter) {
      store.setPref('sort', sorter.dataset.listSort);
      return renderList();
    }
    const check = e.target.closest('[data-list-check]');
    if (check) {
      const key = check.dataset.listCheck;
      store.setKnown(key, !store.state.known.has(key)).catch((err) => bridge().showToast(err?.message || t('failed')));
      const redrawn = document.querySelector(`[data-list-check="${CSS.escape(key)}"]`);
      redrawn?.focus({ preventScroll: true });
      window.FlaptapCheck.animate(redrawn, store.state.known.has(key));
      return undefined;
    }
    const row = e.target.closest('[data-list-item]');
    if (row) inspector.open([row.dataset.listItem], row);
  }

  /** The tab opens the phrase; its words keep the studio's own click. A finger has no room for the tab, so it may tap the box. */
  function onDocumentClick(e) {
    const byFinger = e.pointerType ? e.pointerType !== 'mouse' : matchMedia('(hover: none)').matches;
    const word = e.target.closest?.(byFinger ? '.lens-mark' : '.lens-tab')?.closest('.lens-mark');
    const plain = !e.altKey && !e.shiftKey && !e.metaKey && !e.ctrlKey && window.getSelection()?.isCollapsed !== false;
    if (word && plain) {
      e.preventDefault();
      e.stopPropagation();
      // Also what other lenses found inside the same box.
      const ids = [...new Set(painter.phraseWords(word).flatMap((el) => el.dataset.lensIds.split(' ')))];
      inspector.open([word.dataset.lensIds.split(' ')[0], ...ids.slice(1)], word);
      painter.setHot(word);
      return;
    }
    if (inspector.isOpen() && !inspector.contains(e.target) && !e.target.closest('[data-list-item], .fp')) {
      inspector.close();
      painter.setHot(null);
    }
    if (!el('lens-filter').hidden && !e.target.closest('#lens-filter, #lens-rail')) toggleFilter(false);
  }

  /** The box lights up as one piece under its tab, and stays lit while its card is open. */
  function onHover(e) {
    const word = e.target.closest?.('.lens-tab')?.closest('.lens-mark');
    if (word) painter.setHot(word);
    else if (document.querySelector('.is-lens-hot')) painter.setHot(inspector.anchorWord());
  }

  function onKeydown(e) {
    if (e.key !== 'Escape') return;
    if (inspector.close() || (!el('lens-filter').hidden && (toggleFilter(false), true))) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  function onTranscriptRendered() {
    const { id, sentences } = bridge()?.getItem() || {};
    if (!id || !sentences?.length) return;
    if (id !== store.state.lessonId) store.openLesson(id).catch((err) => bridge().showToast(store.friendlyError(err?.message)));
    else schedulePaint();
  }

  document.addEventListener('DOMContentLoaded', () => {
    el('lens-rail').addEventListener('click', onRailClick);
    el('lens-filter').addEventListener('click', onFilterClick);
    el('lens-filter').addEventListener('change', (e) => {
      if (e.target.matches('[data-filter-known]')) store.updateView((view) => (view.hideKnown = e.target.checked));
    });
    el('lens-list').addEventListener('click', onListClick);
    el('studio-extract-btn').addEventListener('click', () => composer.open());
    document.addEventListener('click', onDocumentClick, true);
    document.addEventListener('mouseover', onHover);
    document.addEventListener('focusin', onHover);
    document.addEventListener('keydown', onKeydown, true);
    document.addEventListener('flaptap:transcript-rendered', onTranscriptRendered);
    document.addEventListener('flaptap:playback-frame', (e) => painter.markLive(e.detail.nowMs));
    new ResizeObserver(paintTimeline).observe(el('lens-timeline'));
    store.subscribe(onStoreChange);
  });

  function onUiLanguageChange() {
    if (!store.state.ready) return;
    renderRail();
    renderFilter();
    renderList();
    inspector.redraw();
    composer.redraw();
  }

  window.FlaptapLenses = { openComposer: () => composer.open(), toggleList, onUiLanguageChange };
})();
