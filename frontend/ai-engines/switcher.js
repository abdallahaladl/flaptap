/* ==========================================================================
   AI ENGINES — STATUS, BADGE AND QUICK SWITCHER (ai-engines/switcher.js)
   Loaded on every page. Knows which engine answers right now, shows it on small
   badges, and opens the one-click switcher. Everything else is on /ai-engines.
   ========================================================================== */
(function (global) {
  'use strict';

  const CACHE_KEY = 'flaptap_ai_engine_status_v2';
  const SPEEDS = [
    { id: 'fast', label: 'Fast', help: 'Quick answers with little thinking.' },
    { id: 'balanced', label: 'Balanced', help: 'Some thinking, still quick.' },
    { id: 'deep', label: 'Deep', help: 'Thinks longer for better answers.' },
    { id: 'custom', label: 'Custom', help: 'Uses the exact effort you set on each engine.' },
  ];
  const ICONS = {
    antigravity: 'engine-antigravity',
    'claude-code': 'engine-claude-code',
    codex: 'engine-codex',
    opencode: 'engine-opencode',
    api: 'engine-link',
  };

  let status = null;
  let overview = null;
  let statusRequest = null;
  const listeners = new Set();
  try {
    status = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
  } catch {}

  const esc = global.FlaptapUtils.escapeHtml;
  const icon = (name, size = 16, className = '') => global.FlaptapIcon?.(name, { size, className }) || '';
  const engineIcon = (kind, size) => icon(ICONS[kind] || ICONS.api, size);

  /* Names are shown exactly as the provider writes them, so they can be checked against its documentation. */

  /** One effort value: the provider's own word, a number of thinking tokens, or plain on and off. */
  function effortLabel(effort) {
    if (!effort) return '';
    if (/^\d+$/.test(effort)) return `${Number(effort).toLocaleString('en-US')} thinking tokens`;
    return effort === 'on' || effort === 'off' ? `thinking ${effort}` : `effort ${effort}`;
  }

  /** The effort an engine sends, or who decides when it sends none. */
  function effortText(s) {
    if (s.effort) return effortLabel(s.effort);
    if (s.effortSource === 'fixed') return 'no effort setting';
    if (s.effortSource === 'default') return `effort: provider default${s.defaultEffort ? ` (${s.defaultEffort})` : ''}`;
    return s.model || s.answersAs ? 'effort: provider default' : '';
  }

  /** The exact model. An alias or a program's own choice shows what really answered last. */
  const modelText = (s) => s.answersAs || s.model || s.modelLabel || '';

  /* ---------- Requests ---------- */

  async function api(path, options = {}) {
    const res = await fetch(`/api/ai-engines${path}`, {
      credentials: 'same-origin',
      method: options.method || 'GET',
      signal: options.signal,
      headers: options.body ? { 'Content-Type': 'application/json' } : {},
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const message = Array.isArray(data?.message) ? data.message[0] : data?.message;
      const err = new Error(message || `Request failed (${res.status}).`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function toast(message, isError = false) {
    if (typeof global.showWorkspaceToast === 'function') {
      global.showWorkspaceToast(message, isError);
      return;
    }
    const box = document.getElementById('workspace-toast') || document.getElementById('studio-toast');
    if (!box) return;
    box.textContent = message;
    box.classList.toggle('is-error', isError);
    box.classList.add('show');
    setTimeout(() => box.classList.remove('show'), 3200);
  }

  /** Opens the sign-in gate and returns false when nobody is signed in. */
  function requireSignIn(message) {
    const workspace = global.FlaptapWorkspace;
    if (workspace?.getUser?.()) return true;
    if (workspace?.requireAuthBeforeAction) {
      return workspace.requireAuthBeforeAction({ type: 'section', section: 'ai-engines' }, message);
    }
    return true;
  }

  function report(err, message) {
    if (err?.status === 401) {
      if (!global.FlaptapWorkspace?.requireAuthBeforeAction) {
        const next = `${global.location.pathname}${global.location.search}`;
        global.location.assign(`/?auth=required&next=${encodeURIComponent(next)}`);
        return;
      }
      global.FlaptapWorkspace.requireAuthBeforeAction({ type: 'section', section: 'ai-engines' }, message || 'Sign in to choose an AI engine.');
      return;
    }
    toast(err?.message || 'Something went wrong. Try again.', true);
  }

  /* ---------- Status ---------- */

  function setStatus(next) {
    if (!next?.engineId) return;
    status = next;
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(next));
    } catch {}
    announce();
  }

  function announce() {
    const model = document.getElementById('sidebar-ai-engine-model');
    const dot = document.getElementById('sidebar-ai-engine-dot');
    if (model && status) model.textContent = [modelText(status), underModel(status)].filter(Boolean).join('\n');
    if (dot && status) {
      dot.classList.toggle('is-online', Boolean(status.ready));
      dot.classList.toggle('is-offline', !status.ready);
    }
    for (const fn of listeners) fn(status);
    global.dispatchEvent(new CustomEvent('flaptap:ai-engine-changed', { detail: status }));
  }

  const underModel = (s) => [s.provider || s.name, effortText(s)].filter(Boolean).join(' · ');
  const summary = (s) => [s.provider || s.name, modelText(s), effortText(s), ...(s.config || [])].filter(Boolean).join(' · ');

  function fetchStatus() {
    statusRequest =
      statusRequest ||
      api('/status')
        .then(setStatus)
        .catch(() => {})
        .finally(() => {
          statusRequest = null;
        });
    return statusRequest.then(() => status);
  }

  function setOverview(next) {
    overview = next;
    const active = next.engines.find((e) => e.active);
    if (active) {
      setStatus({
        engineId: active.id, kind: active.kind, name: active.name, speed: next.state.speed,
        ready: active.state === 'ready' && !active.lastError,
        provider: active.provider, model: active.model, modelLabel: active.modelLabel, answersAs: active.answersAs,
        effort: active.effort, effortSource: active.effortSource, defaultEffort: active.defaultEffort, config: active.config, issue: active.issue,
      });
    }
    return next;
  }

  async function loadOverview(wait = false) {
    return setOverview(await api(wait ? '/?wait=1' : '/'));
  }

  async function activate(engineId, speed) {
    const next = setOverview(await api('/activate', { method: 'POST', body: { engineId, speed } }));
    const active = next.engines.find((e) => e.active);
    if (active) toast(`${active.name} answers from now on.`);
    return next;
  }

  /* ---------- Going to the page ---------- */

  function openPage(engineId = '', options = {}) {
    closeSwitcher();
    const query = options.add ? { add: '1' } : undefined;
    if (global.FlaptapRouter?.navigate) {
      global.FlaptapRouter.navigate('ai-engines', { noteId: engineId, extraQuery: query });
      return;
    }
    global.location.assign(`/ai-engines${engineId ? `/${encodeURIComponent(engineId)}` : ''}${query ? '?add=1' : ''}`);
  }

  /* ---------- Speed control, shared with the page ---------- */

  function speedHtml(current) {
    return `<div class="ae-speed" role="radiogroup" aria-label="Speed">${SPEEDS.map(
      (s) =>
        `<button type="button" role="radio" aria-checked="${s.id === current}" data-ae-speed="${s.id}" title="${esc(s.help)}">${s.label}</button>`,
    ).join('')}</div>`;
  }

  /* ---------- Switcher ---------- */

  let popover = null;
  let anchor = null;
  let busy = '';

  function engineLine(card) {
    if (card.state !== 'ready') return card.stateText;
    // The link's own name is already the title of the row; its provider is added when it says something else.
    return [card.provider === card.name ? '' : card.provider, modelText(card), effortText(card)].filter(Boolean).join(' · ');
  }

  function switcherHtml() {
    if (!overview) return '<div class="ae-pop-loading"><span class="ae-spin" aria-hidden="true"></span>Loading engines</div>';
    const rows = overview.engines
      .map((card) => {
        const usable = card.state === 'ready' || card.state === 'checking';
        return `<button type="button" class="ae-pop-row" role="radio" aria-checked="${card.active}" data-ae-pick="${esc(card.id)}" ${busy ? 'disabled' : ''}>
          <span class="ae-glyph">${engineIcon(card.kind, 18)}</span>
          <span class="ae-pop-text"><strong>${esc(card.name)}</strong><small class="${usable && !card.lastError ? '' : 'is-warn'}">${esc(usable && card.lastError ? `Last request failed · ${engineLine(card)}` : engineLine(card))}</small></span>
          <span class="ae-pop-mark">${busy === card.id ? '<span class="ae-spin"></span>' : card.active ? icon('check', 16) : usable ? '' : icon('chevron-right', 14)}</span>
        </button>`;
      })
      .join('');
    return `<div class="ae-pop-list" role="radiogroup" aria-label="AI engine">${rows}</div>
      <div class="ae-pop-speed"><span>Speed</span>${speedHtml(overview.state.speed)}</div>
      <div class="ae-pop-foot">
        <button type="button" class="ae-btn is-quiet" data-ae-act="add">${icon('plus', 14)}Add a link</button>
        <button type="button" class="ae-btn is-quiet" data-ae-act="all">All settings</button>
      </div>`;
  }

  function drawSwitcher() {
    if (!popover) return;
    const focused = popover.contains(document.activeElement) ? document.activeElement?.dataset : null;
    popover.innerHTML = switcherHtml();
    if (focused?.aePick) popover.querySelector(`[data-ae-pick="${CSS.escape(focused.aePick)}"]`)?.focus({ preventScroll: true });
    if (focused?.aeSpeed) popover.querySelector(`[data-ae-speed="${focused.aeSpeed}"]`)?.focus({ preventScroll: true });
    place();
  }

  function place() {
    if (!popover) return;
    popover.style.cssText = '';
    if (!anchor?.isConnected || global.innerWidth <= 560) {
      popover.classList.add('is-sheet');
      return;
    }
    popover.classList.remove('is-sheet');
    const gap = 8;
    const at = anchor.getBoundingClientRect();
    const box = popover.getBoundingClientRect();
    const above = at.top - gap;
    const below = global.innerHeight - at.bottom - gap;
    const goUp = below < box.height && above > below;
    popover.style.maxHeight = `${Math.max(220, (goUp ? above : below) - gap)}px`;
    const height = Math.min(box.height, (goUp ? above : below) - gap);
    const rtl = document.documentElement.dir === 'rtl';
    const left = rtl ? at.right - box.width : at.left;
    popover.style.left = `${Math.round(Math.min(global.innerWidth - box.width - gap, Math.max(gap, left)))}px`;
    popover.style.top = `${Math.round(goUp ? at.top - gap - height : at.bottom + gap)}px`;
  }

  function closeSwitcher(returnFocus = false) {
    if (!popover) return;
    popover.remove();
    popover = null;
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKey, true);
    global.removeEventListener('resize', place);
    anchor?.setAttribute('aria-expanded', 'false');
    if (returnFocus && anchor?.isConnected) anchor.focus({ preventScroll: true });
    anchor = null;
  }

  function onOutside(e) {
    if (popover?.contains(e.target) || anchor?.contains(e.target)) return;
    closeSwitcher();
  }

  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeSwitcher(true);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || !popover?.contains(document.activeElement)) return;
    const rows = [...popover.querySelectorAll('[data-ae-pick]')];
    if (rows.length === 0) return;
    e.preventDefault();
    const at = rows.indexOf(document.activeElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : (at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
    rows[next].focus();
  }

  async function pick(id) {
    const card = overview?.engines.find((e) => e.id === id);
    if (!card || busy) return;
    if (card.state !== 'ready' && card.state !== 'checking') {
      openPage(id);
      return;
    }
    if (card.active) {
      closeSwitcher(true);
      return;
    }
    if (!requireSignIn('Sign in to choose an AI engine.')) {
      closeSwitcher();
      return;
    }
    busy = id;
    drawSwitcher();
    try {
      await activate(id);
      busy = '';
      closeSwitcher(true);
    } catch (err) {
      busy = '';
      drawSwitcher();
      report(err);
    }
  }

  async function setSpeed(speed) {
    if (!overview || overview.state.speed === speed) return overview;
    if (!requireSignIn('Sign in to change how the AI answers.')) return overview;
    const before = overview;
    overview = { ...overview, state: { ...overview.state, speed } };
    drawSwitcher();
    try {
      setOverview(await api('/state', { method: 'PUT', body: { speed } }));
    } catch (err) {
      overview = before;
      report(err);
    }
    drawSwitcher();
    return overview;
  }

  function openSwitcher(from) {
    if (popover) {
      const same = anchor === from;
      closeSwitcher();
      if (same) return;
    }
    anchor = from || null;
    anchor?.setAttribute('aria-haspopup', 'dialog');
    anchor?.setAttribute('aria-expanded', 'true');
    popover = document.createElement('div');
    popover.className = 'ae-pop';
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', 'Choose an AI engine');
    popover.addEventListener('click', (e) => {
      const target = e.target.closest('[data-ae-pick], [data-ae-speed], [data-ae-act]');
      if (!target) return;
      e.stopPropagation();
      if (target.dataset.aePick) void pick(target.dataset.aePick);
      else if (target.dataset.aeSpeed) void setSpeed(target.dataset.aeSpeed);
      else openPage('', { add: target.dataset.aeAct === 'add' });
    });
    document.body.appendChild(popover);
    drawSwitcher();
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey, true);
    global.addEventListener('resize', place);
    const focusCurrent = () => (popover?.querySelector('[data-ae-pick][aria-checked="true"]') || popover?.querySelector('[data-ae-pick]'))?.focus({ preventScroll: true });
    focusCurrent();
    loadOverview()
      .then(async () => {
        drawSwitcher();
        focusCurrent();
        // The first look can still be checking the installed programs.
        if (overview.engines.some((e) => e.state === 'checking')) {
          await loadOverview(true);
          drawSwitcher();
        }
      })
      .catch((err) => {
        if (!popover) return;
        closeSwitcher();
        report(err);
      });
  }

  /* ---------- Badge used inside features ---------- */

  function mount(container, options = {}) {
    if (!container) return null;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ae-badge';
    const sync = (s) => {
      button.innerHTML = `${engineIcon(s?.kind || 'antigravity', 15)}<span class="ae-badge-text"><bdi>${esc((s && modelText(s)) || 'AI engine')}</bdi>${s ? `<small>${esc(underModel(s))}</small>` : ''}</span>${icon('chevron-down', 12)}`;
      button.classList.toggle('is-icon-only', Boolean(options.iconOnly));
      const text = s ? `AI engine: ${summary(s)}. Change` : 'Choose an AI engine';
      button.title = text;
      button.setAttribute('aria-label', text);
    };
    button.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openSwitcher(button);
    });
    container.replaceChildren(button);
    sync(status);
    listeners.add(sync);
    if (!status) setTimeout(fetchStatus, 120);
    return {
      refresh: fetchStatus,
      destroy: () => {
        listeners.delete(sync);
        container.replaceChildren();
      },
    };
  }

  /* ---------- Wiring ---------- */

  global.addEventListener('flaptap:antigravity-config-changed', () => void fetchStatus());
  global.addEventListener('flaptap:auth-changed', () => {
    overview = null;
    void fetchStatus();
  });
  global.addEventListener('popstate', () => closeSwitcher());
  global.addEventListener('storage', (e) => {
    if (e.key !== CACHE_KEY || !e.newValue) return;
    try {
      status = JSON.parse(e.newValue);
      announce();
    } catch {}
  });

  document.addEventListener('DOMContentLoaded', () => {
    announce();
    setTimeout(fetchStatus, 300);
    // A plain click on the sidebar entry switches in place; the page is one more click, or Cmd-click.
    document.getElementById('sidebar-ai-engine-link')?.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      openSwitcher(e.currentTarget);
    });
  });

  global.FlaptapAiEngines = {
    mount,
    openSwitcher,
    openPage,
    getStatus: () => status,
    /** Short name for "what is answering", for labels inside features. */
    label: () => (status && [modelText(status), effortLabel(status.effort)].filter(Boolean).join(' · ')) || status?.name || 'AI engine',
    /** Provider, exact model, effort and other settings in one line. */
    describe: () => (status ? summary(status) : ''),
    effortLabel,
    fetchStatus,
    // Shared with the page modules.
    kit: { api, esc, icon, engineIcon, effortLabel, effortText, modelText, engineLine, speedHtml, SPEEDS, toast, report, requireSignIn, loadOverview, setOverview, setSpeed, activate, getOverview: () => overview },
  };
})(window);
