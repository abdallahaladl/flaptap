/* ==========================================================================
   FLAPTAP POPUP — SURFACE
   The one small window that opens from a button. It owns placement, motion,
   focus and dismissal; what is inside comes from choices.js or speed.js.
   A button with more than two states opens this and never cycles on click.
   ========================================================================== */

(function (global) {
  'use strict';

  const GAP = 10;
  const EDGE = 8;
  /** Longer than the closing transition in popup.css. */
  const EXIT_MS = 260;
  const PHONE = '(max-width: 640px)';

  let current = null;

  /** `anchor` is the button, or a function that finds it when the page redraws it. */
  const resolve = (anchor) => (typeof anchor === 'function' ? anchor() : anchor);

  function place() {
    if (!current) return;
    const { root } = current;
    const button = resolve(current.anchor);
    if (global.matchMedia(PHONE).matches || !button?.isConnected) return;
    const target = button.getBoundingClientRect();
    // Layout size: the opening animation scales the drawn box.
    const width = root.offsetWidth;
    const height = root.offsetHeight;
    const center = target.left + target.width / 2;
    const left = Math.max(EDGE, Math.min(global.innerWidth - width - EDGE, center - width / 2));
    const above = target.bottom + GAP + height > global.innerHeight - EDGE && target.top - GAP - height >= EDGE;
    const top = above ? target.top - GAP - height : Math.max(EDGE, Math.min(global.innerHeight - height - EDGE, target.bottom + GAP));
    root.style.left = `${Math.round(left)}px`;
    root.style.top = `${Math.round(top)}px`;
    // It grows out of the button that opened it.
    root.style.transformOrigin = `${Math.round(center - left)}px ${above ? '100%' : '0'}`;
    root.style.setProperty('--fp-from', above ? '8px' : '-8px');
  }

  function open({ anchor, label, role = 'dialog', className = '', content, update = () => {} }) {
    close();
    const root = document.createElement('div');
    root.className = `fp ${className}`.trim();
    root.popover = 'manual';
    root.setAttribute('role', role);
    root.setAttribute('aria-label', label);
    root.append(content);
    document.body.append(root);
    current = { root, anchor, update };
    root.showPopover();
    resolve(anchor)?.setAttribute('aria-expanded', 'true');
    update();
    place();
    // Keys pressed inside must not reach the page's own shortcuts.
    root.addEventListener('keydown', (e) => e.key !== 'Escape' && e.stopPropagation());
    return root;
  }

  function close({ restoreFocus = false } = {}) {
    if (!current) return false;
    const { root, anchor } = current;
    const button = resolve(anchor);
    current = null;
    root.hidePopover();
    setTimeout(() => root.remove(), EXIT_MS);
    button?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) button?.focus({ preventScroll: true });
    return true;
  }

  /** True when any popup is open, or the one that belongs to `button`. */
  const isOpen = (button) => Boolean(current && (!button || resolve(current.anchor) === button));

  /** Opens from its button, or closes when that button is pressed again. */
  const toggle = (anchor, show) => (isOpen(resolve(anchor)) ? close() : show());

  /** The value changed elsewhere, for example with a shortcut. */
  const sync = () => current?.update();

  document.addEventListener('pointerdown', (e) => {
    if (!current || current.root.contains(e.target) || resolve(current.anchor)?.contains(e.target)) return;
    close();
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !current) return;
    e.preventDefault();
    // One press closes one thing: whatever is under the popup stays open.
    e.stopImmediatePropagation();
    close({ restoreFocus: true });
  }, true);

  // A click inside the video frame never reaches this page.
  global.addEventListener('blur', () => close());
  global.addEventListener('resize', place);

  global.FlaptapPopup = { open, close, toggle, isOpen, sync };
})(window);
