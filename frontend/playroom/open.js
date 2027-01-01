/* ==========================================================================
   PLAYROOM HAND-OFF
   Playroom is the only place on the site that plays audio or video. Any page
   that has something to play asks for its address here and links to it; no page
   mounts a player of its own.

     FlaptapPlayroom.url({ from: 'vocabulary', lessonId, at: 83 })
     FlaptapPlayroom.open({ from: 'home', url })

   What to play (one of these, or a video of a Content Max list):
     lessonId   a saved lesson
     url        a link; an existing lesson of that link is opened again
     sourceId   media that a feature already stored, such as an uploaded file
     video      a video of a Content Max list, next to one of the above
   How to open it:
     from       the page that hands off (a name from shell/routes.js)
     back       its exact address, when that is not the page's own
     at         the second to open at; nothing plays before Play is pressed
     pacing, force   as in the link form of Playroom
   ========================================================================== */
(function (global) {
  'use strict';

  const PAGE = '/studio';
  const Routes = global.FlaptapRoutes;

  /**
   * What a page wants to be different when it hands off. An empty list means that Playroom
   * is the same for everyone. `open` holds first-opening defaults by address parameter:
   *   'american-extractor': { open: { surface: 'flow' } }
   * The page also carries <html data-from="american-extractor">, so styles can follow it.
   */
  const FEATURES = {};

  function url({ lessonId, url: link, sourceId, video, from, back, at, pacing, force }) {
    const query = new URLSearchParams();
    if (lessonId) query.set('id', lessonId);
    else if (link) query.set('url', link);
    else if (sourceId) query.set('source', sourceId);
    if (video) query.set('video', video);
    if (Number.isFinite(at)) query.set('t', String(Math.round(at * 1000) / 1000));
    if (pacing) query.set('pacing', pacing);
    if (force) query.set('force', '1');
    if (from && from !== 'playroom') query.set('from', from);
    if (back) query.set('back', back);
    return `${PAGE}?${query}`;
  }

  /** For a button or a form. A link uses url(), so it can also be opened in a new tab. */
  function open(request) {
    const href = url(request);
    if (!global.FlaptapShell || global.FlaptapShell.requireAuth({ type: 'navigate', href })) global.location.assign(href);
  }

  /**
   * Who handed off to the page that is open now, and where "back" leads. The address is read
   * through the list of routes, so it can only ever lead to a page of this site.
   */
  function arrival(search = global.location.search) {
    const query = new URLSearchParams(search);
    const from = Routes.sectionFor(query.get('from')) || 'playroom';
    const back = Routes.resolve(query.get('back')?.startsWith('/') ? query.get('back') : Routes.PAGES[from].path);
    return {
      from,
      back: { path: back?.path || Routes.PAGES[from].path, title: Routes.PAGES[back?.section || from].title },
      open: FEATURES[from]?.open || {},
    };
  }

  global.FlaptapPlayroom = { url, open, arrival };
})(window);
