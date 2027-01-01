/* ==========================================================================
   FLAPTAP LENSES — COMPOSER
   The Extract window: choose lenses, choose how much of the video, start.
   Also holds the lens editor and the history of past extractions.
   ========================================================================== */

(function () {
  'use strict';

  const store = window.FlaptapLensStore;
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
  const GRANULARITIES = {
    word: 'Single words', phrase: 'Short phrases', opening: 'How a sentence opens', clause: 'Longer wording', sentence: 'Whole sentences',
  };
  const RUN_STATUS = {
    running: 'Running', completed: 'Finished', partial: 'Partly finished', cancelled: 'Stopped', failed: 'Failed', interrupted: 'Interrupted',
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
    if (!store.state.ready) return bridge().showToast('This lesson is still loading.');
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
              <button type="button" role="tab" data-lc="pane-extract" aria-selected="${pane === 'extract'}">New</button>
              <button type="button" role="tab" data-lc="pane-history" aria-selected="${pane === 'history'}">History</button>
            </div>`
      }
      <button type="button" class="li-icon" data-lc="close" aria-label="Close">${icon('x')}</button>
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
      ${renderHead('Extract', 'Pick what to collect and how much of the video to read.')}
      <div class="lc-scroll">
        <section class="lc-range" aria-label="Part of the video">${renderRange()}</section>
        <section aria-label="Lenses">
          <div class="lc-bar">
            <h3>Lenses</h3>
            <button type="button" class="lc-link" data-lc="all">${openLensIds().every((id) => selected.has(id)) && selected.size ? 'Clear' : 'Select all'}</button>
          </div>
          <div class="lc-grid">
            ${store.state.lenses.map(renderLensCard).join('')}
            <button type="button" class="lc-card lc-card--new" data-lc="new">${icon('plus')}<strong>New lens</strong><span>Describe it in your own words</span></button>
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
      <div class="lc-presets" role="group" aria-label="Quick ranges">
        ${presets.map((m) => `<button type="button" data-lc-preset="${m}" aria-pressed="${isActive(0, m * 60_000)}">First ${m} min</button>`).join('')}
        <button type="button" data-lc-preset="here">Next 5 min from here</button>
        <button type="button" data-lc-preset="all" aria-pressed="${isActive(0, total)}">Whole video</button>
      </div>
      <div class="lc-slider" style="--from:${percent(range.startMs)};--to:${percent(range.endMs)}">
        <div class="lc-track"><i></i></div>
        <input type="range" min="0" max="${total}" step="1000" value="${range.startMs}" data-lc-range="startMs" aria-label="Start" />
        <input type="range" min="0" max="${total}" step="1000" value="${range.endMs}" data-lc-range="endMs" aria-label="End" />
      </div>
      <div class="lc-times">
        <label>From <input type="text" inputmode="numeric" class="ltr-num" value="${formatClock(range.startMs)}" data-lc-time="startMs" /></label>
        <label>To <input type="text" inputmode="numeric" class="ltr-num" value="${formatClock(range.endMs)}" data-lc-time="endMs" /></label>
        <span class="ltr-num">of ${formatClock(total)}</span>
      </div>`;
  }

  function renderLensCard(lens) {
    const { done, started, left } = lensProgress(lens.id);
    const total = range.endMs - range.startMs;
    const count = store.progress(lens.id).total;
    const status = done ? 'Done here' : started ? `${formatClock(left)} left here` : '';
    return `
      <div class="lc-card${done ? ' is-done' : ''}" style="--lens:${lens.color}">
        <label>
          <input type="checkbox" data-lc-lens="${escapeHtml(lens.id)}" ${done ? 'disabled' : ''} ${selected.has(lens.id) && !done ? 'checked' : ''} />
          <i class="lens-dot"></i>
          <strong>${escapeHtml(lens.name)}</strong>
          <span>${escapeHtml(lens.description)}</span>
        </label>
        <div class="lc-card-foot">
          <span class="lc-cover" title="Finished part of the chosen range"><i style="width:${Math.round(((total - left) / total) * 100)}%"></i></span>
          <span class="ltr-num">${[status, count ? `${count} found` : ''].filter(Boolean).join(' · ')}</span>
          <button type="button" class="li-icon" data-lc-edit="${escapeHtml(lens.id)}" title="Edit this lens" aria-label="Edit ${escapeHtml(lens.name)}">${icon('pencil')}</button>
        </div>
      </div>`;
  }

  function renderFoot() {
    const lenses = pendingLenses();
    const running = store.state.activeRun;
    askEstimate();
    const cost = estimate.requests
      ? ` · about ${estimate.items} ${estimate.items === 1 ? 'item' : 'items'} in ${estimate.requests} AI ${estimate.requests === 1 ? 'request' : 'requests'}`
      : '';
    const summary = running
      ? 'An extraction is already running.'
      : !lenses.length
        ? 'Choose at least one lens that is not finished here.'
        : `${lenses.length} ${lenses.length === 1 ? 'lens' : 'lenses'} · ${formatClock(range.startMs)}–${formatClock(range.endMs)}${cost}`;
    return `
      <label class="lc-switch" title="Reads in shorter parts and looks a second time for what was missed. Finds a little more and takes longer.">
        <input type="checkbox" data-lc-thorough ${thorough ? 'checked' : ''} /><span>Thorough</span>
      </label>
      <div class="lc-sum"><p class="${error ? 'is-error' : ''}" role="status">${escapeHtml(error || summary)}</p><ai-used for="lenses"></ai-used></div>
      <button type="button" class="lens-btn is-primary" data-lc="start" ${busy || running || !lenses.length ? 'disabled' : ''}>${busy ? 'Starting' : 'Extract'}</button>`;
  }

  async function start() {
    const choice = runChoice();
    await attempt(async () => {
      const run = await store.startRun(choice);
      if (!run) throw new Error('Everything in this range is already finished.');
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
      ${renderHead('Extract', 'What has been read so far. Finished parts are never read twice.')}
      <div class="lc-scroll">
        ${
          finished.length
            ? `<ul class="lc-coverage">${finished.map((l) => `
                <li style="--lens:${l.color}">
                  <i class="lens-dot"></i><strong>${escapeHtml(l.name)}</strong>
                  <span class="lc-cover">${coverage.get(l.id).map((c) => `<i style="left:${(c.startMs / total) * 100}%;width:${((c.endMs - c.startMs) / total) * 100}%"></i>`).join('')}</span>
                  <span class="ltr-num">${coverage.get(l.id).map((c) => `${formatClock(c.startMs)}–${formatClock(c.endMs)}`).join(', ')}</span>
                  <button type="button" class="lc-link" data-lc-clear="${escapeHtml(l.id)}">Clear results</button>
                </li>`).join('')}</ul>`
            : '<p class="lc-empty">Nothing extracted yet.</p>'
        }
        ${
          runs.length
            ? `<h3>Past extractions</h3><ul class="lc-runs">${runs.map((r) => `
                <li><strong>${escapeHtml(r.lensIds.map((id) => store.getLens(id)?.name).filter(Boolean).join(', ') || 'Deleted lens')}</strong>
                  <span class="ltr-num">${formatClock(r.startMs)}–${formatClock(r.endMs)} · ${r.itemCount} ${r.itemCount === 1 ? 'item' : 'items'} · ${new Date(r.createdAt).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  <em data-status="${r.status}" title="${escapeHtml(r.error)}">${RUN_STATUS[r.status] || r.status}</em></li>`).join('')}</ul>`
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
      ${renderHead(isNew ? 'New lens' : `Edit ${escapeHtml(draft.name)}`, isNew ? 'Say what you want to collect, in any language. AI turns it into precise instructions you can still change.' : '')}
      <form class="lc-scroll lc-form">
        ${field('What do you want to collect?', '', `<textarea rows="3" name="idea" maxlength="1200" placeholder="Example: the exact words creators use right before they disagree with someone">${escapeHtml(draft.idea || '')}</textarea>`)}
        <div class="lc-build">
          <button type="button" class="lens-btn${spec ? '' : ' is-primary'}" data-lc="compile" ${busy ? 'disabled' : ''}>${icon('sparkles')}${busy ? 'Writing instructions' : spec ? 'Rewrite with AI' : 'Build with AI'}</button>
          ${spec ? '' : '<button type="button" class="lc-link" data-lc="manual">Write it myself</button>'}
          <ai-used for="lenses"></ai-used>
        </div>
        ${
          spec
            ? `
          <div class="lc-pair">
            ${field('Name', '', `<input type="text" name="name" maxlength="24" value="${escapeHtml(draft.name || '')}" />`)}
            ${field('Length', '', `<select name="granularity">${Object.entries(GRANULARITIES).map(([value, label]) => `<option value="${value}" ${value === spec.granularity ? 'selected' : ''}>${label}</option>`).join('')}</select>`)}
          </div>
          <fieldset class="lc-colors"><legend>Colour</legend>${store.state.colors.map((c) => `<label style="--lens:${c}"><input type="radio" name="color" value="${c}" ${c === draft.color ? 'checked' : ''} aria-label="${c}" /><i></i></label>`).join('')}</fieldset>
          ${field('Description', '', `<input type="text" name="description" maxlength="120" value="${escapeHtml(draft.description || '')}" />`)}
          ${field('Goal', 'What counts as a match', `<textarea rows="3" name="goal" maxlength="600">${escapeHtml(spec.goal || '')}</textarea>`)}
          <div class="lc-pair">
            ${field('Include', 'One per line', `<textarea rows="4" name="include">${lines(spec.include)}</textarea>`)}
            ${field('Leave out', 'One per line', `<textarea rows="4" name="exclude">${lines(spec.exclude)}</textarea>`)}
          </div>
          ${field('Groups', 'Separated by commas', `<input type="text" name="kinds" value="${escapeHtml((spec.kinds || []).join(', '))}" />`)}
          ${isNew ? '' : '<p class="lc-note">Changing the length, goal, include, leave out or groups lets finished parts be read again. Name and colour do not.</p>'}`
            : ''
        }
      </form>
      <footer class="lc-foot">
        ${draft.origin === 'custom' ? '<button type="button" class="lc-link is-danger" data-lc="delete">Delete lens</button>' : draft.customized ? '<button type="button" class="lc-link" data-lc="delete">Restore original</button>' : ''}
        <p class="is-error" role="alert">${escapeHtml(error)}</p>
        <button type="button" class="lens-btn" data-lc="back">Cancel</button>
        ${spec ? `<button type="button" class="lens-btn is-primary" data-lc="save" ${busy ? 'disabled' : ''}>Save lens</button>` : ''}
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
      if (isCustom && !window.confirm(`Delete "${draft.name}" and everything it found in all lessons? This cannot be undone.`)) return;
      await store.removeLens(draft.id);
      selected.delete(draft.id);
      pane = 'extract';
    });

  const clearResults = (lensId) =>
    attempt(async () => {
      const lens = store.getLens(lensId);
      if (!window.confirm(`Clear everything "${lens.name}" found in this lesson? Extracting it again uses new AI requests.`)) return;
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

  window.FlaptapLensComposer = { open, close, edit, formatClock };
})();
