/* ==========================================================================
   AI ENGINES — PAGE (ai-engines/page.js)
   /ai-engines        what answers, how fast, backups, per-feature choices, log
   /ai-engines/:id    one engine's settings (Antigravity keeps its own panel)
   ========================================================================== */
(function (global) {
  'use strict';

  const kit = global.FlaptapAiEngines.kit;
  const { api, esc, icon, engineIcon, engineLine, effortLabel, report } = kit;

  let root = null;
  let overview = null;
  let runs = null;
  let catalog = null;
  let failure = '';
  let checking = false;
  let panel = null;
  let shown = null;

  const signedIn = () => Boolean(global.FlaptapWorkspace?.getUser?.());
  const byId = (id) => overview.engines.find((e) => e.id === id);

  /* ---------- Overview ---------- */

  function rowHtml(card) {
    const usable = card.state === 'ready' || card.state === 'checking';
    const failed = usable && card.lastError;
    const line = [failed ? 'Last request failed' : '', engineLine(card), card.detail].filter(Boolean).join(' · ');
    return `<li class="ae-row ${card.active ? 'is-active' : ''}">
      <button type="button" class="ae-row-main" ${usable ? `role="radio" aria-checked="${card.active}" data-use="${esc(card.id)}"` : `data-open="${esc(card.id)}"`}>
        <span class="ae-glyph">${engineIcon(card.kind, 20)}</span>
        <span class="ae-row-text"><strong>${esc(card.name)}</strong><small class="${usable && !failed ? '' : 'is-warn'}" ${failed ? `title="${esc(card.lastError)}"` : ''}>${esc(line)}</small></span>
        <span class="ae-row-mark">${card.active ? `${icon('check', 16)}In use` : usable ? 'Use' : 'Set up'}</span>
      </button>
      <button type="button" class="ae-icon-btn" data-open="${esc(card.id)}" aria-label="${esc(card.name)} settings" title="Settings">${icon('settings', 17)}</button>
    </li>`;
  }

  function listHtml(title, help, cards, empty = '') {
    return `<section class="ae-card"><h2>${title}</h2><p class="ae-note">${help}</p>
      ${cards.length ? `<ul class="ae-list" role="radiogroup" aria-label="${title}">${cards.map(rowHtml).join('')}</ul>` : empty}</section>`;
  }

  function backupsHtml() {
    const { fallback, activeEngineId } = overview.state;
    const rest = overview.engines.filter((e) => e.id !== activeEngineId && !fallback.includes(e.id));
    const items = fallback.map(byId).filter(Boolean);
    return `<section class="ae-card"><h2>Backups</h2>
      <p class="ae-note">If the engine in use fails before it starts answering, these take over in order. Backups use their own plan or balance.</p>
      ${items.length ? `<ol class="ae-list is-numbered">${items
        .map(
          (e, i) => `<li class="ae-row"><span class="ae-row-main"><span class="ae-glyph">${engineIcon(e.kind, 18)}</span>
            <span class="ae-row-text"><strong>${esc(e.name)}</strong><small class="${e.state === 'ready' || e.state === 'checking' ? '' : 'is-warn'}">${esc(engineLine(e))}</small></span></span>
            <button type="button" class="ae-icon-btn is-up" data-move="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move ${esc(e.name)} up" title="Move up">${icon('chevron-down', 16)}</button>
            <button type="button" class="ae-icon-btn" data-drop="${i}" aria-label="Remove ${esc(e.name)}" title="Remove">${icon('x', 16)}</button></li>`,
        )
        .join('')}</ol>` : ''}
      ${rest.length ? `<select class="ae-input" data-add-backup aria-label="Add a backup"><option value="">Add a backup</option>${rest.map((e) => `<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select>` : ''}
    </section>`;
  }

  function featuresHtml() {
    const { routes } = overview.state;
    return `<section class="ae-card"><h2>By feature</h2><p class="ae-note">Give a feature its own engine or speed. Everything else follows the engine in use.</p>
      ${overview.features
        .map((f) => {
          const route = routes[f.id] || {};
          return `<div class="ae-setting"><div class="ae-setting-text"><strong>${esc(f.label)}</strong><small>${esc(f.help)}</small></div>
            <div class="ae-pair"><select class="ae-input" data-route="${f.id}" data-part="engineId" aria-label="Engine for ${esc(f.label)}"><option value="">Engine in use</option>${overview.engines.map((e) => `<option value="${esc(e.id)}" ${route.engineId === e.id ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select>
            <select class="ae-input" data-route="${f.id}" data-part="speed" aria-label="Speed for ${esc(f.label)}"><option value="">Same speed</option>${kit.SPEEDS.map((s) => `<option value="${s.id}" ${route.speed === s.id ? 'selected' : ''}>${s.label}</option>`).join('')}</select></div></div>`;
        })
        .join('')}</section>`;
  }

  const RESULTS = { success: 'Answered', error: 'Failed', cancelled: 'Stopped' };

  function runsHtml() {
    if (!runs) return '';
    const body = runs
      .map((r) => {
        const count = (r.inputTokens || 0) + (r.outputTokens || 0);
        const spent = [`${(r.durationMs / 1000).toFixed(1)} s`, count ? `${count.toLocaleString('en-US')} tokens` : '', r.costUsd ? `$${r.costUsd.toFixed(4)}` : ''].filter(Boolean).join(' · ');
        const model = [r.model, r.requestedModel ? `asked for ${r.requestedModel}` : '', r.upstream ? `run by ${r.upstream}` : '', effortLabel(r.effort)].filter(Boolean).join(' · ');
        const notes = [r.fallbackFrom ? `Backup for ${r.fallbackFrom}` : '', r.adjustments || ''].filter(Boolean).join(' · ');
        return `<tr class="${r.status === 'error' ? 'is-bad' : ''}"><td title="${esc(r.feature)}">${esc(r.featureLabel)}</td><td>${esc(r.engineName)}<small>${esc(model)}</small>${notes ? `<small>${esc(notes)}</small>` : ''}</td>
          <td>${RESULTS[r.status] || esc(r.status)}<small ${r.errorMessage ? `class="ae-clamp" title="${esc(r.errorMessage)}"` : ''}>${esc(r.errorMessage || spent)}</small></td>
          <td class="is-num">${new Date(r.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td></tr>`;
      })
      .join('');
    return `<section class="ae-card"><h2>Recent requests</h2>
      ${runs.length ? `<div class="ae-table" tabindex="0" role="region" aria-label="Recent requests"><table><thead><tr><th>Feature</th><th>Engine</th><th>Result</th><th class="is-num">When</th></tr></thead><tbody>${body}</tbody></table></div>` : '<p class="ae-note">Requests appear here after an AI feature runs.</p>'}
    </section>`;
  }

  /** New providers appear here, and in "Add a link", without an update of Flaptap. */
  function catalogHtml() {
    if (!catalog?.providers) return '';
    const checked = catalog.syncedAt ? new Date(catalog.syncedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    const names = (kind) => catalog.changes.filter((c) => c.kind === kind).slice(0, 12).map((c) => c.name).join(', ');
    const added = names('added');
    const removed = names('removed');
    return `<section class="ae-card"><h2>Known providers</h2>
      <p class="ae-note">${catalog.providers} providers${checked ? `, checked ${esc(checked)}` : ''}. The list updates by itself.</p>
      ${added ? `<p class="ae-note">New: ${esc(added)}</p>` : ''}${removed ? `<p class="ae-note">Gone: ${esc(removed)}</p>` : ''}</section>`;
  }

  function renderOverview() {
    if (!overview) {
      root.innerHTML = `<div class="ae-page"><h1>AI Engines</h1>${failure
        ? `<div class="ae-callout is-error" role="alert">${icon('circle-alert', 16)}<p>${esc(failure)}</p><button type="button" class="ae-btn" data-act="retry">Try again</button></div>`
        : '<div class="ae-loading"><span class="ae-spin" aria-hidden="true"></span>Loading engines</div>'}</div>`;
      return;
    }
    const focus = document.activeElement?.closest?.('[data-use]')?.dataset.use;
    const agents = overview.engines.filter((e) => e.kind !== 'api');
    const links = overview.engines.filter((e) => e.kind === 'api');
    const speed = overview.state.speed;
    root.innerHTML = `<div class="ae-page">
      <header class="ae-head"><div><h1>AI Engines</h1><p>Pick what answers every AI request in Flaptap. It applies from the next request.</p></div>
        <div class="ae-head-actions"><button type="button" class="ae-btn" data-act="recheck" ${checking ? 'disabled' : ''}>${checking ? '<span class="ae-spin"></span>' : icon('refresh', 14)}Check again</button>
        <button type="button" class="ae-btn is-primary" data-act="add">${icon('plus', 14)}Add a link</button></div></header>
      <section class="ae-card ae-speed-card"><div class="ae-setting-text"><h2>Speed</h2><small>${kit.SPEEDS.find((s) => s.id === speed).help}</small></div>${kit.speedHtml(speed)}</section>
      ${agents.length ? listHtml('Agents', 'Programs on the computer that runs Flaptap. They use your own sign-in.', agents) : ''}
      ${listHtml('Links', 'Any AI provider, by its API address and key.', links, `<button type="button" class="ae-empty" data-act="add">${engineIcon('api', 20)}<span><strong>Add your first link</strong><small>Paste an address, a key or a code example from any provider.</small></span></button>`)}
      ${backupsHtml()}${featuresHtml()}${runsHtml()}${catalogHtml()}</div>`;
    if (focus) root.querySelector(`[data-use="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  }

  async function loadOverview(wait = false) {
    try {
      overview = await kit.loadOverview(wait);
      failure = '';
    } catch (err) {
      failure = err.message;
    }
    if (shown === '') renderOverview();
    if (overview && !wait && overview.engines.some((e) => e.state === 'checking')) await loadOverview(true);
  }

  async function loadRuns() {
    if (!signedIn()) {
      runs = null;
      return;
    }
    const [log, sync] = await Promise.all([api('/runs?limit=20').catch(() => ({ runs: null })), api('/sync').catch(() => null)]);
    runs = log.runs;
    catalog = sync;
    if (shown === '') renderOverview();
  }

  /** Saves a change to backups or features. The screen follows at once and goes back if it is refused. */
  async function patchState(patch, message) {
    if (!kit.requireSignIn(message)) {
      renderOverview();
      return;
    }
    const before = overview;
    overview = { ...overview, state: { ...overview.state, ...patch } };
    renderOverview();
    try {
      overview = kit.setOverview(await api('/state', { method: 'PUT', body: patch }));
    } catch (err) {
      overview = before;
      report(err, message);
    }
    renderOverview();
  }

  async function use(id) {
    if (byId(id)?.active || !kit.requireSignIn('Sign in to choose an AI engine.')) return;
    const before = overview;
    overview = { ...overview, engines: overview.engines.map((e) => ({ ...e, active: e.id === id })) };
    renderOverview();
    try {
      overview = await kit.activate(id);
    } catch (err) {
      overview = before;
      report(err);
    }
    renderOverview();
  }

  function addLink() {
    if (!kit.requireSignIn('Sign in to add a link.')) return;
    global.FlaptapAiLinkSheet.open({
      onSaved: (saved, used) => {
        overview = kit.setOverview(saved);
        kit.toast(used ? 'Link saved. It answers from now on.' : 'Link saved.');
        if (shown === '') renderOverview();
      },
    });
  }

  function onClick(e) {
    const el = e.target.closest('[data-use], [data-open], [data-move], [data-drop], [data-act], [data-ae-speed]');
    if (!el || shown !== '') return;
    const { use: useId, open, move, drop, act, aeSpeed } = el.dataset;
    if (useId) void use(useId);
    else if (open) global.FlaptapAiEngines.openPage(open);
    else if (aeSpeed) void patchState({ speed: aeSpeed }, 'Sign in to change how the AI answers.');
    else if (move !== undefined || drop !== undefined) {
      const list = [...overview.state.fallback];
      const [item] = list.splice(Number(move ?? drop), 1);
      if (move !== undefined) list.splice(Number(move) - 1, 0, item);
      void patchState({ fallback: list }, 'Sign in to choose backups.');
    } else if (act === 'add') addLink();
    else if (act === 'retry') void loadOverview();
    else if (act === 'recheck') {
      checking = true;
      renderOverview();
      api('/recheck', { method: 'POST' })
        .then((next) => (overview = kit.setOverview(next)))
        .catch((err) => report(err, 'Sign in to check the engines.'))
        .finally(() => {
          checking = false;
          renderOverview();
        });
    }
  }

  function onChange(e) {
    if (shown !== '') return;
    if (e.target.matches('[data-add-backup]') && e.target.value) {
      void patchState({ fallback: [...overview.state.fallback, e.target.value] }, 'Sign in to choose backups.');
    }
    const { route, part } = e.target.dataset;
    if (route) {
      const next = { engineId: '', speed: '', ...overview.state.routes[route], [part]: e.target.value };
      void patchState({ routes: { ...overview.state.routes, [route]: next } }, 'Sign in to set engines by feature.');
    }
  }

  function onKey(e) {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key) || !e.target.matches?.('[data-use]')) return;
    const rows = [...root.querySelectorAll('[data-use]')];
    e.preventDefault();
    rows[(rows.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length].focus();
  }

  /* ---------- One engine ---------- */

  function showEngine(id) {
    root.innerHTML = `<div class="ae-page is-engine"><a class="ae-back" href="/ai-engines" data-route-section="ai-engines">${icon('arrow-left', 15)}All engines</a><div class="ae-engine"></div></div>`;
    const host = root.querySelector('.ae-engine');
    if (id === 'antigravity') {
      host.innerHTML = '<div id="antigravity-root"></div>';
      global.FlaptapAntigravityPage?.mount?.();
      return;
    }
    const start = () => {
      if (shown !== id) return;
      panel = global.FlaptapAiEnginePanel.create({
        root: host,
        engineId: id,
        onChanged: () => void kit.loadOverview().then((next) => (overview = next), () => {}),
        onDeleted: () => global.FlaptapAiEngines.openPage(),
      });
    };
    if (kit.getOverview()) start();
    else kit.loadOverview().then((next) => (overview = next)).catch(() => {}).finally(start);
  }

  /* ---------- Entry ---------- */

  function init(route) {
    root = document.getElementById('ai-engines-root');
    if (!root) return;
    if (!root.dataset.bound) {
      root.dataset.bound = '1';
      root.addEventListener('click', onClick);
      root.addEventListener('change', onChange);
      root.addEventListener('keydown', onKey);
    }
    panel?.destroy();
    panel = null;
    shown = route?.noteId || '';
    if (shown) {
      showEngine(shown);
      return;
    }
    overview = kit.getOverview() || overview;
    renderOverview();
    void loadOverview();
    void loadRuns();
    if (route?.searchParams?.get('add') === '1') {
      global.FlaptapRouter?.updateSubroute?.('ai-engines', { replace: true });
      addLink();
    }
  }

  global.addEventListener('flaptap:auth-changed', () => {
    overview = null;
    runs = null;
    const route = global.FlaptapRouter.getCurrentRoute();
    if (global.FlaptapShell.isOpen('ai-engines')) init(route);
  });

  // A switch made from the popover while this page is open.
  global.addEventListener('flaptap:ai-engine-changed', () => {
    const next = kit.getOverview();
    if (!next || next === overview || shown !== '' || !root) return;
    overview = next;
    renderOverview();
  });

  global.FlaptapAiEnginesPage = { init };
})(window);
