/* ==========================================================================
   FLAPTAP POPUP — SETTINGS
   A short list of settings, one control per line: a switch, a stepper or a
   pick between two. Things that run at once are tiles. Every value is read
   from the feature, so a shortcut and this window never disagree.
   ========================================================================== */

(function (global) {
  'use strict';

  const popup = global.FlaptapPopup;
  const { escapeHtml } = global.FlaptapUtils;
  const icon = (name) => global.FlaptapIcon(name);

  const CONTROLS = {
    toggle: () => '<i class="fp-switch" aria-hidden="true"></i>',
    stepper: ({ less, more }) => `
      <span class="fp-stepper" dir="ltr">
        <button type="button" data-fp-step="-1" aria-label="${escapeHtml(less)}">${icon('minus')}</button>
        <output class="ltr-num"></output>
        <button type="button" data-fp-step="1" aria-label="${escapeHtml(more)}">${icon('plus')}</button>
      </span>`,
    pick: ({ options, label }) => `
      <span class="fp-pick" role="group" aria-label="${escapeHtml(label)}">
        ${options.map((o) => `<button type="button" data-fp-value="${escapeHtml(o.id)}">${escapeHtml(o.label)}</button>`).join('')}
      </span>`,
  };

  const text = ({ label, help, keys }) => `
    <span class="fp-row-text"><span class="fp-row-label">${escapeHtml(label)}${keys ? `<kbd>${escapeHtml(keys)}</kbd>` : ''}</span>${help ? `<small>${escapeHtml(help)}</small>` : ''}</span>`;

  function rowHtml(item, id) {
    const inner = `${icon(item.icon)}${text(item)}${CONTROLS[item.kind](item)}`;
    // The whole line turns a switch on and off; other lines hold their own buttons.
    return item.kind === 'toggle'
      ? `<button type="button" class="fp-row" role="switch" data-fp-item="${id}">${inner}</button>`
      : `<div class="fp-row" data-fp-item="${id}">${inner}</div>`;
  }

  const tileHtml = (item, id) => `<button type="button" class="fp-tile" data-fp-item="${id}"${item.keys ? ` title="${escapeHtml(item.keys)}"` : ''}>${icon(item.icon)}<span></span></button>`;

  /**
   * @param {{anchor, title: string, groups: {tiles?: object[], rows?: object[], note?: () => string}[]}} config
   *   tile: {icon, label: () => string, keys?, disabled?: () => boolean, run}
   *   row:  {kind: 'toggle'|'stepper'|'pick', icon, label, help?, keys?, get, set, ...}
   */
  function show({ anchor, title, groups }) {
    const items = groups.flatMap((group) => [...(group.tiles || []), ...(group.rows || [])]);
    const idOf = (item) => items.indexOf(item);
    const panel = document.createElement('div');
    panel.className = 'fp-settings';
    panel.innerHTML = `<p class="fp-title">${escapeHtml(title)}</p>${groups.map((group, at) => `
      <div class="fp-group">
        ${group.tiles ? `<div class="fp-tiles">${group.tiles.map((item) => tileHtml(item, idOf(item))).join('')}</div>` : ''}
        ${(group.rows || []).map((item) => rowHtml(item, idOf(item))).join('')}
        ${group.note ? `<p class="fp-note" data-fp-note="${at}"></p>` : ''}
      </div>`).join('')}`;
    const elements = [...panel.querySelectorAll('[data-fp-item]')].map((el) => [el, items[Number(el.dataset.fpItem)]]);

    function update() {
      elements.forEach(([el, item]) => {
        if (item.run) {
          el.querySelector('span').textContent = item.label();
          el.disabled = Boolean(item.disabled?.());
          return;
        }
        const value = item.get();
        if (item.kind === 'toggle') el.setAttribute('aria-checked', String(value));
        if (item.kind === 'pick') {
          el.querySelectorAll('[data-fp-value]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.fpValue === value)));
        }
        if (item.kind === 'stepper') {
          el.querySelector('output').textContent = item.format(value);
          el.querySelector('[data-fp-step="-1"]').disabled = value <= item.min;
          el.querySelector('[data-fp-step="1"]').disabled = value >= item.max;
        }
      });
      panel.querySelectorAll('[data-fp-note]').forEach((note) => {
        note.textContent = groups[Number(note.dataset.fpNote)].note();
        note.hidden = !note.textContent;
      });
    }

    panel.addEventListener('click', (e) => {
      const [, item] = elements.find(([el]) => el.contains(e.target)) || [];
      const button = e.target.closest('button');
      if (!item || !button) return;
      if (item.run) item.run();
      else if (item.kind === 'toggle') item.set(!item.get());
      else if (item.kind === 'pick') item.set(button.dataset.fpValue);
      else item.set(item.get() + Number(button.dataset.fpStep) * item.step);
      update();
    });

    popup.open({ anchor, label: title, className: 'is-settings', content: panel, update });
  }

  global.FlaptapPopup.settings = (config) => popup.toggle(config.anchor, () => show(config));
})(window);
