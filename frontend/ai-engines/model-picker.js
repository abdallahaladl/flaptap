/* ==========================================================================
   AI ENGINES — MODEL PICKER (ai-engines/model-picker.js)
   A searchable model list that also accepts any model name typed by hand,
   because some providers do not publish what they offer.
   ========================================================================== */
(function (global) {
  'use strict';

  const { esc, icon } = global.FlaptapAiEngines.kit;
  const MAX_ROWS = 120;

  const tokens = (n) => (n >= 1e6 ? `${Math.round(n / 1e5) / 10}M` : `${Math.round(n / 1000)}K`);
  const money = (n) => `$${Number(n.toFixed(n < 0.1 ? 3 : 2))}`;

  function facts(m) {
    return [
      m.contextTokens ? `${tokens(m.contextTokens)} context` : '',
      m.costInput !== undefined && m.costOutput !== undefined
        ? m.costInput || m.costOutput
          ? `${money(m.costInput)} in, ${money(m.costOutput)} out per 1M`
          : 'Free'
        : '',
      m.vision ? 'Reads images' : '',
      m.choices?.length ? `Effort: ${m.choices.join(', ')}` : '',
      m.expiresAt ? `Ends ${m.expiresAt}` : '',
    ].filter(Boolean).join(' · ');
  }

  function mount(host, options) {
    const { models, value, emptyLabel, onPick, label } = options;
    let open = false;
    let query = '';
    let at = 0;
    const current = models.find((m) => m.id === value);

    function matches() {
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      const found = models.filter((m) => words.every((w) => `${m.name} ${m.id}`.toLowerCase().includes(w)));
      if (words.length === 0) found.sort((a, b) => Number(Boolean(b.recommended)) - Number(Boolean(a.recommended)));
      const rows = found.slice(0, MAX_ROWS).map((m) => ({ id: m.id, name: m.name, note: facts(m), tag: m.recommended ? 'Recommended' : '' }));
      const typed = query.trim();
      if (typed && !models.some((m) => m.id === typed)) rows.push({ id: typed, name: `Use “${typed}”`, note: 'Type the name exactly as the provider writes it.', tag: '' });
      if (!typed && emptyLabel) rows.unshift({ id: '', name: emptyLabel, note: '', tag: '' });
      return { rows, hidden: found.length - Math.min(found.length, MAX_ROWS) };
    }

    function draw() {
      const { rows, hidden } = matches();
      at = Math.min(at, Math.max(0, rows.length - 1));
      const list = host.querySelector('.ae-model-list');
      if (!list) return;
      list.innerHTML =
        rows
          .map(
            (row, i) => `<button type="button" role="option" tabindex="-1" aria-selected="${row.id === value}" class="${i === at ? 'is-at' : ''}" data-model="${esc(row.id)}">
              <span><strong>${esc(row.name)}</strong>${row.name !== row.id && row.id && !row.name.startsWith('Use “') ? `<code>${esc(row.id)}</code>` : ''}${row.note ? `<small>${esc(row.note)}</small>` : ''}</span>
              ${row.tag ? `<em>${row.tag}</em>` : ''}${row.id === value ? icon('check', 15) : ''}
            </button>`,
          )
          .join('') + (hidden > 0 ? `<p class="ae-note">${hidden} more. Keep typing to narrow the list.</p>` : '');
      list.querySelector('.is-at')?.scrollIntoView({ block: 'nearest' });
    }

    function choose(id) {
      open = false;
      render();
      host.querySelector('.ae-model-button')?.focus({ preventScroll: true });
      if (id !== value) onPick(id);
    }

    function render() {
      const shown = current?.name || value || emptyLabel || 'Choose a model';
      host.innerHTML = `<button type="button" class="ae-model-button" aria-haspopup="dialog" aria-expanded="${open}" aria-label="${esc(label)}: ${esc(shown)}">
          <span>${esc(shown)}${current && current.name !== current.id ? `<code>${esc(current.id)}</code>` : ''}</span>${icon('chevron-down', 14)}
        </button>
        ${open ? `<div class="ae-model-panel" role="dialog" aria-label="${esc(label)}">
          <input type="search" class="ae-input" placeholder="Search or type a model name" aria-label="Search models" autocomplete="off" spellcheck="false" value="${esc(query)}">
          <div class="ae-model-list" role="listbox" aria-label="${esc(label)}"></div>
        </div>` : ''}`;
      draw();
    }

    host.onclick = (e) => {
      if (e.target.closest('.ae-model-button')) {
        open = !open;
        query = '';
        at = 0;
        render();
        if (open) host.querySelector('input').focus();
        return;
      }
      const row = e.target.closest('[data-model]');
      if (row) choose(row.dataset.model);
    };
    host.oninput = (e) => {
      query = e.target.value;
      at = 0;
      draw();
      e.stopPropagation();
    };
    host.onkeydown = (e) => {
      if (!open) return;
      const { rows } = matches();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        at = (at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % Math.max(1, rows.length);
        draw();
      } else if (e.key === 'Enter' && e.target.matches('input')) {
        e.preventDefault();
        if (rows[at]) choose(rows[at].id);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        open = false;
        render();
        host.querySelector('.ae-model-button').focus();
      }
    };
    host.onfocusout = (e) => {
      if (!open || host.contains(e.relatedTarget) || !e.relatedTarget) return;
      open = false;
      render();
    };
    render();
  }

  global.FlaptapAiModelPicker = { mount };
})(window);
