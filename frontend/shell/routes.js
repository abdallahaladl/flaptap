/* ==========================================================================
   ROUTES
   The only list of pages and addresses. The server loads this same file to
   answer page requests and to forward old addresses; the browser uses it to
   move between pages. Adding a page means adding one entry here.

   path    the canonical address
   names   first path segments that used to lead here; the server forwards them
   views   deeper addresses: pattern -> view name (":id" is one path segment)
   hub     the page whose sidebar item and tabs this page belongs to
   tabs    makes the page a hub: it opens the tab used last
   ========================================================================== */
(function (global, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else global.FlaptapRoutes = factory();
})(typeof window === 'undefined' ? globalThis : window, function () {
  'use strict';

  const PAGES = {
    home: { path: '/', names: ['home', 'index.html'], title: 'Home', label: 'navHome' },

    playroom: { path: '/playroom', names: ['media', 'media-hub', 'lessons', 'shadowing'], title: 'Playroom', label: 'navPlayroom' },
    'content-max': {
      path: '/max',
      names: ['content-max', 'plus', 'content-plus', 'radar', 'study-radar', 'channels', 'feeds', 'channel-feeds', 'shorts-feed', 'creator-feeds', 'creator-radar'],
      title: 'Content Max',
      label: 'navContentMax',
      views: { ':id': 'detail' },
      viewTitles: { detail: 'Course' },
    },

    speaking: { path: '/speaking', title: 'Speaking', label: 'navSpeaking', tabs: ['dialogue', 'pronunciation', 'think-aloud'] },
    dialogue: { path: '/dialogue', names: ['dialogues'], title: 'Dialogues', label: 'navDialogue', hub: 'speaking' },
    pronunciation: { path: '/pronunciation', names: ['phonetics'], title: 'Phonetics', label: 'navPronunciation', hub: 'speaking' },
    'think-aloud': {
      path: '/think',
      names: ['think-aloud', 'spontaneous', 'thinking'],
      title: 'Think Aloud',
      label: 'navThinkAloud',
      hub: 'speaking',
      views: { spines: 'spines', sessions: 'sessions', 'session/:id': 'detail' },
      viewTitles: { spines: 'Spines', sessions: 'Sessions', detail: 'Session Review' },
    },

    phrases: { path: '/phrases', title: 'Phrases', label: 'navPhrases', tabs: ['american-extractor', 'learning-library', 'phrase-library'] },
    'american-extractor': {
      path: '/extractor',
      names: ['miner', 'phrase-miner', 'american-extractor', 'american-english', 'anything-to-phrases'],
      title: 'Phrase Miner',
      label: 'navExtractor',
      hub: 'phrases',
      views: { library: 'library', 'library/:id': 'detail', 'note/:id': 'detail' },
      viewTitles: { library: 'Guides', detail: 'Study Guide' },
    },
    'learning-library': {
      path: '/library',
      names: ['builder', 'phrase-builder', 'learning-library'],
      title: 'Phrase Builder',
      label: 'navLearningLibrary',
      hub: 'phrases',
      views: { browse: 'browse', 'item/:id': 'browse' },
      viewTitles: { browse: 'Expressions' },
    },
    'phrase-library': { path: '/phrases/library', title: 'Phrase Library', label: 'navPhraseLibrary', hub: 'phrases' },

    vocabulary: { path: '/vocabulary', title: 'Vocabulary', label: 'navVocabulary', views: { review: 'review' }, viewTitles: { review: 'viewReview' } },

    history: { path: '/progress', names: ['history', 'activity'], title: 'Progress', label: 'navHistory' },
    'ai-chat': { path: '/chat', names: ['ai', 'ai-chat', 'tutor', 'assistant'], title: 'AI Chat', label: 'navAiChat', views: { ':id': 'thread' } },

    'ai-engines': {
      path: '/ai-engines',
      names: ['engines', 'ai-settings', 'ai-config'],
      title: 'AI Engines',
      label: 'navAiEngines',
      views: { ':id': 'detail' },
      viewTitles: { detail: 'Settings' },
    },
    settings: {
      path: '/settings',
      names: ['preferences'],
      title: 'Settings',
      label: 'navSettings',
      views: { storage: 'storage', data: 'data' },
      viewTitles: { storage: 'viewStorage', data: 'viewData' },
    },
  };

  /** Addresses that now live inside another page. */
  const MOVED = {
    'radar/bank': '/vocabulary',
    'radar/review': '/vocabulary/review',
    'channels/bank': '/vocabulary',
    'plus/bank': '/vocabulary',
    'plus/review': '/vocabulary/review',
    'phrases/library/:id': '/extractor/library/:id',
    'phrases/note/:id': '/extractor/library/:id',
    antigravity: '/ai-engines/antigravity',
    agent: '/ai-engines/antigravity',
    'antigravity-agent': '/ai-engines/antigravity',
    'antigravity/:id': '/ai-engines/antigravity',
  };

  const STUDIO = ['studio', 'studio.html'];

  /** Script folders share their names with pages, so a file is never read as a page. */
  const FILE = /\.(js|css|svg|png|json|txt|ico|map)$/i;

  const segmentsOf = (pathname) => String(pathname || '/').split(/[?#]/)[0].split('/').filter(Boolean);

  function decode(segment) {
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment;
    }
  }

  /** Matches "library/:id" against path segments; returns the id, '' without one, or null. */
  function matchPattern(pattern, segments) {
    const parts = pattern.split('/');
    if (parts.length !== segments.length) return null;
    let id = '';
    for (const [i, part] of parts.entries()) {
      if (part === ':id') id = decode(segments[i]);
      else if (part !== segments[i]) return null;
    }
    return id;
  }

  /** Every first segment that belongs to a page, old names included. */
  const byName = new Map();
  for (const [section, page] of Object.entries(PAGES)) {
    const own = segmentsOf(page.path);
    if (own.length === 1) byName.set(own[0], section);
    for (const name of page.names || []) byName.set(name, section);
  }

  /** Accepts a section, an old section name or a first path segment. */
  function sectionFor(raw) {
    const name = String(raw || '').trim().toLowerCase().replace(/_/g, '-');
    return PAGES[name] ? name : byName.get(name) || null;
  }

  /** The address of a page, of one of its views, or of one thing in it. */
  function buildPath(section, view, id) {
    const page = PAGES[section];
    const patterns = Object.entries(page.views || {}).filter(([, name]) => !view || name === view);
    // With an id the pattern that carries it wins, so /library/item/:id beats /library/browse.
    const pattern = id
      ? patterns.find(([p]) => p.includes(':id'))?.[0]
      : view && patterns.find(([p]) => !p.includes(':id'))?.[0];
    if (!pattern) return page.path;
    return `${page.path === '/' ? '' : page.path}/${pattern.replace(':id', encodeURIComponent(id || ''))}`;
  }

  /**
   * What an address means. `path` is the canonical address; when it differs from the one
   * asked for, the server forwards to it. Returns null for an address no page owns.
   */
  function resolve(pathname) {
    const segments = segmentsOf(pathname);
    if (!segments.length) return { section: 'home', view: '', id: '', path: '/' };
    if (FILE.test(segments.at(-1))) return null;

    for (const [pattern, target] of Object.entries(MOVED)) {
      const id = matchPattern(pattern, segments);
      if (id !== null) return resolve(target.replace(':id', encodeURIComponent(id)));
    }
    for (const [section, page] of Object.entries(PAGES)) {
      if (page.path === `/${segments.join('/')}`) return { section, view: '', id: '', path: page.path };
    }

    const section = byName.get(segments[0].toLowerCase());
    if (!section) return null;
    const rest = segments.slice(1);
    if (!rest.length) return { section, view: '', id: '', path: PAGES[section].path };
    for (const [pattern, view] of Object.entries(PAGES[section].views || {})) {
      const id = matchPattern(pattern, rest);
      if (id !== null) return { section, view, id, path: buildPath(section, view, id) };
    }
    return null;
  }

  const isStudio = (pathname) => {
    const segments = segmentsOf(pathname);
    return segments.length === 1 && STUDIO.includes(segments[0]);
  };

  /** A hub opens the tab used last, or its first one. */
  const tabOf = (hub, remembered) => {
    const tabs = PAGES[hub]?.tabs;
    if (!tabs) return hub;
    return tabs.includes(remembered) ? remembered : tabs[0];
  };

  /** The sidebar item that is lit while a section is open. */
  const navSectionOf = (section) => PAGES[section]?.hub || section;

  return { PAGES, resolve, sectionFor, buildPath, isStudio, tabOf, navSectionOf };
});
