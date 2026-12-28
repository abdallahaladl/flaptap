/* ==========================================================================
   AI ENGINES — ADD A LINK (ai-engines/link-sheet.js)
   Paste anything a provider gives out (address, key, curl example, .env lines)
   or type its name. The server works out the rest; the person confirms.
   ========================================================================== */
(function (global) {
  'use strict';

  const { api, esc, icon, report } = global.FlaptapAiEngines.kit;
  const FORMATS = { 'openai-chat': 'OpenAI Chat', 'openai-responses': 'OpenAI Responses', anthropic: 'Anthropic', gemini: 'Gemini' };
  const AUTH = { bearer: 'Authorization: Bearer', 'x-api-key': 'x-api-key', 'x-goog-api-key': 'x-goog-api-key', 'api-key': 'api-key', none: 'No key' };

  const options = (map, value) =>
    Object.entries(map).map(([id, label]) => `<option value="${id}" ${id === value ? 'selected' : ''}>${esc(label)}</option>`).join('');

  let host = null;
  let draft = null;
  let onSaved = null;
  let returnFocus = null;
  let checks = 0;
  let suggestTimer = 0;

  const $ = (selector) => host?.querySelector(selector);
  const looksComplete = (text) => /https?:\/\/|^\s*curl\b|(^|\s)[\w.-]+\.[a-z]{2,}\/|localhost|127\.0\.0\.1|^(sk|gsk|xai|AIza)[\w-]{12,}/im.test(text);

  function open(options = {}) {
    close();
    onSaved = options.onSaved;
    returnFocus = document.activeElement;
    draft = { text: '', key: '', result: null, label: '', model: '', checking: false, saving: '', error: '', suggestions: [] };
    host = document.createElement('div');
    host.className = 'ae-sheet-wrap';
    host.innerHTML = `<form class="ae-sheet" role="dialog" aria-modal="true" aria-labelledby="ae-sheet-title" novalidate>
      <header><h2 id="ae-sheet-title">Add a link</h2><button type="button" class="ae-icon-btn" data-act="close" aria-label="Close">${icon('x', 18)}</button></header>
      <label class="ae-field"><span>Link, key, code example or provider name</span>
        <textarea class="ae-input" name="text" rows="3" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="https://api.example.com/v1"></textarea></label>
      <div class="ae-suggest" hidden></div>
      <label class="ae-field"><span>API key</span>
        <input class="ae-input" name="key" type="password" autocomplete="off" spellcheck="false" placeholder="Leave empty if the text above includes it"></label>
      <p class="ae-note">Saved encrypted on this Flaptap server and sent only to this provider.</p>
      <div class="ae-found" aria-live="polite"></div>
      <footer></footer>
    </form>`;
    document.body.appendChild(host);
    host.addEventListener('click', onClick);
    host.addEventListener('input', onInput);
    host.addEventListener('change', onChange);
    host.addEventListener('submit', onSubmit);
    host.addEventListener('keydown', onKey);
    $('[name=text]').addEventListener('paste', () => setTimeout(() => looksComplete(draft.text) && void check(), 0));
    draw();
    $('[name=text]').focus();
  }

  function close() {
    if (!host) return;
    checks += 1;
    host.remove();
    host = null;
    draft = null;
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  }

  function foundHtml() {
    const r = draft.result;
    if (draft.checking) return '<div class="ae-callout"><span class="ae-spin" aria-hidden="true"></span>Checking the link</div>';
    if (draft.error) return `<div class="ae-callout is-error" role="alert">${icon('circle-alert', 16)}<p>${esc(draft.error)}</p></div>`;
    if (!r) return '';
    const steps = r.steps.map((s) => `<li class="${s.ok ? 'is-ok' : 'is-bad'}">${icon(s.ok ? 'check' : 'circle-alert', 14)}${esc(s.text)}</li>`).join('');
    const usable = r.status !== 'failed';
    return `<div class="ae-callout is-block ${r.status === 'ready' ? 'is-ok' : r.status === 'failed' ? 'is-error' : 'is-warn'}">
        <ul class="ae-steps">${steps}</ul>
        ${r.message ? `<p>${esc(r.message)}</p>` : ''}
        ${r.status === 'needs-key' && r.keyUrl ? `<a href="${esc(r.keyUrl)}" target="_blank" rel="noopener noreferrer">${esc(r.name)} documentation ${icon('arrow-up-right', 13)}</a>` : ''}
      </div>
      ${usable ? `<div class="ae-grid">
        <label class="ae-field"><span>Name</span><input class="ae-input" name="label" maxlength="60" value="${esc(draft.label)}"></label>
        <div class="ae-field"><span>Model</span><div class="ae-model" data-model-host></div></div>
      </div>
      <details class="ae-more"><summary>Connection details</summary><div class="ae-grid">
        <label class="ae-field is-wide"><span>Address</span><input class="ae-input" name="baseUrl" dir="ltr" spellcheck="false" value="${esc(r.baseUrl)}"></label>
        <label class="ae-field"><span>Format</span><select class="ae-input" name="format">${options(FORMATS, r.format)}</select></label>
        <label class="ae-field"><span>Key is sent as</span><select class="ae-input" name="authStyle">${options(AUTH, r.authStyle)}</select></label>
      </div></details>` : ''}`;
  }

  function draw() {
    if (!host) return;
    $('.ae-found').innerHTML = foundHtml();
    const picker = $('[data-model-host]');
    if (picker) {
      global.FlaptapAiModelPicker.mount(picker, {
        label: 'Model', models: draft.result.models, value: draft.model,
        onPick: (id) => {
          draft.model = id;
          draw();
        },
      });
    }
    const r = draft.result;
    const canSave = Boolean(r && r.status !== 'failed' && draft.model && (r.status !== 'needs-key' || draft.key));
    const saving = Boolean(draft.saving);
    $('footer').innerHTML = r && r.status !== 'failed'
      ? `<button type="button" class="ae-btn" data-act="save" ${canSave && !saving ? '' : 'disabled'}>${draft.saving === 'save' ? 'Saving' : 'Save'}</button>
         <button type="submit" class="ae-btn is-primary" ${canSave && !saving ? '' : 'disabled'}>${draft.saving === 'use' ? 'Saving' : 'Save and use'}</button>`
      : `<button type="submit" class="ae-btn is-primary" ${draft.checking || !(draft.text.trim() || draft.key) ? 'disabled' : ''}>${draft.checking ? 'Checking' : 'Check link'}</button>`;
  }

  async function check() {
    const id = ++checks;
    clearTimeout(suggestTimer);
    showSuggestions([]);
    draft.checking = true;
    draft.error = '';
    draft.result = null;
    draw();
    try {
      const result = await api('/connections/detect', { method: 'POST', body: { text: draft.text || draft.key, apiKey: draft.key } });
      if (id !== checks || !host) return;
      draft.result = result;
      draft.label = result.name;
      draft.model = result.model;
      if (result.foundKey) {
        // Move the key out of sight once it has been read.
        draft.key = result.foundKey;
        draft.text = result.baseUrl || draft.text;
        $('[name=key]').value = draft.key;
        $('[name=text]').value = draft.text;
      }
    } catch (err) {
      if (id !== checks || !host) return;
      if (err.status === 401) {
        close();
        report(err, 'Sign in to add a link.');
        return;
      }
      draft.error = err.message;
    }
    draft.checking = false;
    draw();
    if (draft.result?.status === 'needs-key' && !draft.key) $('[name=key]').focus();
  }

  async function save(use) {
    const r = draft.result;
    draft.saving = use ? 'use' : 'save';
    draft.error = '';
    draw();
    try {
      const saved = await api('/connections', {
        method: 'POST',
        body: {
          label: draft.label, providerId: r.providerId, baseUrl: r.baseUrl, format: r.format, authStyle: r.authStyle,
          apiKey: draft.key, model: draft.model, activate: use,
        },
      });
      const done = onSaved;
      close();
      done?.(saved, use);
    } catch (err) {
      if (!host) return;
      draft.saving = '';
      if (err.status === 401) {
        close();
        report(err, 'Sign in to add a link.');
        return;
      }
      draw();
      $('.ae-found').insertAdjacentHTML('beforeend', `<div class="ae-callout is-error" role="alert">${icon('circle-alert', 16)}<p>${esc(err.message)}</p></div>`);
    }
  }

  function showSuggestions(list) {
    draft.suggestions = list;
    const box = $('.ae-suggest');
    if (!box) return;
    box.hidden = list.length === 0;
    box.innerHTML = list
      .map((p) => `<button type="button" data-provider="${esc(p.name)}"><strong>${esc(p.name)}</strong><small dir="ltr">${esc(p.baseUrl.replace(/^https?:\/\//, ''))}</small></button>`)
      .join('');
  }

  function onInput(e) {
    const { name, value } = e.target;
    if (name === 'label') {
      draft.label = value;
      return;
    }
    if (name === 'baseUrl') {
      draft.result.baseUrl = value.trim();
      return;
    }
    if (name !== 'text' && name !== 'key') return;
    draft[name] = name === 'key' ? value.trim() : value;
    if (draft.result && !(name === 'key' && draft.result.status === 'needs-key')) {
      checks += 1;
      draft.result = null;
    }
    draft.error = '';
    draw();
    if (name !== 'text') return;
    clearTimeout(suggestTimer);
    const query = value.trim();
    if (query.length < 2 || /[/:=\n]/.test(query)) {
      showSuggestions([]);
      return;
    }
    suggestTimer = setTimeout(async () => {
      const found = await api(`/providers?q=${encodeURIComponent(query)}`).catch(() => null);
      if (host && draft.text.trim() === query) showSuggestions((found?.providers || []).slice(0, 5));
    }, 180);
  }

  function onChange(e) {
    if (e.target.name === 'format' || e.target.name === 'authStyle') draft.result[e.target.name] = e.target.value;
  }

  function onClick(e) {
    if (e.target === host) {
      if (!draft.text && !draft.key) close();
      return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') close();
    if (act === 'save') void save(false);
    const provider = e.target.closest('[data-provider]')?.dataset.provider;
    if (provider) {
      draft.text = provider;
      $('[name=text]').value = provider;
      void check();
    }
  }

  function onSubmit(e) {
    e.preventDefault();
    if (draft.checking || draft.saving) return;
    const r = draft.result;
    if (!r || r.status === 'failed') void check();
    else if (r.status === 'needs-key') void check().then(() => draft?.result?.status === 'ready' && draft.model && save(true));
    else if (draft.model) void save(true);
  }

  function onKey(e) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === 'Enter' && e.target.name === 'text' && !e.shiftKey) {
      e.preventDefault();
      if (draft.text.trim()) void check();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = [...host.querySelectorAll('button, input, textarea, select, summary, a[href]')].filter((n) => !n.disabled && n.offsetParent);
    const edge = e.shiftKey ? items[0] : items[items.length - 1];
    if (document.activeElement !== edge) return;
    e.preventDefault();
    (e.shiftKey ? items[items.length - 1] : items[0]).focus();
  }

  global.FlaptapAiLinkSheet = { open, close, FORMATS, AUTH, options };
})(window);
