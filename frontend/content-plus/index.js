/* ==========================================================================
   CONTENT PLUS — SHELL
   Chooses the page (/plus or /plus/:id), passes clicks to it and keeps the one
   live connection open while Content Plus is on screen.
   ========================================================================== */
(function (global) {
  'use strict';

  const SECTION = 'content-plus';

  const navigate = (id) => global.FlaptapRouter.navigate(SECTION, { noteId: id || '' });
  const home = global.FlaptapContentPlusHome.create({ navigate });
  const source = global.FlaptapContentPlusSource.create({ navigate, home });
  let page = null;
  let bound = false;

  const live = global.FlaptapContentPlusLive.create({
    onEvent: (event) => page?.onEvent(event),
    onState(connected, again) {
      if (page === source) source.setLive(connected);
      if (again) page?.refresh();
    },
  });

  const root = () => document.getElementById('cp-root');
  const isShown = () => Boolean(page);

  function onClick(event) {
    const control = event.target.closest('[data-act]');
    const action = control && page?.actions[control.dataset.act];
    if (!action) return;
    // Command-click and middle click keep opening a new tab.
    if (control.matches('a') && (event.metaKey || event.ctrlKey || event.shiftKey || event.button)) return;
    if (control.matches('a')) event.preventDefault();
    action(control);
  }

  /** Arrow keys move between tabs, as in every tab list. */
  function onKeydown(event) {
    const tab = event.target.closest('[role="tab"]');
    if (!tab || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    [...tab.parentElement.children].find((other) => other !== tab).click();
  }

  /** Image errors do not bubble, so this listens on the way down. */
  function onImageError({ target }) {
    if (target.tagName !== 'IMG') return;
    const { fallback } = target.dataset;
    if (fallback && target.src !== fallback) {
      target.dataset.fallback = '';
      target.src = fallback;
    } else target.remove();
  }

  function bind() {
    if (bound) return;
    bound = true;
    root().addEventListener('click', onClick);
    root().addEventListener('keydown', onKeydown);
    root().addEventListener('error', onImageError, true);
    global.addEventListener('online', () => page?.refresh());
    global.addEventListener('pageshow', (event) => event.persisted && page?.refresh());
    global.addEventListener('flaptap:auth-changed', () => isShown() && init(global.FlaptapRouter.getCurrentRoute()));
  }

  function init(route) {
    bind();
    const id = route?.noteId || '';
    const signedIn = Boolean(global.FlaptapWorkspace.getUser());
    page?.leave();
    page = id && signedIn ? source : home;
    page.enter(root(), id);
    if (signedIn) live.open(id);
    else live.close();
  }

  function onDeactivate() {
    if (!page) return;
    page.leave();
    page = null;
    live.close();
    global.FlaptapPopup.close();
    root().replaceChildren();
  }

  global.FlaptapContentPlus = {
    init,
    onSectionEnter: init,
    onDeactivate,
    onRouteChange: (route) => (route.section === SECTION ? init(route) : onDeactivate()),
  };
})(window);
