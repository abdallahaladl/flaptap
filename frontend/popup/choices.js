/* ==========================================================================
   FLAPTAP POPUP — CHOICES
   A short list where every option says what it does. With a `value`, one is
   always chosen. Without one, the options are actions and run once.
   ========================================================================== */

(function (global) {
  'use strict';

  /** Long enough to see the choice land before the popup leaves. */
  const LAND_MS = 240;
  const popup = global.FlaptapPopup;
  const { escapeHtml } = global.FlaptapUtils;

  const row = (role) => ({ id, icon, badge, label, help }) => `
    <button type="button" class="fp-choice" role="${role}" data-fp-choice="${escapeHtml(id)}">
      <span class="fp-choice-icon" aria-hidden="true">${icon ? global.FlaptapIcon(icon) : escapeHtml(badge || '')}</span>
      <span class="fp-choice-text"><strong>${escapeHtml(label)}</strong>${help ? `<small>${escapeHtml(help)}</small>` : ''}</span>
      <svg class="fp-choice-check" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" pathLength="1"/></svg>
    </button>`;

  /** @param {{anchor, title: string, options: {id, icon?, badge?, label, help?}[], value?: string, onPick: (id: string) => void}} config */
  function choose({ anchor, title, options, value, onPick }) {
    const picksValue = value !== undefined;
    const list = document.createElement('div');
    list.className = 'fp-choices';
    list.innerHTML = `${picksValue ? `<p class="fp-title">${escapeHtml(title)}</p><i class="fp-glide" aria-hidden="true"></i>` : ''}${options.map(row(picksValue ? 'menuitemradio' : 'menuitem')).join('')}`;
    const buttons = [...list.querySelectorAll('.fp-choice')];
    let chosen = value;

    function select(id) {
      if (!picksValue) return;
      chosen = id;
      buttons.forEach((button) => {
        const on = button.dataset.fpChoice === id;
        button.setAttribute('aria-checked', String(on));
        if (!on) return;
        list.style.setProperty('--fp-y', `${button.offsetTop}px`);
        list.style.setProperty('--fp-h', `${button.offsetHeight}px`);
      });
    }

    list.addEventListener('click', (e) => {
      const id = e.target.closest('.fp-choice')?.dataset.fpChoice;
      if (!id) return;
      if (!picksValue) {
        popup.close({ restoreFocus: true });
        return void onPick(id);
      }
      select(id);
      onPick(id);
      setTimeout(() => list.closest(':popover-open') && popup.close({ restoreFocus: true }), LAND_MS);
    });

    list.addEventListener('keydown', (e) => {
      const at = buttons.indexOf(document.activeElement);
      const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      buttons.at(to % buttons.length).focus();
    });

    popup.open({ anchor, label: title, role: 'menu', className: picksValue ? '' : 'is-actions', content: list, update: () => select(chosen) });
    (buttons.find((button) => button.getAttribute('aria-checked') === 'true') || buttons[0]).focus({ preventScroll: true });
  }

  global.FlaptapPopup.choose = (config) => popup.toggle(config.anchor, () => choose(config));
})(window);
