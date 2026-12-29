/* ==========================================================================
   FLAPTAP LENSES — STORE
   Single source of truth for lens definitions, findings, explanations,
   finished ranges and view filters. Owns every /api/lenses request.
   ========================================================================== */

(function () {
  'use strict';

  const VIEW_KEY = 'flaptap_lens_view';
  const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  const REGISTERS = ['slang', 'casual', 'neutral', 'professional', 'academic'];
  const RECONNECT_MS = 1500;

  const listeners = new Set();
  const state = {
    lessonId: null,
    ready: false,
    lenses: [],
    colors: [],
    requestMs: { standard: 300000, thorough: 100000 },
    findings: [],
    cards: new Map(),
    coverage: new Map(),
    known: new Set(),
    runs: [],
    activeRun: null,
    view: loadView(),
  };
  let visibleCache = null;
  let streamAbort = null;

  const bridge = () => window.FlaptapStudioBridge;
  const language = () => bridge().getTranslationLanguage();
  const cardKey = (lensId, termKey) => `${lensId}|${termKey}`;

  function loadView() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(VIEW_KEY) || '{}') || {};
    } catch {}
    const known = (values, all) => (Array.isArray(values) ? values.filter((v) => all.includes(v)) : []);
    return {
      hiddenLenses: new Set(Array.isArray(saved.hiddenLenses) ? saved.hiddenLenses : []),
      levels: new Set(known(saved.levels, LEVELS)),
      registers: new Set(known(saved.registers, REGISTERS)),
      hideKnown: Boolean(saved.hideKnown),
    };
  }

  function saveView() {
    const { hiddenLenses, levels, registers, hideKnown } = state.view;
    try {
      localStorage.setItem(
        VIEW_KEY,
        JSON.stringify({ hiddenLenses: [...hiddenLenses], levels: [...levels], registers: [...registers], hideKnown }),
      );
    } catch {}
  }

  /** Reasons: library, findings, cards, view, run. */
  function emit(reason) {
    if (reason !== 'cards' && reason !== 'run') visibleCache = null;
    listeners.forEach((fn) => fn(reason));
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  const request = (method, path, body) =>
    bridge().apiFetch(`/api/lenses${path}`, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const lessonPath = () => `/lessons/${encodeURIComponent(state.lessonId)}`;

  /* ---- Lesson ---- */

  async function openLesson(lessonId) {
    if (!lessonId || lessonId === state.lessonId) return;
    streamAbort?.abort();
    Object.assign(state, {
      lessonId, ready: false, findings: [], cards: new Map(), coverage: new Map(), runs: [], activeRun: null,
    });
    emit('findings');
    const library = await request('GET', '');
    if (state.lessonId !== lessonId) return;
    applyLibrary(library);
    await refresh();
  }

  function applyLibrary({ lenses, colors, requestMs }) {
    state.lenses = lenses;
    if (colors) state.colors = colors;
    if (requestMs) state.requestMs = requestMs;
    emit('library');
  }

  async function refresh() {
    const lessonId = state.lessonId;
    const data = await request('GET', `${lessonPath()}?language=${encodeURIComponent(language())}`);
    if (state.lessonId !== lessonId) return;
    state.findings = data.findings.sort(byTime);
    state.cards = new Map(data.cards.map((c) => [cardKey(c.lensId, c.termKey), c]));
    state.coverage = new Map();
    data.coverage.forEach(({ lensId, startMs, endMs }) => {
      if (!state.coverage.has(lensId)) state.coverage.set(lensId, []);
      state.coverage.get(lensId).push({ startMs, endMs });
    });
    state.known = new Set(data.knownTerms);
    state.runs = data.runs;
    state.ready = true;
    const running = data.runs.find((r) => r.id === data.activeRunId) || null;
    if (running && state.activeRun?.id !== running.id) follow(running);
    else if (!running) state.activeRun = null;
    emit('findings');
    emit('run');
  }

  const byTime = (a, b) => a.startMs - b.startMs || b.endMs - a.endMs;

  /* ---- Runs ---- */

  async function startRun({ lensIds, startMs, endMs, depth }) {
    const { run } = await request('POST', `${lessonPath()}/runs`, { lensIds, startMs, endMs, depth, language: language() });
    if (!run) return null;
    lensIds.forEach((id) => state.view.hiddenLenses.delete(id));
    saveView();
    emit('view');
    follow(run);
    return run;
  }

  function cancelRun() {
    if (!state.activeRun) return Promise.resolve();
    return request('POST', `/runs/${encodeURIComponent(state.activeRun.id)}/cancel`);
  }

  /** Streams a run. The server keeps working without us, so a dropped stream only needs a refresh. */
  async function follow(run) {
    state.activeRun = run;
    emit('run');
    streamAbort?.abort();
    const abort = (streamAbort = new AbortController());
    let finished = null;
    try {
      const response = await fetch(`/api/lenses/runs/${encodeURIComponent(run.id)}/stream`, {
        headers: bridge().apiHeaders(),
        credentials: 'same-origin',
        signal: abort.signal,
      });
      if (response.ok) {
        for await (const event of readEvents(response.body)) {
          applyRunEvent(event);
          if (event.type === 'done') finished = event.run;
        }
      }
    } catch {
      if (abort.signal.aborted) return;
    }
    if (abort.signal.aborted) return;
    if (!finished) await new Promise((resolve) => setTimeout(resolve, RECONNECT_MS));
    if (abort.signal.aborted) return;
    state.activeRun = null;
    await refresh().catch(() => emit('run'));
    if (finished) announce(finished);
  }

  async function* readEvents(body) {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop();
      for (const part of parts) {
        if (part.startsWith('data: ')) yield JSON.parse(part.slice(6));
      }
    }
  }

  function applyRunEvent(event) {
    if (event.run) state.activeRun = event.run;
    if (event.type === 'findings') {
      const seen = new Set(state.findings.map((f) => f.id));
      state.findings = [...state.findings, ...event.findings.filter((f) => !seen.has(f.id))].sort(byTime);
      state.coverage.set(event.lensId, event.coverage);
      emit('findings');
    }
    if (event.type === 'cards') {
      event.cards.forEach((c) => state.cards.set(cardKey(c.lensId, c.termKey), c));
      emit('cards');
    }
    emit('run');
  }

  function announce(run) {
    const count = `${run.itemCount} ${run.itemCount === 1 ? 'mention' : 'mentions'}`;
    const messages = {
      completed: `Extraction finished: ${count} found.`,
      cancelled: `Extraction stopped. ${count} kept.`,
      partial: `Some parts were not finished. ${count} kept. ${friendlyError(run.error)}`,
      failed: `Extraction failed. ${friendlyError(run.error)}`,
    };
    bridge().showToast((messages[run.status] || messages.completed).trim());
  }

  function friendlyError(message) {
    const text = String(message || '');
    const hours = Number(/resets in (\d+)h/i.exec(text)?.[1]);
    if (/quota/i.test(text) && Number.isFinite(hours)) {
      const wait = hours >= 48 ? `${Math.round(hours / 24)} days` : hours >= 1 ? `${hours} hours` : 'under an hour';
      return `This AI engine’s limit is used up. It resets in ${wait}. You can switch to another engine now.`;
    }
    return text || 'Try again to finish the rest.';
  }

  /* ---- Explanations and terms ---- */

  const getCard = (finding) => state.cards.get(cardKey(finding.lensId, finding.termKey)) || null;

  async function loadCard(finding) {
    const { cards } = await request('POST', `${lessonPath()}/cards`, {
      lensId: finding.lensId, termKeys: [finding.termKey], language: language(),
    });
    cards.forEach((c) => state.cards.set(cardKey(c.lensId, c.termKey), c));
    emit('cards');
    return getCard(finding);
  }

  async function setKnown(termKey, known) {
    await request('POST', '/known', { termKey, known });
    state.known[known ? 'add' : 'delete'](termKey);
    emit('view');
  }

  async function removeFinding(finding) {
    await request('DELETE', `${lessonPath()}/findings/${encodeURIComponent(finding.id)}`);
    state.findings = state.findings.filter((f) => f.id !== finding.id);
    emit('findings');
  }

  async function clearLens(lensId) {
    await request('DELETE', `${lessonPath()}/lenses/${encodeURIComponent(lensId)}`);
    await refresh();
  }

  /* ---- Library ---- */

  const compileIdea = async (idea) => (await request('POST', '/compile', { idea })).draft;

  async function saveLens(draft, lensId) {
    const { lens } = lensId
      ? await request('PATCH', `/${encodeURIComponent(lensId)}`, draft)
      : await request('POST', '', draft);
    applyLibrary(await request('GET', ''));
    await refresh();
    return lens;
  }

  async function removeLens(lensId) {
    applyLibrary(await request('DELETE', `/${encodeURIComponent(lensId)}`));
    await refresh();
  }

  /* ---- View ---- */

  const getLens = (id) => state.lenses.find((l) => l.id === id) || null;

  /** `except` leaves one filter group out, to count what each of its options would show. */
  function passesFilters(finding, except = '') {
    const { levels, registers, hideKnown } = state.view;
    return (
      (except === 'levels' || !levels.size || levels.has(finding.cefr)) &&
      (except === 'registers' || !registers.size || registers.has(finding.register)) &&
      !(hideKnown && state.known.has(finding.termKey))
    );
  }

  /** An item is one term in one lens, however often it is said. Every number on screen counts items. */
  function groupItems(findings) {
    const items = new Map();
    findings.forEach((f) => {
      const key = cardKey(f.lensId, f.termKey);
      if (!items.has(key)) items.set(key, []);
      items.get(key).push(f);
    });
    return [...items.values()];
  }

  /** Findings that pass every filter, in time order. */
  function getVisible() {
    if (!visibleCache) {
      visibleCache = state.findings.filter(
        (f) => !state.view.hiddenLenses.has(f.lensId) && getLens(f.lensId) && passesFilters(f),
      );
    }
    return visibleCache;
  }

  function countsByLens() {
    const counts = new Map();
    const add = (findings, field) =>
      groupItems(findings).forEach(([{ lensId }]) => {
        if (!counts.has(lensId)) counts.set(lensId, { total: 0, shown: 0 });
        counts.get(lensId)[field] += 1;
      });
    add(state.findings, 'total');
    add(state.findings.filter((f) => passesFilters(f)), 'shown');
    return counts;
  }

  /** Items an option of one filter group would show, with the other filters applied. */
  function countOption(setName, field, value) {
    return groupItems(
      state.findings.filter(
        (f) => f[field] === value && !state.view.hiddenLenses.has(f.lensId) && getLens(f.lensId) && passesFilters(f, setName),
      ),
    ).length;
  }

  function updateView(change) {
    change(state.view);
    saveView();
    emit('view');
  }

  /** Toggles a value inside one of the view's sets. */
  function toggleView(setName, value) {
    updateView((view) => {
      const set = view[setName];
      if (!set.delete(value)) set.add(value);
    });
  }

  /** Milliseconds of a range this lens has not covered yet. */
  function uncoveredMs(lensId, startMs, endMs) {
    const done = (state.coverage.get(lensId) || []).reduce(
      (sum, c) => sum + Math.max(0, Math.min(c.endMs, endMs) - Math.max(c.startMs, startMs)),
      0,
    );
    return Math.max(0, endMs - startMs - done);
  }

  window.FlaptapLensStore = {
    LEVELS, REGISTERS, state, subscribe, openLesson, refresh, startRun, cancelRun, friendlyError,
    getCard, loadCard, setKnown, removeFinding, clearLens, compileIdea, saveLens, removeLens,
    getLens, getVisible, groupItems, countsByLens, countOption, updateView, toggleView, uncoveredMs,
  };
})();
