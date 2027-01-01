/* ==========================================================================
   FLAPTAP FLOATING WINDOW
   Moves and resizes one rectangle with the mouse, touch or keyboard. It knows
   nothing about what the rectangle shows; the owner applies it.
   ========================================================================== */

(function () {
  'use strict';

  const SNAP = 18;
  const STEP = 16;
  /** A press that travels less than this is a click. */
  const DRAG_THRESHOLD = 4;

  const clamp = (value, min, max) => Math.max(min, Math.min(Math.max(min, max), value));
  const snap = (value, targets) => targets.find((target) => Math.abs(value - target) < SNAP) ?? value;

  /** Keeps a rectangle inside the bounds, shrinking it only when it cannot fit. */
  function fit(rect, bounds, min) {
    const w = clamp(rect.w, min.w, bounds.right - bounds.left);
    const h = clamp(rect.h, min.h, bounds.bottom - bounds.top);
    return { w, h, x: clamp(rect.x, bounds.left, bounds.right - w), y: clamp(rect.y, bounds.top, bounds.bottom - h) };
  }

  /** `edge` is any mix of n, s, e, w; the opposite edges stay where they are. */
  function resize(start, edge, dx, dy, bounds, min) {
    let { x, y, w, h } = start;
    if (edge.includes('e')) w = clamp(snap(x + w + dx, [bounds.right]), x + min.w, bounds.right) - x;
    if (edge.includes('s')) h = clamp(snap(y + h + dy, [bounds.bottom]), y + min.h, bounds.bottom) - y;
    if (edge.includes('w')) {
      const left = clamp(snap(x + dx, [bounds.left]), bounds.left, x + w - min.w);
      w += x - left;
      x = left;
    }
    if (edge.includes('n')) {
      const top = clamp(snap(y + dy, [bounds.top]), bounds.top, y + h - min.h);
      h += y - top;
      y = top;
    }
    return { x, y, w, h };
  }

  function move(start, dx, dy, bounds) {
    return {
      ...start,
      x: clamp(snap(start.x + dx, [bounds.left, bounds.right - start.w]), bounds.left, bounds.right - start.w),
      y: clamp(snap(start.y + dy, [bounds.top, bounds.bottom - start.h]), bounds.top, bounds.bottom - start.h),
    };
  }

  /**
   * @param {HTMLElement} root holds [data-window-grip] and [data-window-edge] elements
   * @param {{read: () => object, write: (rect: object) => void, commit: (rect: object) => void, bounds: () => object, min: () => object}} owner
   */
  function attach(root, owner) {
    root.addEventListener('pointerdown', (e) => {
      const edge = e.target.closest('[data-window-edge]')?.dataset.windowEdge;
      const grip = e.target.closest('[data-window-grip]');
      if (e.button !== 0 || (!edge && !grip) || (!edge && e.target.closest('button:not([data-window-grip])'))) return;
      const start = owner.read();
      const [bounds, min] = [owner.bounds(), owner.min()];
      let last = null;
      // On the window: a fast drag leaves the thin edge before the first move arrives.
      const onMove = (ev) => {
        const [dx, dy] = [ev.clientX - e.clientX, ev.clientY - e.clientY];
        if (!last && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        if (!last) {
          root.setPointerCapture(e.pointerId);
          document.body.classList.add('is-window-moving');
        }
        last = edge ? resize(start, edge, dx, dy, bounds, min) : move(start, dx, dy, bounds);
        owner.write(last);
      };
      const onEnd = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
        document.body.classList.remove('is-window-moving');
        if (!last) return;
        owner.commit(last);
        // The release after a drag must not count as a click on whatever is under it.
        window.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallow, true));
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    });

    // Buttons and images would otherwise start the browser's own drag and cancel ours.
    root.addEventListener('dragstart', (e) => e.preventDefault());

    root.addEventListener('keydown', (e) => {
      const delta = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[e.key];
      if (!delta || !e.target.closest('[data-window-grip]')) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = owner.read();
      const grown = { ...rect, w: rect.w + delta[0], h: rect.h + delta[1] };
      const next = e.shiftKey ? grown : { ...rect, x: rect.x + delta[0], y: rect.y + delta[1] };
      owner.commit(fit(next, owner.bounds(), owner.min()));
    });
  }

  const swallow = (e) => {
    e.stopPropagation();
    e.preventDefault();
  };

  window.FlaptapFloatingWindow = { attach, fit };
})();
