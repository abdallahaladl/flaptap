/* ==========================================================================
   FLAPTAP POPUP — PICTURE ZOOM
   How close the picture is and which part of it shows. The player says what
   the zoom is now and applies what is chosen here.
   ========================================================================== */

(function (global) {
  'use strict';

  const MAX = 10;
  const STEP = 0.25;
  const PRESETS = [1, 2, 3, 4, 6, 10];
  const popup = global.FlaptapPopup;
  const icon = (name) => global.FlaptapIcon(name);

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const percent = (scale) => `${Math.round(scale * 100)}%`;
  /** Each step of the slider multiplies, so 1x to 2x gets as much room as 5x to 10x. */
  const toSlider = (scale) => (Math.log(scale) / Math.log(MAX)) * 100;
  const fromSlider = (value) => MAX ** (value / 100);

  /**
   * @param {{anchor, labels: Record<'title'|'reset'|'mouth'|'face'|'map'|'closer'|'wider', string>,
   *   get: () => {scale: number, x: number, y: number, focus: 'mouth'|'face'|null},
   *   setScale: (scale: number) => void, focusOn: (name: 'mouth'|'face') => void,
   *   moveTo: (x: number, y: number) => void}} config `x` and `y` are the centre of the view, 0 to 1.
   */
  function show({ anchor, labels, get, setScale, focusOn, moveTo }) {
    const panel = document.createElement('div');
    panel.className = 'fp-speed fp-zoom';
    panel.innerHTML = `
      <div class="fp-speed-head"><p class="fp-title">${labels.title}</p><button type="button" class="fp-link" data-fp-scale="1">${labels.reset}</button></div>
      <div class="fp-speed-dial">
        <button type="button" class="fp-round" data-fp-step="-1" aria-label="${labels.wider}">${icon('minus')}</button>
        <output class="fp-speed-value ltr-num"></output>
        <button type="button" class="fp-round" data-fp-step="1" aria-label="${labels.closer}">${icon('plus')}</button>
      </div>
      <input type="range" class="fp-range" min="0" max="100" step="0.5" aria-label="${labels.title}" />
      <div class="fp-presets" role="group" aria-label="${labels.title}">
        ${PRESETS.map((scale) => `<button type="button" class="ltr-num" data-fp-scale="${scale}">${percent(scale)}</button>`).join('')}
      </div>
      <div class="fp-tiles">
        <button type="button" class="fp-tile" data-fp-focus="mouth" title="Z">${icon('mouth')}<span>${labels.mouth}</span></button>
        <button type="button" class="fp-tile" data-fp-focus="face" title="Shift+Z">${icon('face')}<span>${labels.face}</span></button>
        <div class="fp-map" role="img" aria-label="${labels.map}" title="${labels.map}"><i></i></div>
      </div>`;
    const range = panel.querySelector('.fp-range');
    const map = panel.querySelector('.fp-map');

    function update() {
      const { scale, x, y, focus } = get();
      panel.querySelector('.fp-speed-value').textContent = percent(scale);
      panel.querySelector('.fp-link').toggleAttribute('data-off', scale < 1.005);
      panel.querySelector('[data-fp-step="-1"]').disabled = scale < 1.005;
      panel.querySelector('[data-fp-step="1"]').disabled = scale > MAX - 0.005;
      const at = toSlider(scale);
      if (!range.matches(':active')) range.value = String(at);
      range.style.setProperty('--fill', `${at}%`);
      range.setAttribute('aria-valuetext', percent(scale));
      panel.querySelectorAll('.fp-presets button').forEach((button) =>
        button.setAttribute('aria-pressed', String(Math.abs(Number(button.dataset.fpScale) - scale) < 0.03)));
      panel.querySelectorAll('[data-fp-focus]').forEach((button) =>
        button.setAttribute('aria-pressed', String(button.dataset.fpFocus === focus)));
      map.style.setProperty('--size', `${100 / scale}%`);
      map.style.setProperty('--x', `${(x - 0.5 / scale) * 100}%`);
      map.style.setProperty('--y', `${(y - 0.5 / scale) * 100}%`);
      map.toggleAttribute('data-movable', scale > 1.005);
    }

    panel.addEventListener('click', (e) => {
      const button = e.target.closest('button');
      if (!button) return;
      const { fpScale, fpStep, fpFocus } = button.dataset;
      if (fpFocus) focusOn(fpFocus);
      else setScale(clamp(fpScale ? Number(fpScale) : get().scale + Number(fpStep) * STEP, 1, MAX));
      update();
    });
    range.addEventListener('input', () => setScale(fromSlider(Number(range.value))));

    const aim = (e) => {
      const box = map.getBoundingClientRect();
      moveTo(clamp((e.clientX - box.left) / box.width, 0, 1), clamp((e.clientY - box.top) / box.height, 0, 1));
    };
    map.addEventListener('pointerdown', (e) => {
      map.setPointerCapture(e.pointerId);
      aim(e);
    });
    map.addEventListener('pointermove', (e) => map.hasPointerCapture(e.pointerId) && aim(e));

    popup.open({ anchor, label: labels.title, content: panel, update });
  }

  global.FlaptapPopup.zoom = (config) => popup.toggle(config.anchor, () => show(config));
})(window);
