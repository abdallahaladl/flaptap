/* ==========================================================================
   ROUTER
   Moves between the pages listed in routes.js, keeps the address, the title,
   the sidebar, the tabs and the path bar in step, and runs the sidebar itself.
   ========================================================================== */
(function (global) {
  'use strict';

  const R = global.FlaptapRoutes;
  const RAIL_KEY = 'flaptap_sidebar_collapsed';
  const tabKey = (hub) => `flaptap_tab_${hub}`;

  /** Filters that a page keeps in its address, as option name -> [query name, default]. */
  const QUERY = {
    'learning-library': { domainId: ['domain', 'natural_american_english'] },
    vocabulary: { filter: ['filter', 'all'] },
    settings: { track: ['track', 'all'], cache: ['cache', 'all'] },
  };

  const listeners = new Set();
  let translate = (key, fallback) => fallback;
  let bound = false;

  const store = {
    get(key) {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, value);
      } catch {}
    },
  };

  /* ---------- Addresses --------------------------------------------------- */

  function parseLocation(loc = global.location) {
    const searchParams = new URLSearchParams(loc.search || '');
    const found = R.resolve(loc.pathname) || { section: 'home', view: '', id: '' };
    return {
      section: R.tabOf(found.section, store.get(tabKey(found.section))),
      subview: found.view || searchParams.get('view') || '',
      noteId: found.id,
      domainId: searchParams.get('domain') || '',
      searchParams,
    };
  }

  function buildUrl(section, options = {}) {
    const query = new URLSearchParams();
    const path = R.buildPath(section, options.subview, options.noteId);
    // A view without an address of its own, such as the flashcards, lives in the query.
    if (options.subview && !options.noteId && path === R.PAGES[section].path) query.set('view', options.subview);
    for (const [option, [name, standard]] of Object.entries(QUERY[section] || {})) {
      if (options[option] && options[option] !== standard) query.set(name, options[option]);
    }
    for (const [name, value] of Object.entries(options.extraQuery || {})) {
      if (value !== undefined && value !== null && String(value) !== '') query.set(name, String(value));
    }
    const rest = query.toString();
    return rest ? `${path}?${rest}` : path;
  }

  function writeAddress(url, replace) {
    if (url === `${global.location.pathname}${global.location.search}`) return;
    global.history[replace ? 'replaceState' : 'pushState']({}, '', url);
  }

  /* ---------- Title, sidebar, tabs and path bar --------------------------- */

  const titleOf = (section) => translate(R.PAGES[section].label, R.PAGES[section].title);

  function trailOf(route) {
    const page = R.PAGES[route.section];
    const viewTitle = page.viewTitles?.[route.subview];
    return [
      page.hub && { section: page.hub, title: titleOf(page.hub) },
      { section: route.section, title: titleOf(route.section) },
      viewTitle && { title: translate(viewTitle, viewTitle) },
    ].filter(Boolean);
  }

  function markCurrent(selector, section, reveal) {
    document.querySelectorAll(selector).forEach((link) => {
      const isCurrent = link.dataset.routeSection === section;
      link.classList.toggle('active', isCurrent);
      if (isCurrent) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
      if (isCurrent && reveal) link.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }

  function renderPathBar(trail) {
    const bar = document.getElementById('topbar-breadcrumb');
    if (!bar) return;
    bar.replaceChildren(
      ...trail.flatMap((step, i) => {
        const isLast = i === trail.length - 1;
        const el = document.createElement(isLast ? 'span' : 'a');
        el.className = isLast ? 'crumb-current' : 'crumb-parent';
        el.textContent = step.title;
        if (isLast) return [el];
        el.href = R.PAGES[step.section].path;
        el.dataset.routeSection = step.section;
        const next = document.createElement('span');
        next.className = 'crumb-sep';
        next.setAttribute('aria-hidden', 'true');
        next.innerHTML = global.FlaptapIcon?.('chevron-right') || '';
        return [el, next];
      }),
    );
  }

  function refreshChrome(route = parseLocation(), { reveal = false } = {}) {
    const trail = trailOf(route);
    document.title =
      route.section === 'home' ? 'Flaptap' : `${trail.slice(-2).map((step) => step.title).join(' · ')} | Flaptap`;
    const root = document.documentElement;
    root.dataset.activeSection = route.section;
    root.dataset.activeNav = R.navSectionOf(route.section);
    markCurrent('.app-sidebar [data-route-section]:not(.brand-link)', R.navSectionOf(route.section), reveal);
    markCurrent('.hub-tabs [data-route-section]', route.section, true);
    renderPathBar(trail);
  }

  /* ---------- Moving ------------------------------------------------------ */

  function arrive(route, meta) {
    const { hub } = R.PAGES[route.section];
    if (hub) store.set(tabKey(hub), route.section);
    refreshChrome(route, { reveal: meta.source === 'popstate' });
    listeners.forEach((listener) => listener(route, meta));
    return route;
  }

  function navigate(target, options = {}) {
    const named = R.sectionFor(target) || 'home';
    const section = R.tabOf(named, store.get(tabKey(named)));
    writeAddress(buildUrl(section, options), options.replace);
    closeDrawer();
    return arrive(parseLocation(), { source: 'navigate' });
  }

  /** Changes the address of the page that is already open, without opening it again. */
  function updateSubroute(section, options = {}) {
    if (parseLocation().section !== section) return;
    writeAddress(buildUrl(section, options), options.replace);
    refreshChrome();
  }

  /* ---------- Sidebar ----------------------------------------------------- */

  function setRail(isRail) {
    document.documentElement.toggleAttribute('data-sidebar', false);
    if (isRail) document.documentElement.dataset.sidebar = 'collapsed';
    store.set(RAIL_KEY, isRail ? '1' : '0');
    const button = document.getElementById('sidebar-collapse-btn');
    button?.setAttribute('aria-expanded', String(!isRail));
    if (button) button.title = `${isRail ? 'Expand' : 'Collapse'} sidebar (Cmd+B)`;
  }

  const toggleRail = () => setRail(document.documentElement.dataset.sidebar !== 'collapsed');

  function setDrawer(isOpen) {
    document.getElementById('app-sidebar')?.classList.toggle('is-mobile-open', isOpen);
    const backdrop = document.getElementById('sidebar-backdrop');
    if (backdrop) backdrop.hidden = !isOpen;
    document.getElementById('mobile-nav-btn')?.setAttribute('aria-expanded', String(isOpen));
  }

  const closeDrawer = () => setDrawer(false);

  /** Arrow keys, Home and End walk through the links of one navigation list. */
  function walkLinks(e) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step && e.key !== 'Home' && e.key !== 'End') return;
    const links = [...e.currentTarget.querySelectorAll('[data-route-section]')];
    const at = links.indexOf(document.activeElement);
    if (at < 0) return;
    e.preventDefault();
    const next = step ? (at + step + links.length) % links.length : e.key === 'Home' ? 0 : links.length - 1;
    links[next].focus();
  }

  function bind() {
    if (bound) return;
    bound = true;

    document.addEventListener('click', (e) => {
      const link = e.target.closest('a[data-route-section], button[data-route-section]');
      if (!link || e.defaultPrevented) return;
      if (link.tagName === 'A') {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
      }
      const { routeSection, routeSubview, routeId, routeFilter } = link.dataset;
      navigate(routeSection, { subview: routeSubview, noteId: routeId, filter: routeFilter });
    });

    const on = (id, handler) => document.getElementById(id)?.addEventListener('click', handler);
    on('sidebar-collapse-btn', toggleRail);
    on('mobile-nav-btn', () => setDrawer(true));
    on('sidebar-close-btn', closeDrawer);
    on('sidebar-backdrop', closeDrawer);
    document.querySelector('.sidebar-nav')?.addEventListener('keydown', walkLinks);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeDrawer();
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'b') return;
      if (e.target.closest?.('input, textarea, [contenteditable]')) return;
      e.preventDefault();
      toggleRail();
    });

    global.addEventListener('popstate', () => {
      closeDrawer();
      arrive(parseLocation(), { source: 'popstate' });
    });
  }

  /** Starts the router and returns the page to open first. */
  function start(options = {}) {
    if (options.translate) translate = options.translate;
    setRail(store.get(RAIL_KEY) === '1');
    bind();
    const route = parseLocation();
    if (R.PAGES[R.resolve(global.location.pathname)?.section]?.tabs) {
      writeAddress(`${R.PAGES[route.section].path}${global.location.search}`, true);
    }
    refreshChrome(route, { reveal: true });
    return route;
  }

  global.FlaptapRouter = {
    start,
    parseLocation,
    getCurrentRoute: () => parseLocation(),
    buildUrl,
    navigate,
    updateSubroute,
    refreshChrome: () => refreshChrome(),
    onRouteChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
})(window);
