/* ==========================================================================
   AI ENGINES — STATUS AND INDICATOR (ai-engines/indicator.js)
   Loaded on every page. Knows which engine answers right now and shows it beside
   every AI action with <ai-used for="lenses">. The value of "for" is a feature
   group of ai-engines.settings.ts, because a feature can have an engine of its own.
   It is a link, never a control: the engine is changed on /ai-engines only.
   ========================================================================== */
(function (global) {
  'use strict';

  const CACHE_KEY = 'flaptap_ai_engine_status_v3';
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

  /** The newest request wins, so a change is never undone by an answer that was already on its way. */
  function fetchStatus() {
    const request = api('/status')
      .then((next) => {
        if (statusRequest === request) setStatus(next);
      })
      .catch(() => {});
    statusRequest = request;
    return request.then(() => status);
  }

  function setOverview(next) {
    overview = next;
    void fetchStatus();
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

  function engineLine(card) {
    if (card.state !== 'ready') return card.stateText;
    // The link's own name is already the title of the row; its provider is added when it says something else.
    return [card.provider === card.name ? '' : card.provider, modelText(card), effortText(card)].filter(Boolean).join(' · ');
  }

  async function setSpeed(speed) {
    if (!overview || overview.state.speed === speed) return overview;
    if (!requireSignIn('Sign in to change how the AI answers.')) return overview;
    const before = overview;
    overview = { ...overview, state: { ...overview.state, speed } };
    try {
      setOverview(await api('/state', { method: 'PUT', body: { speed } }));
    } catch (err) {
      overview = before;
      report(err);
    }
    return overview;
  }

  /* ---------- Indicator beside AI actions ---------- */

  /** The engine that answers for one feature group: its own, or the one that is active everywhere. */
  const statusFor = (group) => status?.routes?.[group] || status;

  class AiUsed extends HTMLElement {
    connectedCallback() {
      if (!this.link) {
        this.link = document.createElement('a');
        this.link.href = '/ai-engines';
        this.link.addEventListener('click', (e) => {
          e.stopPropagation();
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0 || !global.FlaptapRouter?.navigate) return;
          e.preventDefault();
          this.closest('dialog[open]')?.close();
          openPage();
        });
        this.append(this.link);
      }
      this.sync = () => this.draw(statusFor(this.getAttribute('for')));
      this.sync();
      listeners.add(this.sync);
      if (!status) void fetchStatus();
    }

    disconnectedCallback() {
      listeners.delete(this.sync);
    }

    draw(s) {
      const model = s && modelText(s);
      const effort = s && effortLabel(s.effort);
      const text = !s ? 'AI engine' : s.ready || model ? model || s.name : 'Choose an AI engine';
      this.link.innerHTML = `${engineIcon(s?.kind || 'api', 15)}<span><bdi>${esc(text)}</bdi>${effort ? `<small>${esc(effort)}</small>` : ''}</span>`;
      this.link.classList.toggle('is-off', Boolean(s && !s.ready));
      const title = s ? `AI used here: ${summary(s)}${s.ready ? '' : '. It is not ready'}. Open AI Engines to change it.` : 'Open AI Engines';
      this.link.title = title;
      this.link.setAttribute('aria-label', title);
    }
  }
  customElements.define('ai-used', AiUsed);

  /* ---------- Wiring ---------- */

  global.addEventListener('flaptap:antigravity-config-changed', () => void fetchStatus());
  global.addEventListener('flaptap:auth-changed', () => {
    overview = null;
    void fetchStatus();
  });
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
  });

  global.FlaptapAiEngines = {
    openPage,
    getStatus: () => status,
    /** Short name for "what is answering", for labels inside features. */
    label: () => (status && [modelText(status), effortLabel(status.effort)].filter(Boolean).join(' · ')) || status?.name || 'AI engine',
    /** The element to place beside an AI action, for markup built in scripts. */
    indicator: (group) => `<ai-used for="${esc(group)}"></ai-used>`,
    effortLabel,
    fetchStatus,
    // Shared with the page modules.
    kit: { api, esc, icon, engineIcon, effortLabel, effortText, modelText, engineLine, speedHtml, SPEEDS, toast, report, requireSignIn, loadOverview, setOverview, setSpeed, activate, getOverview: () => overview },
  };
})(window);
