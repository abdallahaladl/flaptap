/* ==========================================================================
   FLAPTAP GOOGLE ANTIGRAVITY CONTROL CENTER (/antigravity)
   Single unified interface to inspect, configure, sync, and test Antigravity.
   All AI features across Flaptap obey this centralized configuration.
   ========================================================================== */

(function (global) {
  'use strict';

  const EFFORT_LABELS = {
    low: 'Low',
    medium: 'Medium',
    high: 'High',
    xhigh: 'Extra',
    max: 'Max',
  };

  const state = {
    mounted: false,
    loading: false,
    saving: false,
    testing: false,
    updating: false,
    filter: 'all',
    status: null,
    config: null,
    draft: null,
    catalog: null,
    ecosystem: null,
    runs: [],
    testPrompt: '',
    testResult: null,
    lastError: '',
  };

  function el(id) {
    return document.getElementById(id);
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function apiHeaders(extra = {}) {
    const headers = { 'Content-Type': 'application/json', ...extra };
    const token = localStorage.getItem('flaptap_auth_token');
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  }

  async function apiJson(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      ...options,
      headers: apiHeaders(options.headers || {}),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(payload?.message || payload?.error || `Request failed (${res.status})`);
      err.status = res.status;
      err.code = payload?.code;
      throw err;
    }
    return payload;
  }

  function isSignedIn() {
    return Boolean(global.FlaptapWorkspace?.getUser?.());
  }

  function notifyToast(msg, isError = false) {
    if (typeof global.showWorkspaceToast === 'function') {
      global.showWorkspaceToast(msg, isError);
      return;
    }
    const toast = el('workspace-toast');
    if (toast) {
      toast.textContent = msg;
      toast.classList.toggle('is-error', Boolean(isError));
      toast.classList.add('show');
      setTimeout(() => toast.classList.remove('show'), 2800);
    }
  }

  function requireSignInPrompt(actionLabel) {
    if (typeof global.FlaptapWorkspace?.requireAuthBeforeAction === 'function') {
      global.FlaptapWorkspace.requireAuthBeforeAction(
        { type: 'section', section: 'antigravity' },
        actionLabel || 'Please sign in to modify Google Antigravity settings.',
      );
    } else {
      notifyToast('Please sign in to modify Google Antigravity settings.', true);
    }
  }

  async function loadAll(forceRefresh = false) {
    state.loading = true;
    state.lastError = '';
    render();

    try {
      const qs = forceRefresh ? '?refresh=1' : '';
      const [status, catalog] = await Promise.all([
        apiJson('/api/antigravity/status'),
        apiJson(`/api/antigravity/catalog${qs}`),
      ]);
      state.status = status;
      state.catalog = catalog;

      if (isSignedIn()) {
        const [cfgRes, ecoRes, runsRes] = await Promise.all([
          apiJson('/api/antigravity/config'),
          apiJson(`/api/antigravity/ecosystem${qs}`).catch(() => null),
          apiJson('/api/antigravity/runs?limit=20').catch(() => ({ runs: [] })),
        ]);
        state.config = cfgRes.config;
        state.draft = structuredClone(cfgRes.config);
        if (ecoRes) state.ecosystem = ecoRes;
        state.runs = Array.isArray(runsRes?.runs) ? runsRes.runs : [];
      } else {
        state.config = buildFallbackDraftFromStatus(status);
        state.draft = structuredClone(state.config);
        state.ecosystem = null;
        state.runs = [];
      }
    } catch (err) {
      state.lastError = err?.message || 'Could not load Google Antigravity status.';
    } finally {
      state.loading = false;
      render();
    }
  }

  function buildFallbackDraftFromStatus(status) {
    return {
      model: status?.activeModel || 'gemini-4-neon-high',
      effort: status?.activeEffort || 'high',
      agent: status?.activeAgent || '',
      mode: status?.activeMode || '',
      toolPermission: status?.toolPermission || 'strict',
      sandbox: Boolean(status?.sandbox),
      disableSlashCommands: true,
      useG1Credits: Boolean(status?.useG1Credits),
      verbosity: 'low',
      printTimeoutSec: 120,
      systemInstructions: '',
      syncCliSettings: true,
      extraSettings: {},
    };
  }

  function findFamilyForSlug(slug) {
    const families = state.catalog?.families || [];
    return (
      families.find((f) => f.variants.some((v) => v.slug === slug)) ||
      families.find((f) => f.id === slug) ||
      families[0] ||
      null
    );
  }

  function selectModelFamily(familyId) {
    const families = state.catalog?.families || [];
    const family = families.find((f) => f.id === familyId);
    if (!family || !state.draft) return;
    if (family.category === 'orchestrator') {
      state.draft.model = family.defaultSlug;
      state.draft.effort = '';
    } else {
      const preferred =
        family.variants.find((v) => v.effort === state.draft.effort) ||
        family.variants.find((v) => v.effort === 'medium') ||
        family.variants[0];
      state.draft.model = preferred ? preferred.slug : family.defaultSlug;
      state.draft.effort = preferred ? preferred.effort : '';
    }
    render();
  }

  function selectVariantSlug(slug, effort) {
    if (!state.draft) return;
    state.draft.model = slug;
    state.draft.effort = effort || '';
    render();
  }

  async function saveConfig() {
    if (!isSignedIn()) {
      requireSignInPrompt('Save Antigravity configuration');
      return;
    }
    if (!state.draft) return;
    state.saving = true;
    render();
    try {
      const res = await apiJson('/api/antigravity/config', {
        method: 'PUT',
        body: JSON.stringify(state.draft),
      });
      state.config = res.config;
      state.draft = structuredClone(res.config);
      const nextStatus = await apiJson('/api/antigravity/status').catch(() => state.status);
      state.status = nextStatus;
      global.dispatchEvent(
        new CustomEvent('flaptap:antigravity-config-changed', { detail: nextStatus }),
      );
      notifyToast('Google Antigravity configuration saved.');
    } catch (err) {
      if (err.status === 401) {
        requireSignInPrompt('Save Antigravity configuration');
      } else {
        notifyToast(err.message || 'Could not save configuration.', true);
      }
    } finally {
      state.saving = false;
      render();
    }
  }

  async function resetConfig() {
    if (!isSignedIn()) {
      requireSignInPrompt('Reset Antigravity configuration');
      return;
    }
    state.saving = true;
    render();
    try {
      const res = await apiJson('/api/antigravity/config/reset', { method: 'POST' });
      state.config = res.config;
      state.draft = structuredClone(res.config);
      const nextStatus = await apiJson('/api/antigravity/status').catch(() => state.status);
      state.status = nextStatus;
      global.dispatchEvent(
        new CustomEvent('flaptap:antigravity-config-changed', { detail: nextStatus }),
      );
      notifyToast('Reset Antigravity configuration to defaults.');
    } catch (err) {
      notifyToast(err.message || 'Could not reset configuration.', true);
    } finally {
      state.saving = false;
      render();
    }
  }

  async function runSmokeTest(customPrompt) {
    if (!isSignedIn()) {
      requireSignInPrompt('Run live Antigravity test');
      return;
    }
    const promptToRun = typeof customPrompt === 'string' ? customPrompt : state.testPrompt;
    state.testing = true;
    state.testResult = null;
    render();
    try {
      const res = await apiJson('/api/antigravity/test', {
        method: 'POST',
        body: JSON.stringify({ prompt: String(promptToRun || '').trim() || undefined }),
      });
      state.testResult = res;
      const runsRes = await apiJson('/api/antigravity/runs?limit=20').catch(() => null);
      if (runsRes?.runs) state.runs = runsRes.runs;
      notifyToast(`Antigravity responded in ${res.durationMs}ms.`);
    } catch (err) {
      state.testResult = { ok: false, error: err.message || 'Test failed.' };
      notifyToast(err.message || 'Live test failed.', true);
    } finally {
      state.testing = false;
      render();
    }
  }

  async function updateCli() {
    if (!isSignedIn()) {
      requireSignInPrompt('Update Antigravity CLI');
      return;
    }
    state.updating = true;
    render();
    try {
      const res = await apiJson('/api/antigravity/update', { method: 'POST' });
      if (res.catalog) state.catalog = res.catalog;
      state.status = await apiJson('/api/antigravity/status').catch(() => state.status);
      notifyToast(res.output || 'Google Antigravity CLI checked for updates.');
    } catch (err) {
      notifyToast(err.message || 'Update check failed.', true);
    } finally {
      state.updating = false;
      render();
    }
  }

  async function toggleEcosystemItem(kind, name, enabled) {
    if (!isSignedIn()) {
      requireSignInPrompt(`Toggle ${kind}`);
      return;
    }
    try {
      const endpoint = kind === 'mcp' ? '/api/antigravity/mcp/toggle' : '/api/antigravity/plugins/toggle';
      const res = await apiJson(endpoint, {
        method: 'POST',
        body: JSON.stringify({ name, enabled }),
      });
      if (res.ecosystem) state.ecosystem = res.ecosystem;
      notifyToast(`${name} ${enabled ? 'enabled' : 'disabled'}.`);
      render();
    } catch (err) {
      notifyToast(err.message || `Could not update ${name}.`, true);
    }
  }

  function render() {
    const root = el('antigravity-root');
    if (!root) return;

    const status = state.status || {};
    const catalog = state.catalog || {};
    const draft = state.draft || buildFallbackDraftFromStatus(status);
    const families = Array.isArray(catalog.families) ? catalog.families : [];
    const activeFamily = findFamilyForSlug(draft.model);
    const filteredFamilies = families.filter((f) => {
      if (state.filter === 'reasoning') return f.category === 'reasoning';
      if (state.filter === 'orchestrator') return f.category === 'orchestrator';
      return true;
    });

    const signedIn = isSignedIn();
    const quota = Array.isArray(catalog.quota) ? catalog.quota : [];
    const agents = Array.isArray(catalog.agents) ? catalog.agents : [];
    const schemaFields = Array.isArray(catalog.schemaFields) ? catalog.schemaFields : [];
    const mcpServers = Array.isArray(state.ecosystem?.mcpServers) ? state.ecosystem.mcpServers : [];
    const plugins = Array.isArray(state.ecosystem?.plugins) ? state.ecosystem.plugins : [];

    root.innerHTML = `
      <div class="ag-page">
        <!-- Hero Status & Live Quota Card -->
        <section class="ag-hero-card">
          <div class="ag-hero-top">
            <div>
              <div class="ag-kicker-row">
                <span class="ag-sidebar-status-dot ${status.cliAvailable ? 'is-online' : 'is-offline'}"></span>
                <span>Google Antigravity Control Center</span>
              </div>
              <h1 class="ag-headline">Antigravity Engine</h1>
              <p class="ag-subcopy">
                Single centralized brain for all of Flaptap. Every studio, coach, dialogue, phonetics, translation, and chat request runs with the exact configuration below.
              </p>
            </div>
            <div class="ag-hero-actions">
              <button type="button" class="btn-secondary" id="ag-sync-btn" ${state.loading ? 'disabled' : ''}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"></polyline><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path></svg>
                <span>${state.loading ? 'Syncing…' : 'Sync Live'}</span>
              </button>
              <button type="button" class="btn-secondary" id="ag-update-btn" ${state.updating ? 'disabled' : ''}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                <span>${state.updating ? 'Updating…' : 'Update CLI'}</span>
              </button>
              <button type="button" class="btn-vox" id="ag-test-btn" ${state.testing ? 'disabled' : ''}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>
                <span>${state.testing ? 'Testing…' : 'Test Agent'}</span>
              </button>
            </div>
          </div>

          ${
            state.lastError
              ? `<div class="ag-test-box is-error">${esc(state.lastError)}</div>`
              : ''
          }

          <div class="ag-status-strip">
            <div class="ag-stat-tile">
              <span class="ag-stat-label">CLI Engine</span>
              <span class="ag-stat-value">
                <span class="ag-sidebar-status-dot ${status.cliAvailable ? 'is-online' : 'is-offline'}"></span>
                <span>${status.cliAvailable ? `Connected · v${esc(status.cliVersion || catalog.cliVersion)}` : 'CLI Missing'}</span>
              </span>
            </div>
            <div class="ag-stat-tile">
              <span class="ag-stat-label">Active Model</span>
              <span class="ag-stat-value">${esc(status.activeModelLabel || draft.model || 'Default')}</span>
            </div>
            <div class="ag-stat-tile">
              <span class="ag-stat-label">Execution &amp; Safety</span>
              <span class="ag-stat-value">${esc(draft.mode || 'default')} · ${esc(draft.toolPermission || 'strict')}</span>
            </div>
            <div class="ag-stat-tile">
              <span class="ag-stat-label">Catalog Sync</span>
              <span class="ag-stat-value">${catalog.fetchedAt ? new Date(catalog.fetchedAt).toLocaleTimeString() : 'Pending'}</span>
            </div>
          </div>

          ${
            quota.length > 0
              ? `
            <div class="ag-quota-grid">
              ${quota
                .map((q) => {
                  const pct = q.remainingPercent === null ? 0 : Math.max(0, Math.min(100, q.remainingPercent));
                  const fillCls = q.disabled || pct <= 5 ? 'is-empty' : pct <= 25 ? 'is-low' : '';
                  return `
                    <div class="ag-quota-card">
                      <div class="ag-quota-head">
                        <span>${esc(q.category)} · ${esc(q.bucket.replace(/remaining/i, '').trim())}</span>
                        <span class="ltr-num">${esc(q.statusText)}</span>
                      </div>
                      <div class="ag-quota-track">
                        <div class="ag-quota-fill ${fillCls}" style="width:${pct}%"></div>
                      </div>
                      <div class="ag-quota-meta ltr-num">${q.resetAt ? `Resets ${esc(q.resetAt)}` : q.disabled ? 'Unavailable on current tier' : 'Active'}</div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `
              : ''
          }

          <div class="ag-test-prompt-row">
            <input
              type="text"
              class="field-input"
              id="ag-test-prompt-input"
              placeholder="Optional custom sandbox prompt (e.g. Reply with: ANTIGRAVITY_LIVE_OK)..."
              value="${esc(state.testPrompt || '')}"
              autocomplete="off"
            />
            <button type="button" class="btn-secondary" id="ag-run-custom-test-btn" ${state.testing ? 'disabled' : ''}>
              ${state.testing ? 'Running…' : 'Run Prompt'}
            </button>
          </div>

          ${
            state.testResult
              ? `
            <div class="ag-test-box ${state.testResult.ok ? '' : 'is-error'}">
              ${
                state.testResult.ok
                  ? `<strong>Live Check Passed</strong> (${esc(state.testResult.modelUsed)} · ${state.testResult.durationMs}ms${state.testResult.usage ? ` · ${state.testResult.usage.totalTokens} tokens` : ''})<div style="margin-top:6px;">${esc(state.testResult.response)}</div>`
                  : `<strong>Live Check Failed:</strong> ${esc(state.testResult.error)}`
              }
            </div>
          `
              : ''
          }
        </section>

        <!-- Model, Reasoning Effort & Orchestrator Selection -->
        <section class="ag-card">
          <div class="ag-card-head">
            <div>
              <h2 class="ag-card-title">Models, Reasoning Effort &amp; Orchestrator</h2>
              <p class="ag-card-desc">Auto-discovered live from Google Antigravity (${families.length} model families).</p>
            </div>
            <div class="ag-filter-pills" role="tablist" aria-label="Filter Antigravity models">
              <button type="button" class="ag-filter-pill ${state.filter === 'all' ? 'active' : ''}" data-ag-filter="all">All</button>
              <button type="button" class="ag-filter-pill ${state.filter === 'reasoning' ? 'active' : ''}" data-ag-filter="reasoning">Reasoning</button>
              <button type="button" class="ag-filter-pill ${state.filter === 'orchestrator' ? 'active' : ''}" data-ag-filter="orchestrator">Orchestrators</button>
            </div>
          </div>

          <div class="ag-model-grid">
            ${filteredFamilies
              .map((fam) => {
                const isSelected = activeFamily && activeFamily.id === fam.id;
                const badgeText =
                  fam.category === 'orchestrator'
                    ? 'Orchestrator'
                    : `${fam.efforts.length || 1} tier${fam.efforts.length === 1 ? '' : 's'}`;
                return `
                  <button type="button" class="ag-model-card ${isSelected ? 'active' : ''}" data-ag-family="${esc(fam.id)}">
                    <div class="ag-model-card-top">
                      <span class="ag-model-name">${esc(fam.name)}</span>
                      <span class="ag-model-badge ${fam.category === 'orchestrator' ? 'is-orch' : ''}">${esc(badgeText)}</span>
                    </div>
                    <span class="ag-model-slug">${esc(isSelected ? draft.model : fam.defaultSlug)}</span>
                  </button>
                `;
              })
              .join('')}
          </div>

          ${
            activeFamily
              ? `
            <div class="ag-effort-box">
              <div>
                <strong>${activeFamily.category === 'orchestrator' ? 'Orchestrator Variant' : 'Reasoning / Thinking Effort'}</strong>
                <div class="ag-field-hint">
                  ${
                    activeFamily.category === 'orchestrator'
                      ? 'Orchestrators pair a dedicated planner and executor with a fixed reasoning budget.'
                      : 'Controls thinking depth for the selected model across every Flaptap feature.'
                  }
                </div>
              </div>
              <div class="ag-segmented">
                ${activeFamily.variants
                  .map((v) => {
                    const active = draft.model === v.slug;
                    const label = activeFamily.category === 'orchestrator' ? v.tierLabel : EFFORT_LABELS[v.effort] || v.tierLabel;
                    return `<button type="button" class="ag-seg-btn ${active ? 'active' : ''}" data-ag-variant-slug="${esc(v.slug)}" data-ag-variant-effort="${esc(activeFamily.category === 'orchestrator' ? '' : v.effort)}">${esc(label)}</button>`;
                  })
                  .join('')}
              </div>
            </div>
          `
              : ''
          }
        </section>

        <!-- Execution Policy, Permissions, Modes & Instructions -->
        <section class="ag-card">
          <div class="ag-card-head">
            <div>
              <h2 class="ag-card-title">Agent Execution, Mode &amp; Safety Controls</h2>
              <p class="ag-card-desc">Applies globally to every AI call and optionally mirrors to ~/.gemini/antigravity-cli/settings.json.</p>
            </div>
          </div>

          <div class="ag-form-grid">
            <div class="ag-field">
              <label for="ag-mode-select">Execution Mode (--mode)</label>
              <select class="field-input" id="ag-mode-select">
                <option value="" ${draft.mode === '' ? 'selected' : ''}>Default (Standard)</option>
                <option value="auto" ${draft.mode === 'auto' ? 'selected' : ''}>Auto</option>
                <option value="accept-edits" ${draft.mode === 'accept-edits' ? 'selected' : ''}>Accept Edits</option>
                <option value="plan" ${draft.mode === 'plan' ? 'selected' : ''}>Plan</option>
              </select>
            </div>

            <div class="ag-field">
              <label for="ag-perm-select">Tool Permission Policy</label>
              <select class="field-input" id="ag-perm-select">
                <option value="strict" ${draft.toolPermission === 'strict' ? 'selected' : ''}>Strict (Recommended for App Calls)</option>
                <option value="request-review" ${draft.toolPermission === 'request-review' ? 'selected' : ''}>Request Review</option>
                <option value="proceed-in-sandbox" ${draft.toolPermission === 'proceed-in-sandbox' ? 'selected' : ''}>Proceed in Sandbox</option>
                <option value="always-proceed" ${draft.toolPermission === 'always-proceed' ? 'selected' : ''}>Always Proceed</option>
              </select>
            </div>

            <div class="ag-field">
              <label for="ag-agent-select">Custom Agent (--agent)</label>
              <select class="field-input" id="ag-agent-select">
                <option value="" ${!draft.agent ? 'selected' : ''}>Default Antigravity Agent</option>
                ${agents
                  .map(
                    (a) => `<option value="${esc(a.name)}" ${draft.agent === a.name ? 'selected' : ''}>${esc(a.name)}${a.description ? ` — ${esc(a.description)}` : ''}</option>`,
                  )
                  .join('')}
              </select>
            </div>

            <div class="ag-field">
              <label for="ag-verbosity-select">Response Verbosity</label>
              <select class="field-input" id="ag-verbosity-select">
                <option value="low" ${draft.verbosity === 'low' ? 'selected' : ''}>Low (Clean Output)</option>
                <option value="medium" ${draft.verbosity === 'medium' ? 'selected' : ''}>Medium</option>
                <option value="high" ${draft.verbosity === 'high' ? 'selected' : ''}>High</option>
              </select>
            </div>

            <div class="ag-field">
              <label for="ag-timeout-input">Headless Timeout (seconds)</label>
              <input type="number" class="field-input ltr-num" id="ag-timeout-input" min="15" max="600" step="5" value="${Number(draft.printTimeoutSec || 120)}" />
            </div>
          </div>

          <div class="ag-toggle-grid">
            <label class="ag-toggle-row">
              <div>
                <strong>Terminal Sandbox</strong>
                <div class="ag-field-hint">Run any agent shell commands inside OS sandbox (--sandbox)</div>
              </div>
              <input type="checkbox" class="ag-switch" id="ag-sandbox-toggle" ${draft.sandbox ? 'checked' : ''} />
            </label>

            <label class="ag-toggle-row">
              <div>
                <strong>Disable Slash Commands</strong>
                <div class="ag-field-hint">Send prompts verbatim without expanding /commands (--disable-slash-commands)</div>
              </div>
              <input type="checkbox" class="ag-switch" id="ag-slash-toggle" ${draft.disableSlashCommands ? 'checked' : ''} />
            </label>

            <label class="ag-toggle-row">
              <div>
                <strong>Use Google AI Credits</strong>
                <div class="ag-field-hint">Fall back to Google AI credits when quota runs low (useG1Credits)</div>
              </div>
              <input type="checkbox" class="ag-switch" id="ag-credits-toggle" ${draft.useG1Credits ? 'checked' : ''} />
            </label>

            <label class="ag-toggle-row">
              <div>
                <strong>Mirror to CLI settings.json</strong>
                <div class="ag-field-hint">Sync compatible settings directly to ~/.gemini/antigravity-cli/settings.json</div>
              </div>
              <input type="checkbox" class="ag-switch" id="ag-sync-cli-toggle" ${draft.syncCliSettings ? 'checked' : ''} />
            </label>
          </div>

          <div class="ag-field" style="margin-top:16px;">
            <label for="ag-instructions-input">Global System Instructions (Appended to every Flaptap AI prompt)</label>
            <textarea class="field-input ag-textarea" id="ag-instructions-input" placeholder="Optional global coaching style, accent preference, or formatting rules...">${esc(draft.systemInstructions || '')}</textarea>
          </div>

          <div class="ag-save-bar">
            <span class="ag-field-hint">
              ${signedIn ? 'Changes take effect immediately across all studios and generators after saving.' : 'Sign in to save your Antigravity configuration.'}
            </span>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn-secondary" id="ag-reset-btn" ${state.saving ? 'disabled' : ''}>Reset Defaults</button>
              <button type="button" class="btn-vox" id="ag-save-btn" ${state.saving ? 'disabled' : ''}>
                ${state.saving ? 'Saving…' : 'Save Configuration'}
              </button>
            </div>
          </div>
        </section>

        <!-- Dynamic Schema Settings (Always Up-To-Date) -->
        ${
          schemaFields.length > 0
            ? `
          <section class="ag-card">
            <div class="ag-card-head">
              <div>
                <h2 class="ag-card-title">Live Schema Settings</h2>
                <p class="ag-card-desc">Auto-generated from official Antigravity CLI schema (${esc(catalog.schemaSource || 'live')}). New CLI options appear here automatically.</p>
              </div>
            </div>
            <div class="ag-form-grid">
              ${schemaFields
                .map((field) => {
                  const val =
                    draft.extraSettings && draft.extraSettings[field.key] !== undefined
                      ? draft.extraSettings[field.key]
                      : field.defaultValue;
                  if (field.type === 'boolean') {
                    return `
                      <label class="ag-toggle-row">
                        <div>
                          <strong>${esc(field.title)}</strong>
                          <div class="ag-field-hint">${esc(field.description)}</div>
                        </div>
                        <input type="checkbox" class="ag-switch" data-ag-schema-key="${esc(field.key)}" data-ag-schema-type="boolean" ${val ? 'checked' : ''} />
                      </label>
                    `;
                  }
                  if (Array.isArray(field.enumValues) && field.enumValues.length > 0) {
                    return `
                      <div class="ag-field">
                        <label>${esc(field.title)}</label>
                        <select class="field-input" data-ag-schema-key="${esc(field.key)}" data-ag-schema-type="string">
                          ${field.enumValues
                            .map((opt) => `<option value="${esc(opt)}" ${String(val) === opt ? 'selected' : ''}>${esc(opt)}</option>`)
                            .join('')}
                        </select>
                        <span class="ag-field-hint">${esc(field.description)}</span>
                      </div>
                    `;
                  }
                  return `
                    <div class="ag-field">
                      <label>${esc(field.title)}</label>
                      <input type="${field.type === 'integer' ? 'number' : 'text'}" class="field-input ${field.type === 'integer' ? 'ltr-num' : ''}" data-ag-schema-key="${esc(field.key)}" data-ag-schema-type="${esc(field.type)}" ${field.minimum !== undefined ? `min="${field.minimum}"` : ''} value="${esc(val)}" />
                      <span class="ag-field-hint">${esc(field.description)}</span>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </section>
        `
            : ''
        }

        <!-- Ecosystem: MCP Servers & Plugins -->
        ${
          signedIn
            ? `
          <div class="ag-two-col">
            <section class="ag-card">
              <div class="ag-card-head">
                <div>
                  <h2 class="ag-card-title">MCP Servers</h2>
                  <p class="ag-card-desc">Live Model Context Protocol integrations (${mcpServers.length})</p>
                </div>
              </div>
              <div class="ag-eco-list">
                ${
                  mcpServers.length === 0
                    ? `<div class="ag-field-hint">No MCP servers registered in Antigravity CLI.</div>`
                    : mcpServers
                        .map(
                          (m) => `
                        <div class="ag-eco-row">
                          <div style="min-width:0;">
                            <strong>${esc(m.name)}</strong>
                            <div class="ag-field-hint">${esc(m.type)} · ${esc(m.status)}</div>
                          </div>
                          <input type="checkbox" class="ag-switch" data-ag-mcp="${esc(m.name)}" ${m.enabled ? 'checked' : ''} />
                        </div>
                      `,
                        )
                        .join('')
                }
              </div>
            </section>

            <section class="ag-card">
              <div class="ag-card-head">
                <div>
                  <h2 class="ag-card-title">Plugins</h2>
                  <p class="ag-card-desc">Installed Antigravity CLI plugins (${plugins.length})</p>
                </div>
              </div>
              <div class="ag-eco-list">
                ${
                  plugins.length === 0
                    ? `<div class="ag-field-hint">No Antigravity plugins installed.</div>`
                    : plugins
                        .map(
                          (p) => `
                        <div class="ag-eco-row">
                          <div style="min-width:0;">
                            <strong>${esc(p.name)}</strong>
                            <div class="ag-field-hint">${esc(p.version)} · ${esc(p.status)}</div>
                          </div>
                          <input type="checkbox" class="ag-switch" data-ag-plugin="${esc(p.name)}" ${p.enabled ? 'checked' : ''} />
                        </div>
                      `,
                        )
                        .join('')
                }
              </div>
            </section>
          </div>
        `
            : ''
        }

        <!-- Recent Runs Telemetry -->
        ${
          signedIn
            ? `
          <section class="ag-card">
            <div class="ag-card-head">
              <div>
                <h2 class="ag-card-title">Recent Execution Telemetry</h2>
                <p class="ag-card-desc">Last ${state.runs.length} Antigravity calls across Flaptap features</p>
              </div>
            </div>
            ${
              state.runs.length === 0
                ? `<div class="ag-field-hint">No Antigravity runs logged yet. Click Test Agent above to verify live telemetry.</div>`
                : `
              <div class="ag-runs-table-wrap">
                <table class="ag-runs-table">
                  <thead>
                    <tr>
                      <th>Feature</th>
                      <th>Model</th>
                      <th>Status</th>
                      <th>Duration</th>
                      <th>Tokens</th>
                      <th>Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${state.runs
                      .map(
                        (r) => `
                      <tr>
                        <td>${esc(r.feature)}</td>
                        <td class="ag-model-slug">${esc(r.model)}${r.effort ? ` (${esc(r.effort)})` : ''}</td>
                        <td>${esc(r.status)}</td>
                        <td class="ltr-num">${r.durationMs}ms</td>
                        <td class="ltr-num">${r.inputTokens + r.outputTokens}</td>
                        <td class="ltr-num">${new Date(r.createdAt).toLocaleTimeString()}</td>
                      </tr>
                    `,
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            `
            }
          </section>
        `
            : ''
        }

        <!-- Release Notes -->
        ${
          state.ecosystem?.changelog
            ? `
          <section class="ag-card">
            <details>
              <summary style="cursor:pointer;font-weight:650;font-size:15px;">Antigravity CLI Release Notes (v${esc(catalog.cliVersion || status.cliVersion || '')})</summary>
              <pre class="ag-changelog-pre" style="margin-top:12px;">${esc(state.ecosystem.changelog)}</pre>
            </details>
          </section>
        `
            : ''
        }
      </div>
    `;

    bindEvents(root);
  }

  function bindEvents(root) {
    el('ag-sync-btn')?.addEventListener('click', () => loadAll(true));
    el('ag-update-btn')?.addEventListener('click', () => updateCli());
    el('ag-test-btn')?.addEventListener('click', () => runSmokeTest(''));
    el('ag-test-prompt-input')?.addEventListener('input', (e) => {
      state.testPrompt = e.target.value;
    });
    el('ag-test-prompt-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        runSmokeTest(state.testPrompt);
      }
    });
    el('ag-run-custom-test-btn')?.addEventListener('click', () => runSmokeTest(state.testPrompt));
    el('ag-save-btn')?.addEventListener('click', () => saveConfig());
    el('ag-reset-btn')?.addEventListener('click', () => resetConfig());

    root.querySelectorAll('[data-ag-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filter = btn.getAttribute('data-ag-filter') || 'all';
        render();
      });
    });

    root.querySelectorAll('[data-ag-family]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectModelFamily(btn.getAttribute('data-ag-family'));
      });
    });

    root.querySelectorAll('[data-ag-variant-slug]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectVariantSlug(
          btn.getAttribute('data-ag-variant-slug') || '',
          btn.getAttribute('data-ag-variant-effort') || '',
        );
      });
    });

    el('ag-mode-select')?.addEventListener('change', (e) => {
      if (state.draft) state.draft.mode = e.target.value;
    });
    el('ag-perm-select')?.addEventListener('change', (e) => {
      if (state.draft) state.draft.toolPermission = e.target.value;
    });
    el('ag-agent-select')?.addEventListener('change', (e) => {
      if (state.draft) state.draft.agent = e.target.value;
    });
    el('ag-verbosity-select')?.addEventListener('change', (e) => {
      if (state.draft) state.draft.verbosity = e.target.value;
    });
    el('ag-timeout-input')?.addEventListener('input', (e) => {
      if (state.draft) state.draft.printTimeoutSec = Number(e.target.value) || 120;
    });
    el('ag-sandbox-toggle')?.addEventListener('change', (e) => {
      if (state.draft) state.draft.sandbox = Boolean(e.target.checked);
    });
    el('ag-slash-toggle')?.addEventListener('change', (e) => {
      if (state.draft) state.draft.disableSlashCommands = Boolean(e.target.checked);
    });
    el('ag-credits-toggle')?.addEventListener('change', (e) => {
      if (state.draft) state.draft.useG1Credits = Boolean(e.target.checked);
    });
    el('ag-sync-cli-toggle')?.addEventListener('change', (e) => {
      if (state.draft) state.draft.syncCliSettings = Boolean(e.target.checked);
    });
    el('ag-instructions-input')?.addEventListener('input', (e) => {
      if (state.draft) state.draft.systemInstructions = e.target.value;
    });

    root.querySelectorAll('[data-ag-schema-key]').forEach((inp) => {
      const key = inp.getAttribute('data-ag-schema-key');
      const typ = inp.getAttribute('data-ag-schema-type');
      const handler = () => {
        if (!state.draft) return;
        state.draft.extraSettings = state.draft.extraSettings || {};
        if (typ === 'boolean') {
          state.draft.extraSettings[key] = Boolean(inp.checked);
        } else if (typ === 'integer') {
          state.draft.extraSettings[key] = Number(inp.value);
        } else {
          state.draft.extraSettings[key] = inp.value;
        }
      };
      inp.addEventListener(typ === 'boolean' || inp.tagName === 'SELECT' ? 'change' : 'input', handler);
    });

    root.querySelectorAll('[data-ag-mcp]').forEach((inp) => {
      inp.addEventListener('change', () => {
        toggleEcosystemItem('mcp', inp.getAttribute('data-ag-mcp'), Boolean(inp.checked));
      });
    });

    root.querySelectorAll('[data-ag-plugin]').forEach((inp) => {
      inp.addEventListener('change', () => {
        toggleEcosystemItem('plugin', inp.getAttribute('data-ag-plugin'), Boolean(inp.checked));
      });
    });
  }

  function mount() {
    state.mounted = true;
    loadAll(false);
  }

  global.addEventListener('flaptap:auth-changed', () => {
    if (state.mounted && global.FlaptapRouter?.getCurrent?.()?.section === 'antigravity') {
      loadAll(false);
    }
  });

  global.FlaptapAntigravityPage = {
    mount,
    refresh: () => loadAll(true),
  };
})(window);
