/* ==========================================================================
   FLAPTAP LENSES — COMPOSER
   The Extract window: choose lenses, choose how much of the video, start.
   Also holds the lens editor and the history of past extractions.
   ========================================================================== */

(function () {
  'use strict';

  const store = window.FlaptapLensStore;
  const { t, language } = window.FlaptapLensText;
  const { escapeHtml } = window.FlaptapUtils;

  /** The colour the fewest lenses use, so a new one is easy to tell apart. */
  function freeColor() {
    const used = (color) => store.state.lenses.filter((l) => l.color === color).length;
    return [...store.state.colors].sort((a, b) => used(a) - used(b))[0];
  }

  const icon = (name) => `<svg class="ft-icon" aria-hidden="true" focusable="false"><use href="/icons.svg#${name}"></use></svg>`;

  const PRESET_MINUTES = [2, 5, 10, 20];
  const FROM_HERE_MS = 5 * 60_000;
  const MIN_RANGE_MS = 10_000;
  const ESTIMATE_DELAY_MS = 180;
  /** Leftovers this short are sentence edges, not missing work. */
  const DONE_TOLERANCE_MS = 3_000;
  const GRANULARITIES = { word: 'sizeWord', phrase: 'sizePhrase', opening: 'sizeOpening', clause: 'sizeClause', sentence: 'sizeSentence' };
  const RUN_STATUS = {
    running: 'runRunning', completed: 'runCompleted', partial: 'runPartial', cancelled: 'runCancelled', failed: 'runFailed', interrupted: 'runInterrupted',
  };

  let dialog = null;
  let pane = 'extract';
  let selected = new Set();
  let range = { startMs: 0, endMs: 0 };
  let thorough = false;
  let draft = null;
  let busy = false;
  let error = '';
  let estimate = { key: '' };
  let estimateTimer = 0;

  const bridge = () => window.FlaptapStudioBridge;

  function lessonDurationMs() {
    const item = bridge().getItem();
    const last = item?.sentences?.at(-1);
    return Math.round((last?.endMs ?? (last?.endSec || 0) * 1000) || (item?.durationSeconds || 0) * 1000);
  }

  const formatClock = (ms) => window.FlaptapUtils.formatDuration(Math.floor(ms / 1000));
  /** A span of time reads from left to right, also inside Arabic (Unicode isolates). */
  const formatSpan = (r) => `\u2066${formatClock(r.startMs)}–${formatClock(r.endMs)}\u2069`;

  /** Accepts 90, 1:30 or 1:02:30. Returns null for anything else. */
  function parseClock(text) {
    const parts = String(text).trim().split(':');
    if (!parts.length || parts.length > 3 || parts.some((p) => !/^\d{1,4}$/.test(p))) return null;
    return parts.reduce((sum, part) => sum * 60 + Number(part), 0) * 1000;
  }

  /* ---- Window ---- */

  function ensureDialog() {
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'lens-composer';
    dialog.className = 'lens-composer';
    dialog.setAttribute('aria-labelledby', 'lens-composer-title');
    document.body.append(dialog);
    dialog.addEventListener('click', onClick);
    dialog.addEventListener('input', onInput);
    dialog.addEventListener('change', onChange);
    dialog.addEventListener('submit', (e) => e.preventDefault());
    // Studio shortcuts must not fire while someone is typing or tabbing in here.
    dialog.addEventListener('keydown', (e) => e.stopPropagation());
    return dialog;
  }

  function open({ lensIds, startPane = 'extract' } = {}) {
    if (!store.state.ready) return bridge().showToast(t('notReady'));
    ensureDialog();
    const durationMs = lessonDurationMs();
    if (!range.endMs || range.endMs > durationMs) range = { startMs: 0, endMs: Math.min(durationMs, FROM_HERE_MS) };
    if (lensIds) selected = new Set(lensIds);
    pane = startPane;
    error = '';
    render();
    if (!dialog.open) dialog.showModal();
  }

  const close = () => dialog?.close();

  function render() {
    const scroll = dialog.querySelector('.lc-scroll')?.scrollTop || 0;
    dialog.innerHTML = pane === 'edit' ? renderEditor() : pane === 'history' ? renderHistory() : renderExtract();
    const box = dialog.querySelector('.lc-scroll');
    if (box) box.scrollTop = scroll;
  }

  const renderHead = (title, sub) => `
    <header class="lc-head">
      <div><h2 id="lens-composer-title">${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div>
      ${
        pane === 'edit'
          ? ''
          : `<div class="lc-seg" role="tablist">
              <button type="button" role="tab" data-lc="pane-extract" aria-selected="${pane === 'extract'}">${t('tabNew')}</button>
              <button type="button" role="tab" data-lc="pane-history" aria-selected="${pane === 'history'}">${t('tabHistory')}</button>
            </div>`
      }
      <button type="button" class="li-icon" data-lc="close" aria-label="${t('close')}">${icon('x')}</button>
    </header>`;

  /* ---- Extract ---- */

  function lensProgress(lensId) {
    const total = range.endMs - range.startMs;
    const left = store.uncoveredMs(lensId, range.startMs, range.endMs);
    return { left, done: left <= DONE_TOLERANCE_MS, started: left < total - DONE_TOLERANCE_MS };
  }

  /** The chosen lenses that still have something to read here. */
  const pendingLenses = () => [...selected].filter((id) => store.getLens(id) && !lensProgress(id).done);
  const runChoice = () => ({ lensIds: pendingLenses(), ...range, depth: thorough ? 'thorough' : 'standard' });

  /** Asks what the current choice would take, once the choice rests. */
  function askEstimate() {
    const choice = runChoice();
    const key = JSON.stringify(choice);
    if (key === estimate.key) return;
    clearTimeout(estimateTimer);
    estimate = { key };
    if (!choice.lensIds.length) return;
    estimateTimer = setTimeout(async () => {
      const answer = await store.estimateRun(choice).catch(() => null);
      if (key !== estimate.key || !answer) return;
      estimate = { key, ...answer };
      if (dialog.open && pane === 'extract') dialog.querySelector('.lc-foot').innerHTML = renderFoot();
    }, ESTIMATE_DELAY_MS);
  }

  function renderExtract() {
    return `
      ${renderHead(t('extract'), t('extractHint'))}
      <div class="lc-scroll">
        <section class="lc-range" aria-label="${t('partOfVideo')}">${renderRange()}</section>
        <section aria-label="${t('lenses')}">
          <div class="lc-bar">
            <h3>${t('lenses')}</h3>
            <button type="button" class="lc-link" data-lc="all">${openLensIds().every((id) => selected.has(id)) && selected.size ? t('clear') : t('selectAll')}</button>
          </div>
          <div class="lc-grid">
            ${store.state.lenses.map(renderLensCard).join('')}
            <button type="button" class="lc-card lc-card--new" data-lc="new">${icon('plus')}<strong>${t('newLens')}</strong><span>${t('newLensHint')}</span></button>
          </div>
        </section>
      </div>
      <footer class="lc-foot">${renderFoot()}</footer>`;
  }

  const openLensIds = () => store.state.lenses.filter((l) => !lensProgress(l.id).done).map((l) => l.id);

  function renderRange() {
    const total = lessonDurationMs();
    const presets = PRESET_MINUTES.filter((m) => m * 60_000 < total);
    const isActive = (startMs, endMs) => Math.abs(range.startMs - startMs) < 1000 && Math.abs(range.endMs - endMs) < 1000;
    const percent = (ms) => `${((ms / total) * 100).toFixed(3)}%`;
    return `
      <div class="lc-presets" role="group" aria-label="${t('quickRanges')}">
        ${presets.map((m) => `<button type="button" data-lc-preset="${m}" aria-pressed="${isActive(0, m * 60_000)}">${t('firstMinutes', { n: m })}</button>`).join('')}
        <button type="button" data-lc-preset="here">${t('fromHere')}</button>
        <button type="button" data-lc-preset="all" aria-pressed="${isActive(0, total)}">${t('wholeVideo')}</button>
      </div>
      <div class="lc-slider" style="--from:${percent(range.startMs)};--to:${percent(range.endMs)}">
        <div class="lc-track"><i></i></div>
        <input type="range" min="0" max="${total}" step="1000" value="${range.startMs}" data-lc-range="startMs" aria-label="${t('start')}" />
        <input type="range" min="0" max="${total}" step="1000" value="${range.endMs}" data-lc-range="endMs" aria-label="${t('end')}" />
      </div>
      <div class="lc-times">
        <label>${t('from')} <input type="text" inputmode="numeric" class="ltr-num" value="${formatClock(range.startMs)}" data-lc-time="startMs" /></label>
        <label>${t('to')} <input type="text" inputmode="numeric" class="ltr-num" value="${formatClock(range.endMs)}" data-lc-time="endMs" /></label>
        <span class="lens-words">${t('ofLength', { time: formatClock(total) })}</span>
      </div>`;
  }

  function renderLensCard(lens) {
    const { done, started, left } = lensProgress(lens.id);
    const total = range.endMs - range.startMs;
    const count = store.progress(lens.id).total;
    const status = done ? t('doneHere') : started ? t('leftHere', { time: formatClock(left) }) : '';
    return `
      <div class="lc-card${done ? ' is-done' : ''}" style="--lens:${lens.color}">
        <label>
          <input type="checkbox" data-lc-lens="${escapeHtml(lens.id)}" ${done ? 'disabled' : ''} ${selected.has(lens.id) && !done ? 'checked' : ''} />
          <i class="lens-dot"></i>
          <strong><bdi>${escapeHtml(lens.name)}</bdi></strong>
          <span><bdi>${escapeHtml(lens.description)}</bdi></span>
        </label>
        <div class="lc-card-foot">
          <span class="lc-cover" title="${t('coverHint')}"><i style="width:${Math.round(((total - left) / total) * 100)}%"></i></span>
          <span class="lens-words">${[status, count ? t('found', { n: count }) : ''].filter(Boolean).join(' · ')}</span>
          <button type="button" class="li-icon" data-lc-edit="${escapeHtml(lens.id)}" title="${escapeHtml(t('editLens', { name: lens.name }))}" aria-label="${escapeHtml(t('editLens', { name: lens.name }))}">${icon('pencil')}</button>
        </div>
      </div>`;
  }

  function renderFoot() {
    const lenses = pendingLenses();
    const running = store.state.activeRun;
    askEstimate();
    const cost = estimate.requests
      ? ` · ${t('about', { items: t('items', { n: estimate.items }), requests: t('requests', { n: estimate.requests }) })}`
      : '';
    const summary = running
      ? t('alreadyRunning')
      : !lenses.length
        ? t('chooseLens')
        : `${t('lensCount', { n: lenses.length })} · ${formatSpan(range)}${cost}`;
    return `
      <label class="lc-switch" title="${t('thoroughHint')}">
        <input type="checkbox" data-lc-thorough ${thorough ? 'checked' : ''} /><span>${t('thorough')}</span>
      </label>
      <div class="lc-sum"><p class="${error ? 'is-error' : ''}" role="status">${escapeHtml(error || summary)}</p><ai-used for="lenses"></ai-used></div>
      <button type="button" class="lens-btn is-primary" data-lc="start" ${busy || running || !lenses.length ? 'disabled' : ''}>${t(busy ? 'starting' : 'extract')}</button>`;
  }

  async function start() {
    const choice = runChoice();
    await attempt(async () => {
      const run = await store.startRun(choice);
      if (!run) throw new Error(t('rangeDone'));
      selected.clear();
      close();
    });
  }

  /** Runs an action with the busy state on, and shows its error in the window. */
  async function attempt(action) {
    busy = true;
    error = '';
    render();
    try {
      await action();
    } catch (err) {
      error = store.friendlyError(err?.message);
    }
    busy = false;
    if (dialog.open) render();
  }

  function setRange(startMs, endMs) {
    const total = lessonDurationMs();
    const from = Math.min(Math.max(0, startMs), Math.max(0, total - MIN_RANGE_MS));
    range = { startMs: from, endMs: Math.min(total, Math.max(from + MIN_RANGE_MS, endMs)) };
  }

  function applyPreset(preset) {
    if (preset === 'all') return setRange(0, lessonDurationMs());
    if (preset === 'here') {
      const now = bridge().getPlaybackState().currentTime * 1000;
      return setRange(now, now + FROM_HERE_MS);
    }
    return setRange(0, Number(preset) * 60_000);
  }

  /* ---- History ---- */

  function renderHistory() {
    const { runs, lenses, coverage } = store.state;
    const total = lessonDurationMs();
    const finished = lenses.filter((l) => coverage.get(l.id)?.length);
    return `
      ${renderHead(t('extract'), t('historyHint'))}
      <div class="lc-scroll">
        ${
          finished.length
            ? `<ul class="lc-coverage">${finished.map((l) => `
                <li style="--lens:${l.color}">
                  <i class="lens-dot"></i><strong>${escapeHtml(l.name)}</strong>
                  <span class="lc-cover">${coverage.get(l.id).map((c) => `<i style="left:${(c.startMs / total) * 100}%;width:${((c.endMs - c.startMs) / total) * 100}%"></i>`).join('')}</span>
                  <span class="ltr-num">${coverage.get(l.id).map(formatSpan).join(', ')}</span>
                  <button type="button" class="lc-link" data-lc-clear="${escapeHtml(l.id)}">${t('clearResults')}</button>
                </li>`).join('')}</ul>`
            : `<p class="lc-empty">${t('nothingYet')}</p>`
        }
        ${
          runs.length
            ? `<h3>${t('pastRuns')}</h3><ul class="lc-runs">${runs.map((r) => `
                <li><strong>${escapeHtml(r.lensIds.map((id) => store.getLens(id)?.name).filter(Boolean).join(', ') || t('deletedLens'))}</strong>
                  <span class="lens-words">${formatSpan(r)} · ${t('items', { n: r.itemCount })} · ${new Date(r.createdAt).toLocaleString(language(), { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  <em data-status="${r.status}" title="${escapeHtml(r.error)}">${RUN_STATUS[r.status] ? t(RUN_STATUS[r.status]) : r.status}</em></li>`).join('')}</ul>`
            : ''
        }
        ${error ? `<p class="is-error" role="alert">${escapeHtml(error)}</p>` : ''}
      </div>`;
  }

  /* ---- Editor ---- */

  function edit(lensId) {
    const lens = lensId ? store.getLens(lensId) : null;
    draft = lens
      ? structuredClone({ id: lens.id, origin: lens.origin, customized: lens.customized, name: lens.name, description: lens.description, color: lens.color, idea: lens.idea, spec: lens.spec })
      : { idea: '' };
    pane = 'edit';
    error = '';
    render();
    dialog.querySelector('textarea')?.focus();
  }

  function renderEditor() {
    const isNew = !draft.id;
    const { spec } = draft;
    const field = (label, hint, control) => `<label class="lc-field"><span>${label}${hint ? `<small>${hint}</small>` : ''}</span>${control}</label>`;
    const lines = (values) => escapeHtml((values || []).join('\n'));
    return `
      ${renderHead(isNew ? t('newLens') : escapeHtml(t('editLens', { name: draft.name })), isNew ? t('editorHint') : '')}
      <form class="lc-scroll lc-form">
        ${field(t('ideaLabel'), '', `<textarea rows="3" name="idea" dir="auto" maxlength="1200" placeholder="${t('ideaExample')}">${escapeHtml(draft.idea || '')}</textarea>`)}
        <div class="lc-build">
          <button type="button" class="lens-btn${spec ? '' : ' is-primary'}" data-lc="compile" ${busy ? 'disabled' : ''}>${icon('sparkles')}${t(busy ? 'building' : spec ? 'rebuild' : 'build')}</button>
          ${spec ? '' : `<button type="button" class="lc-link" data-lc="manual">${t('writeMyself')}</button>`}
          <ai-used for="lenses"></ai-used>
        </div>
        ${
          spec
            ? `
          <div class="lc-pair">
            ${field(t('name'), '', `<input type="text" name="name" dir="auto" maxlength="24" value="${escapeHtml(draft.name || '')}" />`)}
            ${field(t('length'), '', `<select name="granularity">${Object.entries(GRANULARITIES).map(([value, label]) => `<option value="${value}" ${value === spec.granularity ? 'selected' : ''}>${t(label)}</option>`).join('')}</select>`)}
          </div>
          <fieldset class="lc-colors"><legend>${t('colour')}</legend>${store.state.colors.map((c) => `<label style="--lens:${c}"><input type="radio" name="color" value="${c}" ${c === draft.color ? 'checked' : ''} aria-label="${c}" /><i></i></label>`).join('')}</fieldset>
          ${field(t('description'), '', `<input type="text" name="description" dir="auto" maxlength="120" value="${escapeHtml(draft.description || '')}" />`)}
          ${field(t('goal'), t('goalHint'), `<textarea rows="3" name="goal" dir="auto" maxlength="600">${escapeHtml(spec.goal || '')}</textarea>`)}
          <div class="lc-pair">
            ${field(t('include'), t('onePerLine'), `<textarea rows="4" name="include" dir="auto">${lines(spec.include)}</textarea>`)}
            ${field(t('exclude'), t('onePerLine'), `<textarea rows="4" name="exclude" dir="auto">${lines(spec.exclude)}</textarea>`)}
          </div>
          ${field(t('groups'), t('byCommas'), `<input type="text" name="kinds" dir="auto" value="${escapeHtml((spec.kinds || []).join(', '))}" />`)}
          ${isNew ? '' : `<p class="lc-note">${t('editorNote')}</p>`}`
            : ''
        }
      </form>
      <footer class="lc-foot">
        ${draft.origin === 'custom' ? `<button type="button" class="lc-link is-danger" data-lc="delete">${t('deleteLens')}</button>` : draft.customized ? `<button type="button" class="lc-link" data-lc="delete">${t('restoreLens')}</button>` : ''}
        <p class="is-error" role="alert">${escapeHtml(error)}</p>
        <button type="button" class="lens-btn" data-lc="back">${t('cancel')}</button>
        ${spec ? `<button type="button" class="lens-btn is-primary" data-lc="save" ${busy ? 'disabled' : ''}>${t('saveLens')}</button>` : ''}
      </footer>`;
  }

  function readForm() {
    const form = dialog.querySelector('.lc-form');
    const value = (name) => form.elements[name]?.value ?? '';
    draft.idea = value('idea').trim();
    if (!draft.spec) return;
    const list = (text, separator) => text.split(separator).map((s) => s.trim()).filter(Boolean);
    Object.assign(draft, { name: value('name').trim(), description: value('description').trim(), color: value('color') });
    draft.spec = {
      goal: value('goal').trim(),
      include: list(value('include'), '\n'),
      exclude: list(value('exclude'), '\n'),
      kinds: list(value('kinds'), ','),
      granularity: value('granularity'),
    };
  }

  const compile = () =>
    attempt(async () => {
      Object.assign(draft, await store.compileIdea(draft.idea), draft.id ? { color: draft.color } : { color: freeColor() });
    });

  function writeManually() {
    Object.assign(draft, {
      name: '', description: '', color: freeColor(),
      spec: { goal: draft.idea, include: [], exclude: [], kinds: [], granularity: 'phrase' },
    });
    render();
  }

  const save = () =>
    attempt(async () => {
      const { name, description, color, idea, spec } = draft;
      const lens = await store.saveLens({ name, description, color, idea, spec }, draft.id);
      if (!draft.id) selected.add(lens.id);
      pane = 'extract';
    });

  const remove = () =>
    attempt(async () => {
      const isCustom = draft.origin === 'custom';
      if (isCustom && !window.confirm(t('confirmDelete', { name: draft.name }))) return;
      await store.removeLens(draft.id);
      selected.delete(draft.id);
      pane = 'extract';
    });

  const clearResults = (lensId) =>
    attempt(async () => {
      const lens = store.getLens(lensId);
      if (!window.confirm(t('confirmClear', { name: lens.name }))) return;
      await store.clearLens(lensId);
    });

  /* ---- Events ---- */

  const ACTIONS = {
    close,
    start,
    new: () => edit(null),
    all: () => {
      const open = openLensIds();
      selected = open.every((id) => selected.has(id)) && selected.size ? new Set() : new Set(open);
      render();
    },
    'pane-extract': () => ((pane = 'extract'), render()),
    'pane-history': () => ((pane = 'history'), render()),
    back: () => ((pane = 'extract'), (error = ''), render()),
    compile: () => (readForm(), compile()),
    manual: () => (readForm(), writeManually()),
    save: () => (readForm(), save()),
    delete: remove,
  };

  function onClick(e) {
    if (e.target === dialog) return close();
    const button = e.target.closest('button');
    if (!button) return;
    const { lc, lcPreset, lcEdit, lcClear } = button.dataset;
    if (lc) ACTIONS[lc]();
    else if (lcPreset) (applyPreset(lcPreset), render());
    else if (lcEdit) edit(lcEdit);
    else if (lcClear) clearResults(lcClear);
  }

  /** While dragging, only the track moves; the rest is redrawn on release. */
  function onInput(e) {
    const key = e.target.dataset.lcRange;
    if (!key) return;
    const next = { ...range, [key]: Number(e.target.value) };
    if (next.endMs - next.startMs < MIN_RANGE_MS) {
      e.target.value = range[key];
      return;
    }
    range = next;
    const total = lessonDurationMs();
    const slider = e.target.closest('.lc-slider');
    slider.style.setProperty(key === 'startMs' ? '--from' : '--to', `${(range[key] / total) * 100}%`);
    dialog.querySelector(`[data-lc-time="${key}"]`).value = formatClock(range[key]);
  }

  function onChange(e) {
    const { lcRange, lcTime, lcLens, lcThorough } = e.target.dataset;
    if (lcTime) {
      const ms = parseClock(e.target.value);
      if (ms !== null) setRange(lcTime === 'startMs' ? ms : range.startMs, lcTime === 'endMs' ? ms : range.endMs);
    } else if (lcLens) {
      e.target.checked ? selected.add(lcLens) : selected.delete(lcLens);
    } else if (lcThorough !== undefined) {
      thorough = e.target.checked;
    } else if (!lcRange) {
      return;
    }
    const focus = lcLens && `[data-lc-lens="${CSS.escape(lcLens)}"]`;
    render();
    if (focus) dialog.querySelector(focus)?.focus();
  }

  store.subscribe((reason) => {
    if (!dialog?.open || pane === 'edit' || busy) return;
    if (reason === 'library' || reason === 'findings') render();
    else if (reason === 'run' && pane === 'extract') dialog.querySelector('.lc-foot').innerHTML = renderFoot();
  });

  /** An edit in progress keeps what was typed; it takes the new language when it is opened again. */
  const redraw = () => dialog?.open && pane !== 'edit' && render();

  window.FlaptapLensComposer = { open, close, edit, redraw, formatClock };
})();
