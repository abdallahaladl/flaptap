/* ==========================================================================
   DIALOGUES AND PHONETICS
   Two pages that work the same way: say what to practice, get a lesson, and
   find the earlier ones below.
   ========================================================================== */
(function (global) {
  'use strict';

  const Shell = global.FlaptapShell;
  const Lessons = global.FlaptapLessons;

  const PAGES = {
    dialogue: { track: 'street_talk', address: '/api/tracks/street-talk/start', field: 'scenario' },
    pronunciation: { track: 'phonetics', address: '/api/tracks/phonetics/drill', field: 'topic' },
  };

  function createPage(section, { track, address, field }) {
    const root = document.getElementById(`section-${section}`);
    const slot = (name) => root.querySelector(`[data-slot="${name}"]`);
    const input = root.querySelector('[name="request"]');

    function render() {
      const isGuest = !Shell.state.user;
      const items = Lessons.all().filter((item) => item.track === track);
      slot('count').textContent = items.length ? String(items.length) : '';
      slot('grid').innerHTML = items.map(Lessons.cardHtml).join('');
      slot('empty').hidden = items.length > 0 || (!isGuest && !Lessons.isLoaded());
    }

    async function create(request) {
      await Shell.withButtonLoading(root.querySelector('[type="submit"]'), Shell.t('generating'), async () => {
        try {
          const lesson = await Shell.apiFetch(address, { method: 'POST', body: JSON.stringify({ [field]: request }) });
          global.location.assign(Lessons.studioUrl(lesson));
        } catch (error) {
          Shell.showToast(error.message);
        }
      });
    }

    slot('form').addEventListener('submit', (event) => {
      event.preventDefault();
      const request = input.value.trim();
      if (!request) return input.focus();
      if (Shell.requireAuth({ type: section, request })) void create(request);
    });
    ['flaptap:lessons-changed', 'flaptap:ui-lang-changed'].forEach((name) => global.addEventListener(name, render));
    global.FlaptapAiEngines.mount(slot('engine'));

    return {
      async open() {
        render();
        await Lessons.load();
      },
      resume({ request }) {
        input.value = request;
        return create(request);
      },
    };
  }

  for (const [section, page] of Object.entries(PAGES)) Shell.feature(section, createPage(section, page));
})(window);
