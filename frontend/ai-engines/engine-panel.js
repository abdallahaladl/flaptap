/* ==========================================================================
   AI ENGINES — ONE ENGINE'S SETTINGS (ai-engines/engine-panel.js)
   Draws every setting the server describes for an engine. Each change is saved
   on its own, so there is nothing to submit and nothing to lose.
   ========================================================================== */
(function (global) {
  'use strict';

  const kit = global.FlaptapAiEngines.kit;
  const { api, esc, icon, engineIcon, effortLabel, effortText, modelText, report, toast } = kit;
  const { FORMATS, AUTH, options } = global.FlaptapAiLinkSheet;

  const GROUPS = [
    ['model', 'Model'],
    ['connection', 'Runs on'],
    ['answers', 'Answers'],
    ['tools', 'Web and images'],
    ['limits', 'Limits'],
  ];

  function create({ root, engineId, onChanged, onDeleted }) {
    let detail = null;
    let failure = '';
    let notice = {};
    let testing = false;
    let test = null;
    let usage = [];
    let alive = true;
    const path = `/${encodeURIComponent(engineId)}`;

    async function load(refresh = false) {
      try {
        detail = await api(`${path}${refresh ? '?refresh=1' : ''}`);
        failure = '';
      } catch (err) {
        if (err.status === 401) {
          failure = 'Sign in to see and change these settings.';
        } else failure = err.message;
      }
      if (!alive) return;
      render();
      if (detail?.connection?.providerId === 'opencode-go') {
        usage = (await api(`${path}/usage`).catch(() => ({ usage: [] }))).usage;
        if (alive && usage.length) render();
      }
    }

    /** Saves one change. A refused value stays on screen beside the reason. */
    async function save(key, body) {
      notice = { key, text: 'Saving' };
      showNotice();
      try {
        detail = await api(path, { method: 'PATCH', body });
        notice = { key, text: 'Saved', ok: true };
        onChanged?.();
        if (alive) render();
      } catch (err) {
        if (err.status === 401) {
          report(err, 'Sign in to change these settings.');
          return;
        }
        notice = { key, text: err.message, bad: true };
        showNotice();
      }
    }

    function showNotice() {
      root.querySelectorAll('[data-notice]').forEach((box) => {
        const mine = box.dataset.notice === notice.key;
        box.textContent = mine ? notice.text : '';
        box.className = `ae-notice${mine && notice.bad ? ' is-bad' : ''}${mine && notice.ok ? ' is-ok' : ''}`;
      });
    }

    const noticeHtml = (key) => `<span class="ae-notice" data-notice="${key}" role="status"></span>`;

    /* ---------- Fields ---------- */

    function currentModel() {
      const { settings, models } = detail;
      const linked = settings.connectionId;
      return linked ? null : models.find((m) => m.id === (settings.model || detail.card.model));
    }

    function control(field) {
      const value = detail.settings[field.key];
      const attrs = `data-setting="${field.key}" id="ae-f-${field.key}" ${field.help ? `aria-describedby="ae-h-${field.key}"` : ''}`;
      switch (field.type) {
        case 'toggle':
          return `<input type="checkbox" role="switch" class="ae-switch" ${attrs} ${value ? 'checked' : ''}>`;
        case 'select':
          return `<select class="ae-input" ${attrs}>${field.options.map((o) => `<option value="${esc(o.value)}" ${o.value === value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
        case 'number':
          return `<span class="ae-number"><input type="number" inputmode="decimal" class="ae-input" ${attrs} min="${field.min}" max="${field.max}" step="${field.step}" value="${esc(value)}" placeholder="${esc(field.placeholder || '')}">${field.unit ? `<span>${esc(field.unit)}</span>` : ''}</span>`;
        case 'textarea':
          return `<textarea class="ae-input" rows="3" ${attrs} dir="auto" placeholder="${esc(field.placeholder || '')}">${esc(value)}</textarea>`;
        case 'json':
          return `<textarea class="ae-input is-code" rows="2" ${attrs} dir="ltr" spellcheck="false" placeholder="${esc(field.placeholder || '')}">${esc(value)}</textarea>`;
        case 'model':
          return `<div class="ae-model" data-model-field="${field.key}"></div>`;
        case 'connection': {
          const own = detail.card.kind === 'claude-code' ? 'Your Claude sign-in' : detail.card.kind === 'codex' ? 'Your ChatGPT sign-in' : 'Your OpenCode sign-ins';
          const links = detail.usableConnections;
          return `<select class="ae-input" ${attrs}><option value="">${own}</option>${links.map((l) => `<option value="${esc(l.id)}" ${l.id === value ? 'selected' : ''}>${esc(l.label)}</option>`).join('')}</select>`;
        }
        case 'effort': {
          const model = currentModel();
          // Without published facts the common levels are offered and the provider has the last word.
          const list = model && !model.undocumented ? model.choices || model.efforts : ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
          const option = (id, text) => `<option value="${esc(id)}" ${id === value ? 'selected' : ''}>${esc(text)}</option>`;
          return `<select class="ae-input" ${attrs}>${option('', `Provider default${model?.defaultEffort ? ` (${model.defaultEffort})` : ''}`)}${list
            .map((e) => option(e, /^\d+$/.test(e) ? effortLabel(e) : e))
            .join('')}${value && !list.includes(value) ? option(value, `${value} (not offered by this model)`) : ''}</select>`;
        }
        default:
          return `<input class="ae-input" ${attrs} value="${esc(value)}" placeholder="${esc(field.placeholder || '')}">`;
      }
    }

    /** False when the chosen model answers without any adjustable thinking. */
    function canThink() {
      const model = currentModel();
      return !model || model.undocumented || (model.choices || model.efforts).length > 0 || Boolean(detail.settings.effort);
    }

    function row(field) {
      const wide = ['textarea', 'json'].includes(field.type);
      const linked = field.type === 'model' && detail.settings.connectionId;
      if (linked) return '';
      if (field.type === 'effort' && !canThink()) return '<p class="ae-note">This model has no effort setting.</p>';
      return `<div class="ae-setting ${wide ? 'is-wide' : ''}">
        <div class="ae-setting-text"><label for="ae-f-${field.key}">${esc(field.label)}</label>
          ${field.help ? `<small id="ae-h-${field.key}">${esc(field.help)}</small>` : ''}${noticeHtml(field.key)}</div>
        ${control(field)}
      </div>`;
    }

    function group(id, title) {
      const rows = detail.fields.filter((f) => f.group === id).map(row).join('');
      const extra = id === 'model' && detail.modelsError
        ? `<p class="ae-note is-bad">${esc(detail.modelsError)} You can still type a model name.</p>` : '';
      return rows ? `<section class="ae-card"><h2>${title}</h2>${rows}${extra}</section>` : '';
    }

    function connectionHtml() {
      const c = detail.connection;
      if (!c) return '';
      return `<section class="ae-card"><h2>Connection</h2>
        <div class="ae-setting"><div class="ae-setting-text"><label for="ae-c-label">Name</label>${noticeHtml('label')}</div>
          <input class="ae-input" id="ae-c-label" data-connection="label" maxlength="60" value="${esc(c.label)}"></div>
        <div class="ae-setting"><div class="ae-setting-text"><label for="ae-c-baseUrl">Address</label>${noticeHtml('baseUrl')}</div>
          <input class="ae-input" id="ae-c-baseUrl" data-connection="baseUrl" dir="ltr" spellcheck="false" value="${esc(c.baseUrl)}"></div>
        <div class="ae-setting"><div class="ae-setting-text"><label for="ae-c-key">API key</label><small>${c.hasKey ? `Saved: <bdi dir="ltr">${esc(c.keyMask)}</bdi>` : 'No key saved'}</small>${noticeHtml('apiKey')}</div>
          <input class="ae-input" id="ae-c-key" data-connection="apiKey" type="password" autocomplete="off" spellcheck="false" placeholder="${c.hasKey ? 'Paste a new key to replace it' : 'Paste a key'}"></div>
        <div class="ae-setting"><div class="ae-setting-text"><label for="ae-c-format">Format</label><small>How requests are written for this provider.</small>${noticeHtml('format')}</div>
          <select class="ae-input" id="ae-c-format" data-connection="format">${options(FORMATS, c.format)}</select></div>
        <div class="ae-setting"><div class="ae-setting-text"><label for="ae-c-auth">Key is sent as</label>${noticeHtml('authStyle')}</div>
          <select class="ae-input" id="ae-c-auth" data-connection="authStyle">${options(AUTH, c.authStyle)}</select></div>
      </section>`;
    }

    function usageHtml() {
      if (!usage.length) return '';
      return `<section class="ae-card"><h2>Plan usage</h2><div class="ae-usage">${usage
        .map((u) => {
          const when = u.resetsAt ? new Date(u.resetsAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
          return `<div><span>${esc(u.label)}</span><strong>${Math.round(u.usedPercent)}% used</strong>
            <progress max="100" value="${Math.min(100, u.usedPercent)}"></progress><small>${when ? `Resets ${esc(when)}` : ''}</small></div>`;
        })
        .join('')}</div></section>`;
    }

    function fixHtml() {
      const { card } = detail;
      if (card.state === 'ready' && card.lastError && !test) {
        return `<div class="ae-callout is-block is-warn"><strong>The last request failed</strong><p dir="auto">${esc(card.lastError)}</p></div>`;
      }
      if (card.state === 'ready' || !card.fixText) return '';
      return `<div class="ae-callout is-block is-warn"><p>${esc(card.fixText)}</p>
        ${card.fixCommand ? `<div class="ae-command"><code dir="ltr">${esc(card.fixCommand)}</code><button type="button" class="ae-btn" data-act="copy">${icon('copy', 14)}Copy</button></div>` : ''}
        <button type="button" class="ae-btn" data-act="refresh">${icon('refresh', 14)}Check again</button></div>`;
    }

    function testHtml() {
      const spent = test?.ok
        ? [test.modelUsed, test.modelRequested ? `asked for ${test.modelRequested}` : '', test.upstream ? `run by ${test.upstream}` : '', effortLabel(test.effortUsed), `${(test.durationMs / 1000).toFixed(1)} s`, test.usage?.totalTokens ? `${test.usage.totalTokens.toLocaleString('en-US')} tokens` : '', test.costUsd ? `$${test.costUsd.toFixed(4)}` : ''].filter(Boolean).join(' · ')
        : '';
      return `<section class="ae-card"><h2>Try it</h2>
        <form class="ae-test" data-act="test-form"><input class="ae-input" name="prompt" dir="auto" maxlength="2000" placeholder="Ask anything, or leave empty for a quick check" aria-label="Test question" value="${esc(test?.prompt || '')}">
        <button class="ae-btn is-primary" ${testing ? 'disabled' : ''}>${testing ? '<span class="ae-spin"></span>Waiting' : 'Send'}</button></form>
        ${test ? `<div class="ae-callout is-block ${test.ok ? 'is-ok' : 'is-error'}" role="status"><p dir="auto">${esc(test.ok ? test.response : test.error)}</p>${spent ? `<small>${esc(spent)}</small>` : ''}${test.adjustments?.length ? `<small>Changed by the provider: ${esc(test.adjustments.join('; '))}</small>` : ''}</div>` : ''}
      </section>`;
    }

    const when = (iso) => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

    function factsHtml() {
      const { card } = detail;
      const last = card.lastAnswer;
      const rows = [
        ['Provider', card.provider],
        ['Model', modelText(card), card.answersAs && card.model ? `requested as ${card.model}` : ''],
        ['Effort', effortText(card)],
        ['Other settings', (card.config || []).join(' · ') || 'none'],
        ['Last answer', last ? [last.model, last.upstream && `run by ${last.upstream}`, effortLabel(last.effort), when(last.at)].filter(Boolean).join(' · ') : ''],
        ['Model ends', card.expiresAt],
        ['Model list', card.syncedAt ? `${detail.models.length} models · checked ${when(card.syncedAt)}` : '', card.syncError ? `The newest check failed: ${card.syncError}` : ''],
      ].filter(([, value]) => value);
      return `<section class="ae-card"><h2>What is sent</h2><dl class="ae-facts">${rows
        .map(([name, value, note]) => `<div><dt>${name}</dt><dd><bdi>${esc(value)}</bdi>${note ? `<small>${esc(note)}</small>` : ''}</dd></div>`)
        .join('')}</dl>
        <button type="button" class="ae-btn" data-act="refresh">${icon('refresh', 14)}Check models now</button></section>`;
    }

    const CHANGES = { added: 'New', removed: 'Removed', renamed: 'Renamed', changed: 'Changed', expires: 'Ends' };

    function changesHtml() {
      if (!detail.changes?.length) return '';
      return `<details class="ae-card ae-advanced"><summary><h2>Model changes</h2></summary><ul class="ae-changes">${detail.changes
        .slice(0, 60)
        .map((c) => `<li><em>${CHANGES[c.kind] || esc(c.kind)}</em><span><bdi>${esc(c.modelId)}</bdi><small>${esc(c.detail)}</small></span><time>${esc(when(c.at))}</time></li>`)
        .join('')}</ul></details>`;
    }

    function headHtml() {
      const card = detail?.card;
      if (!card) return '';
      const ready = card.state === 'ready';
      return `<div class="ae-engine-head"><span class="ae-glyph is-large">${engineIcon(card.kind, 26)}</span>
        <div><h1>${esc(card.name)}</h1><p><span class="ae-state ${ready ? 'is-ready' : 'is-warn'}">${esc(card.stateText)}</span>${card.detail ? ` · ${esc(card.detail)}` : ''}</p></div>
        <button type="button" class="ae-btn ${card.active ? '' : 'is-primary'}" data-act="use" ${card.active || !ready ? 'disabled' : ''}>${card.active ? 'In use' : 'Use this engine'}</button></div>`;
    }

    function render() {
      if (!detail) {
        root.innerHTML = failure
          ? `<div class="ae-callout is-error" role="alert">${icon('circle-alert', 16)}<p>${esc(failure)}</p></div>`
          : '<div class="ae-loading"><span class="ae-spin" aria-hidden="true"></span>Loading settings</div>';
        return;
      }
      const focus = root.contains(document.activeElement) ? document.activeElement.id : '';
      const advancedOpen = root.querySelector('.ae-advanced:not(:has(.ae-changes))')?.open;
      const advanced = detail.fields.filter((f) => f.group === 'advanced').map(row).join('');
      const speed = kit.getOverview()?.state.speed;
      root.innerHTML = `${headHtml()}${fixHtml()}
        ${speed && speed !== 'custom' && canThink() ? `<p class="ae-note">Speed is set to ${kit.SPEEDS.find((s) => s.id === speed).label}, so the effort is chosen for you: <strong>${esc(effortText(detail.card))}</strong>. Set Speed to Custom to use your own.</p>` : ''}
        ${GROUPS.slice(0, 1).map(([id, title]) => group(id, title)).join('')}
        ${factsHtml()}${testHtml()}${usageHtml()}${connectionHtml()}
        ${GROUPS.slice(1).map(([id, title]) => group(id, title)).join('')}
        ${advanced ? `<details class="ae-card ae-advanced" ${advancedOpen ? 'open' : ''}><summary><h2>Advanced</h2></summary>${advanced}</details>` : ''}
        ${changesHtml()}
        <div class="ae-foot"><button type="button" class="ae-btn is-quiet" data-act="reset">Reset settings</button>
          ${detail.connection ? '<button type="button" class="ae-btn is-danger" data-act="delete">Delete this link</button>' : ''}</div>`;
      root.querySelectorAll('[data-model-field]').forEach((host) => {
        const key = host.dataset.modelField;
        const field = detail.fields.find((f) => f.key === key);
        const automatic = detail.card.kind !== 'api' || key !== 'model';
        global.FlaptapAiModelPicker.mount(host, {
          label: field.label,
          models: detail.models,
          value: detail.settings[key],
          emptyLabel: key === 'fallbackModel' ? 'None' : automatic ? 'Automatic' : '',
          onPick: (id) => void save(key, { settings: { [key]: id } }),
        });
      });
      showNotice();
      if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
    }

    /* ---------- Actions ---------- */

    async function runTest(prompt) {
      testing = true;
      test = { prompt, ok: true, response: '', durationMs: 0 };
      const before = test;
      test = null;
      render();
      try {
        test = { ...(await api(`${path}/test`, { method: 'POST', body: { prompt } })), prompt };
      } catch (err) {
        if (err.status === 401) report(err, 'Sign in to test an engine.');
        else test = { ...before, ok: false, error: err.message };
      }
      testing = false;
      if (alive) render();
    }

    let deleteArmed = 0;
    async function act(name, el) {
      if (name === 'use') {
        if (!kit.requireSignIn('Sign in to choose an AI engine.')) return;
        try {
          await kit.activate(engineId);
          detail.card.active = true;
          render();
          onChanged?.();
        } catch (err) {
          report(err);
        }
      } else if (name === 'refresh') {
        el.disabled = true;
        await load(true);
        onChanged?.();
      } else if (name === 'copy') {
        await navigator.clipboard.writeText(detail.card.fixCommand).then(() => toast('Command copied.'), () => toast('Copying is blocked. Select the command instead.', true));
      } else if (name === 'reset') {
        try {
          detail = await api(`${path}/reset`, { method: 'POST' });
          notice = {};
          render();
          toast('Settings are back to their defaults.');
          onChanged?.();
        } catch (err) {
          report(err);
        }
      } else if (name === 'delete') {
        if (Date.now() - deleteArmed > 4000) {
          deleteArmed = Date.now();
          el.textContent = 'Click again to delete';
          setTimeout(() => el.isConnected && (el.textContent = 'Delete this link'), 4000);
          return;
        }
        try {
          kit.setOverview(await api(path, { method: 'DELETE' }));
          toast(`${detail.card.name} was deleted.`);
          onDeleted?.();
        } catch (err) {
          report(err);
        }
      }
    }

    root.onclick = (e) => {
      const el = e.target.closest('[data-act]');
      if (el && el.tagName === 'BUTTON') void act(el.dataset.act, el);
    };
    root.onsubmit = (e) => {
      e.preventDefault();
      if (!testing) void runTest(e.target.elements.prompt.value.trim());
    };
    root.onchange = (e) => {
      const { setting, connection } = e.target.dataset;
      if (setting) void save(setting, { settings: { [setting]: e.target.type === 'checkbox' ? e.target.checked : e.target.value } });
      if (connection) {
        const body = { [connection]: e.target.value };
        const key = root.querySelector('[data-connection=apiKey]')?.value;
        // Moving a link to another server needs its key in the same change.
        if (connection === 'baseUrl' && key) body.apiKey = key;
        const address = root.querySelector('[data-connection=baseUrl]').value.trim();
        if (connection === 'apiKey' && address !== detail.connection.baseUrl) body.baseUrl = address;
        if (connection === 'apiKey' && !e.target.value) return;
        void save(connection, body);
      }
    };

    render();
    void load();
    return {
      destroy() {
        alive = false;
        root.onclick = root.onsubmit = root.onchange = null;
      },
    };
  }

  global.FlaptapAiEnginePanel = { create };
})(window);
