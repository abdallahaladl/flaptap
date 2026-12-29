/* ==========================================================================
   FLAPTAP POPUP — PLAYBACK SPEED
   The only speed control in the app. Every speed button opens this one; the
   feature behind it says what the speed applies to and how to read and set it.
   ========================================================================== */

(function (global) {
  'use strict';

  const MIN = 0.25;
  const MAX = 2;
  const STEP = 0.05;
  const PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2];
  const popup = global.FlaptapPopup;
  const icon = (name) => global.FlaptapIcon(name);

  /** Steps of 0.05 are not exact in binary. */
  const snap = (value) => Math.max(MIN, Math.min(MAX, Math.round(value / STEP) * STEP));
  const same = (a, b) => Math.abs(a - b) < 0.001;
  /** 1 → "1x", 0.75 → "0.75x" */
  const format = (value) => `${Number(Number(value).toFixed(2))}x`;

  /** @param {{anchor, title: string, note?: string, get: () => number, set: (speed: number) => void}} config */
  function show({ anchor, title, note = '', get, set }) {
    const panel = document.createElement('div');
    panel.className = 'fp-speed';
    panel.innerHTML = `
      <div class="fp-speed-head"><p class="fp-title"></p><button type="button" class="fp-link" data-fp-speed="1">Reset</button></div>
      <div class="fp-speed-dial">
        <button type="button" class="fp-round" data-fp-step="-1" aria-label="Slower">${icon('minus')}</button>
        <output class="fp-speed-value ltr-num"></output>
        <button type="button" class="fp-round" data-fp-step="1" aria-label="Faster">${icon('plus')}</button>
      </div>
      <input type="range" class="fp-range" min="${MIN}" max="${MAX}" step="${STEP}" aria-label="Speed" />
      <div class="fp-presets" role="group" aria-label="Common speeds">
        ${PRESETS.map((speed) => `<button type="button" class="ltr-num" data-fp-speed="${speed}">${format(speed)}</button>`).join('')}
      </div>
      <p class="fp-note"></p>`;
    panel.querySelector('.fp-title').textContent = title;
    panel.querySelector('.fp-note').textContent = note;
    panel.querySelector('.fp-note').hidden = !note;
    const range = panel.querySelector('.fp-range');

    function update() {
      const speed = Number(get()) || 1;
      panel.querySelector('.fp-speed-value').textContent = `${speed.toFixed(2)}x`;
      panel.querySelector('.fp-link').toggleAttribute('data-off', same(speed, 1));
      panel.querySelector('[data-fp-step="-1"]').disabled = speed <= MIN + 0.001;
      panel.querySelector('[data-fp-step="1"]').disabled = speed >= MAX - 0.001;
      range.value = String(speed);
      range.style.setProperty('--fill', `${((speed - MIN) / (MAX - MIN)) * 100}%`);
      panel.querySelectorAll('.fp-presets button').forEach((button) =>
        button.setAttribute('aria-pressed', String(same(Number(button.dataset.fpSpeed), speed))));
    }

    function apply(speed) {
      set(Number(snap(speed).toFixed(2)));
      update();
    }

    panel.addEventListener('click', (e) => {
      const button = e.target.closest('[data-fp-step], [data-fp-speed]');
      if (!button) return;
      apply(button.dataset.fpSpeed ? Number(button.dataset.fpSpeed) : get() + Number(button.dataset.fpStep) * STEP);
    });
    range.addEventListener('input', () => apply(Number(range.value)));

    popup.open({ anchor, label: title, content: panel, update });
  }

  global.FlaptapPopup.speed = (config) => popup.toggle(config.anchor, () => show(config));
  global.FlaptapPopup.formatSpeed = format;
})(window);
